import { SERVER_URL } from './api';
import { getPcDeviceName } from './deviceInfo';

export async function pcLoginWithStatus(username, password) {
  const deviceName = await getPcDeviceName();
  const response = await fetch(`${SERVER_URL}/pc/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, deviceType: 'pc', deviceName }),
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
