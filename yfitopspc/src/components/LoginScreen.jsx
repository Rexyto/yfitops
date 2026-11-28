import React, { useState } from 'react';
import useMusicStore from '../store/MusicStore';
import { pcChangeTemporaryPassword, pcLogin } from '../api';
import { useT } from '../i18n';
import logo from '../../public/logo.png';

export default function LoginScreen() {
  const login = useMusicStore(s => s.login);
  const t = useT();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e) => {
    e?.preventDefault();
    if (!username.trim() || !password.trim()) { setError(t('login.errorEmpty')); return; }
    setLoading(true); setError('');
    try {
      const data = await pcLogin(username.trim(), password.trim());
      if (data.mustChangePassword) {
        setTemporaryPassword(password);
        setPassword('');
        setMustChangePassword(true);
        return;
      }
      await login(data.token, data.username);
    } catch (err) {
      setError(err.message || t('login.errorConnection'));
    } finally {
      setLoading(false);
    }
  };

  const handleChangePassword = async (e) => {
    e?.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) { setError(t('login.passwordMismatch')); return; }
    setLoading(true);
    try {
      const data = await pcChangeTemporaryPassword(
        username.trim(), temporaryPassword, newPassword, confirmPassword,
      );
      setTemporaryPassword('');
      await login(data.token, data.username);
    } catch (err) {
      setError(err.message || t('login.errorConnection'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <section className="login-hero">
          <div className="login-hero-glow" aria-hidden="true" />
          <div className="login-hero-brand">
            <img src={logo} alt="" />
            <span>YFitops</span>
          </div>
          <div className="login-hero-copy">
            <span className="login-kicker">{t('login.heroKicker')}</span>
            <h1>{t('login.heroTitle')}</h1>
            <p>{t('login.heroDescription')}</p>
          </div>
          <div className="login-waveform" aria-hidden="true">
            {[22, 38, 28, 54, 35, 66, 42, 24, 48, 31, 58, 36, 20].map((height, index) => (
              <span key={index} style={{ height: `${height}px`, animationDelay: `${index * 70}ms` }} />
            ))}
          </div>
          <span className="login-hero-footer">MÚSICA PARA CADA MOMENTO</span>
        </section>

        <section className="login-panel">
          <div className="login-panel-heading">
            <span className="login-eyebrow">{t('login.eyebrow')}</span>
            <h2>{mustChangePassword ? t('login.changePasswordTitle') : t('login.welcome')}</h2>
            <p>{mustChangePassword ? t('login.changePasswordHint') : t('login.welcomeHint')}</p>
          </div>

          {mustChangePassword && (
            <div className="login-notice" role="note">
              <span className="login-notice-icon" aria-hidden="true">!</span>
              <span>{t('login.mustChangePassword')} {t('login.passwordRules')}</span>
            </div>
          )}

          <form onSubmit={mustChangePassword ? handleChangePassword : handleLogin} className="login-form">
            {!mustChangePassword && <>
              <label className="login-field">
                <span>{t('login.username')}</span>
                <span className="login-input-wrap">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>
                  <input
                    type="text"
                    placeholder={t('login.username')}
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    autoComplete="username"
                    autoFocus
                  />
                </span>
              </label>

              <label className="login-field">
                <span>{t('login.password')}</span>
                <span className="login-input-wrap">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="10" width="15" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
                  <input
                    type={showPass ? 'text' : 'password'}
                    placeholder={t('login.password')}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="login-eye-button"
                    onClick={() => setShowPass(v => !v)}
                    aria-label={showPass ? t('login.hidePassword') : t('login.showPassword')}
                    title={showPass ? t('login.hidePassword') : t('login.showPassword')}
                  >
                    {showPass ? '◉' : '◎'}
                  </button>
                </span>
              </label>
            </>}

            {mustChangePassword && <>
              <label className="login-field">
                <span>{t('login.newPassword')}</span>
                <span className="login-input-wrap">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="10" width="15" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
                  <input
                    type={showPass ? 'text' : 'password'}
                    placeholder={t('login.newPassword')}
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    disabled={loading}
                  />
                </span>
              </label>
              <label className="login-field">
                <span>{t('login.confirmPassword')}</span>
                <span className="login-input-wrap">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.5" y="10" width="15" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
                  <input
                    type={showPass ? 'text' : 'password'}
                    placeholder={t('login.confirmPassword')}
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    disabled={loading}
                  />
                </span>
              </label>
              <button type="button" className="login-show-password" onClick={() => setShowPass(v => !v)}>
                {showPass ? t('login.hidePassword') : t('login.showPassword')}
              </button>
            </>}

            {error && <p className="login-error" role="alert">{error}</p>}

            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? t('login.signingIn') : mustChangePassword ? t('login.changePassword') : t('login.signIn')}
              {!loading && <span aria-hidden="true">→</span>}
            </button>
          </form>

          <p className="login-panel-footer">{t('login.footer')}</p>
        </section>
      </div>
    </div>
  );
}