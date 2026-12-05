import React, { useEffect, useRef, useState } from 'react';
import useMusicStore from '../store/MusicStore';
import { pcDownloadWrappedVideo, pcFetchWrapped, pcFetchWrappedVideoStatus, pcShareWrapped } from '../api';
import { useT } from '../i18n';

export default function WrappedVideoModal({ open, onClose, token, year }) {
  const [videoUrl, setVideoUrl] = useState('');
  const [error, setError] = useState('');
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [ended, setEnded] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [progress, setProgress] = useState(1);
  const [progressPhase, setProgressPhase] = useState('collecting');
  const cachedVideoRef = useRef({ key: '', url: '' });
  const videoRef = useRef(null);
  const t = useT();

  useEffect(() => {
    if (!open || !token) return undefined;
    let active = true;
    setSummary(null);
    setSummaryError('');
    pcFetchWrapped(token, year)
      .then(result => { if (active) setSummary(result); })
      .catch(reason => {
        if (active) setSummaryError(reason.message || 'No se pudieron cargar las estadísticas finales.');
      });
    return () => { active = false; };
  }, [open, token, year]);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    const cacheKey = JSON.stringify([token, year]);
    setVideoUrl('');
    setError('');
    setEnded(false);
    setActionBusy(false);
    setProgress(1);
    setProgressPhase('collecting');
    useMusicStore.getState().pauseSong();
    if (cachedVideoRef.current.key === cacheKey && cachedVideoRef.current.url) {
      setVideoUrl(cachedVideoRef.current.url);
      return () => { active = false; };
    }

    const controller = new AbortController();
    let downloadStarted = false;
    const updateProgress = async () => {
      try {
        const status = await pcFetchWrappedVideoStatus(token, year);
        if (!active || downloadStarted || status.phase === 'idle') return;
        setProgressPhase(status.phase === 'ready' ? 'downloading' : status.phase);
        setProgress(value => Math.max(value, status.phase === 'ready' ? 90 : status.progress));
      } catch (reason) {
        if (active) console.warn('[WRAPPED] No se pudo consultar el progreso del vídeo:', reason);
      }
    };
    updateProgress();
    const progressTimer = window.setInterval(updateProgress, 1500);
    pcDownloadWrappedVideo(token, year, percent => {
      downloadStarted = true;
      setProgressPhase('downloading');
      setProgress(value => Math.max(value, percent == null ? 90 : 90 + Math.floor(percent * 0.1)));
    }, controller.signal)
      .then(blob => {
        if (!active) return;
        const url = URL.createObjectURL(blob);
        if (cachedVideoRef.current.url) URL.revokeObjectURL(cachedVideoRef.current.url);
        cachedVideoRef.current = { key: cacheKey, url };
        setProgressPhase('ready');
        setProgress(100);
        setVideoUrl(url);
      })
      .catch(reason => {
        if (active && reason.name !== 'AbortError') setError(reason.message || 'No se pudo cargar el vídeo de Wrapped');
      });
    return () => {
      active = false;
      window.clearInterval(progressTimer);
      controller.abort();
    };
  }, [open, token, year]);

  useEffect(() => () => {
    if (cachedVideoRef.current.url) URL.revokeObjectURL(cachedVideoRef.current.url);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const share = async () => {
    setActionBusy(true);
    setError('');
    try {
      const { shareUrl } = await pcShareWrapped(token, year);
      if (navigator.share) {
        await navigator.share({ title: `YFitops Wrapped ${year}`, url: shareUrl, text: shareUrl });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        window.alert('Enlace de Wrapped copiado.');
      }
    } catch (reason) {
      if (reason.name !== 'AbortError') setError(reason.message || 'No se pudo compartir Wrapped.');
    } finally {
      setActionBusy(false);
    }
  };

  const downloadVideo = () => {
    if (!videoUrl) return;
    setActionBusy(true);
    setError('');
    try {
      const link = document.createElement('a');
      link.href = videoUrl;
      link.download = `YFitops-Wrapped-${year}.mp4`;
      link.click();
    } catch (reason) {
      setError(reason.message || 'No se pudo descargar el vídeo.');
    } finally {
      setActionBusy(false);
    }
  };

  const skipScene = direction => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    const sceneDuration = 4;
    const finalSceneIndex = 8;
    const currentScene = video.currentTime >= finalSceneIndex * sceneDuration
      ? finalSceneIndex
      : Math.floor(video.currentTime / sceneDuration);
    const targetScene = Math.max(0, Math.min(finalSceneIndex, currentScene + direction));
    video.currentTime = Math.min(targetScene * sceneDuration, Math.max(0, video.duration - 0.1));
    setEnded(false);
  };

  if (!open) return null;

  return (
    <div style={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="wrapped-video-title">
      <section style={styles.dialog}>
        <div style={styles.player}>
          {videoUrl
            ? <video ref={videoRef} src={videoUrl} autoPlay playsInline onEnded={() => setEnded(true)} style={styles.video} />
            : error
              ? <div role="alert" style={styles.message}>{error}</div>
              : <div role="status" aria-live="polite" style={styles.message}>
                <p style={styles.progressLabel}>{t(`wrapped.video.progress.${progressPhase}`)}</p>
                <div style={styles.progressTrack} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                  <span style={{ ...styles.progressFill, width: `${progress}%` }} />
                </div>
                <span>{progress}%</span>
              </div>}
          <button type="button" style={styles.close} onClick={onClose} aria-label={t('wrapped.video.close')}>×</button>
          {videoUrl && !ended && <>
            <button type="button" style={{ ...styles.sceneZone, left: 0 }} onClick={() => skipScene(-1)} aria-label="Escena anterior" />
            <button type="button" style={{ ...styles.sceneZone, right: 0 }} onClick={() => skipScene(1)} aria-label="Escena siguiente" />
          </>}
          {videoUrl && ended && <div style={styles.endOverlay}>
            <div style={styles.endProfile}>
              <div style={styles.avatar}>{summary?.username?.charAt(0)?.toUpperCase() || 'Y'}</div>
              <div style={styles.profileHeading}>
                <span style={styles.endEyebrow}>YFITOPS WRAPPED {year} · TU PERFIL</span>
                <strong style={styles.endUsername}>{summary?.username || (summaryError ? 'Tus estadísticas' : 'Cargando perfil…')}</strong>
              </div>
              {summary && <div style={styles.finalStats}>
                <div style={styles.finalStat}>
                  <strong style={styles.finalStatValue}>{Number(summary.totalMinutes || 0).toLocaleString('es-ES')}</strong><span>minutos</span>
                </div>
                <div style={styles.finalStat}>
                  <strong style={styles.finalStatValue}>{Number(summary.totalSongsPlayed || 0).toLocaleString('es-ES')}</strong><span>reproducciones</span>
                </div>
                <div style={styles.finalStatSong}>
                  <span>CANCIÓN TOP</span><strong title={summary.mostPlayedSong?.title}>{summary.mostPlayedSong?.title || 'Aún por descubrir'}</strong>
                </div>
              </div>}
              {summaryError && <span style={styles.summaryError}>{summaryError}</span>}
            </div>
            <div style={styles.endActions}>
              <button type="button" style={styles.secondary} disabled={actionBusy} onClick={share}>{actionBusy ? 'Preparando…' : 'Compartir'}</button>
              <button type="button" style={styles.primary} disabled={actionBusy} onClick={downloadVideo}>{actionBusy ? 'Preparando…' : 'Descargar'}</button>
            </div>
          </div>}
        </div>
        {error && <p role="alert" style={styles.actionError}>{error}</p>}
      </section>
    </div>
  );
}

const styles = {
  overlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 3000,
    display: 'flex',
    background: '#000',
  },
  dialog: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    height: '100%',
    minHeight: 0,
    padding: 0,
    color: '#f5f5f5',
    background: '#000',
  },
  close: {
    position: 'absolute',
    top: 18,
    left: 18,
    zIndex: 3,
    width: 40,
    height: 40,
    border: '1px solid #354239',
    borderRadius: 10,
    color: '#f5f5f5',
    background: '#171d19',
    fontSize: 25,
    cursor: 'pointer',
  },
  player: {
    position: 'relative',
    display: 'grid',
    flex: 1,
    minHeight: 0,
    placeItems: 'center',
    overflow: 'hidden',
    background: '#000',
  },
  video: { display: 'block', width: '100%', height: '100%', objectFit: 'contain' },
  message: { padding: 24, color: '#b5c3b9', textAlign: 'center', lineHeight: 1.6 },
  progressLabel: { margin: '0 0 16px' },
  progressTrack: { width: 'min(100%, 360px)', height: 10, margin: '0 auto 10px', overflow: 'hidden', borderRadius: 5, background: '#29342f' },
  progressFill: { display: 'block', height: '100%', borderRadius: 5, background: '#1ed760', transition: 'width 250ms ease' },
  sceneZone: { position: 'absolute', top: '18%', bottom: '24%', zIndex: 2, width: '18%', border: 0, background: 'transparent', cursor: 'pointer' },
  endOverlay: { position: 'absolute', right: 0, bottom: 0, left: 0, zIndex: 2, display: 'grid', gap: 14, padding: '22px 24px 24px', background: 'rgba(0,0,0,0.86)' },
  endProfile: { display: 'grid', gridTemplateColumns: '42px minmax(0, 1fr)', alignItems: 'center', gap: 10 },
  avatar: { width: 42, height: 42, display: 'grid', placeItems: 'center', borderRadius: '50%', color: '#07130b', background: '#1ed760', fontSize: 20, fontWeight: 900 },
  profileHeading: { minWidth: 0, display: 'grid', gap: 2 },
  endEyebrow: { color: '#9fe8bb', fontSize: 9, fontWeight: 900, letterSpacing: 1 },
  endUsername: { overflow: 'hidden', color: '#fff', fontSize: 17, textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  finalStats: { gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '1fr 1fr 1.5fr', gap: 8 },
  finalStat: { minWidth: 0, display: 'grid', gap: 2, padding: 9, borderRadius: 10, background: '#171d19' },
  finalStatSong: { minWidth: 0, display: 'grid', gap: 2, padding: 9, borderRadius: 10, background: '#171d19' },
  finalStatValue: { color: '#1ed760', fontSize: 18, fontWeight: 900 },
  summaryError: { gridColumn: '1 / -1', color: '#ffb4b4', fontSize: 11 },
  endActions: {
    display: 'flex',
    gap: 12,
  },
  secondary: { flex: 1, border: '1px solid #354239', borderRadius: 12, padding: '14px 18px', color: '#f5f5f5', background: '#171d19', fontWeight: 800, cursor: 'pointer' },
  primary: { flex: 1, border: 0, borderRadius: 12, padding: '14px 18px', color: '#07130b', background: '#1ed760', fontWeight: 900, cursor: 'pointer' },
  actionError: { position: 'absolute', right: 18, bottom: 88, left: 18, margin: 0, color: '#ff8b8b', textAlign: 'center' },
};
