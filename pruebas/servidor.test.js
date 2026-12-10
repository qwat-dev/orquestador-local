import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { crearServidor, leerConfig } from '../src/servidor.js';
import { ollamaFalso, repoTemporal, esperar } from './ayudas.js';

const datos = (r) => JSON.parse(r.content[0].text);

test('el servidor MCP expone las herramientas y completa una tarea de punta a punta', async () => {
  const falso = await ollamaFalso({ respuestas: { 'modelo-a': '```js\nconsole.log(1);\n```' } });
  const repo = repoTemporal();
  const config = leerConfig({ ORQ_CARPETA: repo.dir, OLLAMA_URL: falso.url, ORQ_MODELOS: 'modelo-a,modelo-b' });
  const { servidor } = crearServidor(config);
  const [extremoCliente, extremoServidor] = InMemoryTransport.createLinkedPair();
  const cliente = new Client({ name: 'prueba', version: '1.0.0' });
  await Promise.all([servidor.connect(extremoServidor), cliente.connect(extremoCliente)]);

  const nombres = (await cliente.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(nombres, ['cancelar_tarea', 'ejecutar_trabajos', 'estado_lote', 'estado_tarea', 'iniciar_tarea', 'listar_entregas', 'listar_modelos', 'publicar_entregas', 'recomendar_modelo']);

  const modelos = datos(await cliente.callTool({ name: 'listar_modelos', arguments: {} }));
  assert.deepEqual(modelos.permitidos, ['modelo-a', 'modelo-b']);
  assert.deepEqual(modelos.instalados, ['modelo-a', 'modelo-b']);

  const inicio = datos(await cliente.callTool({ name: 'iniciar_tarea', arguments: { modelo: 'modelo-a', instruccion: 'escribe', archivo_salida: 'src/x.js', solo_codigo: true } }));
  const fin = await esperar(async () => {
    const e = datos(await cliente.callTool({ name: 'estado_tarea', arguments: { id: inicio.id } }));
    return e.estado === 'listo' && e;
  });
  assert.equal(fin.archivo, `entregas/${inicio.id}/modelo-a/src/x.js`);
  assert.ok(fin.commit);

  const lista = datos(await cliente.callTool({ name: 'listar_entregas', arguments: {} }));
  assert.equal(lista.length, 1);

  const malo = await cliente.callTool({ name: 'iniciar_tarea', arguments: { modelo: 'modelo-a', instruccion: 'x', archivo_salida: '../fuera.js' } });
  assert.equal(malo.isError, true);
  assert.match(malo.content[0].text, /sale de la carpeta/);

  await falso.cerrar();
});

test('la configuración exige ORQ_CARPETA y trae valores seguros por defecto', () => {
  assert.throws(() => leerConfig({}), /ORQ_CARPETA/);
  const c = leerConfig({ ORQ_CARPETA: '/tmp/x' });
  assert.equal(c.keepAlive, '0');
  assert.equal(c.git, true);
  assert.equal(c.permitirPrincipal, false);
  assert.equal(c.modelos.length, 4);
});
