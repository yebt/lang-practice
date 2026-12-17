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
| Importar palabras y lecciones hechas con otra IA | Sí | Sí |
| Completar significados de una palabra | No | Sí |
| Pedir palabras, lecciones y variaciones por tema | Se guarda el pedido y se envía al volver | Sí |
| Explicar por qué fallaste | Solo las ya guardadas | Sí |

## Preparar contenido

En **Temas**, pulsa **Preparar contenido**: elige o escribe el tema, qué preparar (palabras, lecciones, variaciones) y los niveles, y envía el pedido. El servidor lo prepara aunque cierres la app, y la app te avisa antes de cuánto suele tardar con tu modelo.

En **Pedidos** ves cada tarea, cuánto lleva y por qué falló, con **Reintentar**. Sin conexión, el pedido se queda en el dispositivo y se envía una sola vez cuando vuelve. Cuando está listo, un aviso con **Ver** te lleva al contenido.

## Importar contenido de otra IA

En **Temas** o **Vocabulario**, abre **Importar**:

1. Copia el texto que te da la app y pégalo en otra IA, por ejemplo ChatGPT. Puedes indicar el tema, los niveles y qué incluir.
2. Pega la respuesta, o elige el archivo `.json` o `.txt` donde la guardaste. También sirve una lista con una palabra por línea: `apple = manzana`.
3. Revisa lo que se va a añadir, quita lo que no quieras y confirma. Lo que ya tenías se omite, y lo que no cumple las reglas de la app se muestra con el motivo, sin frenar el resto.

Nada se guarda antes de confirmar, y todo funciona sin conexión ni clave.

## Configuración

Todas las variables son opcionales.

| Variable | Valor por defecto | Uso |
|---|---|---|
| `OPENROUTER_API_KEY` | vacío | Clave inicial, si no hay una guardada en Ajustes |
| `OPENROUTER_MODEL` | `anthropic/claude-haiku-5.5` | Modelo inicial, hasta que elijas otro en Ajustes |
| `OPENROUTER_EMBEDDING_MODEL` | `baai/bge-m3` | Modelo inicial de búsqueda por significado |
| `HOST` / `PORT` | `127.0.0.1` / `3000` | Todavía no hay login: fuera de una red de confianza, pon una contraseña delante (ver [Desplegar en Dokploy](#desplegar-en-dokploy)) |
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
| `packages/engine` | Corrección, repaso, armado de lecciones y reglas de los ejercicios; sin dependencias de red |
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

## Desplegar en Dokploy

La app no tiene login: sin la contraseña del paso 4, cualquiera con la dirección puede ver y borrar tus datos, y gastar el saldo de tu clave. Haz los pasos en orden y deja el dominio para el final.

1. Crea una **Application** conectada al repositorio. En el tipo de build elige **Dockerfile**, con ruta `Dockerfile` y contexto `.`.
2. En **Environment**, define `ALLOWED_ORIGINS=https://tu-dominio`. Sin ella, el servidor responde «Host no permitido». No cambies `HOST`, `PORT` ni `DATABASE_PATH`: la imagen ya los trae.
3. En **Advanced → Volumes/Mounts**, añade un **Volume Mount** con ruta `/data`. Sin él, cada despliegue empieza con la base vacía.
4. En **Advanced → Security**, añade un usuario y una contraseña larga.
5. Despliega.
6. En **Domains**, añade tu dominio con puerto `3000`, **HTTPS** activado y certificado **Let's Encrypt**. El modo sin conexión y la instalación en el teléfono necesitan HTTPS.
7. Abre el dominio en una ventana privada: debe pedir la contraseña antes de mostrar nada. Después pega tu clave de OpenRouter en **Ajustes**.

Mantén una sola réplica y el orden de actualización por defecto, que detiene el contenedor viejo antes de iniciar el nuevo: SQLite no admite dos servidores sobre el mismo archivo con seguridad. Para las copias, **Volume Backups** guarda el volumen en S3; activa **Turn off Container** y trata la copia como secreta, porque incluye la clave guardada en Ajustes.

Los datos locales se guardan por dirección, así que el dominio empieza vacío. Para llevar los tuyos, restaura una copia de `data/` en el volumen antes de abrir la app.

## Teléfono

`apps/web/capacitor.config.json` está preparado, pero los proyectos de Android e iOS aún no se han creado. La app nativa necesitará compilarse con `VITE_API_URL` apuntando a la API, y `ALLOWED_ORIGINS=https://localhost,capacitor://localhost`.
