export const createImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image));
    image.addEventListener('error', (error) => reject(error));
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      image.setAttribute('crossOrigin', 'anonymous');
    }
    image.src = url;
  });

export function getRadianAngle(degreeValue: number) {
  return (degreeValue * Math.PI) / 180;
}

export interface CroppedImgResult {
  blob: Blob;
  dataUrl: string;
  objectUrl: string;
}

export interface PhotoLightingAdjustments {
  /** Brillo porcentual: 100 = normal (rango típico 60..150) */
  brightness: number;
  /** Contraste porcentual: 100 = normal (rango típico 60..150) */
  contrast: number;
  /** Iluminación / exposición de sombras y medios tonos: 0 = normal (rango típico -40..40) */
  illumination: number;
}

export const DEFAULT_PHOTO_ADJUSTMENTS: PhotoLightingAdjustments = {
  brightness: 100,
  contrast: 100,
  illumination: 0,
};

export function hasActivePhotoAdjustments(adj?: PhotoLightingAdjustments | null): boolean {
  if (!adj) return false;
  return (
    Math.abs((adj.brightness ?? 100) - 100) >= 0.5 ||
    Math.abs((adj.contrast ?? 100) - 100) >= 0.5 ||
    Math.abs(adj.illumination ?? 0) >= 0.5
  );
}

/**
 * Filtro CSS aproximado para vista previa en tiempo real a 60fps en el recortador.
 */
export function buildCssPhotoFilter(adj?: PhotoLightingAdjustments | null): string {
  if (!hasActivePhotoAdjustments(adj)) return 'none';
  const b = (adj?.brightness ?? 100) / 100;
  const c = (adj?.contrast ?? 100) / 100;
  const illum = adj?.illumination ?? 0;
  // Iluminación eleva suavemente brillo/medios tonos con ligero ajuste de contraste para no lavar sombras
  const effectiveBrightness = Math.max(0.3, Math.min(2.2, b * (1 + illum * 0.0065)));
  const effectiveContrast = Math.max(0.4, Math.min(2.2, c * (1 - illum * 0.0018)));
  return `brightness(${effectiveBrightness.toFixed(3)}) contrast(${effectiveContrast.toFixed(3)})`;
}

/**
 * Aplica brillo, contraste e iluminación (curva gamma/sombras) a nivel de píxeles con LUT
 * para compatibilidad total en todos los navegadores (incluyendo iOS Safari).
 */
export function applyPhotoAdjustmentsToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  adj?: PhotoLightingAdjustments | null
): void {
  if (!hasActivePhotoAdjustments(adj) || width <= 0 || height <= 0) return;

  const brightnessFactor = Math.max(0.3, Math.min(2.2, (adj?.brightness ?? 100) / 100));
  const contrastFactor = Math.max(0.3, Math.min(2.2, (adj?.contrast ?? 100) / 100));
  const illum = Math.max(-60, Math.min(60, adj?.illumination ?? 0));

  // Curva gamma suave para iluminación: valores positivos levantan sombras/medios tonos sin quemar blancos
  const gamma = Math.pow(2, -illum / 55);

  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    let norm = i / 255;
    // 1. Iluminación (gamma + ligero relleno de sombras)
    if (illum !== 0) {
      norm = Math.pow(norm, gamma);
      if (illum > 0) {
        const shadowLift = (illum / 100) * 0.14 * (1 - norm) * (1 - norm);
        norm = Math.min(1, norm + shadowLift);
      }
    }
    // 2. Brillo multiplicativo
    let val = norm * 255 * brightnessFactor;
    // 3. Contraste alrededor del punto medio 128
    val = (val - 128) * contrastFactor + 128;
    lut[i] = Math.max(0, Math.min(255, Math.round(val)));
  }

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue; // Respetar píxeles transparentes si existe canal alfa
    data[i] = lut[data[i]];
    data[i + 1] = lut[data[i + 1]];
    data[i + 2] = lut[data[i + 2]];
  }
  ctx.putImageData(imgData, 0, 0);
}

export async function getCroppedImgResult(
  imageSrc: string,
  pixelCrop: { x: number; y: number; width: number; height: number },
  rotation = 0,
  maxOutputSize = 900,
  preserveTransparency = false,
  adjustments?: PhotoLightingAdjustments | null
): Promise<CroppedImgResult | null> {
  const image = await createImage(imageSrc);
  const srcW = image.naturalWidth || image.width;
  const srcH = image.naturalHeight || image.height;
  if (!srcW || !srcH) return null;

  const cropW = Math.max(1, Math.round(pixelCrop.width));
  const cropH = Math.max(1, Math.round(pixelCrop.height));
  const cropX = Math.max(0, Math.round(pixelCrop.x));
  const cropY = Math.max(0, Math.round(pixelCrop.y));

  // Escalar salida para no exceder límites de memoria de canvas en móviles y acelerar subida
  const scale = Math.min(1, maxOutputSize / Math.max(cropW, cropH));
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  const croppedCanvas = document.createElement('canvas');
  const croppedCtx = croppedCanvas.getContext('2d', { willReadFrequently: true });
  if (!croppedCtx) return null;

  croppedCanvas.width = outW;
  croppedCanvas.height = outH;

  if (!preserveTransparency) {
    // Fondo blanco por si el archivo origen es PNG/WebP con transparencia
    croppedCtx.fillStyle = '#ffffff';
    croppedCtx.fillRect(0, 0, outW, outH);
  } else {
    croppedCtx.clearRect(0, 0, outW, outH);
  }

  if (rotation === 0) {
    // Recorte directo sin crear un canvas gigante intermedio (evita lienzos en blanco en fotos HD)
    const safeX = Math.min(cropX, Math.max(0, srcW - 1));
    const safeY = Math.min(cropY, Math.max(0, srcH - 1));
    const safeW = Math.min(cropW, Math.max(1, srcW - safeX));
    const safeH = Math.min(cropH, Math.max(1, srcH - safeY));
    croppedCtx.drawImage(image, safeX, safeY, safeW, safeH, 0, 0, outW, outH);
  } else {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const rotRad = getRadianAngle(rotation);
    const bBoxWidth =
      Math.abs(Math.cos(rotRad) * srcW) + Math.abs(Math.sin(rotRad) * srcH);
    const bBoxHeight =
      Math.abs(Math.sin(rotRad) * srcW) + Math.abs(Math.cos(rotRad) * srcH);

    canvas.width = Math.round(bBoxWidth);
    canvas.height = Math.round(bBoxHeight);

    if (!preserveTransparency) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(rotRad);
    ctx.translate(-srcW / 2, -srcH / 2);
    ctx.drawImage(image, 0, 0);

    croppedCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
  }

  // Aplicar ajustes de brillo, contraste e iluminación si fueron modificados
  if (hasActivePhotoAdjustments(adjustments)) {
    applyPhotoAdjustmentsToCanvas(croppedCtx, outW, outH, adjustments);
  }

  const mimeType = preserveTransparency ? 'image/png' : 'image/jpeg';
  const quality = preserveTransparency ? undefined : 0.92;
  const dataUrl = croppedCanvas.toDataURL(mimeType, quality);

  return new Promise((resolve) => {
    croppedCanvas.toBlob(
      (blob) => {
        if (blob && blob.size > 100) {
          resolve({
            blob,
            dataUrl,
            objectUrl: URL.createObjectURL(blob),
          });
        } else {
          resolve(null);
        }
      },
      mimeType,
      quality
    );
  });
}

export default async function getCroppedImg(
  imageSrc: string,
  pixelCrop: { x: number; y: number; width: number; height: number },
  rotation = 0,
  maxOutputSize = 900
): Promise<string | null> {
  const res = await getCroppedImgResult(imageSrc, pixelCrop, rotation, maxOutputSize);
  return res ? res.objectUrl : null;
}

export async function fileToCompactDataUrl(
  file: File,
  maxDim = 520,
  quality = 0.82
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await createImage(objectUrl);
    const srcW = img.naturalWidth || img.width || maxDim;
    const srcH = img.naturalHeight || img.height || maxDim;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas context');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
