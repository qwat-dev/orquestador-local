// Prompts estructurados. Lección de las pruebas: los modelos copian bien y calculan mal,
// así que el prompt lleva los valores de referencia (calculados con código) y reglas fijas por tipo.
import fs from 'node:fs';

const REGLAS = {
  html: [
    'Un único archivo HTML completo (<!DOCTYPE html>, <html lang="es">, <meta charset="utf-8">, <title>) con <style> y <script> dentro si hace falta. Sin http/https.',
    'Usa EXACTAMENTE los ids indicados y ninguno más.',
    "Con botón: getElementById y boton.addEventListener('click', ...). Sin onclick en el HTML.",
    'Cada salida de la página contiene SOLO el valor pedido, sin etiquetas ni prefijos como "Resultado:". Asigna con textContent.',
    'Al comparar con umbrales usa el valor sin redondear; redondea a 9 decimales antes de comparar (los floats de JS dan 0.19999999999999998).',
  ],
  tests: ['Cada valor esperado sale SOLO de DATOS DE REFERENCIA; no agregues casos.', 'Importa todo lo que uses (por ejemplo pytest).', 'Compara floats con tolerancia (pytest.approx).'],
  portar: ['Mismos nombres (en la convención del lenguaje destino), mismos criterios y mismos mensajes de error.', 'Tipos explícitos.'],
  redaccion: ['Usa SOLO los nombres y cifras de las entradas y de DATOS DE REFERENCIA.', 'Sin introducción ni cierre.'],
  boilerplate: ['Sigue la plantilla al pie de la letra; solo cambia lo que indica cada fila de datos.'],
};
const BLOQUE = { html: 'html', redaccion: 'markdown' };

export const MARCA_CONTENIDO = '{{contenido}}';

// Sustituye {{clave}} por su valor en la plantilla. {{contenido}} lo llena el modelo, no estos valores.
export function aplicarValores(plantilla, valores = {}) {
  let r = plantilla;
  for (const [k, v] of Object.entries(valores)) {
    if (!/^[a-z_]+$/.test(k) || k === 'contenido') throw new Error(`Valor de plantilla no válido: "${k}" (solo a-z y _, y no "contenido").`);
    r = r.replaceAll(`{{${k}}}`, String(v));
  }
  const sobrantes = [...new Set(r.match(/\{\{[a-z_]+\}\}/g) ?? [])].filter((m) => m !== MARCA_CONTENIDO);
  if (sobrantes.length) throw new Error(`La plantilla tiene marcas sin valor: ${sobrantes.join(', ')}.`);
  if (r.split(MARCA_CONTENIDO).length !== 2) throw new Error(`La plantilla debe tener exactamente una marca ${MARCA_CONTENIDO}.`);
  return r;
}

// Arma el archivo final: la plantilla con el fragmento del modelo en {{contenido}}.
export const ensamblar = (plantilla, fragmento) => plantilla.replace(MARCA_CONTENIDO, () => fragmento.trimEnd());

// leer: función que devuelve el contenido de una ruta (ya validada por quien llama).
// plantilla: texto de la plantilla con los valores ya aplicados, si el trabajo usa una.
export function construirPrompt(t, leer = (ruta) => fs.readFileSync(ruta, 'utf8'), plantilla) {
  let base = REGLAS[t.tipo] ?? [];
  if (plantilla !== undefined) {
    base = [
      `Devuelve SOLO el fragmento que reemplaza ${MARCA_CONTENIDO} en la PLANTILLA. No repitas <!DOCTYPE>, <head>, encabezado, pie ni nada que ya esté en la plantilla.`,
      ...base.slice(t.tipo === 'html' ? 1 : 0),
    ];
  }
  const reglas = [...base, ...(t.reglas ?? [])].map((r, i) => `  ${i + 1}. ${r}`).join('\n');
  const partes = [`ROL: ${t.rol ?? 'especialista'}`, `TAREA: ${t.tarea}`];
  if (t.ids?.length) partes.push(`IDS EXACTOS: ${t.ids.join(', ')}`);
  if (t.referencia?.length) partes.push(`DATOS DE REFERENCIA (verdad, calculados con código; cópialos, no recalcules):\n${t.referencia.map((r) => `  ${r}`).join('\n')}`);
  if (plantilla !== undefined) partes.push(`--- PLANTILLA (contexto: tu salida va donde dice ${MARCA_CONTENIDO}; usa sus clases CSS) ---\n${plantilla}\n--- FIN PLANTILLA ---`);
  for (const ruta of t.entradas ?? []) partes.push(`--- ENTRADA ${ruta} ---\n${leer(ruta)}\n--- FIN ${ruta} ---`);
  partes.push(`REGLAS:\n${reglas}`);
  const que = plantilla !== undefined ? `solo el fragmento para ${MARCA_CONTENIDO}` : 'el archivo completo';
  partes.push(`FORMATO DE SALIDA: un único bloque de código ${BLOQUE[t.tipo] ?? ''} con ${que}. Nada antes ni después.`.replace('  ', ' '));
  partes.push('AUTOCHEQUEO: nombres e ids exactos; cada resultado igual a DATOS DE REFERENCIA; formato exacto.');
  return partes.join('\n');
}

export function construirCorreccion(base, anterior, fallos) {
  return `${base}\n\nTU ENTREGA ANTERIOR:\n${anterior}\nFALLOS EXACTOS DETECTADOS POR EL VERIFICADOR:\n${fallos}\nCorrige SOLO esos fallos y devuelve lo mismo que antes (completo) en un bloque de código.`;
}
