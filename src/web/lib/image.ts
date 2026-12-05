/** Thrown when the browser cannot decode or re-encode a selected image. The message is safe to show. */
export class ImageError extends Error {}

const UNREADABLE = 'Das Bild konnte nicht gelesen werden. Bitte wähle ein Foto im Format JPEG, PNG oder WebP.';

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function decode(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Some browsers reject formats or options here that an <img> element still decodes.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new ImageError(UNREADABLE));
      image.src = url;
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Upper bound the server accepts for one stored image (see MAX_IMAGE_BYTES in the worker). */
const MAX_UPLOAD_BYTES = 1_400_000;

function encode(image: DecodedImage, maxSize: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new ImageError(UNREADABLE);
  // JPEG has no alpha channel: transparent areas would otherwise turn black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image.source, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality)).then((blob) => {
    // Release the canvas memory early; tablets keep only a small budget for canvases.
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) throw new ImageError(UNREADABLE);
    return blob;
  });
}

/**
 * Scales an image down so its longest side is at most `maxSize` pixels and re-encodes it as JPEG.
 * Keeps uploads small and strips metadata such as the GPS position of a photo. An unusually
 * detailed photo is encoded smaller until it fits the server's limit.
 */
export async function downscaleImage(file: Blob, maxSize = 1600, quality = 0.85): Promise<Blob> {
  const image = await decode(file);
  try {
    if (!image.width || !image.height) throw new ImageError(UNREADABLE);
    let blob = await encode(image, maxSize, quality);
    for (const factor of [0.75, 0.55]) {
      if (blob.size <= MAX_UPLOAD_BYTES) break;
      blob = await encode(image, Math.round(maxSize * factor), quality - 0.1);
    }
    return blob;
  } finally {
    image.release();
  }
}

/** Client-side counterpart of the server's image URL for a stored key (`/api/images/<key>`). */
export function imageUrlForKey(key: string): string {
  return `/api/images/${key.split('/').map(encodeURIComponent).join('/')}`;
}
