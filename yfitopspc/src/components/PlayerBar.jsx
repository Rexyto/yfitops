import React from 'react';
import useMusicStore from '../store/MusicStore';
import { SERVER_URL } from '../api';
import PlayerModal from './PlayerModal';
import QueueView from './QueueView';
import { useState } from 'react';
import { useT } from '../i18n';

const VolumeIcon = ({ volume }) => {
  if (volume === 0) return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
      <line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>
    </svg>
  );
  if (volume < 0.5) return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
    </svg>
  );
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
    </svg>
  );
};

const QueueIcon = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#1ed760' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="8" y1="6" x2="21" y2="6"/>
    <line x1="8" y1="12" x2="21" y2="12"/>
    <line x1="8" y1="18" x2="21" y2="18"/>
    <line x1="3" y1="6" x2="3.01" y2="6"/>
    <line x1="3" y1="12" x2="3.01" y2="12"/>
    <line x1="3" y1="18" x2="3.01" y2="18"/>
  </svg>
);

export default function PlayerBar() {
  const {
    currentSong, isPlaying, position, duration,
    pauseSong, resumeSong, playNext, playPrevious,
    volume, setVolume, queue, remotePlayback, playbackControlError, requestRemotePlaybackControl, transferPlaybackHere,
  } = useMusicStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [controlError, setControlError] = useState('');
  const t = useT();

  if (remotePlayback) {
    const remoteSong = remotePlayback.song;
    const requestControl = action => {
      const request = action === 'transfer' ? transferPlaybackHere : requestRemotePlaybackControl;
      request(action === 'transfer' ? undefined : action).catch(error => setControlError(error.message));
    };
    return (
      <RemotePlaybackBar
        session={remotePlayback}
        song={remoteSong}
        onToggle={() => requestControl(remotePlayback.isPlaying ? 'pause' : 'play')}
        onPrevious={() => requestControl('previous')}
        onNext={() => requestControl('next')}
        onTransfer={() => requestControl('transfer')}
        error={controlError || playbackControlError}
        t={t}
      />
    );
  }
  if (!currentSong) return null;

  const progress = duration > 0 ? (position / duration) * 100 : 0;
  const cover = currentSong.coverUrl ? `${SERVER_URL}${currentSong.coverUrl}` : null;

  return (
    <>
      <div className="spotify-player-bar" style={styles.bar}>
        <div style={styles.progressTrack}>
          <div style={{ ...styles.progressFill, width: `${progress}%` }} />
        </div>

        <div style={styles.inner}>
          {/* Cover + info */}
          <div style={styles.left} onClick={() => setModalOpen(true)}>
            <div style={styles.coverWrap}>
              {cover
                ? <img src={cover} style={styles.cover} alt="" />
                : <div style={styles.coverEmpty}>♪</div>
              }
              {isPlaying && <div style={styles.playingRing} />}
            </div>
            <div style={styles.info}>
              <span style={styles.title}>{currentSong.title}</span>
              <span style={styles.artist}>{currentSong.artist}</span>
            </div>
            {isPlaying && (
              <div style={styles.equalizer}>
                <span className="eq-bar" style={{ animationDelay: '0s' }} />
                <span className="eq-bar" style={{ animationDelay: '0.25s' }} />
                <span className="eq-bar" style={{ animationDelay: '0.5s' }} />
              </div>
            )}
          </div>

          {/* Controls */}
          <div style={styles.controls}>
            <button className="player-control-button" style={styles.btn} onClick={playPrevious}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/></svg>
            </button>
            <button className="player-play-button" style={styles.playBtn} onClick={isPlaying ? pauseSong : resumeSong}>
              {isPlaying
                ? <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
                : <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
              }
            </button>
            <button className="player-control-button" style={styles.btn} onClick={playNext}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zm2.5-6 5.5 3.9V8.1L8.5 12zM16 6h2v12h-2z"/></svg>
            </button>
          </div>

          {/* Cola + Volumen */}
          <div style={styles.right}>
            <button
              style={{ ...styles.queueBtn, ...(queueOpen ? styles.queueBtnActive : {}) }}
              className="player-queue-button"
              onClick={() => setQueueOpen(v => !v)}
              title={t('player.queue')}
            >
              <QueueIcon active={queueOpen} />
              {queue.length > 0 && <span style={styles.queueBadge}>{queue.length}</span>}
            </button>

            <div style={styles.volWrap}>
              <button
                className="player-control-button"
                style={styles.volBtn}
                onClick={() => setVolume(volume === 0 ? 0.7 : 0)}
                title={t('player.mute')}
              >
                <VolumeIcon volume={volume} />
              </button>
              <div style={styles.volTrackWrap}>
                <div style={styles.volTrackBg} />
                <div style={{ ...styles.volTrackFill, width: `${volume * 100}%` }} />
                <input
                  type="range"
                  min={0} max={1} step={0.01}
                  value={volume}
                  onChange={e => setVolume(parseFloat(e.target.value))}
                  className="vol-range"
                />
              </div>
              <span style={styles.volPct}>{Math.round(volume * 100)}</span>
            </div>
          </div>
        </div>
      </div>

      {modalOpen && <PlayerModal onClose={() => setModalOpen(false)} />}
      {queueOpen && <QueueView onClose={() => setQueueOpen(false)} />}

      <style>{`
        @keyframes eq1 { 0%, 100% { height: 4px; } 50% { height: 14px; } }
        .eq-bar { display: inline-block; width: 3px; background: #1ed760; border-radius: 2px; animation: eq1 0.8s ease-in-out infinite; }
        .vol-range { -webkit-appearance: none; appearance: none; background: transparent; cursor: pointer; width: 100%; height: 4px; position: absolute; inset: 0; margin: 0; z-index: 2; }
        .vol-range::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: var(--text); box-shadow: 0 1px 4px rgba(0,0,0,0.5); transition: transform 0.15s, background 0.15s; }
        .vol-range:hover::-webkit-slider-thumb { transform: scale(1.3); background: #1ed760; }
        .vol-range::-webkit-slider-runnable-track { background: transparent; height: 4px; }
        .vol-range::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; background: var(--text); border: none; cursor: pointer; }
        .vol-range::-moz-range-track { background: transparent; height: 4px; }
      `}</style>
    </>
  );
}

function RemotePlaybackBar({ session, song, onToggle, onPrevious, onNext, onTransfer, error, t }) {
  const cover = song?.coverUrl ? `${SERVER_URL}${song.coverUrl}` : null;
  const device = session.deviceType === 'pc' ? t('player.device.pc') : t('player.device.mobile');
  return (
    <div className="remote-playback-bar" role="status">
      <div className="remote-playback-track">
        {cover ? <img src={cover} alt="" /> : <span aria-hidden="true">♫</span>}
        <div>
          <strong>{song?.title || t('player.remoteUnknownSong')}</strong>
          <small>{song?.artist || ''}</small>
        </div>
      </div>
      <span className="remote-playback-device">{t('player.playingOnDevice', device)}</span>
      <div className="remote-playback-actions">
        <button type="button" aria-label={t('player.previous')} title={t('player.previous')} onClick={onPrevious}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" /></svg>
        </button>
        <button type="button" onClick={onToggle}>{session.isPlaying ? t('player.pause') : t('player.play')}</button>
        <button type="button" aria-label={t('player.next')} title={t('player.next')} onClick={onNext}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 18l8.5-6L6 6v12zm2.5-6 5.5 3.9V8.1L8.5 12zM16 6h2v12h-2z" /></svg>
        </button>
        <button type="button" onClick={onTransfer}>{t('player.transferHere')}</button>
      </div>
      {error && <span className="remote-playback-error" role="alert">{error}</span>}
    </div>
  );
}

const styles = {
  bar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    background: 'linear-gradient(to top, var(--playerbar-grad-1) 0%, var(--playerbar-grad-2) 100%)',
    borderTop: '1px solid var(--border)',
    zIndex: 100,
  },
  progressTrack: { height: 2, background: 'var(--bg4)' },
  progressFill: {
    height: 2,
    background: 'linear-gradient(90deg, #1ed760, #17a349)',
    transition: 'width 0.5s linear',
    boxShadow: '0 0 8px rgba(30,215,96,0.4)',
  },
  inner: { display: 'flex', alignItems: 'center', padding: '10px 24px', gap: 16 },
  left: { display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, cursor: 'pointer' },
  coverWrap: { position: 'relative', flexShrink: 0 },
  cover: { width: 44, height: 44, borderRadius: 8, objectFit: 'cover', display: 'block' },
  coverEmpty: {
    width: 44, height: 44, borderRadius: 8,
    background: 'var(--bg3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    color: 'var(--text-faint)', fontSize: 18,
  },
  playingRing: {
    position: 'absolute', inset: -2, borderRadius: 10,
    border: '1.5px solid #1ed76060', pointerEvents: 'none',
  },
  info: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  title: { color: 'var(--text)', fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  artist: { color: 'var(--text-dim)', fontSize: 12 },
  equalizer: { display: 'flex', alignItems: 'flex-end', gap: 2, height: 16, marginLeft: 6, flexShrink: 0 },

  controls: { display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 },
  btn: {
    background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)',
    width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: '50%',
  },
  playBtn: {
    background: '#1ed760', border: 'none', cursor: 'pointer', color: '#000',
    width: 42, height: 42, display: 'flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: '50%', boxShadow: '0 0 16px rgba(30,215,96,0.3)',
  },

  right: { flex: 1, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10 },

  queueBtn: {
    position: 'relative', background: 'var(--bg3)', border: '1px solid var(--border-strong)',
    borderRadius: '50%', width: 36, height: 36, cursor: 'pointer',
    color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  queueBtnActive: { background: '#1ed76015', borderColor: '#1ed76050' },
  queueBadge: {
    position: 'absolute', top: -4, right: -4,
    background: '#1ed760', color: '#000', fontSize: 10, fontWeight: 800,
    borderRadius: 10, minWidth: 16, height: 16, padding: '0 4px',
    display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
  },

  volWrap: {
    display: 'flex', alignItems: 'center', gap: 8,
    background: 'var(--bg3)', border: '1px solid var(--border-strong)',
    borderRadius: 24, padding: '6px 14px',
  },
  volBtn: {
    background: 'none', border: 'none', cursor: 'pointer',
    color: 'var(--text-muted)', display: 'flex', alignItems: 'center', padding: 0, flexShrink: 0,
  },
  volTrackWrap: { position: 'relative', width: 90, height: 4, display: 'flex', alignItems: 'center' },
  volTrackBg: { position: 'absolute', inset: 0, background: 'var(--border-strong)', borderRadius: 2 },
  volTrackFill: { position: 'absolute', left: 0, top: 0, bottom: 0, background: '#1ed760', borderRadius: 2, pointerEvents: 'none', transition: 'width 0.05s' },
  volPct: { color: 'var(--text-dim)', fontSize: 11, fontWeight: 700, width: 24, textAlign: 'right', flexShrink: 0 },
};