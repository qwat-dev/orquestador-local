import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { crearServidor, leerConfig } from '../src/servidor.js';
import { comprobar, validarComprobar } from '../src/comprobar.js';
import { aplicarValores, ensamblar, construirPrompt } from '../src/plantilla.js';
import { ollamaFalso, repoTemporal } from './ayudas.js';

const datos = (r) => JSON.parse(r.content[0].text);

test('comprobar: textos, ids, cuentas, enlaces reales y URLs externas', () => {
  const html = '<a href="app.php?p=contacto">contacto</a><p id="x"></p><i>a</i><i>b</i>';
  assert.deepEqual(comprobar(html, { contiene: ['contacto'], ids: ['x'], cuenta: { '<i>': 2 }, enlaces: ['app.php?p=contacto'], sin_urls_externas: true }), []);
  const malo = '<p>Escríbenos (app.php?p=contacto) <img src="https://x.com/a.png"></p><p id="y"></p><p id="y"></p>';
  const f = comprobar(malo, { enlaces: ['app.php?p=contacto'], sin_urls_externas: true, cuenta: { '<i>': 1 } }, { ids: ['y'] }).join('\n');
  assert.match(f, /falta un enlace <a href="app.php\?p=contacto">/);
  assert.match(f, /aparece como texto visible/);
  assert.match(f, /URLs externas/);
  assert.match(f, /"<i>" debe aparecer exactamente 1 veces \(aparece 0\)/);
  assert.match(f, /id "y" debe aparecer exactamente 1 vez \(aparece 2\)/);
  assert.deepEqual(comprobar('<a href="mailto:a@b.cl">a@b.cl</a>', { sin_urls_externas: true }), []);
  assert.throws(() => validarComprobar({ inventada: 1 }), /claves desconocidas/);
  assert.throws(() => validarComprobar({ regex: ['('] }));
});

test('plantilla: valores, marca única y prompt de fragmento', () => {
  const p = aplicarValores('<title>{{titulo}}</title><main>{{contenido}}</main>', { titulo: 'FAQ' });
  assert.equal(ensamblar(p, '<h1>$&</h1>\n'), '<title>FAQ</title><main><h1>$&</h1></main>');
  assert.throws(() => aplicarValores('{{contenido}}{{falta}}'), /marcas sin valor/);
  assert.throws(() => aplicarValores('sin marca'), /exactamente una marca/);
  assert.throws(() => aplicarValores('{{contenido}}', { contenido: 'x' }), /no válido/);
  const prompt = construirPrompt({ tipo: 'html', tarea: 't' }, undefined, p);
  assert.match(prompt, /SOLO el fragmento que reemplaza \{\{contenido\}\}/);
  assert.doesNotMatch(prompt, /Un único archivo HTML completo/);
  assert.match(prompt, /--- PLANTILLA/);
});

test('ciclo: con plantilla, comprobar y esperar_s devuelve el resultado final en una llamada', async () => {
  const falso = await ollamaFalso({
    respuestas: { 'modelo-a': ['```html\n<p>Ver app.php?p=c</p>\n```', '```html\n<p>Ver <a href="app.php?p=c">contacto</a></p>\n```'] },
  });
  const repo = repoTemporal();
  fs.mkdirSync(path.join(repo.dir, 'plantillas'));
  fs.writeFileSync(path.join(repo.dir, 'plantillas', 'base.html'), '<!doctype html><title>{{titulo}}</title><main>{{contenido}}</main>\n');
  const { servidor, registro } = crearServidor(leerConfig({ ORQ_CARPETA: repo.dir, OLLAMA_URL: falso.url, ORQ_MODELOS: 'modelo-a' }));
  const [c, s] = InMemoryTransport.createLinkedPair();
  const cliente = new Client({ name: 'prueba', version: '1.0.0' });
  await Promise.all([servidor.connect(s), cliente.connect(c)]);

  const trabajo = {
    modelo: 'modelo-a', tipo: 'html', tarea: 'crea la sección', salida: 'faq.html',
    plantilla: 'plantillas/base.html', valores: { titulo: 'FAQ' },
    comprobar: { enlaces: ['app.php?p=c'], contiene: ['<title>FAQ</title>'] },
  };
  const lote = datos(await cliente.callTool({ name: 'ejecutar_trabajos', arguments: { trabajos: [trabajo], esperar_s: 30 } }));
  assert.equal(lote.estado, 'listo');
  assert.equal('promesa' in lote, false);
  const [r] = lote.resultados;
  assert.equal(r.ok, true);
  assert.equal(r.rondas, 2);
  assert.match(r.archivo, /faq_r2\.html$/);
  assert.equal(fs.readFileSync(path.join(repo.dir, r.archivo), 'utf8'), '<!doctype html><title>FAQ</title><main><p>Ver <a href="app.php?p=c">contacto</a></p></main>\n');
  assert.ok(fs.existsSync(path.join(repo.dir, r.archivo.replace('faq_r2.html', 'faq_r2.fragmento.html'))));
  assert.deepEqual(r.tokens_locales, { entrada: 200, salida: 20 });
  assert.ok(r.tokens_claude_aprox > 0);
  assert.deepEqual(lote.tokens_locales, { entrada: 200, salida: 20 });
  assert.match(repo.git('log', '--oneline', '-1'), /ensamblado: .*faq_r2\.html/);

  const prompts = falso.peticiones.filter((p) => p.ruta === '/api/generate' && p.datos.prompt).map((p) => p.datos.prompt);
  assert.match(prompts[1], /aparece como texto visible/);
  assert.match(prompts[1], /TU ENTREGA ANTERIOR:\n<p>Ver app.php\?p=c<\/p>/);
  assert.equal(registro.resumir()[0].tokens_locales_salida, 20);

  const sinVerif = datos(await cliente.callTool({ name: 'ejecutar_trabajos', arguments: { trabajos: [{ ...trabajo, comprobar: undefined }], esperar_s: 10 } }));
  assert.match(sinVerif.resultados[0].motivo, /Falta "verificador" o "comprobar"/);
  await falso.cerrar();
});
