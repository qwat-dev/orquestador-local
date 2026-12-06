# Política de seguridad

## Cómo reportar una vulnerabilidad

Usa **Security → Report a vulnerability** en la página del repositorio de GitHub (reporte privado). No abras un *issue* público con los detalles. Describe qué pasa, cómo reproducirlo y qué impacto tiene. Responderé lo antes posible.

## Qué protege esta herramienta

El orquestador corre en tu máquina y habla solo con tu Ollama local. Sus límites:

- Lee archivos de texto del proyecto (hasta 10 archivos, 100 KB cada uno) y los envía al modelo. Nunca lee `.git`, `node_modules`, `.env*`, `.dev.vars`, `.ssh`, `.aws`, `.gnupg`, `.kube`, `.npmrc`, `.netrc`, `.pgpass`, `.htpasswd`, `.git-credentials`, `id_rsa` y similares, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore` ni `credentials*`, sin distinguir mayúsculas.
- Escribe solo archivos nuevos dentro de `entregas/`, sin sobrescribir ni seguir enlaces simbólicos, y no guarda respuestas de más de 1 MB.
- Hace `git commit` solo de la carpeta de la entrega y se niega a trabajar en `main` o `master`.
- Solo acepta un Ollama en `localhost` y no sigue redirecciones.
- No ejecuta nunca lo que devuelve un modelo.

## Lo que sigue siendo tu responsabilidad

- **Revisa cada entrega** antes de fusionarla o ejecutarla: un modelo pequeño puede escribir código incorrecto o inseguro, y un archivo de entrada con instrucciones ocultas (inyección de instrucciones) puede influir en su respuesta.
- **No pongas secretos en la instrucción ni en los archivos de entrada.** La instrucción se guarda en `entregas/<id>/tarea.json`, se incluye en el commit y `publicar_entregas` la sube al remoto.
- `publicar_entregas` usa tus credenciales de git y sube **toda** la rama actual, no solo las entregas. Revisa `git log` antes de publicar.
- `ORQ_PERMITIR_PRINCIPAL=1` desactiva la protección de `main`; no lo uses en repositorios importantes.
- Mantén las dependencias al día (`npm audit`).
