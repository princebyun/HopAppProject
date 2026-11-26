export interface PreparedInsertImage {
  data: Uint8Array;
  ext: string;
  naturalWidth: number;
  naturalHeight: number;
  fileName: string;
}

export function readJpegExifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return 1;
  }

  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return 1;
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) return 1;

    const marker = bytes[offset];
    offset += 1;

    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > bytes.length) return 1;

    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    if (segLen < 2 || offset + segLen > bytes.length) return 1;

    if (marker === 0xe1 && segLen >= 16) {
      const segStart = offset + 2;
      if (
        bytes[segStart] === 0x45 &&
        bytes[segStart + 1] === 0x78 &&
        bytes[segStart + 2] === 0x69 &&
        bytes[segStart + 3] === 0x66 &&
        bytes[segStart + 4] === 0x00 &&
        bytes[segStart + 5] === 0x00
      ) {
        const orientation = parseTiffOrientation(bytes.subarray(segStart + 6, offset + segLen));
        if (orientation >= 1 && orientation <= 8) {
          return orientation;
        }
      }
    }

    offset += segLen;
  }

  return 1;
}

function parseTiffOrientation(tiff: Uint8Array): number {
  if (tiff.length < 8) return 1;
  const littleEndian =
    tiff[0] === 0x49 && tiff[1] === 0x49
      ? true
      : tiff[0] === 0x4d && tiff[1] === 0x4d
        ? false
        : null;
  if (littleEndian === null) return 1;

  if (readU16(tiff, 2, littleEndian) !== 0x002a) return 1;
  const ifdOffset = readU32(tiff, 4, littleEndian);
  if (ifdOffset + 2 > tiff.length) return 1;

  const entryCount = readU16(tiff, ifdOffset, littleEndian);
  const entriesStart = ifdOffset + 2;
  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = entriesStart + i * 12;
    if (entryOffset + 12 > tiff.length) return 1;
    const tag = readU16(tiff, entryOffset, littleEndian);
    if (tag === 0x0112) {
      const value = readU16(tiff, entryOffset + 8, littleEndian);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

function readU16(buf: Uint8Array, offset: number, littleEndian: boolean): number {
  return littleEndian
    ? buf[offset] | (buf[offset + 1] << 8)
    : (buf[offset] << 8) | buf[offset + 1];
}

function readU32(buf: Uint8Array, offset: number, littleEndian: boolean): number {
  return littleEndian
    ? (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
    : ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0;
}

export async function prepareImageFileForInsert(file: File): Promise<PreparedInsertImage> {
  const rawData = new Uint8Array(await file.arrayBuffer());
  const rawExt = (file.name.split('.').pop() || 'png').toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const orientation = readJpegExifOrientation(rawData);

  const img = await loadHtmlImage(file);
  const naturalWidth = img.naturalWidth;
  const naturalHeight = img.naturalHeight;

  try {
    if (orientation >= 2 && orientation <= 8 && naturalWidth > 0 && naturalHeight > 0) {
      const baked = await rebakeOrientedImageToJpeg(img, naturalWidth, naturalHeight);
      if (baked) {
        return {
          data: baked,
          ext: 'jpg',
          naturalWidth,
          naturalHeight,
          fileName: file.name,
        };
      }
    }

    return {
      data: rawData,
      ext,
      naturalWidth,
      naturalHeight,
      fileName: file.name,
    };
  } finally {
    img.src = '';
  }
}

function loadHtmlImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function rebakeOrientedImageToJpeg(
  img: HTMLImageElement,
  width: number,
  height: number,
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), 'image/jpeg', 0.92);
    });
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
