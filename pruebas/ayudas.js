// Ayudas de prueba: un Ollama falso (servidor HTTP local) y repositorios git temporales.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export async function ollamaFalso({ respuestas = {}, cargados = [], rechazarThink = false, retardoMs = 0 } = {}) {
  const peticiones = [];
  let activas = 0;
  let maxActivas = 0;
  const srv = http.createServer((req, res) => {
    let cuerpo = '';
    req.on('data', (c) => (cuerpo += c));
    req.on('end', async () => {
      const datos = cuerpo ? JSON.parse(cuerpo) : {};
      peticiones.push({ ruta: req.url, metodo: req.method, datos });
      const enviar = (codigo, obj) => {
        res.writeHead(codigo, { 'content-type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (req.url === '/api/tags') return enviar(200, { models: [{ name: 'modelo-a', size: 1 }, { name: 'modelo-b', size: 2 }] });
      if (req.url === '/api/ps') return enviar(200, { models: cargados.map((name) => ({ name })) });
      if (req.url === '/api/generate') {
        if (!datos.prompt) return enviar(200, { response: '', done: true });
        activas += 1;
        maxActivas = Math.max(maxActivas, activas);
        if (retardoMs) await new Promise((r) => setTimeout(r, retardoMs));
        activas -= 1;
        if (rechazarThink && datos.think === false) return enviar(400, { error: 'model does not support thinking' });
        const r = respuestas[datos.model];
        // Una lista da una respuesta distinta por llamada (la última se repite).
        const texto = Array.isArray(r) ? (r.length > 1 ? r.shift() : r[0]) : r;
        return enviar(200, { response: texto ?? 'texto de prueba', done: true, prompt_eval_count: 100, eval_count: 10 });
      }
      return enviar(404, { error: 'no existe' });
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${srv.address().port}`,
    peticiones,
    maxActivas: () => maxActivas,
    cerrar: () => new Promise((r) => srv.close(r)),
  };
}

export function repoTemporal({ rama = 'entregas' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'prueba@example.com');
  git('config', 'user.name', 'Prueba');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'README.md'), '# existente\n');
  fs.writeFileSync(path.join(dir, 'src', 'viejo.js'), 'export const viejo = 1;\n');
  git('add', '.');
  git('commit', '-q', '-m', 'inicio');
  if (rama !== 'main') git('switch', '-q', '-c', rama);
  return { dir, git };
}

export async function esperar(condicion, ms = 5000) {
  const limite = Date.now() + ms;
  for (;;) {
    const valor = await condicion();
    if (valor) return valor;
    if (Date.now() > limite) throw new Error('Tiempo de espera agotado en la prueba.');
    await new Promise((r) => setTimeout(r, 20));
  }
}
