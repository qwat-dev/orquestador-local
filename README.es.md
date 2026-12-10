# orquestador-local

🇬🇧 [Read this in English](README.md)

Servidor MCP que reparte tareas a modelos locales de Ollama, **de a una**, y deja cada entrega como archivo en la carpeta `entregas/` de un repositorio git. Quien orquesta (Claude) escribe las instrucciones, revisa los archivos entregados, pide correcciones y fusiona lo que sirve.

## Para qué sirve

- Que los modelos locales trabajen en turnos y no compitan por la memoria (se descargan los demás modelos antes de cada tarea).
- Que lo que generan quede en archivos y commits, y no pase por el contexto de Claude: la respuesta de cada herramienta es corta (id, ruta, tamaño, tiempo, commit).
- Que nada existente se toque: solo se crean archivos nuevos dentro de `entregas/`.

## Cómo se usa (flujo)

1. Crear el repositorio del proyecto nuevo y clonarlo. Para cada proyecto nuevo, un repositorio nuevo.
2. En el clon, crear la rama de entregas: `git switch -c entregas`. El servidor se niega a trabajar en `main` o `master`.
3. Registrar este servidor en la app de Claude con `ORQ_CARPETA` apuntando al clon (ver más abajo).
4. Claude deja el encargo (especificación, contratos) en el repositorio y lanza una tarea por modelo con `iniciar_tarea`.
5. Cada entrega queda en `entregas/<id>/<modelo>/<archivo>` con su commit. Claude la revisa, devuelve correcciones como tareas nuevas y fusiona al código real.
6. `publicar_entregas` sube la rama de entregas a GitHub, y la fusión a `main` se hace por pull request.

## Primer éxito en 2 minutos

1. `git clone` este repositorio, luego `npm ci` y `npm test`.
2. Crea un repositorio de trabajo vacío, clónalo y entra en una rama: `git switch -c entregas`.
3. Registra el servidor en tu cliente MCP con `ORQ_CARPETA` apuntando a ese clon (ver [Registro](#registro-en-la-app-de-claude)).
4. Con Ollama abierto y un modelo instalado, pídele a Claude: *«Lista los modelos y encarga a `qwen2.5-coder:7b` una función `sumar(a, b)` en `src/sumar.js`, solo código»*.
5. Revisa `entregas/<id>/<modelo>/src/sumar.js` y su commit.

## Instalación

Requiere Node 20 o superior, Ollama abierto y git.

```
git clone <url-del-repo> orquestador-local
cd orquestador-local
npm ci
npm test
```

`npm ci` instala exactamente las versiones de `package-lock.json`. Para usar una versión revisada, descarga una [versión etiquetada](../../releases) en vez de `main`.

## Antes de usarlo

- Revisa el código antes de ejecutarlo: es un programa que escribe archivos y hace `git commit` en tu máquina.
- Apúntalo a un repositorio de trabajo aparte, sin datos sensibles ni credenciales.
- Ollama debe quedar solo en tu máquina (`127.0.0.1`); la herramienta rechaza otras direcciones.
- Revisa cada entrega antes de fusionarla: los modelos pequeños se equivocan.
- Si encuentras una vulnerabilidad, repórtala en privado como indica [SECURITY.md](SECURITY.md).

## Registro en la app de Claude

Agregar un servidor MCP local con este formato (ver `docs/ejemplo-config.json`):

```json
{
  "mcpServers": {
    "orquestador-local": {
      "command": "node",
      "args": ["/RUTA/A/orquestador-local/src/principal.js"],
      "env": { "ORQ_CARPETA": "/RUTA/AL/REPOSITORIO/DE/TRABAJO" }
    }
  }
}
```

Reiniciar la app después de agregarlo.

## Variables de entorno

| Variable | Por defecto | Qué hace |
|---|---|---|
| `ORQ_CARPETA` | (obligatoria) | Repositorio de trabajo donde se leen entradas y se escriben entregas. |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Solo se aceptan direcciones locales. |
| `ORQ_MODELOS` | los 4 modelos por defecto | Lista separada por comas de modelos permitidos. |
| `ORQ_KEEP_ALIVE` | `0` | Cuánto queda cargado un modelo tras la tarea (`0` lo descarga). |
| `ORQ_TIEMPO_MAX_S` | `600` | Tiempo máximo por tarea, en segundos. |
| `ORQ_GIT` | activo | `0` desactiva commits y la comprobación de rama. |
| `ORQ_PERMITIR_PRINCIPAL` | no | `1` permite entregas en `main`/`master` (no recomendado). |

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `listar_modelos` | Modelos permitidos, instalados y cargados en memoria. |
| `iniciar_tarea` | Encola una tarea (modelo, instrucción, archivos de entrada, archivo de salida, `formato`, `solo_codigo`, `razonar`). Devuelve el id. |
| `estado_tarea` | Estado, ruta, tamaño, tiempo y commit. No devuelve el contenido. |
| `cancelar_tarea` | Cancela una tarea en cola o en ejecución. |
| `listar_entregas` | Tareas recientes, también las de sesiones anteriores. |
| `publicar_entregas` | `git push` de la rama actual. Nunca sube `main` ni `master`. |
| `recomendar_modelo` | Para un tipo de tarea: si conviene delegarlo, modelos aptos y no aptos, y lo que dice el registro de mediciones. |
| `ejecutar_trabajos` | Lote de trabajos con ciclo verificado: prompt estructurado, modelo, verificador y correcciones automáticas. Con `esperar_s` devuelve el resultado final en la misma llamada; si no, el id del lote. |
| `estado_lote` | Resultado por trabajo: ok, rondas, archivo que pasó, primeras líneas de los fallos y tokens. Acepta `esperar_s`. |

## Ciclo verificado (recomendado)

Lo que aprendimos midiendo:

1. **Orquestar paso a paso no ahorra tokens**: cada espera y cada corrección es un turno de Claude. `ejecutar_trabajos` hace todo el ciclo dentro del servidor y Claude solo lee el resultado final.
2. **Los modelos copian bien y calculan mal**: cada trabajo lleva `referencia` con valores calculados por código.
3. **La plantilla va en el servidor** (`src/plantilla.js`): Claude solo escribe lo que cambia (tarea, ids, referencia).
4. **La corrección lleva solo el fallo concreto** (`src/retro.js`), no la cola de un traceback.
5. **No todo se delega** (`src/perfiles.js`): `numerico` y `resumen-datos` se rechazan siempre; cada modelo tiene tipos aptos y no aptos.
6. **Cada trabajo queda medido** en `entregas/registro.jsonl` (modelo, tipo, ok, rondas, bytes escritos por Claude y bytes generados). `recomendar_modelo` lo resume.

Ejemplo de trabajo:

```json
{
  "modelo": "qwen2.5-coder:7b", "tipo": "html", "tarea": "crea ndvi.html, calculadora de NDVI.",
  "ids": ["nir (input)", "rojo (input)", "calcular (button)", "resultado (p)"],
  "referencia": ["nir=0.8, rojo=0.2 -> 0.600"],
  "salida": "ndvi.html",
  "verificador": { "programa": "node", "args": ["pruebas/verificar.mjs", "{archivo}"] }
}
```

El verificador termina con código 0 si la entrega pasa. Se ejecuta **sin shell** y solo con `node`, `python3`, `python`, `pytest` o `npm` (o una ruta dentro del repo, como `.venv/bin/python`).

Por consola: `ORQ_CARPETA=<repo> node src/lote.js trabajos.json`.

### Para gastar menos tokens de Claude

- **`esperar_s`** (máx. 900): la llamada a `ejecutar_trabajos` no vuelve hasta que termina el lote. Una llamada en vez de consultar `estado_lote` una y otra vez; cada consulta reenvía toda la conversación de Claude. Si vuelve con `estado: "ejecutando"`, llama a `estado_lote` con `esperar_s`.
- **`plantilla`** + **`valores`**: una plantilla del repo (p. ej. `plantillas/base.html`) con `{{contenido}}` y otras marcas como `{{titulo}}`. El modelo escribe solo el fragmento; el orquestador pone los valores, arma el archivo final (`x_rN.html`, junto a `x_rN.fragmento.html`) y lo verifica ya armado.
- **`comprobar`**: verificador incorporado, sin escribir scripts. Claves: `contiene`, `no_contiene`, `ids` (1 vez cada uno; en `html` también se comprueban los `ids` del trabajo), `cuenta` (`{ "texto": veces }`), `enlaces` (debe ser un `<a href>` real y **no** aparecer como texto visible), `regex`, `sin_urls_externas`. Puede ir junto a `verificador`: primero corre `comprobar`.
- **Tokens**: cada resultado trae `tokens_locales` (medidos por Ollama, no los paga Claude) y `tokens_claude_aprox` (bytes del trabajo / 3,2). Quedan en `registro.jsonl` y en `recomendar_modelo`.

Lecciones de las pruebas reales:

- Escribe la `referencia` como el **texto final** (con el HTML de los enlaces). Notas como "(enlace mailto)" el modelo las copia tal cual.
- `comprobar` ve texto, no comportamiento: para "ignora tildes" exige el código que lo hace (`regex` que busque `u0300-` o `u036f`), no solo `normalize('NFD')`.
- Delegar conviene cuando el resultado es varias veces más grande que la instrucción, o en lotes de varias páginas con la misma plantilla. Una página suelta suele salir más barato escribirla directamente.
- Los modelos pequeños no rinden con documentos largos: traducir un README de 200 líneas falló en 3 rondas (salida incompleta) y `comprobar` lo detectó.

## Cuándo delegar (perfiles actuales)

| Tipo | ¿Delegar? | Modelo apto | No aptos |
|---|---|---|---|
| `html` | Sí | qwen2.5-coder | medgemma2, nemotron, granite |
| `tests` | Sí, con valores esperados dados | qwen2.5-coder | granite |
| `portar` | Sí | medgemma2 | granite |
| `redaccion` | Sí, texto corto con cifras dadas | nemotron | granite |
| `boilerplate` | Sí, si es grande | qwen2.5-coder | granite |
| `numerico` | **No**: lo escribe Claude | — | todos (0/4 módulos numéricos de prueba) |
| `resumen-datos` | **No**: se hace con un script | — | todos |

Delegar compensa cuando la salida es grande o repetitiva y hay un verificador automático. Con salidas de menos de 5 KB el prompt cuesta casi lo mismo que la entrega. Los perfiles salen de pocas muestras: el registro sirve para corregirlos.

## Seguridad

- Escribe solo dentro de `entregas/` y **nunca sobrescribe**: si el archivo existe, falla.
- No escribe a través de enlaces simbólicos ni fuera del repositorio.
- Lee solo texto de hasta 100 KB por archivo (máximo 10 archivos y 300 KB en total). Rechaza `.git`, `node_modules`, `.env*`, `.dev.vars` y `.ssh`.
- La lista de rutas prohibidas no distingue mayúsculas y cubre claves habituales (`.aws`, `.npmrc`, `*.pem`, `id_rsa`, `credentials*`, etc.). Rechaza respuestas de más de 1 MB y no sigue redirecciones de Ollama.
- La instrucción se guarda en `entregas/<id>/tarea.json`: no pongas secretos en ella. Más detalles y cómo reportar un problema en [SECURITY.md](SECURITY.md).
- No tiene herramientas para borrar ni para cambiar de rama. El commit incluye solo la carpeta de la entrega.
- Los verificadores de `ejecutar_trabajos` corren sin shell, con una lista cerrada de programas y con la carpeta del repositorio como directorio de trabajo. Ojo: un script de verificación dentro del repo corre con los permisos del usuario.
- Solo habla con Ollama en la misma máquina. Los modelos permitidos son una lista cerrada.
- Por defecto apaga el razonamiento (`think: false`). Si el modelo no lo acepta, reintenta sin ese parámetro.

## Límites conocidos

- Probado con un Ollama simulado (30 pruebas automáticas y una prueba de estrés de 2000 pruebas simuladas, `npm run estres`: 1800 con solicitudes válidas y 200 con solicitudes inválidas que deben ser rechazadas, como modelo no permitido, rutas fuera de `entregas/` o archivos de entrada prohibidos) y, en una prueba corta, con Ollama real y 4 modelos (qwen2.5-coder:7b, granite3.1-moe:3b, nemotron-3-nano:4b-mlx y medgemma2:e4b), con tareas de una función y páginas HTML.
- Los modelos pequeños cometen errores de dominio: toda entrega debe ser revisada antes de fusionarla.
- Las tareas en curso y en cola se pierden si se cierra la app; las entregas terminadas quedan en git.
- `publicar_entregas` usa tus credenciales de git; sin sesión iniciada falla sin pedir contraseña.

## Pruebas

```
npm test          # 30 pruebas automáticas con un Ollama simulado
npm run auditoria # avisa de dependencias con vulnerabilidades conocidas
npm run estres    # estrés: 2000 pruebas simuladas (unos 3 a 4 minutos)
```

Más ejemplos de uso y tiempos medidos en [docs/ejemplos.md](docs/ejemplos.md).

## Preguntas frecuentes

**¿Necesita internet o una cuenta en la nube?** No para trabajar: solo habla con Ollama en tu propia máquina. La única operación de red es `publicar_entregas`, que hace `git push` con tus credenciales.

**¿Con qué clientes funciona?** Es un servidor MCP por stdio. Está probado con la app de Claude; otros clientes MCP que ejecuten servidores locales deberían funcionar, pero no están probados.

**¿Puede borrar o sobrescribir mis archivos?** No: no tiene herramientas para borrar, no sobrescribe y escribe solo en `entregas/` (ver Seguridad).

**¿Por qué una tarea a la vez?** Para que los modelos no compitan por la memoria. Antes de cada tarea se descargan los demás modelos.

**¿Puedo usar otros modelos?** Sí, con `ORQ_MODELOS` (lista separada por comas). Solo se aceptan los de esa lista.

**¿Qué tan fiable es lo que entrega un modelo pequeño?** Puede equivocarse: revisa cada entrega antes de fusionarla.

**¿Cómo reporto una vulnerabilidad?** En privado, desde Security → Report a vulnerability (ver [SECURITY.md](SECURITY.md)).

## Contribuir

Las mejoras son bienvenidas: abre un *issue* o un *pull request*. Antes de enviar cambios ejecuta `npm test` (debe pasar sin errores). Guía y lista de seguridad en [CONTRIBUTING.md](CONTRIBUTING.md). Mantén las reglas de la sección Seguridad: no agregar herramientas que borren, cambien de rama o salgan de la máquina local.

## Licencia

[MIT](LICENSE)
