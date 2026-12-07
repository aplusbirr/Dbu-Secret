import { describe, expect, it, vi } from 'vitest';
import { stripMetadata } from '../apps/api/src/stripMetadata';
import { decodeMedia } from '../apps/api/src/media';
import { decodeCommentMedia } from '../apps/api/src/commentMedia';

vi.mock('@dbu/database', () => ({ prisma: {} }));

const SECRET = 'GPS-9.67N-39.53E';

function segment(marker: number, data: Buffer) {
  const header = Buffer.from([0xff, marker, 0, 0]);
  header.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([header, data]);
}

/** A little-endian EXIF block holding an orientation tag, followed by the private text. */
function exif(orientation: number) {
  const tiff = Buffer.alloc(26);
  tiff.write('II');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation, 18);
  return Buffer.concat([Buffer.from('Exif\0\0'), tiff, Buffer.from(SECRET)]);
}

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const PICTURE = Buffer.concat([
  segment(0xdb, Buffer.alloc(8, 1)),
  segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
  // Entropy data, with a stuffed FF00 and a restart marker that must survive.
  Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]),
]);
const JFIF = segment(0xe0, Buffer.from('JFIF\0\x01\x02\0\0\x01\0\x01\0\0'));

describe('JPEG', () => {
  const photo = Buffer.concat([
    SOI,
    JFIF,
    segment(0xe1, exif(1)),
    segment(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0${SECRET}`)),
    segment(0xfe, Buffer.from(SECRET)),
    PICTURE,
    EOI,
    // Motion photos and depth maps are appended after the picture, with their own location.
    Buffer.from(`trailer ${SECRET}`),
  ]);

  it('drops location, XMP, comments and appended files, keeping the picture byte for byte', () => {
    expect(stripMetadata('image/jpeg', photo)).toEqual(Buffer.concat([SOI, JFIF, PICTURE, EOI]));
  });

  it('keeps only the rotation of a sideways photo', () => {
    const out = stripMetadata('image/jpeg', Buffer.concat([SOI, segment(0xe1, exif(6)), PICTURE, EOI]));
    expect(out.includes(SECRET)).toBe(false);
    const at = out.indexOf('Exif\0\0');
    expect(at).toBeGreaterThan(0);
    // Big-endian EXIF: header (8), entry count (2), then tag, type, count and the value.
    expect(out.readUInt16BE(at + 6 + 10)).toBe(0x0112);
    expect(out.readUInt16BE(at + 6 + 18)).toBe(6);
    expect(stripMetadata('image/jpeg', out)).toEqual(out);
  });

  it('leaves bytes it cannot parse alone rather than failing', () => {
    const odd = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, 1, 2]);
    expect(stripMetadata('image/jpeg', odd)).toEqual(odd);
  });
});

function pngChunk(type: string, data: Buffer) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4);
  data.copy(out, 8);
  return out;
}

function riffChunk(type: string, data: Buffer) {
  const head = Buffer.alloc(8);
  head.write(type);
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
}

function box(type: string, ...parts: Buffer[]) {
  const data = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, data]);
}

describe('other formats', () => {
  it('drops PNG text and EXIF chunks and anything after the end', () => {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdr = pngChunk('IHDR', Buffer.alloc(13, 1));
    const idat = pngChunk('IDAT', Buffer.from('pixels'));
    const iend = pngChunk('IEND', Buffer.alloc(0));
    const png = Buffer.concat([signature, ihdr, pngChunk('eXIf', Buffer.from(SECRET)), pngChunk('tEXt', Buffer.from(SECRET)), idat, iend, Buffer.from(SECRET)]);
    expect(stripMetadata('image/png', png)).toEqual(Buffer.concat([signature, ihdr, idat, iend]));
  });

  it('drops WebP EXIF and XMP and fixes the header', () => {
    const vp8x = Buffer.alloc(10);
    vp8x[0] = 0x2c; // ICC, EXIF and XMP present
    const body = Buffer.concat([riffChunk('VP8X', vp8x), riffChunk('VP8 ', Buffer.from('pix')), riffChunk('EXIF', Buffer.from(SECRET)), riffChunk('XMP ', Buffer.from(SECRET))]);
    const webp = Buffer.concat([riffChunk('RIFF', Buffer.concat([Buffer.from('WEBP'), body]))]);
    const out = stripMetadata('image/webp', webp);
    expect(out.includes(SECRET)).toBe(false);
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
    expect(out[20]).toBe(0x20); // only the ICC flag is left
    expect(out.includes('VP8 ')).toBe(true);
  });

  it.each(['video/mp4', 'video/quicktime', 'audio/mp4'])('blanks location boxes in %s without moving anything', (mime) => {
    const video = Buffer.concat([
      box('ftyp', Buffer.from('isom0000')),
      box('moov', box('mvhd', Buffer.alloc(20, 7)), box('udta', box('\xa9xyz', Buffer.from(SECRET))), box('trak', box('meta', Buffer.from(SECRET)))),
      box('mdat', Buffer.from('frames')),
    ]);
    const out = stripMetadata(mime, video);
    expect(out.length).toBe(video.length);
    expect(out.includes(SECRET)).toBe(false);
    expect(out.indexOf('frames')).toBe(video.indexOf('frames'));
    expect(out.includes('mvhd')).toBe(true);
  });
});

describe('uploads', () => {
  const located = Buffer.concat([SOI, segment(0xe1, exif(1)), PICTURE, EOI]);

  it('strips a confession photo sent inline', () => {
    const { bytes, info } = decodeMedia({ mime: 'image/jpeg', data: located.toString('base64') });
    expect(bytes.includes(SECRET)).toBe(false);
    expect(info.size).toBe(bytes.length);
  });

  it('strips a comment photo, whatever the app that sent it did', () => {
    const { bytes, info } = decodeCommentMedia({ mime: 'image/jpeg', data: located.toString('base64') });
    expect(bytes.includes(SECRET)).toBe(false);
    expect(info.size).toBe(bytes.length);
  });
});
