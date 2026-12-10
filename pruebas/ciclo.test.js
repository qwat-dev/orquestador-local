import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { crearServidor, leerConfig } from '../src/servidor.js';
import { evaluar, recomendados } from '../src/perfiles.js';
import { construirPrompt } from '../src/plantilla.js';
import { filtrarFallos } from '../src/retro.js';
import { validarVerificador } from '../src/ciclo.js';
import { ollamaFalso, repoTemporal, esperar } from './ayudas.js';

const datos = (r) => JSON.parse(r.content[0].text);
const VERIF = { programa: 'node', args: ['-e', "const ok=require('fs').readFileSync(process.argv[1],'utf8').includes('BIEN');if(!ok){console.log('FALLA: falta la palabra BIEN');process.exit(1)}", '{archivo}'] };

test('retro: se queda con las líneas del fallo y no con la cola del traceback', () => {
  const pytest = ['=== FAILURES ===', '___ test_x ___', '    def test_x():', '>       assert f(1) == 2', 'E       assert 3 == 2', 'docstring cualquiera', 'FAILED pruebas/t.py::test_x - assert 3 == 2', '=== 1 failed ==='].join('\n');
  const r = filtrarFallos(pytest);
  assert.match(r, /assert 3 == 2/);
  assert.match(r, /FAILED pruebas\/t.py::test_x/);
  assert.doesNotMatch(r, /docstring|===|___/);
  assert.equal(filtrarFallos(''), 'El verificador falló sin mensaje.');
});

test('perfiles: no delega lo no delegable ni a modelos no aptos', () => {
  assert.equal(evaluar('qwen2.5-coder:7b', 'numerico').permitido, false);
  assert.equal(evaluar('qwen2.5-coder:7b', 'resumen-datos').permitido, false);
  assert.equal(evaluar('qwen2.5-coder:7b', 'numerico', { forzar: true }).permitido, false);
  const g = evaluar('granite3.1-moe:3b', 'html');
  assert.equal(g.permitido, false);
  assert.deepEqual(g.recomendados, ['qwen2.5-coder:7b']);
  assert.equal(evaluar('granite3.1-moe:3b', 'html', { forzar: true }).permitido, true);
  assert.equal(evaluar('qwen2.5-coder:7b', 'html').permitido, true);
  assert.ok(evaluar('qwen2.5-coder:7b', 'portar').advertencia);
  assert.equal(evaluar('x', 'inventado').permitido, false);
  assert.deepEqual(recomendados('portar'), ['medgemma2:e4b']);
});

test('plantilla: lleva referencia, ids, entradas y reglas del tipo', () => {
  const p = construirPrompt({ tipo: 'html', tarea: 'crea a.html', ids: ['x'], referencia: ['f(1) = 2'], entradas: ['e.txt'] }, () => 'CONTENIDO');
  assert.match(p, /DATOS DE REFERENCIA[\s\S]*f\(1\) = 2/);
  assert.match(p, /IDS EXACTOS: x/);
  assert.match(p, /--- ENTRADA e.txt ---\nCONTENIDO/);
  assert.match(p, /sin etiquetas ni prefijos/);
  assert.match(p, /bloque de código html/);
});

test('verificador: sin shell y solo programas permitidos', () => {
  assert.throws(() => validarVerificador({ programa: 'bash', args: ['-c', 'rm -rf /'] }, '/r'), /no permitido/);
  assert.throws(() => validarVerificador({ programa: '/usr/bin/python3' }, '/r'), /dentro del repositorio/);
  validarVerificador({ programa: 'node' }, '/r');
  validarVerificador({ programa: '.venv/bin/python' }, '/r');
});

test('ciclo: corrige con los fallos exactos, registra la medición y rechaza sin ejecutar', async () => {
  const falso = await ollamaFalso({ respuestas: { 'modelo-a': ['```html\nMAL\n```', '```html\nBIEN\n```'] } });
  const repo = repoTemporal();
  const config = leerConfig({ ORQ_CARPETA: repo.dir, OLLAMA_URL: falso.url, ORQ_MODELOS: 'modelo-a,granite3.1-moe:3b' });
  const { servidor, ciclo, registro } = crearServidor(config);
  const [c, s] = InMemoryTransport.createLinkedPair();
  const cliente = new Client({ name: 'prueba', version: '1.0.0' });
  await Promise.all([servidor.connect(s), cliente.connect(c)]);

  const trabajos = [
    { modelo: 'modelo-a', tipo: 'html', tarea: 'crea p.html', salida: 'p.html', verificador: VERIF },
    { modelo: 'granite3.1-moe:3b', tipo: 'html', tarea: 'crea t.html', salida: 't.html', verificador: VERIF },
    { modelo: 'modelo-a', tipo: 'numerico', tarea: 'calcula', salida: 'n.py', verificador: VERIF },
  ];
  const { id } = datos(await cliente.callTool({ name: 'ejecutar_trabajos', arguments: { trabajos } }));
  const lote = await esperar(async () => {
    const l = datos(await cliente.callTool({ name: 'estado_lote', arguments: { id } }));
    return l.estado === 'listo' && l;
  }, 20000);

  const [a, g, n] = lote.resultados;
  assert.equal(a.ok, true);
  assert.equal(a.rondas, 2);
  assert.match(a.archivo, /p_r2\.html$/);
  assert.equal(fs.readFileSync(path.join(repo.dir, a.archivo), 'utf8').trim(), 'BIEN');
  const prompts = falso.peticiones.filter((p) => p.ruta === '/api/generate' && p.datos.prompt).map((p) => p.datos.prompt);
  assert.equal(prompts.length, 2, 'granite y numerico no llegan al modelo');
  assert.match(prompts[1], /FALLOS EXACTOS[\s\S]*falta la palabra BIEN/);
  assert.match(prompts[1], /TU ENTREGA ANTERIOR:\nMAL/);
  assert.equal(g.rechazado, true);
  assert.equal(n.rechazado, true);
  assert.equal(lote.aciertos, 1);

  const resumen = registro.resumir();
  assert.deepEqual(resumen.map((r) => [r.modelo, r.tipo, r.trabajos, r.tasa, r.rondas_media]), [['modelo-a', 'html', 1, 1, 2]]);
  assert.equal(registro.leer().length, 3);

  const rec = datos(await cliente.callTool({ name: 'recomendar_modelo', arguments: { tipo: 'html' } }));
  assert.deepEqual(rec.recomendados, ['qwen2.5-coder:7b']);
  assert.ok(rec.no_aptos.some((x) => x.modelo === 'granite3.1-moe:3b'));
  assert.equal(rec.registro[0].modelo, 'modelo-a');
  await falso.cerrar();
  void ciclo;
});
