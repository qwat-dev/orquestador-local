// Gestor de tareas: cola serial (una a la vez), entregas en "entregas/" y commit de cada una.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_INSTRUCCION = 20000;
const MAX_ENTRADAS = 10;
const MAX_TOTAL_ENTRADAS = 300 * 1024;
const MAX_BYTES_SALIDA = 1024 * 1024;
const PATRON_ID = /^\d{8}-\d{6}-[a-f0-9]{4}$/;

const limpiarNombre = (s) => s.replace(/[^a-zA-Z0-9._-]/g, '_');

// Si el modelo envuelve la respuesta en un bloque de código, se queda solo con el contenido.
export function extraerCodigo(texto) {
  const m = texto.match(/```[\w+#.-]*[ \t]*\r?\n([\s\S]*?)```/);
  return `${(m ? m[1] : texto).trim()}\n`;
}

function construirPrompt(instruccion, entradas) {
  if (entradas.length === 0) return instruccion;
  const bloques = entradas.map((e) => `--- Archivo: ${e.ruta} ---\n${e.contenido}\n--- Fin de ${e.ruta} ---`);
  return `${instruccion}\n\n${bloques.join('\n\n')}`;
}

function contarLineas(texto) {
  return texto.split('\n').length - (texto.endsWith('\n') ? 1 : 0);
}

export function crearGestor({ seguridad, ollama, git, modelosPermitidos, tiempoMaxMs = 600000, ahora = () => Date.now() }) {
  const tareas = new Map();
  const cola = [];
  let ocupado = false;

  function resumen(t) {
    return {
      id: t.id,
      estado: t.estado,
      modelo: t.modelo,
      archivo: t.archivo ?? null,
      bytes: t.bytes ?? null,
      lineas: t.lineas ?? null,
      segundos: t.segundos ?? null,
      commit: t.commit ?? null,
      advertencias: t.advertencias,
      error: t.error ?? null,
      tokens: t.tokens ?? null,
    };
  }

  function nuevoId() {
    const marca = new Date(ahora()).toISOString().replace(/[-:T]/g, '').slice(0, 14);
    for (;;) {
      const id = `${marca.slice(0, 8)}-${marca.slice(8)}-${crypto.randomBytes(2).toString('hex')}`;
      if (!tareas.has(id)) return id;
    }
  }

  async function iniciar({
    modelo,
    instruccion,
    archivos_entrada = [],
    archivo_salida,
    formato = 'texto',
    solo_codigo = false,
    razonar = false,
    opciones,
  }) {
    if (!modelosPermitidos.includes(modelo)) {
      throw new Error(`Modelo "${modelo}" no permitido. Permitidos: ${modelosPermitidos.join(', ')}.`);
    }
    if (typeof instruccion !== 'string' || instruccion.trim() === '') throw new Error('La instrucción está vacía.');
    if (instruccion.length > MAX_INSTRUCCION) throw new Error(`La instrucción supera ${MAX_INSTRUCCION} caracteres.`);
    if (archivos_entrada.length > MAX_ENTRADAS) throw new Error(`Máximo ${MAX_ENTRADAS} archivos de entrada.`);

    const salida = seguridad.normalizar(archivo_salida);
    const entradas = archivos_entrada.map((r) => seguridad.leerTexto(r));
    const total = entradas.reduce((s, e) => s + Buffer.byteLength(e.contenido), 0);
    if (total > MAX_TOTAL_ENTRADAS) throw new Error(`Los archivos de entrada suman más de ${MAX_TOTAL_ENTRADAS / 1024} KB.`);
    await git.verificar();

    const t = {
      id: nuevoId(),
      modelo,
      instruccion,
      entradas: entradas.map((e) => e.ruta),
      prompt: construirPrompt(instruccion, entradas),
      salida,
      formato,
      solo_codigo,
      razonar,
      opciones,
      estado: 'en_cola',
      advertencias: [],
      ctl: new AbortController(),
      creada: ahora(),
    };
    tareas.set(t.id, t);
    cola.push(t);
    arrancar();
    return { id: t.id, estado: t.estado, delante: cola.length - 1 + (ocupado ? 1 : 0) };
  }

  async function arrancar() {
    if (ocupado) return;
    ocupado = true;
    try {
      while (cola.length > 0) {
        const t = cola.shift();
        if (t.estado === 'en_cola') await ejecutar(t);
      }
    } finally {
      ocupado = false;
    }
  }

  async function ejecutar(t) {
    t.estado = 'ejecutando';
    const inicio = ahora();
    try {
      await ollama.descargarOtros(t.modelo);
      const r = await ollama.generar({
        modelo: t.modelo,
        prompt: t.prompt,
        razonar: t.razonar,
        formato: t.formato,
        opciones: t.opciones,
        ms: tiempoMaxMs,
        senal: t.ctl.signal,
      });
      const texto = t.solo_codigo ? extraerCodigo(r.texto) : r.texto;
      if (texto.trim() === '') throw new Error('El modelo devolvió una respuesta vacía.');
      if (Buffer.byteLength(texto) > MAX_BYTES_SALIDA) throw new Error(`La respuesta del modelo supera ${MAX_BYTES_SALIDA / 1024} KB; no se guarda.`);
      if (t.formato === 'json') {
        try {
          JSON.parse(texto);
        } catch {
          t.advertencias.push('La salida no es JSON válido.');
        }
      }
      if (r.razonoAunqueSeApago) t.advertencias.push('El modelo razonó aunque se pidió apagarlo.');

      const base = `entregas/${t.id}/${limpiarNombre(t.modelo)}`;
      t.archivo = seguridad.escribirEntrega(`${base}/${t.salida}`, texto);
      t.bytes = Buffer.byteLength(texto);
      t.tokens = r.tokens ?? null;
      t.lineas = contarLineas(texto);
      t.segundos = Math.round((ahora() - inicio) / 100) / 10;

      const meta = {
        id: t.id,
        modelo: t.modelo,
        instruccion: t.instruccion,
        archivos_entrada: t.entradas,
        archivo: t.archivo,
        formato: t.formato,
        bytes: t.bytes,
        lineas: t.lineas,
        segundos: t.segundos,
        advertencias: t.advertencias,
        tokens: t.tokens,
        creada: new Date(t.creada).toISOString(),
      };
      seguridad.escribirEntrega(`entregas/${t.id}/tarea.json`, `${JSON.stringify(meta, null, 2)}\n`);

      try {
        const e = await git.estado();
        if (e.activo && e.repo) t.commit = await git.confirmar([`entregas/${t.id}`], `entrega(${t.modelo}): ${t.id}`);
      } catch (e) {
        t.advertencias.push(`No se pudo hacer commit: ${e.message}`);
      }
      // "listo" solo después del commit, para que quien consulte el estado vea ya el hash.
      t.estado = 'listo';
    } catch (e) {
      t.estado = t.ctl.signal.aborted ? 'cancelada' : 'error';
      t.error = e.message;
      t.segundos = Math.round((ahora() - inicio) / 100) / 10;
    }
  }

  function cancelar(id) {
    const t = tareas.get(id);
    if (!t) throw new Error(`No existe la tarea "${id}" en esta sesión.`);
    if (t.estado === 'en_cola') {
      t.estado = 'cancelada';
      const i = cola.indexOf(t);
      if (i >= 0) cola.splice(i, 1);
    } else if (t.estado === 'ejecutando') {
      t.ctl.abort(new Error('Tarea cancelada.'));
    }
    return resumen(t);
  }

  function leerMeta(id) {
    if (!PATRON_ID.test(id)) return null;
    try {
      const m = JSON.parse(seguridad.leerTexto(`entregas/${id}/tarea.json`).contenido);
      return { id: m.id, estado: 'listo', modelo: m.modelo, archivo: m.archivo, bytes: m.bytes, lineas: m.lineas, segundos: m.segundos, commit: null, advertencias: m.advertencias ?? [], error: null, tokens: m.tokens ?? null };
    } catch {
      return null;
    }
  }

  function estado(id) {
    const t = tareas.get(id);
    if (t) return resumen(t);
    const m = leerMeta(id);
    if (m) return m;
    throw new Error(`No existe la tarea "${id}".`);
  }

  function listar(limite = 20) {
    const ids = new Set(tareas.keys());
    const dir = path.join(seguridad.raiz, 'entregas');
    if (fs.existsSync(dir)) {
      for (const n of fs.readdirSync(dir)) if (PATRON_ID.test(n)) ids.add(n);
    }
    return [...ids].sort().reverse().slice(0, limite).map((id) => estado(id));
  }

  return { iniciar, estado, cancelar, listar };
}
