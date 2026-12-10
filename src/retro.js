// Retroalimentación al modelo. Lección: la cola de un traceback de pytest no le sirve;
// sí le sirven las líneas con el fallo concreto (FAILED, assert, E ..., esperado, falta).
const UTIL = /(FAILED|FALLA|Error|assert|^E\s|esperado|falta|debe|expected|\bnot\b.*\bfound\b)/i;
const RUIDO = /^(=+|_+|\s*$|\s*\.\.\.|platform |rootdir|plugins|collected )/;

export function filtrarFallos(texto, max = 1500) {
  const lineas = String(texto).split('\n').map((l) => l.trimEnd());
  const utiles = [...new Set(lineas.filter((l) => UTIL.test(l) && !RUIDO.test(l)).map((l) => l.trim()))];
  const elegidas = utiles.length ? utiles : lineas.filter((l) => !RUIDO.test(l)).slice(-15);
  let salida = '';
  for (const l of elegidas) {
    if (salida.length + l.length + 1 > max) break;
    salida += `${l}\n`;
  }
  return salida.trim() || 'El verificador falló sin mensaje.';
}
