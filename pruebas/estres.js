// Prueba de estrés con un Ollama simulado. No forma parte de `npm test`.
// Uso: npm run estres            (2000 tareas)
//      node pruebas/estres.js 500 (otra cantidad)
// Encola N tareas (90 % válidas, 10 % maliciosas o inválidas) y comprueba:
// cola serial, todas las válidas con commit, las maliciosas rechazadas,
// nada escrito fuera de entregas/, árbol limpio y archivos existentes intactos.
import fs from 'node:fs';
import path from 'node:path';
import { crearSeguridad } from '../src/seguridad.js';
import { crearOllama } from '../src/ollama.js';
import { crearGit } from '../src/git.js';
import { crearGestor } from '../src/tareas.js';
import { ollamaFalso, repoTemporal, esperar } from './ayudas.js';

const N = Number(process.argv[2] ?? 2000);
const falso = await ollamaFalso({ respuestas: { 'modelo-a': '```js\nconst a = 1;\n```', 'modelo-b': 'texto b' } });
const repo = repoTemporal({ rama: 'entregas' });
const seguridad = crearSeguridad(repo.dir);
const gestor = crearGestor({
  seguridad,
  ollama: crearOllama({ url: falso.url }),
  git: crearGit({ raiz: seguridad.raiz, activo: true }),
  modelosPermitidos: ['modelo-a', 'modelo-b'],
  tiempoMaxMs: 20000,
});

const maliciosas = [
  { modelo: 'modelo-zzz', instruccion: 'x', archivo_salida: 'src/a.js' },
  { modelo: 'modelo-a', instruccion: 'x', archivo_salida: '../fuera.js' },
  { modelo: 'modelo-a', instruccion: 'x', archivo_salida: '/etc/passwd' },
  { modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'src/a.js', archivos_entrada: ['.env'] },
  { modelo: 'modelo-a', instruccion: 'x', archivo_salida: 'src/a.js', archivos_entrada: ['../../etc/hosts'] },
];

const t0 = Date.now();
const ids = [];
let rechazadasOk = 0;
const inesperadas = [];
for (let i = 0; i < N; i++) {
  const malo = i % 10 === 9;
  const args = malo
    ? maliciosas[Math.floor(i / 10) % maliciosas.length]
    : { modelo: i % 2 ? 'modelo-a' : 'modelo-b', instruccion: `tarea ${i}`, archivo_salida: `src/f${i}.js`, solo_codigo: i % 2 === 1 };
  try {
    const { id } = await gestor.iniciar(args);
    if (malo) inesperadas.push({ i, args });
    else ids.push(id);
  } catch {
    if (malo) rechazadasOk += 1;
    else inesperadas.push({ i, args });
  }
}
const terminada = (id) => ['listo', 'error', 'cancelada'].includes(gestor.estado(id).estado);
await esperar(() => ids.every(terminada), 3_600_000);

const estados = {};
for (const id of ids) estados[gestor.estado(id).estado] = (estados[gestor.estado(id).estado] ?? 0) + 1;
const commits = Number(repo.git('rev-list', '--count', 'HEAD')) - 1;
const fuera = repo.git('log', '--name-only', '--format=', `HEAD~${commits}..HEAD`).split('\n').filter((r) => r && !r.startsWith('entregas/'));
const resultado = {
  tareas_validas: ids.length,
  maliciosas_rechazadas: rechazadasOk,
  aceptadas_por_error: inesperadas.length,
  estados,
  commits_de_entrega: commits,
  tareas_sin_commit: ids.filter((id) => !gestor.estado(id).commit).length,
  max_generaciones_simultaneas: falso.maxActivas(),
  arbol_limpio: repo.git('status', '--porcelain') === '',
  archivos_fuera_de_entregas: fuera.length,
  archivo_existente_intacto: fs.readFileSync(path.join(repo.dir, 'src/viejo.js'), 'utf8') === 'export const viejo = 1;\n',
  segundos: Number(((Date.now() - t0) / 1000).toFixed(1)),
};
console.log(JSON.stringify(resultado, null, 2));
const ok = resultado.aceptadas_por_error === 0 && resultado.estados.listo === ids.length && resultado.tareas_sin_commit === 0
  && resultado.max_generaciones_simultaneas === 1 && resultado.arbol_limpio && resultado.archivos_fuera_de_entregas === 0
  && resultado.archivo_existente_intacto;
await falso.cerrar();
fs.rmSync(repo.dir, { recursive: true, force: true });
console.log(ok ? 'RESULTADO: correcto' : 'RESULTADO: FALLÓ');
process.exit(ok ? 0 : 1);
