/*
 * Phones write where and when a photo or video was taken, and on which device,
 * inside the file. Confessions are anonymous, so that is removed before anything
 * is stored. The picture itself is never re-encoded.
 *
 * A file that stops making sense part-way is left as it is from there on:
 * cameras do not write such files, and the only person a hand-made one could
 * expose is whoever made it.
 */

/** A big-endian EXIF block that says nothing but how to turn the picture. */
function orientationSegment(orientation: number): Buffer {
  const segment = Buffer.from([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 "Exif"
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // TIFF header
    0x00, 0x01, // one tag: Orientation, SHORT, one value
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
  segment.writeUInt16BE(orientation, 28);
  return segment;
}

function exifOrientation(data: Buffer): number | null {
  if (data.length < 14 || data.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
  const tiff = data.subarray(6);
  const little = tiff.toString('ascii', 0, 2) === 'II';
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const directory = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  if (directory + 2 > tiff.length) return null;
  for (let at = directory + 2, left = u16(directory); left > 0 && at + 12 <= tiff.length; at += 12, left -= 1) {
    if (u16(at) === 0x0112) return u16(at + 8);
  }
  return null;
}

/** Where the compressed data starting at `from` ends: the next marker that is not part of it. */
function endOfScan(bytes: Buffer, from: number): number {
  for (let at = bytes.indexOf(0xff, from); at !== -1 && at + 1 < bytes.length; at = bytes.indexOf(0xff, at + 1)) {
    const next = bytes[at + 1]!;
    if (next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) return at;
  }
  return bytes.length;
}

function keepsSegment(marker: number, data: Buffer): boolean {
  if (marker === 0xfe) return false; // comment
  if (marker < 0xe0 || marker > 0xef) return true; // picture data
  if (marker === 0xe0 || marker === 0xee) return true; // JFIF and Adobe colour information
  return marker === 0xe2 && data.toString('latin1', 0, 12) === 'ICC_PROFILE\0'; // colour profile
}

function stripJpeg(bytes: Buffer): Buffer {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const kept: Buffer[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) break;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) { // fill byte
      at += 1;
      continue;
    }
    if (marker === 0xd9) {
      // The end of the picture. Whatever phones append after it is dropped.
      kept.push(bytes.subarray(at, at + 2));
      return Buffer.concat(kept);
    }
    if (at + 4 > bytes.length) break;
    const end = at + 2 + bytes.readUInt16BE(at + 2);
    if (end < at + 4 || end > bytes.length) break;
    const data = bytes.subarray(at + 4, end);
    if (marker === 0xda) {
      const next = endOfScan(bytes, end);
      kept.push(bytes.subarray(at, next));
      at = next;
      continue;
    }
    if (marker === 0xe1) {
      const orientation = exifOrientation(data);
      if (orientation !== null && orientation >= 2 && orientation <= 8) kept.push(orientationSegment(orientation));
    } else if (keepsSegment(marker, data)) {
      kept.push(bytes.subarray(at, end));
    }
    at = end;
  }
  kept.push(bytes.subarray(at));
  return Buffer.concat(kept);
}

const PNG_PRIVATE = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function stripPng(bytes: Buffer): Buffer {
  const kept: Buffer[] = [bytes.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + bytes.readUInt32BE(at);
    if (end > bytes.length) break;
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (!PNG_PRIVATE.has(type)) kept.push(bytes.subarray(at, end));
    at = end;
    if (type === 'IEND') return Buffer.concat(kept);
  }
  kept.push(bytes.subarray(at));
  return Buffer.concat(kept);
}

function stripWebp(bytes: Buffer): Buffer {
  const kept: Buffer[] = [];
  let at = 12;
  let removed = false;
  while (at + 8 <= bytes.length) {
    const size = bytes.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    if (at + 8 + size > bytes.length) break;
    const type = bytes.toString('latin1', at, at + 4);
    if (type === 'EXIF' || type === 'XMP ') {
      removed = true;
    } else {
      const chunk = Buffer.from(bytes.subarray(at, end));
      if (type === 'VP8X' && size >= 1) chunk[8] = chunk[8]! & ~0x0c; // "has EXIF" and "has XMP"
      kept.push(chunk);
    }
    at = end;
  }
  if (!removed) return bytes;
  const body = Buffer.concat(kept);
  const header = Buffer.from(bytes.subarray(0, 12));
  header.writeUInt32LE(4 + body.length, 4);
  return Buffer.concat([header, body]);
}

const BOX_CONTAINERS = new Set(['moov', 'trak', 'mdia']);
const BOX_PRIVATE = new Set(['udta', 'meta', 'uuid']);

/*
 * MP4 and MOV point at their frames by position, so a private box is not cut
 * out: it is renamed "free" and zeroed, and everything else stays where it was.
 */
function blankBoxes(bytes: Buffer, from: number, to: number): void {
  let at = from;
  while (at + 8 <= to) {
    let size = bytes.readUInt32BE(at);
    let header = 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(bytes.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) return;
    const type = bytes.toString('latin1', at + 4, at + 8);
    if (BOX_PRIVATE.has(type)) {
      bytes.write('free', at + 4, 'latin1');
      bytes.fill(0, at + header, at + size);
    } else if (BOX_CONTAINERS.has(type)) {
      blankBoxes(bytes, at + header, at + size);
    }
    at += size;
  }
}

function stripMp4(bytes: Buffer): Buffer {
  const copy = Buffer.from(bytes);
  blankBoxes(copy, 0, copy.length);
  return copy;
}

/** The file without the private details a camera or editor wrote into it. Other formats are returned unchanged. */
export function stripMetadata(mime: string, bytes: Buffer): Buffer {
  switch (mime) {
    case 'image/jpeg':
      return stripJpeg(bytes);
    case 'image/png':
      return stripPng(bytes);
    case 'image/webp':
      return stripWebp(bytes);
    case 'video/mp4':
    case 'video/quicktime':
    case 'audio/mp4':
      return stripMp4(bytes);
    default:
      return bytes;
  }
}
