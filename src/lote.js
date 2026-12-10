#!/usr/bin/env node
// Ejecuta un lote de trabajos por consola, sin pasar por MCP (útil para medir y probar).
// Uso: ORQ_CARPETA=<repo> node src/lote.js trabajos.json
// Está aparte de ciclo.js porque servidor.js importa ciclo.js: importarlo desde ahí lo bloqueaba.
import fs from 'node:fs';
import { crearServidor, leerConfig } from './servidor.js';

const { ciclo } = crearServidor(leerConfig());
const trabajos = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const res = [];
for (const t of trabajos) res.push(await ciclo.ejecutarTrabajo(t));
console.log(JSON.stringify(res));
