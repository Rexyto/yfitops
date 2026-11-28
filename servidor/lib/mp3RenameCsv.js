export function parseSemicolonCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let afterQuote = false;

  const pushField = () => {
    row.push(field);
    field = '';
    afterQuote = false;
  };
  const pushRow = () => {
    pushField();
    if (row.some(value => value.length > 0)) rows.push(row);
    row = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        afterQuote = true;
      } else {
        field += character;
      }
      continue;
    }

    if (afterQuote && character !== ';' && character !== '\r' && character !== '\n') {
      throw new Error('El CSV contiene texto después de un campo entrecomillado.');
    }
    if (character === ';') {
      pushField();
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      pushRow();
    } else if (character === '"') {
      if (field.length > 0) throw new Error('El CSV contiene comillas en una posición no válida.');
      quoted = true;
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error('El CSV termina con un campo entrecomillado sin cerrar.');
  if (field.length > 0 || row.length > 0 || afterQuote) pushRow();
  return rows;
}

function validateMp3Filename(filename, rowNumber, column) {
  if (!filename || filename === '.' || filename === '..') {
    throw new Error(`Fila ${rowNumber}: el campo ${column} está vacío o no es válido.`);
  }
  if (filename.length > 255 || /[<>:"/\\|?*\u0000-\u001f]/.test(filename) || /[. ]$/.test(filename)) {
    throw new Error(`Fila ${rowNumber}: "${filename}" no es un nombre de archivo válido.`);
  }
  if (!filename.toLowerCase().endsWith('.mp3')) {
    throw new Error(`Fila ${rowNumber}: "${filename}" no termina en .mp3.`);
  }
  const baseName = filename.split('.')[0];
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(baseName)) {
    throw new Error(`Fila ${rowNumber}: "${filename}" usa un nombre reservado por Windows.`);
  }
}

export function parseMp3RenameCsv(buffer) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  } catch {
    throw new Error('El CSV debe estar codificado en UTF-8.');
  }

  const records = parseSemicolonCsv(text);
  if (records.length < 2) throw new Error('El CSV no contiene filas para procesar.');
  const header = records.shift().map(value => value.trim().toLowerCase());
  const genreAliasFormat = header.length === 2
    && header[0] === 'generoantiguo'
    && header[1] === 'generonuevo';
  const genreFormat = header.length === 5
    && header[0] === 'nombreantiguo'
    && header[1] === 'nombrenuevo'
    && header[2] === 'generoantiguo'
    && header[3] === 'generonuevo'
    && header[4] === 'eliminar';
  if (!genreFormat && !genreAliasFormat) {
    throw new Error('La primera fila debe ser "nombreantiguo;nombrenuevo;generoantiguo;generonuevo;eliminar" o "generoantiguo;generonuevo".');
  }
  if (records.length > 10000) throw new Error('El CSV supera el límite de 10.000 operaciones.');

  if (genreAliasFormat) {
    const mappings = new Map();
    records.forEach((record, index) => {
      const rowNumber = index + 2;
      if (record.length !== 2) {
        throw new Error(`Fila ${rowNumber}: se esperaban exactamente 2 columnas.`);
      }
      const [oldGenre, rawNewGenre] = record.map(value => value.trim());
      const newGenre = rawNewGenre;
      if (!oldGenre || !newGenre) {
        throw new Error(`Fila ${rowNumber}: indica el género antiguo y el nuevo.`);
      }
      if (oldGenre.length > 255 || newGenre.length > 255) {
        throw new Error(`Fila ${rowNumber}: el género no puede superar los 255 caracteres.`);
      }
      if (/[,;|]/.test(oldGenre)) {
        throw new Error(`Fila ${rowNumber}: el género antiguo debe ser una sola categoría, sin separadores.`);
      }
      if (/[,;|]/.test(newGenre)) {
        throw new Error(`Fila ${rowNumber}: el género nuevo debe ser una sola categoría, sin separadores.`);
      }
      const oldGenreKey = oldGenre.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase();
      const newGenreKey = newGenre.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleLowerCase();
      if (oldGenreKey === newGenreKey) {
        throw new Error(`Fila ${rowNumber}: el género antiguo y el nuevo son iguales.`);
      }
      const existing = mappings.get(oldGenreKey);
      if (existing && existing.genre !== newGenre) {
        throw new Error(`Fila ${rowNumber}: "${oldGenre}" tiene más de un género de destino.`);
      }
      if (!existing) mappings.set(oldGenreKey, { oldGenre, genre: newGenre, rowNumber });
    });
    if (!mappings.size) throw new Error('El CSV no contiene operaciones.');
    return {
      renames: [],
      deletions: [],
      genreUpdates: [],
      genreMappings: [...mappings.values()],
    };
  }

  const sources = new Set();
  const targets = new Set();
  const deletions = new Map();
  const changes = [];
  const genreUpdates = [];
  const genreSources = new Set();
  records.forEach((record, index) => {
    const rowNumber = index + 2;
    if (record.length !== header.length) {
      throw new Error(`Fila ${rowNumber}: se esperaban exactamente ${header.length} columnas.`);
    }

    const [original, nuevo, rawOldGenre, rawNewGenre, eliminar] = record;
    const oldGenre = rawOldGenre.trim();
    const newGenre = rawNewGenre.trim();
    if (oldGenre.length > 255 || newGenre.length > 255) {
      throw new Error(`Fila ${rowNumber}: el género no puede superar los 255 caracteres.`);
    }
    if (eliminar) {
      if (original || nuevo || oldGenre || newGenre) {
        throw new Error(`Fila ${rowNumber}: para eliminar, rellena solo la columna "eliminar".`);
      }
      validateMp3Filename(eliminar, rowNumber, 'eliminar');
      const deletionKey = eliminar.toLowerCase();
      if (deletions.has(deletionKey)) throw new Error(`Fila ${rowNumber}: el nombre "${eliminar}" está repetido en eliminar.`);
      deletions.set(deletionKey, eliminar);
      return;
    }
    if (!original) {
      if (nuevo || oldGenre || newGenre) {
        throw new Error(`Fila ${rowNumber}: indica el nombre antiguo para editar el nombre o el género.`);
      }
      return;
    }

    validateMp3Filename(original, rowNumber, 'nombreantiguo');
    const sourceKey = original.toLowerCase();
    if (nuevo) validateMp3Filename(nuevo, rowNumber, 'nombrenuevo');
    const hasGenreChange = oldGenre !== newGenre;
    if (nuevo && nuevo.toLowerCase() !== sourceKey) {
      const targetKey = nuevo.toLowerCase();
      if (sources.has(sourceKey)) throw new Error(`Fila ${rowNumber}: el nombre antiguo "${original}" está repetido.`);
      if (targets.has(targetKey)) throw new Error(`Fila ${rowNumber}: el nombre nuevo "${nuevo}" está repetido.`);
      sources.add(sourceKey);
      targets.add(targetKey);
      changes.push({
        original,
        nuevo,
        rowNumber,
        ...(hasGenreChange ? { expectedGenre: oldGenre || undefined, genre: newGenre } : {}),
      });
      return;
    }
    if (hasGenreChange) {
      if (genreSources.has(sourceKey)) throw new Error(`Fila ${rowNumber}: el género de "${original}" está repetido.`);
      genreSources.add(sourceKey);
      genreUpdates.push({
        filename: original,
        expectedGenre: oldGenre || undefined,
        genre: newGenre,
        rowNumber,
      });
    }
  });

  for (const filename of deletions.keys()) {
    if (sources.has(filename) || genreSources.has(filename)) {
      throw new Error(`El CSV intenta modificar y eliminar el mismo archivo "${deletions.get(filename)}".`);
    }
  }
  for (const filename of genreSources) {
    if (sources.has(filename) || targets.has(filename)) {
      throw new Error(`El CSV intenta renombrar y actualizar el género del mismo archivo "${filename}". Combina ambos cambios en una fila.`);
    }
  }

  if (changes.length + deletions.size + genreUpdates.length > 10000) {
    throw new Error('El CSV supera el límite de 10.000 operaciones.');
  }
  if (changes.length + deletions.size + genreUpdates.length === 0) throw new Error('El CSV no contiene operaciones.');

  const bySource = new Map(changes.map(change => [change.original.toLowerCase(), change]));
  const ordered = [];
  const visiting = new Set();
  const visited = new Set();
  const visit = change => {
    const key = change.original.toLowerCase();
    if (visited.has(key)) return;
    if (visiting.has(key)) throw new Error('El CSV contiene un ciclo de renombrados que no se puede procesar con seguridad.');
    visiting.add(key);
    const occupant = bySource.get(change.nuevo.toLowerCase());
    if (occupant && occupant !== change) visit(occupant);
    visiting.delete(key);
    visited.add(key);
    ordered.push(change);
  };
  changes.forEach(visit);
  return { renames: ordered, deletions: [...deletions.values()], genreUpdates, genreMappings: [] };
}
