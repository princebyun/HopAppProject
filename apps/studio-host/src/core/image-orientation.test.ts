import { describe, expect, it } from 'vitest';
import { readJpegExifOrientation } from './image-orientation';

function createExifJpegBytes(orientation: number, littleEndian = true): Uint8Array {
  const bytes = new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe1, // APP1
    0x00, 0x1e, // Length = 30
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // "Exif\0\0"
    ...(littleEndian ? [0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00] : [0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08]),
    ...(littleEndian ? [0x01, 0x00] : [0x00, 0x01]), // 1 IFD entry
    ...(littleEndian
      ? [0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation, 0x00, 0x00, 0x00]
      : [0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00]),
    0xff, 0xd9, // EOI
  ]);
  return bytes;
}

describe('image-orientation', () => {
  it('returns 1 for non-JPEG or EXIF-less buffers', () => {
    expect(readJpegExifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(1);
    expect(readJpegExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBe(1);
  });

  it('reads EXIF orientation from little-endian and big-endian APP1 headers', () => {
    expect(readJpegExifOrientation(createExifJpegBytes(6, true))).toBe(6);
    expect(readJpegExifOrientation(createExifJpegBytes(8, false))).toBe(8);
    expect(readJpegExifOrientation(createExifJpegBytes(3, true))).toBe(3);
  });
});
