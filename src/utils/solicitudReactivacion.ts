import { supabase } from '../lib/supabase';
import { logActivity } from '../lib/logger';
import { getElSalvadorIsoTimestamp } from './dateUtils';
import {
  SolicitudEstadoHistorialEntry,
  normalizeSolicitudHistorial,
} from './solicitudHistorial';

export type TipoSolicitudReactivable = 'compra' | 'combustible' | 'carnet';

export interface ReactivacionFields {
  reactivacion_solicitada?: boolean | null;
  reactivacion_motivo?: string | null;
  reactivacion_solicitada_por?: string | null;
  reactivacion_solicitada_at?: string | null;
  reactivado_por?: string | null;
  reactivado_at?: string | null;
}

export function normalizeEstadoSolicitud(estado?: string | null): string {
  return String(estado || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export function isSolicitudFinalizadaEstado(estado?: string | null): boolean {
  const norm = normalizeEstadoSolicitud(estado);
  return (
    norm === 'finalizada' ||
    norm === 'finalizado' ||
    norm === 'completada' ||
    norm === 'completado' ||
    norm === 'entregada' ||
    norm === 'entregado'
  );
}

export function isSolicitudCanceladaEstado(estado?: string | null): boolean {
  const norm = normalizeEstadoSolicitud(estado);
  return norm === 'cancelada' || norm === 'cancelado';
}

/**
 * Retorna true si la solicitud (combustible, mantenimiento/compra o carnet)
 * ya está en estado Finalizado/Completado/Entregado o Cancelado.
 */
export function isSolicitudFinalizadaOCancelada(estado?: string | null): boolean {
  return isSolicitudFinalizadaEstado(estado) || isSolicitudCanceladaEstado(estado);
}

export function getReactivacionTargetStates(tipo: TipoSolicitudReactivable): {
  value: string;
  label: string;
}[] {
  if (tipo === 'carnet') {
    return [
      { value: 'Pendiente', label: 'Pendiente (revisión inicial)' },
      { value: 'En revisión', label: 'En revisión' },
      { value: 'Observada', label: 'Observada (requiere corrección)' },
      { value: 'Aprobada', label: 'Aprobada / Aceptada' },
    ];
  }
  if (tipo === 'combustible') {
    return [
      { value: 'Pendiente', label: 'Pendiente' },
      { value: 'En Proceso', label: 'En Proceso' },
      { value: 'Aprobada', label: 'Aprobada' },
    ];
  }
  return [
    { value: 'Pendiente', label: 'Pendiente' },
    { value: 'En Proceso de Compra', label: 'En Proceso de Compra / Mantenimiento' },
    { value: 'Aprobada', label: 'Aprobada' },
  ];
}

function isMissingRpcOrColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || err.details || '').toLowerCase();
  return (
    code === '42883' ||
    code === '42703' ||
    code === 'PGRST202' ||
    code === 'PGRST204' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function getTableAndColumns(tipo: TipoSolicitudReactivable) {
  if (tipo === 'carnet') {
    return {
      table: 'solicitudes_carnet',
      statusCol: 'estado_solicitud',
      entityLabel: 'SolicitudCarnet',
    };
  }
  if (tipo === 'combustible') {
    return {
      table: 'solicitudes_combustible',
      statusCol: 'estado',
      entityLabel: 'SolicitudCombustible',
    };
  }
  return {
    table: 'solicitudes_compra',
    statusCol: 'estado',
    entityLabel: 'SolicitudCompra',
  };
}

export async function requestSolicitudReactivacion(params: {
  tipo: TipoSolicitudReactivable;
  id: string | number;
  folio?: string;
  motivo: string;
  actor: {
    id?: string | null;
    nombre: string;
    email?: string | null;
  };
  currentEstado?: string | null;
  currentHistorial?: unknown;
  currentObservaciones?: string | null;
  isConfigFallbackCarnet?: boolean;
  configClave?: string;
  configRawValue?: Record<string, any>;
}): Promise<{ ok: boolean; error?: string; warning?: string }> {
  const cleanMotivo = params.motivo.trim();
  if (!cleanMotivo) {
    return { ok: false, error: 'Debes indicar el motivo para solicitar la reactivación.' };
  }

  const nowIso = getElSalvadorIsoTimestamp();
  const { table, entityLabel } = getTableAndColumns(params.tipo);

  // Caso especial: solicitud de carnet almacenada en configuracion fallback
  if (params.tipo === 'carnet' && params.isConfigFallbackCarnet && params.configClave) {
    const existingHist = normalizeSolicitudHistorial(
      params.currentHistorial ?? params.configRawValue?.historial_estados
    );
    const nextValue = {
      ...(params.configRawValue || {}),
      reactivacion_solicitada: true,
      reactivacion_motivo: cleanMotivo,
      reactivacion_solicitada_por: params.actor.nombre,
      reactivacion_solicitada_at: nowIso,
      historial_estados: [
        ...existingHist,
        {
          estado_anterior: params.currentEstado || 'Cerrada',
          estado_nuevo: 'Reactivación solicitada',
          fecha: nowIso,
          usuario_id: params.actor.id || null,
          usuario_nombre: params.actor.nombre,
          usuario_email: params.actor.email || null,
          tipo_evento: 'reactivacion_solicitada',
          comentario: `Solicitud de reactivación: ${cleanMotivo}`,
        },
      ],
      updated_at: nowIso,
    };
    const { error } = await supabase
      .from('configuracion')
      .upsert({ clave: params.configClave, valor: JSON.stringify(nextValue) }, { onConflict: 'clave' });
    if (error) {
      return { ok: false, error: error.message || 'No se pudo registrar la solicitud de reactivación.' };
    }
    await logActivity('Solicitó reactivación de solicitud cerrada', entityLabel, params.folio || String(params.id), {
      tipo: params.tipo,
      motivo: cleanMotivo,
    });
    window.dispatchEvent(new Event('solicitudes_updated'));
    return { ok: true };
  }

  // 1. Intentar vía RPC segura (funciona incluso sin permiso UPDATE en tabla cerrada)
  const { error: rpcErr } = await supabase.rpc('solicitar_reactivacion_solicitud', {
    p_tipo: params.tipo,
    p_id: String(params.id),
    p_motivo: cleanMotivo,
  });

  if (!rpcErr) {
    await logActivity('Solicitó reactivación de solicitud cerrada', entityLabel, params.folio || String(params.id), {
      tipo: params.tipo,
      motivo: cleanMotivo,
    });
    window.dispatchEvent(new Event('solicitudes_updated'));
    return { ok: true };
  }

  if (!isMissingRpcOrColumnError(rpcErr)) {
    return {
      ok: false,
      error: rpcErr.message || 'No se pudo registrar la solicitud de reactivación.',
    };
  }

  // 2. Fallback directo a la tabla si aún no se ha ejecutado la migración 79
  const payload: Record<string, any> = {
    reactivacion_solicitada: true,
    reactivacion_motivo: cleanMotivo,
    reactivacion_solicitada_por: params.actor.nombre,
    reactivacion_solicitada_at: nowIso,
    updated_at: nowIso,
  };

  if (params.tipo !== 'carnet') {
    const hist: SolicitudEstadoHistorialEntry[] = [
      ...normalizeSolicitudHistorial(params.currentHistorial),
      {
        estado_anterior: params.currentEstado || 'Cerrada',
        estado_nuevo: `${params.currentEstado || 'Cerrada'} (Reactivación solicitada)`,
        fecha: nowIso,
        usuario_id: params.actor.id || null,
        usuario_nombre: params.actor.nombre,
        usuario_email: params.actor.email || null,
        comentario: `Solicitud de reactivación: ${cleanMotivo}`,
      },
    ];
    payload.historial_estados = hist;
  }

  const { error: updErr } = await supabase.from(table).update(payload).eq('id', params.id);
  if (updErr) {
    if (isMissingRpcOrColumnError(updErr)) {
      return {
        ok: false,
        error:
          'Ejecuta la migración SQL 79_acceso_solicitud_carnet_y_reactivacion_solicitudes.sql en Supabase para habilitar las solicitudes de reactivación.',
      };
    }
    return { ok: false, error: updErr.message || 'No se pudo solicitar la reactivación.' };
  }

  await logActivity('Solicitó reactivación de solicitud cerrada', entityLabel, params.folio || String(params.id), {
    tipo: params.tipo,
    motivo: cleanMotivo,
  });
  window.dispatchEvent(new Event('solicitudes_updated'));
  return { ok: true };
}

export async function reactivateClosedSolicitud(params: {
  tipo: TipoSolicitudReactivable;
  id: string | number;
  folio?: string;
  nuevoEstado: string;
  motivo?: string;
  actor: {
    id?: string | null;
    nombre: string;
    email?: string | null;
  };
  currentEstado?: string | null;
  currentHistorial?: unknown;
  currentObservaciones?: string | null;
  isConfigFallbackCarnet?: boolean;
  configClave?: string;
  configRawValue?: Record<string, any>;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanEstado = params.nuevoEstado.trim() || 'Pendiente';
  const cleanMotivo = (params.motivo || '').trim();
  const nowIso = getElSalvadorIsoTimestamp();
  const { table, statusCol, entityLabel } = getTableAndColumns(params.tipo);

  if (params.tipo === 'carnet' && params.isConfigFallbackCarnet && params.configClave) {
    const existingHist = normalizeSolicitudHistorial(
      params.currentHistorial ?? params.configRawValue?.historial_estados
    );
    const nextValue = {
      ...(params.configRawValue || {}),
      estado_solicitud: cleanEstado,
      reactivacion_solicitada: false,
      reactivado_por: params.actor.nombre,
      reactivado_at: nowIso,
      observaciones: cleanMotivo
        ? [params.currentObservaciones, `Reactivada por ${params.actor.nombre}: ${cleanMotivo}`]
            .filter(Boolean)
            .join('\n')
        : params.currentObservaciones || null,
      historial_estados: [
        ...existingHist,
        {
          estado_anterior: params.currentEstado || 'Cerrada',
          estado_nuevo: cleanEstado,
          fecha: nowIso,
          usuario_id: params.actor.id || null,
          usuario_nombre: params.actor.nombre,
          usuario_email: params.actor.email || null,
          tipo_evento: 'reactivacion',
          observacion: cleanEstado === 'Observada' ? cleanMotivo || null : null,
          comentario: cleanMotivo
            ? `Reactivada desde ${params.currentEstado || 'Cerrada'}: ${cleanMotivo}`
            : `Reactivada desde ${params.currentEstado || 'Cerrada'}`,
        },
      ],
      updated_at: nowIso,
    };
    const { error } = await supabase
      .from('configuracion')
      .upsert({ clave: params.configClave, valor: JSON.stringify(nextValue) }, { onConflict: 'clave' });
    if (error) {
      return { ok: false, error: error.message || 'No se pudo reactivar la solicitud.' };
    }
    await logActivity(`Reactivó solicitud cerrada a ${cleanEstado}`, entityLabel, params.folio || String(params.id), {
      tipo: params.tipo,
      estado_anterior: params.currentEstado,
      estado_nuevo: cleanEstado,
      motivo: cleanMotivo || null,
    });
    window.dispatchEvent(new Event('solicitudes_updated'));
    return { ok: true };
  }

  // 1. Intentar vía RPC segura (valida permiso reactivar_solicitudes en servidor)
  const { error: rpcErr } = await supabase.rpc('reactivar_solicitud_cerrada', {
    p_tipo: params.tipo,
    p_id: String(params.id),
    p_nuevo_estado: cleanEstado,
    p_motivo: cleanMotivo || null,
  });

  if (!rpcErr) {
    await logActivity(`Reactivó solicitud cerrada a ${cleanEstado}`, entityLabel, params.folio || String(params.id), {
      tipo: params.tipo,
      estado_anterior: params.currentEstado,
      estado_nuevo: cleanEstado,
      motivo: cleanMotivo || null,
    });
    window.dispatchEvent(new Event('solicitudes_updated'));
    return { ok: true };
  }

  if (!isMissingRpcOrColumnError(rpcErr)) {
    return {
      ok: false,
      error: rpcErr.message || 'No se pudo reactivar la solicitud cerrada.',
    };
  }

  // 2. Fallback directo a la tabla
  const fullPayload: Record<string, any> = {
    [statusCol]: cleanEstado,
    reactivacion_solicitada: false,
    reactivado_por: params.actor.nombre,
    reactivado_at: nowIso,
    updated_at: nowIso,
  };

  if (params.tipo === 'carnet') {
    if (cleanMotivo) {
      fullPayload.observaciones = [
        params.currentObservaciones,
        `[Reactivada por ${params.actor.nombre}]: ${cleanMotivo}`,
      ]
        .filter(Boolean)
        .join('\n');
    }
  } else {
    const hist: SolicitudEstadoHistorialEntry[] = [
      ...normalizeSolicitudHistorial(params.currentHistorial),
      {
        estado_anterior: params.currentEstado || 'Cerrada',
        estado_nuevo: cleanEstado,
        fecha: nowIso,
        usuario_id: params.actor.id || null,
        usuario_nombre: params.actor.nombre,
        usuario_email: params.actor.email || null,
        comentario: cleanMotivo
          ? `Reactivada desde ${params.currentEstado || 'Cerrada'}: ${cleanMotivo}`
          : `Reactivada desde ${params.currentEstado || 'Cerrada'}`,
      },
    ];
    fullPayload.historial_estados = hist;
  }

  let { error: updErr } = await supabase.from(table).update(fullPayload).eq('id', params.id);
  if (updErr && isMissingRpcOrColumnError(updErr)) {
    const minimalPayload: Record<string, any> = {
      [statusCol]: cleanEstado,
      updated_at: nowIso,
    };
    if (params.tipo === 'carnet' && cleanMotivo) {
      minimalPayload.observaciones = fullPayload.observaciones;
    }
    const retry = await supabase.from(table).update(minimalPayload).eq('id', params.id);
    updErr = retry.error;
  }

  if (updErr) {
    return { ok: false, error: updErr.message || 'No se pudo reactivar la solicitud.' };
  }

  await logActivity(`Reactivó solicitud cerrada a ${cleanEstado}`, entityLabel, params.folio || String(params.id), {
    tipo: params.tipo,
    estado_anterior: params.currentEstado,
    estado_nuevo: cleanEstado,
    motivo: cleanMotivo || null,
  });
  window.dispatchEvent(new Event('solicitudes_updated'));
  return { ok: true };
}
