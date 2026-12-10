#!/usr/bin/env node
// Ciclo verificado: por cada trabajo, lanza el modelo, ejecuta el verificador y, si falla,
// reintenta con los fallos exactos. Todo sin pasar por Claude: él recibe solo el resultado final.
// Uso por consola: ORQ_CARPETA=<repo> node src/ciclo.js trabajos.json
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { evaluar } from './perfiles.js';
import { construirPrompt, construirCorreccion } from './plantilla.js';
import { filtrarFallos } from './retro.js';

// El verificador se ejecuta sin shell y solo con estos programas.
export const PROGRAMAS_VERIFICADOR = ['node', 'python3', 'python', 'pytest', 'npm'];
const MAX_RONDAS = 5;

export function validarVerificador(v, raiz) {
  if (!v || typeof v.programa !== 'string' || !Array.isArray(v.args ?? [])) throw new Error('verificador debe ser { programa, args }.');
  const base = path.basename(v.programa);
  if (!PROGRAMAS_VERIFICADOR.includes(base)) throw new Error(`Programa de verificador no permitido: ${base}. Permitidos: ${PROGRAMAS_VERIFICADOR.join(', ')}.`);
  if (v.programa.includes('/')) {
    const real = path.resolve(raiz, v.programa);
    if (!real.startsWith(raiz + path.sep)) throw new Error('Un verificador con ruta debe estar dentro del repositorio (por ejemplo .venv/bin/python).');
  }
}

function correr(v, archivo, raiz, ms = 120000) {
  const args = (v.args ?? []).map((a) => String(a).replaceAll('{archivo}', archivo));
  return new Promise((resolve) => {
    execFile(v.programa, args, { cwd: raiz, timeout: ms, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, salida: `${stdout ?? ''}${stderr ?? ''}${err && !stdout && !stderr ? err.message : ''}` });
    });
  });
}

export function crearCiclo({ gestor, seguridad, registro, pausaMs = 1000 }) {
  const lotes = new Map();

  async function esperarTarea(id) {
    for (;;) {
      const e = gestor.estado(id);
      if (e.estado !== 'en_cola' && e.estado !== 'ejecutando') return e;
      await new Promise((r) => setTimeout(r, pausaMs));
    }
  }

  async function ejecutarTrabajo(t) {
    const inicio = Date.now();
    const bytes_trabajo = Buffer.byteLength(JSON.stringify(t));
    const fin = (r) => {
      const res = { modelo: t.modelo, tipo: t.tipo, salida: t.salida, ...r };
      try {
        registro?.anotar({ ...res, bytes_trabajo, segundos: Math.round((Date.now() - inicio) / 1000) });
      } catch {
        /* el registro no debe tumbar el trabajo */
      }
      return res;
    };

    const ev = evaluar(t.modelo, t.tipo, { forzar: t.forzar });
    if (!ev.permitido) return fin({ ok: false, rechazado: true, motivo: ev.motivo, recomendados: ev.recomendados });
    try {
      if (!t.tarea || !t.salida) throw new Error('Faltan "tarea" o "salida".');
      validarVerificador(t.verificador, seguridad.raiz);
    } catch (e) {
      return fin({ ok: false, rechazado: true, motivo: e.message });
    }

    const base = construirPrompt(t, (ruta) => seguridad.leerTexto(ruta).contenido);
    const max = Math.min(t.max_rondas ?? 3, MAX_RONDAS);
    const ext = path.extname(t.salida);
    const raizNombre = t.salida.slice(0, t.salida.length - ext.length);
    let prompt = base;
    let fallos = '';
    let bytes_generados = 0;
    for (let ronda = 1; ronda <= max; ronda++) {
      let e;
      try {
        const { id } = await gestor.iniciar({ modelo: t.modelo, instruccion: prompt, archivo_salida: `${raizNombre}_r${ronda}${ext}`, solo_codigo: true });
        e = await esperarTarea(id);
      } catch (err) {
        return fin({ ok: false, rondas: ronda, error: err.message, bytes_generados });
      }
      if (e.estado !== 'listo') return fin({ ok: false, rondas: ronda, error: e.error, bytes_generados });
      bytes_generados += e.bytes ?? 0;
      const absoluto = path.join(seguridad.raiz, e.archivo);
      const v = await correr(t.verificador, absoluto, seguridad.raiz);
      if (v.ok) return fin({ ok: true, rondas: ronda, archivo: e.archivo, bytes_generados });
      fallos = filtrarFallos(v.salida);
      prompt = construirCorreccion(base, fs.readFileSync(absoluto, 'utf8'), fallos);
    }
    return fin({ ok: false, rondas: max, fallos: fallos.split('\n').slice(0, 5), bytes_generados });
  }

  // Los trabajos de un lote se ejecutan de a uno (y el gestor ya serializa los modelos).
  function iniciarLote(trabajos) {
    if (!Array.isArray(trabajos) || trabajos.length === 0) throw new Error('trabajos debe ser una lista no vacía.');
    const id = `lote-${crypto.randomBytes(3).toString('hex')}`;
    const lote = { id, estado: 'ejecutando', total: trabajos.length, resultados: [] };
    lotes.set(id, lote);
    (async () => {
      for (const t of trabajos) lote.resultados.push(await ejecutarTrabajo(t));
      lote.estado = 'listo';
    })().catch((e) => {
      lote.estado = 'error';
      lote.error = e.message;
    });
    return { id, estado: lote.estado, total: lote.total };
  }

  function estadoLote(id) {
    const l = lotes.get(id);
    if (!l) throw new Error(`No existe el lote "${id}" en esta sesión.`);
    const ok = l.resultados.filter((r) => r.ok).length;
    return { ...l, hechos: l.resultados.length, aciertos: ok };
  }

  return { ejecutarTrabajo, iniciarLote, estadoLote };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { crearServidor, leerConfig } = await import('./servidor.js');
  const { ciclo } = crearServidor(leerConfig());
  const trabajos = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const res = [];
  for (const t of trabajos) res.push(await ciclo.ejecutarTrabajo(t));
  console.log(JSON.stringify(res));
}
