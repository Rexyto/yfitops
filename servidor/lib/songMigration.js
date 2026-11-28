import fs from 'fs/promises';
import path from 'path';
import { createReadStream, constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { AUDIO_EXTS, CANCIONES_DIR, IMAGE_EXTS, PLAYLIST_DIR, ROOT_DIR } from './config.js';
import { mapConcurrent } from './async.js';

const LEGACY_SONGS_DIR = path.join(ROOT_DIR, 'canciones');
const MIGRATABLE_EXTS = new Set([...AUDIO_EXTS, ...IMAGE_EXTS]);
const HASH_READ_BUFFER_SIZE = 1024 * 1024;

async function hashFile(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath, { highWaterMark: HASH_READ_BUFFER_SIZE })) hash.update(chunk);
  return hash.digest('hex');
}

const FINGERPRINT_SAMPLE_SIZE = 4 * 1024;

async function fingerprintFile(filePath, size) {
  const file = await fs.open(filePath, 'r');
  try {
    const hash = createHash('sha256');
    hash.update(String(size));
    const firstLength = Math.min(FINGERPRINT_SAMPLE_SIZE, size);
    if (firstLength > 0) {
      const first = Buffer.alloc(firstLength);
      const { bytesRead } = await file.read(first, 0, firstLength, 0);
      if (bytesRead !== firstLength) throw new Error(`El archivo cambió durante la lectura: "${filePath}"`);
      hash.update(first);
    }

    const lastLength = Math.min(FINGERPRINT_SAMPLE_SIZE, Math.max(0, size - firstLength));
    if (lastLength > 0) {
      const last = Buffer.alloc(lastLength);
      const { bytesRead } = await file.read(last, 0, lastLength, size - lastLength);
      if (bytesRead !== lastLength) throw new Error(`El archivo cambió durante la lectura: "${filePath}"`);
      hash.update(last);
    }
    return `${size}:${hash.digest('hex')}`;
  } finally {
    await file.close();
  }
}

export async function migrateLegacySongFiles() {
  let entries;
  try {
    entries = await fs.readdir(LEGACY_SONGS_DIR, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }

  await fs.mkdir(CANCIONES_DIR, { recursive: true });
  let migrated = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !MIGRATABLE_EXTS.has(path.extname(entry.name).toLowerCase())) continue;

    const sourcePath = path.join(LEGACY_SONGS_DIR, entry.name);
    const targetPath = path.join(CANCIONES_DIR, entry.name);
    let targetExists = true;
    try {
      await fs.access(targetPath);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      targetExists = false;
    }

    if (targetExists) {
      if (await hashFile(sourcePath) !== await hashFile(targetPath)) {
        throw new Error(`Conflicto al migrar "${entry.name}": el archivo de destino ya existe con otro contenido`);
      }
      await fs.unlink(sourcePath);
      continue;
    }

    await fs.copyFile(sourcePath, targetPath, constants.COPYFILE_EXCL);
    if (await hashFile(sourcePath) !== await hashFile(targetPath)) {
      await fs.unlink(targetPath);
      throw new Error(`No se pudo verificar la copia de "${entry.name}"`);
    }
    await fs.unlink(sourcePath);
    migrated += 1;
  }

  try {
    await fs.rmdir(LEGACY_SONGS_DIR);
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error;
  }

  if (migrated > 0) console.log(`[STARTUP] Migrados ${migrated} archivos de canciones a playlist/global`);
  return migrated;
}

export async function migrateFolderSongsToGlobal(
  onFilesReady,
  { preserveFolders = new Set(), onProgress = null } = {}
) {
  const folders = await fs.readdir(PLAYLIST_DIR, { withFileTypes: true });
  const sourceEntries = [];
  for (const folder of folders) {
    if (!folder.isDirectory() || folder.name === 'global' || preserveFolders.has(folder.name)) continue;
    const folderPath = path.join(PLAYLIST_DIR, folder.name);
    const entries = await fs.readdir(folderPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !AUDIO_EXTS.includes(path.extname(entry.name).toLowerCase())) continue;
      sourceEntries.push({
        folderName: folder.name,
        filename: entry.name,
        sourcePath: path.join(folderPath, entry.name),
      });
    }
  }

  onProgress?.({ phase: 'dedup-enumerate', processed: 0, total: sourceEntries.length });
  let sourceFilesEnumerated = 0;
  const sourceFiles = await mapConcurrent(sourceEntries, 8, async entry => {
    const sourceFile = { ...entry, size: (await fs.stat(entry.sourcePath)).size };
    sourceFilesEnumerated += 1;
    onProgress?.({
      phase: 'dedup-enumerate',
      processed: sourceFilesEnumerated,
      total: sourceEntries.length,
    });
    return sourceFile;
  });
  if (sourceFiles.length === 0) {
    onProgress?.({ phase: 'dedup-global', processed: 0, total: 0 });
    return { migrated: 0, duplicatesRemoved: 0, duplicatesPreserved: 0, mappings: [] };
  }

  const globalEntries = await fs.readdir(CANCIONES_DIR, { withFileTypes: true });
  const globalAudioEntries = globalEntries.filter(entry =>
    entry.isFile() && AUDIO_EXTS.includes(path.extname(entry.name).toLowerCase())
  );
  onProgress?.({ phase: 'dedup-index-global', processed: 0, total: globalAudioEntries.length });
  let globalFilesEnumerated = 0;
  const globalInfos = await mapConcurrent(
    globalAudioEntries,
    8,
    async (entry, index) => {
      const globalInfo = {
        filename: entry.name,
        size: (await fs.stat(path.join(CANCIONES_DIR, entry.name))).size,
        index,
      };
      globalFilesEnumerated += 1;
      onProgress?.({
        phase: 'dedup-index-global',
        processed: globalFilesEnumerated,
        total: globalAudioEntries.length,
      });
      return globalInfo;
    }
  );
  const sourceSizeCounts = new Map();
  for (const source of sourceFiles) {
    sourceSizeCounts.set(source.size, (sourceSizeCounts.get(source.size) || 0) + 1);
  }
  const globalCandidates = globalInfos.filter(info => sourceSizeCounts.has(info.size));
  const globalQuickIndex = new Map();
  onProgress?.({ phase: 'dedup-global', processed: 0, total: globalCandidates.length });
  let globalFingerprintsProcessed = 0;
  await mapConcurrent(globalCandidates, 16, async info => {
    const fingerprint = await fingerprintFile(path.join(CANCIONES_DIR, info.filename), info.size);
    const matches = globalQuickIndex.get(fingerprint) || [];
    matches.push(info);
    globalQuickIndex.set(fingerprint, matches);
    globalFingerprintsProcessed += 1;
    onProgress?.({
      phase: 'dedup-global',
      processed: globalFingerprintsProcessed,
      total: globalCandidates.length,
    });
  });
  for (const matches of globalQuickIndex.values()) matches.sort((a, b) => a.index - b.index);

  const globalCandidateSizes = new Set(globalCandidates.map(info => info.size));
  const sourceFilesToFingerprint = sourceFiles.filter(source =>
    globalCandidateSizes.has(source.size) || sourceSizeCounts.get(source.size) > 1
  );
  const sourceFingerprints = new Map();
  const sourceFingerprintCounts = new Map();
  onProgress?.({ phase: 'dedup-source-hash', processed: 0, total: sourceFilesToFingerprint.length });
  let sourceFingerprintsProcessed = 0;
  await mapConcurrent(sourceFilesToFingerprint, 16, async source => {
    const fingerprint = await fingerprintFile(source.sourcePath, source.size);
    sourceFingerprints.set(source.sourcePath, fingerprint);
    sourceFingerprintCounts.set(fingerprint, (sourceFingerprintCounts.get(fingerprint) || 0) + 1);
    sourceFingerprintsProcessed += 1;
    onProgress?.({
      phase: 'dedup-source-hash',
      processed: sourceFingerprintsProcessed,
      total: sourceFilesToFingerprint.length,
    });
  });

  const globalNames = new Set(globalEntries.filter(entry => entry.isFile()).map(entry => entry.name));
  const sourceFilesToVerify = new Map();
  const globalFilesToVerify = new Map();
  for (const source of sourceFiles) {
    const fingerprint = sourceFingerprints.get(source.sourcePath);
    const candidates = fingerprint ? globalQuickIndex.get(fingerprint) || [] : [];
    if (
      candidates.length > 0
      || (fingerprint && sourceFingerprintCounts.get(fingerprint) > 1)
      || globalNames.has(source.filename)
    ) {
      sourceFilesToVerify.set(source.sourcePath, source);
    }
    for (const candidate of candidates) globalFilesToVerify.set(candidate.filename, candidate);
  }

  const sourceHashes = new Map();
  const globalHashes = new Map();
  const filesToVerify = [
    ...[...sourceFilesToVerify.values()].map(file => ({ type: 'source', file })),
    ...[...globalFilesToVerify.values()].map(file => ({ type: 'global', file })),
  ];
  onProgress?.({ phase: 'dedup-verify', processed: 0, total: filesToVerify.length });
  let filesVerified = 0;
  await mapConcurrent(filesToVerify, 16, async item => {
    const filePath = item.type === 'source'
      ? item.file.sourcePath
      : path.join(CANCIONES_DIR, item.file.filename);
    const hash = await hashFile(filePath);
    if (item.type === 'source') sourceHashes.set(item.file.sourcePath, hash);
    else globalHashes.set(item.file.filename, hash);
    filesVerified += 1;
    onProgress?.({
      phase: 'dedup-verify',
      processed: filesVerified,
      total: filesToVerify.length,
    });
  });

  const mappings = [];
  const copyPlans = [];
  let migrated = 0;
  let duplicatesRemoved = 0;
  let sourceFilesProcessed = 0;
  const sourceContentTargets = new Map();
  onProgress?.({ phase: 'dedup-source-map', processed: 0, total: sourceFiles.length });
  for (const source of sourceFiles) {
    let hash = sourceHashes.get(source.sourcePath) || null;
    const fingerprint = sourceFingerprints.get(source.sourcePath);
    const candidates = fingerprint ? globalQuickIndex.get(fingerprint) || [] : [];
    let targetName = hash
      ? candidates.find(candidate => globalHashes.get(candidate.filename) === hash)?.filename || null
      : null;
    if (!targetName && hash) targetName = sourceContentTargets.get(`${source.size}:${hash}`) || null;
    if (targetName) {
      duplicatesRemoved += 1;
    } else {
      const parsed = path.parse(source.filename);
      targetName = source.filename;
      let targetPath = path.join(CANCIONES_DIR, targetName);
      if (globalNames.has(targetName)) {
        hash ||= await hashFile(source.sourcePath);
        let suffix = 0;
        do {
          targetName = `${parsed.name}-${hash.slice(0, 12)}${suffix > 0 ? `-${suffix}` : ''}${parsed.ext}`;
          targetPath = path.join(CANCIONES_DIR, targetName);
          suffix += 1;
        } while (globalNames.has(targetName));
      }

      globalNames.add(targetName);
      if (hash) sourceContentTargets.set(`${source.size}:${hash}`, targetName);
      copyPlans.push({ sourcePath: source.sourcePath, targetPath, filename: source.filename, folderName: source.folderName, size: source.size });
      migrated += 1;
    }

    mappings.push({ folderName: source.folderName, sourceFilename: source.filename, targetFilename: targetName });
    sourceFilesProcessed += 1;
    onProgress?.({
      phase: 'dedup-source-map',
      processed: sourceFilesProcessed,
      total: sourceFiles.length,
    });
  }

  onProgress?.({ phase: 'dedup-copy', processed: 0, total: copyPlans.length });
  let copiedFiles = 0;
  await mapConcurrent(copyPlans, 8, async plan => {
    await fs.copyFile(plan.sourcePath, plan.targetPath, constants.COPYFILE_EXCL);
    const copiedStat = await fs.stat(plan.targetPath);
    if (copiedStat.size !== plan.size) {
      await fs.unlink(plan.targetPath);
      throw new Error(`No se pudo verificar la copia de "${plan.filename}" desde "${plan.folderName}"`);
    }
    copiedFiles += 1;
    onProgress?.({ phase: 'dedup-copy', processed: copiedFiles, total: copyPlans.length });
  });

  await onFilesReady?.(mappings);
  const sourcePathsToRemove = mappings
    .filter(mapping => !preserveFolders.has(mapping.folderName))
    .map(mapping => path.join(PLAYLIST_DIR, mapping.folderName, mapping.sourceFilename));
  onProgress?.({ phase: 'dedup-cleanup', processed: 0, total: sourcePathsToRemove.length });
  let removedFiles = 0;
  await mapConcurrent(sourcePathsToRemove, 16, async sourcePath => {
    await fs.unlink(sourcePath);
    removedFiles += 1;
    onProgress?.({
      phase: 'dedup-cleanup',
      processed: removedFiles,
      total: sourcePathsToRemove.length,
    });
  });

  if (migrated > 0 || duplicatesRemoved > 0) {
    console.log(`[STARTUP] Biblioteca consolidada: ${migrated} añadidas a global, ${duplicatesRemoved} duplicadas verificadas`);
  }
  return { migrated, duplicatesRemoved, duplicatesPreserved: 0, mappings };
}
