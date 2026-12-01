import { formatFechaHoraSV, formatFechaSV, getElSalvadorIsoTimestamp } from './dateUtils';
import { isSolicitudFinalizada } from './solicitudLimite';

export interface SolicitudEstadoHistorialEntry {
  estado_anterior: string | null;
  estado_nuevo: string;
  fecha: string;
  usuario_nombre: string;
  usuario_email?: string | null;
  usuario_id?: string | null;
  comentario?: string | null;
}

export interface SolicitudMilestoneDates {
  fechaSolicitudIso: string | null;
  fechaSolicitudTexto: string;
  fechaAprobacionIso: string | null;
  fechaAprobacionTexto: string | null;
  aprobadoPor: string | null;
  fechaFinalizacionIso: string | null;
  fechaFinalizacionTexto: string | null;
  finalizadoPor: string | null;
}

export function isEstadoAprobado(estado?: string | null): boolean {
  const norm = (estado || '').trim().toLowerCase();
  return norm === 'aprobada' || norm === 'aprobado';
}

export function isEstadoRechazado(estado?: string | null): boolean {
  const norm = (estado || '').trim().toLowerCase();
  return norm === 'rechazada' || norm === 'rechazado';
}

export function normalizeSolicitudHistorial(raw: unknown): SolicitudEstadoHistorialEntry[] {
  let arr: any[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [];
    }
  }

  return arr
    .filter((item) => item && typeof item === 'object' && item.estado_nuevo)
    .map((item) => ({
      estado_anterior: item.estado_anterior ? String(item.estado_anterior) : null,
      estado_nuevo: String(item.estado_nuevo),
      fecha: String(item.fecha || getElSalvadorIsoTimestamp()),
      usuario_nombre: String(item.usuario_nombre || 'Sistema'),
      usuario_email: item.usuario_email ? String(item.usuario_email) : null,
      usuario_id: item.usuario_id ? String(item.usuario_id) : null,
      comentario: item.comentario ? String(item.comentario) : null,
    }))
    .sort((a, b) => {
      const ta = new Date(a.fecha).getTime();
      const tb = new Date(b.fecha).getTime();
      if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
      return ta - tb;
    });
}

function buildFallbackCreatedIso(solicitud: {
  created_at?: string | null;
  fecha_envio_completa?: string | null;
  fecha_solicitud?: string | null;
  hora_solicitud?: string | null;
}): string | null {
  if (solicitud.created_at) return solicitud.created_at;
  if (solicitud.fecha_solicitud) {
    const cleanDate = String(solicitud.fecha_solicitud).trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      const rawHora = (solicitud.hora_solicitud || '').trim();
      const match24 = rawHora.match(/^(\d{2}:\d{2})(?::(\d{2}))?$/);
      const timePart = match24 ? `${match24[1]}:${match24[2] || '00'}` : '00:00:00';
      return `${cleanDate}T${timePart}-06:00`;
    }
  }
  return null;
}

export function buildSolicitudTimeline(solicitud: {
  estado?: string | null;
  historial_estados?: unknown;
  created_at?: string | null;
  fecha_solicitud?: string | null;
  hora_solicitud?: string | null;
  fecha_envio_completa?: string | null;
  fecha_aprobacion?: string | null;
  aprobado_por?: string | null;
  fecha_finalizacion?: string | null;
  finalizado_por?: string | null;
  fecha_autorizacion?: string | null;
  autorizado_por?: string | null;
  motivo_rechazo?: string | null;
  updated_at?: string | null;
  solicitante_nombre?: string | null;
  solicitante_email?: string | null;
}): SolicitudEstadoHistorialEntry[] {
  const existing = normalizeSolicitudHistorial(solicitud.historial_estados);
  if (existing.length > 0) return existing;

  const synthetic: SolicitudEstadoHistorialEntry[] = [];
  const createdIso = buildFallbackCreatedIso(solicitud) || getElSalvadorIsoTimestamp();

  synthetic.push({
    estado_anterior: null,
    estado_nuevo: 'Pendiente',
    fecha: createdIso,
    usuario_nombre: (solicitud.solicitante_nombre || 'Solicitante').trim(),
    usuario_email: solicitud.solicitante_email || null,
    comentario: 'Solicitud registrada',
  });

  if (solicitud.fecha_aprobacion) {
    synthetic.push({
      estado_anterior: 'Pendiente',
      estado_nuevo: 'Aprobada',
      fecha: solicitud.fecha_aprobacion,
      usuario_nombre: solicitud.aprobado_por || solicitud.autorizado_por || 'Administración',
      comentario: null,
    });
  } else if (isEstadoAprobado(solicitud.estado) && (solicitud.fecha_autorizacion || solicitud.updated_at)) {
    synthetic.push({
      estado_anterior: 'Pendiente',
      estado_nuevo: solicitud.estado || 'Aprobada',
      fecha: solicitud.fecha_autorizacion || solicitud.updated_at || createdIso,
      usuario_nombre: solicitud.autorizado_por || 'Administración',
      comentario: null,
    });
  }

  if (solicitud.fecha_finalizacion) {
    synthetic.push({
      estado_anterior: solicitud.fecha_aprobacion ? 'Aprobada' : 'Pendiente',
      estado_nuevo: 'Finalizada',
      fecha: solicitud.fecha_finalizacion,
      usuario_nombre: solicitud.finalizado_por || solicitud.autorizado_por || 'Administración',
      comentario: null,
    });
  } else if (isSolicitudFinalizada(solicitud.estado)) {
    synthetic.push({
      estado_anterior: solicitud.fecha_aprobacion ? 'Aprobada' : 'Pendiente',
      estado_nuevo: solicitud.estado || 'Finalizada',
      fecha: solicitud.fecha_autorizacion || solicitud.updated_at || createdIso,
      usuario_nombre: solicitud.finalizado_por || solicitud.autorizado_por || 'Administración',
      comentario: null,
    });
  } else if (isEstadoRechazado(solicitud.estado)) {
    synthetic.push({
      estado_anterior: 'Pendiente',
      estado_nuevo: 'Rechazada',
      fecha: solicitud.updated_at || solicitud.fecha_autorizacion || createdIso,
      usuario_nombre: solicitud.autorizado_por || 'Administración',
      comentario: solicitud.motivo_rechazo || null,
    });
  } else if (
    solicitud.estado &&
    solicitud.estado.toLowerCase() !== 'pendiente' &&
    !isEstadoAprobado(solicitud.estado)
  ) {
    synthetic.push({
      estado_anterior: 'Pendiente',
      estado_nuevo: solicitud.estado,
      fecha: solicitud.updated_at || createdIso,
      usuario_nombre: solicitud.autorizado_por || 'Administración',
      comentario: null,
    });
  }

  return synthetic;
}

export function extractSolicitudMilestoneDates(solicitud: {
  estado?: string | null;
  historial_estados?: unknown;
  created_at?: string | null;
  fecha_solicitud?: string | null;
  hora_solicitud?: string | null;
  fecha_envio_completa?: string | null;
  fecha_aprobacion?: string | null;
  aprobado_por?: string | null;
  fecha_finalizacion?: string | null;
  finalizado_por?: string | null;
  fecha_autorizacion?: string | null;
  autorizado_por?: string | null;
  updated_at?: string | null;
}): SolicitudMilestoneDates {
  const history = normalizeSolicitudHistorial(solicitud.historial_estados);

  const fechaSolicitudIso = buildFallbackCreatedIso(solicitud);
  const fechaSolicitudTexto = solicitud.created_at
    ? formatFechaHoraSV(solicitud.created_at)
    : solicitud.fecha_solicitud
    ? `${formatFechaSV(solicitud.fecha_solicitud)}${solicitud.hora_solicitud ? ` ${solicitud.hora_solicitud}` : ''}`
    : solicitud.fecha_envio_completa || 'N/A';

  // Buscar fecha de aprobación: columna directa -> último registro 'Aprobada' en historial -> fecha_autorizacion si está Aprobada
  const lastAprobadaEntry = [...history].reverse().find((h) => isEstadoAprobado(h.estado_nuevo));
  const fechaAprobacionIso =
    solicitud.fecha_aprobacion ||
    lastAprobadaEntry?.fecha ||
    (isEstadoAprobado(solicitud.estado) ? solicitud.fecha_autorizacion || solicitud.updated_at || null : null);
  const aprobadoPor =
    solicitud.aprobado_por ||
    lastAprobadaEntry?.usuario_nombre ||
    (isEstadoAprobado(solicitud.estado) ? solicitud.autorizado_por || null : null);

  // Buscar fecha de finalización: columna directa -> último registro 'Finalizada'/'Entregada' en historial -> fecha_autorizacion/updated_at si está finalizada
  const lastFinalizadaEntry = [...history].reverse().find((h) => isSolicitudFinalizada(h.estado_nuevo));
  const fechaFinalizacionIso =
    solicitud.fecha_finalizacion ||
    lastFinalizadaEntry?.fecha ||
    (isSolicitudFinalizada(solicitud.estado) ? solicitud.fecha_autorizacion || solicitud.updated_at || null : null);
  const finalizadoPor =
    solicitud.finalizado_por ||
    lastFinalizadaEntry?.usuario_nombre ||
    (isSolicitudFinalizada(solicitud.estado) ? solicitud.autorizado_por || null : null);

  return {
    fechaSolicitudIso,
    fechaSolicitudTexto,
    fechaAprobacionIso,
    fechaAprobacionTexto: fechaAprobacionIso ? formatFechaHoraSV(fechaAprobacionIso) : null,
    aprobadoPor,
    fechaFinalizacionIso,
    fechaFinalizacionTexto: fechaFinalizacionIso ? formatFechaHoraSV(fechaFinalizacionIso) : null,
    finalizadoPor,
  };
}

export function createInitialHistorialEntry(params: {
  usuarioNombre: string;
  usuarioEmail?: string | null;
  usuarioId?: string | null;
  fechaIso?: string;
}): SolicitudEstadoHistorialEntry[] {
  return [
    {
      estado_anterior: null,
      estado_nuevo: 'Pendiente',
      fecha: params.fechaIso || getElSalvadorIsoTimestamp(),
      usuario_nombre: params.usuarioNombre || 'Solicitante',
      usuario_email: params.usuarioEmail || null,
      usuario_id: params.usuarioId || null,
      comentario: 'Solicitud registrada',
    },
  ];
}

export function buildStatusTransitionPayloads(params: {
  current: {
    estado?: string | null;
    historial_estados?: unknown;
    created_at?: string | null;
    fecha_solicitud?: string | null;
    hora_solicitud?: string | null;
    fecha_envio_completa?: string | null;
    fecha_aprobacion?: string | null;
    aprobado_por?: string | null;
    fecha_finalizacion?: string | null;
    finalizado_por?: string | null;
    fecha_autorizacion?: string | null;
    autorizado_por?: string | null;
    motivo_rechazo?: string | null;
    solicitante_nombre?: string | null;
    solicitante_email?: string | null;
  };
  newStatus: string;
  actor: {
    id?: string | null;
    nombre: string;
    email?: string | null;
  };
  motivoRechazo?: string | null;
}) {
  const nowIso = getElSalvadorIsoTimestamp();
  const { current, newStatus, actor } = params;
  const cleanMotivo = (params.motivoRechazo || '').trim();
  const actorName = (actor.nombre || actor.email || 'Administración Central').trim();

  // Base timeline (preserva historial previo o crea entrada inicial de registro)
  const baseHistory = buildSolicitudTimeline(current);
  const prevEstado = current.estado || 'Pendiente';

  const newEntry: SolicitudEstadoHistorialEntry = {
    estado_anterior: prevEstado,
    estado_nuevo: newStatus,
    fecha: nowIso,
    usuario_nombre: actorName,
    usuario_email: actor.email || null,
    usuario_id: actor.id || null,
    comentario: isEstadoRechazado(newStatus) ? cleanMotivo || 'No especificado' : null,
  };

  const nextHistory = [...baseHistory, newEntry];

  const legacyPayload: Record<string, any> = {
    estado: newStatus,
    updated_at: nowIso,
  };

  const extendedFields: Record<string, any> = {
    historial_estados: nextHistory,
  };

  if (isEstadoAprobado(newStatus)) {
    legacyPayload.autorizado_por = actorName;
    legacyPayload.fecha_autorizacion = nowIso;
    legacyPayload.motivo_rechazo = null;
    extendedFields.fecha_aprobacion = nowIso;
    extendedFields.aprobado_por = actorName;
  } else if (isSolicitudFinalizada(newStatus)) {
    legacyPayload.autorizado_por = current.autorizado_por || actorName;
    legacyPayload.fecha_autorizacion = nowIso;
    legacyPayload.motivo_rechazo = null;
    // Preservar fecha_aprobacion si ya fue aprobada anteriormente
    if (current.fecha_aprobacion) {
      extendedFields.fecha_aprobacion = current.fecha_aprobacion;
      extendedFields.aprobado_por = current.aprobado_por || current.autorizado_por || null;
    } else if (isEstadoAprobado(prevEstado) && current.fecha_autorizacion) {
      extendedFields.fecha_aprobacion = current.fecha_autorizacion;
      extendedFields.aprobado_por = current.autorizado_por || null;
    }
    extendedFields.fecha_finalizacion = nowIso;
    extendedFields.finalizado_por = actorName;
  } else if (isEstadoRechazado(newStatus)) {
    legacyPayload.motivo_rechazo = cleanMotivo || 'No especificado';
  } else if (newStatus === 'Pendiente') {
    legacyPayload.autorizado_por = null;
    legacyPayload.fecha_autorizacion = null;
    legacyPayload.motivo_rechazo = null;
    extendedFields.fecha_aprobacion = null;
    extendedFields.aprobado_por = null;
    extendedFields.fecha_finalizacion = null;
    extendedFields.finalizado_por = null;
  }

  return {
    nowIso,
    fullPayload: { ...legacyPayload, ...extendedFields },
    legacyPayload,
    nextHistory,
  };
}

export function isMissingAuditColumnError(err: any): boolean {
  const msg = String(err?.message || err?.details || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('historial_estados') ||
    msg.includes('fecha_aprobacion') ||
    msg.includes('fecha_finalizacion') ||
    msg.includes('aprobado_por') ||
    msg.includes('finalizado_por') ||
    (msg.includes('column') && msg.includes('does not exist')) ||
    msg.includes('schema cache')
  );
}
