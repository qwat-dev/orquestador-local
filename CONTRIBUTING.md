# Cómo contribuir

Gracias por querer mejorar este proyecto. Los cambios entran por *pull request* desde un *fork*; el dueño los revisa antes de fusionarlos.

## Antes de enviar

1. `npm ci`
2. `npm test` (debe pasar sin errores) y, si tocaste la cola o las tareas, `npm run estres`.
3. `npm run auditoria` (sin vulnerabilidades altas).
4. Completa la lista de seguridad de la plantilla del pull request.

## Reglas de seguridad (no negociables)

- No agregar herramientas que borren archivos, cambien de rama o hagan peticiones fuera de la máquina local.
- No debilitar `src/seguridad.js` (rutas prohibidas, enlaces simbólicos, escritura solo en `entregas/`).
- Evitar dependencias nuevas; si es necesaria una, explicar por qué y su licencia.
- Nada de secretos, rutas personales ni correos en el código, los ejemplos o los commits. Usa tu correo `noreply` de GitHub.

## Revisión

Los archivos críticos (`src/`, `package*.json`, `.github/`, `SECURITY.md`, `LICENSE`) piden revisión del dueño (ver `.github/CODEOWNERS`). Vulnerabilidades: no abras un *issue* público; sigue [SECURITY.md](SECURITY.md).
