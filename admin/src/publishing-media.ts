const MAX_UPLOAD = 20 * 1024 * 1024;
const MAX_STORED = 768 * 1024;

/** Prepare an owned, public JPEG without silently cropping the approved image. */
export async function preparePublishingImage(file: File): Promise<File> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image.');
  if (!file.size || file.size > MAX_UPLOAD) throw new Error('Choose an image smaller than 20 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); } catch { throw new Error('This image could not be opened. Choose another JPEG, PNG or WebP image.'); }
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height || width > 12000 || height > 12000) throw new Error('Choose an image with dimensions no larger than 12,000 pixels.');
    if (width < 320 || width / height < 0.8 || width / height > 1.91) {
      throw new Error('Use an image at least 320 pixels wide, with an aspect ratio between 4:5 and 1.91:1. Crop it before uploading.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(width, 1440);
    canvas.height = Math.round(height * canvas.width / width);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image preparation is unavailable in this browser.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.92, 0.85, 0.75, 0.65]) {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob?.type === 'image/jpeg' && blob.size > 0 && blob.size <= MAX_STORED) {
        return new File([blob], 'rayan-publication.jpg', { type: 'image/jpeg' });
      }
    }
    throw new Error('The prepared image is still too large. Choose a smaller image.');
  } finally { URL.revokeObjectURL(url); }
}
