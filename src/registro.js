// Registro de mediciones: una línea JSON por trabajo en entregas/registro.jsonl.
// Sirve para saber, con datos y no con impresiones, qué modelo rinde en qué tipo de tarea.
import fs from 'node:fs';
import path from 'node:path';

export function crearRegistro(raiz, ahora = () => Date.now()) {
  const archivo = path.join(raiz, 'entregas', 'registro.jsonl');

  function anotar(entrada) {
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    if (fs.existsSync(archivo) && fs.lstatSync(archivo).isSymbolicLink()) throw new Error('registro.jsonl es un enlace simbólico.');
    fs.appendFileSync(archivo, `${JSON.stringify({ fecha: new Date(ahora()).toISOString(), ...entrada })}\n`);
  }

  function leer() {
    if (!fs.existsSync(archivo)) return [];
    return fs.readFileSync(archivo, 'utf8').split('\n').filter(Boolean).flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });
  }

  // Resumen por modelo y tipo: trabajos, aciertos, tasa, rondas medias, bytes de Claude vs. generados.
  function resumir({ tipo } = {}) {
    const grupos = {};
    for (const e of leer()) {
      if (e.rechazado || (tipo && e.tipo !== tipo)) continue;
      const k = `${e.modelo}|${e.tipo}`;
      const g = (grupos[k] ??= { modelo: e.modelo, tipo: e.tipo, trabajos: 0, aciertos: 0, rondas: 0, bytes_claude: 0, bytes_generados: 0, tokens_claude_aprox: 0, tokens_locales_entrada: 0, tokens_locales_salida: 0 });
      g.trabajos += 1;
      g.aciertos += e.ok ? 1 : 0;
      g.rondas += e.rondas ?? 0;
      g.bytes_claude += e.bytes_trabajo ?? 0;
      g.bytes_generados += e.bytes_generados ?? 0;
      g.tokens_claude_aprox += e.tokens_claude_aprox ?? 0;
      g.tokens_locales_entrada += e.tokens_locales?.entrada ?? 0;
      g.tokens_locales_salida += e.tokens_locales?.salida ?? 0;
    }
    return Object.values(grupos).map((g) => ({
      ...g,
      tasa: Math.round((g.aciertos / g.trabajos) * 100) / 100,
      rondas_media: Math.round((g.rondas / g.trabajos) * 10) / 10,
    }));
  }

  return { anotar, leer, resumir, archivo };
}
