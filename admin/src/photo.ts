const SOURCE_LIMIT = 5 * 1024 * 1024;
const OUTPUT_LIMIT = 768 * 1024;
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Resize a local photo before upload, preserving its aspect ratio. */
export async function optimizePhoto(file: File): Promise<File> {
  if (!TYPES.has(file.type)) throw new Error('Choose a JPG, PNG, or WebP photo.');
  if (!file.size || file.size > SOURCE_LIMIT) throw new Error('Choose a photo smaller than 5 MB.');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error('This image could not be opened. Please choose another JPG, PNG, or WebP photo.'); }
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40000000) {
      throw new Error('This image has unsupported dimensions. Please choose a smaller photo.');
    }
    for (const edge of [512, 384, 256]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Photo optimization is unavailable in this browser. Try a current browser.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.85));
      if (blob && blob.size <= OUTPUT_LIMIT && TYPES.has(blob.type)) {
        const extension = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
        return new File([blob], `staff-photo.${extension}`, { type: blob.type });
      }
    }
    throw new Error('The optimized photo is still too large. Please choose a smaller image.');
  } finally { bitmap.close(); }
}
