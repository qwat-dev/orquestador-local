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

// raiz: carpeta desde la que se leen las entradas (ya validadas por quien llama).
export function construirPrompt(t, leer = (ruta) => fs.readFileSync(ruta, 'utf8')) {
  const reglas = [...(REGLAS[t.tipo] ?? []), ...(t.reglas ?? [])].map((r, i) => `  ${i + 1}. ${r}`).join('\n');
  const partes = [`ROL: ${t.rol ?? 'especialista'}`, `TAREA: ${t.tarea}`];
  if (t.ids?.length) partes.push(`IDS EXACTOS: ${t.ids.join(', ')}`);
  if (t.referencia?.length) partes.push(`DATOS DE REFERENCIA (verdad, calculados con código; cópialos, no recalcules):\n${t.referencia.map((r) => `  ${r}`).join('\n')}`);
  for (const ruta of t.entradas ?? []) partes.push(`--- ENTRADA ${ruta} ---\n${leer(ruta)}\n--- FIN ${ruta} ---`);
  partes.push(`REGLAS:\n${reglas}`);
  partes.push(`FORMATO DE SALIDA: un único bloque de código ${BLOQUE[t.tipo] ?? ''} con el archivo completo. Nada antes ni después.`.replace('  ', ' '));
  partes.push('AUTOCHEQUEO: nombres e ids exactos; cada resultado igual a DATOS DE REFERENCIA; formato exacto.');
  return partes.join('\n');
}

export function construirCorreccion(base, anterior, fallos) {
  return `${base}\n\nTU ENTREGA ANTERIOR:\n${anterior}\nFALLOS EXACTOS DETECTADOS POR EL VERIFICADOR:\n${fallos}\nCorrige SOLO esos fallos y devuelve el archivo completo en un bloque de código.`;
}
