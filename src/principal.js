#!/usr/bin/env node
// Punto de entrada: arranca el servidor MCP por stdio. Los mensajes van a stderr; stdout es solo del protocolo.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { crearServidor, leerConfig } from './servidor.js';

try {
  const { servidor } = crearServidor(leerConfig());
  await servidor.connect(new StdioServerTransport());
  console.error('orquestador-local listo');
} catch (e) {
  console.error(`orquestador-local: ${e.message}`);
  process.exit(1);
}
