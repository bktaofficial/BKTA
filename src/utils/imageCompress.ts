export async function compressImageFileToDataUrl(
  file: File,
  maxBytes = 85_000,
  maxDimension = 640
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format. Use JPG, PNG, or WebP.'));
      img.onload = () => {
        const dimensions = [maxDimension, Math.round(maxDimension * 0.72), Math.round(maxDimension * 0.5)];
        const qualities = [0.8, 0.65, 0.5];

        for (const dim of dimensions) {
          const scale = Math.min(1, dim / Math.max(img.width, img.height));
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Browser canvas unavailable for image optimization.'));
            return;
          }
          ctx.fillStyle = '#09132a';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          for (const quality of qualities) {
            const out = canvas.toDataURL('image/jpeg', quality);
            if (out.length <= maxBytes) {
              resolve(out);
              return;
            }
          }
        }

        // Fallback smallest pass
        const fallbackCanvas = document.createElement('canvas');
        const scale = Math.min(1, 240 / Math.max(img.width, img.height));
        fallbackCanvas.width = Math.max(1, Math.round(img.width * scale));
        fallbackCanvas.height = Math.max(1, Math.round(img.height * scale));
        const fctx = fallbackCanvas.getContext('2d');
        if (!fctx) {
          reject(new Error('Image optimization failed.'));
          return;
        }
        fctx.drawImage(img, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
        const smallest = fallbackCanvas.toDataURL('image/jpeg', 0.42);
        if (smallest.length > maxBytes) {
          reject(new Error('Image is still too large after compression. Choose a smaller photo.'));
          return;
        }
        resolve(smallest);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
