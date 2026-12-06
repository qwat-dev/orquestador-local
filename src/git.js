// Git acotado: solo hace commit de las rutas de "entregas/" y nunca cambia de rama ni toca main.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const ejecutarArchivo = promisify(execFile);

export function crearGit({ raiz, activo = true, permitirPrincipal = false, ejecutar = ejecutarArchivo }) {
  async function git(...args) {
    const { stdout } = await ejecutar('git', args, {
      cwd: raiz,
      timeout: 60000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return stdout.trim();
  }

  async function estado() {
    if (!activo) return { activo: false };
    try {
      if ((await git('rev-parse', '--is-inside-work-tree')) !== 'true') return { activo: true, repo: false };
      return { activo: true, repo: true, rama: await git('rev-parse', '--abbrev-ref', 'HEAD') };
    } catch {
      return { activo: true, repo: false };
    }
  }

  const esPrincipal = (rama) => rama === 'main' || rama === 'master';

  // Lanza un error si no es seguro recibir entregas en este momento.
  async function verificar() {
    const e = await estado();
    if (!e.activo) return e;
    if (!e.repo) {
      throw new Error('La carpeta del proyecto no es un repositorio git. Ejecuta "git init" o define ORQ_GIT=0.');
    }
    if (esPrincipal(e.rama) && !permitirPrincipal) {
      throw new Error(`Estás en la rama "${e.rama}". Cambia a una rama de entregas (git switch -c entregas) antes de delegar.`);
    }
    return e;
  }

  async function confirmar(rutas, mensaje) {
    await git('add', '--', ...rutas);
    await git('commit', '-m', mensaje, '--only', '--', ...rutas);
    return git('rev-parse', '--short', 'HEAD');
  }

  async function publicar() {
    const e = await verificar();
    if (!e.activo) throw new Error('Git está desactivado (ORQ_GIT=0).');
    await git('push', '-u', 'origin', 'HEAD');
    return { rama: e.rama };
  }

  return { estado, verificar, confirmar, publicar };
}
