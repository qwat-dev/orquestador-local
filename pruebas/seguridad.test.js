import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crearSeguridad } from '../src/seguridad.js';

function proyecto() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-seg-'));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'hola\n');
  return dir;
}

test('rechaza rutas que salen del proyecto o son sensibles', () => {
  const seg = crearSeguridad(proyecto());
  for (const ruta of ['../x', '/etc/passwd', '.env', '.git/config', 'a/../../b', 'C:\\x', '', '.', 'node_modules/x', 'src/.env.local']) {
    assert.throws(() => seg.normalizar(ruta), undefined, `debía rechazar "${ruta}"`);
  }
});

test('lee un archivo normal y rechaza uno que apunta fuera por enlace simbólico', () => {
  const dir = proyecto();
  const fuera = path.join(os.tmpdir(), `orq-fuera-${Date.now()}.txt`);
  fs.writeFileSync(fuera, 'secreto\n');
  fs.symlinkSync(fuera, path.join(dir, 'enlace.txt'));
  const seg = crearSeguridad(dir);
  assert.equal(seg.leerTexto('a.txt').contenido, 'hola\n');
  assert.throws(() => seg.leerTexto('enlace.txt'), /fuera de la carpeta/);
  assert.throws(() => seg.leerTexto('no-existe.txt'), /No existe/);
});

test('rechaza archivos binarios y demasiado grandes', () => {
  const dir = proyecto();
  fs.writeFileSync(path.join(dir, 'bin.dat'), Buffer.from([1, 2, 0, 3]));
  fs.writeFileSync(path.join(dir, 'grande.txt'), 'x'.repeat(101 * 1024));
  const seg = crearSeguridad(dir);
  assert.throws(() => seg.leerTexto('bin.dat'), /no es un archivo de texto/);
  assert.throws(() => seg.leerTexto('grande.txt'), /pesa más de/);
});

test('escribe solo dentro de entregas/ y nunca sobrescribe', () => {
  const dir = proyecto();
  const seg = crearSeguridad(dir);
  assert.equal(seg.escribirEntrega('entregas/1/m/a.js', 'uno\n'), 'entregas/1/m/a.js');
  assert.equal(fs.readFileSync(path.join(dir, 'entregas/1/m/a.js'), 'utf8'), 'uno\n');
  assert.throws(() => seg.escribirEntrega('entregas/1/m/a.js', 'dos\n'), /no se sobrescribe/);
  assert.equal(fs.readFileSync(path.join(dir, 'entregas/1/m/a.js'), 'utf8'), 'uno\n');
  assert.throws(() => seg.escribirEntrega('src/x.js', 'x'), /solo se escriben dentro de "entregas\/"/);
  assert.throws(() => seg.escribirEntrega('a.txt', 'x'), /solo se escriben dentro/);
});

test('no escribe a través de enlaces simbólicos dentro de entregas/', () => {
  const dir = proyecto();
  const fuera = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-fuera-'));
  fs.mkdirSync(path.join(dir, 'entregas'));
  fs.symlinkSync(fuera, path.join(dir, 'entregas', 'malo'));
  const seg = crearSeguridad(dir);
  assert.throws(() => seg.escribirEntrega('entregas/malo/a.txt', 'x'), /enlace simbólico/);
  assert.deepEqual(fs.readdirSync(fuera), []);
});

test('rechaza que "entregas" sea un enlace simbólico', () => {
  const dir = proyecto();
  const fuera = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-fuera-'));
  fs.symlinkSync(fuera, path.join(dir, 'entregas'));
  const seg = crearSeguridad(dir);
  assert.throws(() => seg.escribirEntrega('entregas/1/a.txt', 'x'), /enlace simbólico/);
  assert.deepEqual(fs.readdirSync(fuera), []);
});

test('rechaza secretos habituales, también con otras mayúsculas', () => {
  const seg = crearSeguridad(proyecto());
  const prohibidas = ['.ENV', 'config/.Env.local', '.NPMRC', 'ruta/.aws/credentials', 'id_rsa', 'a/b/id_ed25519', 'claves/servidor.pem', 'x.KEY', 'credentials.json', '.netrc', '.GIT/config', 'Node_Modules/x/index.js'];
  for (const ruta of prohibidas) assert.throws(() => seg.normalizar(ruta), /no está permitida/, `debía rechazar "${ruta}"`);
  for (const ruta of ['src/clave.js', 'README.md', 'docs/credenciales-ejemplo.md', 'keyboard.js']) assert.doesNotThrow(() => seg.normalizar(ruta), `no debía rechazar "${ruta}"`);
});
