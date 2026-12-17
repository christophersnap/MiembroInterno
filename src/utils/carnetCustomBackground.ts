import { supabase } from '../lib/supabase';
import { getApiUrl } from '../lib/api';
import { optimizeImageForUpload, getExtensionFromFile } from './imageOptimizer';

export const CUSTOM_BG_CONFIG_KEY = 'carnet_foto_fondo_personalizado';
export const CUSTOM_BG_CACHE_KEY = 'cv_carnet_custom_bg_config_v1';
export const CUSTOM_BG_EVENT = 'carnet_custom_bg_updated';

export type CustomPhotoBgFitMode = 'cover' | 'contain';

export interface CustomPhotoBackgroundConfig {
  enabled: boolean;
  label: string;
  imageUrl: string | null;
  fitMode: CustomPhotoBgFitMode;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export const DEFAULT_CUSTOM_PHOTO_BG_CONFIG: CustomPhotoBackgroundConfig = {
  enabled: false,
  label: 'Fondo Institucional',
  imageUrl: null,
  fitMode: 'cover',
  updatedAt: null,
  updatedBy: null,
};

let memoryCache: CustomPhotoBackgroundConfig | null = null;

function sanitizeConfig(raw: any): CustomPhotoBackgroundConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CUSTOM_PHOTO_BG_CONFIG };
  }
  const cleanLabel =
    typeof raw.label === 'string' && raw.label.trim().length > 0
      ? raw.label.trim().slice(0, 36)
      : DEFAULT_CUSTOM_PHOTO_BG_CONFIG.label;
  const cleanUrl =
    typeof raw.imageUrl === 'string' && raw.imageUrl.trim().length > 0
      ? raw.imageUrl.trim()
      : null;
  const fitMode: CustomPhotoBgFitMode = raw.fitMode === 'contain' ? 'contain' : 'cover';

  return {
    enabled: Boolean(raw.enabled),
    label: cleanLabel,
    imageUrl: cleanUrl,
    fitMode,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
  };
}

function parseConfigValue(valor: any): CustomPhotoBackgroundConfig | null {
  if (!valor) return null;
  try {
    const parsed = typeof valor === 'string' ? JSON.parse(valor) : valor;
    return sanitizeConfig(parsed);
  } catch {
    return null;
  }
}

export function getCachedCustomPhotoBackground(): CustomPhotoBackgroundConfig {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(CUSTOM_BG_CACHE_KEY);
    if (raw) {
      const parsed = sanitizeConfig(JSON.parse(raw));
      memoryCache = parsed;
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_CUSTOM_PHOTO_BG_CONFIG };
}

function setCachedCustomPhotoBackground(cfg: CustomPhotoBackgroundConfig) {
  memoryCache = cfg;
  try {
    localStorage.setItem(CUSTOM_BG_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Carga la configuración del fondo personalizado de fotografías para carnet.
 * Es legible por usuarios autenticados y públicos (ej. /solicitud-carnet).
 */
export async function loadCustomPhotoBackground(
  forceRefresh = false
): Promise<CustomPhotoBackgroundConfig> {
  if (!forceRefresh && memoryCache) {
    return memoryCache;
  }

  try {
    const { data, error } = await supabase
      .from('configuracion')
      .select('valor')
      .eq('clave', CUSTOM_BG_CONFIG_KEY)
      .maybeSingle();

    if (!error && data?.valor) {
      const parsed = parseConfigValue(data.valor);
      if (parsed) {
        setCachedCustomPhotoBackground(parsed);
        return parsed;
      }
    }
  } catch (err) {
    console.warn('No se pudo leer fondo personalizado desde Supabase configuracion:', err);
  }

  // Fallback opcional a /api/configuracion si está disponible
  try {
    const res = await fetch(getApiUrl('/api/configuracion'));
    if (res.ok) {
      const json = await res.json();
      const rawVal =
        Array.isArray(json)
          ? json.find((r: any) => r?.clave === CUSTOM_BG_CONFIG_KEY)?.valor
          : json?.[CUSTOM_BG_CONFIG_KEY];
      const parsed = parseConfigValue(rawVal);
      if (parsed) {
        setCachedCustomPhotoBackground(parsed);
        return parsed;
      }
    }
  } catch {
    // ignore API fallback error
  }

  return getCachedCustomPhotoBackground();
}

function isMissingRpcError(err: any): boolean {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.code === '42883' ||
    err?.code === 'PGRST202' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

/**
 * Guarda la configuración de fondo personalizado (estrictamente solo para administradores).
 * Usa RPC segura en SQL si existe, con respaldo directo sobre public.configuracion.
 */
export async function saveCustomPhotoBackground(
  nextConfig: CustomPhotoBackgroundConfig,
  updatedByLabel?: string | null
): Promise<CustomPhotoBackgroundConfig> {
  const payload = sanitizeConfig({
    ...nextConfig,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedByLabel || nextConfig.updatedBy || null,
  });

  // 1. Intentar vía RPC segura (valida rol admin/superadmin del lado del servidor SQL)
  let savedViaRpc = false;
  try {
    const { data, error } = await supabase.rpc('save_carnet_custom_photo_background', {
      p_config: payload,
    });

    if (error) {
      if (!isMissingRpcError(error)) {
        throw new Error(error.message || 'No tienes permisos para guardar esta configuración.');
      }
    } else if (data && typeof data === 'object') {
      if ((data as any).ok === false) {
        throw new Error((data as any).error || 'Solo los administradores pueden configurar el fondo personalizado.');
      }
      savedViaRpc = true;
    }
  } catch (err: any) {
    if (!isMissingRpcError(err)) {
      throw err;
    }
  }

  // 2. Respaldo si aún no se ejecuta la Migración 78
  if (!savedViaRpc) {
    const serialized = JSON.stringify(payload);
    const { data: existing, error: selErr } = await supabase
      .from('configuracion')
      .select('clave')
      .eq('clave', CUSTOM_BG_CONFIG_KEY)
      .maybeSingle();

    if (selErr) throw selErr;

    if (existing) {
      const { error: updErr } = await supabase
        .from('configuracion')
        .update({ valor: serialized })
        .eq('clave', CUSTOM_BG_CONFIG_KEY);
      if (updErr) throw updErr;
    } else {
      const { error: insErr } = await supabase
        .from('configuracion')
        .insert({ clave: CUSTOM_BG_CONFIG_KEY, valor: serialized });
      if (insErr) throw insErr;
    }
  }

  setCachedCustomPhotoBackground(payload);
  window.dispatchEvent(new CustomEvent(CUSTOM_BG_EVENT, { detail: payload }));
  return payload;
}

function fileToCompressedDataUrl(file: File, maxDim = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const w = Math.max(64, Math.round(img.width * scale));
        const h = Math.max(64, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Error leyendo archivo de imagen.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Sube la imagen del fondo personalizado al Storage de Supabase (buckets 'socorristas' o 'logos'),
 * con respaldo seguro a dataURL optimizado si Storage aún no tiene permisos de escritura.
 */
export async function uploadCustomPhotoBackgroundImage(file: File): Promise<string> {
  const optimizedFile = await optimizeImageForUpload(file, {
    profile: 'template',
  });
  const ext = getExtensionFromFile(optimizedFile) || 'jpg';
  const fileName = `fondos-carnet/fondo_personalizado_${Date.now()}.${ext}`;

  const bucketsToTry: Array<{ bucket: string; path: string }> = [
    { bucket: 'socorristas', path: `logos/${fileName}` },
    { bucket: 'logos', path: fileName },
  ];

  for (const target of bucketsToTry) {
    try {
      const { error: uploadError } = await supabase.storage
        .from(target.bucket)
        .upload(target.path, optimizedFile, {
          upsert: true,
          contentType: optimizedFile.type || 'image/jpeg',
        });

      if (!uploadError) {
        const {
          data: { publicUrl },
        } = supabase.storage.from(target.bucket).getPublicUrl(target.path);
        if (publicUrl) {
          return publicUrl;
        }
      }
    } catch (err) {
      console.warn(`Error subiendo fondo personalizado en bucket ${target.bucket}:`, err);
    }
  }

  // Respaldo seguro en caso de que el bucket no esté configurado todavía
  return await fileToCompressedDataUrl(optimizedFile, 1200);
}
