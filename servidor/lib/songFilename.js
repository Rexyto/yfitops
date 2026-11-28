import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';

function cleanFilenamePart(value) {
  return String(value || '')
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
}

function truncateUtf8(value, maxBytes) {
  let result = value;
  while (Buffer.byteLength(result, 'utf8') > maxBytes) {
    result = Array.from(result).slice(0, -1).join('');
  }
  return result;
}

export function buildMp3Filename({ artist, title }, fallbackFilename) {
  const parts = [cleanFilenamePart(artist), cleanFilenamePart(title)].filter(Boolean);
  let baseName = parts.join(' - ') || cleanFilenamePart(path.basename(fallbackFilename, path.extname(fallbackFilename)));
  if (!baseName) baseName = 'audio';
  baseName = truncateUtf8(baseName, 220);
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(baseName)) baseName = `_${baseName}`;
  return `${baseName}.mp3`;
}

export async function renameFileToUniqueName(sourcePath, preferredFilename) {
  const directory = path.dirname(sourcePath);
  const extension = path.extname(preferredFilename);
  const baseName = path.basename(preferredFilename, extension);

  for (let suffix = 1; suffix <= 10000; suffix += 1) {
    const filename = suffix === 1
      ? preferredFilename
      : `${baseName} (${suffix})${extension}`;
    const destinationPath = path.join(directory, filename);
    try {
      await fs.link(sourcePath, destinationPath);
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }

    try {
      await fs.unlink(sourcePath);
    } catch (error) {
      try {
        await fs.unlink(destinationPath);
      } catch (cleanupError) {
        throw new Error(`Could not clean up the reserved MP3 filename: ${cleanupError.message}`, { cause: error });
      }
      throw error;
    }

    return { filename, path: destinationPath };
  }

  throw new Error('Could not find an available MP3 filename after 10000 attempts');
}

export async function renameFileExactly(sourcePath, destinationPath) {
  if (process.platform === 'win32' && sourcePath.toLowerCase() === destinationPath.toLowerCase()) {
    const temporaryPath = path.join(path.dirname(sourcePath), `.__yfitops_rename_${crypto.randomUUID()}.tmp`);
    await fs.rename(sourcePath, temporaryPath);
    try {
      await fs.rename(temporaryPath, destinationPath);
    } catch (error) {
      try {
        await fs.rename(temporaryPath, sourcePath);
      } catch (restoreError) {
        throw new Error(`Could not restore the source filename: ${restoreError.message}`, { cause: error });
      }
      throw error;
    }
    return;
  }

  await fs.link(sourcePath, destinationPath);
  try {
    await fs.unlink(sourcePath);
  } catch (error) {
    try {
      await fs.unlink(destinationPath);
    } catch (cleanupError) {
      throw new Error(`Could not clean up the destination filename: ${cleanupError.message}`, { cause: error });
    }
    throw error;
  }
}
