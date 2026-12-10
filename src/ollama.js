// Cliente mínimo de la API HTTP de Ollama. Solo habla con esta misma máquina.
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function crearOllama({ url = 'http://127.0.0.1:11434', fetchFn = fetch, keepAlive = '0' } = {}) {
  const base = new URL(url);
  if (!LOOPBACK.has(base.hostname)) throw new Error('OLLAMA_URL debe apuntar a esta misma máquina (localhost).');
  const mantener = /^\d+$/.test(String(keepAlive)) ? Number(keepAlive) : keepAlive;

  async function pedir(ruta, { metodo = 'GET', cuerpo, ms = 15000, senal } = {}) {
    const ctl = new AbortController();
    const temporizador = setTimeout(() => ctl.abort(new Error(`Tiempo agotado tras ${Math.round(ms / 1000)} s.`)), ms);
    const alAbortar = () => ctl.abort(senal.reason);
    if (senal) {
      if (senal.aborted) ctl.abort(senal.reason);
      else senal.addEventListener('abort', alAbortar, { once: true });
    }
    try {
      const resp = await fetchFn(new URL(ruta, base), {
        method: metodo,
        headers: cuerpo ? { 'content-type': 'application/json' } : undefined,
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        signal: ctl.signal,
        redirect: 'error', // una respuesta de Ollama nunca debe llevarnos a otro servidor
      });
      const texto = await resp.text();
      let datos;
      try {
        datos = texto ? JSON.parse(texto) : {};
      } catch {
        datos = { error: texto.slice(0, 300) };
      }
      return { ok: resp.ok, estado: resp.status, datos };
    } catch (e) {
      if (ctl.signal.aborted) {
        throw ctl.signal.reason instanceof Error ? ctl.signal.reason : new Error('Tarea cancelada.');
      }
      throw new Error(`No se pudo hablar con Ollama (${e.message}). ¿Está abierto?`);
    } finally {
      clearTimeout(temporizador);
      senal?.removeEventListener('abort', alAbortar);
    }
  }

  async function modelosInstalados() {
    const r = await pedir('/api/tags');
    if (!r.ok) throw new Error(`Ollama respondió ${r.estado}.`);
    return (r.datos.models ?? []).map((m) => ({ nombre: m.name, bytes: m.size }));
  }

  async function modelosCargados() {
    const r = await pedir('/api/ps');
    return r.ok ? (r.datos.models ?? []).map((m) => m.name) : [];
  }

  // Libera la memoria de cualquier otro modelo cargado antes de usar uno.
  async function descargarOtros(modelo) {
    const otros = (await modelosCargados()).filter((n) => n !== modelo);
    for (const n of otros) {
      await pedir('/api/generate', { metodo: 'POST', cuerpo: { model: n, keep_alive: 0 } });
    }
    return otros;
  }

  async function generar({ modelo, prompt, razonar = false, formato, opciones, ms = 600000, senal }) {
    const cuerpo = { model: modelo, prompt, stream: false, keep_alive: mantener };
    if (!razonar) cuerpo.think = false;
    if (formato === 'json') cuerpo.format = 'json';
    if (opciones) cuerpo.options = opciones;

    let r = await pedir('/api/generate', { metodo: 'POST', cuerpo, ms, senal });
    // Algunos modelos no aceptan el parámetro "think": se reintenta sin él.
    if (!r.ok && cuerpo.think === false && /think/i.test(JSON.stringify(r.datos))) {
      delete cuerpo.think;
      r = await pedir('/api/generate', { metodo: 'POST', cuerpo, ms, senal });
    }
    if (!r.ok) throw new Error(`Ollama respondió ${r.estado}: ${r.datos.error ?? 'sin detalle'}`);
    return {
      texto: String(r.datos.response ?? ''),
      razonoAunqueSeApago: !razonar && Boolean(r.datos.thinking),
      // Tokens que informa Ollama: los del prompt y los generados (los paga el equipo local, no Claude).
      tokens: { entrada: Number(r.datos.prompt_eval_count ?? 0), salida: Number(r.datos.eval_count ?? 0) },
    };
  }

  return { modelosInstalados, modelosCargados, descargarOtros, generar };
}
