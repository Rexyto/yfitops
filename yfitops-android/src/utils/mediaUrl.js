export function resolveMediaUrl(serverUrl, resourceUrl) {
  if (typeof resourceUrl !== 'string' || !resourceUrl.trim()) return null;
  const resolved = /^[a-z][a-z\d+.-]*:/i.test(resourceUrl)
    ? resourceUrl
    : `${serverUrl.replace(/\/+$/, '')}/${resourceUrl.replace(/^\/+/, '')}`;
  if (!/\.(mp3|m4a|wav|flac|ogg)(?:$|[?#])/i.test(resolved)) return resolved;
  try {
    const url = new URL(resolved);
    url.searchParams.set('yfitops_client', 'android');
    return url.toString();
  } catch {
    const separator = resolved.includes('?') ? '&' : '?';
    return `${resolved}${separator}yfitops_client=android`;
  }
}
