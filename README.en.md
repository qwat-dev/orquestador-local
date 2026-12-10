# orquestador-local

🇪🇸 [Leer en español](README.md)

An MCP server that hands tasks to local [Ollama](https://ollama.com) models, **one at a time**, and saves each result as a file under `entregas/` ("deliveries") in a git repository. The orchestrator (Claude) writes the instructions, reviews the delivered files, asks for fixes and merges what is useful.

## What it is for

- Let local models work in turns instead of competing for memory (the other models are unloaded before each task).
- Keep generated output in files and commits instead of in Claude's context: every tool answer is short (id, path, size, time, commit).
- Never touch existing files: it only creates new files inside `entregas/`.

## First success in 2 minutes

1. `git clone` this repository, then `npm ci` and `npm test`.
2. Create an empty working repository, clone it and switch to a branch: `git switch -c entregas`. The server refuses to work on `main` or `master`.
3. Register the server in your MCP client with `ORQ_CARPETA` pointing to that clone (see below).
4. With Ollama running and a model installed, ask Claude: *"List the models and assign `qwen2.5-coder:7b` a `sumar(a, b)` function in `src/sumar.js`, code only."*
5. Review `entregas/<id>/<model>/src/sumar.js` and its commit.

Requires Node 20 or later, Ollama and git. `npm ci` installs the exact versions in `package-lock.json`; for a reviewed build, download a [tagged release](../../releases) instead of `main`.

## Before you use it

- Read the code before running it: it writes files and runs `git commit` on your machine.
- Point it at a separate working repository with no sensitive data or credentials.
- Ollama must stay on your own machine (`127.0.0.1`); other addresses are rejected.
- Review every delivery before merging: small models make mistakes.
- Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Register it in your MCP client

It is a local stdio MCP server (see `docs/ejemplo-config.json`):

```json
{
  "mcpServers": {
    "orquestador-local": {
      "command": "node",
      "args": ["/PATH/TO/orquestador-local/src/principal.js"],
      "env": { "ORQ_CARPETA": "/PATH/TO/YOUR/WORKING/REPOSITORY" }
    }
  }
}
```

## Environment variables

| Variable | Default | What it does |
|---|---|---|
| `ORQ_CARPETA` | (required) | Working repository: inputs are read and deliveries written here. |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Only local addresses are accepted. |
| `ORQ_MODELOS` | built-in list of 4 models | Comma-separated list of allowed models. |
| `ORQ_KEEP_ALIVE` | `0` | How long a model stays loaded after a task (`0` unloads it). |
| `ORQ_TIEMPO_MAX_S` | `600` | Maximum time per task, in seconds. |
| `ORQ_GIT` | on | `0` disables commits and the branch check. |
| `ORQ_PERMITIR_PRINCIPAL` | no | `1` allows deliveries on `main`/`master` (not recommended). |

## Tools

| Tool | What it does |
|---|---|
| `listar_modelos` | Allowed, installed and loaded models. |
| `iniciar_tarea` | Queues a task (model, instruction, input files, output file, `formato`, `solo_codigo`, `razonar`). Returns the id. |
| `estado_tarea` | Status, path, size, time and commit. Does not return the content. |
| `cancelar_tarea` | Cancels a queued or running task. |
| `listar_entregas` | Recent tasks, including those from earlier sessions. |
| `publicar_entregas` | `git push` of the current branch. Never pushes `main` or `master`. |

## Security

- Writes only inside `entregas/` and **never overwrites**: if the file exists, it fails.
- Does not write through symlinks or outside the repository.
- Reads text only, up to 100 KB per file (10 files and 300 KB in total). Rejects `.git`, `node_modules`, `.env*`, `.dev.vars` and `.ssh`; the forbidden-path list is case-insensitive and covers common keys (`.aws`, `.npmrc`, `*.pem`, `id_rsa`, `credentials*`).
- Rejects model responses over 1 MB and does not follow Ollama redirects.
- The instruction is stored in `entregas/<id>/tarea.json`: do not put secrets in it. Details in [SECURITY.md](SECURITY.md).
- No tools to delete files or switch branches. The commit includes only the delivery folder.
- Talks only to Ollama on the same machine; the allowed models are a closed list.
- Reasoning is off by default (`think: false`); if the model does not accept it, it retries without that parameter.

## FAQ

**Does it need internet or a cloud account?** Not to work: it only talks to Ollama on your machine. The only network operation is `publicar_entregas`, a `git push` with your own credentials.

**Which clients does it work with?** It is a stdio MCP server. Tested with the Claude app; other MCP clients that run local servers should work but are untested.

**Can it delete or overwrite my files?** No: it has no delete tool, never overwrites and writes only inside `entregas/`.

**Why one task at a time?** So models do not compete for memory; the other models are unloaded before each task.

**Can I use other models?** Yes, with `ORQ_MODELOS` (comma-separated). Only models on that list are accepted.

**How reliable is a small model's output?** It can be wrong: review every delivery before merging.

## Known limits

- Tested with a simulated Ollama (22 automated tests plus a stress run of 2000 simulated tasks, `npm run estres`: 1800 valid requests and 200 invalid ones that must be rejected) and, in a short run, with real Ollama and 4 models on one-function tasks. Timings for long tasks are not measured.
- Running and queued tasks are lost if the app closes; finished deliveries stay in git.
- `publicar_entregas` uses your git credentials; without a session it fails without asking for a password.

## Tests

```
npm test          # 22 automated tests with a simulated Ollama
npm run auditoria # warns about dependencies with known vulnerabilities
npm run estres    # stress: 2000 simulated tasks (about 3 to 4 minutes)
```

More examples and measured times in [docs/ejemplos.md](docs/ejemplos.md) (Spanish).

## Contributing

Improvements are welcome: open an issue or a pull request. Run `npm test` first. See [CONTRIBUTING.md](CONTRIBUTING.md) (Spanish) and keep the Security rules: no tools that delete, switch branches or reach outside the local machine.

## License

[MIT](LICENSE)
