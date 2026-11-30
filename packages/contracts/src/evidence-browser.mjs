/* global document, Image */
const supported = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);

export async function prepareEvidence(file, maxBytes = 1_500_000) {
  if (supported.has(file.type) && file.size > 0 && file.size <= maxBytes) return file;
  if (!file.type.startsWith('image/') || !file.size)
    throw new Error('Adjunta una imagen o un PDF dentro del límite permitido.');
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('No se pudo procesar la foto.'));
      element.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const drawing = canvas.getContext('2d');
    if (!drawing) throw new Error('El navegador no pudo procesar la foto.');
    drawing.fillStyle = '#fff';
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.76, 0.62, 0.48]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= maxBytes) {
        const base = file.name.replace(/\.[^.]+$/, '') || 'evidencia-camara';
        return new File([blob], base.slice(0, 196) + '.jpg', { type: 'image/jpeg' });
      }
    }
    throw new Error('Usa una foto o un PDF de menor tamaño.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
