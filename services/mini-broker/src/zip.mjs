import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const MAX_BUNDLE_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_ASSETS_UNCOMPRESSED_BYTES = 512 * 1024; // 512 KB
export const MAX_BUNDLE_ENTRIES = 512;

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function sha256Hex(bufferOrString) {
  return crypto.createHash('sha256').update(bufferOrString).digest('hex');
}

export class ZipSecurityError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ZipSecurityError';
    this.code = code;
  }
}

export function validateArchiveEntryPath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    throw new ZipSecurityError('ZIP_INVALID_PATH', 'Archive contains an empty entry path');
  }
  if (rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new ZipSecurityError('ZIP_INVALID_PATH', `Unsafe path characters in "${rawPath}"`);
  }
  if (rawPath.startsWith('/') || /^[A-Za-z]:/.test(rawPath)) {
    throw new ZipSecurityError('ZIP_PATH_TRAVERSAL', `Absolute archive path forbidden: "${rawPath}"`);
  }
  const segments = rawPath.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.' || seg === '')) {
    throw new ZipSecurityError('ZIP_PATH_TRAVERSAL', `Path traversal or empty segment in "${rawPath}"`);
  }
  const isAllowed =
    rawPath === 'manifest.json' || rawPath.startsWith('build/') || rawPath.startsWith('assets/');
  if (!isAllowed) {
    throw new ZipSecurityError(
      'ZIP_UNALLOWED_ENTRY',
      `Entry "${rawPath}" is outside allowed manifest.json, build/, assets/ layout`,
    );
  }
  return rawPath;
}

/**
 * Deterministic PKZIP builder for `.qminiapp` bundles (Store/Deflate + CRC32).
 */
export function buildQminiappZip(entriesInput, options = {}) {
  const compress = options.compress ?? true;
  const normalizedEntries = Object.entries(entriesInput)
    .map(([name, value]) => {
      validateArchiveEntryPath(name);
      const data = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
      return [name, data];
    })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const [name, uncompressed] of normalizedEntries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(uncompressed);
    let method = 0;
    let payload = uncompressed;

    if (compress && uncompressed.length > 0) {
      const deflated = zlib.deflateRawSync(uncompressed);
      if (deflated.length < uncompressed.length) {
        method = 8;
        payload = deflated;
      }
    }

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(LOCAL_FILE_HEADER_SIG, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // deterministic date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len
    nameBuf.copy(localHeader, 30);

    localChunks.push(localHeader, payload);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(CENTRAL_DIR_HEADER_SIG, 0);
    centralHeader.writeUInt16LE(0x031e, 4); // version made by (Unix)
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file mode
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    centralChunks.push(centralHeader);
    offset += localHeader.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(normalizedEntries.length, 8);
  eocd.writeUInt16LE(normalizedEntries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}

function findEocdOffset(buf) {
  const minOffset = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Fail-closed PKZIP parser for `.qminiapp` archives.
 */
export function parseQminiappZip(zipBuffer, options = {}) {
  const maxTotalBytes = options.maxTotalBytes ?? MAX_BUNDLE_UNCOMPRESSED_BYTES;
  const maxAssetsBytes = options.maxAssetsBytes ?? MAX_ASSETS_UNCOMPRESSED_BYTES;
  const maxEntries = options.maxEntries ?? MAX_BUNDLE_ENTRIES;

  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw new ZipSecurityError('ZIP_CORRUPT', 'Bundle is not a valid ZIP archive');
  }
  if (zipBuffer.length > maxTotalBytes) {
    throw new ZipSecurityError('ZIP_TOO_LARGE', 'Compressed bundle exceeds 25 MB hard ceiling');
  }

  const eocdOffset = findEocdOffset(zipBuffer);
  if (eocdOffset === -1) {
    throw new ZipSecurityError('ZIP_CORRUPT', 'Missing ZIP End of Central Directory record');
  }

  const diskNum = zipBuffer.readUInt16LE(eocdOffset + 4);
  const cdDisk = zipBuffer.readUInt16LE(eocdOffset + 6);
  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (diskNum !== 0 || cdDisk !== 0) {
    throw new ZipSecurityError('ZIP_UNSUPPORTED', 'Multi-disk ZIP archives are forbidden');
  }
  if (totalEntries === 0 || totalEntries > maxEntries) {
    throw new ZipSecurityError('ZIP_ENTRY_LIMIT', `Archive entry count ${totalEntries} out of bounds`);
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new ZipSecurityError('ZIP_CORRUPT', 'Central directory bounds exceed archive');
  }

  const entries = new Map();
  let cursor = cdOffset;
  let totalUncompressedBytes = 0;
  let totalAssetsBytes = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > cdOffset + cdSize) {
      throw new ZipSecurityError('ZIP_CORRUPT', 'Truncated Central Directory entry');
    }
    if (zipBuffer.readUInt32LE(cursor) !== CENTRAL_DIR_HEADER_SIG) {
      throw new ZipSecurityError('ZIP_CORRUPT', 'Invalid Central Directory signature');
    }

    const flags = zipBuffer.readUInt16LE(cursor + 8);
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const expectedCrc = zipBuffer.readUInt32LE(cursor + 16);
    const compSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const externalAttrs = zipBuffer.readUInt32LE(cursor + 38);
    const localOffset = zipBuffer.readUInt32LE(cursor + 42);

    if (cursor + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      throw new ZipSecurityError('ZIP_CORRUPT', 'Central Directory record overflows bounds');
    }

    const rawName = zipBuffer.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    // Reject encrypted entries
    if ((flags & 0x0001) !== 0) {
      throw new ZipSecurityError('ZIP_ENCRYPTED', `Encrypted ZIP entries forbidden: "${rawName}"`);
    }

    // Reject POSIX symlinks (S_IFLNK = 0o120000)
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw new ZipSecurityError('ZIP_SYMLINK', `Symlink entry forbidden: "${rawName}"`);
    }

    // Skip explicit directory entries after checking path safety
    if (rawName.endsWith('/')) {
      validateArchiveEntryPath(`${rawName}placeholder`);
      continue;
    }

    const entryPath = validateArchiveEntryPath(rawName);
    if (entries.has(entryPath)) {
      throw new ZipSecurityError('ZIP_DUPLICATE_ENTRY', `Duplicate entry "${entryPath}"`);
    }

    totalUncompressedBytes += uncompSize;
    if (totalUncompressedBytes > maxTotalBytes) {
      throw new ZipSecurityError('ZIP_BOMB', 'Uncompressed bundle exceeds 25 MB ceiling');
    }
    if (entryPath.startsWith('assets/')) {
      totalAssetsBytes += uncompSize;
      if (totalAssetsBytes > maxAssetsBytes) {
        throw new ZipSecurityError('ZIP_ASSETS_TOO_LARGE', 'assets/ exceeds 512 KB ceiling');
      }
    }

    if (localOffset + 30 > cdOffset) {
      throw new ZipSecurityError('ZIP_CORRUPT', `Local header out of bounds for "${entryPath}"`);
    }
    if (zipBuffer.readUInt32LE(localOffset) !== LOCAL_FILE_HEADER_SIG) {
      throw new ZipSecurityError('ZIP_CORRUPT', `Invalid local header signature for "${entryPath}"`);
    }

    const localNameLen = zipBuffer.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;

    if (dataEnd > cdOffset) {
      throw new ZipSecurityError('ZIP_CORRUPT', `Compressed payload out of bounds for "${entryPath}"`);
    }

    const compressedSlice = zipBuffer.subarray(dataStart, dataEnd);
    let output;
    if (method === 0) {
      if (compSize !== uncompSize) {
        throw new ZipSecurityError('ZIP_CORRUPT', `Stored entry size mismatch for "${entryPath}"`);
      }
      output = Buffer.from(compressedSlice);
    } else if (method === 8) {
      const remainingBudget = maxTotalBytes - (totalUncompressedBytes - uncompSize);
      try {
        output = zlib.inflateRawSync(compressedSlice, {
          maxOutputLength: Math.min(uncompSize + 1, remainingBudget),
        });
      } catch (err) {
        throw new ZipSecurityError(
          'ZIP_BOMB_OR_CORRUPT',
          `Deflate decompression failed for "${entryPath}": ${err.message}`,
        );
      }
      if (output.length !== uncompSize) {
        throw new ZipSecurityError(
          'ZIP_BOMB',
          `Decompressed size mismatch for "${entryPath}" (declared ${uncompSize}, actual ${output.length})`,
        );
      }
    } else {
      throw new ZipSecurityError('ZIP_UNSUPPORTED_METHOD', `Unsupported ZIP method ${method}`);
    }

    const actualCrc = crc32(output);
    if (actualCrc !== expectedCrc) {
      throw new ZipSecurityError(
        'ZIP_CRC_MISMATCH',
        `CRC-32 mismatch for "${entryPath}" (expected ${expectedCrc}, got ${actualCrc})`,
      );
    }

    entries.set(entryPath, output);
  }

  const manifestBuffer = entries.get('manifest.json');
  if (!manifestBuffer) {
    throw new ZipSecurityError('ZIP_MISSING_MANIFEST', 'Bundle is missing required manifest.json');
  }

  const buildFiles = [...entries.entries()]
    .filter(([k]) => k.startsWith('build/'))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  if (buildFiles.length === 0) {
    throw new ZipSecurityError('ZIP_MISSING_BUILD', 'Bundle must contain at least one file under build/');
  }

  const buildTreeListing = buildFiles
    .map(([filePath, buf]) => `${filePath}\0${sha256Hex(buf)}`)
    .join('\n');

  return {
    entries,
    bundleSha256: sha256Hex(zipBuffer),
    manifestBuffer,
    manifestSha256: sha256Hex(manifestBuffer),
    buildTreeSha256: sha256Hex(buildTreeListing),
    totalUncompressedBytes,
    totalAssetsBytes,
  };
}
