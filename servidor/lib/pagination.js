export function parsePlaylistPageQuery(query) {
  const offsetText = query.offset ?? '0';
  const limitText = query.limit ?? '100';
  if (!/^\d+$/.test(String(offsetText)) || !/^\d+$/.test(String(limitText))) return null;
  const offset = Number(offsetText);
  const limit = Number(limitText);
  if (!Number.isSafeInteger(offset) || !Number.isInteger(limit) || limit < 1 || limit > 200) return null;
  return {
    offset,
    limit,
    search: typeof query.search === 'string' ? query.search.slice(0, 200) : '',
  };
}
