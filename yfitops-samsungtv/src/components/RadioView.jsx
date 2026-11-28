import React from 'react';
import useMusicStore from '../store/MusicStore';
import { useT } from '../i18n';
import { SERVER_URL } from '../api';

export default function RadioView() {
  const { currentSong, isPlaying, isRadioActive, radioLoading, radioError, startRadio, stopRadio } = useMusicStore();
  const t = useT();
  const cover = currentSong?.coverUrl ? `${SERVER_URL}${currentSong.coverUrl}` : null;

  return (
    <main style={styles.page} aria-labelledby="radio-title">
      <section style={styles.hero}>
        <div style={styles.disc} aria-hidden="true">♫</div>
        <div>
          <p style={styles.eyebrow}>{t('radio.eyebrow')}</p>
          <h1 id="radio-title" style={styles.title}>{t('radio.title')}</h1>
          <p style={styles.subtitle}>{t('radio.subtitle')}</p>
          <button
            type="button"
            style={{ ...styles.button, ...(isRadioActive ? styles.stopButton : {}) }}
            onClick={() => isRadioActive ? stopRadio() : void startRadio()}
            aria-pressed={isRadioActive}
          >
            {isRadioActive ? `■  ${t('radio.stop')}` : `▶  ${t('radio.start')}`}
          </button>
        </div>
      </section>
      <section style={styles.track} aria-live="polite">
        <div style={styles.cover}>
          {cover ? <img src={cover} alt="" style={styles.image} /> : <span aria-hidden="true">♫</span>}
        </div>
        <div style={styles.trackCopy}>
          <span style={styles.live}>{isRadioActive ? t('radio.live') : t('radio.ready')}</span>
          <strong style={styles.trackTitle}>{currentSong?.title || t('radio.noTrack')}</strong>
          {currentSong?.artist && <span style={styles.artist}>{currentSong.artist}</span>}
          {radioLoading && <span style={styles.artist}>{t('radio.loading')}</span>}
          {isRadioActive && isPlaying && <span style={styles.playing}>{t('radio.playing')} · ● ● ●</span>}
          {radioError && <span role="alert" style={styles.error}>{radioError}</span>}
        </div>
      </section>
      <p style={styles.footnote}>{t('radio.footnote')}</p>
    </main>
  );
}

const styles = {
  page: { height: '100%', overflowY: 'auto', padding: '42px 52px', color: 'var(--text)' },
  hero: { minHeight: 340, display: 'flex', alignItems: 'center', gap: 48, padding: '42px 56px', borderRadius: 28, border: '1px solid #ffffff18', background: 'radial-gradient(circle at 78% 45%, #1ed76036, transparent 32%), linear-gradient(125deg, #15271d, #101713 58%, #15271d)' },
  disc: { width: 190, height: 190, borderRadius: '50%', display: 'grid', placeItems: 'center', flexShrink: 0, border: '2px solid #1ed76080', background: 'radial-gradient(circle, #183d26, #0b130e)', color: '#1ed760', fontSize: 84, boxShadow: '0 0 70px #1ed76030' },
  eyebrow: { margin: '0 0 14px', color: '#1ed760', fontSize: 15, fontWeight: 800, letterSpacing: 4 },
  title: { margin: 0, fontSize: 62, letterSpacing: -2 },
  subtitle: { maxWidth: 560, color: 'var(--text-dim)', fontSize: 22, lineHeight: 1.5 },
  button: { minWidth: 220, padding: '17px 26px', border: 0, borderRadius: 999, background: '#1ed760', color: '#07130b', fontSize: 20, fontWeight: 800, cursor: 'pointer' },
  stopButton: { background: '#26332b', border: '1px solid #1ed76070', color: '#fff' },
  track: { display: 'flex', alignItems: 'center', gap: 20, marginTop: 24, padding: 20, border: '1px solid var(--border)', borderRadius: 20, background: 'var(--bg1)' },
  cover: { width: 88, height: 88, display: 'grid', placeItems: 'center', flexShrink: 0, overflow: 'hidden', borderRadius: 14, background: '#203c29', color: '#1ed760', fontSize: 40 },
  image: { width: '100%', height: '100%', objectFit: 'cover' },
  trackCopy: { display: 'flex', flexDirection: 'column', gap: 7, minWidth: 0 },
  live: { color: '#1ed760', fontSize: 13, fontWeight: 800, letterSpacing: 2 },
  trackTitle: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 23 },
  artist: { color: 'var(--text-dim)', fontSize: 17 },
  playing: { color: '#1ed760', fontSize: 14, fontWeight: 700 },
  error: { color: '#ff8585', fontSize: 16 },
  footnote: { marginTop: 18, color: 'var(--text-dim)', fontSize: 14 },
};
