// Servidor MCP "orquestador-local": reparte tareas a modelos locales de Ollama, de a una,
// y deja cada entrega en la carpeta "entregas/" de un repositorio git.
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { crearSeguridad } from './seguridad.js';
import { crearOllama } from './ollama.js';
import { crearGit } from './git.js';
import { crearGestor } from './tareas.js';

const MODELOS_POR_DEFECTO = ['qwen2.5-coder:7b', 'medgemma2:e4b', 'granite3.1-moe:3b', 'nemotron-3-nano:4b-mlx'];

export function leerConfig(env = process.env) {
  if (!env.ORQ_CARPETA) throw new Error('Falta ORQ_CARPETA (ruta del repositorio del proyecto).');
  return {
    carpeta: path.resolve(env.ORQ_CARPETA),
    ollamaUrl: env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
    modelos: env.ORQ_MODELOS ? env.ORQ_MODELOS.split(',').map((s) => s.trim()).filter(Boolean) : MODELOS_POR_DEFECTO,
    keepAlive: env.ORQ_KEEP_ALIVE ?? '0',
    tiempoMaxMs: Number(env.ORQ_TIEMPO_MAX_S ?? 600) * 1000,
    git: env.ORQ_GIT !== '0',
    permitirPrincipal: env.ORQ_PERMITIR_PRINCIPAL === '1',
  };
}

const responder = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });
const fallar = (e) => ({ isError: true, content: [{ type: 'text', text: e.message }] });
const envolver = (fn) => async (args) => {
  try {
    return responder(await fn(args));
  } catch (e) {
    return fallar(e);
  }
};

export function crearServidor(config, { fetchFn, ahora } = {}) {
  const seguridad = crearSeguridad(config.carpeta);
  const ollama = crearOllama({ url: config.ollamaUrl, keepAlive: config.keepAlive, fetchFn });
  const git = crearGit({ raiz: seguridad.raiz, activo: config.git, permitirPrincipal: config.permitirPrincipal });
  const gestor = crearGestor({ seguridad, ollama, git, modelosPermitidos: config.modelos, tiempoMaxMs: config.tiempoMaxMs, ahora });
  const servidor = new McpServer({ name: 'orquestador-local', version: '0.1.0' });

  servidor.registerTool(
    'listar_modelos',
    {
      title: 'Listar modelos',
      description: 'Lista los modelos permitidos, los instalados en Ollama y los que están cargados en memoria ahora.',
    },
    envolver(async () => {
      const instalados = (await ollama.modelosInstalados()).map((m) => m.nombre);
      return { permitidos: config.modelos, instalados, cargados: await ollama.modelosCargados() };
    }),
  );

  servidor.registerTool(
    'iniciar_tarea',
    {
      title: 'Iniciar tarea',
      description:
        'Encola una tarea para un modelo local. Se ejecutan de a una. El modelo recibe la instrucción y el contenido de los archivos de entrada, y su respuesta se guarda en entregas/<id>/<modelo>/<archivo_salida> con un commit. Devuelve el id; consulta el avance con estado_tarea.',
      inputSchema: {
        modelo: z.string().describe('Nombre exacto del modelo, por ejemplo qwen2.5-coder:7b.'),
        instruccion: z.string().describe('Qué debe hacer el modelo. Una sola tarea por llamada y el formato de salida exacto.'),
        archivos_entrada: z.array(z.string()).optional().describe('Rutas relativas al proyecto cuyo contenido se envía al modelo (máx. 10, 100 KB cada una).'),
        archivo_salida: z.string().describe('Nombre relativo del archivo a crear dentro de la entrega, por ejemplo src/carta.js.'),
        formato: z.enum(['texto', 'json']).optional().describe('"json" fuerza salida JSON.'),
        solo_codigo: z.boolean().optional().describe('Si es true, guarda solo el contenido del primer bloque de código.'),
        razonar: z.boolean().optional().describe('Por defecto el razonamiento se apaga.'),
      },
    },
    envolver((args) => gestor.iniciar(args)),
  );

  servidor.registerTool(
    'estado_tarea',
    {
      title: 'Estado de una tarea',
      description: 'Devuelve estado (en_cola, ejecutando, listo, error, cancelada), ruta de la entrega, tamaño, tiempo y commit. No devuelve el contenido.',
      inputSchema: { id: z.string() },
    },
    envolver(({ id }) => gestor.estado(id)),
  );

  servidor.registerTool(
    'cancelar_tarea',
    {
      title: 'Cancelar tarea',
      description: 'Cancela una tarea en cola o en ejecución.',
      inputSchema: { id: z.string() },
    },
    envolver(({ id }) => gestor.cancelar(id)),
  );

  servidor.registerTool(
    'listar_entregas',
    {
      title: 'Listar entregas',
      description: 'Lista las tareas recientes (más nuevas primero), incluidas las de sesiones anteriores guardadas en entregas/.',
      inputSchema: { limite: z.number().int().min(1).max(100).optional() },
    },
    envolver(({ limite }) => gestor.listar(limite)),
  );

  servidor.registerTool(
    'publicar_entregas',
    {
      title: 'Publicar entregas',
      description: 'Sube la rama actual de entregas al remoto origin (git push). Nunca sube main ni master.',
    },
    envolver(() => git.publicar()),
  );

  return { servidor, gestor };
}
