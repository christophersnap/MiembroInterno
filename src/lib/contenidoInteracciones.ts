import { supabase } from './supabase';

export type ContenidoItemType = 'anuncio' | 'noticia';
export type PositiveReactionType = 'like' | 'visto' | 'celebracion' | 'apoyo';

export interface ContenidoInteraccionResumen {
  views_count: number;
  user_viewed: boolean;
  total_reactions: number;
  reaction_counts: Partial<Record<PositiveReactionType, number>>;
  user_reactions: PositiveReactionType[];
}

export interface ContenidoVistaDetalle {
  user_id: string;
  socorrista_id: number | null;
  usuario_nombre: string;
  usuario_carnet: string | null;
  seccional_nombre: string | null;
  foto_url: string | null;
  viewed_at: string;
}

export interface ContenidoReaccionDetalle {
  user_id: string;
  socorrista_id: number | null;
  reaction_type: PositiveReactionType;
  usuario_nombre: string;
  usuario_carnet: string | null;
  seccional_nombre: string | null;
  foto_url: string | null;
  created_at: string;
}

export interface ContenidoInteraccionDetalle {
  vistas: ContenidoVistaDetalle[];
  reacciones: ContenidoReaccionDetalle[];
}

export const EMPTY_RESUMEN: ContenidoInteraccionResumen = {
  views_count: 0,
  user_viewed: false,
  total_reactions: 0,
  reaction_counts: {},
  user_reactions: [],
};

// Deduplicación en memoria por sesión para evitar llamadas redundantes al registrar vista
const recordedViewsSession = new Set<string>();
let rpcUnavailableFlag = false;

function isMissingRpcError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    code === '42P01' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

export async function registrarVistaContenido(
  itemType: ContenidoItemType,
  itemId: string
): Promise<{ views_count: number } | null> {
  const cleanId = String(itemId || '').trim();
  if (!cleanId || rpcUnavailableFlag) return null;

  const key = `${itemType}:${cleanId}`;
  if (recordedViewsSession.has(key)) return null;
  recordedViewsSession.add(key);

  try {
    const { data, error } = await supabase.rpc('registrar_vista_contenido', {
      p_item_type: itemType,
      p_item_id: cleanId,
    });
    if (error) {
      if (isMissingRpcError(error)) {
        rpcUnavailableFlag = true;
      } else {
        recordedViewsSession.delete(key);
      }
      return null;
    }
    if (data?.ok) {
      return { views_count: Number(data.views_count || 0) };
    }
    return null;
  } catch {
    recordedViewsSession.delete(key);
    return null;
  }
}

export async function fetchContenidoInteraccionesResumen(
  itemType: ContenidoItemType,
  itemIds: string[]
): Promise<Record<string, ContenidoInteraccionResumen>> {
  const cleanIds = Array.from(
    new Set(itemIds.map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (cleanIds.length === 0 || rpcUnavailableFlag) return {};

  try {
    const { data, error } = await supabase.rpc('get_contenido_interacciones_resumen', {
      p_item_type: itemType,
      p_item_ids: cleanIds,
    });
    if (error) {
      if (isMissingRpcError(error)) {
        rpcUnavailableFlag = true;
      }
      return {};
    }
    if (data?.ok && data.items && typeof data.items === 'object') {
      const out: Record<string, ContenidoInteraccionResumen> = {};
      for (const id of cleanIds) {
        const raw = data.items[id];
        if (raw) {
          out[id] = {
            views_count: Number(raw.views_count || 0),
            user_viewed: Boolean(raw.user_viewed),
            total_reactions: Number(raw.total_reactions || 0),
            reaction_counts: raw.reaction_counts || {},
            user_reactions: Array.isArray(raw.user_reactions) ? raw.user_reactions : [],
          };
        } else {
          out[id] = { ...EMPTY_RESUMEN };
        }
      }
      return out;
    }
    return {};
  } catch {
    return {};
  }
}

export async function toggleReaccionContenido(
  itemType: ContenidoItemType,
  itemId: string,
  reactionType: PositiveReactionType
): Promise<{
  ok: boolean;
  active?: boolean;
  resumen?: ContenidoInteraccionResumen;
  missingMigration?: boolean;
  error?: string;
}> {
  const cleanId = String(itemId || '').trim();
  if (!cleanId) return { ok: false, error: 'Contenido inválido' };

  try {
    const { data, error } = await supabase.rpc('toggle_reaccion_contenido', {
      p_item_type: itemType,
      p_item_id: cleanId,
      p_reaction_type: reactionType,
    });

    if (error) {
      if (isMissingRpcError(error)) {
        rpcUnavailableFlag = true;
        return {
          ok: false,
          missingMigration: true,
          error: 'Activa la Migración SQL 71 para guardar vistas y reacciones en la base de datos.',
        };
      }
      return { ok: false, error: error.message || 'No se pudo registrar tu reacción.' };
    }

    if (!data?.ok) {
      return { ok: false, error: data?.error || 'No se pudo registrar tu reacción.' };
    }

    return {
      ok: true,
      active: Boolean(data.active),
      resumen: {
        views_count: Number(data.views_count || 0),
        user_viewed: true,
        total_reactions: Number(data.total_reactions || 0),
        reaction_counts: data.reaction_counts || {},
        user_reactions: Array.isArray(data.user_reactions) ? data.user_reactions : [],
      },
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error al registrar reacción.' };
  }
}

export async function fetchContenidoInteraccionesDetalle(
  itemType: ContenidoItemType,
  itemId: string
): Promise<{
  ok: boolean;
  data?: ContenidoInteraccionDetalle;
  error?: string;
}> {
  const cleanId = String(itemId || '').trim();
  if (!cleanId) return { ok: false, error: 'Contenido inválido' };

  try {
    const { data, error } = await supabase.rpc('get_contenido_interacciones_detalle', {
      p_item_type: itemType,
      p_item_id: cleanId,
    });

    if (error) {
      if (isMissingRpcError(error)) {
        return {
          ok: false,
          error: 'Aún no se ha ejecutado la Migración SQL 71 en la base de datos.',
        };
      }
      return { ok: false, error: error.message || 'No se pudo cargar el detalle.' };
    }

    if (!data?.ok) {
      return {
        ok: false,
        error: data?.error || 'No tienes permiso para ver este detalle.',
      };
    }

    return {
      ok: true,
      data: {
        vistas: Array.isArray(data.vistas) ? data.vistas : [],
        reacciones: Array.isArray(data.reacciones) ? data.reacciones : [],
      },
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error cargando el detalle.' };
  }
}
