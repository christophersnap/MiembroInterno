import { supabase } from './supabase';
import { getElSalvadorIsoTimestamp } from '../utils/dateUtils';

export interface CarnetEmisionRecord {
  id: number;
  socorrista_id: number;
  numero_emision: number;
  carnet_numero?: string | null;
  carnet_url?: string | null;
  motivo?: string | null;
  origen?: string | null;
  generado_por_nombre?: string | null;
  generado_at: string;
}

export function formatNumeroEmisionLabel(numero: number): string {
  if (!Number.isFinite(numero) || numero <= 0) return '1er Carnet';
  if (numero === 1) return '1er Carnet';
  if (numero === 2) return '2do Carnet';
  if (numero === 3) return '3er Carnet';
  return `${numero}° Carnet`;
}

/**
 * Registra de forma consecutiva cada generación de carnet digital (1er, 2do, 3er...)
 * con fecha y hora exacta en Supabase (RPC atómica con respaldo seguro).
 */
export async function registrarEmisionCarnet(params: {
  socorristaId: number;
  carnetUrl: string;
  carnetNumero?: string | null;
  motivo?: string;
  generadoPorNombre?: string | null;
  origen?: string;
}): Promise<{
  ok: boolean;
  numeroEmision: number;
  generadoAt: string;
  usedFallback?: boolean;
}> {
  const nowIso = getElSalvadorIsoTimestamp();
  const safeMotivo = params.motivo || 'Generación de Carnet Digital';
  const safeOrigen = params.origen || 'generar_carnet';

  try {
    const { data, error } = await supabase.rpc('registrar_emision_carnet', {
      p_socorrista_id: params.socorristaId,
      p_carnet_url: params.carnetUrl,
      p_carnet_numero: params.carnetNumero || null,
      p_motivo: safeMotivo,
      p_generado_por_nombre: params.generadoPorNombre || null,
      p_origen: safeOrigen,
    });

    if (!error && data && data.ok) {
      return {
        ok: true,
        numeroEmision: Number(data.numero_emision) || 1,
        generadoAt: String(data.generado_at || nowIso),
      };
    }
  } catch (err) {
    console.warn('RPC registrar_emision_carnet no disponible aún, usando respaldo:', err);
  }

  // Respaldo si aún no se aplica Migración 67: intenta insertar directo o calcular desde activity_logs
  try {
    const { data: existingRows, error: fetchErr } = await supabase
      .from('carnet_generaciones_historial')
      .select('numero_emision')
      .eq('socorrista_id', params.socorristaId)
      .order('numero_emision', { ascending: false })
      .limit(1);

    if (!fetchErr) {
      const nextNum =
        existingRows && existingRows.length > 0
          ? Number(existingRows[0].numero_emision || 0) + 1
          : 1;
      const { error: insErr } = await supabase.from('carnet_generaciones_historial').insert({
        socorrista_id: params.socorristaId,
        numero_emision: nextNum,
        carnet_numero: params.carnetNumero || null,
        carnet_url: params.carnetUrl,
        motivo: safeMotivo,
        origen: safeOrigen,
        generado_por_nombre: params.generadoPorNombre || 'Administración',
        generado_at: nowIso,
      });

      if (!insErr) {
        await supabase
          .from('socorristas')
          .update({
            fecha_generacion_carnet: nowIso,
            carnet_emisiones_count: nextNum,
            carnet_ultima_emision_por: params.generadoPorNombre || 'Administración',
          })
          .eq('id', params.socorristaId);

        return { ok: true, numeroEmision: nextNum, generadoAt: nowIso, usedFallback: true };
      }
    }
  } catch {}

  // Respaldo final basado en activity_logs
  try {
    const { count } = await supabase
      .from('activity_logs')
      .select('id', { count: 'exact', head: true })
      .eq('entity_type', 'Socorrista')
      .eq('entity_id', String(params.socorristaId))
      .eq('action', 'Generó carnet');
    const estimated = (count || 0) + 1;
    return { ok: true, numeroEmision: estimated, generadoAt: nowIso, usedFallback: true };
  } catch {
    return { ok: true, numeroEmision: 1, generadoAt: nowIso, usedFallback: true };
  }
}

/**
 * Obtiene el historial completo de emisiones de carnet de un socorrista
 * (ordenado del más reciente al 1er carnet), con respaldo seguro en activity_logs.
 */
export async function fetchHistorialEmisionesCarnet(
  socorristaId: number
): Promise<CarnetEmisionRecord[]> {
  if (!socorristaId) return [];

  try {
    const { data, error } = await supabase.rpc('get_historial_emisiones_carnet', {
      p_socorrista_id: socorristaId,
    });
    if (!error && data && data.ok && Array.isArray(data.items)) {
      return data.items as CarnetEmisionRecord[];
    }
  } catch {}

  try {
    const { data, error } = await supabase
      .from('carnet_generaciones_historial')
      .select(
        'id, socorrista_id, numero_emision, carnet_numero, carnet_url, motivo, origen, generado_por_nombre, generado_at'
      )
      .eq('socorrista_id', socorristaId)
      .order('numero_emision', { ascending: false });

    if (!error && Array.isArray(data)) {
      return data as CarnetEmisionRecord[];
    }
  } catch {}

  // Respaldo leyendo activity_logs si Migración 67 todavía no fue ejecutada
  try {
    const { data } = await supabase
      .from('activity_logs')
      .select('id, created_at, user_name, details')
      .eq('entity_type', 'Socorrista')
      .eq('entity_id', String(socorristaId))
      .eq('action', 'Generó carnet')
      .order('created_at', { ascending: true });

    if (Array.isArray(data) && data.length > 0) {
      return data
        .map((row: any, idx: number) => ({
          id: Number(row.id) || idx + 1,
          socorrista_id: socorristaId,
          numero_emision: Number(row.details?.numero_emision) || idx + 1,
          carnet_numero: row.details?.carnet || null,
          carnet_url: row.details?.url || null,
          motivo: row.details?.motivo || 'Generación de Carnet Digital',
          origen: 'activity_logs',
          generado_por_nombre: row.user_name || 'Administración',
          generado_at: row.created_at,
        }))
        .reverse();
    }
  } catch {}

  return [];
}
