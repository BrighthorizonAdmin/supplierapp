// The live server sits behind a proxy that refuses requests over ~1 MB (413), so an
// image bigger than MAX_UPLOAD_BYTES is resized / re-encoded in the browser first.
// WebP keeps transparency; browsers that can't encode WebP get JPEG on white.
export const MAX_UPLOAD_BYTES = 900 * 1024;
const MAX_SIDE = 2400;

const encode = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

const loadImage = async (file) => {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file); } catch (_) { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** Returns `file` unchanged when small enough, otherwise a smaller WebP/JPEG File. */
export const shrinkImageForUpload = async (file, maxBytes = MAX_UPLOAD_BYTES) => {
  if (!file || file.size <= maxBytes || !/^image\/(jpeg|png|webp)$/.test(file.type)) return file;

  const img = await loadImage(file);
  const srcW = img.width;
  const srcH = img.height;
  let scale = Math.min(1, MAX_SIDE / Math.max(srcW, srcH));
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
  let best = null;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    const ctx = canvas.getContext('2d');

    let blob = await encode(canvas, 'image/webp', 0.01); // probe WebP support cheaply
    const webp = blob?.type === 'image/webp';
    if (!webp) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    for (const q of [0.9, 0.8, 0.7, 0.6]) {
      blob = await encode(canvas, webp ? 'image/webp' : 'image/jpeg', q);
      if (!blob) break;
      if (!best || blob.size < best.size) best = blob;
      if (blob.size <= maxBytes) {
        img.close?.();
        return new File([blob], `${baseName}.${webp ? 'webp' : 'jpg'}`, { type: blob.type, lastModified: Date.now() });
      }
    }
    scale *= 0.75; // still too big: smaller dimensions
  }
  img.close?.();
  return best
    ? new File([best], `${baseName}.${best.type === 'image/webp' ? 'webp' : 'jpg'}`, { type: best.type, lastModified: Date.now() })
    : file;
};
