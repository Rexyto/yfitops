import React from 'react';
import { shallow } from 'zustand/shallow';
import useMusicStore from '../store/MusicStore';
import { useT } from '../i18n';
import { SERVER_URL } from '../api';

export default function RadioView() {
  const { currentSong, isPlaying, isRadioActive, radioLoading, radioError, startRadio, stopRadio } = useMusicStore(
    state => ({
      currentSong: state.currentSong,
      isPlaying: state.isPlaying,
      isRadioActive: state.isRadioActive,
      radioLoading: state.radioLoading,
      radioError: state.radioError,
      startRadio: state.startRadio,
      stopRadio: state.stopRadio,
    }),
    shallow
  );
  const t = useT();
  const cover = currentSong?.coverUrl ? `${SERVER_URL}${currentSong.coverUrl}` : null;

  return (
    <section className="radio-page" aria-labelledby="radio-title">
      <div className="radio-hero">
        <div className="radio-orbit" aria-hidden="true"><span>♫</span></div>
        <div className="radio-copy">
          <p className="radio-eyebrow">{t('radio.eyebrow')}</p>
          <h1 id="radio-title">{t('radio.title')}</h1>
          <p>{t('radio.subtitle')}</p>
          <button
            type="button"
            className={`radio-toggle${isRadioActive ? ' is-active' : ''}`}
            onClick={() => isRadioActive ? stopRadio() : void startRadio()}
            aria-pressed={isRadioActive}
          >
            <span aria-hidden="true">{isRadioActive ? '■' : '▶'}</span>
            {isRadioActive ? t('radio.stop') : t('radio.start')}
          </button>
        </div>
      </div>

      <div className="radio-now-playing" aria-live="polite">
        <div className="radio-cover">
          {cover ? <img src={cover} alt="" /> : <span aria-hidden="true">♫</span>}
        </div>
        <div className="radio-track">
          <span className="radio-track-label">{isRadioActive ? t('radio.live') : t('radio.ready')}</span>
          {currentSong
            ? <><strong>{currentSong.title}</strong><span>{currentSong.artist}</span></>
            : <strong>{t('radio.noTrack')}</strong>}
          {radioLoading && <span className="radio-loading"><i />{t('radio.loading')}</span>}
          {isRadioActive && isPlaying && <span className="radio-wave" aria-label={t('radio.playing')}><i /><i /><i /><i /></span>}
          {radioError && <span className="radio-error" role="alert">{radioError}</span>}
        </div>
      </div>

      <p className="radio-footnote">{t('radio.footnote')}</p>
    </section>
  );
}
