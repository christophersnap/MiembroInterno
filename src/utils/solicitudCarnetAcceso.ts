import { supabase } from '../lib/supabase';

export interface SolicitudCarnetAccesoConfig {
  allowPublic: boolean;
  restrictedMessage: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export const SOLICITUD_CARNET_ACCESO_CONFIG_KEY = 'carnet_solicitud_acceso_config';
const LOCAL_STORAGE_KEY = 'cv_carnet_solicitud_acceso_config_v1';
export const SOLICITUD_CARNET_ACCESO_EVENT = 'cv-solicitud-carnet-acceso-updated';

export const DEFAULT_SOLICITUD_CARNET_ACCESO_CONFIG: SolicitudCarnetAccesoConfig = {
  allowPublic: true,
  restrictedMessage:
    'Por el momento solo directores o personal autorizado pueden realizar solicitudes de carnet. Inicia sesión con una cuenta autorizada o comunícate con tu seccional.',
  updatedAt: null,
  updatedBy: null,
};

export function normalizeSolicitudCarnetAccesoConfig(
  raw: unknown
): SolicitudCarnetAccesoConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SOLICITUD_CARNET_ACCESO_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const allowPublic =
    typeof obj.allowPublic === 'boolean'
      ? obj.allowPublic
      : typeof obj.allow_public === 'boolean'
        ? obj.allow_public
        : DEFAULT_SOLICITUD_CARNET_ACCESO_CONFIG.allowPublic;

  const rawMsg =
    typeof obj.restrictedMessage === 'string'
      ? obj.restrictedMessage
      : typeof obj.restricted_message === 'string'
        ? obj.restricted_message
        : DEFAULT_SOLICITUD_CARNET_ACCESO_CONFIG.restrictedMessage;

  const restrictedMessage =
    rawMsg.trim() || DEFAULT_SOLICITUD_CARNET_ACCESO_CONFIG.restrictedMessage;

  return {
    allowPublic,
    restrictedMessage,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : null,
  };
}

export function getCachedSolicitudCarnetAccesoConfig(): SolicitudCarnetAccesoConfig {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SOLICITUD_CARNET_ACCESO_CONFIG };
    return normalizeSolicitudCarnetAccesoConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SOLICITUD_CARNET_ACCESO_CONFIG };
  }
}

function writeLocalCache(config: SolicitudCarnetAccesoConfig) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore quota errors
  }
}

export async function loadSolicitudCarnetAccesoConfig(
  forceRefresh = false
): Promise<SolicitudCarnetAccesoConfig> {
  const cached = getCachedSolicitudCarnetAccesoConfig();
  if (!forceRefresh && cached.updatedAt) {
    return cached;
  }

  try {
    const { data, error } = await supabase
      .from('configuracion')
      .select('valor')
      .eq('clave', SOLICITUD_CARNET_ACCESO_CONFIG_KEY)
      .maybeSingle();

    if (!error && data?.valor) {
      let parsed: unknown = data.valor;
      if (typeof data.valor === 'string') {
        try {
          parsed = JSON.parse(data.valor);
        } catch {
          parsed = null;
        }
      }
      const normalized = normalizeSolicitudCarnetAccesoConfig(parsed);
      writeLocalCache(normalized);
      return normalized;
    }
  } catch (err) {
    console.warn('No se pudo cargar solicitud_carnet_acceso_config:', err);
  }

  return cached;
}

export async function saveSolicitudCarnetAccesoConfig(
  input: Pick<SolicitudCarnetAccesoConfig, 'allowPublic' | 'restrictedMessage'>,
  actorName?: string | null
): Promise<{ ok: boolean; config: SolicitudCarnetAccesoConfig; error?: string }> {
  const nextConfig: SolicitudCarnetAccesoConfig = normalizeSolicitudCarnetAccesoConfig({
    allowPublic: input.allowPublic,
    restrictedMessage: input.restrictedMessage,
    updatedAt: new Date().toISOString(),
    updatedBy: actorName || null,
  });

  try {
    const { error: rpcErr } = await supabase.rpc('save_solicitud_carnet_acceso_config', {
      p_config: nextConfig,
    });

    if (rpcErr) {
      const msg = String(rpcErr.message || '').toLowerCase();
      const missingRpc =
        rpcErr.code === '42883' ||
        rpcErr.code === 'PGRST202' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the function');

      if (!missingRpc) {
        return {
          ok: false,
          config: nextConfig,
          error: rpcErr.message || 'No se pudo guardar la configuración de acceso.',
        };
      }

      const { error: upsertErr } = await supabase.from('configuracion').upsert(
        {
          clave: SOLICITUD_CARNET_ACCESO_CONFIG_KEY,
          valor: JSON.stringify(nextConfig),
        },
        { onConflict: 'clave' }
      );

      if (upsertErr) {
        return {
          ok: false,
          config: nextConfig,
          error:
            upsertErr.message ||
            'Ejecuta la migración 79_acceso_solicitud_carnet_y_reactivacion_solicitudes.sql en Supabase para guardar esta configuración.',
        };
      }
    }

    writeLocalCache(nextConfig);
    window.dispatchEvent(new CustomEvent(SOLICITUD_CARNET_ACCESO_EVENT, { detail: nextConfig }));
    return { ok: true, config: nextConfig };
  } catch (err: any) {
    return {
      ok: false,
      config: nextConfig,
      error: err?.message || 'Error inesperado al guardar la configuración de acceso.',
    };
  }
}
