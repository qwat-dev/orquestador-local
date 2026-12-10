/**
 * Índices de vegetación básicos para análisis de huertos.
 */

/**
 * Calcula el NDVI (Normalized Difference Vegetation Index).
 * NDVI = (NIR - Rojo) / (NIR + Rojo).
 * Devuelve 0.0 si el denominador es 0.
 * @param nir El valor del índice de infrarrojo cercano.
 * @param rojo El valor del índice rojo.
 * @returns El valor del NDVI.
 */
export function ndvi(nir: number, rojo: number): number {
    const d: number = nir + rojo;
    if (d === 0) {
        return 0.0;
    }
    return (nir - rojo) / d;
}

/**
 * Clasifica la cobertura según el valor de NDVI.
 * Clases: 'agua' (<0), 'suelo' (<0.2), 'vegetacion_baja' (<0.5), 'vegetacion_densa' (>=0.5).
 * @param valor El valor del NDVI.
 * @returns La clasificación de la cobertura.
 */
export function clasificarNdvi(valor: number): string {
    if (valor < 0) {
        return "agua";
    }
    if (valor < 0.2) {
        return "suelo";
    }
    if (valor < 0.5) {
        return "vegetacion_baja";
    }
    return "vegetacion_densa";
}

/**
 * Calcula el área en hectáreas a partir de píxeles y la resolución del sensor.
 * Área en hectáreas = (píxeles * resolución_m^2) / 10000.
 * @param pixeles El número de celdas cuadradas.
 * @param resolucion_m La resolución del sensor en metros.
 * @returns El área en hectáreas.
 * @throws {Error} Si pixeles es negativo o resolucion_m es <= 0.
 */
export function areaHa(pixeles: number, resolucion_m: number): number {
    if (pixeles < 0 || resolucion_m <= 0) {
        throw new Error("pixeles >= 0 y resolucion_m > 0");
    }
    return pixeles * resolucion_m ** 2 / 10000;
}

/**
 * Calcula la media de los valores descartando una fracción (recorte) de cada extremo.
 * La fracción de recorte debe estar en el rango [0, 0.5).
 * @param valores La lista de valores numéricos.
 * @param recorte La fracción a descartar de cada extremo (por defecto 0.1).
 * @returns La media de los valores restantes después del recorte.
 * @throws {Error} Si la lista está vacía o el recorte está fuera de rango [0, 0.5).
 */
export function mediaRecortada(valores: number[], recorte: number = 0.1): number {
    if (valores.length === 0) {
        throw new Error("lista vacia");
    }
    if (recorte < 0 || recorte >= 0.5) {
        throw new Error("recorte fuera de rango");
    }
    const v: number[] = [...valores].sort((a, b) => a - b);
    const k: number = Math.floor(v.length * recorte);
    const vRecortada: number[] = v.slice(k, v.length - k);

    if (vRecortada.length === 0) {
        // Esto debería ser raro si el recorte es < 0.5, pero se maneja el caso en que el recorte elimina todos.
        // Basado en el comportamiento original (aunque el original no lo menciona explícitamente en los errores,
        // solo devuelve el resultado si hay elementos).
        return 0.0;
    }

    const suma: number = vRecortada.reduce((acc, val) => acc + val, 0);
    return suma / vRecortada.length;
}
