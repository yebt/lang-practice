# Language practice

Cuaderno personal para aprender inglés: guardas palabras y frases, practicas con repetición espaciada y repasas tus errores. Funciona sin conexión; la IA es opcional.

## Empezar

Requiere [Bun](https://bun.sh) 1.4 o superior.

```bash
bun install
bun run build
bun run start      # http://127.0.0.1:3000
```

Para desarrollar, `bun run dev` levanta la API (3000) y la web con recarga en http://localhost:5173.

## Activar la IA

En **Ajustes**:

1. Pega tu [clave de OpenRouter](https://openrouter.ai/keys). Se comprueba antes de guardarse y se aplica sin reiniciar.
2. Busca modelos y añádelos a tus opciones.
3. Elige el modelo general y, si quieres, uno distinto para cada acción: completar palabras, preparar temas, generar palabras, lecciones o variaciones, y explicar errores.

La clave se guarda solo en el servidor, sin cifrar, en un archivo que solo tu usuario puede leer. También puedes definirla en un archivo `.env` (copia `.env.example`); la de Ajustes tiene prioridad.

| | Sin clave o sin conexión | Con IA |
|---|---|---|
| Añadir palabras, practicar, ver errores | Sí | Sí |
| Completar significados de una palabra | No | Sí |
| Generar palabras, lecciones y variaciones por tema | No | Sí |
| Explicar por qué fallaste | Solo las ya guardadas | Sí |

## Configuración

Todas las variables son opcionales.

| Variable | Valor por defecto | Uso |
|---|---|---|
| `OPENROUTER_API_KEY` | vacío | Clave inicial, si no hay una guardada en Ajustes |
| `OPENROUTER_MODEL` | `anthropic/claude-haiku-5.5` | Modelo inicial, hasta que elijas otro en Ajustes |
| `OPENROUTER_EMBEDDING_MODEL` | `baai/bge-m3` | Modelo inicial de búsqueda por significado |
| `HOST` / `PORT` | `127.0.0.1` / `3000` | Todavía no hay login: no expongas la API fuera de una red de confianza |
| `DATABASE_PATH` | `./data/language-practice.db` | Relativa a la raíz del repositorio |
| `ALLOWED_ORIGINS` | `http://localhost:5173` | Orígenes extra separados por comas; definirla reemplaza el valor por defecto |

## Cómo decide qué practicar

- **FSRS** calcula cuándo estás por olvidar cada significado, por separado en cada dirección (inglés → español y al revés).
- **Bayesian Knowledge Tracing** estima cuánto dominas cada concepto de un tema.
- **El grafo** refuerza lo relacionado con tus fallos recientes.
- **Los vectores** reconocen temas pedidos con otras palabras y evitan generar contenido repetido.

## Estructura

| Carpeta | Contenido |
|---|---|
| `packages/contracts` | Esquemas compartidos (zod) |
| `packages/engine` | Corrección, repaso y armado de lecciones; sin dependencias de red |
| `apps/api` | Hono, SQLite, sqlite-vec y OpenRouter |
| `apps/web` | Svelte, copia local en IndexedDB y PWA |

El diseño y sus motivos están en [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Comprobar cambios

```bash
bun test
bun run typecheck
bun run build
bun run format:check
```

## Copia de seguridad

Los datos están en `data/`. Detén la API y copia la carpeta completa. Si guardaste la clave en Ajustes, la copia la incluye: no la compartas. Si se pierde, la API se reconstruye desde cualquier navegador que conserve su copia local.

## Teléfono

`apps/web/capacitor.config.json` está preparado, pero los proyectos de Android e iOS aún no se han creado. La app nativa necesitará compilarse con `VITE_API_URL` apuntando a la API, y `ALLOWED_ORIGINS=https://localhost,capacitor://localhost`.
