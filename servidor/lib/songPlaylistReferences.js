export async function removeSongPlaylistReferences(connection, songId) {
  for (const { table, hasUpdatedAt } of [
    { table: 'playlists', hasUpdatedAt: false },
    { table: 'folder_playlists', hasUpdatedAt: true },
  ]) {
    const [rows] = await connection.execute(`SELECT id, songs FROM ${table}`);
    for (const row of rows) {
      const storedSongs = typeof row.songs === 'string' ? JSON.parse(row.songs || '[]') : row.songs;
      if (!Array.isArray(storedSongs)) {
        throw new Error(`La lista de canciones de ${table} ${row.id} no es válida.`);
      }
      const remainingSongs = storedSongs.filter(item => {
        const referenceId = item && typeof item === 'object' ? item.id ?? item.globalSongId : item;
        return String(referenceId) !== String(songId);
      });
      if (remainingSongs.length !== storedSongs.length) {
        await connection.execute(
          `UPDATE ${table} SET songs = ?${hasUpdatedAt ? ', updated_at = CURRENT_TIMESTAMP' : ''} WHERE id = ?`,
          [JSON.stringify(remainingSongs), row.id]
        );
      }
    }
  }
}
