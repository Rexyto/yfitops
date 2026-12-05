import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ debug: false, override: true, path: path.join(__dirname, '.env') });

const [
  { default: express },
  { default: cors },
  { default: cookieParser },
  { default: fs },
  { default: fsSync },
  { initUsers },
  { attachRoutes },
  { scanSongsOnStartup },
  { migrateLegacySongFiles },
  { syncPlaylistDir, watchCanciones, watchPlaylistDir },
  { initializeDatabase },
  { finalizeCompletedWrappedYears, cleanupExpiredWrappedYears, deleteExpiredWrappedPrecompilations, getUpcomingWrappedReleases },
  { removeExpiredPrecompiledWrappedVideos },
  { startAdminTask },
  { restoreFolderPlaylistsFromLegacyFile },
  { globalIpLimiter, loginLimiter, webLoginLimiter, heartbeatLimiter, apiLimiter, pcLimiter, botLimiter },
  { installRequestTracing, requestErrorHandler },
  { cleanupExpiredPerformanceMetrics, measureAudioDownload },
] = await Promise.all([
  import('express'),
  import('cors'),
  import('cookie-parser'),
  import('fs/promises'),
  import('fs'),
  import('./lib/auth.js'),
  import('./routes/index.js'),
  import('./lib/startup.js'),
  import('./lib/songMigration.js'),
  import('./lib/watchers.js'),
  import('./lib/mysql.js'),
  import('./lib/wrapped.js'),
  import('./lib/wrappedRoutes.js'),
  import('./lib/adminTasks.js'),
  import('./lib/storage.js'),
  import('./lib/rateLimit.js'),
  import('./lib/requestTracing.js'),
  import('./lib/performanceMetrics.js'),
]);

const configModule = await import(new URL('./lib/config.js', import.meta.url));
const { HOST, PORT, DIST_DIR, CANCIONES_DIR, PLAYLIST_DIR, PORTADAS_DIR, ROOT_DIR, DATA_DIR, AUDIO_EXTS, PUBLIC_WEB_URL } = configModule;

const app = express();

installRequestTracing(app);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(cookieParser());

// ── Protección anti-spam  ──────────────
// 1) Límite global por IP como backstop para todo el servidor excepto /web,
//    cuyas peticiones sólo se limitan durante el inicio de sesión.
// 2) Límites específicos por plataforma/ruta, más generosos en
//    heartbeat/latencia (se llaman muy seguido) y más estrictos
//    en login (fuerza bruta) y en bots.
app.use((req, res, next) => {
  if (req.path === '/web' || req.path.startsWith('/web/')) return next();
  return globalIpLimiter(req, res, next);
});
app.use('/api/login', loginLimiter);
app.use('/pc/login', loginLimiter);
app.use('/web/login', webLoginLimiter);
app.use('/api/heartbeat', heartbeatLimiter);
app.use('/api/latency', heartbeatLimiter);
app.use('/pc/heartbeat', heartbeatLimiter);
app.use('/pc/latency', heartbeatLimiter);
app.use('/api', apiLimiter);
app.use('/pc', pcLimiter);
app.use('/bot', botLimiter);

app.use('/canciones', measureAudioDownload, express.static(CANCIONES_DIR, { maxAge: '1h' }));
app.use('/playlist', measureAudioDownload, express.static(PLAYLIST_DIR, { maxAge: '1h' }));
app.use('/Colection', measureAudioDownload, express.static(PLAYLIST_DIR, { maxAge: '1h' }));
app.use('/downloads', express.static(path.join(ROOT_DIR, '..', 'versions'), {
  maxAge: '1h',
  index: false,
  dotfiles: 'deny',
}));
app.use('/portadas/wrapped-cache', (_req, res) => res.sendStatus(404));
app.get('/Colection/:filename', async (req, res, next) => {
  const { filename } = req.params;
  if (
    !filename
    || filename === '.'
    || filename === '..'
    || filename.includes('/')
    || filename.includes('\\')
    || !AUDIO_EXTS.includes(path.extname(filename).toLowerCase())
  ) {
    return res.status(404).json({ error: 'Archivo no encontrado' });
  }

  const folders = await fs.readdir(PLAYLIST_DIR, { withFileTypes: true });
  const matches = [];
  for (const folder of folders) {
    if (!folder.isDirectory() || folder.name === 'global') continue;
    const candidate = path.join(PLAYLIST_DIR, folder.name, filename);
    try {
      if ((await fs.stat(candidate)).isFile()) matches.push(candidate);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  if (matches.length > 1) {
    return res.status(409).json({ error: 'Nombre de canción ambiguo' });
  }
  if (matches.length === 1) return res.sendFile(matches[0]);
  return next();
});
app.use('/portadas', express.static(PORTADAS_DIR, { maxAge: '5m' }));
app.use(express.static(DIST_DIR));

app.get('/profile/:username', (req, res) => {
  res.type('html').send(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#101010">
  <title>Perfil de YFitops</title>
  <style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;background:#101010;color:#f5f5f5;font:16px system-ui,sans-serif;display:grid;place-items:center;padding:24px}
    main{width:min(100%,520px);padding:32px;background:#1a1a1a;border:1px solid #303030;border-radius:20px;text-align:center}
    img{width:112px;height:112px;border-radius:50%;object-fit:cover;background:#292929}h1{margin:18px 0 8px}p{color:#b4b4b4;line-height:1.55;white-space:pre-wrap}
    .stats{display:flex;justify-content:center;gap:12px;margin:24px 0}.stat{background:#242424;border-radius:12px;padding:14px;min-width:120px}.value{display:block;color:#1ed760;font-size:22px;font-weight:800}
    a{display:inline-block;margin-top:12px;color:#1ed760;text-decoration:none;font-weight:700}.error{color:#ff8585}
  </style>
</head>
<body>
  <main>
    <img id="avatar" alt="" hidden>
    <h1 id="name">Cargando perfil…</h1>
    <p id="bio"></p>
    <div id="stats" class="stats" hidden></div>
    <p id="error" class="error" hidden></p>
    <a id="appLink" hidden href="/">Abrir en YFitops</a>
    <a href="/">Abrir versión web</a>
  </main>
  <script>
    (async function(){
      const username=decodeURIComponent(location.pathname.split('/').filter(Boolean).pop()||'');
      if(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)){
        const appLink=document.getElementById('appLink');appLink.href='yfitops://profile/'+encodeURIComponent(username);appLink.hidden=false;
      }
      try{
        const response=await fetch('/api/public-profile/'+encodeURIComponent(username));
        if(!response.ok) throw new Error('Este perfil es privado o no existe.');
        const profile=await response.json();
        document.title='Perfil de '+profile.username+' · YFitops';
        document.getElementById('name').textContent=profile.username;
        document.getElementById('bio').textContent=profile.bio||'';
        if(profile.avatarUrl){const avatar=document.getElementById('avatar');avatar.src=new URL(profile.avatarUrl,location.origin).href;avatar.hidden=false;}
        if(profile.stats){
          const stats=document.getElementById('stats');
          const minutes=Math.floor((Number(profile.stats.totalListeningSeconds)||0)/60);
          const items=[['Canciones',Number(profile.stats.totalSongsPlayed)||0],['Minutos',minutes]];
          for(const [label,value] of items){const card=document.createElement('div');card.className='stat';const number=document.createElement('span');number.className='value';number.textContent=value.toLocaleString();const caption=document.createElement('span');caption.textContent=label;card.append(number,caption);stats.append(card);}
          stats.hidden=false;
        }
      }catch(error){
        document.getElementById('name').textContent='Perfil no disponible';
        const message=document.getElementById('error');message.textContent=error.message;message.hidden=false;
        document.getElementById('bio').hidden=true;
      }
    })();
  </script>
</body>
</html>`);
});

function sendSharedPlaylistPage(req, res, autoLaunch = true) {
  res.type('html').send(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#101010">
  <title>Playlist compartida · YFitops</title>
  <style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;background:#101010;color:#f5f5f5;font:16px system-ui,sans-serif;display:grid;place-items:center;padding:24px}
    main{width:min(100%,560px);padding:30px;background:#1a1a1a;border:1px solid #303030;border-radius:20px;text-align:center}
    img{width:190px;height:190px;object-fit:cover;border-radius:14px;background:#292929}h1{margin:20px 0 8px}p{color:#b4b4b4}
    .error{color:#ff8585}.coverPlaceholder{width:190px;height:190px;margin:auto;border-radius:14px;background:#262626;display:grid;place-items:center;color:#1ed760;font-size:72px}
    a{display:inline-block;margin-top:12px;padding:12px 18px;border-radius:999px;background:#1ed760;color:#07130b;font-weight:700;text-decoration:none}
  </style>
</head>
<body>
  <main>
    <div id="cover" class="coverPlaceholder">♫</div>
    <h1 id="name">Cargando playlist…</h1>
    <p id="count"></p>
    <p id="status"></p>
    <a id="login" hidden>Iniciar sesión para añadir a mi biblioteca</a>
    <p id="error" class="error" hidden></p>
  </main>
  <script>
    (async function(){
      const token=decodeURIComponent(location.pathname.split('/').filter(Boolean).pop()||'');
      if(${autoLaunch} && /^[a-f\\d]{64}$/i.test(token)){
        location.href='yfitops://playlist/'+encodeURIComponent(token);
      }
      try{
        const response=await fetch('/api/playlists/shared/'+encodeURIComponent(token));
        if(!response.ok) throw new Error('Este enlace no es válido o ha caducado.');
        const playlist=await response.json();
        document.title=playlist.name+' · YFitops';
        document.getElementById('name').textContent=playlist.name;
        const count=Array.isArray(playlist.songs)?playlist.songs.length:0;
        document.getElementById('count').textContent=count.toLocaleString()+(count===1?' canción':' canciones');
        if(playlist.coverUrl){
          const image=document.createElement('img');image.alt='';image.src=new URL(playlist.coverUrl,location.origin).href;
          const cover=document.getElementById('cover');cover.replaceWith(image);
        }
        const auth=await fetch('/web/me',{credentials:'include'});
        if(auth.ok){
          const imported=await fetch('/web/playlists/shared/'+encodeURIComponent(token)+'/import',{method:'POST',credentials:'include'});
          const result=await imported.json();
          if(!imported.ok) throw new Error(result.error||'No se pudo añadir la playlist.');
          document.getElementById('status').textContent=result.created?'Se ha añadido una copia independiente a tu cuenta.':'Esta playlist ya estaba añadida a tu cuenta.';
        }else{
          const login=document.getElementById('login');
          login.href='/login?continue='+encodeURIComponent(location.pathname+location.search);
          login.hidden=false;
        }
      }catch(error){
        document.getElementById('name').textContent='Playlist no disponible';
        const message=document.getElementById('error');message.textContent=error.message;message.hidden=false;
        document.getElementById('count').hidden=true;
      }
    })();
  </script>
</body>
</html>`);
}

app.get('/share/playlist/:token', (req, res) => {
  const token = req.params.token;
  if (/Android/i.test(req.get('user-agent') || '') && /^[a-f\d]{64}$/i.test(token)) {
    const fallbackUrl = `${PUBLIC_WEB_URL}/web-share/playlist/${encodeURIComponent(token)}`;
    const intentUrl = `intent://playlist/${encodeURIComponent(token)}#Intent;scheme=yfitops;package=com.musicapp;S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`;
    res.set('Cache-Control', 'no-store');
    res.vary('User-Agent');
    return res.redirect(302, intentUrl);
  }
  return sendSharedPlaylistPage(req, res);
});
app.get('/web-share/playlist/:token', (req, res) => sendSharedPlaylistPage(req, res, false));

function sendCollaboratorInvitePage(req, res, autoLaunch = true) {
  res.type('html').send(`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#101010"><title>Invitación colaborativa · YFitops</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#101010;color:#f5f5f5;font:16px system-ui,sans-serif;display:grid;place-items:center;padding:24px}main{width:min(100%,560px);padding:30px;background:#1a1a1a;border:1px solid #303030;border-radius:20px;text-align:center}p{color:#b4b4b4}a{display:inline-block;margin-top:12px;padding:12px 18px;border-radius:999px;background:#1ed760;color:#07130b;font-weight:700;text-decoration:none}.error{color:#ff8585}</style></head>
<body><main><h1 id="name">Cargando invitación…</h1><p id="details"></p><p id="status"></p><a id="login" hidden>Iniciar sesión para unirte</a><p id="error" class="error" hidden></p></main>
<script>(async function(){
 const token=decodeURIComponent(location.pathname.split('/').filter(Boolean).pop()||'');
 if(${autoLaunch} && /^[a-f\\d]{64}$/i.test(token)){location.href='yfitops://collaborator/'+encodeURIComponent(token);}
 try{
  const invite=await fetch('/api/playlists/collaborator-invites/'+encodeURIComponent(token));
  const info=await invite.json();if(!invite.ok)throw new Error(info.error||'Invitación no disponible.');
  document.title='Colaborar en '+info.playlistName+' · YFitops';
  document.getElementById('name').textContent=info.playlistName;
  document.getElementById('details').textContent='Invitación de '+info.ownerUsername+' · '+(info.permission==='edit'?'puedes editarla':'solo puedes verla');
  const auth=await fetch('/web/me',{credentials:'include'});
  if(auth.ok){
   const accepted=await fetch('/web/playlists/collaborator-invites/'+encodeURIComponent(token)+'/accept',{method:'POST',credentials:'include'});
   const result=await accepted.json();if(!accepted.ok)throw new Error(result.error||'No se pudo aceptar la invitación.');
   document.getElementById('status').textContent='La playlist sincronizada ya está disponible en tu cuenta.';
  }else{
   const login=document.getElementById('login');login.href='/login?continue='+encodeURIComponent(location.pathname+location.search);login.hidden=false;
  }
 }catch(error){document.getElementById('name').textContent='Invitación no disponible';const element=document.getElementById('error');element.textContent=error.message;element.hidden=false;}
})();</script></body></html>`);
}

app.get('/share/collaborator/:token', (req, res) => {
  const token = req.params.token;
  if (/Android/i.test(req.get('user-agent') || '') && /^[a-f\d]{64}$/i.test(token)) {
    const fallbackUrl = `${PUBLIC_WEB_URL}/web-share/collaborator/${encodeURIComponent(token)}`;
    const intentUrl = `intent://collaborator/${encodeURIComponent(token)}#Intent;scheme=yfitops;package=com.musicapp;S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`;
    res.set('Cache-Control', 'no-store');
    res.vary('User-Agent');
    return res.redirect(302, intentUrl);
  }
  return sendCollaboratorInvitePage(req, res);
});
app.get('/web-share/collaborator/:token', (req, res) => sendCollaboratorInvitePage(req, res, false));

attachRoutes(app);

app.all(['/canciones/*', '/playlist/*', '/Colection/*', '/downloads/*'], (req, res) => {
  res.status(404).json({ error: 'Archivo no encontrado' });
});
app.all(['/api/*', '/pc/*', '/web/*', '/bot/*'], (req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});
app.use(requestErrorHandler);

const distIndex = path.join(DIST_DIR, 'index.html');
const fallbackIndex = path.join(ROOT_DIR, 'index.html');

app.get('*', (req, res) => {
  if (fsSync.existsSync(distIndex)) {
    return res.sendFile(distIndex);
  }

  if (fsSync.existsSync(fallbackIndex)) {
    return res.sendFile(fallbackIndex);
  }

  res.status(404).send('Al parecer nos robaron la web xdddd.');
});

await fs.mkdir(CANCIONES_DIR, { recursive: true });
await fs.mkdir(PLAYLIST_DIR, { recursive: true });
await fs.mkdir(PORTADAS_DIR, { recursive: true });
await fs.mkdir(DATA_DIR, { recursive: true });
await migrateLegacySongFiles();

// Inicializar base de datos MySQL
await initializeDatabase();
async function cleanupExpiredWrappedData() {
  const expiredYears = await cleanupExpiredWrappedYears();
  for (const expired of expiredYears) {
    const removedVideos = await removeExpiredPrecompiledWrappedVideos(expired.videoFilenames);
    const removedReferences = await deleteExpiredWrappedPrecompilations(expired.year);
    console.log(`[WRAPPED] Año ${expired.year} caducado: estadísticas anuales y resúmenes eliminados; ${removedVideos} vídeos y ${removedReferences} referencias precompiladas eliminados.`);
  }
}
try {
  await cleanupExpiredWrappedData();
} catch (error) {
  console.error('[WRAPPED] No se pudieron limpiar datos caducados al iniciar:', error.message);
}
try {
  const finalized = await finalizeCompletedWrappedYears();
  if (finalized) console.log(`[WRAPPED] Resúmenes de años anteriores finalizados: ${finalized}`);
} catch (error) {
  console.error('[WRAPPED] No se pudieron finalizar los años anteriores al iniciar:', error.message);
}
const wrappedFinalization = setInterval(() => {
  finalizeCompletedWrappedYears().catch(error => {
    console.error('[WRAPPED] No se pudieron finalizar los años anteriores:', error.message);
  });
}, 24 * 60 * 60 * 1000);
wrappedFinalization.unref();
const wrappedExpiryCleanup = setInterval(() => {
  cleanupExpiredWrappedData().catch(error => {
    console.error('[WRAPPED] No se pudieron limpiar datos caducados:', error.message);
  });
}, 5 * 60 * 1000);
wrappedExpiryCleanup.unref();
try {
  await cleanupExpiredPerformanceMetrics();
} catch (error) {
  console.error('[METRICS] No se pudieron limpiar las muestras expiradas al iniciar:', error.message);
}
const performanceMetricsCleanup = setInterval(() => {
  cleanupExpiredPerformanceMetrics().catch(error => {
    console.error('[METRICS] No se pudieron limpiar las muestras expiradas:', error.message);
  });
}, 60 * 60 * 1000);
performanceMetricsCleanup.unref();

await initUsers();
try {
  await restoreFolderPlaylistsFromLegacyFile();
} catch (error) {
  console.error('[STARTUP] No se pudieron restaurar playlists anteriores:', error.message);
}

async function scheduleUpcomingWrappedPrecompiles() {
  try {
    const releases = await getUpcomingWrappedReleases();
    for (const release of releases) {
      const task = await startAdminTask('wrapped-precompile-all', {
        year: release.year,
        trigger: 'scheduled',
      });
      if (task) console.info(`[WRAPPED] Precompilación automática ${release.year} iniciada (tarea ${task.id}).`);
    }
  } catch (error) {
    console.error('[WRAPPED] No se pudieron comprobar las precompilaciones programadas:', error.message);
  }
}

await scheduleUpcomingWrappedPrecompiles();
const wrappedPrecompileScheduler = setInterval(() => {
  void scheduleUpcomingWrappedPrecompiles();
}, 60 * 1000);
wrappedPrecompileScheduler.unref();

process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] Unhandled Rejection:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('[FATAL] Uncaught Exception:', error);
  process.exit(1);
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Servidor en http://${HOST}:${PORT}`);
  console.log('Externo: https://yfitops.duckdns.org');
  console.log('[STARTUP] Web disponible; consolidando e indexando la biblioteca global');
  scanSongsOnStartup().catch(error => {
    console.error('[STARTUP] No se pudieron sincronizar las canciones:', error);
  }).finally(() => {
    watchCanciones().catch(error => {
      console.error('[STARTUP] No se pudo activar el vigilante de canciones:', error);
    });
    watchPlaylistDir().catch(error => {
      console.error('[STARTUP] No se pudo activar el vigilante de carpetas:', error);
    });
    syncPlaylistDir({ fetchMissingCovers: false }).catch(error => {
      console.error('[STARTUP] No se pudieron sincronizar las playlists de carpeta:', error);
    });
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[FATAL] El puerto ${PORT} ya está en uso. Cierra la otra instancia o cambia PORT en .env.`);
  } else {
    console.error('[FATAL] Error de servidor:', err);
  }
  process.exit(1);
});