# YFitops

> Ecosistema multiplataforma de música: servidor backend, app de escritorio para Windows y Linux, app móvil para Android, para televisores Samsung Smart TV, panel web administrativo y bots.

---

## Índice

- [Resumen](#resumen)
- [Requisitos](#requisitos)
- [Instalación](#instalación)
- [Configuración](#configuración)
- [Tablas de MySQL](#tablas-de-mysql)
- [Migración a MySQL](#migración-a-mysql)
- [Arranque](#arranque)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Carpeta data/](#carpeta-data)
- [Panel web de administración](#panel-web-de-administración)
- [Estado público y tareas administrativas](#estado-público-y-tareas-administrativas)
- [App de escritorio (Windows y Linux)](#app-de-escritorio-windows-y-linux)
- [App de Samsung TV Tizen](#app-de-samsung-tv-tizen)
- [App móvil (Android)](#app-móvil-android)
- [APIs](#apis)
- [Logros y estadísticas por usuario](#logros-y-estadísticas-por-usuario)
- [Protección anti-spam / rate limiting](#protección-anti-spam--rate-limiting)
- [Seguridad](#seguridad)
- [Sincronización de carpetas](#sincronización-de-carpetas)
- [Canciones, portadas y playlists](#canciones-portadas-y-playlists)
- [Accesibilidad y listas grandes](#accesibilidad-y-listas-grandes)
- [Estadísticas](#estadísticas)
- [Scripts disponibles](#scripts-disponibles)
- [Solución de problemas](#solución-de-problemas)

---

## Resumen

- Almacena usuarios, canciones, playlists y estadísticas en **MySQL**. El esquema de las tablas principales se prepara manualmente; el servidor solo crea tablas auxiliares.
- `data/updates.json` es la única fuente de versiones, enlaces, hashes y notas. En el primer acceso migra los dos JSON antiguos y los retira después de verificar el documento nuevo.
- JWT independiente por plataforma: `/api/` y `/pc/` (30 días), cookie `web_token` para `/web/` (3 días) y API key en `/bot/`.
- Sistema de **logros** (100 de base, ampliables desde el panel web) y estadísticas anuales presentadas mediante Wrapped. Las estadísticas personales no se exponen a usuarios normales; el panel superadmin conserva el total histórico y el total anual de cada cuenta.
- **Rate limiting** por ruta, con un baneo progresivo específico para el login web y avisos previos para algunas rutas de reproducción. Ver [Protección anti-spam / rate limiting](#protección-anti-spam--rate-limiting).
- Panel web React con zona pública, área de usuario y consola exclusiva de superadministración para playlists, biblioteca, usuarios, estadísticas globales y de cuentas, claves API, logros y versiones.
- Lectura paginada de playlists de carpeta heredadas durante la migración, playlists inteligentes basadas en favoritos/reproducciones, avisos públicos de servicio y seguimiento por ID de tareas administrativas.
- Liveness/readiness separados, errores JSON normalizados y un `X-Request-Id` trazable en respuesta y logs.
- Biblioteca de audio centralizada en `servidor/playlist/global/`; las playlists manuales guardan referencias a IDs y no duplican archivos. Al arrancar, los despliegues antiguos migran desde `servidor/canciones/` y consolidan las canciones de subcarpetas de `servidor/playlist/` en `global/`, verificando SHA-256 y retirando duplicados.
- Perfiles, playlists manuales privadas/públicas, enlaces compartidos, colaboradores, favoritos e historial reciente (10 canciones) sincronizados por cuenta entre móvil, PC y TV.
- Inicio de sesión QR desde PC/TV aprobado expresamente en Android; sesiones revocables por dispositivo y ubicación aproximada compartida solo con permiso del usuario.
- Suspensión de cuentas, modo y programación de mantenimiento, permisos de YFitops Creators, carga de canciones a la biblioteca global y enlaces para compartir canciones individuales.
- Los clientes incluyen control de conflictos de edición de playlists; Android añade un widget de reproducción y reglas locales para las descargas offline.
- En Android, Buscar sincroniza en segundo plano y permite compartir canciones tanto desde los resultados como desde el menú de una playlist; Radio y el mini reproductor indican cuándo están preparando audio. El escaneo QR y la revocación de sesiones usan estados y diálogos propios de YFitops, y la sesión actual aparece identificada sin opción para revocarla.
- PC vuelve al login cuando el servidor confirma con `401` que la sesión ha sido revocada, y su formulario de acceso usa un diseño compacto.
- El modo de mantenimiento conserva el acceso de superadministrador; PC puede detectar y ofrecer compilaciones nuevas aunque se mantenga la misma versión visible.
- Cada canción global conserva su género en MySQL; Buscar en Android y PC permite explorar por género y las búsquedas también encuentran coincidencias en ese campo.
- Radio reproduce canciones aleatorias de la biblioteca global sin fin en PC, Android y Samsung TV; solicita la siguiente pista sin repetir la actual cuando el catálogo tiene alternativas.
- Un enlace normal de playlist crea una copia virtual privada para cada usuario. Las invitaciones colaborativas usan un enlace distinto para compartir la playlist original con permiso de lectura o edición, sincronizando sus cambios entre dispositivos.
- Durante la conversión de playlists físicas heredadas, la búsqueda de portadas pendientes arranca **después de que la web esté disponible**. Las imágenes se guardan en `servidor/portadas/`, se reutilizan y se registran en caché.
- Contratos, autenticación, límites y todas las rutas implementadas en [`API_DOCUMENTATION.md`](./API_DOCUMENTATION.md). Esa guía refleja lo que hacen hoy los handlers; las notas de limitaciones del esquema y de seguridad están abajo.

---

## Requisitos

- Node.js 18+
- MySQL accesible desde el servidor
- `npm` instalado

---

## Instalación

```bash
cd servidor
npm install
npm run web:install
```

---

## Configuración

Crea `servidor/.env` con los valores de tu entorno:

```env
SERVER_PORT=6666
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=user
MYSQL_PASSWORD=password
MYSQL_DATABASE=yfitops
JWT_SECRET=yfitops_super_secret_key_2026_change_me
WEB_JWT_SECRET=yfitops_web_secret_2026_change_me
PC_JWT_SECRET=yfitops_pc_secret_2026_change_me
BOT_API_KEY=tu_clave_bot_18K2v6GlanhBaY2YVC7TMe9w50l11tYtLjHQ35
CONTACTO=example@example.com
```

### Variables de entorno

| Variable | Descripción | Defecto |
|---|---|---|
| `SERVER_PORT` | Puerto de escucha del servidor | `6666` |
| `MYSQL_HOST` | Host de MySQL | El código tiene un valor interno; configúralo explícitamente |
| `MYSQL_PORT` | Puerto de MySQL | `3306` |
| `MYSQL_USER` | Usuario de MySQL | El código tiene un valor interno; configúralo explícitamente |
| `MYSQL_PASSWORD` | Contraseña de MySQL | El código tiene un valor interno; configúralo explícitamente |
| `MYSQL_DATABASE` | Base de datos MySQL | `yfitops` |
| `JWT_SECRET` | Secreto JWT para `/api/` (móvil) | Secreto de desarrollo incluido en el código; reemplázalo |
| `WEB_JWT_SECRET` | Secreto JWT para `/web/` (panel) | Secreto de desarrollo incluido en el código; reemplázalo |
| `PC_JWT_SECRET` | Secreto JWT para `/pc/` (PC y TV) | Secreto de desarrollo incluido en el código; reemplázalo |
| `BOT_API_KEY` | Clave legacy para `/bot/`, aceptada además de claves de BD | Sin clave por defecto |
| `CONTACTO` | Correo de contacto configurado por quien administra la instalación | `example@example.com` en `env.example` |
| `SPOTIFY_ENABLED` | Habilita o deshabilita la vinculación/importación de Spotify | `false` |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | Credenciales OAuth del Spotify Developer Dashboard; solo servidor | Vacíos |
| `SPOTIFY_REDIRECT_URI` | Callback OAuth registrado exactamente en Spotify | `https://tuweb.example/api/spotify/callback` |
| `SPOTIFY_TOKEN_ENCRYPTION_KEY` | Clave de 32 bytes en hex para cifrar refresh tokens guardados en MySQL | Vacía; obligatoria si Spotify está habilitado |
| `MYSQL_DEBUG` / `DEBUG_MYSQL` | Activa logs de depuración de MySQL si su valor es `true` | Desactivado |

`SERVER_URL` define el origen público para los enlaces y la vuelta a la web tras el callback de Spotify; en producción debe ser el dominio HTTPS público. En desarrollo local puede ser `http://localhost:6666`, pero el callback volverá a ese mismo origen. El puerto sí se lee desde `SERVER_PORT`; el host escucha en `0.0.0.0` y no es configurable por variable.

### Vinculación e importación de Spotify

Spotify está deshabilitado por defecto (`SPOTIFY_ENABLED=false`) y, en ese estado, no exige Client ID, Client Secret ni clave de cifrado. Al habilitarlo, configura las cuatro variables relacionadas y registra esta URI exacta en Spotify Developer Dashboard → app → Settings → Redirect URIs:

```text
https://tuweb.example/api/spotify/callback
```

`SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET` se obtienen al crear/abrir una app en <https://developer.spotify.com/dashboard>. Sustituye `tuweb.example` por el dominio HTTPS de tu instalación y usa esa misma URI exacta tanto en Spotify Developer Dashboard como en `SPOTIFY_REDIRECT_URI`. `SERVER_URL` controla dónde vuelve el navegador tras el callback; en producción debe apuntar al dominio público, mientras que `http://localhost:6666` lo devuelve a la instalación local. Si la página muestra `spotify=error`, revisa el log del servidor `[SPOTIFY] Falló el callback OAuth` para conocer la causa concreta. El flujo ya no consulta el perfil `/v1/me` ni solicita acceso al correo; solo pide permisos de lectura de playlists. En modo de desarrollo, Spotify permite que una cuenta no autorizada complete el login, pero luego bloquea las llamadas a la API con 403: añade el correo de esa cuenta en Spotify Developer Dashboard → app → Settings → Users Management. Además, la cuenta propietaria de la app debe tener Premium. Las playlists privadas sí se pueden importar con los permisos de lectura; no hace falta hacerlas públicas. No pongas las credenciales en las apps ni en variables `VITE_*`. Genera la clave de cifrado con `openssl rand -hex 32`; no la cambies mientras haya cuentas vinculadas, porque no se podrían descifrar sus refresh tokens. La clave y el Client Secret deben permanecer solo en `servidor/.env`.

**Estado actual de Spotify:** la integración funciona para las cuentas autorizadas por Spotify, que pueden vincular su cuenta, elegir playlists e importarlas, incluso si son privadas. En Development Mode solo se permiten hasta cinco cuentas autorizadas, el usuario final no necesita Premium, pero la cuenta propietaria de la app sí. Para ofrecer la función a todos, Spotify debe aprobar la aplicación para Extended Quota Mode. Hasta conseguir esa aprobación, no se planifican nuevas ampliaciones de la integración, porque el modo actual no permite habilitarla para todos los usuarios. Consulta los [requisitos de acceso de Spotify](https://developer.spotify.com/documentation/web-api/concepts/quota-modes).

Desde **Vincular Spotify** en el menú web o **Ajustes → Vincular Spotify** en móvil y PC, el usuario autoriza `playlist-read-private` y `playlist-read-collaborative`. No se solicita acceso al perfil ni al correo. Las playlists privadas y colaborativas se pueden importar sin hacerlas públicas. Se comparan título y artista contra la biblioteca global; las no encontradas se listan y el botón de contacto abre el correo con el mensaje preparado. Volver a importar actualiza esa misma playlist de YFitops. Desvincular Spotify no borra las playlists ya importadas. Samsung TV no vincula cuentas, pero recibe las playlists sincronizadas de YFitops al iniciar sesión.

El esquema completo incluye las tablas de OAuth, cuentas Spotify y relación de playlists importadas. Si Spotify está deshabilitado, los endpoints informan que no está habilitado y muestran el correo `CONTACTO`.

---

## Tablas de MySQL

Para una instalación nueva, importa una sola vez [`servidor/schema.sql`](./servidor/schema.sql) en una base de datos vacía. El archivo contiene el esquema completo de esta versión: crea las tablas que falten y prepara los datos iniciales. **El servidor no ejecuta `schema.sql` automáticamente**; debes importarlo antes de iniciar la aplicación. No lo uses sobre una base existente.

En una instalación existente, el servidor aplica automáticamente al arrancar las migraciones pendientes y conserva los datos. También puedes ejecutarlas manualmente; consulta [Migración a MySQL](#migración-a-mysql).

- Favoritos, canciones del usuario y canciones de playlists se guardan en columnas JSON; no se requieren tablas relacionales separadas para esas listas.
- `writeStats()` actualiza la fila `stats.id = 1`; `schema.sql` la crea si aún no existe.

> El fragmento siguiente muestra las tablas principales. El esquema completo, incluidas las tablas auxiliares, está en [`servidor/schema.sql`](./servidor/schema.sql).

```sql
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  favorites JSON NOT NULL,
  songs JSON NOT NULL,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  auth_version INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS songs (
  id VARCHAR(50) PRIMARY KEY,
  title VARCHAR(500) NOT NULL,
  artist VARCHAR(255) DEFAULT 'Desconocido',
  genre VARCHAR(255) NOT NULL DEFAULT '',
  album VARCHAR(255) DEFAULT 'Desconocido',
  duration FLOAT DEFAULT 0,
  filename VARCHAR(500) NOT NULL,
  url VARCHAR(700) NOT NULL,
  cover_url VARCHAR(700) NULL,
  upload_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS playlists (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  songs JSON NOT NULL,
  cover_color VARCHAR(7) DEFAULT '#1DB954',
  cover_url VARCHAR(700) NULL,
  user_id VARCHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS stats (
  id TINYINT PRIMARY KEY,
  total_listening_seconds BIGINT NOT NULL DEFAULT 0,
  total_songs_played INT NOT NULL DEFAULT 0,
  latency_samples JSON NOT NULL,
  processing_times JSON NOT NULL,
  daily_listening JSON NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT INTO stats (id, total_listening_seconds, total_songs_played, latency_samples, processing_times, daily_listening)
VALUES (1, 0, 0, JSON_ARRAY(), JSON_ARRAY(), JSON_OBJECT())
ON DUPLICATE KEY UPDATE id = VALUES(id);
```

Las canciones de playlists, favoritos y canciones subidas se guardan en columnas JSON: no crees tablas relacionales paralelas para esas listas. `writeData()` sincroniza el contenido de `songs` y `playlists`. El motor de estadísticas usa una sola fila en `stats`; `schema.sql` inserta la fila inicial si falta.

<details>
<summary><strong>Extracto del esquema completo — logros y estadísticas por usuario</strong></summary>

```sql
-- Claves de API para bots
CREATE TABLE IF NOT EXISTS bot_api_keys (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  api_key VARCHAR(128) NOT NULL UNIQUE,
  active TINYINT(1) NOT NULL DEFAULT 1,
  usage_count INT NOT NULL DEFAULT 0,
  avg_response_ms INT NOT NULL DEFAULT 0,
  last_response_ms INT NOT NULL DEFAULT 0,
  last_used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Catálogo de logros (editable desde /web/achievements).
-- El servidor lo siembra con 100 logros base la primera vez que arranca.
CREATE TABLE IF NOT EXISTS achievements (
  id VARCHAR(64) PRIMARY KEY,
  icon VARCHAR(10) NOT NULL DEFAULT '🏅',
  title VARCHAR(255) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  category VARCHAR(50) NOT NULL DEFAULT 'general',
  metric VARCHAR(50) NOT NULL,
  threshold INT NOT NULL DEFAULT 1,
  client_reported TINYINT(1) NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Qué logros ha desbloqueado cada usuario y cuándo
CREATE TABLE IF NOT EXISTS user_achievements (
  user_id VARCHAR(36) NOT NULL,
  achievement_id VARCHAR(64) NOT NULL,
  unlocked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, achievement_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (achievement_id) REFERENCES achievements(id) ON DELETE CASCADE
);

-- Totales acumulados de escucha por usuario (una fila por usuario)
CREATE TABLE IF NOT EXISTS user_listening_stats (
  user_id VARCHAR(36) PRIMARY KEY,
  total_listening_seconds BIGINT NOT NULL DEFAULT 0,
  total_songs_played INT NOT NULL DEFAULT 0,
  night_seconds BIGINT NOT NULL DEFAULT 0,
  weekend_seconds BIGINT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Segundos escuchados por usuario y día (racha + gráfica diaria personal)
CREATE TABLE IF NOT EXISTS user_daily_listening (
  user_id VARCHAR(36) NOT NULL,
  day DATE NOT NULL,
  seconds INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Nº de veces que cada usuario ha reproducido cada canción (con snapshot
-- de título/artista/género para que la estadística sobreviva a borrados)
CREATE TABLE IF NOT EXISTS user_song_plays (
  user_id VARCHAR(36) NOT NULL,
  song_id VARCHAR(50) NOT NULL,
  song_title VARCHAR(500) NOT NULL DEFAULT '',
  song_artist VARCHAR(255) NOT NULL DEFAULT '',
  song_genre VARCHAR(255) NOT NULL DEFAULT '',
  play_count INT NOT NULL DEFAULT 0,
  last_played_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, song_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Nº de veces que cada usuario ha reproducido cada playlist (manual o de carpeta)
CREATE TABLE IF NOT EXISTS user_playlist_plays (
  user_id VARCHAR(36) NOT NULL,
  playlist_id VARCHAR(64) NOT NULL,
  playlist_type VARCHAR(10) NOT NULL DEFAULT 'manual', -- 'manual' | 'folder'
  playlist_name VARCHAR(255) NOT NULL DEFAULT '',
  play_count INT NOT NULL DEFAULT 0,
  last_played_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, playlist_id, playlist_type),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
```

El esquema completo ya incluye la columna de género; las instalaciones existentes la reciben mediante las migraciones automáticas.

</details>

**Tablas vigentes:**

| Tabla | Para qué sirve |
|---|---|
| `users` | Usuarios y credenciales; favoritos y canciones personales en JSON |
| `songs` | Biblioteca global y sus metadatos |
| `playlists` | Playlists manuales con canciones serializadas en JSON |
| `stats` | Estadísticas globales y métricas agregadas |
| `folder_playlists`, `folder_playlist_imports` | Playlists físicas heredadas y su vínculo a cuentas |
| `spotify_oauth_states`, `spotify_accounts`, `spotify_playlist_imports` | OAuth, cuentas Spotify e importaciones |
| `bot_api_keys` | Claves de acceso para `/bot/*` |
| `achievements`, `user_achievements` | Catálogo de logros y desbloqueos |
| `user_listening_stats`, `user_daily_listening`, `user_song_plays`, `user_playlist_plays`, `user_play_history` | Estadísticas e historial por usuario |
| `user_yearly_listening_stats`, `user_yearly_song_plays` | Escucha y ranking de canciones de Wrapped por usuario y año |
| `wrapped_recaps`, `wrapped_release_schedule`, `wrapped_precompilations` | Resúmenes compartibles, programación/cancelación y snapshots/MP4 precompilados de Wrapped |
| `smart_playlists` | Definiciones de playlists inteligentes |
| `service_notices`, `service_notice_updates` | Avisos e historial de estado |
| `admin_tasks` | Estados y resultados de tareas administrativas |
| `playlist_access`, `playlist_collaborators`, `playlist_shared_imports`, `playlist_collaborator_invites` | Privacidad, copias compartidas y colaboración |
| `user_profiles` | Foto, biografía y privacidad de perfiles |
| `performance_metrics` | Tiempos de subida, descarga e inicio de reproducción |
| `schema_migrations` | Control de migraciones aplicadas |

El esquema completo de `servidor/schema.sql` y las migraciones actuales no incluyen tablas relacionales para favoritos, canciones de usuario ni canciones de playlists: esos datos se guardan en JSON. Las relaciones de importación e invitación se limpian explícitamente porque la sincronización heredada puede reescribir playlists. `readUsers()` no mapea `created_at` a `createdAt`; por eso `account_age_days` no obtiene actualmente la fecha de creación desde esta capa.

El servidor no crea una cuenta inicial. `/web/users` requiere que ya exista una sesión `superadmin`, así que hay que aprovisionar el primer usuario por un procedimiento administrativo fuera de esa ruta. El nombre exacto `rexy` es lo que el código usa para asignar `superadmin`; la columna `password` debe contener el resultado de `hashPassword()` de `lib/auth.js`, no texto plano.

---

## Migración a MySQL

`servidor/schema.sql` es para una instalación nueva en una base vacía. Contiene todas las tablas vigentes y marca como aplicadas las migraciones incluidas en esta versión. Aunque sus instrucciones crean tablas ausentes, el servidor **no ejecuta este archivo automáticamente**: impórtalo manualmente una vez antes de iniciar YFitops. No lo importes sobre una instalación existente.

En una instalación nueva, crea primero una base de datos vacía y ejecuta desde la carpeta `servidor`:

```powershell
Get-Content -Raw .\schema.sql | mysql --host=127.0.0.1 --user=USUARIO --password NOMBRE_BASE_DE_DATOS
```

`mysql` pedirá la contraseña. Usa el nombre de base de datos configurado en `servidor/.env`. El script crea el esquema completo; no hace falta ejecutar `db:migrate` manualmente en esta instalación inicial. El servidor encontrará marcadas las migraciones de esta versión al arrancar.

En Linux o macOS, desde `servidor`, usa:

```bash
mysql --host=127.0.0.1 --user=USUARIO --password NOMBRE_BASE_DE_DATOS < schema.sql
```

### Actualizar el esquema en versiones posteriores a esta release

Para una base ya existente, haz una copia de seguridad y ejecuta desde la carpeta `servidor` antes de iniciar la versión nueva:

```bash
npm run db:migrate
```

`npm run db:migrate` aplica únicamente las migraciones pendientes de forma aditiva, conserva los datos y registra su ejecución. Las migraciones también se aplican automáticamente al iniciar el servidor; este comando permite adelantarlas manualmente. No ejecutes el esquema de instalación nueva sobre una base existente.

---

## Arranque

**Producción**
```bash
cd servidor
npm start
```

**Desarrollo del panel web** (hot-reload)
```bash
npm run web:dev
```

El servidor queda disponible en `http://0.0.0.0:6666` o en el puerto configurado.
Al arrancar, sincroniza canciones y carpetas sin búsquedas externas de portadas, levanta el servidor web y después consulta las portadas que falten en segundo plano.

---

## Panel web de administración

El panel web se compila desde `servidor/web` y se sirve junto con el backend. El inicio de sesión normal está en `/login` y lleva a todos los usuarios, incluidos los superadministradores, a su espacio personal en `/home`. La consola para superadministradores está en `/panel-admin`; sus rutas incluyen `/panel-admin/playlists`, `/panel-admin/estadisticas`, `/panel-admin/usuarios`, `/panel-admin/apis`, `/panel-admin/logros`, `/panel-admin/wrapped`, `/panel-admin/versiones`, `/panel-admin/avisos` y `/panel-admin/tareas`. Cada vista se puede abrir directamente o recargar sin volver al resumen. El acceso desde el inicio de sesión normal no cambia el destino: para entrar en la consola hay que abrir el panel de administración. El servidor aplica la autorización de superadministrador también en las rutas API, no solo en la interfaz.

La web pública incluye la página de estado (`/status`), con disponibilidad, avisos e historial de actualizaciones, además de la política de privacidad (`/privacy`) y los términos y condiciones (`/terms`). El contacto de privacidad se carga desde la variable `CONTACTO` de cada instalación; si no se configura, se muestra una dirección de ejemplo que el operador debe sustituir. El inicio ofrece acceso directo a la cuenta y al estado del servicio. El área autenticada muestra la foto de perfil sincronizada con la cuenta, capitaliza la primera letra del nombre y enlaza desde el logotipo a la portada pública; su pie incluye también privacidad y términos.

La consola incluye:

- **Resumen** con accesos rápidos a las herramientas de administración.
- La vista de biblioteca carga sin esperar la migración/indexación inicial; muestra su estado y actualiza las canciones globales automáticamente al terminar.
- **Tareas**: subir de 1 a 20 canciones a la biblioteca por lote (MP3, M4A, WAV, FLAC u OGG), con seguimiento separado del envío y del procesamiento; también sincronizar la biblioteca y playlists de carpetas o actualizar portadas. La carga no crea una playlist.
- **Vinculación de playlist con usuario**: importa un CSV UTF-8 separado por `;` con canción y artista. La vista previa muestra coincidencias ausentes o ambiguas; al confirmar, crea una playlist privada con las coincidencias únicas, sin copiar audio. Las filas no encontradas o ambiguas se omiten, por lo que no bloquean la vinculación.
- **Completar portadas faltantes**: en Tareas, comprueba primero las imágenes incrustadas y las portadas locales; si no encuentra ninguna, busca una nueva para las canciones globales sin portada. Si Deezer, iTunes o el alojamiento de la imagen devuelve HTTP 429/403, la tarea se pausa sin seguir llamando al proveedor; espera el tiempo indicado y pulsa **Reanudar** para continuar desde esa canción.
- Para vincular una playlist desde **Tareas**, prepara un CSV con encabezados `canciones;artistas` y una canción por fila. Sube el archivo, escribe el nombre de la playlist, selecciona el usuario y pulsa **Comprobar CSV**. La vista previa separa las coincidencias únicas de las filas que no se pueden resolver; pulsa **Vincular playlist** para crearla con las canciones identificadas. Por ejemplo, si se identifican 366 de 371 canciones, se crea con esas 366 y se omiten las otras 5.
- **Biblioteca global, playlists y colecciones heredadas**: el administrador puede editar/eliminar canciones globales, cambiar sus géneros y portadas; también puede renombrar y cambiar portadas de playlists, editar sus canciones y vincular una colección antigua a un usuario. Las pistas antiguas se consolidan en `playlist/global/` con verificación SHA-256; sus referencias, nombre y portada se conservan para que el usuario pueda guardar la playlist en su cuenta.
- Desde cada entrada del panel se puede descargar un `.csv` con artista, nombre físico y géneros de cada MP3, en el orden de esa playlist; la biblioteca global sigue el mismo orden por título e ID que muestra el panel.
- **Usuarios**, **estadísticas globales**, **claves API de bots**, **logros**, **versiones**, **avisos de estado** y **progreso de tareas**.
- La ficha de cada usuario muestra el tiempo escuchado histórico (no se borra) y el tiempo del año Wrapped vigente (se elimina al caducar); las estadísticas globales de escucha también permanecen en el panel.
- **Wrapped**: programa o cancela la publicación anual y su disponibilidad (mínimo 5 días y con caducidad máxima el 1 de enero siguiente), crea demos y precompila todos los MP4 desde la página Wrapped, de una cuenta a la vez. Cancelar desactiva los enlaces compartidos y elimina los precompilados; una programación cancelada no se precompila. Las confirmaciones del panel usan diálogos propios. El panel y la consola muestran la cuenta actual, fase y porcentaje del render, tiempo transcurrido y totales; el render cede tiempo al servidor para mantener la web receptiva. Se omiten cuentas sin actividad en ese año, se reemplaza el MP4 anterior y se sirve el snapshot exacto asociado al vídeo. Al caducar Wrapped se borran MP4, resúmenes compartidos y estadísticas anuales; el total histórico se conserva. La limpieza se ejecuta al iniciar y cada cinco minutos.
- Los vídeos de Wrapped terminan con una tarjeta-resumen de 8 segundos: portada y datos de la canción más escuchada, top 5 de canciones y géneros, minutos escuchados y género principal. Se incluye en el mismo MP4 que ven PC, Android y los enlaces compartidos; no cambia el contrato de la API.
- Los enlaces compartidos de Wrapped incluyen metadatos Open Graph y Twitter generados por el servidor. La miniatura PNG se renderiza con la misma tarjeta final del vídeo y usa una URL versionada para actualizar la caché social cuando cambian los datos.
- Desde **Usuarios** se pueden suspender/reactivar cuentas y conceder/revocar permiso de Creator. La baja de cuenta requiere confirmación integrada y elimina los datos personales asociados; los enlaces de canción creados por esa cuenta también se revocan.
- **Tareas → Mantenimiento** permite activar/desactivar el modo, indicar un motivo y programar un aviso. La fecha programada solo se anuncia; el servicio sigue disponible hasta que el administrador activa el mantenimiento.
- **YFitops Creators** permite a las cuentas autorizadas subir audio con título, artistas, género y portada opcional; la canción se procesa y se añade a la biblioteca global.
- La edición de metadatos de una canción de una colección puede volver a comprobar su portada si no tiene una asignada.

Las portadas subidas desde el panel se convierten a WebP con `ffmpeg`. Para una playlist de carpeta se guardan dentro de su directorio; para una playlist manual o una canción, en `servidor/portadas/`. Las rutas de administración están documentadas en [`API_DOCUMENTATION.md`](./API_DOCUMENTATION.md).

---

## Estado público y tareas administrativas

`/status` publica disponibilidad de alto nivel, mantenimientos previstos e incidentes con actualizaciones fechadas, tanto en móvil como en escritorio. Los textos públicos no deben incluir hostnames, credenciales, datos de usuario ni diagnósticos internos. El superadministrador puede publicar, modificar y resolver avisos; las actualizaciones previas permanecen visibles después de resolverlos.


El panel también puede iniciar sincronización de biblioteca, sincronización de playlists de carpeta y actualización de artwork como tareas. Cada tarea tiene ID, estado, progreso y resultado consultables sin descargar otra vez toda la biblioteca. Los endpoints síncronos existentes continúan disponibles y conservan su comportamiento.

---

## Estructura del proyecto

Esta es la ruta real del repositorio, tal cual queda en disco:

```text
yfitops/
├── API_DOCUMENTATION.md        # Documentación detallada de todos los endpoints (ver sección APIs)
├── README.md
├── yfitops-android/                         # App móvil (Android/iOS) — Expo + React Native
│   ├── App.js                   # Componente raíz: sesión, splash, modal de novedades/actualización
│   ├── index.js                 # Registra la tarea en segundo plano de Track Player y la app Expo
│   ├── app.json                 # Configuración Expo y permisos Android de reproducción/notificaciones
│   ├── eas.json                 # Perfiles de build de EAS (development/preview/production)
│   ├── package.json
│   ├── package-lock.json
│   ├── .env                     # EXPO_PUBLIC_SERVER_URL y secretos locales (no versionar)
│   ├── assets/                  # icon.png, splash.png, adaptive-icon.png, favicon.png
│   ├── patches/
│   │   └── react-native-track-player+4.1.2.patch # Compatibilidad con los métodos de Track Player en Android
│   └── src/
│       ├── theme.js             # Los 11 temas de color (mismos que la app de PC) + contexto
│       ├── utils/
│       │   └── mediaUrl.js      # Normaliza rutas locales y absolutas de canciones/portadas
│       ├── i18n/
│       │   ├── translations.js  # Textos ES/EN de toda la interfaz (incluye logros/estadísticas)
│       │   └── index.js         # Hook useT()
│       ├── context/
│       │   ├── MusicContext.js    # Estado global; Track Player nativo en Android, expo-av en iOS, cola, seek, heartbeat, logros y estadísticas
│       │   └── SettingsContext.js # Tema, idioma, foto de perfil, conectividad, descargas offline y caché
│       ├── services/
│       │   ├── MusicService.js    # Acciones remotas de notificación/pantalla bloqueada y limpieza de cola nativa
│       │   └── MusicNotification.js # Configuración de notificaciones de reproducción
│       ├── screens/
│       │   ├── LoginScreen.js
│       │   ├── MainScreen.js      # Navegación móvil: Inicio, Buscar, Biblioteca, Perfil y Crear
│       │   ├── SongsScreen.js
│       │   ├── FavoritesScreen.js
│       │   ├── PlaylistsScreen.js
│       │   └── SettingsScreen.js  # Perfil, logros, apariencia, descargas (incluye almacenamiento) y créditos
│       └── components/
│           ├── Icon.js            # Iconos por emoji/texto (sin dependencias nativas de iconografía)
│           ├── MarqueeText.js
│           ├── PlayerBar.js
│           ├── PlayerModal.js     # Reproductor expandido con barra interactiva de seek y cola manual
│           ├── SongItem.js
│           ├── QueueView.js
│           ├── AchievementToast.js     # Notificación emergente al desbloquear un logro nuevo
│           └── RateLimitWarningToast.js # Aviso amistoso cuando el servidor detecta que se están mandando peticiones muy seguido
│
├── servidor/                   # Backend (Node.js + Express + MySQL)
│   ├── server.js               # Punto de entrada del backend (monta rate limiting + rutas)
│   ├── package.json
│   ├── package-lock.json
│   ├── env.example             # Plantilla de variables de entorno (copiar como .env)
│   ├── .env                    # Configuración de entorno real (no versionar)
│   ├── logo.png                # Logo usado por el panel web / app
│   ├── lib/
│   │   ├── config.js           # Variables de entorno y configuración
│   │   ├── auth.js             # Middlewares JWT y autenticación
│   │   ├── storage.js          # Persistencia en MySQL y JSON
│   │   ├── mysql.js            # Conexión, pool de MySQL, creación de tablas y siembra del catálogo de logros
│   │   ├── audio.js            # Procesamiento de audio y carátulas
│   │   ├── upload.js           # Manejo de subidas
│   │   ├── startup.js          # Carga inicial de canciones
│   │   ├── watchers.js         # Sincronización de directorios
│   │   ├── activeListeners.js  # Conteo de oyentes activos
│   │   ├── achievementsCatalog.js # Genera el catálogo de 100 logros base (semilla de la tabla `achievements`)
│   │   ├── achievements.js     # Motor de logros: catálogo, métricas por usuario, evaluación y CRUD admin
│   │   ├── userStats.js        # Estadísticas de escucha por usuario (horas, racha, más escuchado...)
│   │   ├── rateLimit.js        # Limitadores anti-spam (ver Protección anti-spam)
│   │   ├── covers.js           # Limpieza de metadatos, búsqueda externa, caché y guardado de portadas
│   │   └── coverFiles.js       # Resolución segura de portadas y borrado de archivos sin referencias
│   ├── routes/
│   │   ├── api.js              # API móvil  → /api/*  (logros; stats/me responde 403)
│   │   ├── pc.js                # API PC     → /pc/*  (logros; stats/me responde 403)
│   │   ├── web.js               # API web    → /web/* (incluye CRUD de logros y stats de usuario para admin)
│   │   ├── bot.js               # API bot    → /bot/*
│   │   ├── global.js            # Rutas públicas /health, /status
│   │   └── index.js             # Registro de rutas
│   ├── data/
│   │   ├── updates.json         # Versiones, enlaces, hashes y notas de Android y PC
│   │   └── artwork-cache.json   # Caché runtime de búsquedas de portadas (positivas y negativas)
│   ├── canciones/                # Origen heredado, se vacía al migrar
│   ├── playlist/
│   │   ├── global/               # Biblioteca única de audio compartida por las apps
│   │   └── <playlist>/           # Origen heredado temporal; se retira al vincularlo con un usuario
│   ├── portadas/
│   │   ├── portadas_playlist/    # Portadas WebP subidas por usuarios
│   │   └── portadas_perfil/      # Avatares WebP de usuario
│   ├── node_modules/              # Dependencias (no versionar)
│   └── web/                       # Web React/Vite: páginas públicas, área de usuario y consola /panel-admin
│       └── src/
│           ├── pages/
│           │   └── AdminPanelPage.tsx # Gestión de playlists, canciones y herramientas de administración
│           └── styles/
│               └── StatsPage.css  # Estilos de estadísticas del panel
│
├── yfitopspc/                   # App de escritorio Electron — genera tanto el instalador de Windows como el binario de Linux
│   ├── main.js                  # Proceso principal de Electron
│   ├── preload.js               # Puente seguro entre Electron y el renderer (contextBridge)
│   ├── discordRpc.js            # Discord Rich Presence ("reproduciendo ahora")
│   ├── localData.js             # Datos solo-locales: foto de perfil, canciones/playlists descargadas, caché
│   ├── autostart.js             # Inicio automático con el sistema (Windows/macOS nativo, Linux vía .desktop)
│   ├── scripts/build-appimage.sh # AppImage Linux con runtime estático, actualizaciones y archivo .zsync
│   ├── webpack.config.js        # Bundler del renderer (React)
│   ├── package.json
│   ├── package-lock.json
│   ├── assets/                  # Iconos de la app (.ico, etc.)
│   ├── public/                  # Estáticos copiados tal cual al build (logo, index.html base)
│   ├── dist/                    # Build del renderer generado por webpack (no versionar)
│   ├── release/                 # Instaladores/ejecutables generados (no versionar)
│   ├── node_modules/            # Dependencias (no versionar)
│   └── src/                     # Código fuente del renderer (React)
│       ├── index.html           # Variables CSS de los 11 temas de color
│       ├── index.jsx             # Punto de entrada de React
│       ├── App.jsx               # Componente raíz, título custom, updates, changelog, aviso sin conexión, toasts de logros y de aviso de rate limit
│       ├── api.js                # Llamadas a la API del servidor → /pc/* (incluye logros y estadísticas)
│       ├── i18n/
│       │   ├── translations.js  # Textos ES/EN de toda la interfaz (incluye logros/estadísticas)
│       │   └── index.js         # Hook useT()
│       ├── store/
│       │   ├── MusicStore.js    # Estado global (zustand): auth, canciones, reproductor, heartbeat con contexto de playlist, logros/estadísticas, Discord RPC
│       │   └── SettingsStore.js # Tema, idioma, foto de perfil, conectividad, descargas offline, autoarranque, reclamo del logro "Modo Avión"
│       └── components/
│           ├── LoginScreen.jsx
│           ├── Sidebar.jsx
│           ├── SongsView.jsx
│           ├── FavoritesView.jsx
│           ├── PlaylistsView.jsx
│           ├── SettingsView.jsx # Perfil, apariencia (11 temas), idioma, descargas offline, caché, créditos, versión
│           ├── PlayerBar.jsx
│           ├── PlayerModal.jsx
│           ├── QueueView.jsx
│           ├── ProfileView.jsx     # Perfil y catálogo de logros (100% dinámico, viene del servidor)
│           ├── AchievementToast.jsx # Notificación emergente al desbloquear un logro nuevo
│           └── RateLimitWarningToast.jsx # Aviso amistoso cuando el servidor detecta que se están mandando peticiones muy seguido
│
└── yfitops-samsungtv/            # App para Samsung Smart TV (Tizen)
    ├── config.xml                # Manifiesto del widget Tizen (versión, permisos, orientación, feature de pantalla 1920x1080)
    ├── webpack.config.js         # Bundler (target 'web', Babel con preset-env apuntado a Chrome 56 — motor real de Tizen 4.x)
    ├── package.json
    ├── package-lock.json
    ├── .gitignore
    ├── public/
    │   └── logo.png              # Única fuente del logo: también genera icon.png del paquete .wgt
    └── src/                      # Código fuente del renderer (React), sin proceso Node/Electron
        ├── index.html            # Variables CSS de los 11 temas de color + tamaños de fuente "10 pies" (sofá)
        ├── index.jsx             # Punto de entrada de React: instala captura de consola y bridge antes de montar
        ├── App.jsx               # Componente raíz, versión fija de la app, changelog, aviso sin conexión
        ├── api.js                # Llamadas a la API del servidor → /pc/* (comparte backend con la app de PC)
        ├── i18n/
        │   ├── translations.js   # Textos ES/EN de toda la interfaz (+ nombres de los 11 temas)
        │   └── index.js          # Hook useT()
        ├── store/
        │   ├── MusicStore.js     # Estado global (zustand): auth, canciones, reproductor, cola, heartbeat
        │   └── SettingsStore.js  # Tema (11 disponibles), idioma, foto de perfil, conectividad
        ├── tv/                   # Todo lo específico de "vivir dentro de una TV con mando"
        │   ├── tvBridge.js       # window.electronAPI simulado con localStorage (sesión, versión, foto de perfil)
        │   ├── tvNavigation.js   # Navegación espacial con flechas/OK/Atrás del mando + teclas de multimedia
        │   ├── backStack.js      # Pila de "capas" (modales/paneles) que la tecla Atrás va cerrando una a una
        │   ├── ErrorBoundary.jsx # Pantalla de error a pantalla completa en vez de quedarse en negro
        │   ├── logger.js         # Registro de logs/errores en memoria + localStorage (Ajustes → Registro)
        │   └── format.js         # Utilidades de formato de tiempo (sin padStart, no existe en Chromium 56)
        └── components/
            ├── LoginScreen.jsx
            ├── Sidebar.jsx
            ├── SongsView.jsx
            ├── FavoritesView.jsx
            ├── PlaylistsView.jsx   # Tarjetas con flexbox (no CSS grid) por compatibilidad con Tizen 4.x
            ├── SettingsView.jsx    # Perfil, apariencia (11 temas), idioma, registro de logs, créditos, versión
            ├── PlayerBar.jsx
            ├── PlayerModal.jsx
            ├── QueueView.jsx
            └── LogsModal.jsx       # Visor del registro de logs (Ajustes → Registro)
```

> En producción, haz backup de `servidor/playlist/` (biblioteca global y carpetas heredadas), `servidor/portadas/`, MySQL y los metadatos de versión. El primer arranque consolida audio heredado en `playlist/global/`; las colecciones antiguas dejan de aparecer en las apps, pero se conservan en administración para vincularlas a una cuenta.
>
> Nota: los logros y estadísticas reales (backend + `ProfileView.jsx`/`AchievementToast.jsx` en PC, `SettingsScreen.js` + `AchievementToast.js` en Android) están implementados en **servidor**, en la **app de PC** y en la **app móvil (Android)**. La app de Samsung TV todavía no consume estos endpoints nuevos, sigue usando las rutas `/pc/*` de siempre, así que seguirá funcionando igual, simplemente no muestra logros/estadísticas por ahora.

---

## Carpeta `data/`

Esta carpeta se crea sola al arrancar el servidor (`fs.mkdir(DATA_DIR, { recursive: true })`), pero **los archivos de dentro no siempre se generan solos**. Aquí tienes qué meter en cada uno, qué debe contener y si lo tienes que crear tú a mano o lo hace el servidor.

| Archivo | ¿Quién lo crea? | ¿Qué debe contener? |
|---|---|---|
| `updates.json` | Se crea con valores por defecto si faltan el documento nuevo y los dos archivos heredados | Un único documento contiene versiones, enlaces, hashes y notas de Android y PC. Los endpoints antiguos (`/api/version`, `/api/changelog`, `/pc/version`, `/pc/changelog`) siguen respondiendo desde ese documento. La app de TV mantiene solo su versión local y no consulta una API de actualizaciones. |
| `artwork-cache.json` | Se genera al realizar búsquedas automáticas de portadas | Caché positiva y negativa de búsquedas para las playlists de carpetas, persistida entre reinicios. |
| `users.json` | No lo usa el backend activo | Archivo legado. Los usuarios, favoritos y canciones asociadas se leen de MySQL. Los scripts de migración declarados no están presentes en este workspace. |
| `data.json` | No lo usa el backend activo | Archivo legado. Biblioteca y playlists manuales están en MySQL; audio global en `playlist/global/`. |
| `dataplaylist.json` | No lo usa el backend activo | Archivo legado. Las playlists de carpeta se reconstruyen desde `playlist/` y se guardan en MySQL. |
| `stats.json` | No lo usa el backend activo | Archivo legado. Las estadísticas globales y por usuario se guardan en MySQL. |

**Resumen rápido:**
- Instalación nueva: prepara el esquema MySQL de [Tablas de MySQL](#tablas-de-mysql), crea al menos un usuario y configura `updates.json` con enlaces y hashes de artefactos publicados. Si falta, se crea con valores por defecto.
- Los APK y EXE referenciados por `updates.json` se sirven desde la carpeta raíz `versions/` bajo `/downloads/<nombre-de-archivo>`; publica allí los binarios versionados junto con sus metadatos.
- Instalación antigua basada en JSON: el arranque no importa esos archivos. Conserva copias y planifica la importación de datos a MySQL antes de cambiar a esta versión.

---

## App de escritorio (Windows y Linux)

La versión de escritorio es **v1.5.7 (build 9)** y se compila como instalador Windows (`versions/yfitopspc-1.5.7.exe`, SHA-256 `A85419095D96171F120EB63D28078727FE75F4F2A94CAF164729177D8CA03C3D`). Wrapped usa una vista inmersiva sin barras laterales ni reproductor inferior, pausa la música de fondo para reproducir el MP4 con audio y deja solo **Compartir** y **Descargar** al terminar. Al desplegar, publica el instalador junto con `updates.json`; no está firmado digitalmente. La app incluye búsqueda global, navegación lateral, playlists con acciones de canción y enlaces para compartir y controles de reproducción entre dispositivos. Cuando Wrapped está disponible, aparece un aviso al iniciar sesión; al cerrarlo, se puede volver al vídeo desde Ajustes. El resumen contiene ocho escenas animadas y portadas en el ranking. La descarga de actualizaciones muestra velocidad, tiempo restante y progreso visual. La vista general de playlists ya no aparece; se conservan los accesos directos a detalles desde Inicio y la biblioteca lateral. Los códigos QR de PC y Samsung TV llevan el logo de YFitops en el centro. Si el servidor confirma con `401` que la sesión fue revocada, PC vuelve al login; los errores temporales no cierran la sesión. Los atajos globales y las reglas de descarga offline se configuran en Ajustes. Una actualización de parche se puede posponer sin volver a mostrar el aviso; los cambios de versión mayor o menor son obligatorios.

La app de escritorio (`yfitopspc/`) es una aplicación **Electron + React** que vive justo al lado de `servidor/`, dentro de la misma ruta del proyecto. Se conecta al backend a través de las rutas `/pc/*` documentadas en [APIs](#apis).

Electron es multiplataforma: el mismo `src/`, `main.js`, `preload.js` y `discordRpc.js` funcionan igual en Windows y en Linux. Lo único que cambia es **cómo se empaqueta** el resultado final (`.exe`/instalador para Windows, `AppImage`/`.deb` para Linux), no el código fuente. Por eso no se crea una carpeta `yfitopslinux/` aparte: todo sigue viviendo en `yfitopspc/`.

### Tamaño, consumo y requisitos orientativos en Windows

Medición de la app instalada en Windows, con intervalos de 30 segundos por escenario:

| Estado | Espacio en disco | RAM media / pico | CPU media / pico |
|---|---:|---:|---:|
| App instalada, cerrada | 277 MB | — | — |
| Abierta, en reposo | — | 392 / 398 MiB | 0,03 / 0,39 % |
| Minimizada | — | 385 / 386 MiB | 0,05 / 0,60 % |
| Reproduciendo una canción | — | 689 / 935 MiB | 1,35 / 4,89 % |
| Descargando canciones | — | 1.032 / 1.462 MiB | 1,91 / 5,89 % |
| Reproduciendo y descargando | — | 936 / 1.377 MiB | 3,84 / 9,16 % |

El tamaño instalado no incluye las canciones descargadas para escuchar sin conexión. Las mediciones son orientativas, de una sola prueba, y pueden variar según el equipo y la actividad.

**Requisitos prácticos orientativos:**

- Windows 10/11 de 64 bits.
- Procesador x64 compatible con Windows 10.
- 4 GB de RAM para uso básico; **8 GB recomendados** si se reproduce y descarga a la vez o se usan otras aplicaciones.
- Conexión a Internet para iniciar sesión, reproducir en streaming y descargar canciones. Las descargas offline requieren espacio adicional según su tamaño.

### Requisitos para desarrollo y compilación

- Node.js 18+
- Para compilar el `.exe`: Windows 10/11.
- Para compilar el binario de Linux: una máquina/VM/WSL2 con Linux (ver el porqué más abajo).

### Instalación y arranque en desarrollo

```bash
cd yfitopspc
npm install
npm run start      # o el script equivalente de tu package.json (dev con webpack + electron)
```

### Configurar los targets de build (una sola vez)

`electron-builder` (o el bundler que tengas en `release/`) soporta definir varios targets en el mismo `package.json`, sin tocar el código:

```json
"build": {
  "appId": "com.yfitops.app",
  "productName": "YFitops",
  "files": ["dist/**/*", "main.js", "preload.js", "discordRpc.js"],
  "win": {
    "target": "nsis",
    "icon": "assets/icon.ico"
  },
  "linux": {
    "target": ["AppImage", "deb"],
    "icon": "assets/icon.png",
    "category": "Music"
  }
}
```

> Necesitas un icono `.png` (512x512 recomendado) además del `.ico`; Linux no usa `.ico`.

### Compilar el `.exe` (Windows)

```bash
cd yfitopspc
npm run build                     # compila el renderer (React) a dist/
npx electron-builder --win        # genera el instalador en release/
```

### Compilar para Linux, paso a paso

`electron-builder` puede intentar generar el paquete de Linux desde Windows, pero en la práctica falla bastante (dependencias nativas como `fpm`, permisos de symlink, etc.). Lo fiable es compilar **desde una máquina Linux** (nativa, VM o WSL2), apuntando a la misma carpeta `yfitopspc/` del proyecto (por ejemplo, vía un recurso compartido de red, `git clone`, o copiando la carpeta):

1. **Entra a una máquina/VM/WSL2 con Linux** y sitúate en la carpeta del proyecto:
   ```bash
   cd yfitopspc
   ```

2. **Instala Node.js 18+** si no lo tienes (ejemplo con `nvm`):
   ```bash
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
   nvm install 18
   ```

3. **Instala las dependencias nativas que pide `electron-builder` para empaquetar Linux** (Debian/Ubuntu):
   ```bash
   sudo apt update
   sudo apt install -y build-essential fakeroot curl zsync
   ```
   `fakeroot` se usa para el `.deb` y el paquete `zsync` proporciona `zsyncmake`. Instala también un `appimagetool` reciente y asegúrate de que esté en el `PATH` (o define `APPIMAGETOOL`).

4. **Instala las dependencias del proyecto** (igual que en Windows, pero aquí se compilan los módulos nativos para Linux):
   ```bash
   npm install
   ```

5. **Genera todos los paquetes Linux con un solo comando**:
   ```bash
   npm run dist:linux
   ```
   El comando compila el renderer y deja en `release/` el `.AppImage`, su archivo `.AppImage.zsync` y el `.deb`. El `.zsync` se crea junto al AppImage e incluye la información de actualización de GitHub. Para publicar actualizaciones incrementales, sube el AppImage y su `.zsync` a la misma release. El runtime x86_64 estático se descarga durante la compilación; puedes proporcionar uno local definiendo `APPIMAGE_RUNTIME`.
   Los resultados incluyen archivos como:
   ```text
   release/
   ├── YFitops-1.4.0-x86_64.AppImage
   ├── YFitops-1.4.0-x86_64.AppImage.zsync
   └── YFitops-1.4.0-x64.deb
   ```

El AppImage usa el runtime x86_64 estático oficial de [AppImage/type2-runtime](https://github.com/AppImage/type2-runtime), por lo que no depende de `libfuse2` en el equipo de destino.

La referencia a glibc 2.18 del informe no es una biblioteca que deba copiarse dentro del AppImage: glibc es parte del sistema anfitrión y empaquetarla puede romper la compatibilidad. Mantener esa versión mínima es preferible a depender de una glibc más nueva; compila en una distribución Linux antigua compatible para no elevar el requisito mínimo.

7. **(Opcional) Compilar también el `.exe` desde la misma máquina Linux** con Wine, después de generar los paquetes Linux:
   ```bash
   sudo apt install -y wine
   npx electron-builder --win --x64
   ```

> Si usas GitHub Actions o similar, lo más cómodo es tener un job con runner `ubuntu-latest` que compile el target Linux y otro con `windows-latest` que compile el `.exe`, ambos apuntando al mismo `yfitopspc/`.

### Instalar el binario en Linux

**AppImage** (no necesita instalación, es un ejecutable portable):
```bash
chmod +x YFitops-2.0.0.AppImage
./YFitops-2.0.0.AppImage
```
Si quieres que aparezca en el menú de aplicaciones con icono, usa una herramienta como [AppImageLauncher](https://github.com/TheAssassin/AppImageLauncher) (lo integra automáticamente al primer doble clic).

**Paquete .deb** (Debian, Ubuntu y derivados):
```bash
sudo dpkg -i yfitops_2.0.0_amd64.deb
# Si faltan dependencias:
sudo apt install -f
```
Una vez instalado, la app queda disponible en el menú de aplicaciones como cualquier otro programa, y se puede desinstalar con:
```bash
sudo apt remove yfitops
```

### Cosas a revisar al pasar la app a Linux

- **Ventana sin marco (`frame: false`)**: funciona en Linux, pero el arrastre de la ventana puede comportarse algo distinto según el gestor de ventanas (GNOME/KDE, X11/Wayland) — conviene probarlo visualmente.
- **Discord Rich Presence**: `@xhayper/discord-rpc` gestiona el socket IPC de Linux (`~/.config/discord-ipc-0`) automáticamente, no requiere cambios en `discordRpc.js`.
- **Sesión persistida** (`app.getPath('userData')` en `main.js`): es multiplataforma, en Linux guarda el `session.json` normalmente en `~/.config/YFitops/`.
- **Permisos de audio**: el `setPermissionRequestHandler` de `main.js` ya autoriza `media`, no hace falta tocar nada para reproducir audio en Linux.
- El actualizador integrado que descarga e inicia el instalador está limitado a Windows. En Linux, el AppImage puede actualizarse con el flujo zsync publicado junto a la release; el `.deb` se actualiza mediante el paquete descargado o el repositorio que lo distribuya.

### Piezas clave

| Archivo/carpeta | Función |
|---|---|
| `main.js` | Proceso principal de Electron: crea la ventana (frameless, sin barra de título nativa), gestiona minimizar/maximizar/cerrar, persiste la sesión en disco (`session.json` dentro de `userData`) y expone los handlers IPC. |
| `preload.js` | Puente seguro (`contextBridge`) entre el proceso principal y el renderer: expone `window.electronAPI` con controles de ventana, sesión, Discord RPC, foto de perfil, descargas offline, caché y autoarranque. |
| `discordRpc.js` | Integración con Discord Rich Presence: muestra la canción que estás escuchando en tu perfil de Discord. |
| `localData.js` | Todo lo que vive solo en el dispositivo: foto de perfil (nunca se sube al servidor), canciones y metadatos de playlists descargadas para offline, y gestión de esa caché. |
| `autostart.js` | Registra o quita la app del arranque del sistema operativo (API nativa de Electron en Windows/macOS; archivo `.desktop` en `~/.config/autostart` en Linux). Activado por defecto la primera vez. |
| `src/api.js` | Cliente HTTP hacia el backend, todo apuntando a `/pc/*` (login, canciones, favoritos, playlists, heartbeat con contexto de playlist, latencia, estado y logros). |
| `src/i18n/` | Diccionario de textos ES/EN y hook `useT()` para toda la interfaz (nombres de canciones/playlists nunca se traducen; los títulos/descripciones de los logros tampoco, porque vienen tal cual del servidor). |
| `src/store/MusicStore.js` | Estado global de la app (zustand): sesión, reproductor de audio (con reproducción desde disco si la canción está descargada), cola de reproducción, favoritos, heartbeat cada 30s (con el contexto de playlist activo) y sincronización con Discord RPC. También guarda el catálogo de logros y las estadísticas del usuario, gestiona la cola de notificaciones de logros recién desbloqueados y el aviso de rate limit, y evita mandar un heartbeat duplicado al cambiar de canción. |
| `src/store/SettingsStore.js` | Tema (11 colores), idioma, perfil remoto, conectividad, descargas offline/caché y autoarranque. Al completar una descarga offline reclama el logro "Modo Avión" en el servidor. |
| `src/components/` | Vistas y componentes de la interfaz: login, sidebar, biblioteca, favoritos, colecciones, ajustes, reproductor, cola de reproducción, perfil y logros. |

### Notas de la app de escritorio

- La sesión se guarda cifrada... bueno, en texto plano en `session.json` dentro de la carpeta `userData` de Electron; al abrir la app se valida el token contra `/pc/verify` y si no es válido se limpia sola.
- El changelog que se ve al actualizar sale de `/pc/changelog`, derivado del campo `pc` de `data/updates.json`.
- La comprobación de versión (`/pc/version`) actualmente **no bloquea** el uso de la app si la versión local y la del servidor no coinciden; solo lo haría si se reactiva el bloqueo comentado en `App.jsx`.
- La foto de perfil se sincroniza con la cuenta en el servidor; las descargas offline y el idioma/tema elegidos siguen siendo locales.
- El indicador de "sin conexión" usa los eventos `online`/`offline` del navegador (Chromium embebido), sin necesidad de hacer polling al servidor.
- Los **logros** se sincronizan con el servidor. Las estadísticas personales se presentan con Wrapped; los datos históricos se mantienen en el servidor para administración.

---

## App de Samsung TV (Tizen)

La versión local de la app TV es **v1.4.1** (código actualizado, sin recompilar en esta publicación). No tiene API de versiones/changelog ni mecanismo de actualización remota; se actualiza al empaquetar e instalar un `.wgt`. No hay un paquete Tizen firmado/publicado: `config.xml` todavía contiene el identificador de certificado de ejemplo, que debe sustituirse por el del perfil Samsung antes de empaquetar y distribuir.

La app de Samsung Smart TV (`yfitops-samsungtv/`) es un puerto de la app de escritorio adaptado a **Tizen** (el sistema de las Smart TV de Samsung). A diferencia de `yfitopspc/`, aquí **no hay Electron ni proceso Node**: es una app web pura (React + webpack) que corre dentro del navegador Tizen integrado en la TV, empaquetada como `.wgt`. Se conecta al mismo backend, por las mismas rutas `/pc/*`.

Probado sobre una Samsung serie N de 2018 (`required_version="4.0"` en `config.xml`); para modelos más nuevos con Tizen 5.5/6.0 no debería hacer falta tocar nada.

### Diferencias respecto a `yfitopspc/`

No tiene sentido llevar 1:1 todo lo de la app de PC a una TV, así que en `yfitops-samsungtv/` se ha quitado:

- **Discord Rich Presence** (`discordRpc.js` no existe en esta versión).
- **Inicio automático con el sistema** (una Smart TV no tiene "inicio de sesión de SO" al que engancharse).
- **Descargas para escuchar sin conexión**: se asume que la TV siempre está conectada por red, así que siempre reproduce en streaming.
- **Barra de título / minimizar / maximizar / cerrar**: las apps de Tizen TV van siempre a pantalla completa.

Y se ha añadido:

- **Navegación espacial con el mando** (`tv/tvNavigation.js`): las flechas mueven el foco entre botones, filas de canciones, tarjetas, etc.; "OK/Enter" activa lo enfocado.
- **Tecla Atrás/Volver del mando** (`tv/backStack.js`): cierra el reproductor grande, la cola o el editor de canción, o vuelve de una colección a la lista; si no hay nada abierto, cierra la app.
- **Botones multimedia del mando** (play/pausa/siguiente/anterior, si el mando los tiene), enganchados directamente a la reproducción.
- Inicio de sesión con contraseña o QR, aprobación desde Android, y avisos/pantalla de bloqueo para mantenimiento activo o programado.
- **`tv/tvBridge.js`**: sustituye a `window.electronAPI` (que en PC expone `preload.js`) por una versión que guarda sesión y foto de perfil en `localStorage` en vez de en disco, ya que aquí no hay proceso Electron que escriba archivos.

> Todavía no incorpora la pestaña de logros/estadísticas de la app de PC; sigue usando `/pc/*` solo para lo de siempre (login, canciones, favoritos, playlists, heartbeat básico).

### Requisitos

- Node.js 18+.
- [Tizen Studio](https://developer.tizen.org/development/tizen-studio/download) con el paquete **TV Extensions** instalado desde el Package Manager (trae las herramientas de línea de comandos `tizen` y `sdb` en `tools\ide\bin\`).
- Un certificado de firma de Samsung (Tizen Studio → Certificate Manager) para instalar en una TV real fuera del modo de solo-emulador.
- La TV en la misma red local que el PC, y en **modo desarrollador** (Apps → pulsar `12345` con el mando → Developer mode → ON → IP del PC).

### Compilar el bundle web

```bash
cd yfitops-samsungtv
npm install
npm run build
```

Esto genera `dist/` con `index.html`, `bundle.js`, `config.xml` e `icon.png` — un proyecto Tizen completo, listo para empaquetar.

### Empaquetar con la CLI de Tizen (`tizen package`)

En vez de pasar por la GUI de Tizen Studio (`Import` → `Run As`), se puede empaquetar directamente por línea de comandos apuntando al binario dentro de la instalación de Tizen Studio:

```bat
cd yfitops-samsungtv\dist
C:\tizen-studio\tools\ide\bin\tizen package -t wgt
```

Esto firma el paquete (con el certificado por defecto si no has configurado uno propio) y genera `YFitops.wgt` dentro de `dist/`. Si ves este aviso:

```text
WARNING: Default profile is used for sign. This signed package is valid for emulator test only.
```

significa que se ha firmado con el certificado temporal (`tempMobile.p12`) que trae Tizen Studio por defecto — vale para emulador, pero para instalarlo en la TV real de forma consistente conviene crear tu propio perfil de autor en `Certificate Manager` (cuenta Samsung → `Create` → author certificate) y volver a empaquetar pasándole el perfil:

```bat
C:\tizen-studio\tools\ide\bin\tizen package -t wgt -s NOMBRE_DE_TU_PERFIL
```

> Tip: añade `C:\tizen-studio\tools\ide\bin` a tu `PATH` de Windows para no tener que escribir la ruta completa cada vez.

### Conectar con la TV e instalar

```bat
C:\tizen-studio\tools\ide\bin\sdb connect IP_DE_LA_TV
```

Por ejemplo:

```bat
C:\tizen-studio\tools\ide\bin\sdb connect 192.168.1.120
```

Comprueba que aparece en la lista de dispositivos:

```bat
C:\tizen-studio\tools\ide\bin\sdb devices
```

Y, cuando la TV aparezca ahí, instala el `.wgt` generado:

```bat
C:\tizen-studio\tools\ide\bin\tizen install -n YFitops.wgt
```

La app queda instalada y lista para abrirse desde el menú **Apps** de la TV. Para reinstalar tras cambios, repite: `npm run build` → `tizen package -t wgt` → `tizen install -n YFitops.wgt` (no hace falta reconectar con `sdb` si la conexión sigue activa).

### Piezas clave

| Archivo/carpeta | Función |
|---|---|
| `config.xml` | Manifiesto Tizen: id de la app (10 caracteres del certificado + nombre), versión, `required_version` (4.0 para TVs de 2018), permisos de red (`<access origin="*" .../>`) y ajustes de pantalla completa. |
| `webpack.config.js` | Igual que en `yfitopspc/` pero con `target: 'web'` (no `electron-renderer`) y copiando `config.xml` + `icon.png` a `dist/` para dejarlo listo como proyecto Tizen. |
| `src/tv/tvBridge.js` | Sustituye `window.electronAPI`: sesión y foto de perfil en `localStorage` en vez de archivos en disco. |
| `src/tv/tvNavigation.js` | Navegación espacial por mando (flechas → foco más cercano en esa dirección), atajo `focusableProps()` para convertir `<div onClick>` en algo enfocable, y enganche de las teclas multimedia del mando. |
| `src/tv/backStack.js` | Pila de "capas" (modales/vistas) que se registran con `useTvBack(onClose)`; la tecla Atrás cierra siempre la de más arriba, o sale de la app si no hay ninguna abierta. |
| `src/store/MusicStore.js` | Igual que en PC pero sin las llamadas a Discord RPC y sin la rama de reproducción desde archivo local descargado (aquí siempre se hace streaming desde el servidor). |
| `src/store/SettingsStore.js` | Igual que en PC pero sin `launchOnStartup`, sin caché ni descargas offline (`downloadPlaylist`, `clearCache`, etc. no existen). |

### Notas de la app de TV

- El `id`/`package` de `tizen:application` en `config.xml` viene con un placeholder de 10 caracteres; hay que sustituirlo por el que te asigne tu propio certificado de autor antes de firmar para un uso más allá de pruebas puntuales.
- La foto de perfil vive en el `localStorage` del navegador Tizen de esa TV en concreto (no en un archivo ni en el servidor); si restauras la TV a fábrica, se pierde igual que se perdería la sesión.

---

## App móvil (Android)

La app móvil (`yfitops-android/`) es una aplicación **Expo + React Native** que vive junto a `servidor/` y `yfitopspc/`, dentro de la misma ruta del proyecto. Se conecta al backend a través de las rutas `/api/*` documentadas en [APIs](#apis) y en [`API_DOCUMENTATION.md`](./API_DOCUMENTATION.md).

La versión de código Android es **v1.6.7 (versionCode 27)** (APK `versions/yfitopsapp-1.6.7.apk`, SHA-256 `ECC308277A02C80B125755AD3329F237FBCA29AD24D94FE61D6CE46F2658D6C0`). Wrapped se muestra a pantalla completa, oculta la navegación y el mini reproductor de la app, pausa la música de fondo y restaura la interfaz al salir con Atrás. El MP4 renderizado a 30 fps conserva el audio y al terminar deja solo **Compartir** y **Descargar**; la descarga se guarda en la galería. Durante la generación y descarga, la app indica el progreso y muestra las fases de recopilación de canciones y portadas, render y finalización. También deja un único botón para buscar actualizaciones. La app conserva cinco acciones inferiores —Inicio, Buscar, Tu biblioteca, Perfil y Crear— con iconos vectoriales independientes de fuentes de iconos. El mini reproductor solo aparece cuando hay una canción válida, muestra el progreso al iniciar y permite transferir una pista remota al móvil. Buscar sincroniza automáticamente, conserva un historial local de hasta 10 entradas y permite compartir canciones desde los resultados; el menú de tres puntos de una playlist también incluye compartir canción. Artistas abre una pantalla propia con búsqueda y navegación de vuelta; los resultados de canciones aparecen antes que los artistas y priorizan títulos exactos. Perfil conserva la cuenta y biografía, y ya no expone estadísticas personales; esas estadísticas se descubren con Wrapped. **Ajustes → Seguridad** permite escanear un QR y muestra dentro de YFitops el progreso y el resultado de aprobación; lista sesiones activas y ubicación aproximada opcional, ocultando las sesiones revocadas. La sesión actual se llama «Tu móvil» y no se puede revocar; las sesiones cerradas se actualizan en la lista y la confirmación usa un diálogo propio. El widget de inicio muestra pista/estado y controles básicos, sin polling de red; también presenta estados de sesión cerrada o sin conexión. Las reglas de descargas permiten Wi‑Fi exclusivo, limitar canciones por playlist y guardar automáticamente las nuevas pistas de playlists descargadas. La política de contraseña para contraseñas nuevas es de 8 a 20 caracteres.

Ofrece 11 temas de color, interfaz en ES/EN, descargas offline y foto de perfil. El tema oscuro usa superficies y acentos verdes inspirados en Spotify. La única diferencia real de plataforma es que no tiene sentido un "inicio con el sistema" en un móvil, así que esa función no existe aquí.

Incluye logros sincronizados. Las estadísticas personales no aparecen en Android, PC, TV ni en la web para usuarios normales; Wrapped presenta los datos anuales cuando está disponible. El panel superadmin conserva las estadísticas globales y el total histórico/anual por cuenta.

En Android, la reproducción usa **React Native Track Player** y su servicio nativo, registrado en `index.js` y atendido por `src/services/MusicService.js`. Al seleccionar una canción, la barra del reproductor actualiza de inmediato la canción y el control pasa a pausa mientras se prepara la pista; la app inicia el audio sin esperar a preparar las siguientes canciones de la cola, que se agregan en segundo plano. La sesión multimedia nativa publica metadatos y portada junto con los controles de anterior, reproducir/pausar y siguiente; Android determina el aspecto de la notificación, que puede variar según versión y fabricante. Esto mantiene los controles en la notificación y pantalla bloqueada, y permite continuar la cola con la pantalla apagada. La cola visible contiene las canciones añadidas manualmente; la playlist completa no se copia como si fuera la cola. El reproductor expandido permite arrastrar la barra para buscar otra posición y sincroniza el seek con el reproductor nativo. iOS conserva la implementación basada en `expo-av`.

Ajustes reúne privacidad, vinculación de Spotify, logros, apariencia, descargas offline, Seguridad y la información de la aplicación. Las actualizaciones de parche pueden cancelarse y quedan señaladas en Ajustes → Versión sin volver a interrumpir el uso; una actualización mayor o menor se exige para continuar.

### Requisitos

- Node.js 18+
- Una cuenta de [Expo](https://expo.dev) (gratuita) para compilar con EAS Build
- Para Android, un emulador/dispositivo y un development build: Expo Go no incluye el módulo nativo de Track Player.

### Configuración

Crea `yfitops-android/.env` con la URL de tu servidor:

```env
EXPO_PUBLIC_SERVER_URL=https://tu-servidor.com
```

### Instalación y arranque en desarrollo

```bash
cd yfitops-android
npm install
npx expo run:android
```

`expo run:android` crea/usa el proyecto nativo y lo instala en el dispositivo o emulador conectado. Para desarrollo con Metro, crea primero un development build (local con `npx expo run:android` o mediante el perfil `development` de EAS) e inicia después `npx expo start --dev-client`; abre ese servidor desde el development client, no desde Expo Go.

### Compilar el `.apk`

La forma recomendada es **EAS Build**, el servicio de compilación en la nube de Expo — no necesitas Android Studio ni SDKs instalados localmente:

```bash
cd yfitops-android
npm install -g eas-cli   # una sola vez
eas login                # inicia sesión con tu cuenta de Expo
eas build --platform android --profile preview
```

El perfil `preview` (definido en `eas.json`) genera directamente un **`.apk`** instalable, en vez del `.aab` que pide la Play Store:

```json
"preview": {
  "distribution": "internal",
  "android": { "buildType": "apk" },
  "env": { "EXPO_PUBLIC_SERVER_URL": "https://tu-servidor.com" }
}
```

Cuando termina (se compila en los servidores de Expo, no en tu máquina), la terminal te da un enlace de descarga directo del `.apk`. Copia el artefacto a `versions/` con un nombre versionado, verifica su SHA-256 y actualiza `apkUrl` y `apkSha256` en `servidor/data/updates.json` para que el servidor lo publique bajo `/downloads/` y la app avise de la actualización.

**Perfiles disponibles en `eas.json`:**

| Perfil | Uso | Salida |
|---|---|---|
| `development` | Development client, para depurar con Metro conectado | Cliente de desarrollo instalable |
| `preview` | Distribución interna, para probar sin pasar por Play Store | `.apk` |
| `production` | Build final | `.aab` (formato que pide Google Play) |

```bash
# Build de producción para subir a Google Play
eas build --platform android --profile production
```

> Si en algún momento quieres compilar **localmente** sin depender de los servidores de Expo, necesitas Android Studio + el SDK de Android instalados, y entonces `eas build --platform android --profile preview --local` compila en tu propia máquina en vez de en la nube. Es más lento de preparar la primera vez, pero no depende de la cola de builds de Expo.

En Windows también puedes compilar el APK de release con Gradle desde `yfitops-android/android` ejecutando `.\gradlew.bat assembleRelease`. Configura `JAVA_HOME` con un JDK compatible (JDK 21 en la compilación verificada) y `ANDROID_HOME` con la ruta del SDK. El archivo queda en `app/build/outputs/apk/release/app-release.apk`.

### Publicar la actualización

La pantalla Ajustes de Android permite comprobar la versión, leer las notas y descargar el APK con progreso/cancelación. Antes de ofrecer instalación comprueba el SHA-256 cuando está publicado, el package ID, la versión y la firma. La instalación siempre se entrega al instalador oficial de Android: si hace falta, la app explica y abre la configuración de permiso para instalar apps desconocidas, y Android muestra su confirmación. No hay instalación silenciosa.

El APK de Android está en `versions/yfitopsapp-1.6.7.apk`; usa `com.musicapp`, `versionName` 1.6.7 y `versionCode` 27. Su SHA-256 se registra tras compilarlo en `servidor/data/updates.json`. La configuración usa `android/app/debug.keystore`, el certificado Android Debug estándar (SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`), que es conocido y no ofrece una identidad privada.

Para futuras publicaciones, conserva `com.musicapp`, usa una firma compatible con la instalación actual y aumenta `versionCode` por encima de 27. Publica el APK por HTTPS, calcula su SHA-256 y actualiza `servidor/data/updates.json` con los datos Android (`version`, `versionCode`, `packageName`, `apkUrl`, `apkSha256` y `notes`) y PC (`pc`). En PC, aumenta `buildNumber` para revisiones del ejecutable sin cambio de versión semántica; la actual es `1.5.7` (build `9`). La TV está en versión de código `1.4.1`; no se compiló en esta actualización y no usa este sistema de actualizaciones. No apuntes los metadatos a un artefacto que no se haya compilado y verificado. El panel de administración lee y guarda el mismo documento mediante `/web/updates`.

La distribución fuera de Google Play requiere que los usuarios autoricen explícitamente la instalación desde esa fuente y confirmen cada actualización. La distribución mediante Google Play está sujeta a las políticas de Play y puede requerir usar el flujo de actualización de Play en lugar del actualizador integrado.

El actualizador iniciado desde Ajustes consulta `/api/version` y muestra la información de la versión disponible. Solo descarga APKs HTTPS del origen configurado; si el servidor publica `apkSha256`, comprueba también el hash. Antes de abrir el instalador valida que el archivo sea un APK válido para `com.musicapp`, que su `versionCode` sea superior al instalado y que su certificado de firma coincida con el de la app instalada. La descarga queda en la caché privada de la app y se puede cancelar. Si Android exige permiso para instalar desde esa fuente, la app explica el motivo y solo abre la pantalla de ajustes del sistema después de que el usuario elija continuar. Android conserva el control y requiere la confirmación final de instalación; no se instala silenciosamente ni se eluden sus protecciones.

### Navegación, búsqueda y biblioteca en Android

La barra inferior contiene **Inicio**, **Buscar**, **Tu biblioteca**, **Perfil** y **Crear**. Las pantallas visitadas se conservan montadas al cambiar de pestaña; los iconos Ionicons se empaquetan como fuente nativa para que siempre se vean y animan suavemente el estado activo. Buscar mantiene visible la lupa y, sin una consulta, muestra el historial local de hasta 10 entradas y las categorías de exploración **Artistas** y **Géneros**. Géneros agrupa el catálogo por las etiquetas guardadas en cada canción; al abrir uno, muestra sus canciones y permite reproducirlas. El historial conserva tanto consultas como canciones reproducibles; cada canción permite reproducir, marcar como favorita o añadir a una playlist. Artistas abre una pantalla con buscador y botón para volver a Buscar. Las consultas muestran primero canciones, con coincidencias exactas de título antes, y después los artistas vinculados a las canciones encontradas; así, buscar “Believer” puede devolver “Imagine Dragons” aunque el nombre del artista no coincida con la consulta. La lista de Artistas incluye todo el catálogo disponible; al abrir uno aparecen sus canciones. Tu biblioteca muestra las playlists de la cuenta en formato de lista o cuadrícula y permite filtrar las descargadas. La pestaña **Perfil** abre el perfil, sin estadísticas personales; el botón **Ajustes** abre preferencias, privacidad, Spotify, descargas y el resto de opciones. Ya no se muestra el contador de usuarios conectados.

**Canciones que te gustan** es una playlist virtual, privada por cuenta y no editable como una playlist normal: su contenido refleja automáticamente los IDs de `/api/favorites` y solo cambia al añadir o quitar favoritos. El control verde con **+** indica que una canción está en favoritos; al volver a pulsarlo se quita. No se crea una fila en `playlists`, no se comparte ni se puede renombrar o borrar. Los endpoints de favoritos existentes siguen siendo el único contrato de API necesario para esta función.

Las playlists manuales y las compartidas siguen disponibles; las antiguas carpetas físicas no se presentan como playlists del usuario. Los endpoints paginados `/api/folderplaylists` se mantienen por compatibilidad y para la conversión administrativa de colecciones heredadas. Las rutas `/api/smart-playlists` siguen documentadas y compatibles, aunque ya no se muestran como opción en el flujo principal de Android.

Los enlaces `https://yfitops.duckdns.org/share/playlist/<token>` abren directamente la playlist en Android cuando Android verifica el dominio y la firma de la app. Si la solicitud llega al servidor desde Android y la verificación no ha abierto la app, el servidor redirige al intent `yfitops://` con fallback a `/web-share/playlist/<token>`. En PC, la página intenta abrir automáticamente el protocolo `yfitops://`; el navegador puede pedir permiso la primera vez y recordar la elección. `/web-share/playlist/<token>` muestra la página web sin intentar abrir la app.

El detalle de una playlist muestra portada/collage, foto de perfil del propietario y colaboradores, privacidad, duración, reproducción aleatoria, descarga, compartir y búsqueda. El menú de opciones permite editar, renombrar, cambiar la portada o privacidad, gestionar colaboradores, añadir la playlist a otra y eliminarla. Cada canción ofrece un control verde de favoritos y un menú de opciones desde el que se puede compartir o quitarla de la playlist cuando el usuario tiene permiso. El reproductor a pantalla completa ya no ofrece cambiar la portada de una canción.

Las playlists inteligentes se consultan y administran con `GET/POST /api/smart-playlists` y `GET/PUT/DELETE /api/smart-playlists/:id`. Las canciones se cargan desde `/api/smart-playlists/:id/songs` con paginación y búsqueda. Las reglas se combinan con semántica AND y pueden usar favoritos, reproducciones recientes (`days`), más reproducidas (`minPlays`) y no reproducidas recientemente (`days`). Se configuran el límite (1–500), el campo de orden (`title`, `artist`, `addedAt`, `recentlyPlayed` o `playCount`) y la dirección (`asc`/`desc`). El servidor recalcula el resultado al solicitar canciones.

Sin conexión, Android muestra los metadatos y resultados de playlists inteligentes que ya haya guardado, sin recalcularlos ni inventar páginas que no se habían descargado; la instantánea puede estar incompleta hasta que vuelva la conexión y se actualice. Las playlists manuales conservan su funcionamiento existente.

### Piezas clave

| Archivo/carpeta | Función |
|---|---|
| `App.js` | Componente raíz: splash screen, verificación de sesión guardada, comprobación de versión/changelog contra `/api/version` y `/api/changelog`, banner de sin conexión. |
| `app.json` | Configuración de Expo: nombre, iconos, permisos Android de notificaciones y servicio de reproducción en primer plano. `RECEIVE_BOOT_COMPLETED` aparece en permisos, pero la app no inicia la reproducción automáticamente al encender el móvil. |
| `eas.json` | Perfiles de compilación (`development`/`preview`/`production`) usados por EAS Build. |
| `index.js` | Registra el servicio headless de Track Player en Android antes de registrar la app Expo. |
| `src/services/MusicService.js` | Atiende acciones de reproducción remota (play/pausa/anterior/siguiente/seek) desde la sesión multimedia nativa y limpia entradas consumidas de la cola manual. |
| `src/services/MusicNotification.js` | Helpers antiguos basados en Expo Notifications; los controles actuales de reproducción Android los proporciona Track Player. |
| `patches/react-native-track-player+4.1.2.patch` | Ajuste local aplicado durante `npm install` con `patch-package`. |
| `src/context/MusicContext.js` | Estado global de reproducción y cola: usa Track Player nativo en Android y `expo-av` en iOS, sincroniza favoritos, playlists, perfil e historial, y gestiona heartbeat, seek, reproducción offline y logros. |
| `src/context/SettingsContext.js` | Tema (11 colores), idioma, selección temporal local de imágenes, conectividad (`@react-native-community/netinfo`) y descargas offline/caché. El avatar se sincroniza por cuenta y se convierte a WebP en el servidor; las fotos nuevas reemplazan las anteriores y evitan la caché con una URL versionada. |
| `src/theme.js` | Las 11 paletas de color disponibles en Android. |
| `src/i18n/` | Textos ES/EN de toda la interfaz (incluye logros/estadísticas). |
| `src/screens/MainScreen.js` | Navegación inferior y selección de Inicio, Buscar, Biblioteca, Perfil y creación de playlists. |
| `src/screens/HomeScreen.js` | Inicio con accesos rápidos, reproducciones recientes y playlists de la cuenta. |
| `src/components/ProfileAvatarButton.js` | Avatar de perfil reutilizado en las cabeceras móviles. |
| `src/utils/mediaUrl.js` | Normaliza URLs y rutas locales de audio/portadas para streaming y descargas. |
| `src/screens/` | Pantallas de login, Inicio, Buscar, Biblioteca, la playlist privada de favoritos y Perfil/Ajustes (logros, apariencia, descargas offline y créditos). |
| `src/components/` | Barra y modal del reproductor con seek y cola manual, fila de canción, marquesina, iconos, toasts de logros y aviso de rate limit. |

### Notas de la app móvil

- La foto de perfil se sincroniza por cuenta a través del servidor. Las canciones y playlists descargadas para offline se guardan en el almacenamiento propio de la app y no son visibles para otras apps.
- El reproductor comprueba primero si la canción está descargada en disco antes de hacer streaming; si no lo está, sigue funcionando igual que siempre mientras haya conexión.
- En Android, Track Player mantiene la reproducción y los controles de medios del sistema en segundo plano/pantalla bloqueada. La disponibilidad del servicio no garantiza que el sistema permita reproducir automáticamente tras reiniciar el teléfono; Android puede aplicar restricciones de batería y ejecución en segundo plano.
- El indicador de "sin conexión" usa `@react-native-community/netinfo`, que reacciona a cambios de red en tiempo real sin necesidad de peticiones de comprobación.
- Los **logros** sí se sincronizan con el servidor; las preferencias de apariencia, idioma y las descargas offline son locales. Las estadísticas personales se presentan con Wrapped.

---

## APIs

La documentación completa de cada endpoint, con parámetros, cuerpos de petición y ejemplos de respuesta, está en [`API_DOCUMENTATION.md`](./API_DOCUMENTATION.md). Todas las respuestas incluyen `X-Request-Id`; los errores JSON incluyen además `code`, `message` y `requestId`. `/health/live` verifica el proceso y `/health/ready` consulta MySQL y el acceso a almacenamiento sin revelar detalles internos.

| Prefijo | Plataforma | Autenticación | Duración de sesión |
|---|---|---|---|
| `/api/` | Android | Bearer token | 30 días |
| `/pc/` | Escritorio y Samsung TV | Bearer token o cookie `pc_token` | 30 días |
| `/web/` | Panel admin | Cookie JWT | 3 días |
| `/bot/` | Bots | API key | — |

Android y PC sincronizan el dispositivo activo mediante `GET /api/playback` o `GET /pc/playback` y sus rutas `POST .../playback/control`. Desde cualquiera de las dos apps se puede cambiar de canción, pausar, reanudar o transferir la reproducción al dispositivo local conservando la posición aproximada. El estado caduca tras dos minutos sin señal; no se almacena en MySQL. La página autenticada de descargas usa los enlaces versionados guardados en `servidor/data/updates.json`.

### Flujo de autenticación

1. El cliente envía credenciales a `/api/login`, `/pc/login` o `/web/login`.
2. El servidor verifica el hash bcrypt; las contraseñas heredadas se actualizan a bcrypt al iniciar sesión correctamente.
3. `/api` y `/pc` devuelven el JWT en JSON; `/web` establece la cookie HttpOnly `web_token`.
4. Las APIs móvil/PC envían `Authorization: Bearer <token>`; el panel web envía la cookie con credenciales.
5. Los middlewares verifican firma, expiración y versión de credenciales para revocar sesiones tras un restablecimiento. El rol `superadmin` se asigna por nombre de usuario exacto `rexy`, no mediante una tabla de roles.

### Contraseñas temporales y rendimiento

Desde el panel se crean usuarios indicando solo su nombre; el servidor genera una clave temporal aleatoria y la muestra una sola vez. El botón de restablecimiento hace lo mismo e invalida las sesiones existentes. La persona debe cambiar la clave antes de usar cualquiera de las tres apps. La contraseña nueva requiere entre 8 y 20 caracteres, no admite espacios, exige 3 de 4 grupos (minúsculas, mayúsculas, números y símbolos), y debe confirmarse; el formulario permite mostrarla u ocultarla.

La eliminación de una cuenta requiere una confirmación integrada en el panel y borra sus playlists, favoritos, historial, estadísticas, logros, perfil y datos de colaboración asociados. También intenta eliminar su foto y portadas propias. Un administrador no puede eliminar la cuenta con la que tiene la sesión abierta. La política de privacidad explica que las solicitudes de baja se tramitan con quien administra la instalación.

La sección **Estadísticas → Tiempos de uso y rendimiento** muestra subidas (solicitud completa del panel), descargas de audio (respuesta del servidor) y tiempo hasta empezar a escuchar (medido por Android, PC y TV). Las muestras se agrupan por día/plataforma y se eliminan al arrancar y cada hora cuando superan 30 días; no guardan usuario, IP ni canción. También existe una vista de 7 días.

Las URLs de reproducción de Android, PC y TV incluyen la marca `yfitops_client` para que el servidor registre correctamente su plataforma. También se admite `X-YFitops-Client` y existe una clasificación de respaldo mediante el User-Agent: los navegadores reconocidos se registran como Panel web. Las plataformas válidas son Android, PC, TV, Panel web y Otros / no identificado. Una petición directa o histórica que no puede reconocerse aparece en esa última categoría; no significa que exista una cuarta aplicación YFitops ni cambia automáticamente las muestras anteriores.

Las mediciones se guardan en `performance_metrics`. Las migraciones aditivas en `servidor/migrations/` crean esa tabla y agregan las columnas de sesión al iniciar. Al editar título, artista o álbum de un MP3 desde el panel, se actualizan sus etiquetas ID3 y el nombre físico pasa a `artista - título.mp3` (o `título.mp3` si no hay artista). El servidor evita sobrescribir archivos y actualiza `filename` y `url` en el catálogo, las playlists y sus referencias JSON; si la transacción falla, intenta restaurar el archivo y sus etiquetas.

`/api/version`, `/api/changelog`, `/pc/version` y `/pc/changelog` conservan sus respuestas compatibles, pero leen del documento único `data/updates.json`. La página de versiones del panel carga Android y PC desde `/web/updates`; solo un superadministrador puede guardar cambios. La TV muestra su versión local y no consulta endpoints de actualización.

---

## Logros y estadísticas por usuario

Cada usuario tiene un catálogo de **logros** (100 de base), calculados por el servidor a partir del historial de reproducción. Las estadísticas detalladas se muestran como parte de Wrapped y no se exponen a usuarios normales; el panel superadmin conserva las vistas global y por cuenta.

### Vincular usuarios ya existentes

Para las tablas auxiliares de logros/estadísticas no hace falta transformar IDs de usuarios que ya estén en MySQL: usan `user_id VARCHAR(36)` con `FOREIGN KEY ... REFERENCES users(id)`. Esto no migra los antiguos archivos JSON ni prepara las tablas principales. Los usuarios actuales quedan vinculados automáticamente en el momento en que:

- Hacen login (`/api/login`, `/pc/login`): se evalúan sus logros por primera vez (verá los que ya cumple, por ejemplo por antigüedad de cuenta).
- Mandan un heartbeat reproduciendo algo: se crea su fila en `user_listening_stats` (con `INSERT ... ON DUPLICATE KEY UPDATE`, no hace falta crearla a mano antes).

Los logros se evalúan al iniciar sesión y durante las acciones que actualizan sus métricas. El total histórico de escucha se mantiene en `user_listening_stats`; las tablas anuales de Wrapped se crean o actualizan mientras ese Wrapped no haya caducado y se eliminan al expirar. Las rutas personales de estadísticas responden `403`; la lectura detallada queda limitada al panel superadmin y a Wrapped.

### Sistema de logros

Cómo funciona:

- El catálogo de 100 logros base vive en `lib/achievementsCatalog.js` y se siembra en la tabla `achievements` al arrancar.
- El catálogo se puede añadir, editar o desactivar sin tocar código, desde el panel web con `/web/achievements` (rol `superadmin`). Ahí se pueden crear logros propios con su icono, título, descripción, categoría, métrica y umbral.
- Cada logro tiene una `metric` (qué se mide) y un `threshold` (a partir de qué valor se desbloquea). El servidor calcula las métricas de cada usuario (`computeUserMetrics()` en `lib/achievements.js`) y compara.
- La evaluación (`evaluateUserAchievements()`) se dispara automáticamente en los puntos donde tiene sentido que cambien las métricas: login, cada vez que empieza a sonar una canción nueva (heartbeat), al subir una canción, al añadir un favorito y al crear una playlist. Es barata e idempotente, así que no hay problema en llamarla seguido.
- Una vez desbloqueado, un logro se queda desbloqueado para siempre (se guarda en `user_achievements` con la fecha), aunque luego la métrica baje (por ejemplo si se borran canciones de la biblioteca).

Métricas disponibles:

| metric | Qué mide |
|---|---|
| `songs_played` | Número total de reproducciones (cambios de canción) |
| `unique_songs_played` | Número de canciones distintas reproducidas |
| `song_play_count` | Máximo de veces que ha repetido la misma canción |
| `listening_hours` | Horas totales de escucha acumuladas |
| `daily_streak` | Días seguidos escuchando música |
| `favorites_count` | Número de canciones en favoritos |
| `playlists_created` | Número de playlists propias creadas |
| `unique_playlists_played` | Número de playlists/colecciones distintas reproducidas |
| `playlist_play_count` | Máximo de veces que ha repetido la misma playlist |
| `songs_uploaded` | Número de canciones subidas por el usuario |
| `night_hours` | Horas escuchadas entre las 00:00 y las 05:59 |
| `weekend_hours` | Horas escuchadas en fin de semana |
| `account_age_days` | Días desde que se creó la cuenta |
| `achievements_unlocked` | Número de logros ya desbloqueados (logro "meta") |
| `library_size` | Tamaño de la biblioteca global del servidor (igual para todos) |
| `max_daily_hours` | Máximo de horas escuchadas en un solo día |
| `client_reported` | No se evalúa en servidor; el cliente lo reclama a mano (ver siguiente apartado) |

Logros "reclamados por el cliente": hay cosas que solo el cliente sabe (por ejemplo, qué playlists tiene descargadas para modo offline, ya que eso vive en el dispositivo, no en el servidor). Para esos casos, un logro se marca `client_reported = 1` en el catálogo y el cliente lo desbloquea explícitamente llamando a `POST /api/achievements/:id/claim` o `POST /pc/achievements/:id/claim`. El servidor valida que ese `id` exista, esté activo y esté marcado como `client_reported` antes de desbloquearlo: no se puede usar esta ruta para desbloquear logros normales a mano, eso sigue requiriendo cumplir la métrica de verdad. Ahora mismo solo hay un logro así en el catálogo base (`offline_first`, "descarga tu primera playlist offline"), pensado para que el cliente lo reclame cuando el usuario complete su primera descarga.

Los 100 logros se generan por niveles (Bronce a Infinito) sobre las métricas de la tabla anterior, más 4 logros especiales (dos hitos de biblioteca global, un "maratón" de más de 4 horas en un día, y el de offline). La lista completa se puede consultar con `GET /web/achievements` una vez el servidor esté arrancado, o leyendo `lib/achievementsCatalog.js`.

Seguridad ante condiciones de carrera: si dos peticiones del mismo usuario llegan casi a la vez (por ejemplo, un cliente que por error manda el mismo heartbeat dos veces, dos dispositivos con la misma cuenta abierta a la vez, o un reintento de red), nada se cuenta ni se desbloquea por duplicado. Esto se consigue en dos frentes:

- `evaluateUserAchievements()` usa un candado en memoria por usuario (`lib/achievements.js`): si ya hay una evaluación en curso para ese usuario, cualquier llamada que llegue mientras tanto espera a que termine esa en vez de lanzar otra en paralelo, así el mismo logro nunca se devuelve dos veces en dos respuestas casi simultáneas.
- `claimClientAchievement()` (usado por `POST /api/achievements/:id/claim` y `POST /pc/achievements/:id/claim`) no comprueba primero si el logro ya estaba desbloqueado para decidir si insertarlo: intenta insertarlo directamente con `INSERT IGNORE` y mira `affectedRows` para saber si esta llamada en concreto ha sido la que lo ha desbloqueado. La clave primaria compuesta `(user_id, achievement_id)` de `user_achievements` hace que MySQL sólo dé por buena una de dos inserciones concurrentes idénticas; la otra se ignora sola. Antes se comprobaba primero y se insertaba después, lo que permitía que dos llamadas casi a la vez (típicamente el reclamo automático al terminar una descarga offline y el reintento silencioso de la pantalla de Perfil) se creyeran ambas "la primera" y mostraran el mismo logro desbloqueado dos veces.

### Estadísticas por usuario

`GET /api/stats/me` y `GET /pc/stats/me` se conservan por compatibilidad y responden `403`; las estadísticas personales se presentan mediante Wrapped.

Notas de implementación:

- Horas totales y diarias: se acumulan a partir del `elapsedMs` que ya mandaba el cliente en cada heartbeat (no cambia el contrato, solo se suma también a la tabla del usuario además de a la global).
- Canción, artista, género y playlist más escuchados: se cuenta una reproducción cuando cambia `songId` y `isPlaying` es `true`. El género se conserva como snapshot en `user_song_plays`; una migración rellena los historiales existentes desde `songs.genre`. La playlist destacada usa colecciones virtuales; las reproducciones antiguas de carpetas importadas se atribuyen a su playlist virtual correspondiente, sin borrar el historial.
- Racha (`currentStreak`): días consecutivos con algo de escucha registrada. Si hoy todavía no se ha escuchado nada, la racha no se rompe (cuenta desde ayer) para no penalizar a alguien que aún no ha abierto la app hoy.
- Noche / fin de semana: se aproxima con la hora del servidor en el momento del heartbeat (no reparte el tramo si cruza medianoche). Es intencionalmente simple: para logros/estadísticas no hace falta más precisión.
- Pausar y reanudar la misma canción no cuenta como una reproducción nueva: solo se registra una reproducción nueva cuando cambia el `songId` respecto al heartbeat anterior (o es la primera vez que se ve reproducir algo a ese usuario).

### Cambios en `/heartbeat`

Body antes:
```json
{ "songId": "...", "isPlaying": true, "elapsedMs": 12400 }
```

Body ahora (los dos campos nuevos son opcionales):
```json
{ "songId": "...", "isPlaying": true, "elapsedMs": 12400, "playlistId": "...", "playlistType": "manual" }
```

- `playlistId`: el id de la playlist que está sonando (propia o de carpeta), si la hay.
- `playlistType`: `"manual"` (por defecto) o `"folder"`.

Respuesta antes:
```json
{ "activeListeners": 3 }
```

Respuesta ahora:
```json
{
  "activeListeners": 3,
  "newAchievements": [{ "id": "...", "icon": "...", "title": "...", "description": "..." }],
  "warning": "..."
}
```

`newAchievements` casi siempre viene vacío (`[]`); solo trae contenido justo en el heartbeat donde se desbloquea algo nuevo, para que el cliente pueda mostrar una notificación sin tener que hacer polling aparte. `warning` normalmente no aparece; solo se incluye cuando el limitador de peticiones detecta que este usuario se está acercando al límite (ver [Protección anti-spam / rate limiting](#protección-anti-spam--rate-limiting)), como aviso amistoso antes de bloquear de verdad. Un cliente viejo que ignore estos campos sigue funcionando exactamente igual que antes.

Además, el servidor actualiza el registro de "qué está sonando ahora" (`activeListeners`, usado también para saber si una reproducción es nueva) de forma síncrona, antes de cualquier operación de base de datos dentro del propio handler. Esto cierra la ventana en la que dos heartbeats casi simultáneos del mismo usuario podían leer el mismo estado desactualizado y contarse los dos como "nueva reproducción" (lo que antes duplicaba el contador de reproducciones de una canción y podía disparar el mismo logro dos veces). El cliente de PC, por su parte, ya no manda un heartbeat duplicado al cambiar de canción (antes lo hacía: uno explícito y otro desde el propio evento `play` del elemento de audio).

### Resumen de endpoints nuevos

Todos siguen el mismo esquema de autenticación que el resto de rutas de su prefijo (JWT Bearer para `/api` y `/pc`, cookie `web_token` para `/web`). El detalle completo de cada uno está en [API_DOCUMENTATION.md](./API_DOCUMENTATION.md).

| Método y ruta | Para qué sirve |
|---|---|
| `GET /api/achievements` | Catálogo completo de logros activos con el estado de desbloqueo y el progreso actual del usuario autenticado |
| `POST /api/achievements/:id/claim` | Reclama un logro `client_reported` |
| `GET /api/stats/me` | Compatibilidad: responde `403`; las estadísticas personales se muestran mediante Wrapped |
| `GET /pc/achievements` | Igual que `/api/achievements` pero para la app de PC |
| `POST /pc/achievements/:id/claim` | Igual que `/api/achievements/:id/claim` pero para PC |
| `GET /pc/stats/me` | Compatibilidad: responde `403`; las estadísticas personales se muestran mediante Wrapped |
| `GET /web/achievements` | Ver el catálogo completo (incluye logros inactivos), para el panel de admin |
| `POST /web/achievements` | Crear un logro nuevo (requiere `superadmin`) |
| `PUT /web/achievements/:id` | Editar un logro: icono, título, descripción, métrica, umbral, activo... (requiere `superadmin`) |
| `DELETE /web/achievements/:id` | Borrar un logro del catálogo (requiere `superadmin`) |
| `GET /web/users/:id/stats` | Estadísticas históricas y del año Wrapped actual, más progreso de logros; requiere `superadmin` |

Los logros se sincronizan en el servidor, PC y Android. Las métricas personales se usan para Wrapped y no se muestran a cuentas normales en ninguna plataforma; el panel superadmin conserva el total histórico y el dato del año actual.

---

## Protección anti-spam / rate limiting

Implementado en `servidor/lib/rateLimit.js`, aplicado en `server.js`. Hay un límite global por IP y límites específicos para las rutas de login, heartbeat, API móvil, API de PC y bot. Los contadores viven en memoria, sin consultas adicionales a MySQL por petición. La mayoría de los limitadores responden con `429` y `Retry-After`; el baneo progresivo está habilitado específicamente para el login web (`/web/login`), no para todas las APIs. Si el proceso se reinicia, los contadores y bloqueos temporales se limpian.

Cómo funciona:

1. Ventana fija por clave. Cada limitador cuenta peticiones en una ventana de tiempo (`windowMs`) para una "clave" (`keyFn`). Si se pasa de `max`, responde `429 Too Many Requests` con `Retry-After`.
2. Baneo progresivo en `/web/login`. Si una misma clave excede su límite en 6 ventanas distintas dentro de 10 minutos, se aplica un bloqueo de 30 minutos con `403 Forbidden`. Si reincide después de cumplir el bloqueo, el siguiente baneo dura el doble (60 min, 120 min...) hasta un tope de 12 horas. Este baneo no está activado en los demás limitadores.
3. La clave no siempre es la IP. Para `/api`, `/pc` y `/web` se intenta identificar al usuario decodificando su JWT (sin verificar firma, solo para repartir el contador de forma justa; la autenticación real la sigue haciendo el middleware de auth de siempre) y, si no hay token, se cae a IP. Para `/bot` se usa la cabecera `X-Bot-Key`. Así, varios usuarios detrás del mismo router no se penalizan entre ellos, y un usuario que también entra desde el móvil y el PC no agota su propio límite el doble de rápido de forma injusta, aunque sí comparte límite entre ambos si usa la misma cuenta en los dos a la vez, lo cual es razonable.

Límites configurados:

| Limitador | Ventana | Máximo | Aplica a |
|---|---|---|---|
| `globalIpLimiter` | 60 s | 400 | Todo el servidor (backstop por IP) |
| `loginLimiter` | 15 min | 15 | `/api/login`, `/pc/login` |
| `webLoginLimiter` | 15 min | 15 | `/web/login` (baneo progresivo tras infracciones repetidas) |
| `heartbeatLimiter` | 10 s | 60 | `/api/heartbeat`, `/api/latency`, `/pc/heartbeat`, `/pc/latency` |
| `apiLimiter` | 60 s | 180 | Resto de `/api/*` |
| `pcLimiter` | 60 s | 180 | Resto de `/pc/*` |
| `botLimiter` | 60 s | 240 | `/bot/*` |

El límite de heartbeat es deliberadamente generoso para no penalizar a quien cambia de canción o pausa/reanuda muy seguido, y es independiente del límite general de `/api`. Solo entra en juego si algo manda heartbeats de forma claramente anómala (varias peticiones por segundo de forma sostenida, típico de un bug de cliente o un ataque). Si en algún momento se notan falsos positivos con usuarios legítimos, los números están todos centralizados al principio de `servidor/lib/rateLimit.js` (`createRateLimiter({ windowMs, max, ... })`) y son fáciles de ajustar. El baneo progresivo y los contadores viven en memoria; reiniciar el servidor los limpia.

Aviso amistoso antes del límite: `heartbeatLimiter`, `apiLimiter` y `pcLimiter` tienen activado un aviso previo al 70-75% de su máximo. La petición se deja pasar con normalidad y la respuesta puede incluir `warning`; el aviso se envía como máximo una vez por ventana y clave. En la app de PC lo muestra `RateLimitWarningToast.jsx`. Al exceder el máximo, el limitador responde `429`; solo el limitador de login web aplica además el baneo progresivo descrito arriba.

---

## Seguridad

- Las contraseñas se hashean con SHA-256 y un salt fijo del código; no es un algoritmo de almacenamiento de contraseñas resistente como bcrypt/Argon2. La dependencia `bcrypt` no se usa en el middleware actual.
- Hay secretos JWT de desarrollo por defecto en el código. Define `JWT_SECRET`, `PC_JWT_SECRET` y `WEB_JWT_SECRET` con valores aleatorios y distintos antes de exponer el servidor; también configura credenciales MySQL explícitas.
- CORS refleja el origen entrante y permite credenciales. `web_token` se configura con `secure: false`; limita el acceso al servidor mediante HTTPS/proxy y revisa esa cookie antes de exponer el panel públicamente.
- La validación de uploads no es uniforme: audio valida extensión pero no limita tamaño; la portada subida al endpoint móvil no valida tipo/tamaño; las imágenes del panel aceptan PNG/JPG/JPEG/WEBP con máximo de 8 MiB.
- Las operaciones de modificación de biblioteca desde las rutas de usuario móvil/PC responden `403`; la gestión del catálogo corresponde al panel de administración. Algunas rutas web de lectura y actualización de versión solo exigen una cookie válida. Consulta los permisos por endpoint en [`API_DOCUMENTATION.md`](./API_DOCUMENTATION.md).
- Los límites y baneos de `rateLimit.js` se guardan en memoria y se reinician con el proceso; no sustituyen autorización ni validación de entradas.

---

## Sincronización de carpetas

`servidor/playlist/global/` es la única carpeta de audio que debe permanecer. En el primer arranque, las canciones de las subcarpetas heredadas se copian a `global/`, se verifican por SHA-256 y se eliminan del origen; si ya existe una copia idéntica, no se duplica. Las referencias de esas colecciones se actualizan para apuntar al catálogo global, por lo que conservan sus nombres y portadas y todavía se pueden vincular a cuentas desde administración. Las colecciones de carpeta ya no se muestran en las apps: el usuario crea playlists virtuales y agrega canciones encontradas con el buscador. Al vincular una colección heredada, se crea la playlist manual del usuario y se conserva la portada.

El servidor conserva `/Colection/` como alias de lectura para URLs antiguas. La carpeta reservada `global/` no se publica como playlist; las canciones se descubren desde la pantalla **Buscar** (título, artista o álbum) y las playlists propias guardan referencias a sus IDs. **Colecciones** muestra únicamente las playlists manuales e inteligentes del usuario. Si falta un archivo multimedia o un APK, responde 404 en lugar de devolver el HTML de la web como si el archivo existiera.

La sincronización manual de la biblioteca requiere una sesión de superadministrador en el panel web; no está permitida desde las cuentas de usuario.

---

## Canciones, portadas y playlists

### Subir canciones a la biblioteca

La biblioteca solo puede modificarse desde el panel de administración web. Las rutas de subida, edición, borrado y sincronización de catálogo de las cuentas normales responden `403`.

**1. Subida desde el panel de administración:**
```http
POST /web/admin/tasks/uploads
Content-Type: multipart/form-data
campo: audio  (archivo de audio)
```
Admite de 1 a 20 archivos por petición y requiere sesión web de superadministrador.

**2. Copiando el archivo directamente en el servidor:**
Pega el archivo de audio dentro de:
```text
servidor/playlist/global/
```
El watcher en tiempo real lo detecta. Las instalaciones antiguas que aún tengan `servidor/canciones/` migran sus archivos compatibles al iniciar: cada copia se valida por SHA-256 antes de eliminar el origen. También se consolidan las canciones de playlists físicas heredadas; cuando un nombre ya está ocupado, se genera uno alternativo sin sobrescribir archivos. Las canciones con contenido idéntico se deduplican por hash.
La biblioteca global conserva una sola copia de cada canción; las playlists de usuario almacenan únicamente IDs de canciones. La sincronización manual del catálogo queda reservada al administrador.
Para habilitar la importación de Spotify, completa `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` y `SPOTIFY_TOKEN_ENCRYPTION_KEY` en el `.env` del servidor, establece `SPOTIFY_ENABLED=true` y registra `SPOTIFY_REDIRECT_URI` en la app de Spotify. Los endpoints y el estado de configuración se describen en `API_DOCUMENTATION.md`.

> Los formatos de audio aceptados dependen de `AUDIO_EXTS` en `lib/config.js` (normalmente `.mp3`, `.wav`, `.flac`...).

### Editar título, artista y álbum de una canción

```http
PUT /api/songs/:id
Content-Type: application/json

{ "title": "Nuevo título", "artist": "Nuevo artista", "album": "Nuevo álbum" }
```
Cualquier campo que no envíes se queda tal cual estaba. En la app de PC esto se hace desde la biblioteca del panel de administración.

### Subir o cambiar la portada de una canción

Hay dos formas, según si es una canción suelta o un lote entero:

**A) Portada individual, subida manual (una canción a la vez):**
```http
POST /api/songs/:id/cover
Content-Type: multipart/form-data
campo: cover  (imagen)
```
El servidor convierte la imagen a WebP (máximo 1200 px por lado) y la guarda en `servidor/portadas/` con el nombre `Título - Artista.webp`. Así otras canciones con el mismo título y artista pueden reutilizar esa portada. Después actualiza el `coverUrl` de la canción. Requiere que `ffmpeg` esté instalado en el servidor. En la app de PC se hace desde el modal de edición de canción (icono de cámara) o desde la pantalla grande del reproductor.

**B) Carátulas en lote, dejándolas en `servidor/portadas/`:**

Si tienes muchas carátulas ya descargadas (por ejemplo, junto a las canciones al bajarlas de YouTube), puedes meterlas todas en:
```text
servidor/portadas/
```
y el servidor las empareja automáticamente con la canción correspondiente **por nombre de archivo**.

>  **Clave para que funcione:** el nombre del archivo de la portada debe coincidir con el nombre del archivo de audio (mismo nombre base, cambiando solo la extensión). Ejemplo:
> ```text
> playlist/global/ejemplo.mp3
> portadas/ejemplo.webp
> ```


Después de colocar las imágenes, llama a:
```http
POST /api/refresh-covers
```
(o `POST /pc/refresh-covers` desde la app de PC) para que relacione las carátulas nuevas con canciones que **ya existían** en la biblioteca. Las canciones que subas o sincronices **a partir de ahora** recogen su carátula sola si el nombre coincide, sin necesidad de este paso extra.

Las portadas subidas manualmente desde el panel de administración (playlists y canciones) también se convierten a WebP, con un máximo de 1200 px por lado; estas subidas requieren `ffmpeg`.

### Búsqueda automática de portadas para playlists heredadas

Al iniciar, el servidor sincroniza metadatos de playlists heredadas sin bloquear el arranque de la web. Las imágenes locales de esas carpetas siguen disponibles para convertirlas al vincular una colección. Las canciones consolidadas en `servidor/playlist/global/` no inician búsquedas externas de portadas automáticamente; el panel puede asignar una portada manualmente.

La resolución de una portada sigue este orden: imagen incrustada en el audio, archivo de portada local coincidente, miniatura de YouTube cuando hay un ID disponible, búsqueda en Deezer y, como alternativa, iTunes. La consulta intenta limpiar nombres de vídeo y separar artista/título; si no encuentra resultados, puede probar con el título solo. Las imágenes descargadas se guardan en `servidor/portadas/` para reutilizarlas. Se convierten a WebP si `ffmpeg` está disponible.

Las consultas se almacenan en `servidor/data/artwork-cache.json`, incluidas las búsquedas sin resultado, para evitar repetirlas. Las llamadas a cada proveedor se serializan, se limitan y aplican espera exponencial ante respuestas `429` respetando `Retry-After`; ante `403`, se pausa temporalmente ese proveedor. El comportamiento está implementado en `servidor/lib/covers.js` y `servidor/lib/coverFiles.js`. Para que la búsqueda identifique bien el tema, se recomienda nombrar los archivos como `Título - Artista.mp3` o incluir esos datos en sus etiquetas.

### Crear playlists

Hay dos tipos, y se crean de formas totalmente distintas:

**1. Playlists manuales** (privadas por defecto y ligadas a una cuenta):
```http
POST /api/playlists
Content-Type: application/json

{ "name": "Mi playlist", "songs": ["id1", "id2"], "coverColor": "#1DB954", "visibility": "private" }
```
En móvil, PC y TV se pueden crear, buscar canciones de la biblioteca para añadirlas y editar el orden/contenido. El propietario puede cambiar el nombre, privacidad, portada, compartir un enlace, gestionar colaboradores y borrar la playlist. Las portadas se convierten a WebP y se guardan en `servidor/portadas/portadas_playlist/`. Los colaboradores pueden tener permiso de lectura o edición; solo el propietario gestiona la configuración. El enlace normal crea una copia privada independiente por usuario; el enlace de invitación colaborativa añade a la cuenta a la playlist original y sincroniza los cambios editables entre clientes. Los enlaces compartidos intentan abrir directamente la app Android o YFitops PC; en Windows, el navegador puede pedir confirmación la primera vez y recordar el permiso.

Los favoritos, las playlists y el perfil son compartidos por cuenta entre las tres apps. `GET /api/history` y `GET /pc/history` exponen las 10 canciones reproducidas más recientemente. Los avatares se convierten a WebP y se guardan en `servidor/portadas/portadas_perfil/`.

El bot puede leer una playlist a través de su enlace compartido usando `GET /bot/playlists/shared/:token` y `X-Bot-Key`; los IDs se resuelven desde la biblioteca global.

**2. Playlists antiguas de carpeta** se conservan solo como origen de migración. Desde el panel de administración se elige el usuario y la visibilidad (`private` o `public`). El servidor guarda el nombre, las canciones que ya están en `global` y la portada convertida a WebP como una playlist manual de esa cuenta; solo después de confirmar el guardado retira la carpeta física. No crees carpetas nuevas para organizar música.

**3. Playlists inteligentes** se guardan por usuario y se recalculan con sus favoritos e historial al abrirlas. Se pueden combinar reglas de favoritos, reproducciones recientes, más reproducidas y no reproducidas recientemente; también se eligen límite y orden. Las condiciones se aplican conjuntamente (AND). Crear/editar/eliminar y consultar resultados se hace con `/api/smart-playlists` en Android y `/pc/smart-playlists` en PC. Las playlists manuales no cambian.

Sin conexión, las reglas no pueden recalcularse. El cliente puede reproducir la última instantánea que haya guardado, pero permanece congelada hasta reconectar.

Las rutas paginadas `/api/folderplaylists` y `/pc/folderplaylists` se mantienen temporalmente para las carpetas heredadas pendientes de conversión; al retirarlas, las apps usan las playlists manuales de la cuenta.

---

## Accesibilidad y listas grandes

Las listas de canciones deben mostrar filas virtualizadas/paginadas y pedir imágenes de portada de forma diferida, sin renderizar o descargar una playlist completa al abrirla. Los controles esenciales deben exponer etiquetas/roles de lector de pantalla, estados de reproducción, navegación por teclado o control remoto donde exista y un foco visible. Respeta las preferencias de tamaño de texto y contraste del sistema. La guía de endpoints y el estado de validación por plataforma están en [`API_DOCUMENTATION.md`](./API_DOCUMENTATION.md) y las notas de actualización.

---

## Estadísticas

El servidor registra automáticamente, a nivel **global**:

- Total de horas escuchadas
- Total de canciones reproducidas
- Latencia promedio de conexión
- Tiempo de procesamiento de subidas
- Escuchas diarias

Y, a nivel **por usuario** (ver [Logros y estadísticas por usuario](#logros-y-estadísticas-por-usuario) para el detalle completo):

- Horas totales y diarias de escucha
- Racha de días consecutivos escuchando música
- Canción más escuchada
- Playlist/colección más escuchada
- Progreso hacia cada uno de los 100 logros del catálogo

---

## Scripts disponibles

> **Importante:** Todos los comandos deben ejecutarse desde la carpeta de la aplicación correspondiente, **no desde la raíz del proyecto**.

# Servidor (`yfitops-server`)

| Script | Descripción |
| --- | --- |
| `npm start` | Inicia el servidor. |
| `npm run dev` | Inicia el servidor en modo desarrollo. |
| `npm run web:install` | Instala las dependencias del panel web. |
| `npm run web:dev` | Inicia el panel web en modo desarrollo. |
| `npm run web:build` | Genera la versión de producción del panel web. |

---

# Aplicación de escritorio (`yfitops-pc`)

| Script | Descripción |
| --- | --- |
| `npm start` | Compila la aplicación en modo desarrollo y la inicia con Electron. |
| `npm run watch` | Inicia la aplicación en modo desarrollo con recompilación automática (Webpack Watch). |
| `npm run build` | Genera la compilación de producción. |
| `npm run dist` | Genera el instalador de Windows (`.exe`). |
| `npm run dist:linux` | Genera el AppImage, su archivo `.AppImage.zsync` y el paquete `.deb` en `release/`. |
| `npm run dist:all` | Genera los instaladores para Windows y Linux. |

---

# Aplicación de Samsung TV (`yfitops-samsungtv`)

| Script | Descripción |
| --- | --- |
| `npm run build` | Compila el renderer (React) a `dist/`, dejando ahí un proyecto Tizen completo (junto a `config.xml` e `icon.png`). |

Empaquetado e instalación en la TV: no son scripts de `npm`, se hacen con la CLI de Tizen Studio (`tizen package`, `sdb connect`, `tizen install`) — ver la sección [App de Samsung TV (Tizen)](#app-de-samsung-tv-tizen).

---

# Aplicación móvil (`yfitops-android`)

| Script | Descripción |
| --- | --- |
| `npm start` | Inicia el proyecto con Expo (Metro Bundler). |
| `npm run android` | Compila e inicia la aplicación nativa en un emulador o dispositivo Android conectado. |
| `npm run ios` | Compila e inicia la aplicación en un simulador o dispositivo iOS conectado. |
| `npm run web` | Inicia la aplicación en modo web mediante Expo. |

---

## Solución de problemas

**El servidor no inicia**

```bash
npm install
npm start
# Comprueba que SERVER_PORT esté libre y que MySQL responda.
```

**Errores de autenticación**

- Verificar que el token no haya expirado.
- Comprueba que el JWT se haya solicitado al prefijo correcto: `/api` y `/pc` usan secretos distintos.
- En web, conserva la cookie `web_token` y envía credenciales (`credentials: 'include'`).
- Si login devuelve `401`, confirma que el usuario está en la tabla MySQL `users`, no solo en el archivo JSON legado.

**Las canciones no se sincronizan**

La sincronización de la biblioteca global solo está disponible en el panel web de administración.

**El audio falla solo en Wi-Fi residencial**

- Inspecciona la solicitud del archivo de audio (no la portada): estado HTTP, `Content-Type`, cabecera `Range` y respuesta `Content-Range`. Un rango aceptado debe devolver `206`; `416` suele indicar un rango/tamaño inválido.
- Compara la misma URL en Wi-Fi y datos móviles y revisa el proxy/router/CDN. Los logs `[REQUEST]` correlacionan `X-Request-Id`, estado y rangos para `/canciones/` y `/playlist/`.
- Una imagen cargada correctamente no confirma que la entrega de audio o las solicitudes parciales funcionen.

**No se desbloquean logros / no aparecen estadísticas**

- Comprueba que el servidor arrancó sin errores de MySQL (las tablas de logros/estadísticas se crean solas al arrancar, revisa los logs de `[MYSQL]`).
- Confirma que existen `stats` y su fila `id = 1`; la tabla principal de estadísticas no se crea al arrancar.
- Los logros se evalúan en el heartbeat solo cuando cambia de canción (`isPlaying: true` y `songId` distinto al anterior); si dejas la misma canción sonando en bucle, la mayoría de logros de "reproducciones" no avanzan hasta el siguiente cambio.
- El catálogo puede estar vacío si has desactivado logros desde `/web/achievements` sin querer — revisa `active` en la tabla `achievements`.
