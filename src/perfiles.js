// Perfiles de modelos según las pruebas del 2026-12-10 (repo prueba-orquestacion-local, medicion/RESULTADOS.md).
// Pocas muestras: el registro (registro.js) va sumando evidencia y recomendar() la muestra junto al perfil.

// Tipos de tarea. "delegable: false" = no se delega a ningún modelo; se resuelve con código o lo hace Claude.
export const TIPOS = {
  html: { delegable: true, descripcion: 'Página HTML/JS con ids y reglas exactas.' },
  tests: { delegable: true, descripcion: 'Pruebas con valores esperados dados en el prompt.' },
  portar: { delegable: true, descripcion: 'Traducir código existente a otro lenguaje.' },
  redaccion: { delegable: true, descripcion: 'Texto corto con cifras dadas.' },
  boilerplate: { delegable: true, descripcion: 'Código repetitivo y grande a partir de una plantilla.' },
  numerico: { delegable: false, descripcion: 'Lógica numérica fina o con convenciones (signos, redondeos).', motivo: 'Los modelos locales fallaron en 4 de 4 módulos numéricos de prueba. Escríbelo tú.' },
  'resumen-datos': { delegable: false, descripcion: 'Estadísticas o resumen de un archivo de datos.', motivo: 'granite alucinó el resumen de un CSV. Hazlo con un script.' },
};

// apto: tipos con evidencia de éxito. no_apto: tipos con evidencia de fallo.
export const PERFILES = {
  'qwen2.5-coder:7b': {
    apto: ['html', 'tests', 'boilerplate'],
    no_apto: [],
    nota: 'HTML+JS pasó a la primera con reglas comunes; tests pasan si se dan los valores esperados.',
  },
  'medgemma2:e4b': {
    apto: ['portar'],
    no_apto: ['html'],
    nota: 'Portó Python a TypeScript idéntico; en HTML con fórmulas empeoró con más reglas.',
  },
  'nemotron-3-nano:4b-mlx': {
    apto: ['redaccion'],
    no_apto: ['html'],
    nota: 'Redacción correcta con cifras dadas; no respeta ids exactos en HTML.',
  },
  'granite3.1-moe:3b': {
    apto: [],
    no_apto: ['html', 'tests', 'portar', 'redaccion', 'boilerplate'],
    nota: 'Alucinó un resumen y falló una tabla 3 veces. No usar en nada que importe.',
  },
};

// Decide si se puede delegar un tipo de tarea a un modelo. forzar=true salta el perfil (no el tipo).
export function evaluar(modelo, tipo, { forzar = false } = {}) {
  const t = TIPOS[tipo];
  if (!t) return { permitido: false, motivo: `Tipo "${tipo}" desconocido. Tipos: ${Object.keys(TIPOS).join(', ')}.` };
  if (!t.delegable) return { permitido: false, motivo: t.motivo };
  const p = PERFILES[modelo];
  if (forzar || !p) return { permitido: true, advertencia: p ? undefined : `Sin perfil para ${modelo}.` };
  if (p.no_apto.includes(tipo)) {
    return { permitido: false, motivo: `${modelo} no es apto para "${tipo}": ${p.nota}`, recomendados: recomendados(tipo) };
  }
  return { permitido: true, advertencia: p.apto.includes(tipo) ? undefined : `${modelo} no tiene evidencia en "${tipo}".` };
}

export function recomendados(tipo) {
  return Object.entries(PERFILES).filter(([, p]) => p.apto.includes(tipo)).map(([m]) => m);
}
