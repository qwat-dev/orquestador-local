import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearSeguridad } from '../src/seguridad.js';
import { crearOllama } from '../src/ollama.js';
import { crearGit } from '../src/git.js';
import { crearGestor, extraerCodigo } from '../src/tareas.js';
import { ollamaFalso, repoTemporal, esperar } from './ayudas.js';

async function montar({ rama = 'entregas', opcionesOllama = {}, activoGit = true } = {}) {
  const falso = await ollamaFalso(opcionesOllama);
  const repo = repoTemporal({ rama });
  const seguridad = crearSeguridad(repo.dir);
  const gestor = crearGestor({
    seguridad,
    ollama: crearOllama({ url: falso.url }),
    git: crearGit({ raiz: seguridad.raiz, activo: activoGit }),
    modelosPermitidos: ['modelo-a', 'modelo-b'],
    tiempoMaxMs: 5000,
  });
  const terminada = (id) => esperar(() => ['listo', 'error', 'cancelada'].includes(gestor.estado(id).estado) && gestor.estado(id));
  return { falso, repo, gestor, terminada };
}

test('extraerCodigo quita el bloque de código y deja salto de línea final', () => {
  assert.equal(extraerCodigo('```ts\nconst a = 1;\n```'), 'const a = 1;\n');
  assert.equal(extraerCodigo('sin bloque'), 'sin bloque\n');
});

test('entrega básica: archivo en entregas/, sin razonamiento, commit y árbol limpio', async () => {
  const { falso, repo, gestor, terminada } = await montar({ opcionesOllama: { respuestas: { 'modelo-a': '```ts\nconst a = 1;\n```' } } });
  const { id } = await gestor.iniciar({ modelo: 'modelo-a', instruccion: 'haz algo', archivo_salida: 'src/a.ts', solo_codigo: true });
  const fin = await terminada(id);
  assert.equal(fin.estado, 'listo');
  assert.ok(fin.commit);
  assert.equal(fs.readFileSync(path.join(repo.dir, `entregas/${id}/modelo-a/src/a.ts`), 'utf8'), 'const a = 1;\n');
  assert.ok(fs.existsSync(path.join(repo.dir, `entregas/${id}/tarea.json`)));
  assert.equal(repo.git('status', '--porcelain'), '');
  assert.match(repo.git('log', '-1', '--format=%s'), /^entrega\(modelo-a\): /);
  const gen = falso.peticiones.find((p) => p.ruta === '/api/generate' && p.datos.prompt);
  assert.equal(gen.datos.think, false);
  assert.equal(gen.datos.keep_alive, 0);
  assert.equal(gen.datos.stream, false);
  await falso.cerrar();
});

test('no modifica archivos existentes: el commit solo toca entregas/', async () => {
  const { falso, repo, gestor, terminada } = await montar();
  const antes = fs.readFileSync(path.join(repo.dir, 'src/viejo.js'), 'utf8');
  const { id } = await gestor.iniciar({ modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'src/viejo.js' });
  await terminada(id);
  assert.equal(fs.readFileSync(path.join(repo.dir, 'src/viejo.js'), 'utf8'), antes);
  const cambiados = repo.git('diff', '--name-only', 'HEAD~1', 'HEAD').split('\n');
  assert.ok(cambiados.length > 0 && cambiados.every((r) => r.startsWith('entregas/')));
  await falso.cerrar();
});

test('la cola es serial: nunca dos generaciones a la vez', async () => {
  const { falso, gestor, terminada } = await montar({ opcionesOllama: { retardoMs: 120 } });
  const ids = [];
  for (let i = 0; i < 3; i += 1) ids.push((await gestor.iniciar({ modelo: i % 2 ? 'modelo-b' : 'modelo-a', instruccion: `t${i}`, archivo_salida: 'r.txt' })).id);
  for (const id of ids) assert.equal((await terminada(id)).estado, 'listo');
  assert.equal(falso.maxActivas(), 1);
  await falso.cerrar();
});

test('descarga de la memoria los otros modelos antes de generar', async () => {
  const { falso, gestor, terminada } = await montar({ opcionesOllama: { cargados: ['otro-modelo', 'modelo-a'] } });
  const { id } = await gestor.iniciar({ modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'r.txt' });
  await terminada(id);
  const descargas = falso.peticiones.filter((p) => p.ruta === '/api/generate' && !p.datos.prompt);
  assert.deepEqual(descargas.map((p) => p.datos), [{ model: 'otro-modelo', keep_alive: 0 }]);
  await falso.cerrar();
});

test('se niega a recibir entregas en main y con modelos no permitidos', async () => {
  const { falso, gestor } = await montar({ rama: 'main' });
  await assert.rejects(() => gestor.iniciar({ modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'r.txt' }), /rama "main"/);
  await assert.rejects(() => gestor.iniciar({ modelo: 'otro', instruccion: 'x', archivo_salida: 'r.txt' }), /no permitido/);
  await falso.cerrar();
});

test('reintenta sin "think" si el modelo no lo soporta', async () => {
  const { falso, gestor, terminada } = await montar({ opcionesOllama: { rechazarThink: true } });
  const { id } = await gestor.iniciar({ modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'r.txt' });
  assert.equal((await terminada(id)).estado, 'listo');
  const gens = falso.peticiones.filter((p) => p.ruta === '/api/generate' && p.datos.prompt);
  assert.equal(gens.length, 2);
  assert.equal(gens[0].datos.think, false);
  assert.equal('think' in gens[1].datos, false);
  await falso.cerrar();
});

test('cancelar una tarea en cola no deja archivos', async () => {
  const { falso, repo, gestor, terminada } = await montar({ opcionesOllama: { retardoMs: 250 } });
  const a = await gestor.iniciar({ modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'r.txt' });
  const b = await gestor.iniciar({ modelo: 'modelo-b', instruccion: 'y', archivo_salida: 'r.txt' });
  assert.equal(b.delante, 1);
  assert.equal(gestor.cancelar(b.id).estado, 'cancelada');
  assert.equal((await terminada(a.id)).estado, 'listo');
  assert.equal(fs.existsSync(path.join(repo.dir, `entregas/${b.id}`)), false);
  await falso.cerrar();
});

test('advierte si el JSON es inválido y falla con respuesta vacía', async () => {
  const { falso, gestor, terminada } = await montar({ opcionesOllama: { respuestas: { 'modelo-a': 'no es json', 'modelo-b': '   ' } } });
  const a = await gestor.iniciar({ modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'd.json', formato: 'json' });
  const fa = await terminada(a.id);
  assert.equal(fa.estado, 'listo');
  assert.match(fa.advertencias.join(' '), /JSON válido/);
  const b = await gestor.iniciar({ modelo: 'modelo-b', instruccion: 'x', archivo_salida: 'r.txt' });
  const fb = await terminada(b.id);
  assert.equal(fb.estado, 'error');
  assert.match(fb.error, /vacía/);
  await falso.cerrar();
});

test('envía al modelo el contenido de los archivos de entrada', async () => {
  const { falso, repo, gestor, terminada } = await montar();
  fs.writeFileSync(path.join(repo.dir, 'src', 'datos.json'), '{"clave":"contenido-x"}\n');
  repo.git('add', '.');
  repo.git('commit', '-q', '-m', 'datos');
  const { id } = await gestor.iniciar({ modelo: 'modelo-a', instruccion: 'revisa', archivos_entrada: ['src/datos.json'], archivo_salida: 'r.txt' });
  await terminada(id);
  const gen = falso.peticiones.find((p) => p.ruta === '/api/generate' && p.datos.prompt);
  assert.match(gen.datos.prompt, /Archivo: src\/datos\.json/);
  assert.match(gen.datos.prompt, /contenido-x/);
  await assert.rejects(() => gestor.iniciar({ modelo: 'modelo-a', instruccion: 'x', archivos_entrada: ['.env'], archivo_salida: 'r.txt' }), /no está permitida/);
  await falso.cerrar();
});

test('listar y estado recuperan entregas de sesiones anteriores desde el disco', async () => {
  const { falso, repo, gestor, terminada } = await montar();
  const { id } = await gestor.iniciar({ modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'r.txt' });
  await terminada(id);
  const seguridad = crearSeguridad(repo.dir);
  const nuevo = crearGestor({ seguridad, ollama: crearOllama({ url: falso.url }), git: crearGit({ raiz: seguridad.raiz }), modelosPermitidos: ['modelo-a'] });
  assert.equal(nuevo.estado(id).estado, 'listo');
  assert.equal(nuevo.listar().length, 1);
  assert.throws(() => nuevo.estado('20200101-000000-abcd'), /No existe/);
  await falso.cerrar();
});

test('Ollama debe ser local', () => {
  assert.throws(() => crearOllama({ url: 'http://ejemplo.com:11434' }), /misma máquina/);
});

test('no guarda una respuesta que supera 1 MB', async () => {
  const { falso, repo, gestor, terminada } = await montar({ opcionesOllama: { respuestas: { 'modelo-a': 'x'.repeat(1024 * 1024 + 10) } } });
  const { id } = await gestor.iniciar({ modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'src/grande.txt' });
  const fin = await terminada(id);
  assert.equal(fin.estado, 'error');
  assert.match(fin.error, /supera 1024 KB/);
  assert.equal(fs.existsSync(path.join(repo.dir, `entregas/${id}`)), false);
  await falso.cerrar();
});
