# orquestador-local

🇪🇸 [Leer en español](README.es.md)

An MCP server that hands tasks to local [Ollama](https://ollama.com) models, **one at a time**, and saves each result as a file in the `entregas/` ("deliveries") folder of a git repository. The orchestrator (Claude) writes the instructions, reviews the delivered files, asks for fixes and merges what is useful.

## What it is for

- Let local models work in turns instead of competing for memory (the other models are unloaded before each task).
- Keep generated output in files and commits instead of in Claude's context: every tool answer is short (id, path, size, time, commit).
- Never touch existing files: it only creates new files inside `entregas/`.

## How it works (flow)

1. Create the repository of the new project and clone it. One new repository per new project.
2. In the clone, create the deliveries branch: `git switch -c entregas`. The server refuses to work on `main` or `master`.
3. Register this server in the Claude app with `ORQ_CARPETA` pointing to the clone (see below).
4. Claude leaves the brief (specification, contracts) in the repository and starts one task per model with `iniciar_tarea`.
5. Each delivery lands in `entregas/<id>/<model>/<file>` with its own commit. Claude reviews it, sends fixes back as new tasks and merges into the real code.
6. `publicar_entregas` pushes the deliveries branch to GitHub; merging into `main` is done through a pull request.

## First success in 2 minutes

1. `git clone` this repository, then `npm ci` and `npm test`.
2. Create an empty working repository, clone it and switch to a branch: `git switch -c entregas`.
3. Register the server in your MCP client with `ORQ_CARPETA` pointing to that clone (see [Register it](#register-it-in-the-claude-app)).
4. With Ollama running and a model installed, ask Claude: *"List the models and assign `qwen2.5-coder:7b` a `sumar(a, b)` function in `src/sumar.js`, code only."*
5. Review `entregas/<id>/<model>/src/sumar.js` and its commit.

## Installation

Requires Node 20 or later, Ollama running and git.

```
git clone <repo-url> orquestador-local
cd orquestador-local
npm ci
npm test
```

`npm ci` installs exactly the versions in `package-lock.json`. To use a reviewed version, download a [tagged release](../../releases) instead of `main`.

## Before you use it

- Read the code before running it: it is a program that writes files and runs `git commit` on your machine.
- Point it at a separate working repository, with no sensitive data or credentials.
- Ollama must stay on your machine (`127.0.0.1`); the tool rejects any other address.
- Review every delivery before merging it: small models make mistakes.
- If you find a vulnerability, report it privately as explained in [SECURITY.md](SECURITY.md).

## Register it in the Claude app

Add a local MCP server with this format (see `docs/ejemplo-config.json`):

```json
{
  "mcpServers": {
    "orquestador-local": {
      "command": "node",
      "args": ["/PATH/TO/orquestador-local/src/principal.js"],
      "env": { "ORQ_CARPETA": "/PATH/TO/THE/WORKING/REPOSITORY" }
    }
  }
}
```

Restart the app after adding it.

## Environment variables

| Variable | Default | What it does |
|---|---|---|
| `ORQ_CARPETA` | (required) | Working repository where inputs are read and deliveries are written. |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Only local addresses are accepted. |
| `ORQ_MODELOS` | 4 default models | Comma-separated list of allowed models. |
| `ORQ_KEEP_ALIVE` | `0` | How long a model stays loaded after a task (`0` unloads it). |
| `ORQ_TIEMPO_MAX_S` | `600` | Maximum time per task, in seconds. |
| `ORQ_GIT` | on | `0` turns off commits and the branch check. |
| `ORQ_PERMITIR_PRINCIPAL` | no | `1` allows deliveries on `main`/`master` (not recommended). |

## Tools

| Tool | What it does |
|---|---|
| `listar_modelos` | Allowed, installed and currently loaded models. |
| `iniciar_tarea` | Queues a task (model, instruction, input files, output file, `formato`, `solo_codigo`, `razonar`). Returns the id. |
| `estado_tarea` | Status, path, size, time and commit. It does not return the content. |
| `cancelar_tarea` | Cancels a queued or running task. |
| `listar_entregas` | Recent tasks, including those from earlier sessions. |
| `publicar_entregas` | `git push` of the current branch. Never pushes `main` or `master`. |
| `recomendar_modelo` | For a task type: whether it is worth delegating, suitable and unsuitable models, and what the measurement log says. |
| `ejecutar_trabajos` | Batch of jobs with a verified cycle: structured prompt, model, verifier and automatic fixes. With `esperar_s` it returns the final result in the same call; otherwise, the batch id. |
| `estado_lote` | Result per job: ok, rounds, file that passed, first lines of the failures and tokens. Accepts `esperar_s`. |

## Verified cycle (recommended)

What we learned by measuring:

1. **Step-by-step orchestration does not save tokens**: every wait and every fix is a Claude turn. `ejecutar_trabajos` runs the whole cycle inside the server and Claude only reads the final result.
2. **Models copy well and calculate badly**: each job carries a `referencia` with values computed by code.
3. **The prompt template lives in the server** (`src/plantilla.js`): Claude only writes what changes (task, ids, reference).
4. **The fix carries only the specific failure** (`src/retro.js`), not the tail of a traceback.
5. **Not everything is delegated** (`src/perfiles.js`): `numerico` and `resumen-datos` are always rejected; each model has suitable and unsuitable types.
6. **Every job is measured** in `entregas/registro.jsonl` (model, type, ok, rounds, bytes written by Claude and bytes generated). `recomendar_modelo` summarizes it.

Example job:

```json
{
  "modelo": "qwen2.5-coder:7b", "tipo": "html", "tarea": "crea ndvi.html, calculadora de NDVI.",
  "ids": ["nir (input)", "rojo (input)", "calcular (button)", "resultado (p)"],
  "referencia": ["nir=0.8, rojo=0.2 -> 0.600"],
  "salida": "ndvi.html",
  "verificador": { "programa": "node", "args": ["pruebas/verificar.mjs", "{archivo}"] }
}
```

The verifier exits with code 0 if the delivery passes. It runs **without a shell** and only with `node`, `python3`, `python`, `pytest` or `npm` (or a path inside the repo, such as `.venv/bin/python`).

From the command line: `ORQ_CARPETA=<repo> node src/lote.js trabajos.json`.

### Spending fewer Claude tokens

- **`esperar_s`** (max. 900): the `ejecutar_trabajos` call does not return until the batch ends. One call instead of polling `estado_lote` again and again; each poll resends Claude's whole conversation. If it returns with `estado: "ejecutando"`, call `estado_lote` with `esperar_s`.
- **`plantilla`** + **`valores`**: a template in the repo (e.g. `plantillas/base.html`) with `{{contenido}}` and other markers such as `{{titulo}}`. The model writes only the fragment; the orchestrator fills in the values, assembles the final file (`x_rN.html`, next to `x_rN.fragmento.html`) and verifies it assembled.
- **`comprobar`**: built-in verifier, no scripts needed. Keys: `contiene`, `no_contiene`, `ids` (once each; for `html` the job's `ids` are also checked), `cuenta` (`{ "text": times }`), `enlaces` (must be a real `<a href>` and **not** appear as visible text), `regex`, `sin_urls_externas`. It can be combined with `verificador`: `comprobar` runs first.
- **Tokens**: each result includes `tokens_locales` (measured by Ollama, not paid by Claude) and `tokens_claude_aprox` (job bytes / 3.2). They are stored in `registro.jsonl` and shown by `recomendar_modelo`.

Lessons from real tests:

- Write the `referencia` as the **final text** (with the HTML of the links). The model copies notes such as "(mailto link)" literally.
- `comprobar` sees text, not behaviour: for "ignores accents" require the code that does it (a `regex` looking for `u0300-` or `u036f`), not just `normalize('NFD')`.
- Delegating pays off when the result is several times larger than the instruction, or in batches of several pages with the same template. A single page is usually cheaper to write directly.
- Small models do not handle long documents well: translating a 200-line README failed in 3 rounds (incomplete output), and `comprobar` caught it.

## When to delegate (current profiles)

| Type | Delegate? | Suitable model | Unsuitable |
|---|---|---|---|
| `html` | Yes | qwen2.5-coder | medgemma2, nemotron, granite |
| `tests` | Yes, with given expected values | qwen2.5-coder | granite |
| `portar` | Yes | medgemma2 | granite |
| `redaccion` | Yes, short text with given figures | nemotron | granite |
| `boilerplate` | Yes, if large | qwen2.5-coder | granite |
| `numerico` | **No**: Claude writes it | — | all (0/4 numeric test modules) |
| `resumen-datos` | **No**: done with a script | — | all |

Delegating pays off when the output is large or repetitive and there is an automatic verifier. With outputs under 5 KB the prompt costs almost as much as the delivery. The profiles come from few samples: the log is there to correct them.

## Security

- It writes only inside `entregas/` and **never overwrites**: if the file exists, it fails.
- It does not write through symbolic links or outside the repository.
- It reads only text files up to 100 KB each (at most 10 files and 300 KB in total). It rejects `.git`, `node_modules`, `.env*`, `.dev.vars` and `.ssh`.
- The list of forbidden paths is case-insensitive and covers common secrets (`.aws`, `.npmrc`, `*.pem`, `id_rsa`, `credentials*`, etc.). It rejects responses over 1 MB and does not follow redirects from Ollama.
- The instruction is saved in `entregas/<id>/tarea.json`: do not put secrets in it. More details and how to report a problem in [SECURITY.md](SECURITY.md).
- It has no tools to delete or to switch branches. The commit includes only the delivery folder.
- The verifiers of `ejecutar_trabajos` run without a shell, with a closed list of programs and with the repository folder as working directory. Note: a verification script inside the repo runs with the user's permissions.
- It only talks to Ollama on the same machine. The allowed models are a closed list.
- Reasoning is off by default (`think: false`). If the model does not accept it, it retries without that parameter.

## Known limits

- Tested with a simulated Ollama (30 automated tests and a stress test of 2000 simulated requests, `npm run estres`: 1800 valid requests and 200 invalid ones that must be rejected, such as a model that is not allowed, paths outside `entregas/` or forbidden input files) and with real Ollama and 4 models (qwen2.5-coder:7b, granite3.1-moe:3b, nemotron-3-nano:4b-mlx and medgemma2:e4b), with single-function tasks and HTML pages.
- Small models make domain mistakes: every delivery must be reviewed before merging.
- Running and queued tasks are lost if the app is closed; finished deliveries stay in git.
- `publicar_entregas` uses your git credentials; without a signed-in session it fails without asking for a password.

## Tests

```
npm test          # 30 automated tests with a simulated Ollama
npm run auditoria # warns about dependencies with known vulnerabilities
npm run estres    # stress: 2000 simulated requests (about 3 to 4 minutes)
```

More usage examples and measured times in [docs/ejemplos.md](docs/ejemplos.md) (in Spanish).

## FAQ

**Does it need internet or a cloud account?** Not to work: it only talks to Ollama on your own machine. The only network operation is `publicar_entregas`, which runs `git push` with your credentials.

**Which clients does it work with?** It is an MCP server over stdio. It is tested with the Claude app; other MCP clients that run local servers should work, but they are not tested.

**Can it delete or overwrite my files?** No: it has no tools to delete, it does not overwrite and it writes only to `entregas/` (see Security).

**Why one task at a time?** So the models do not compete for memory. Before each task the other models are unloaded.

**Can I use other models?** Yes, with `ORQ_MODELOS` (comma-separated list). Only the models in that list are accepted.

**How reliable is the output of a small model?** It can be wrong: review every delivery before merging it.

**How do I report a vulnerability?** Privately, from Security → Report a vulnerability (see [SECURITY.md](SECURITY.md)).

## Contributing

Improvements are welcome: open an *issue* or a *pull request*. Before sending changes run `npm test` (it must pass with no errors). Guide and security checklist in [CONTRIBUTING.md](CONTRIBUTING.md). Keep the rules of the Security section: do not add tools that delete, switch branches or leave the local machine.

## License

[MIT](LICENSE)
