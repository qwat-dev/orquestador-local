# Ejemplos de uso

## Flujo típico

1. `listar_modelos` → muestra los modelos permitidos, los instalados en Ollama y los cargados en memoria.
2. `iniciar_tarea` → encola **una** tarea para **un** modelo y devuelve un `id`.
3. `estado_tarea` con ese `id` → `en_cola`, `ejecutando`, `listo`, `error` o `cancelada`; cuando está `listo` entrega la ruta, el tamaño, el tiempo y el commit.
4. Revisa el archivo en `entregas/<id>/<modelo>/<archivo_salida>` y fusiona lo que sirva. Los modelos pequeños cometen errores: revisa siempre.

## Ejemplo de `iniciar_tarea`

```json
{
  "modelo": "qwen2.5-coder:7b",
  "instruccion": "Escribe una función JavaScript sumar(a, b) que devuelva la suma de dos números. Responde solo con un bloque de código.",
  "archivo_salida": "src/sumar.js",
  "solo_codigo": true
}
```

Con `solo_codigo: true` se guarda solo el contenido del primer bloque de código. Con `archivos_entrada` (máx. 10, 100 KB cada uno, solo texto) se envía contenido del repositorio al modelo.

## Buenas prácticas

- Una sola tarea por llamada y el formato de salida exacto en la instrucción.
- Tareas pequeñas y concretas: los modelos de 3 a 7 mil millones de parámetros fallan con encargos largos o ambiguos.
- Trabaja en una rama de entregas (nunca `main`); el orquestador se niega a operar en `main` o `master`.

## Resultados medidos (Ollama real, tareas de una función corta)

| Modelo | Tarea | Tiempo |
|---|---|---|
| qwen2.5-coder:7b | `sumar` | 4,7 s |
| granite3.1-moe:3b | `restar` | 3,7 s |
| nemotron-3-nano:4b-mlx | `multiplicar` | 2,0 s |
| medgemma2:e4b | `dividir` (con error si el divisor es 0) | 5,6 s |

Son tareas triviales, ejecutadas de una en una, con el razonamiento apagado. Los tiempos dependen del equipo y no representan tareas largas.

## Prueba de estrés (Ollama simulado)

`npm run estres` ejecuta 2000 pruebas contra un Ollama falso, una por tarea encolada (1800 válidas y 200, el 10 %, con solicitudes inválidas: modelo no permitido, rutas fuera de `entregas/` o archivos de entrada prohibidos, que deben ser rechazadas) y comprueba cola serial, commits, rechazos y que nada se escriba fuera de `entregas/`. Una ejecución completa tardó unos 210 s (≈ 8,5 tareas por segundo, la mayor parte en los commits de git). Esta prueba encontró y permitió corregir un fallo de ids repetidos al encolar muchas tareas en el mismo segundo.
