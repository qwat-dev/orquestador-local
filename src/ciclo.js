#!/usr/bin/env node
// Ciclo verificado: lanza una tarea, ejecuta un verificador y, si falla, reintenta con los fallos exactos.
// Uso: ORQ_CARPETA=<repo> node src/ciclo.js trabajos.json   (una lista de trabajos, se ejecutan de a uno)
// Cada trabajo: { modelo, rol, tarea, ids?, referencia?, reglas?, salida, verificador, max_rondas?, tipo? }
// "verificador" es un comando; {archivo} se reemplaza por la ruta absoluta de la entrega. Exit 0 = pasa.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { crearSeguridad } from './seguridad.js';
import { crearOllama } from './ollama.js';
import { crearGit } from './git.js';
import { crearGestor } from './tareas.js';
import { leerConfig } from './servidor.js';

const REGLAS_COMUNES = {
  html: [
    'Un unico archivo HTML completo (<!DOCTYPE html>, <html lang="es">, <meta charset="utf-8">, <title>) con <style> y <script> dentro si hace falta. Sin http/https.',
    'Usa EXACTAMENTE los ids indicados y ninguno mas. Diseno simple, fondo claro, sans-serif, contenedor centrado de max 640px, colores verdes.',
    'Con boton: getElementById y boton.addEventListener(\'click\', ...). Sin onclick en el HTML.',
    'Cada salida de la pagina contiene SOLO el valor pedido, sin etiquetas ni prefijos como "Resultado:" y sin texto extra. Asigna con textContent.',
    'Si comparas con umbrales, usa el valor sin redondear (el redondeo es solo para mostrar). Los floats de JS pueden dar 0.19999999999999998: redondea a 9 decimales antes de comparar.',
  ],
  texto: ['Responde solo con el entregable pedido, sin introduccion ni cierre.'],
  codigo: ['Usa SOLO nombres y firmas indicados. No inventes funciones.'],
};
const BLOQUE = { html: 'html', texto: 'markdown', codigo: '' };

export function construirPrompt(j) {
  const tipo = j.tipo ?? 'html';
  const reglas = [...(REGLAS_COMUNES[tipo] ?? []), ...(j.reglas ?? [])].map((r, i) => `  ${i + 1}. ${r}`).join('\n');
  const lineas = [`ROL: ${j.rol}`, `TAREA: ${j.tarea}`];
  if (j.ids?.length) lineas.push(`IDS EXACTOS: ${j.ids.join(', ')}`);
  if (j.referencia?.length) lineas.push(`DATOS DE REFERENCIA (verdad, calculados con codigo; no recalcules):\n${j.referencia.map((r) => `  ${r}`).join('\n')}`);
  lineas.push(`REGLAS:\n${reglas}`);
  lineas.push(`FORMATO DE SALIDA: un unico bloque de codigo ${BLOQUE[tipo]} con el archivo completo. Nada antes ni despues.`);
  lineas.push('AUTOCHEQUEO: ids exactos presentes; cada resultado igual a DATOS DE REFERENCIA; sin prefijos.');
  return lineas.join('\n');
}

export function construirCorreccion(base, anterior, fallos) {
  return `${base}\n\nTU ENTREGA ANTERIOR:\n${anterior}\nFALLOS EXACTOS DETECTADOS POR EL VERIFICADOR:\n${fallos}\nCorrige SOLO esos fallos y devuelve el archivo completo en un bloque de codigo.`;
}

export async function ejecutarTrabajo(gestor, raiz, j) {
  const base = construirPrompt(j);
  const max = j.max_rondas ?? 3;
  let prompt = base;
  let ultimo = null;
  let fallos = '';
  const t0 = Date.now();
  for (let ronda = 1; ronda <= max; ronda++) {
    const nombre = `${path.basename(j.salida, path.extname(j.salida))}_r${ronda}${path.extname(j.salida)}`;
    const { id } = await gestor.iniciar({ modelo: j.modelo, instruccion: prompt, archivo_salida: nombre, solo_codigo: true, razonar: false });
    let e;
    do {
      await new Promise((r) => setTimeout(r, 1500));
      e = gestor.estado(id);
    } while (e.estado === 'en_cola' || e.estado === 'ejecutando');
    if (e.estado !== 'listo') return { modelo: j.modelo, salida: j.salida, ok: false, rondas: ronda, error: e.error };
    ultimo = path.join(raiz, e.archivo);
    try {
      execSync(j.verificador.replaceAll('{archivo}', ultimo), { cwd: raiz, stdio: 'pipe', timeout: 30000 });
      if (j.destino) {
        fs.mkdirSync(path.dirname(path.join(raiz, j.destino)), { recursive: true });
        fs.copyFileSync(ultimo, path.join(raiz, j.destino));
      }
      return { modelo: j.modelo, salida: j.salida, ok: true, rondas: ronda, segundos: Math.round((Date.now() - t0) / 1000) };
    } catch (err) {
      fallos = `${err.stdout ?? ''}${err.stderr ?? ''}`.trim().slice(0, 1500) || err.message;
      prompt = construirCorreccion(base, fs.readFileSync(ultimo, 'utf8'), fallos);
    }
  }
  return { modelo: j.modelo, salida: j.salida, ok: false, rondas: max, ultimos_fallos: fallos.split('\n').slice(0, 3) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = leerConfig();
  const seguridad = crearSeguridad(config.carpeta);
  const gestor = crearGestor({
    seguridad,
    ollama: crearOllama({ url: config.ollamaUrl, keepAlive: config.keepAlive }),
    git: crearGit({ raiz: seguridad.raiz, activo: config.git, permitirPrincipal: config.permitirPrincipal }),
    modelosPermitidos: config.modelos,
    tiempoMaxMs: config.tiempoMaxMs,
  });
  const trabajos = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const res = [];
  for (const j of trabajos) res.push(await ejecutarTrabajo(gestor, seguridad.raiz, j)); // de a uno
  console.log(JSON.stringify(res));
}
