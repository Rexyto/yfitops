import { SERVER_URL } from './api';

export async function pcLoginWithStatus(username, password) {
  const response = await fetch(`${SERVER_URL}/pc/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, deviceType: 'tv', deviceName: 'Samsung TV' }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || data.maintenance?.reason || 'Credenciales incorrectas');
    error.code = data.code;
    error.contact = data.contact;
    error.maintenance = data.maintenance;
    throw error;
  }
  return {
    token: data.token || data.accessToken || data.access_token || data.authToken || data.auth_token,
    username: data.username || data.user || data.name || '',
    ...data,
  };
}
