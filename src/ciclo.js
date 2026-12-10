// Ciclo verificado: por cada trabajo, lanza el modelo, ejecuta el verificador y, si falla,
// reintenta con los fallos exactos. Todo sin pasar por Claude: él recibe solo el resultado final.
// Uso por consola: ORQ_CARPETA=<repo> node src/lote.js trabajos.json
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { evaluar } from './perfiles.js';
import { construirPrompt, construirCorreccion, aplicarValores, ensamblar } from './plantilla.js';
import { comprobar, validarComprobar } from './comprobar.js';
import { filtrarFallos } from './retro.js';

// El verificador se ejecuta sin shell y solo con estos programas.
export const PROGRAMAS_VERIFICADOR = ['node', 'python3', 'python', 'pytest', 'npm'];
const MAX_RONDAS = 5;
export const MAX_ESPERA_S = 900;
// Estimación de tokens de Claude a partir de los bytes que escribió (HTML/JSON en español).
const BYTES_POR_TOKEN = 3.2;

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

export function crearCiclo({ gestor, seguridad, registro, git, pausaMs = 1000 }) {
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
    const tokens_locales = { entrada: 0, salida: 0 };
    const fin = (r) => {
      const res = { modelo: t.modelo, tipo: t.tipo, salida: t.salida, ...r, tokens_locales, tokens_claude_aprox: Math.round(bytes_trabajo / BYTES_POR_TOKEN) };
      try {
        registro?.anotar({ ...res, bytes_trabajo, segundos: Math.round((Date.now() - inicio) / 1000) });
      } catch {
        /* el registro no debe tumbar el trabajo */
      }
      return res;
    };

    let plantilla;
    const ev = evaluar(t.modelo, t.tipo, { forzar: t.forzar });
    if (!ev.permitido) return fin({ ok: false, rechazado: true, motivo: ev.motivo, recomendados: ev.recomendados });
    try {
      if (!t.tarea || !t.salida) throw new Error('Faltan "tarea" o "salida".');
      if (!t.verificador && !t.comprobar) throw new Error('Falta "verificador" o "comprobar".');
      if (t.verificador) validarVerificador(t.verificador, seguridad.raiz);
      validarComprobar(t.comprobar);
      if (t.valores && !t.plantilla) throw new Error('"valores" solo sirve con "plantilla".');
      plantilla = t.plantilla ? aplicarValores(seguridad.leerTexto(t.plantilla).contenido, t.valores) : undefined;
    } catch (e) {
      return fin({ ok: false, rechazado: true, motivo: e.message });
    }

    const base = construirPrompt(t, (ruta) => seguridad.leerTexto(ruta).contenido, plantilla);
    const max = Math.min(t.max_rondas ?? 3, MAX_RONDAS);
    const ext = path.extname(t.salida);
    const raizNombre = t.salida.slice(0, t.salida.length - ext.length);
    let prompt = base;
    let fallos = '';
    let bytes_generados = 0;
    for (let ronda = 1; ronda <= max; ronda++) {
      let e;
      try {
        const nombre = `${raizNombre}_r${ronda}${plantilla !== undefined ? '.fragmento' : ''}${ext}`;
        const { id } = await gestor.iniciar({ modelo: t.modelo, instruccion: prompt, archivo_salida: nombre, solo_codigo: true });
        e = await esperarTarea(id);
      } catch (err) {
        return fin({ ok: false, rondas: ronda, error: err.message, bytes_generados });
      }
      if (e.estado !== 'listo') return fin({ ok: false, rondas: ronda, error: e.error, bytes_generados });
      bytes_generados += e.bytes ?? 0;
      tokens_locales.entrada += e.tokens?.entrada ?? 0;
      tokens_locales.salida += e.tokens?.salida ?? 0;
      const entregado = fs.readFileSync(path.join(seguridad.raiz, e.archivo), 'utf8');
      let archivo = e.archivo;
      try {
        if (plantilla !== undefined) archivo = await guardarEnsamblado(e.archivo, ensamblar(plantilla, entregado), ext);
      } catch (err) {
        return fin({ ok: false, rondas: ronda, error: `No se pudo ensamblar: ${err.message}`, bytes_generados });
      }
      const absoluto = path.join(seguridad.raiz, archivo);
      const contenido = fs.readFileSync(absoluto, 'utf8');
      const lista = t.comprobar ? comprobar(contenido, t.comprobar, { ids: t.tipo === 'html' ? t.ids : [] }) : [];
      const v = lista.length === 0 && t.verificador ? await correr(t.verificador, absoluto, seguridad.raiz) : { ok: lista.length === 0, salida: '' };
      if (v.ok) return fin({ ok: true, rondas: ronda, archivo, bytes_generados });
      fallos = lista.length ? lista.join('\n') : filtrarFallos(v.salida);
      prompt = construirCorreccion(base, entregado, fallos);
    }
    return fin({ ok: false, rondas: max, fallos: fallos.split('\n').slice(0, 5), bytes_generados });
  }

  // Escribe el archivo ensamblado junto al fragmento (x_r1.fragmento.html -> x_r1.html) y lo confirma.
  async function guardarEnsamblado(archivoFragmento, contenido, ext) {
    const final = `${archivoFragmento.slice(0, archivoFragmento.length - `.fragmento${ext}`.length)}${ext}`;
    seguridad.escribirEntrega(final, contenido);
    try {
      const e = await git?.estado();
      if (e?.activo && e.repo) await git.confirmar([final], `ensamblado: ${final}`);
    } catch {
      /* sin commit el archivo igual queda en entregas/ */
    }
    return final;
  }

  // Espera a que la promesa termine, como mucho esperar_s segundos.
  const esperarHasta = (promesa, esperar_s) =>
    esperar_s > 0 ? Promise.race([promesa, new Promise((r) => setTimeout(r, Math.min(esperar_s, MAX_ESPERA_S) * 1000).unref?.())]) : null;

  // Los trabajos de un lote se ejecutan de a uno (y el gestor ya serializa los modelos).
  // Con esperar_s > 0 la llamada no vuelve hasta que el lote termina (o se cumple ese plazo):
  // así Claude hace una sola llamada en vez de consultar el estado una y otra vez.
  async function iniciarLote(trabajos, { esperar_s = 0 } = {}) {
    if (!Array.isArray(trabajos) || trabajos.length === 0) throw new Error('trabajos debe ser una lista no vacía.');
    const id = `lote-${crypto.randomBytes(3).toString('hex')}`;
    const lote = { id, estado: 'ejecutando', total: trabajos.length, resultados: [] };
    lotes.set(id, lote);
    lote.promesa = (async () => {
      for (const t of trabajos) lote.resultados.push(await ejecutarTrabajo(t));
      lote.estado = 'listo';
    })().catch((e) => {
      lote.estado = 'error';
      lote.error = e.message;
    });
    if (esperar_s > 0) return estadoLote(id, { esperar_s });
    return { id, estado: lote.estado, total: lote.total };
  }

  async function estadoLote(id, { esperar_s = 0 } = {}) {
    const l = lotes.get(id);
    if (!l) throw new Error(`No existe el lote "${id}" en esta sesión.`);
    await esperarHasta(l.promesa, esperar_s);
    const { promesa, ...datos } = l;
    void promesa;
    const ok = l.resultados.filter((r) => r.ok).length;
    const sumar = (f) => l.resultados.reduce((s, r) => s + (f(r) ?? 0), 0);
    return {
      ...datos,
      hechos: l.resultados.length,
      aciertos: ok,
      tokens_locales: { entrada: sumar((r) => r.tokens_locales?.entrada), salida: sumar((r) => r.tokens_locales?.salida) },
      tokens_claude_aprox: sumar((r) => r.tokens_claude_aprox),
    };
  }

  return { ejecutarTrabajo, iniciarLote, estadoLote };
}
