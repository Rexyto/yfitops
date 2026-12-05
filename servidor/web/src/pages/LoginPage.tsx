import { useState } from 'react';

export default function LoginPage({ onLogin, onMaintenance }: any) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [suspendedContact, setSuspendedContact] = useState<string | null>(null);
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/web/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.code === 'ACCOUNT_SUSPENDED') {
          setSuspendedContact(typeof data.contact === 'string' ? data.contact : '');
          return;
        }
        if (data.code === 'SERVICE_MAINTENANCE') {
          onMaintenance?.(data.maintenance);
          return;
        }
        throw new Error(data.error || 'Usuario o contraseña incorrectos');
      }

      const data = await res.json();
      if (data.mustChangePassword) {
        setTemporaryPassword(password);
        setPassword('');
        setMustChangePassword(true);
        return;
      }

      const meResponse = await fetch('/web/me', { credentials: 'include' });
      if (!meResponse.ok) {
        const meError = await meResponse.json().catch(() => ({}));
        if (meError.code === 'SERVICE_MAINTENANCE') {
          onMaintenance?.(meError.maintenance);
          return;
        }
        throw new Error('No se pudo validar la sesión');
      }
      const me = await meResponse.json();

      onLogin(me);
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Error de conexión con el servidor');
    } finally {
      setLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Las contraseñas nuevas no coinciden');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/web/password/change', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, currentPassword: temporaryPassword, newPassword, confirmPassword }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.code === 'SERVICE_MAINTENANCE') {
          onMaintenance?.(data.maintenance);
          return;
        }
        if (data.code === 'ACCOUNT_SUSPENDED') {
          setSuspendedContact(typeof data.contact === 'string' ? data.contact : '');
          return;
        }
        throw new Error(data.error || 'No se pudo cambiar la contraseña');
      }
      setTemporaryPassword('');
      const meResponse = await fetch('/web/me', { credentials: 'include' });
      if (!meResponse.ok) {
        const meError = await meResponse.json().catch(() => ({}));
        if (meError.code === 'SERVICE_MAINTENANCE') {
          onMaintenance?.(meError.maintenance);
          return;
        }
        throw new Error('No se pudo validar la sesión');
      }
      const me = await meResponse.json();
      onLogin(me);
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : 'No se pudo cambiar la contraseña');
    } finally {
      setLoading(false);
    }
  };

  if (suspendedContact !== null) {
    return <main className="service-blocked-screen" role="status">
      <h1>Has sido suspendido por un administrador. Por favor, contacta con:</h1>
      {suspendedContact && <p className="suspension-contact">{suspendedContact}</p>}
    </main>;
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo">
          <div className="login-logo-icon">
            <img src="/logo.png" alt="YFitops" />
          </div>
          <div className="login-title">YFitops</div>
          <div className="login-subtitle">
            {mustChangePassword ? 'Tu contraseña es temporal. Crea una nueva para continuar.' : 'Inicia sesión para continuar'}
          </div>
        </div>

          {mustChangePassword && <p className="page-subtitle">Entre 8 y 20 caracteres, sin espacios y con 3 tipos de caracteres.</p>}
          <form onSubmit={mustChangePassword ? handleChangePassword : handleLogin} className="login-form">
            {!mustChangePassword ? <>
              <input
                className="input"
                placeholder="Usuario"
                autoComplete="username"
                value={username}
                onChange={e => setUsername(e.target.value)}
                disabled={loading}
              />
              <input
                className="input"
                type={showPassword ? 'text' : 'password'}
                placeholder="Contraseña"
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={loading}
              />
            </> : <>
              <input className="input" type={showPassword ? 'text' : 'password'} placeholder="Nueva contraseña" autoComplete="new-password" minLength={8} maxLength={20} value={newPassword} onChange={e => setNewPassword(e.target.value)} disabled={loading} />
              <input className="input" type={showPassword ? 'text' : 'password'} placeholder="Confirmar contraseña" autoComplete="new-password" minLength={8} maxLength={20} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} disabled={loading} />
            </>}
            <button type="button" className="btn btn-secondary" onClick={() => setShowPassword(value => !value)}>
              {showPassword ? 'Ocultar contraseñas' : 'Mostrar contraseñas'}
            </button>

          {error && <div className="alert alert-error">{error}</div>}

          <button className="btn btn-primary" type="submit" disabled={loading}>
              {loading ? 'Procesando...' : mustChangePassword ? 'Guardar contraseña nueva' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
}
