async function sendSecurityRequest(serverUrl, token, path, options = {}) {
  const response = await fetch(`${serverUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

export function fetchSecuritySessions(serverUrl, token) {
  return sendSecurityRequest(serverUrl, token, '/api/security/sessions');
}

export function revokeSecuritySession(serverUrl, token, sessionId) {
  return sendSecurityRequest(serverUrl, token, `/api/security/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export function inspectQrRequest(serverUrl, token, request) {
  return sendSecurityRequest(serverUrl, token, '/api/security/qr/inspect', {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

export function decideQrRequest(serverUrl, token, decision, request) {
  return sendSecurityRequest(serverUrl, token, `/api/security/qr/${decision}`, {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

export function shareCurrentLocation(serverUrl, token, latitude, longitude) {
  return sendSecurityRequest(serverUrl, token, '/api/security/location', {
    method: 'PATCH',
    body: JSON.stringify({ latitude, longitude }),
  });
}

export function clearCurrentLocation(serverUrl, token) {
  return sendSecurityRequest(serverUrl, token, '/api/security/location', {
    method: 'DELETE',
  });
}
