# YFitops API Documentation

> Servidor multiplataforma de música para Android, Windows, Linux, Samsung Smart TV, panel web administrativo y bots.

---

## Índice

- [Base URL](#base-url)
- [Autenticación](#autenticación)
- [Esquema de base de datos](#esquema-de-base-de-datos)
- [Rutas globales](#rutas-globales)
- [API Móvil `/api/`](#api-móvil-api)
- [Vinculación e importación de Spotify](#vinculación-e-importación-de-spotify)
- [API PC `/pc/`](#api-pc-pc)
- [API Web `/web/`](#api-web-web)
- [QR, sesiones, mantenimiento y YFitops Creators](#qr-sesiones-mantenimiento-y-yfitops-creators)
- [API Bot `/bot/`](#api-bot-bot)
- [Rate limiting y protección anti-spam](#rate-limiting-y-protección-anti-spam)
- [Rutas no disponibles](#rutas-no-disponibles)

---

## Base URL

```
http://localhost:6666
```

Usa la URL HTTPS de la instalación. `http://localhost:6666` solo sirve como ejemplo local. Las rutas inexistentes de `/api`, `/pc`, `/web` y `/bot` devuelven JSON de error normalizado.

---

## Autenticación

Cada plataforma usa su propio mecanismo de autenticación. Los tokens de `/api`, `/pc` y `/web` no son intercambiables.

| Plataforma | Prefijo | Método | Header / Cookie |
|---|---|---|---|
| Móvil | `/api/` | JWT Bearer | `Authorization: Bearer <token>` |
| PC | `/pc/` | JWT Bearer o Cookie | `Authorization: Bearer <token>` · Cookie: `pc_token` |
| Web | `/web/` | Cookie | Cookie: `web_token` (duración 3 días) |
| Bot | `/bot/` | API Key | `X-Bot-Key: <clave>` |

`POST /pc/login` devuelve el JWT en el cuerpo y no establece por sí mismo la cookie `pc_token`; la cookie solo es una alternativa aceptada por el middleware si el cliente la establece. El panel web usa `web_token`, `HttpOnly`, `SameSite=Lax`, duración de 3 días y no marca la cookie `Secure`. En peticiones cross-origin del navegador hay que enviar credenciales (`credentials: 'include'`); el servidor refleja el origen y permite credenciales. Una cookie `SameSite=Lax` no se envía en todas las solicitudes cross-site; el frontend y API deben estar en un contexto compatible con esa política. Usa HTTPS para proteger la sesión en tránsito.

Los permisos se indican en cada grupo. Las rutas administrativas que lo requieren responden `403` si la cuenta no tiene permisos.

## Esquema de base de datos

Para una instalación nueva, importa [`servidor/schema.sql`](./servidor/schema.sql) en una base de datos vacía. Contiene las tablas principales y auxiliares vigentes, además de registrar las migraciones de esta versión. El archivo SQL crea las tablas que falten cuando se ejecuta, pero el servidor no lo importa automáticamente: debe ejecutarse manualmente una vez antes de iniciar la aplicación. No lo ejecutes sobre una base existente.

En bases existentes, el servidor aplica automáticamente al arrancar las migraciones incrementales pendientes, sin reemplazar los datos. Para aplicarlas manualmente antes de iniciar la versión nueva, ejecuta desde la carpeta `servidor`:

```bash
npm run db:migrate
```

Haz una copia de seguridad antes de actualizar una base existente. Una instalación nueva que ya importó `schema.sql` no necesita ejecutar manualmente `db:migrate`.

`playlist_shared_imports` garantiza una copia única por usuario/enlace y `playlist_collaborator_invites` almacena invitaciones revocables. Estas tablas no tienen claves foráneas a `playlists`; las rutas de eliminación limpian sus registros explícitamente porque el almacenamiento de playlists heredado puede reescribir esa tabla.

### Guía rápida para clientes

No hay endpoints públicos de registro: `/api/login`, `/pc/login` y `/web/login` autentican cuentas ya creadas por el operador del servidor.

Al crear o restablecer una cuenta desde el panel, el administrador recibe una contraseña temporal que solo se muestra en esa respuesta. Si el inicio de sesión responde `{ "mustChangePassword": true }`, no entrega una sesión normal: el cliente debe completar el cambio obligatorio en el endpoint de su plataforma.

Los ejemplos usan JSON UTF-8 y la raíz del servidor como origen. Sustituye `https://tu-servidor.example` por tu URL real. Las apps móviles/de PC deben usar su prefijo de API de forma consistente: los JWT de `/api` y `/pc` usan secretos distintos, por lo que no son intercambiables.

```bash
BASE_URL="https://tu-servidor.example"
curl -i "$BASE_URL/api/login" \
  -H 'Content-Type: application/json' \
  -d '{"username":"usuario","password":"contraseña"}'

curl -i "$BASE_URL/api/songs?search=artista" \
  -H 'Authorization: Bearer <token-devuelto-por-login>'
```

Para endpoints JSON con cuerpo, envía `Content-Type: application/json`; el límite del cuerpo JSON es 100 KiB. El servidor no parsea `application/x-www-form-urlencoded`. Para subir archivos, usa `multipart/form-data` con el nombre de campo indicado en el endpoint y deja que la herramienta HTTP genere el boundary.

Todas las respuestas incluyen el identificador de petición en `X-Request-Id`. Los errores JSON usan la forma `{ "error": "mensaje seguro", "code": "MACHINE_CODE", "message": "mensaje seguro", "requestId": "uuid" }`; `error` conserva compatibilidad con clientes existentes. Los errores internos nunca incluyen trazas ni valores internos. Los logs de acceso y error incluyen el mismo ID.

Los valores `url` y `coverUrl` de canción/playlist son rutas relativas al origen, no URLs absolutas. Resuélvelas contra `BASE_URL` (por ejemplo, `/canciones/archivo.mp3`). Los endpoints de medios estáticos no requieren token:

| Ruta pública | Contenido |
|---|---|
| `GET /canciones/:archivo` | Audio de biblioteca y portadas derivadas de metadatos/subidas |
| `GET /playlist/:carpeta/:archivo` | Multimedia heredada que siga en la carpeta; el audio migrado se sirve desde la biblioteca global |
| `GET /portadas/:archivo` | Carátulas personalizadas; puede incluir subdirectorios como `admin-playlists/` |
| `GET /downloads/:archivo` | Descargas estáticas de archivos publicados en `versions/`; no permite listar el directorio |

Para diagnosticar audio en una red residencial, prueba la URL de audio real por separado de la imagen. Un rango válido debe responder `206 Partial Content` y `Content-Range`; comprueba también `200`, `416`, `Content-Type` y si el proxy/router cambia el comportamiento entre Wi-Fi y datos móviles. En Windows:

```powershell
curl.exe --range 0-1023 -D - -o NUL "https://tu-servidor.example/canciones/archivo.mp3"
```

Los logs `[REQUEST]` incluyen el mismo `X-Request-Id`, estado HTTP y, para `/canciones/` y `/playlist/`, los valores `Range`/`Content-Range`. Un `200` al pedir un rango puede indicar que un proxy no respeta solicitudes parciales; `416` requiere revisar el rango y el tamaño/archivo servido. Que una portada cargue correctamente no demuestra que la ruta de audio, los rangos ni la entrega del stream funcionen.

`GET /app.apk` es distinto: requiere la cookie `web_token` y descarga el APK de compatibilidad configurado en el servidor. Los APK de lanzamiento integrados se sirven mediante la URL HTTPS de `apkUrl` en los metadatos de versión. Las rutas de playlist de carpeta admiten listado ligero y páginas de canciones.

### Formatos comunes

#### Canción de biblioteca (`Song`)
```json
{
  "id": "1712345678901",
  "title": "Título",
  "artist": "Artista",
  "genre": "Pop",
  "album": "Álbum",
  "duration": 213.4,
  "filename": "1712345678901-cancion.mp3",
  "url": "/canciones/1712345678901-cancion.mp3",
  "coverUrl": "/canciones/1712345678901.jpg",
  "uploadDate": "2026-09-26T10:00:00.000Z"
}
```

`genre` es una cadena opcional para clientes antiguos; puede contener varios géneros separados por comas. `coverUrl` puede ser `null`; `duration` se expresa en segundos. `uploadDate` es una fecha serializada como texto. Una canción dentro de una playlist de carpeta usa los mismos campos principales pero no siempre incluye `uploadDate`.

#### Playlist manual (`Playlist`)
```json
{
  "id": "id-generado-por-el-servidor",
  "name": "Favoritas",
  "songs": ["1712345678901"],
  "coverColor": "#1DB954",
  "coverUrl": null,
  "userId": "uuid-del-usuario",
  "ownerUsername": "usuario",
  "ownerAvatarUrl": "/portadas/portadas_perfil/avatar.webp",
  "createdAt": "2026-09-26T10:00:00.000Z",
  "visibility": "private",
  "collaborators": [
    {
      "userId": "uuid-colaborador",
      "username": "colaborador",
      "avatarUrl": "/portadas/portadas_perfil/colaborador.webp",
      "permission": "edit"
    }
  ]
}
```

En playlists manuales, `songs` es un array de IDs tanto al enviar como al recibir. `coverUrl` puede faltar en datos antiguos. `ownerUsername`/`ownerAvatarUrl` describen al propietario y cada colaborador incluye `avatarUrl` (puede ser `null`) además de su identidad y permiso. `visibility` es `private` o `public`; los endpoints de playlist no exponen el token bearer. Las playlists de carpeta tienen `id`, `name`, `folderName`, `songs` (objetos Song), `coverUrl`, `totalDuration`, `source`, `createdAt` y `updatedAt`; su ID no tiene formato contractual UUID.

**Errores de autenticación y rate limit**

| Status | Significado habitual |
|---|---|
| `400` | Faltan campos, archivo obligatorio ausente o reclamo de logro no válido |
| `401` | Falta token/clave, credenciales incorrectas o token inválido/expirado |
| `403` | Rol insuficiente, clave de bot inactiva o bloqueo temporal por rate limit |
| `404` | Recurso no encontrado en rutas que comprueban existencia |
| `409` | Nombre de usuario duplicado o canción repetida donde se valida |
| `429` | Límite de solicitudes superado; puede incluir `Retry-After` en segundos |
| `500` | Error interno; siempre usa `code: "INTERNAL_ERROR"` y un mensaje genérico |

---

## Rutas globales

### `GET /health`

Compatibilidad: indica que el proceso HTTP puede responder. No comprueba dependencias.

**Respuesta**
```json
{ "status": "OK" }
```

---

### `GET /health/live`

Comprobación de liveness del proceso HTTP. No consulta MySQL ni el almacenamiento.

```json
{ "status": "alive" }
```

### `GET /health/ready`

Comprueba MySQL con `SELECT 1` y que las rutas de almacenamiento requeridas existen, son directorios y permiten lectura/escritura. Devuelve `200` si está listo o `503` si alguna categoría no está disponible. La respuesta no revela rutas ni detalles de conexión.

```json
{
  "status": "unavailable",
  "ready": false,
  "checks": { "database": "available", "storage": "unavailable" }
}
```

Usa `/health/live` para reinicios del proceso y `/health/ready` para retirar temporalmente una instancia del tráfico.

---

### `GET /status/public`

Datos públicos de disponibilidad, mantenimiento e incidentes. No requiere autenticación y solo expone categorías, estado, textos publicados explícitamente y actualizaciones con marca de tiempo; nunca detalles internos. La página web está disponible en `GET /status` con `Accept: text/html`; las peticiones JSON existentes a `GET /status` siguen recibiendo métricas.

---

### `GET /status`

Devuelve métricas generales del servidor.

**Respuesta**
```json
{
  "songs": 123,
  "playlists": 12,
  "users": 5,
  "activeListeners": 2,
  "status": "OK"
}
```

`GET /status` (cuando no solicita HTML) y `GET /api/status` son públicos. `status: "OK"` indica que la ruta respondió; no es una comprobación completa de todos los servicios.

---

## API Móvil `/api/`

Las rutas privadas requieren `Authorization: Bearer <token>` salvo el login y el cambio obligatorio de contraseña (`POST /api/password/change`). Excepciones adicionales: `GET /api/status` es público y `GET /api/stats` usa la cookie web y exige rol `superadmin`.

---

### Autenticación

#### `POST /api/login`

Inicia sesión y devuelve un JWT.

**Body**
```json
{ "username": "string", "password": "string" }
```

**Respuesta normal**
```json
{ "token": "...", "username": "user", "id": "uuid", "role": "user" }
```

`role` es `superadmin` o `user`; el servidor lo determina al autenticar. Durante el mantenimiento, las cuentas normales reciben `503 SERVICE_MAINTENANCE`; el superadministrador puede iniciar sesión y seguir usando los endpoints protegidos. Si hay un cambio obligatorio pendiente, responde `{ "mustChangePassword": true, "username": "user" }` sin token. El token normal expira en 30 días e incluye el rol y la versión de credenciales para permitir revocar sesiones. `400` si faltan username/password; `401` si las credenciales no coinciden; `429` si se excede el rate limit. No hay refresh token ni endpoint público para registrar usuario.

#### `POST /api/password/change`

No requiere sesión: valida el nombre de usuario y la contraseña temporal actual, guarda la nueva contraseña y devuelve un JWT normal.

**Body**
```json
{
  "username": "user",
  "currentPassword": "contraseña-temporal",
  "newPassword": "NuevaContraseña#2026",
  "confirmPassword": "NuevaContraseña#2026"
}
```

La nueva contraseña debe tener entre 8 y 20 caracteres, no contener espacios y cubrir al menos 3 de estas clases: minúsculas, mayúsculas, números y símbolos. Debe coincidir con `confirmPassword` y ser distinta de la temporal. Responde `400` si faltan campos o la nueva contraseña no cumple; `401` si la cuenta o la clave temporal no son válidas; `409` si la cuenta no tiene un cambio obligatorio pendiente.

---

#### `GET /api/verify`

Valida el token actual.

**Respuesta**
```json
{ "valid": true, "username": "user", "id": "uuid", "role": "user" }
```

`401` si falta `Authorization` o el token está mal formado, vencido o firmado con otro secreto.

---

### Información

#### `GET /api/version`

```json
{
  "version": "1.6.7",
  "versionCode": 27,
  "packageName": "com.musicapp",
  "apkUrl": "https://...",
  "apkSha256": "...",
  "notes": "...",
  "pc": { "version": "1.5.7", "buildNumber": 9, "exeUrl": "https://...", "exeSha256": "...", "notes": "..." }
}
```

Devuelve el documento unificado `data/updates.json`, solo para Android y PC. Android usa `version`, `versionCode`, `packageName`, `apkUrl`, `apkSha256` y `notes`. Para instalar una actualización, `versionCode` debe superar el instalado, el ID debe seguir siendo `com.musicapp` y el APK debe firmarse con la clave ya usada por la instalación. PC puede usar `buildNumber` para ofrecer revisiones del ejecutable sin cambiar la versión semántica. TV no usa esta API.

#### `GET /api/changelog`

```json
{
  "version": "1.6.7",
  "notes": "...",
  "pc": { "version": "1.5.7", "notes": "..." }
}
```

Devuelve las notas incluidas en `updates.json`, requiere JWT móvil y usa valores vacíos si no hay configuración.

#### `GET /api/ping`

```json
{ "pong": 1681234567890 }
```

`pong` es la hora Unix actual en milisegundos. Requiere JWT móvil.

---

### Canciones

#### `GET /api/songs`

Devuelve las canciones de la biblioteca global (`servidor/playlist/global/`). Acepta `?search=query`; filtra sin distinguir mayúsculas por título, artista, álbum y género. La búsqueda no devuelve resultados hasta que el cliente introduce una consulta.

**Respuesta** — Array de objetos canción con `id`, `title`, `artist`, `genre`, `album`, `duration`, `filename`, `url`, `coverUrl` y `uploadDate`.

Los clientes pueden agrupar localmente el catálogo por `artist` y mostrar las canciones de un artista sin una ruta adicional.

#### `GET /api/radio/next`

Requiere JWT móvil. Devuelve una canción aleatoria de la biblioteca global; `?excludeId=<id>` evita repetir la canción indicada cuando existe otra disponible. Si no queda ninguna alternativa, devuelve una canción de nuevo. Responde `404` cuando la biblioteca está vacía y `400` si `excludeId` supera 255 caracteres. La respuesta usa el formato `Song`.

---

#### `GET /api/mysongs`

Devuelve las canciones guardadas por el usuario autenticado.

**Respuesta** — Array de objetos `Song`.

Solo incluye IDs del array `users.songs` que también estén en la biblioteca principal; las canciones que existen únicamente en playlists de carpeta no aparecen. Si el usuario autenticado ya no existe en BD, responde `404`.

---

#### `POST /api/upload`

La ruta de usuario está deshabilitada y responde `403`. La biblioteca global solo se modifica desde el panel web de superadministrador; la subida por lotes está en `POST /web/admin/tasks/uploads`.

---

#### `PUT /api/songs/:id`

Edita los metadatos de una canción.

**Body**
```json
{ "title": "string?", "artist": "string?", "album": "string?" }
```

La ruta de usuario está deshabilitada y responde `403`; la edición del catálogo corresponde al panel web de administración.

---

#### `DELETE /api/songs/:id`

Elimina una canción.

La ruta de usuario está deshabilitada y responde `403`; la eliminación de canciones globales corresponde al panel web de administración.

**Respuesta**
```json
{ "success": true }
```

`404` si la canción no existe. La eliminación limpia también favoritos y asociaciones `users.songs` de todos los usuarios.

---

#### `POST /api/songs/:id/cover`

La ruta de usuario está deshabilitada y responde `403`; solo el panel web de administración puede cambiar metadatos o portadas de canciones.

---

### Favoritos

#### `GET /api/favorites`

**Respuesta** — `string[]` con los IDs de canciones favoritas.

Si no se encuentra el usuario en la consulta, responde `[]`.

En Android, el cliente presenta estos IDs como **Canciones que te gustan**, una playlist virtual y privada asociada a la cuenta. No es una fila de `playlists`, no admite edición/compartición mediante las rutas de playlists y su contenido se deriva únicamente de estos favoritos. Este cambio de interfaz no añade ni modifica endpoints.

#### `POST /api/favorites/:id`

Agrega la canción a favoritos.

**Respuesta**
```json
{ "success": true }
```

No valida que el ID corresponda a una canción existente. `404` solo si no existe la cuenta autenticada.

#### `DELETE /api/favorites/:id`

Elimina la canción de favoritos.

**Respuesta**
```json
{ "success": true }
```

`404` si no se encuentra la cuenta; eliminar un ID que no estaba en favoritos es idempotente.

---

### Playlists

#### `GET /api/playlists`

Devuelve las playlists propias y aquellas donde el usuario es colaborador.

#### `GET /api/playlists/public`

Devuelve las playlists públicas. Requiere JWT móvil.

#### `GET /api/playlists/shared/:token`

Devuelve una playlist compartida mediante su enlace. No requiere JWT; el token del enlace es el permiso de lectura. Responde `404` para tokens inválidos.

La URL web `GET /share/playlist/:token` muestra la playlist. Android puede abrirla directamente mediante App Links verificados; si la solicitud llega al servidor desde Android, este redirige al intent `yfitops://` y usa `/web-share/playlist/:token` como fallback cuando el navegador no puede abrir la app. En PC, la página intenta lanzar automáticamente el protocolo al cargar. `/web-share/playlist/:token` fuerza la vista del navegador.

#### `POST /api/playlists`

Crea una playlist privada o pública, propiedad del usuario autenticado.

**Body**
```json
{ "name": "Mi playlist", "songs": ["id1", "id2"], "coverColor": "#1DB954", "visibility": "private" }
```

`name` debe tener entre 1 y 255 caracteres. `songs` debe ser un array de IDs de canciones existentes. `visibility` admite `private` o `public` (por defecto `private`).

#### `PUT /api/playlists/:id`

Actualiza canciones para el propietario o un colaborador con permiso `edit`. Solo el propietario puede cambiar el nombre, color y visibilidad.

**Body**
```json
{ "name": "string?", "songs": ["id1"]?, "coverColor": "#1DB954"?, "visibility": "private" }
```

Los IDs de canciones se validan contra la biblioteca global. Devuelve `404` si el usuario no puede editar la playlist.

#### `POST /api/playlists/:id/cover`

Sube el campo multipart `cover`. Solo el propietario puede cambiar la portada; el servidor la convierte a WebP y la guarda en `portadas/portadas_playlist/`. Requiere `ffmpeg`.

#### `POST /api/playlists/:id/share`

Genera o reutiliza un token de lectura y devuelve `shareToken`, `shareUrl` y `apiUrl`. Solo el propietario puede generar el enlace. Al abrir el enlace con sesión iniciada, la web y las aplicaciones importan una copia privada independiente; si hace falta iniciar sesión, el enlace se aplica al volver a la app.

Al abrir `shareUrl`, Android puede abrir la playlist en la app mediante App Links verificados; si la solicitud llega al servidor, se usa un intent con destino `com.musicapp` y fallback web. En YFitops PC, la página intenta lanzar automáticamente `yfitops://playlist/<token>`; el navegador/Windows puede pedir permiso la primera vez y recordar la elección.

#### `POST /api/playlists/:id/collaborators`

Body: `{ "username": "usuario", "permission": "view" | "edit" }`. Solo el propietario puede añadir o cambiar permisos. La respuesta contiene la lista actualizada de colaboradores con `userId`, `username`, `avatarUrl` y `permission`.

#### `DELETE /api/playlists/:id/collaborators/:username`

Elimina al colaborador indicado. Solo el propietario puede hacerlo.

#### Copias compartidas e invitaciones colaborativas

- `POST /api/playlists/shared/:token/import` requiere JWT móvil y crea o devuelve la copia privada independiente del usuario. No duplica los archivos de audio y es idempotente por usuario/enlace. Devuelve `{ "playlist": Playlist, "created": true | false }`.
- `POST /api/playlists/:id/collaborator-invites` recibe `{ "permission": "view" | "edit" }` y devuelve `{ "token", "permission", "inviteUrl" }`. Solo el propietario puede crear una invitación. Este enlace añade acceso a la playlist original sincronizada y es distinto del enlace de copia.
- `GET /api/playlists/collaborator-invites/:token` no requiere JWT; devuelve el nombre de la playlist, propietario y permiso, o `404` si el enlace es inválido/revocado.
- `POST /api/playlists/collaborator-invites/:token/accept` requiere JWT y añade al usuario como colaborador con el permiso de la invitación. Devuelve la playlist sincronizada; el propietario no puede aceptar su propia invitación.
- `DELETE /api/playlists/:id/collaborator-invites/:token` revoca la invitación; solo el propietario puede hacerlo. Revocar un enlace no elimina colaboradores que ya lo aceptaron.

Las rutas equivalentes están disponibles bajo `/pc/` (JWT PC) y `/web/` (cookie de sesión web). Los cambios de canciones hechos por el propietario o un colaborador con permiso `edit` se guardan en la misma playlist; PC, Android y TV refrescan las playlists colaborativas al sincronizar la biblioteca.

#### `DELETE /api/playlists/:id`

Elimina una playlist propiedad del usuario autenticado. Responde `{ "success": true }`; la ruta no expone si el ID no existía o pertenecía a otro usuario.

### Perfil e historial

#### `GET /api/profile`

Devuelve `{ "id", "username", "avatarUrl", "bio", "isPublic", "shareStats", "contactEmail" }` para la cuenta autenticada. `avatarUrl` puede ser `null`; tras subir una foto incluye una versión de caché en la query string.

#### `PUT /api/profile`

Actualiza la biografía y las opciones de privacidad de la cuenta autenticada:

```json
{ "bio": "Sobre mí", "isPublic": true, "shareStats": false }
```

Los tres campos son obligatorios; `bio` admite hasta 500 caracteres y `shareStats` solo puede ser `true` si `isPublic` también lo es. Devuelve el perfil actualizado y `shareUrl` cuando el perfil es público. La ubicación del editor de biografía en Perfil y de los controles de visibilidad en Privacidad es una decisión de interfaz móvil; ambos usan este mismo contrato.

#### `POST /api/profile/avatar` y `DELETE /api/profile/avatar`

Sube el campo multipart `avatar` o elimina la foto del perfil. Las imágenes se convierten a WebP y reemplazan el archivo anterior en `portadas/portadas_perfil/`. La respuesta de subida incluye `{ "avatarUrl": "/portadas/portadas_perfil/<userId>.webp?v=<version>" }`; la versión nueva evita que las apps sigan mostrando una imagen previamente cacheada.

#### `GET /api/history`

Devuelve las 10 reproducciones recientes del usuario, ordenadas de más reciente a más antigua:
```json
[{ "id": "song-id", "title": "Canción", "artist": "Artista", "playedAt": "..." }]
```

El historial local de Buscar en Android conserva hasta 10 términos y canciones reproducibles, con instantáneas de metadatos; no se sincroniza ni requiere una ruta de API. Las filas de canciones incluyen las acciones existentes de reproducción, favoritos y añadir a playlist. La pantalla de Artistas agrupa los nombres a partir del catálogo de canciones existente; no hay una ruta separada de artistas.

### Vinculación e importación de Spotify

Las rutas equivalentes están disponibles bajo `/api`, `/pc` y `/web`; cada una requiere el mecanismo de autenticación de su plataforma (Bearer móvil, JWT PC o cookie `web_token`). La pantalla web está en `/spotify`. El callback OAuth, que no requiere sesión porque valida el estado temporal emitido para el usuario, es:

```text
https://tuweb.example/api/spotify/callback
```

Sustituye `tuweb.example` por el dominio HTTPS de la instalación. La URI final debe añadirse exactamente igual en Spotify Developer Dashboard → app → Settings → Redirect URIs y en `SPOTIFY_REDIRECT_URI`. `SERVER_URL` determina el dominio de `/spotify` al que vuelve el navegador después del callback; en producción debe ser el origen HTTPS público. El servidor solicita los scopes `playlist-read-private` y `playlist-read-collaborative`, utiliza Authorization Code con PKCE y no solicita acceso al perfil ni al correo. Los refresh tokens se cifran con AES-256-GCM usando `SPOTIFY_TOKEN_ENCRYPTION_KEY`. Si vuelve con `spotify=error`, consulta el log del servidor `[SPOTIFY] Falló el callback OAuth` para conocer la causa concreta. En modo de desarrollo, Spotify puede permitir el login pero bloquear las llamadas a la API con 403: añade la cuenta en Spotify Developer Dashboard → app → Settings → Users Management. La cuenta propietaria de la app debe tener Premium. No es necesario hacer pública la playlist.

#### `GET /api/spotify/status`

Devuelve el estado para la cuenta autenticada:

```json
{
  "enabled": true,
  "configured": true,
  "connected": false,
  "spotifyDisplayName": null,
  "contactEmail": "example@example.com",
  "message": null
}
```

Si `SPOTIFY_ENABLED=false`, la respuesta indica `enabled: false`; la interfaz muestra el correo de `CONTACTO`. No se requieren credenciales de Spotify en ese modo.

#### `POST /api/spotify/connect`

Inicia la autorización OAuth. Responde `{ "authorizationUrl": "https://accounts.spotify.com/authorize?..." }`; el cliente debe abrir esa URL en el navegador del sistema. El estado asociado al usuario caduca a los 10 minutos y solo puede consumirse una vez. Si Spotify está deshabilitado o le falta configuración al servidor, responde `503` con un mensaje que incluye `CONTACTO`.

#### `GET /api/spotify/playlists`

Con una cuenta vinculada, devuelve las playlists de Spotify accesibles por esa cuenta (`id`, `name`, `imageUrl`, `trackCount`, `owner` y `collaborative`). El servidor renueva el access token usando el refresh token cifrado.

#### `POST /api/spotify/import`

Importa o actualiza una playlist de Spotify como playlist privada de YFitops. Las canciones se comparan por título y artista normalizados contra la biblioteca global; se conserva el orden y se informa de las pistas no disponibles o que no coinciden. El máximo es 5.000 pistas por importación.

```json
{ "playlistId": "ID de Spotify" }
```

Respuesta `201` en la primera importación y `200` al actualizar la lista ya vinculada:

```json
{
  "playlistId": "uuid-yfitops",
  "playlistName": "Mi playlist",
  "importedSongs": 18,
  "totalTracks": 20,
  "truncated": false,
  "missingSongs": [{ "title": "Canción no disponible", "artist": "Artista" }],
  "contactEmail": "example@example.com",
  "created": true
}
```

La pantalla construye un `mailto:` con las canciones que faltan y el correo de `CONTACTO`. Una reimportación actualiza las canciones de la misma playlist YFitops, sin cambiar su privacidad ni borrar el resto de playlists. Desvincular Spotify no elimina playlists ya importadas.

#### `DELETE /api/spotify/disconnect`

Elimina localmente la vinculación y el refresh token cifrado; las playlists importadas se conservan. Para revocar el permiso de Spotify, el usuario también puede retirar YFitops desde la página de aplicaciones de su cuenta Spotify.

Sustituye `/api` por `/pc` o `/web` para los endpoints autenticados correspondientes.

---

#### `GET /api/folderplaylists`

Devuelve metadatos de playlists físicas heredadas que todavía pueden guardarse en una cuenta. Su audio ya puede estar consolidado en `playlist/global/`; las referencias se conservan para esa conversión. Sin parámetros mantiene la respuesta heredada con canciones incluidas. Las apps actuales no muestran estas playlists en Colecciones. Para metadatos ligeros, envía `?includeSongs=false`.

#### `GET /api/folderplaylists/:id/songs`

Página hasta 200 canciones en el orden original. Query: `offset` (0), `limit` (100, máximo 200) y `search` opcional (título, artista, álbum).

```json
{ "songs": [], "total": 1000, "offset": 0, "limit": 100, "nextOffset": 100, "hasMore": true }
```

Devuelve `400` ante parámetros de página inválidos y `404` para una playlist inexistente.

#### `POST /api/folderplaylists/sync`

La sincronización desde la API de usuario está deshabilitada y responde `403`. El panel web realiza esta operación mediante una tarea administrativa.

### Playlists inteligentes

Las playlists inteligentes se guardan por usuario y se recalculan al consultar sus canciones. Sus reglas se combinan con AND y aceptan:

- `{ "type": "favorites" }`
- `{ "type": "recentlyPlayed", "days": 30 }`
- `{ "type": "mostPlayed", "minPlays": 5 }`
- `{ "type": "notPlayedRecently", "days": 90 }`

La creación/actualización recibe `name`, `rules`, `sortBy` (`title`, `artist`, `addedAt`, `recentlyPlayed`, `playCount`), `sortDirection` (`asc`/`desc`) y `resultLimit` (1–500).

| Ruta | Acción |
|---|---|
| `GET /api/smart-playlists` | Listar definiciones |
| `POST /api/smart-playlists` | Crear |
| `PUT /api/smart-playlists/:id` | Editar o renombrar |
| `DELETE /api/smart-playlists/:id` | Eliminar |
| `GET /api/smart-playlists/:id/songs` | Recalcular y obtener IDs, canciones y `refreshedAt` |

El servidor es la fuente de verdad. Desconectado no se actualizan las reglas; la app puede seguir usando la última instantánea que haya guardado, que permanece congelada hasta reconectar. Esto no modifica playlists manuales.

---

### Sincronización

#### `POST /api/sync`

La sincronización de catálogo desde la API de usuario está deshabilitada y responde `403`. Usa una tarea del panel de administración (`POST /web/admin/tasks`) para sincronizar la biblioteca.

---

#### `POST /api/recalculate-durations`

Deshabilitado para usuarios y responde `403`; el recálculo del catálogo corresponde a una tarea del panel administrativo.

---

#### `POST /api/refresh-covers`

Deshabilitado para usuarios y responde `403`; solo el panel administrativo puede cambiar portadas del catálogo.

---

### Monitoreo y estadísticas

#### `POST /api/performance`

Informa del tiempo entre solicitar una reproducción y empezar a escuchar.

**Body**
```json
{ "metricType": "playback_start", "durationMs": 1250 }
```

`durationMs` debe ser un entero entre 0 y 300000. Responde `202 { "recorded": true }` o `400` ante valores no válidos. Requiere JWT móvil. La medición no incluye ID de usuario ni canción.

#### `POST /api/heartbeat`

Informa del estado de reproducción del cliente. Mantiene el conteo de oyentes activos, actualiza las estadísticas de escucha del usuario y evalúa si se desbloquea algún logro nuevo.

**Body**
```json
{
  "songId": "uuid?",
  "isPlaying": true,
  "elapsedMs": 12400,
  "playlistId": "uuid?",
  "playlistType": "manual",
  "deviceId": "stable-client-id",
  "positionMs": 84500,
  "durationMs": 210000,
  "song": { "id": "uuid", "title": "Canción", "artist": "Artista", "url": "/canciones/audio.mp3" }
}
```

`playlistId` y `playlistType` son **opcionales** (compatibles con clientes antiguos que no los manden). Si se incluyen mientras suena una canción de esa playlist, se registra para las estadísticas de "playlist más escuchada". `playlistType` acepta `"manual"` (playlist creada por el usuario, por defecto) o `"folder"` (colección automática de `playlist/`). `deviceId`, `positionMs`, `durationMs` y `song` son opcionales; los clientes actuales los envían para sincronizar la reproducción en PC y móvil.

`songId` puede ser `null` al detener la reproducción; `isPlaying` debe ser booleano. El cuerpo no se valida campo a campo. `elapsedMs` debe ser el tiempo transcurrido desde el heartbeat anterior, no la posición total de la canción. Solo se acumula si es un número mayor que `0` y menor que `7.200.000`; se redondea a segundos. El servidor lo suma incluso si `isPlaying` es `false`, así que envía `0` cuando el intervalo fue una pausa. Una canción cuenta como nueva reproducción cuando `isPlaying` es verdadero y el `songId` difiere del último heartbeat conocido para ese usuario. Pausar/reanudar la misma canción no vuelve a incrementar reproducciones.

**Respuesta**
```json
{
  "activeListeners": 3,
  "newAchievements": [
    { "id": "songs_played_3", "icon": "note", "title": "Reproductor Oro", "description": "Reproduce 25 canciones en total." }
  ],
  "warning": "Estás mandando peticiones muy seguido..."
}
```

`newAchievements` casi siempre es un array vacío `[]`; sólo trae contenido en el heartbeat exacto donde se desbloquea un logro nuevo, para que el cliente pueda mostrar una notificación sin hacer polling aparte. `warning` normalmente no aparece en la respuesta; solo se incluye cuando este usuario se está acercando al límite de peticiones (ver [Rate limiting y protección anti-spam](#rate-limiting-y-protección-anti-spam)), como aviso antes de un bloqueo real.

`activeListeners` cuenta cuentas con un `songId` recibido en los últimos 180 segundos; un estado pausado con `songId` también cuenta durante ese intervalo. Es un conteo de cuentas, no de conexiones/dispositivos.

#### Estado y control de reproducción multidispositivo

`GET /api/playback?deviceId=<id>` devuelve el estado activo de la cuenta y, si hay una acción pendiente dirigida al dispositivo solicitado, la consume y la devuelve una sola vez.

```json
{
  "session": {
    "deviceId": "stable-client-id",
    "deviceType": "pc",
    "songId": "uuid",
    "song": { "id": "uuid", "title": "Canción", "artist": "Artista", "url": "/canciones/audio.mp3" },
    "isPlaying": true,
    "positionMs": 84500,
    "durationMs": 210000,
    "updatedAt": 1795875000000
  },
  "command": null
}
```

`session` es `null` si no hay una reproducción reciente. El dispositivo que informe una reproducción activa pasa a ser el dispositivo de salida; el estado caduca tras 120 segundos sin heartbeat. `positionMs` se estima entre heartbeats. El estado y las órdenes se guardan temporalmente en memoria del servidor, no en MySQL.

`POST /api/playback/control` recibe `sourceDeviceId`, `targetDeviceId` y `action`. `action` acepta `pause`, `play`, `next`, `previous` o `transfer`. Las primeras cuatro órdenes controlan el dispositivo que está reproduciendo; `transfer` pausa la salida actual y manda al dispositivo solicitante la canción y posición para continuar allí. Devuelve `{ "accepted": true }`; responde `409` si el dispositivo objetivo ya no tiene una sesión activa o no hay datos de canción para transferir, y `400` ante valores no válidos. Requiere JWT móvil.

---

#### `POST /api/latency`

Reporta la latencia del cliente.

**Body**
```json
{ "latencyMs": 42 }
```

**Respuesta**
```json
{ "ok": true }
```

Solo registra `latencyMs` si es un número mayor que `0` y menor que `30000`. Los valores fuera de ese rango se ignoran y responden igualmente `200` con `{ "ok": true }`.

Solo registra `latencyMs` si es un número entre `1` y `29999` milisegundos. Un valor fuera de ese rango se ignora y aun así responde `{ "ok": true }`.

---

#### `GET /api/listeners`

Devuelve el número de cuentas con un heartbeat que incluía `songId` en los últimos 120 segundos. No cuenta conexiones individuales.

**Respuesta**
```json
{ "count": 4 }
```

---

### Logros

#### `GET /api/achievements`

Devuelve el catálogo completo de logros activos junto con el estado de desbloqueo y el progreso actual del usuario autenticado.

**Respuesta**
```json
[
  {
    "id": "songs_played_3",
    "icon": "note",
    "title": "Reproductor Oro",
    "description": "Reproduce 25 canciones en total.",
    "category": "listening",
    "threshold": 25,
    "clientReported": false,
    "unlocked": true,
    "unlockedAt": "2026-06-01T10:00:00.000Z",
    "progress": 25
  }
]
```

`progress` está siempre acotado entre `0` y `threshold`, así que sirve directamente para pintar una barra de progreso (`progress / threshold`).

---

#### `POST /api/achievements/:id/claim`

Reclama manualmente un logro marcado como `clientReported` en el catálogo (cosas que sólo el cliente puede saber, como una descarga offline). Para logros normales (evaluados con datos del servidor) esta ruta devuelve error: no sirve para "hacer trampa".

**Respuesta (éxito)**
```json
{ "ok": true, "alreadyUnlocked": false, "achievement": { "id": "offline_first", "...": "..." } }
```

**Respuesta (logro no reclamable o inexistente)**
```json
{ "ok": false, "error": "Logro no reclamable" }
```

El reclamo no válido responde `400`; si ocurre un error al procesarlo, responde `500`.

---

### Estadísticas personales (retiradas)

#### `GET /api/stats/me`

La ruta se conserva por compatibilidad y responde `403`; las estadísticas personales se muestran mediante YFitops Wrapped cuando está publicado. Los logros siguen disponibles por las rutas de achievements.

---

#### `GET /api/stats`

> Requiere cookie web válida (`web_token`) y rol `superadmin`, no JWT móvil.

Devuelve totales globales y muestras recientes de latencia/procesamiento.

**Respuesta**
```json
{
  "totalHours": 12.6,
  "totalListeningSeconds": 45230,
  "totalSongsPlayed": 312,
  "avgLatencyMs": 42,
  "latencySamples": [40, 42],
  "avgProcessingMs": 1200,
  "processingTimes": [1000, 1400],
  "dailyChart": [{ "date": "2026-09-26", "seconds": 1800 }]
}
```

`dailyChart` contiene los últimos 7 días.

`401` si falta o expiró `web_token`; `403` si la sesión no tiene rol `superadmin`.

---

#### `GET /api/status`

No requiere autenticación. Métricas generales del servidor, equivalente al `GET /status` global (ver [Rutas globales](#rutas-globales)) pero bajo el prefijo `/api`.

**Respuesta**
```json
{ "songs": 123, "playlists": 12, "users": 5, "activeListeners": 2, "status": "OK" }
```

`songs` suma biblioteca principal y canciones de playlists de carpeta; puede contar una canción más de una vez si está presente en ambas.

---

### YFitops Wrapped

Las rutas de usuario existen bajo los prefijos `/api`, `/pc` y `/web`; requieren la autenticación correspondiente a cada plataforma. Android y PC anuncian Wrapped una vez por cuenta y año cuando está disponible; después se puede volver a abrir desde Ajustes. El vídeo se reproduce a pantalla completa, sin la navegación ni el reproductor de fondo de la app; la música de la app se pausa mientras suena el audio del vídeo. Al finalizar solo se ofrecen las acciones de compartir y descargar.

#### `GET /{api|pc|web}/wrapped/release?year=2026`

Consulta el estado de publicación y caducidad del año solicitado (si se omite, usa el año UTC actual). La respuesta incluye `year`, `releaseAt`, `availabilityDays`, `expiresAt`, `cancelled`, `released`, `expired` y `available`. `releaseAt` puede ser `null` si no hay una fecha configurada. Si `cancelled` es `true`, Wrapped no está disponible.

#### `GET /{api|pc|web}/wrapped/:year`

Devuelve el resumen individual autenticado:

```json
{
  "year": 2026,
  "username": "usuario",
  "estimated": false,
  "totalListeningSeconds": 123456,
  "totalMinutes": 2058,
  "daysRounded": 1,
  "totalSongsPlayed": 320,
  "songRanking": [
    { "id": "song-id", "title": "Canción", "artist": "Artista", "genre": "Pop", "coverUrl": "/portadas/caratula.webp", "playCount": 24 }
  ],
  "genres": [{ "name": "Pop", "playCount": 24 }],
  "mostPlayedSong": { "id": "song-id", "title": "Canción", "artist": "Artista", "genre": "Pop", "coverUrl": "/portadas/caratula.webp", "playCount": 24 }
}
```

`songRanking` está ordenado de más a menos reproducciones. `estimated` indica que se usó una estimación inicial del historial existente. `404` si todavía no hay estadísticas para esa cuenta; `423` si aún no se ha publicado o el periodo ya caducó.

#### `POST /{api|pc|web}/wrapped/:year/share`

Publica el resumen congelado y crea (o reutiliza) su enlace compartible. Devuelve el resumen más `shareUrl` y `posterUrl`. No acepta un cuerpo.

#### `GET /{api|pc|web}/wrapped/:year/video`

Genera y descarga el vídeo MP4 individual (`Content-Disposition: attachment`). El servidor guarda una copia privada en `servidor/portadas/wrapped-cache/` y la conserva hasta `expiresAt`; la carpeta está excluida de la ruta estática de portadas. Si hay una precompilación vigente, devuelve exactamente ese MP4 y su snapshot, sin renderizarlo de nuevo. Si no hay precompilado, el primer acceso lo genera bajo demanda; las solicitudes iguales reutilizan el archivo o comparten el render en curso. Todas las generaciones de Wrapped (precompilaciones, demos y solicitudes bajo demanda) se procesan de una en una. Android y PC muestran el progreso real de recopilación, render, finalización y descarga. Android conserva además una copia en su caché privada; PC mantiene el vídeo en memoria mientras el visor está abierto. `404` si no hay actividad en ese año y `423` si Wrapped no está disponible.

#### `GET /{api|pc|web}/wrapped/:year/video/status`

Consulta el progreso de la generación para la cuenta autenticada. Devuelve `phase` (`idle`, `queued`, `collecting`, `rendering`, `finalizing`, `ready` o `failed`) y `progress` de `0` a `100`. No almacena ni devuelve datos de canciones.

#### Rutas públicas

- `GET /api/wrapped/shared/:token` devuelve el resumen guardado.
- `GET /api/wrapped/shared/:token/poster.svg` descarga una tarjeta SVG.
- `GET /api/wrapped/shared/:token/preview.png` devuelve la tarjeta final del vídeo como PNG público para la vista previa de enlaces; la respuesta se puede cachear durante 5 minutos y la URL lleva una versión del snapshot.
- `GET /api/wrapped/shared/:token/video` reproduce o descarga el MP4 y reutiliza la misma caché hasta que caduque Wrapped.
- `GET /api/wrapped/shared/:token/video/status` consulta el progreso de la generación pública.
- `/share/wrapped/:token` muestra la página web compartible e incluye metadatos Open Graph/Twitter para que los servicios de mensajería puedan generar la miniatura antes de ejecutar JavaScript.

Los enlaces dejan de funcionar al caducar la disponibilidad. Las rutas responden `404` si el token no existe, tiene formato inválido o Wrapped ya no está disponible.

---

## API PC `/pc/`

Todos los endpoints salvo `POST /pc/login` y `POST /pc/password/change` requieren autenticación. Las rutas privadas aceptan `Authorization: Bearer <token>` o la cookie `pc_token`. El login devuelve un JWT válido durante 30 días, pero no establece esa cookie. Durante el mantenimiento, el superadministrador conserva el acceso; las cuentas normales reciben `503 SERVICE_MAINTENANCE`.

---

### Autenticación

#### `POST /pc/login`

**Body**
```json
{ "username": "string", "password": "string" }
```

**Respuesta**
```json
{ "token": "...", "username": "user", "id": "uuid", "role": "user" }
```

`role` es `superadmin` o `user`; el servidor determina el valor y lo incluye en el JWT. Si el usuario debe cambiar su contraseña, devuelve `{ "mustChangePassword": true, "username": "user" }` sin token. El token normal dura 30 días, solo autentica rutas `/pc/*` e incluye el rol y la versión de credenciales para revocar sesiones. `400` si faltan campos, `401` si las credenciales no coinciden y `500` ante error de servidor.

#### `POST /pc/password/change`

No requiere sesión. Recibe `username`, `currentPassword`, `newPassword` y `confirmPassword`; valida la clave temporal y devuelve `{ "token": "...", "username": "...", "id": "...", "role": "user" }` al completar el cambio. La contraseña nueva debe cumplir la política descrita en [`POST /api/password/change`](#post-apipasswordchange). Responde `400`, `401` o `409` ante datos/política inválidos, clave temporal incorrecta o cuenta sin cambio pendiente.

#### `GET /pc/verify`

```json
{ "valid": true, "username": "user", "id": "uuid", "role": "user" }
```

`401` si falta el token o no es válido.

---

### Versiones y changelog

#### `GET /pc/version`

```json
{
  "version": "1.5.7",
  "buildNumber": 9,
  "exeUrl": "https://servidor.example/app.exe",
  "exeSha256": "...",
  "notes": "..."
}
```

Devuelve el subobjeto `pc` de `data/updates.json`; si no existe, usa `{ "version": "1.0.0", "exeUrl": "" }`. `buildNumber` es opcional en la consulta: los clientes actuales lo envían para detectar una nueva compilación de la misma versión; una solicitud antigua sin ese parámetro puede recibir `legacyVersion` para detectar la actualización. Requiere JWT PC. Samsung TV no llama a esta ruta para comprobar actualizaciones.

#### `GET /pc/changelog`

```json
{ "version": "1.5.7", "notes": "..." }
```

Devuelve las notas PC de `updates.json`. Si no existen, responde `{ "version": "1.0.0", "notes": "" }`. Requiere JWT PC. Samsung TV no llama a esta ruta.

---

### Canciones

#### `GET /pc/songs`

Acepta `?search=query`, buscando sin distinguir mayúsculas en título, artista, álbum y género. Devuelve un array de objetos `Song` de la biblioteca.

#### `GET /pc/radio/next`

Requiere JWT PC. Devuelve una canción aleatoria de la biblioteca global; `?excludeId=<id>` evita repetir la canción actual si hay más canciones disponibles. Responde `404` cuando no hay canciones y `400` si el identificador de exclusión supera 255 caracteres.

#### `GET /pc/mysongs`

Canciones asociadas al usuario PC. Devuelve array de canciones.

Las canciones personales se resuelven desde `users.songs` y se filtran contra la biblioteca principal, no contra playlists de carpeta.

Devuelve `404` si no se encuentra la cuenta autenticada y `500` ante error de servidor.

---

### Favoritos

#### `GET /pc/favorites`

Devuelve array de IDs de canciones favoritas.

El endpoint conserva el contrato de IDs por cuenta; no crea una playlist manual ni hace públicos los favoritos.

#### `POST /pc/favorites/:id`

```json
{ "success": true }
```

Agregar un ID repetido es idempotente. `404` si no se encuentra la cuenta autenticada; no valida que el ID pertenezca a una canción existente.

#### `DELETE /pc/favorites/:id`

```json
{ "success": true }
```

Eliminar un ID ausente no produce error. `404` si no se encuentra la cuenta autenticada.

---

### Playlists

#### `GET /pc/playlists`

Devuelve playlists propias y playlists donde el usuario sea colaborador.

#### `GET /pc/playlists/public` y `GET /pc/playlists/shared/:token`

La primera devuelve playlists públicas y requiere JWT PC. La segunda obtiene una playlist por token compartido y no requiere JWT.

#### `POST /pc/playlists`

**Body**
```json
{ "name": "Mi playlist", "songs": ["id1"], "coverColor": "#1DB954", "visibility": "private" }
```

`name` es obligatorio (máximo 255 caracteres); `songs` solo puede contener IDs presentes en la biblioteca global. `visibility` admite `private` o `public`, por defecto `private`.

#### `PUT /pc/playlists/:id`

**Body**
```json
{ "name": "string?", "songs": []?, "coverColor": "string?" }
```

El propietario o un colaborador `edit` puede cambiar canciones. Solo el propietario puede cambiar nombre, color y visibilidad. `404` si el usuario no puede editar.

**Respuesta** — Objeto playlist actualizado.

#### `DELETE /pc/playlists/:id`

`DELETE` elimina únicamente playlists propias. El éxito se devuelve como `{ "success": true }`.

`POST /pc/playlists/:id/cover` sube el campo multipart `cover`; el servidor lo convierte a WebP y lo guarda en `portadas/portadas_playlist/`.

`POST /pc/playlists/:id/share` devuelve un token y URL; `POST /pc/playlists/shared/:token/import` crea o devuelve la copia privada independiente del usuario. `POST /pc/playlists/:id/collaborators` recibe `{ "username": "...", "permission": "view" | "edit" }`; `DELETE /pc/playlists/:id/collaborators/:username` quita un colaborador. Las invitaciones separadas usan `POST /pc/playlists/:id/collaborator-invites`, `GET /pc/playlists/collaborator-invites/:token`, `POST /pc/playlists/collaborator-invites/:token/accept` y `DELETE /pc/playlists/:id/collaborator-invites/:token`. Solo el propietario puede crearlas/revocarlas; aceptarlas requiere JWT PC.

El detalle de playlist del cliente PC usa estas rutas existentes para editar canciones y metadatos, compartir, cambiar la portada, administrar colaboradores y borrar playlists propias; no requiere endpoints adicionales. El instalador registra el protocolo `yfitops://`; `yfitops://playlist/<token>` abre una playlist compartida dentro del cliente. El lanzamiento desde un navegador puede requerir confirmación.

#### Perfil e historial PC

`GET /pc/profile` devuelve el perfil autenticado e incluye `avatarUrl` (ruta de la foto de perfil o `null`); el menú de cuenta de escritorio usa esa URL para mostrar la foto sincronizada y muestra la inicial del usuario si no hay avatar. `POST /pc/profile/avatar`, `DELETE /pc/profile/avatar` y `GET /pc/history` tienen el mismo contrato que sus equivalentes `/api/`. No se añade una ruta nueva: los clientes móviles, PC y TV comparten los datos de perfil, playlists y reproducciones de la misma cuenta.

---

#### `GET /pc/folderplaylists`

Devuelve metadatos de playlists físicas heredadas que todavía pueden guardarse en una cuenta. Su audio ya puede estar consolidado en `playlist/global/`; las referencias se conservan para esa conversión. Sin parámetros conserva la respuesta heredada con canciones incluidas; `?includeSongs=false` devuelve metadatos ligeros con `songCount`. Las apps actuales no muestran estas playlists en Colecciones.

#### `GET /pc/folderplaylists/:id/songs`

Devuelve `{ songs, total, offset, limit, nextOffset, hasMore }`, con hasta 200 canciones en orden original. Admite `offset`, `limit` y búsqueda opcional `search` por título, artista o álbum.

#### `POST /pc/folderplaylists/sync`

Deshabilitado para cuentas PC/TV y responde `403`; usa la tarea correspondiente del panel administrativo.

No hay endpoint PC para subir canciones ni para sincronizar la biblioteca principal.

### Playlists inteligentes

`/pc/smart-playlists` tiene el mismo contrato, reglas combinadas con AND, criterios de orden y límites que `/api/smart-playlists`. Las definiciones se separan por usuario; cada consulta de canciones vuelve a calcularse con favoritos, biblioteca e historial de reproducción actual. La última instantánea puede reproducirse offline si el cliente la conserva, pero no se refresca hasta recuperar conexión.

---

### Telemetría

#### `POST /pc/performance`

Registra únicamente la duración hasta que comienza la reproducción.

**Body**
```json
{ "metricType": "playback_start", "platform": "pc", "durationMs": 1250 }
```

`platform` admite `pc` o `tv`; `durationMs` debe ser un entero entre 0 y 300000. Responde `202 { "recorded": true }` o `400` si los datos no son válidos. Requiere JWT PC; no se almacena el usuario ni la canción en esta muestra.

#### `POST /pc/heartbeat`

**Body**
```json
{
  "songId": "uuid",
  "isPlaying": true,
  "elapsedMs": 12400,
  "playlistId": "uuid?",
  "playlistType": "manual",
  "deviceId": "stable-client-id",
  "positionMs": 84500,
  "durationMs": 210000,
  "song": { "id": "uuid", "title": "Canción", "artist": "Artista", "url": "/canciones/audio.mp3" }
}
```

`playlistId`/`playlistType` opcionales, igual que en `/api/heartbeat` (ver esa sección para el detalle).

**Respuesta**
```json
{
  "activeListeners": 2,
  "newAchievements": [{ "id": "...", "icon": "note", "title": "...", "description": "..." }],
  "warning": "Estás mandando peticiones muy seguido..."
}
```

`warning` solo aparece cuando este usuario se está acercando al límite de peticiones (ver [Rate limiting y protección anti-spam](#rate-limiting-y-protección-anti-spam)).

`deviceId`, `positionMs`, `durationMs` y `song` son opcionales para clientes antiguos. Los clientes actuales usan estos campos para compartir el estado de reproducción con Android. `GET /pc/playback?deviceId=<id>` y `POST /pc/playback/control` tienen el mismo contrato que las rutas `/api/playback` y `/api/playback/control`; requieren JWT PC. El estado es temporal en memoria y caduca tras 120 segundos sin heartbeat, sin modificar el esquema SQL. Las rutas protegidas responden `401` si el token es inválido o su sesión fue revocada.

`elapsedMs` debe ser el delta desde el heartbeat anterior, no el tiempo total de la pista. Se suma solo cuando es un número entre 1 y 7.199.999, y se redondea a segundos; envía `0` durante pausas. Una reproducción nueva se cuenta al cambiar a un `songId` distinto con `isPlaying: true`; reanudar la misma canción no incrementa el total.

`activeListeners` cuenta usuarios con `songId` en un heartbeat recibido durante los últimos 180 segundos; un estado pausado con `songId` también cuenta durante ese intervalo.

#### `POST /pc/latency`

**Body**
```json
{ "latencyMs": 42 }
```

**Respuesta**
```json
{ "ok": true }
```

Solo registra `latencyMs` si es un número mayor que `0` y menor que `30000`. Los valores fuera del intervalo se ignoran y responden igualmente `200` con `{ "ok": true }`.

#### `GET /pc/status`

```json
{ "songs": 123, "playlists": 12, "users": 5, "activeListeners": 2, "status": "OK" }
```

`activeListeners` cuenta usuarios vistos en reproducción durante los últimos 120 segundos.

---

#### `POST /pc/refresh-covers`

Deshabilitado para cuentas PC/TV y responde `403`; solo el panel administrativo puede cambiar portadas del catálogo.

---

#### `GET /pc/ping`

```json
{ "pong": 1681234567890 }
```

---

### Logros y estadísticas (PC)

#### `GET /pc/achievements`

Devuelve los logros activos y el progreso/desbloqueo del usuario autenticado. Tiene la misma estructura que [`GET /api/achievements`](#logros).

#### `POST /pc/achievements/:id/claim`

Reclama un logro activo marcado `clientReported`. Tiene el mismo contrato que [`POST /api/achievements/:id/claim`](#logros).

#### `GET /pc/stats/me`

Se conserva por compatibilidad y responde `403`; las estadísticas personales solo se muestran mediante YFitops Wrapped.

---

## API Web `/web/`

Todos los endpoints salvo `POST /web/login`, `POST /web/logout` y `POST /web/password/change` requieren la cookie `web_token`. La sesión expira a los 3 días. Las operaciones marcadas como administrativas requieren el rol correspondiente.

Las rutas de playlists también se publican bajo `/web/` y usan la cookie de sesión web. Se aplican los mismos contratos de copia independiente e invitación colaborativa descritos para `/api/`; las páginas compartidas usan `POST /web/playlists/shared/:token/import` y `POST /web/playlists/collaborator-invites/:token/accept`.

---

### Autenticación

#### `POST /web/login`

**Body**
```json
{ "username": "string", "password": "string" }
```

**Respuesta**
```json
{ "success": true, "username": "admin" }
```

Si el usuario debe cambiar su contraseña, devuelve `{ "mustChangePassword": true, "username": "admin" }` sin establecer cookie. En un inicio normal establece `web_token` (HttpOnly, `SameSite=Lax`, duración 3 días). `400` si faltan credenciales; `401` si no coinciden.

#### `POST /web/password/change`

No requiere sesión; recibe `username`, `currentPassword`, `newPassword` y `confirmPassword`. Si el cambio obligatorio se completa, establece `web_token` y devuelve `{ "success": true, "username": "admin" }`. La contraseña nueva debe cumplir la política descrita en [`POST /api/password/change`](#post-apipasswordchange).

#### `POST /web/logout`

```json
{ "success": true }
```

No requiere una sesión válida; elimina la cookie si existe.

#### `GET /web/public-config`

No requiere sesión. Devuelve únicamente los datos públicos de contacto configurados por el operador:

```json
{ "contactEmail": "admin@example.com" }
```

La respuesta no se almacena en caché.

#### `GET /web/me`

```json
{ "username": "admin", "role": "superadmin", "avatarUrl": "/portadas/portadas_perfil/uuid.webp" }
```

`avatarUrl` es `null` si no hay foto de perfil. La respuesta no se almacena en caché. `401` si falta o expiró la cookie.

---

### Avisos públicos y tareas administrativas

Las rutas de administración siguientes requieren rol `superadmin`.

#### Avisos

- `GET /web/admin/notices` lista avisos y los servicios permitidos.
- `POST /web/admin/notices` publica `{ title, service, severity, status, message }`.
- `PUT /web/admin/notices/:id` actualiza título, servicio o severidad.
- `POST /web/admin/notices/:id/updates` agrega una actualización con fecha/hora y cambia el estado; `resolved` conserva el historial.
- `DELETE /web/admin/notices/:id` elimina el aviso y sus actualizaciones.

Servicios admitidos: `platform`, `api`, `streaming`, `web`, `mobile`, `desktop`. Estados: `planned`, `investigating`, `identified`, `monitoring`, `resolved`. Severidad: `maintenance`, `degraded`, `outage`. El endpoint público `GET /status/public` solo expone esos nombres/estados y textos publicados; rechaza URLs, IP, credenciales y detalles internos.

#### Tareas de larga duración

- `POST /web/admin/tasks` inicia `{ "type": "library-sync" | "folder-playlist-sync" | "artwork-refresh" | "missing-cover-fill" }` y devuelve `202` con un ID. Para Wrapped, acepta `{ "type": "wrapped-precompile-all", "year": 2026 }`; procesa las cuentas en serie y solo incluye las que tienen actividad en ese año (no usa el total histórico). `GET /web/admin/tasks/:id` expone cuenta actual, fase, porcentaje de render, tiempo transcurrido, cuentas procesadas y totales generados/reutilizados/omitidos/fallidos. Los mismos avances se registran en la consola. El render cede el event loop y limita FFmpeg para mantener receptivo el servidor; se asocian el MP4 y el snapshot que verá el usuario, y el MP4 sustituido se elimina al terminar correctamente. `missing-cover-fill` revisa primero la carátula incrustada y los archivos locales, y después busca portada solo para canciones globales con `cover_url` vacío; guarda los resultados y actualiza las referencias de playlists.
- La tarea `library-sync` incorpora archivos de audio nuevos, quita del catálogo los que ya no están en la carpeta global y actualiza `title`/`artist` de canciones existentes cuando el nombre sigue el formato `artista - título`. El progreso incluye el contador `updated`.
- `POST /web/admin/tasks/uploads` acepta `multipart/form-data` con 1–20 archivos de audio en `audio`; el procesamiento posterior queda registrado como `batch-upload`.
- `POST /web/admin/tasks/mp3-renames` acepta `multipart/form-data` con un CSV UTF-8 de hasta 2 MB en el campo `csv`. La primera fila debe ser `nombreantiguo;nombrenuevo;generoantiguo;generonuevo;eliminar` o `generoantiguo;generonuevo`; no se admiten otros encabezados. Para cambiar solo el género, indica `nombreantiguo` y `generonuevo`, deja vacío `nombrenuevo` y, opcionalmente, indica `generoantiguo` como valor esperado. Para renombrar, completa `nombrenuevo`; para eliminar, rellena solo `eliminar`. El formato de dos columnas unifica un alias globalmente: cada nombre antiguo se reemplaza en todas las canciones globales y sus referencias de playlists. El género nuevo debe ser una sola categoría.
- `POST /web/admin/tasks/playlist-user-link/preview` acepta un CSV UTF-8 de hasta 2 MB en el campo multipart `csv`; las columnas deben ser canción y artista (por ejemplo, `canciones;artistas`). Compara ambos campos contra la biblioteca global ignorando mayúsculas, tildes y espacios repetidos. Devuelve `total`, `matched`, `canLink`, `matchedSongIds` y `unresolved`; no escoge automáticamente coincidencias ambiguas. `canLink` es verdadero cuando hay al menos una coincidencia única: filas ausentes o ambiguas se omiten, no bloquean la creación. Límite: 10.000 filas.
- `POST /web/admin/tasks/playlist-user-link` acepta el mismo CSV más los campos multipart `userId` y `name`. Crea una playlist virtual privada con las canciones que tienen coincidencia única y siguen presentes en global. Devuelve `{ "id", "name", "songCount", "omittedCount" }`; responde `409` si no se identificó ninguna canción o cambió el catálogo desde la vista previa.
- `GET /web/admin/tasks` lista como máximo 100 tareas recientes.
- `GET /web/admin/tasks/:id` consulta una tarea individual.
- `POST /web/admin/tasks/:id/control` acepta `{ "action": "pause" | "resume" | "stop" }` para controlar tareas `mp3-rename-import` y `missing-cover-fill`. La búsqueda de portadas se pausa automáticamente al recibir HTTP 429/403; el estado incluye proveedor y espera estimada, y **Reanudar** vuelve a intentar la canción pendiente. Detener conserva los cambios ya aplicados.

Cada registro incluye `state` (`queued`, `running`, `pausing`, `paused`, `cancelling`, `completed`, `cancelled` o `failed`), `progress.current`, `progress.total`, `details` y marcas de tiempo. Los controles de pausa y reanudación son cooperativos y se ofrecen para las tareas de corrección MP3 y completar portadas faltantes; el control en memoria no sobrevive al reinicio del servidor, que marca las tareas activas como interrumpidas. Para el CSV, se procesan primero los renombrados y después las eliminaciones. Si un nombre de borrado coincide con el origen o destino de cualquier fila de renombrado, se conserva y el conflicto aparece en `details.errors`. Las demás eliminaciones retiran el archivo físico, el registro de `songs`, las referencias de playlists, favoritos y canciones del usuario. Una eliminación repetida se considera completada solo si no existe ni el archivo ni su fila en `songs`; si solo falta uno de los dos, se informa el error sin borrar el otro. Una portada solo se elimina si la comprobación confirma que ya no está en uso. Si el origen de un renombrado ya no figura en `songs`, pero el destino sí existe tanto en la base de datos como en disco, la operación se reconcilia actualizando sus metadatos sin volver a renombrar el archivo. Los renombrados conservan el ID de la canción y actualizan `filename` y `url`; si el nuevo nombre sigue el formato `artista - título`, también actualizan `title` y `artist` y esos campos en las referencias de playlists. El panel diferencia renombrados nuevos de los ya reconciliados y eliminaciones nuevas de las que ya estaban hechas. Cualquier otro caso no coincidente queda en `details.errors`; las demás filas continúan. El panel muestra progreso, operaciones restantes, tiempo estimado y controles de pausa, reanudación y detención, además de una lista de errores. El panel consulta solo el registro de tarea; no descarga la biblioteca para mostrar el progreso. Los endpoints síncronos existentes no cambian.

Ejemplo de filas (el género antiguo puede omitirse):

```csv
nombreantiguo;nombrenuevo;generoantiguo;generonuevo;eliminar
cancion.mp3;;;Rock;
cancion-antigua.mp3;cancion-nueva.mp3;Pop;Rock;
;;;;duplicado.mp3
```

La ruta responde `400` si el CSV falta, excede el límite, no usa exactamente uno de esos encabezados o contiene nombres/filas no válidos; admite hasta 10.000 operaciones. Una fila sin cambios se ignora. Las actualizaciones de género se guardan en la canción global y sus referencias de playlist sin renombrar el archivo ni escribir etiquetas ID3.

Ejemplo para unificar alias en toda la biblioteca:

```csv
generoantiguo;generonuevo
Alfro-beat;Afrobeat
Alfobreat;Afrobeat
```

El formato global actualiza las etiquetas en las canciones y sus referencias de playlist; no altera títulos, archivos ni etiquetas ID3.

---

### Wrapped administrativo

Todas estas rutas requieren sesión web y rol `superadmin`.

- `GET /web/admin/wrapped?year=2026` devuelve `{ "users": [{ "id": "...", "username": "..." }], "schedule": { ... }, "precompiledCount": 12 }`, con las cuentas, la programación y el número de MP4 precompilados vigentes del año. `schedule.cancelled` indica si la publicación está cancelada.
- `PUT /web/admin/wrapped/release` guarda `{ "year": 2026, "releaseAt": "2026-12-01T18:00:00.000Z", "availabilityDays": 10 }`. La fecha debe pertenecer al año configurado. La disponibilidad mínima es de 5 días y no puede superar el tiempo restante hasta el 1 de enero UTC siguiente. Devuelve el objeto `schedule` con `releaseAt`, `availabilityDays`, `expiresAt`, `cancelled`, `released`, `expired` y `available`; `400` si la fecha o duración no son válidas. Guardar una programación activa otra vez si estaba cancelada.
- `DELETE /web/admin/wrapped/release` acepta `{ "year": 2026 }`. Cancela la publicación, desactiva los enlaces compartidos y elimina los MP4 precompilados; devuelve `{ "schedule": { ... }, "removed": 2, "removedFiles": 2 }`. Responde `409` si no hay una programación activa o si está en curso una precompilación; una publicación cancelada no se precompila automáticamente ni se puede precompilar manualmente.
- `POST /web/admin/tasks` acepta `{ "type": "wrapped-precompile-all", "year": 2026 }` para precompilar, de una en una, las cuentas con actividad en ese año. Devuelve `202` con el ID de tarea; `GET /web/admin/tasks/:id` expone el progreso global y de la cuenta actual, fase, porcentaje, tiempo transcurrido, totales y errores. La consola registra los mismos cambios de cuenta/fase/progreso. El trabajo reemplaza los snapshots y vídeos anteriores solo después de generar los nuevos, y elimina los archivos ya sustituidos cuando no siguen referenciados.
- `DELETE /web/admin/wrapped/precompiled` acepta `{ "year": 2026 }` y elimina las referencias y archivos precompilados del año elegido. Responde `409` si hay una precompilación activa; si no había archivos devuelve `200` con `removed: 0`.
- `POST /web/admin/wrapped/demo` acepta `{ "userId": "uuid", "year": 2026 }`, encola el render y responde `202` con `{ "jobId": "...", "status": "queued", "phase": "queued", "progress": 0 }`. Solo lee estadísticas; no publica el resumen ni modifica o elimina datos.
- `GET /web/admin/wrapped/demo/:jobId` devuelve el estado (`queued`, `rendering`, `completed` o `failed`), la fase, el porcentaje real y, si falla, el mensaje de error.
- `GET /web/admin/wrapped/demo/:jobId/download` descarga el MP4 una vez terminado; responde `409` mientras se renderiza. Los trabajos y temporales caducan tras 30 minutos. Las tres rutas requieren rol `superadmin`; el panel consulta y muestra el progreso durante la generación. `404` si la cuenta, los datos o el trabajo no existen.

El panel está en `/panel-admin/wrapped`. Desde ahí se puede lanzar la precompilación manual, consultar cuentas procesadas de un total, porcentaje y tiempo transcurrido, eliminar los precompilados o cancelar la publicación; las confirmaciones usan diálogos propios de YFitops. El servidor también empieza la precompilación automática 3 horas antes de la fecha programada. Solo se incluyen cuentas con actividad en las estadísticas de ese año (no el total histórico); una cuenta sin actividad no se renderiza ni bajo demanda. Los MP4 viven en `servidor/portadas/wrapped-cache/`, nunca se sirven como archivos estáticos y caducan con Wrapped. Al alcanzar la fecha de caducidad configurada, el servidor elimina los MP4 y sus metadatos, los snapshots compartidos y las tablas anuales de escucha y reproducciones; la limpieza se ejecuta al arrancar y cada cinco minutos. Las estadísticas históricas (`user_listening_stats`) no se borran. Las tablas anuales dejan de recibir nuevos registros después de su caducidad.

### Versiones

#### `GET /web/updates` y `PUT /web/updates`

`GET` requiere sesión web autenticada y devuelve el documento completo que se guarda en `data/updates.json`; los usuarios lo usan para descargar las aplicaciones. `PUT` requiere rol `superadmin`:

```json
{
  "version": "1.6.7",
  "versionCode": 27,
  "packageName": "com.musicapp",
  "apkUrl": "https://servidor.example/app.apk",
  "apkSha256": "64 caracteres hexadecimales",
  "notes": "Notas Android",
  "pc": {
    "version": "1.5.7",
    "buildNumber": 9,
    "legacyVersion": "1.5.2",
    "exeUrl": "https://servidor.example/app.exe",
    "exeSha256": "64 caracteres hexadecimales",
    "notes": "Notas PC"
  }
}
```

`PUT` requiere rol `superadmin` y el mismo objeto completo. Las versiones deben tener formato `x.y.z`; `versionCode` debe ser entero positivo; el paquete Android debe ser `com.musicapp`; los enlaces deben usar HTTPS; los hashes pueden ser vacíos o SHA-256 hexadecimal de 64 caracteres; las notas son texto de hasta 10000 caracteres. En `pc`, `buildNumber` y `legacyVersion` son opcionales; el primero debe ser entero positivo y el segundo una versión `x.y.z` o `null`. Si se omiten, se conservan los valores existentes. Responde `400` si los metadatos son inválidos y devuelve el documento actualizado si se guarda correctamente. TV queda fuera de este sistema.

#### `GET /web/version` y `PUT /web/version` (compatibilidad)

Son rutas heredadas. `GET` devuelve el mismo documento unificado; `PUT` solo modifica la versión Android indicada por `version`. Para administrar todos los metadatos usa `/web/updates`. `GET` requiere sesión web; `PUT` requiere rol `superadmin`.

---

### Usuarios

#### `GET /web/users`

Devuelve `[{ "id": "...", "username": "..." }]`. Requiere rol `superadmin`.

#### `POST /web/users`

> Requiere rol `superadmin`.

**Body**
```json
{ "username": "string" }
```

El servidor genera una contraseña temporal aleatoria y la incluye una sola vez en la respuesta `201`: `{ "id": "uuid", "username": "...", "temporaryPassword": "..." }`. La cuenta debe cambiarla antes de usar las apps. `400` si el nombre no es válido; `409` si ya existe; `403` sin rol administrativo.

#### `POST /web/users/:id/reset-password`

Requiere rol `superadmin`; no acepta body. Genera una nueva contraseña temporal, exige el cambio al siguiente inicio de sesión e incrementa la versión de credenciales para revocar las sesiones anteriores. Responde `{ "username": "...", "temporaryPassword": "..." }`; la contraseña se muestra solo en esta respuesta. `404` si no existe el usuario.

#### `DELETE /web/users/:id`

> Requiere rol `superadmin`.

Devuelve `{ "success": true, "cleanupWarnings": [] }`. Elimina la cuenta y sus datos asociados, incluidos playlists propias, favoritos, perfiles, historial, estadísticas, logros, sesiones de Spotify, datos de colaboración e invitaciones. También intenta borrar las fotos de perfil y portadas propias; los nombres de archivos que no se hayan podido borrar se devuelven en `cleanupWarnings`. La cuenta del administrador conectado no se puede eliminar desde su propia sesión (`409`). `404` si no existe el usuario o `403` sin rol administrativo.

---

### Estadísticas web

#### `GET /web/admin/performance?days=7|30`

Requiere rol `superadmin`. Devuelve muestras agregadas por fecha, tipo y plataforma, sin usuario, IP o canción:

```json
{
  "days": 7,
  "retentionDays": 30,
  "metrics": [
    {
      "date": "2026-11-21",
      "metricType": "playback_start",
      "platform": "android",
      "sampleCount": 12,
      "averageMs": 850,
      "minMs": 300,
      "maxMs": 2400,
      "successRate": 100,
      "bytes": 0
    }
  ]
}
```

Los tipos son `upload`, `download` y `playback_start`. Las subidas se miden al completar la solicitud de carga del panel; las descargas miden la respuesta de audio del servidor; Android, PC y TV informan el tiempo hasta empezar la reproducción. Las muestras con más de 30 días se eliminan al arrancar el servidor y cada hora. `days` solo admite 7 o 30; el valor predeterminado es 30.

Las descargas de audio se clasifican por el parámetro `yfitops_client` enviado por Android, PC y TV, o por `X-YFitops-Client`. El servidor conserva como respaldo la detección por User-Agent: un navegador reconocido se registra como `web`. Las plataformas válidas son `android`, `pc`, `tv`, `web` y `unknown`; en el panel web, `unknown` se presenta como `Otros / no identificado`. Esta categoría puede incluir muestras históricas creadas antes de las marcas de plataforma o peticiones directas desde herramientas externas; no implica que exista una cuarta aplicación YFitops ni se relabelan muestras históricas ya guardadas.

#### `GET /web/stats/me`

Se conserva por compatibilidad y responde `403`; las estadísticas personales solo se muestran mediante YFitops Wrapped.

#### `GET /web/users/:id/stats`

Devuelve estadísticas y progreso de logros de un usuario. Requiere sesión web autenticada con rol `superadmin`.

**Respuesta**
```json
{
  "totalListeningSeconds": 45230,
  "totalHours": 12.6,
  "year": 2026,
  "yearListeningSeconds": 18000,
  "yearListeningHours": 5,
  "totalSongsPlayed": 312,
  "favoritesCount": 24,
  "currentStreak": 5,
  "mostPlayedSong": null,
  "mostPlayedPlaylist": null,
  "mostPlayedArtist": null,
  "mostPlayedGenre": null,
  "achievementsUnlocked": 18,
  "achievementsTotal": 100
}
```

`totalListeningSeconds` y `totalHours` son el total histórico y nunca se eliminan por la caducidad de Wrapped. `yearListeningSeconds` y `yearListeningHours` son los datos del año UTC actual y se limpian cuando caduca ese Wrapped.

Incluye el total de canciones favoritas y las reproducciones, además de la canción, playlist, artista y género más escuchados y el progreso de logros. Los campos `mostPlayedSong`, `mostPlayedPlaylist`, `mostPlayedArtist` y `mostPlayedGenre` son `null` cuando aún no hay datos.

---

### Gestión administrativa de playlists

Todas las rutas de esta sección requieren rol `superadmin`. `:type` admite `global`, `manual` o `folder`, salvo las rutas de nombre y portada de playlist, que solo aceptan `manual` o `folder`.

#### `GET /web/admin/playlists`

Devuelve primero una entrada virtual `global` llamada `Biblioteca global`, seguida de playlists manuales y playlists físicas heredadas que aún pueden vincularse a una cuenta. Cada entrada incluye `type`, `id`, `name`, `coverUrl` y `songs`; la biblioteca global contiene las canciones indexadas y no corresponde a una carpeta-playlist. Las playlists manuales incluyen `coverColor`, `userId` y `visibility`; las heredadas incluyen `folderName`, `source` y, si ya se vincularon pero falta retirar su carpeta, `importedPlaylistId` e `importedUserId`. La carga no espera la indexación inicial, que continúa en segundo plano.

#### `GET /web/admin/playlists/:type/:playlistId/mp3-filenames.csv`

Descarga un CSV adjunto con columnas `artista;nombre_mp3;generos`, solo para archivos `.mp3`. `generos` puede estar vacío o contener varias etiquetas separadas por comas. Para una playlist manual o de carpeta se conserva el orden almacenado; la biblioteca global usa el orden por título e ID que muestra el panel. Requiere `superadmin`; responde `400` ante un tipo inválido y `404` si no existe la playlist.

#### `GET /web/admin/playlists/scan-status`

Devuelve `{ "status": "idle|running|complete|error", "totalSongs": number|null }` para la migración/indexación inicial. El panel consulta este estado y actualiza la biblioteca global cuando termina.

#### `POST /web/admin/playlists/folder/:id/link`

Vincula una playlist física heredada con una cuenta y la convierte en playlist manual:

```json
{ "userId": "UUID del usuario", "visibility": "private" }
```

`visibility` admite `private` o `public`. El servidor verifica por SHA-256 que cada archivo de audio de la carpeta antigua tenga una copia idéntica en la biblioteca global, convierte la portada local a WebP y la guarda en `portadas/portadas_playlist/`. Tras crear la playlist y guardar su visibilidad, elimina la carpeta física antigua y sincroniza el índice. La playlist resultante mantiene el nombre y el orden de las canciones y aparece en la cuenta del usuario.

Responde `201` con `{ playlist, cleanupPending: false, created: true }`. Si no existe copia idéntica de alguna canción, responde `409` y conserva la carpeta. Si la playlist ya se creó pero no se pudo retirar la carpeta, responde con `cleanupPending: true`; vuelve a llamar la misma ruta sin cuerpo para reintentar la limpieza. También devuelve `404` si falta la playlist o el usuario, `400` ante visibilidad inválida y `413` si la portada supera 10 MiB.

#### `PUT /web/admin/playlists/:type/:id`

**Body**
```json
{ "name": "Nuevo nombre" }
```

Renombra una playlist manual. Para `folder`, renombra la colección y actualiza sus URLs asociadas. `global` no admite renombrado. Devuelve la playlist actualizada.

#### `POST /web/admin/playlists/:type/:id/songs`

**Body** — `multipart/form-data`, campo `audio` y, opcionalmente, campos de texto `title`, `artist`, `album` y `genre`. El panel pide el título y permite completar o corregir los demás metadatos antes de subir. Los valores se guardan en `songs` y, para una playlist manual, en sus referencias. Con `:type=global`, incorpora la canción al catálogo compartido; con `manual`, la añade a esa playlist. No permite subir a `folder`: las colecciones antiguas se vinculan a una cuenta y su audio ya pertenece al catálogo global. Acepta `.mp3`, `.m4a`, `.wav`, `.flac` y `.ogg`. Para MP3, escribe las etiquetas de título/artista/álbum cuando cambian y renombra el archivo físico como `artista - título.mp3` (o `título.mp3` sin artista); si el nombre ya existe, añade un sufijo numérico sin sobrescribirlo. Responde `201` con el objeto canción, incluido `filename`; `400` si falta el archivo, los metadatos enviados no son válidos o el tipo es `folder`, `403` sin permisos y `404` si no existe la playlist.

#### `POST /web/admin/playlists/:type/:id/cover`

**Body** — `multipart/form-data`, campo `cover` (PNG, JPG, JPEG o WEBP; máximo 8 MiB). El servidor la convierte a WebP (máximo 1200 px por lado) y actualiza la portada de la playlist. No se aplica a `global`. Requiere `ffmpeg`; si la conversión falla, responde `500`.

#### `PUT /web/admin/playlists/:type/:playlistId/songs/:songId`

**Body**
```json
{ "title": "Nuevo título", "artist": "Artista", "album": "Álbum", "genre": "Pop" }
```

Acepta uno o varios campos entre `title`, `artist`, `genre` y `album`; `genre` admite hasta 255 caracteres y el título no puede quedar vacío. `global` edita la canción compartida y sus referencias; también puede apuntarse a una canción de una playlist manual o de carpeta. Cambiar solo el género no renombra el archivo ni modifica sus etiquetas ID3. Si se edita título, artista o álbum de un MP3, escribe las etiquetas ID3 con `ffmpeg` y deriva el nombre físico de `artista - título.mp3` (o `título.mp3` sin artista), sanitizando caracteres no válidos. Si el destino ya existe, agrega un sufijo numérico y no sobrescribe el archivo. Actualiza `filename` y `url` en el catálogo, las playlists y sus referencias JSON sin recodificar el audio. Si falla la escritura o la transacción MySQL, intenta restaurar el nombre y las etiquetas originales. Los demás formatos solo actualizan metadatos y referencias, sin renombrar el audio. Requiere `superadmin`; responde `400` ante metadatos inválidos, `404` si no existe la canción y `500` si no se pueden guardar los cambios.

Responde `200` con la canción actualizada, incluidos el nuevo `filename` y `url` cuando se renombra el MP3.

#### `POST /web/admin/playlists/:type/:playlistId/songs/:songId/cover`

**Body** — `multipart/form-data`, campo `cover` (PNG, JPG, JPEG o WEBP; máximo 8 MiB). El servidor convierte la imagen a WebP (máximo 1200 px por lado) y sustituye la portada asociada a esa canción en el catálogo; si la canción se comparte con otras playlists, estas usan la misma portada. Requiere `ffmpeg`; si la conversión falla, responde `500`.

#### `DELETE /web/admin/playlists/:type/:playlistId/songs/:songId`

Para `global`, elimina la canción del catálogo, el archivo de audio, sus referencias en playlists y los favoritos/asociaciones de usuario. Para `manual` o `folder`, la quita únicamente de esa playlist; la canción compartida no se elimina del catálogo.

---

### Claves de bot

Todos los endpoints de esta sección requieren rol `superadmin`.

El valor de `apiKey` se devuelve al listar, crear o resetear claves; trátalo como secreto. Si hay claves de base de datos, solo las activas autentican. Si la clave presentada no está en la tabla, el middleware también acepta `BOT_API_KEY` como clave legacy configurada en entorno.

#### `GET /web/bot-keys`

Devuelve un array de objetos `BotApiKey`:
```json
[
  {
    "id": "uuid",
    "name": "Mi bot",
    "apiKey": "clave-secreta",
    "active": true,
    "usageCount": 12,
    "avgResponseMs": 34,
    "lastResponseMs": 29,
    "lastUsedAt": "2026-09-26T10:00:00.000Z",
    "createdAt": "2026-09-01T10:00:00.000Z",
    "updatedAt": "2026-09-26T10:00:00.000Z"
  }
]
```

El campo `apiKey` se incluye también al listar; protege la respuesta como un secreto.

#### `POST /web/bot-keys`

Crea una nueva clave de bot.

**Body**
```json
{ "name": "string" }
```

**Respuesta `201`** — Objeto `BotApiKey` con `apiKey` recién generada. Guarda el valor porque es la clave que enviarás como `X-Bot-Key`.

`400` si `name` falta o está vacío; `403` sin rol administrativo.

#### `PUT /web/bot-keys/:id`

Actualiza metadatos de la clave.

**Body**
```json
{ "name": "string?", "active": true }
```

Envía al menos uno de los campos. `active` es booleano. Devuelve el objeto `BotApiKey` actualizado. `404` si no existe la clave o si no envías ningún campo modificable; `403` sin rol administrativo.

#### `POST /web/bot-keys/:id/reset`

Genera una nueva clave secreta para el bot. La clave anterior queda invalidada.

**Respuesta `200`** — Objeto `BotApiKey` con el nuevo `apiKey`; la clave anterior deja de autenticar.
```json
{
  "id": "uuid",
  "name": "Mi bot",
  "apiKey": "nueva_clave_secreta",
  "active": true,
  "usageCount": 12,
  "avgResponseMs": 34,
  "lastResponseMs": 29,
  "lastUsedAt": "2026-09-26T10:00:00.000Z",
  "createdAt": "2026-09-01T10:00:00.000Z",
  "updatedAt": "2026-09-26T10:00:00.000Z"
}
```

`404` si la clave no existe; `403` sin rol administrativo.

#### `DELETE /web/bot-keys/:id`

Elimina la clave permanentemente.

Responde `{ "success": true }`.

Responde `{ "success": true }` incluso si el ID no existía. `403` sin rol administrativo.

---

### Logros (catálogo)

Lectura disponible para cualquier usuario web autenticado. Crear, editar y borrar requiere rol `superadmin`.

#### `GET /web/achievements`

Devuelve el catálogo **completo** (incluye logros inactivos), para gestionarlo desde el panel.

#### `POST /web/achievements`

> Requiere rol `superadmin`.

Crea un logro nuevo.

**Body**
```json
{
  "id": "mi_logro_custom",
  "icon": "guitar",
  "title": "Rockstar",
  "description": "Sube 10 canciones de rock.",
  "category": "library",
  "metric": "songs_uploaded",
  "threshold": 10,
  "clientReported": false,
  "active": true,
  "sortOrder": 999
}
```

`id` es opcional (si no se manda, se genera a partir del título). Para que el logro avance, `metric` debe ser `songs_played`, `unique_songs_played`, `song_play_count`, `listening_hours`, `daily_streak`, `favorites_count`, `playlists_created`, `unique_playlists_played`, `playlist_play_count`, `songs_uploaded`, `night_hours`, `weekend_hours`, `account_age_days`, `achievements_unlocked`, `library_size` o `max_daily_hours`. Usa `metric: "client_reported"` y `clientReported: true` para un logro que el cliente reclamará manualmente. La ruta no valida el catálogo de métricas.

Cada objeto devuelto por `GET /web/achievements` incluye `id`, `icon`, `title`, `description`, `category`, `metric`, `threshold`, `clientReported`, `active`, `sortOrder` y `createdAt`.

**Respuesta `201`** — Objeto del logro creado. `400` si falta `title` o `metric`; `403` sin rol administrativo; `500` si no se puede crear (por ejemplo, por ID duplicado).

#### `PUT /web/achievements/:id`

> Requiere rol `superadmin`.

Actualiza cualquier combinación de campos de un logro existente (mismos campos que en la creación).

Devuelve el logro actualizado; `404` si no existe y `403` sin rol administrativo.

#### `DELETE /web/achievements/:id`

> Requiere rol `superadmin`.

Elimina el logro y sus desbloqueos asociados.

Responde `{ "success": true }` también si el ID no existía; `403` sin rol administrativo.

---

### Descarga

#### `GET /app.apk`

Descarga el APK de la app Android si está disponible en el servidor.

Requiere sesión web autenticada. Responde `404` si no hay APK disponible.

---

## API Bot `/bot/`

La API de bots usa una clave, no JWT. Envía la clave en todas las peticiones:

```http
X-Bot-Key: <BOT_API_KEY>
```

La clave bot es distinta del JWT que devuelve `/api/login`, `/pc/login` o `/web/login`. En `/bot/*`, `Authorization: Bearer <jwt>` no sirve: necesitas que el operador te entregue una bot key y debes enviarla como `X-Bot-Key`.

El operador puede proporcionar la clave legacy configurada en `BOT_API_KEY` o crear una clave desde la API web autenticada `POST /web/bot-keys`. Una clave creada en el panel puede activarse, desactivarse, resetearse o eliminarse desde `/web/bot-keys/:id`. Conserva la clave como secreto y no la incluyas en código público.

La creación/rotación desde `/web/bot-keys` requiere cookie `web_token` y permisos administrativos. El valor `apiKey` se devuelve al crear o resetear la clave; guárdalo entonces, porque el bot solo necesita que el operador se lo entregue.

```bash
curl -i -c web-cookies.txt -X POST "$BASE_URL/web/login" \
  -H 'Content-Type: application/json' \
  -d '{"username":"<usuario-admin>","password":"<contraseña>"}'

curl -i -b web-cookies.txt -X POST "$BASE_URL/web/bot-keys" \
  -H 'Content-Type: application/json' \
  -d '{"name":"discord-bot"}'
```

La respuesta de creación contiene `apiKey`. El archivo local `web-cookies.txt` contiene la sesión web y debe mantenerse privado. La cuenta que crea claves debe tener permisos administrativos; el bot consumidor no necesita esa cookie, solo recibe y envía `apiKey` como `X-Bot-Key`.

Si la clave coincide con una entrada administrada inactiva, la respuesta es `403`. Si no coincide con una entrada, se compara con `BOT_API_KEY`; una clave ausente o incorrecta responde `401`. Las claves administradas registran número de usos y latencia media. No envíes la clave en query params: el único mecanismo aceptado por `/bot/*` es el header `X-Bot-Key`.

**Ejemplo de conexión**
```bash
BASE_URL="https://tu-servidor.example"
BOT_KEY="<clave-entregada-por-el-operador>"

curl -i "$BASE_URL/bot/songs" -H "X-Bot-Key: $BOT_KEY"
```

**Ejemplo Node.js 18+**
```js
const baseUrl = process.env.YFITOPS_URL;
const botKey = process.env.YFITOPS_BOT_KEY;

async function main() {
  const response = await fetch(`${baseUrl}/bot/playlists`, {
    headers: { 'X-Bot-Key': botKey },
  });

  if (response.status === 429) {
    throw new Error(`Rate limited; retry after ${response.headers.get('retry-after')} seconds`);
  }
  if (!response.ok) {
    throw new Error(`YFitops API returned ${response.status}: ${await response.text()}`);
  }

  const playlists = await response.json();
  console.log(playlists);
}

main().catch(console.error);
```

**Elegir playlist y obtener el audio**

`GET /bot/playlists/:name/songs` devuelve objetos canción. Cada `url` apunta al recurso de audio del servidor y es relativa a `BASE_URL`. La ruta estática de audio no necesita `X-Bot-Key`; la clave se usa en las llamadas `/bot/*`.

```js
const baseUrl = process.env.YFITOPS_URL;
const botKey = process.env.YFITOPS_BOT_KEY;
const playlistName = 'Verano 2026';

const playlistResponse = await fetch(
  `${baseUrl}/bot/playlists/${encodeURIComponent(playlistName)}/songs`,
  { headers: { 'X-Bot-Key': botKey } },
);
if (!playlistResponse.ok) throw new Error(`Playlist request failed: ${playlistResponse.status}`);

const songs = await playlistResponse.json();
const song = songs[0];
if (!song) throw new Error('La playlist no tiene canciones');

const audioUrl = new URL(song.url, baseUrl);
const audioResponse = await fetch(audioUrl);
if (!audioResponse.ok) throw new Error(`Audio request failed: ${audioResponse.status}`);
console.log({ title: song.title, artist: song.artist, audioUrl: audioUrl.href });
// Usa audioResponse.body como stream de audio en tu reproductor.
```

### `GET /bot/songs`

Devuelve las canciones de la biblioteca principal. No incluye canciones que solo estén dentro de playlists de carpeta.

**Query opcional**

| Parámetro | Tipo | Comportamiento |
|---|---|---|
| `search` | string | Búsqueda parcial, sin distinguir mayúsculas, en `title`, `artist` y `genre` |

**Respuesta `200`** — Array de [`Song`](#canción-de-biblioteca-song).

Los nombres de campo son los del esquema [`Song`](#canción-de-biblioteca-song); `url` y `coverUrl` son rutas relativas al servidor y se pueden convertir a URL absoluta concatenándolas con `BASE_URL`.

```bash
curl -i "$BASE_URL/bot/songs?search=bad%20bunny" \
  -H "X-Bot-Key: $BOT_KEY"
```

### `GET /bot/playlists`

Lista solo playlists de carpeta, no playlists manuales de usuarios.

**Respuesta `200`**
```json
[
  {
    "id": "id-de-playlist",
    "name": "Verano",
    "songCount": 12,
    "coverUrl": "/playlist/Verano/cover.jpg"
  }
]
```

`coverUrl` puede ser `null` y, cuando contiene una ruta, se resuelve contra el origen del servidor.

Para recuperar la lista completa de canciones de una playlist, usa su `name` con `GET /bot/playlists/:name/songs`; `songCount` permite decidir cuáles consultar.

```bash
curl -i "$BASE_URL/bot/playlists" \
  -H "X-Bot-Key: $BOT_KEY"
```

### `GET /bot/playlists/:name/songs`

Devuelve las canciones de la playlist de carpeta cuyo nombre coincida con `:name`, sin distinguir mayúsculas. Codifica el nombre como un segmento de URL (por ejemplo, `Verano 2026` → `Verano%202026`).

**Respuesta `200`** — Array de objetos [`Song`](#canción-de-biblioteca-song). `404` si no hay playlist con ese nombre.

```json
[
  {
    "id": "id-de-cancion",
    "title": "Tema",
    "artist": "Artista",
    "album": "Verano 2026",
    "duration": 213.4,
    "filename": "tema.mp3",
    "url": "/playlist/Verano%202026/tema.mp3",
    "coverUrl": null
  }
]
```

```bash
curl -i "$BASE_URL/bot/playlists/Verano%202026/songs" \
  -H "X-Bot-Key: $BOT_KEY"
```

### `GET /bot/playlists/shared/:token`

Devuelve la playlist manual asociada a un enlace compartido. Requiere `X-Bot-Key` y un token válido. El campo `songs` contiene IDs de la biblioteca global; el bot puede resolverlos con `GET /bot/songs` y reproducir los `url` de audio resultantes.

```bash
curl -i "$BASE_URL/bot/playlists/shared/<token-del-enlace>" \
  -H "X-Bot-Key: $BOT_KEY"
```

### `GET /bot/random-playlist`

Devuelve una playlist de carpeta elegida al azar, con metadatos y su array `songs` completo. Cada canción incluye `id`, `title`, `artist`, `album`, `duration`, `filename`, `url` y `coverUrl`.

**Respuesta `200`**
```json
{
  "id": "id-de-playlist",
  "name": "Verano",
  "folderName": "Verano",
  "songs": [
    {
      "id": "id-de-cancion",
      "title": "Tema",
      "artist": "Artista",
      "album": "Verano",
      "duration": 213.4,
      "filename": "tema.mp3",
      "url": "/playlist/Verano/tema.mp3",
      "coverUrl": null
    }
  ],
  "coverUrl": "/playlist/Verano/cover.jpg",
  "totalDuration": 3600,
  "source": "folder",
  "createdAt": "2026-09-26T10:00:00.000Z",
  "updatedAt": "2026-09-26T10:00:00.000Z"
}
```

`404` con `{ "error": "No hay playlists" }` si no hay ninguna.

```bash
curl -i "$BASE_URL/bot/random-playlist" \
  -H "X-Bot-Key: $BOT_KEY"
```

### `POST /bot/sync`

Vuelve a escanear las playlists de carpeta. No requiere cuerpo.

**Respuesta `200`**
```json
{ "success": true, "count": 12 }
```

`count` es el número de playlists sincronizadas.

Llama a esta ruta solo cuando el operador haya cambiado las colecciones disponibles; no hace falta llamarla antes de cada lectura.

```bash
curl -i -X POST "$BASE_URL/bot/sync" \
  -H "X-Bot-Key: $BOT_KEY"
```

### `GET /bot/stats`

**Respuesta `200`**
```json
{ "totalSongs": 123, "totalPlaylists": 12 }
```

`totalSongs` suma biblioteca principal y canciones de carpeta, por lo que una canción representada en ambos sitios puede contarse dos veces. `totalPlaylists` cuenta únicamente playlists de carpeta.

```bash
curl -i "$BASE_URL/bot/stats" \
  -H "X-Bot-Key: $BOT_KEY"
```

### Límites de esta API

`/bot/*` es de solo lectura salvo `POST /bot/sync`, que actualiza el índice de playlists de carpeta. No hay endpoints bot para subir audio, modificar canciones, crear playlists manuales, borrar recursos, paginar listas ni filtrar playlists por ID. Los únicos filtros disponibles son `search` en `/bot/songs` y el nombre exacto (sin distinguir mayúsculas) en `/bot/playlists/:name/songs`.

### Errores de bot

| Status | Causa |
|---|---|
| `401` | Falta `X-Bot-Key` o la clave es inválida |
| `403` | La clave coincide con una clave administrada pero está inactiva, o se ha bloqueado temporalmente por rate limit |
| `404` | Playlist solicitada por nombre no encontrada o no hay playlist aleatoria disponible |
| `429` | Se excedió el límite de peticiones; revisa `Retry-After` |

Para `401`, revisa que el header y la clave estén presentes. Para `403`, la clave puede estar desactivada o la IP/clave temporalmente bloqueada; no repitas en bucle. Para `429`, espera el tiempo indicado en `Retry-After` antes de reintentar. El límite de bots es de 240 peticiones por minuto por clave, además del límite global por IP.

---

## QR, sesiones, mantenimiento y YFitops Creators

### Inicio de sesión QR

PC y TV crean una solicitud pública con `POST /auth/qr/requests`:

```json
{ "deviceType": "pc", "deviceName": "Windows 11" }
```

`deviceType` acepta `pc` o `tv`; el nombre se limpia y limita a 120 caracteres. La respuesta incluye `requestId`, `requestSecret`, `qrPayload` y `expiresAt`. El QR contiene el ID y el secreto de esa solicitud, que caduca a los 120 segundos. El cliente PC/TV consulta `GET /auth/qr/requests/:requestId?secret=...`; el estado puede ser `pending`, `approved`, `rejected` o `expired`. Si se aprueba, el JWT y el nombre de usuario se entregan una sola vez. No registres el secreto ni el JWT en logs.

La app móvil, con JWT `/api`, consulta antes de aprobar y pide confirmación explícita:

- `POST /api/security/qr/inspect` con `{ "requestId", "requestSecret" }` devuelve nombre/tipo del dispositivo y expiración.
- `POST /api/security/qr/approve` recibe los mismos campos y crea una sesión PC/TV para esa cuenta.
- `POST /api/security/qr/reject` recibe los mismos campos y rechaza la solicitud.

Las rutas equivalentes `/pc/security/qr/*` requieren un JWT PC. Las solicitudes ya aprobadas, rechazadas o expiradas no pueden decidirse de nuevo.

### Sesiones y ubicación

`GET /api/security/sessions` (también `/pc/security/sessions`) devuelve las sesiones de la cuenta con `sessionId`, `deviceType`, `deviceName`, fechas, estado `active`, `isCurrent` y `location`. El cliente puede etiquetar la sesión actual con `isCurrent: true`; no debe ofrecer revocarla. Android omite del listado visible las sesiones con `active: false`. Para cerrar otra sesión propia usa `DELETE /api/security/sessions/:sessionId`; `/pc/security/sessions/:sessionId` ofrece el mismo contrato. Una petición para revocar la sesión actual responde `409`; una sesión ya revocada también responde `409`, y una sesión ajena o inexistente responde `404`.

La ubicación no se obtiene por IP ni se envía a servicios externos. Solo la app Android puede solicitar permiso foreground y compartirla explícitamente mediante `PATCH /api/security/location` con `{ "latitude": 40.41, "longitude": -3.70 }`. El servidor redondea ambas coordenadas a dos decimales (precisión aproximada de un kilómetro) y las asocia únicamente a la sesión autenticada. `DELETE /api/security/location` borra la ubicación de esa sesión. Las sesiones antiguas sin ubicación conservan `location: { "available": false }`.

### Suspensión y mantenimiento

Solo superadministración puede suspender/reactivar cuentas con `POST /web/users/:id/suspend` y `POST /web/users/:id/unsuspend`. Una cuenta suspendida no recibe una sesión normal; login responde `403` con `code: "ACCOUNT_SUSPENDED"` y `contact` tomado de `CONTACTO`. Al suspender, se revocan sus sesiones existentes. `DELETE /web/users/:id` elimina la cuenta y sus datos asociados; la operación no permite borrar la cuenta que la ejecuta.

`GET /web/maintenance/status` es público, no almacena caché y devuelve `{ "active": false, "reason": "", "scheduledAt": null }`. Solo superadministración puede usar `GET /web/admin/maintenance` y `PUT /web/admin/maintenance`. El `PUT` recibe:

```json
{
  "active": false,
  "reason": "Actualización planificada",
  "scheduledAt": "2026-12-10T03:00:00Z"
}
```

`scheduledAt` acepta fecha ISO con zona horaria o `null`; programarla solo publica un aviso y no bloquea el uso. Cuando `active` es `true`, los clientes muestran el motivo y las rutas autenticadas rechazan el uso normal con `503 SERVICE_MAINTENANCE`; el superadministrador conserva acceso web para desactivar el modo.

### YFitops Creators

Las rutas Creator usan cookie web. `GET /web/creators/status` informa si la cuenta está autorizada; `GET /web/creators` lista sus subidas. `POST /web/creators` recibe `multipart/form-data` con `title`, `artists` separados por comas, `genre`, `audio` y una `cover` opcional. Audio: MP3, M4A, WAV, FLAC u OGG, hasta 100 MB. Portada: PNG/JPEG/WebP, hasta 8 MB; el servidor la convierte a WebP. La canción procesada se incorpora a la biblioteca global.

Superadministración consulta permisos con `GET /web/admin/creators/permissions` y los concede/revoca con `PUT /web/admin/users/:id/creator-permission` y `{ "enabled": true }`.

### Compartir canciones y evitar sobrescrituras de playlists

Las rutas autenticadas `POST /api/songs/:id/share`, `POST /pc/songs/:id/share` y `POST /web/songs/:id/share` generan enlaces para canciones de la biblioteca global. Responden con `shareUrl` y `appUrl`. La lectura de un enlace no requiere sesión: `GET /api/songs/shared/:token` (también `/pc/` o `/web/`) devuelve los metadatos y la ruta de audio; una canción retirada o un token inválido da `404`. Los tokens se almacenan como hash y los enlaces creados por un usuario se revocan al eliminar esa cuenta.

Las playlists manuales recibidas incluyen `revision`. Envía ese valor en `PUT /api/playlists/:id` (también `/pc/` y `/web/`); la subida de portada usa el campo multipart `revision`. Si la playlist cambió desde que se leyó, el servidor conserva la versión actual y responde `409`:

```json
{
  "code": "PLAYLIST_EDIT_CONFLICT",
  "error": "La playlist cambió desde que la abriste. Recarga la versión más reciente antes de guardar.",
  "latestPlaylist": { "id": "…", "revision": "…" }
}
```

El cliente debe presentar la versión reciente para que el usuario revise los cambios antes de volver a guardar; no debe reintentar silenciosamente con la revisión nueva.

Las contraseñas nuevas deben tener entre 8 y 20 caracteres; se mantienen además las reglas de composición existentes. Para los APK/EXE, el cliente trata una diferencia de patch como opcional y no vuelve a interrumpir después de cancelarla; los cambios de versión minor o major requieren actualizar.

---

## Rate limiting y protección anti-spam

Todos los requests, incluidos archivos estáticos, pasan primero por un limitador global en memoria por IP. Además, las rutas de prefijo pasan por su limitador de plataforma; los limitadores son acumulativos, no alternativos. Si se supera cualquiera, responde `429 Too Many Requests` con `Retry-After` (segundos restantes de esa ventana). Seis excesos en 10 minutos para una identidad provocan un bloqueo `403` de 30 minutos; cada reincidencia duplica la duración hasta 12 horas. El estado se reinicia al reiniciar el servidor.

| Ruta | Ventana | Máximo |
|---|---|---|
| `/api/*` y `/pc/*` | 60 s | 180 por usuario (ID decodificado del JWT, sin verificarlo para este fin) o IP si no hay token |
| `/api/heartbeat`, `/api/latency`, `/pc/heartbeat`, `/pc/latency` (adicional) | 10 s | 60 por usuario/IP; también se aplica el máximo general de 180 por 60 s |
| `/web/*` | 60 s | 240 por usuario del JWT web o IP si no hay cookie válida decodificable |
| `/bot/*` | 60 s | 240 por valor de `X-Bot-Key` o IP si falta |
| `/api/login`, `/pc/login`, `/web/login` (adicional) | 15 min | 15 por IP; también se aplican los límites del prefijo y global |
| Cualquier ruta, incluidos estáticos (global) | 60 s | 400 por IP |

En práctica, heartbeat está además limitado por 180 solicitudes por minuto del prefijo `/api` o `/pc`; por tanto, el límite general puede activarse antes que el de 60 solicitudes por cada 10 segundos. El login se limita por IP para dificultar fuerza bruta.

Antes del `429`, los limitadores `/api/heartbeat` y `/pc/heartbeat` añaden `warning` al alcanzar el 70% (42/60) de su ventana; `/api` y `/pc` lo hacen al 75% (135/180). Cada limitador envía como máximo un aviso por ventana. Se considera el JWT decodificado sin validar su firma únicamente para repartir el rate limit; la autorización real siempre verifica firma y expiración mediante el middleware de autenticación.

---

## Rutas no disponibles

No existe `GET /web/changelog`. El changelog móvil se obtiene con `GET /api/changelog` y requiere token `/api`; el changelog PC se obtiene con `GET /pc/changelog` y requiere token `/pc`.