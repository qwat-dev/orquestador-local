// Reglas de seguridad: todo ocurre dentro de la carpeta del proyecto.
// Lectura: cualquier archivo de texto permitido. Escritura: solo dentro de "entregas/" y nunca se sobrescribe.
import fs from 'node:fs';
import path from 'node:path';

// Rutas que nunca se leen ni se escriben. Sin distinguir mayúsculas: en macOS y Windows ".ENV" es el mismo archivo que ".env".
const PROHIBIDOS = [
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)node_modules(\/|$)/i,
  /(^|\/)\.env/i,
  /(^|\/)\.dev\.vars/i,
  /(^|\/)\.(ssh|aws|gnupg|kube)(\/|$)/i,
  /(^|\/)\.(npmrc|netrc|pgpass|htpasswd|git-credentials)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /(^|\/)credentials(\.[a-z0-9]+)?$/i,
];

export const MAX_BYTES_ARCHIVO = 100 * 1024;

export function crearSeguridad(raiz) {
  const raizReal = fs.realpathSync(raiz);

  // Valida una ruta relativa escrita por quien llama (sin tocar el disco).
  function normalizar(rel) {
    if (typeof rel !== 'string' || rel.trim() === '') throw new Error('La ruta está vacía.');
    if (rel.includes('\0')) throw new Error('La ruta contiene caracteres no válidos.');
    const limpia = rel.replaceAll('\\', '/');
    if (path.posix.isAbsolute(limpia) || /^[a-zA-Z]:/.test(limpia)) {
      throw new Error('Solo se aceptan rutas relativas a la carpeta del proyecto.');
    }
    const norm = path.posix.normalize(limpia);
    if (norm === '.' || norm === '..' || norm.startsWith('../')) {
      throw new Error(`La ruta "${rel}" sale de la carpeta del proyecto o no apunta a un archivo.`);
    }
    if (PROHIBIDOS.some((r) => r.test(norm))) throw new Error(`La ruta "${rel}" no está permitida.`);
    return norm;
  }

  // Comprueba que una ruta real (ya resuelta) esté dentro del proyecto y no sea sensible.
  function relativaReal(abs) {
    const rel = path.relative(raizReal, abs);
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('La ruta resuelve fuera de la carpeta del proyecto.');
    }
    const relPosix = rel.split(path.sep).join('/');
    if (PROHIBIDOS.some((r) => r.test(relPosix))) throw new Error(`La ruta "${relPosix}" no está permitida.`);
    return relPosix;
  }

  function leerTexto(rel) {
    const norm = normalizar(rel);
    let real;
    try {
      real = fs.realpathSync(path.join(raizReal, norm));
    } catch {
      throw new Error(`No existe el archivo "${norm}".`);
    }
    relativaReal(real);
    const st = fs.statSync(real);
    if (!st.isFile()) throw new Error(`"${norm}" no es un archivo.`);
    if (st.size > MAX_BYTES_ARCHIVO) throw new Error(`"${norm}" pesa más de ${MAX_BYTES_ARCHIVO / 1024} KB.`);
    const buf = fs.readFileSync(real);
    if (buf.includes(0)) throw new Error(`"${norm}" no es un archivo de texto.`);
    return { ruta: norm, contenido: buf.toString('utf8') };
  }

  // Escribe un archivo nuevo dentro de "entregas/". Falla si ya existe o si algún tramo es un enlace simbólico.
  function escribirEntrega(rel, contenido) {
    const norm = normalizar(rel);
    if (!norm.startsWith('entregas/')) throw new Error('Las entregas solo se escriben dentro de "entregas/".');

    const raizEntregas = path.join(raizReal, 'entregas');
    if (fs.existsSync(raizEntregas) && fs.lstatSync(raizEntregas).isSymbolicLink()) {
      throw new Error('"entregas" no puede ser un enlace simbólico.');
    }
    fs.mkdirSync(raizEntregas, { recursive: true });
    const entregasReal = fs.realpathSync(raizEntregas);
    relativaReal(entregasReal);

    const partes = norm.slice('entregas/'.length).split('/');
    const nombreArchivo = partes.pop();
    let actual = entregasReal;
    for (const parte of partes) {
      actual = path.join(actual, parte);
      if (fs.existsSync(actual)) {
        if (fs.lstatSync(actual).isSymbolicLink()) throw new Error(`"${parte}" es un enlace simbólico; no se escribe a través de él.`);
      } else {
        fs.mkdirSync(actual);
      }
    }
    try {
      fs.writeFileSync(path.join(actual, nombreArchivo), contenido, { flag: 'wx' });
    } catch (e) {
      if (e.code === 'EEXIST') throw new Error(`Ya existe "${norm}"; no se sobrescribe.`);
      throw e;
    }
    return norm;
  }

  return { raiz: raizReal, normalizar, leerTexto, escribirEntrega };
}
