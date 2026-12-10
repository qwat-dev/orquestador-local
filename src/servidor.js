// Servidor MCP "orquestador-local": reparte tareas a modelos locales de Ollama, de a una,
// y deja cada entrega en la carpeta "entregas/" de un repositorio git.
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { crearSeguridad } from './seguridad.js';
import { crearOllama } from './ollama.js';
import { crearGit } from './git.js';
import { crearGestor } from './tareas.js';
import { crearCiclo, MAX_ESPERA_S } from './ciclo.js';
import { crearRegistro } from './registro.js';
import { TIPOS, PERFILES, recomendados } from './perfiles.js';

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
  const registro = crearRegistro(seguridad.raiz, ahora);
  const ciclo = crearCiclo({ gestor, seguridad, registro, git });
  const servidor = new McpServer({ name: 'orquestador-local', version: '0.2.0' });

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

  const verificador = z.object({
    programa: z.string().describe('node, python3, python, pytest o npm (o una ruta dentro del repo, p. ej. .venv/bin/python). Sin shell.'),
    args: z.array(z.string()).optional().describe('Argumentos; {archivo} se reemplaza por la ruta absoluta de la entrega. Exit 0 = pasa.'),
  });
  const trabajo = z.object({
    modelo: z.string(),
    tipo: z.enum(Object.keys(TIPOS)).describe('Tipo de tarea; decide reglas del prompt y si el modelo es apto.'),
    tarea: z.string().describe('Un solo entregable.'),
    rol: z.string().optional(),
    ids: z.array(z.string()).optional(),
    referencia: z.array(z.string()).optional().describe('Valores calculados con código: los modelos copian bien y calculan mal.'),
    reglas: z.array(z.string()).optional(),
    entradas: z.array(z.string()).optional().describe('Rutas relativas cuyo contenido va en el prompt.'),
    salida: z.string().describe('Nombre del archivo de la entrega.'),
    plantilla: z
      .string()
      .optional()
      .describe('Ruta relativa de una plantilla con una marca {{contenido}}. El modelo genera solo ese fragmento y el orquestador arma el archivo final; las instrucciones quedan mucho más cortas.'),
    valores: z.record(z.string(), z.string()).optional().describe('Valores para otras marcas de la plantilla, p. ej. { "titulo": "Preguntas frecuentes" } para {{titulo}}. Los pone el orquestador, no el modelo.'),
    verificador: verificador.optional().describe('Script externo. Opcional si se usa "comprobar".'),
    comprobar: z
      .object({
        contiene: z.array(z.string()).optional().describe('Textos exactos que deben aparecer.'),
        no_contiene: z.array(z.string()).optional(),
        ids: z.array(z.string()).optional().describe('Cada id debe aparecer exactamente 1 vez.'),
        cuenta: z.record(z.string(), z.number().int().min(0)).optional().describe('{ "texto": veces exactas }'),
        enlaces: z.array(z.string()).optional().describe('href que deben ser un <a> real y no aparecer como texto visible.'),
        regex: z.array(z.string()).optional(),
        sin_urls_externas: z.boolean().optional(),
      })
      .optional()
      .describe('Verificador genérico incorporado, sin escribir scripts. Se ejecuta antes del verificador externo.'),
    max_rondas: z.number().int().min(1).max(5).optional(),
    forzar: z.boolean().optional().describe('Ignora el perfil del modelo (no los tipos no delegables).'),
  });

  servidor.registerTool(
    'ejecutar_trabajos',
    {
      title: 'Ejecutar trabajos con verificación',
      description:
        'Lanza una lista de trabajos, de a uno. Cada uno: prompt estructurado por tipo, modelo local, verificador y hasta max_rondas correcciones con los fallos exactos, sin intervención. Rechaza tipos no delegables y modelos no aptos según su perfil. Con esperar_s devuelve el resultado final en la misma llamada; si no, el id del lote para estado_lote. Con plantilla, el modelo escribe solo el fragmento {{contenido}}. Con comprobar no hace falta escribir un script verificador.',
      inputSchema: {
        trabajos: z.array(trabajo).min(1).max(20),
        esperar_s: z.number().int().min(0).max(MAX_ESPERA_S).optional().describe(`Segundos a esperar el resultado final en esta misma llamada (máx. ${MAX_ESPERA_S}). Recomendado: así no hace falta consultar estado_lote.`),
      },
    },
    envolver(({ trabajos, esperar_s }) => ciclo.iniciarLote(trabajos, { esperar_s })),
  );

  servidor.registerTool(
    'estado_lote',
    {
      title: 'Estado de un lote',
      description: 'Estado del lote y, por trabajo: ok, rondas, archivo que pasó, primeras líneas de los fallos y tokens (locales medidos por Ollama; de Claude, estimados). No devuelve contenido. Con esperar_s espera a que termine.',
      inputSchema: { id: z.string(), esperar_s: z.number().int().min(0).max(MAX_ESPERA_S).optional() },
    },
    envolver(({ id, esperar_s }) => ciclo.estadoLote(id, { esperar_s })),
  );

  servidor.registerTool(
    'recomendar_modelo',
    {
      title: 'Recomendar modelo',
      description: 'Para un tipo de tarea: si conviene delegarlo, qué modelos son aptos según las pruebas y qué dice el registro de mediciones. Llamarla antes de delegar algo nuevo.',
      inputSchema: { tipo: z.enum(Object.keys(TIPOS)) },
    },
    envolver(async ({ tipo }) => ({
      tipo,
      ...TIPOS[tipo],
      recomendados: TIPOS[tipo].delegable ? recomendados(tipo) : [],
      no_aptos: Object.entries(PERFILES).filter(([, p]) => p.no_apto.includes(tipo)).map(([m, p]) => ({ modelo: m, nota: p.nota })),
      registro: registro.resumir({ tipo }),
    })),
  );

  return { servidor, gestor, ciclo, registro };
}
