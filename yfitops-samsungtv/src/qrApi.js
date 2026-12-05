import { SERVER_URL } from './api';

async function qrJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '');
  return data;
}

export async function createQrRequest(deviceType, deviceName, signal) {
  const response = await fetch(`${SERVER_URL}/auth/qr/requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceType, deviceName }),
    signal,
  });
  return qrJson(response);
}

export async function pollQrRequest(requestId, requestSecret, signal) {
  const response = await fetch(
    `${SERVER_URL}/auth/qr/requests/${encodeURIComponent(requestId)}?secret=${encodeURIComponent(requestSecret)}`,
    { signal },
  );
  return qrJson(response);
}
