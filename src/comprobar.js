// Verificador genérico declarativo: comprueba un archivo de texto (sobre todo HTML) con una
// especificación corta en JSON, sin escribir un script por tarea. Devuelve la lista de fallos
// (vacía = pasa), redactados para que el modelo los entienda y corrija.

const escaparRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contar = (texto, sub) => (sub ? texto.split(sub).length - 1 : 0);
// Texto visible aproximado: sin <script>, <style> ni etiquetas (los atributos quedan fuera).
const textoVisible = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ');

const CLAVES = ['contiene', 'no_contiene', 'ids', 'cuenta', 'enlaces', 'regex', 'sin_urls_externas'];

export function validarComprobar(c) {
  if (c === undefined) return;
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error('comprobar debe ser un objeto.');
  const desconocidas = Object.keys(c).filter((k) => !CLAVES.includes(k));
  if (desconocidas.length) throw new Error(`comprobar: claves desconocidas ${desconocidas.join(', ')}. Válidas: ${CLAVES.join(', ')}.`);
  for (const k of ['contiene', 'no_contiene', 'ids', 'enlaces', 'regex']) {
    if (c[k] !== undefined && (!Array.isArray(c[k]) || c[k].some((x) => typeof x !== 'string'))) throw new Error(`comprobar.${k} debe ser una lista de textos.`);
  }
  if (c.cuenta !== undefined && (typeof c.cuenta !== 'object' || Object.values(c.cuenta).some((n) => !Number.isInteger(n) || n < 0))) {
    throw new Error('comprobar.cuenta debe ser { "texto": cantidad }.');
  }
  for (const r of c.regex ?? []) new RegExp(r); // lanza si la expresión no es válida
}

// html: contenido del archivo. extra.ids: ids del trabajo, que se comprueban también.
export function comprobar(html, c = {}, extra = {}) {
  const fallos = [];
  for (const s of c.contiene ?? []) if (!html.includes(s)) fallos.push(`FALLA: falta el texto exacto: ${s}`);
  for (const s of c.no_contiene ?? []) if (html.includes(s)) fallos.push(`FALLA: no debe aparecer: ${s}`);
  for (const id of [...new Set([...(c.ids ?? []), ...(extra.ids ?? [])])]) {
    const n = (html.match(new RegExp(`\\bid=["']${escaparRegex(id)}["']`, 'g')) || []).length;
    if (n !== 1) fallos.push(`FALLA: el id "${id}" debe aparecer exactamente 1 vez (aparece ${n}).`);
  }
  for (const [sub, n] of Object.entries(c.cuenta ?? {})) {
    const real = contar(html, sub);
    if (real !== n) fallos.push(`FALLA: "${sub}" debe aparecer exactamente ${n} veces (aparece ${real}).`);
  }
  const visible = textoVisible(html);
  for (const href of c.enlaces ?? []) {
    if (!new RegExp(`<a\\b[^>]*\\bhref=["']${escaparRegex(href)}["']`).test(html)) fallos.push(`FALLA: falta un enlace <a href="${href}">.`);
    // Error típico: copiar la ruta como texto en vez de convertirla en enlace.
    if (visible.includes(href)) fallos.push(`FALLA: "${href}" aparece como texto visible; debe ser solo el href de un <a>.`);
  }
  for (const r of c.regex ?? []) if (!new RegExp(r).test(html)) fallos.push(`FALLA: no cumple la expresión ${r}`);
  if (c.sin_urls_externas) {
    const m = html.match(/(?:src|href|url\()\s*=?\s*["']?(https?:\/\/[^"')\s>]+)/i);
    if (m) fallos.push(`FALLA: no se permiten URLs externas (${m[1]}).`);
  }
  return fallos;
}
