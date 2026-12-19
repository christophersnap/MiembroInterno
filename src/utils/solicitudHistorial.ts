import { formatFechaHoraSV, formatFechaSV, getElSalvadorIsoTimestamp } from './dateUtils';
import { isSolicitudFinalizada } from './solicitudLimite';

export interface SolicitudEstadoHistorialEntry {
  estado_anterior: string | null;
  estado_nuevo: string;
  fecha: string;
  usuario_nombre: string;
  usuario_email?: string | null;
  usuario_id?: string | null;
  tipo_evento?:
    | 'creacion'
    | 'cambio_estado'
    | 'observacion'
    | 'correccion'
    | 'cancelacion'
    | 'reactivacion_solicitada'
    | 'reactivacion'
    | string
    | null;
  observacion?: string | null;
  observacion_resuelta?: string | null;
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
      tipo_evento: item.tipo_evento ? String(item.tipo_evento) : null,
      observacion: item.observacion ? String(item.observacion) : null,
      observacion_resuelta: item.observacion_resuelta ? String(item.observacion_resuelta) : null,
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
    msg.includes('fecha_solicitud_original') ||
    msg.includes('ultima_observacion') ||
    msg.includes('fue_observada') ||
    msg.includes('fecha_aprobacion') ||
    msg.includes('fecha_finalizacion') ||
    msg.includes('aprobado_por') ||
    msg.includes('finalizado_por') ||
    (msg.includes('column') && msg.includes('does not exist')) ||
    msg.includes('schema cache')
  );
}

export function isAdminRole(role?: string | null): boolean {
  const r = String(role || '').trim().toLowerCase();
  return r === 'admin' || r === 'superadmin' || r === 'super_admin';
}

export function resolveCarnetActor(params: {
  role?: string | null;
  userName?: string | null;
  userEmail?: string | null;
  fallback?: string;
}): { nombre: string; email: string | null } {
  if (isAdminRole(params.role)) {
    return { nombre: 'Admin', email: null };
  }
  const cleanName = String(params.userName || '').trim();
  const cleanEmail = String(params.userEmail || '').trim() || null;
  return {
    nombre: cleanName || params.fallback || 'Usuario',
    email: cleanEmail,
  };
}

const ADMIN_GENERIC_LABELS = new Set([
  'admin',
  'administrador',
  'administracion',
  'administración',
  'superadmin',
  'super admin',
  'super_admin',
  'administrador del sistema',
]);

export function isLikelyAdminIdentity(
  rawName?: string | null,
  rawEmail?: string | null,
  opts?: {
    usuarioId?: string | null;
    isAdminEvent?: boolean;
    adminTokens?: Set<string>;
  }
): boolean {
  const name = String(rawName || '').trim();
  const email = String(rawEmail || '').trim();
  const nameLower = name.toLowerCase();
  const emailLower = email.toLowerCase();
  const uidLower = String(opts?.usuarioId || '').trim().toLowerCase();
  const tokens = opts?.adminTokens;

  if (tokens && tokens.size > 0) {
    if (uidLower && tokens.has(uidLower)) return true;
    if (emailLower && tokens.has(emailLower)) return true;
    if (nameLower && tokens.has(nameLower)) return true;
  }

  if (nameLower && ADMIN_GENERIC_LABELS.has(nameLower)) return true;
  if (emailLower && (emailLower.startsWith('admin@') || emailLower.includes('.admin@'))) return true;
  if (nameLower && (nameLower.startsWith('admin@') || nameLower.includes('.admin@'))) return true;

  // En eventos de revisión/gestión administrativa, si por historial legado quedó un correo en lugar de nombre, mostrar siempre 'Admin'
  if (opts?.isAdminEvent && (name.includes('@') || (!name && Boolean(email)))) {
    return true;
  }

  return false;
}

export function sanitizeCarnetActorName(
  rawName?: string | null,
  rawEmail?: string | null,
  opts?: {
    usuarioId?: string | null;
    isAdminEvent?: boolean;
    fallback?: string;
    adminTokens?: Set<string>;
  }
): string {
  const name = String(rawName || '').trim();
  if (isLikelyAdminIdentity(name, rawEmail, opts)) {
    return 'Admin';
  }
  if (!name) {
    return opts?.fallback || 'Admin';
  }
  // Nunca mostrar un correo electrónico crudo como nombre visible en historial de carnet
  if (name.includes('@')) {
    return opts?.fallback || 'Admin';
  }
  return name;
}

export interface CarnetSolicitudTimelineSource {
  estado_solicitud?: string | null;
  fecha_solicitud?: string | null;
  fecha_solicitud_original?: string | null;
  historial_estados?: unknown;
  solicitado_por?: string | null;
  solicitado_por_email?: string | null;
  revisado_por?: string | null;
  fecha_revision?: string | null;
  observaciones?: string | null;
  ultima_observacion?: string | null;
  ultima_observacion_at?: string | null;
  ultima_observacion_por?: string | null;
  nota_correccion?: string | null;
  fecha_correccion?: string | null;
  motivo_cancelacion?: string | null;
  cancelado_por?: string | null;
  fecha_cancelacion?: string | null;
  es_lote?: boolean;
}

function isAdministrativeCarnetEvent(entry: {
  tipo_evento?: string | null;
  estado_nuevo?: string | null;
}): boolean {
  const tipo = String(entry.tipo_evento || '').toLowerCase();
  if (tipo === 'observacion' || tipo === 'cambio_estado' || tipo === 'reactivacion') return true;
  const est = String(entry.estado_nuevo || '').toLowerCase();
  return (
    est === 'observada' ||
    est === 'en revisión' ||
    est === 'aprobada' ||
    est === 'aceptada' ||
    est === 'en impresión' ||
    est === 'lista para entrega' ||
    est === 'completado' ||
    est === 'completada' ||
    est === 'finalizada' ||
    est === 'rechazada'
  );
}

export function buildCarnetSolicitudTimeline(
  solicitud: CarnetSolicitudTimelineSource,
  adminTokens?: Set<string>
): SolicitudEstadoHistorialEntry[] {
  const sanitizeEntry = (entry: SolicitudEstadoHistorialEntry): SolicitudEstadoHistorialEntry => {
    const isAdminEvt = isAdministrativeCarnetEvent(entry);
    const isAdminActor = isLikelyAdminIdentity(entry.usuario_nombre, entry.usuario_email, {
      usuarioId: entry.usuario_id,
      isAdminEvent: isAdminEvt,
      adminTokens,
    });
    const safeName = sanitizeCarnetActorName(entry.usuario_nombre, entry.usuario_email, {
      usuarioId: entry.usuario_id,
      isAdminEvent: isAdminEvt,
      fallback: isAdminEvt ? 'Admin' : 'Solicitante',
      adminTokens,
    });
    return {
      ...entry,
      usuario_nombre: safeName,
      usuario_email: isAdminActor || safeName === 'Admin' ? null : entry.usuario_email || null,
    };
  };

  const existing = normalizeSolicitudHistorial(solicitud.historial_estados);
  if (existing.length > 0) return existing.map(sanitizeEntry);

  const originalDate =
    solicitud.fecha_solicitud_original ||
    solicitud.fecha_solicitud ||
    getElSalvadorIsoTimestamp();
  const currentEstado = (solicitud.estado_solicitud || 'Pendiente').trim();
  const synthetic: SolicitudEstadoHistorialEntry[] = [
    {
      estado_anterior: null,
      estado_nuevo: 'Pendiente',
      fecha: originalDate,
      usuario_nombre: (solicitud.solicitado_por || 'Solicitante').trim(),
      usuario_email: solicitud.solicitado_por_email || null,
      tipo_evento: 'creacion',
      observacion: null,
      observacion_resuelta: null,
      comentario: solicitud.es_lote
        ? 'Solicitud de carnet registrada en lote'
        : 'Solicitud de carnet registrada',
    },
  ];

  const prevObs = (solicitud.ultima_observacion || '').trim();
  if (prevObs && currentEstado !== 'Observada') {
    synthetic.push({
      estado_anterior: 'Pendiente',
      estado_nuevo: 'Observada',
      fecha: solicitud.ultima_observacion_at || solicitud.fecha_correccion || originalDate,
      usuario_nombre: (solicitud.ultima_observacion_por || 'Admin').trim(),
      tipo_evento: 'observacion',
      observacion: prevObs,
      observacion_resuelta: null,
      comentario: prevObs,
    });
  }

  if (solicitud.fecha_correccion) {
    synthetic.push({
      estado_anterior: 'Observada',
      estado_nuevo: 'Pendiente',
      fecha: solicitud.fecha_correccion,
      usuario_nombre: (solicitud.solicitado_por || 'Solicitante').trim(),
      usuario_email: solicitud.solicitado_por_email || null,
      tipo_evento: 'correccion',
      observacion: null,
      observacion_resuelta: prevObs || null,
      comentario:
        (solicitud.nota_correccion || '').trim() || 'Corrección enviada por el solicitante',
    });
  }

  const estadoLower = currentEstado.toLowerCase();
  if (estadoLower === 'observada') {
    const activeObs = (solicitud.observaciones || solicitud.ultima_observacion || '').trim() || null;
    synthetic.push({
      estado_anterior: 'Pendiente',
      estado_nuevo: 'Observada',
      fecha: solicitud.fecha_revision || solicitud.ultima_observacion_at || originalDate,
      usuario_nombre: (solicitud.revisado_por || solicitud.ultima_observacion_por || 'Admin').trim(),
      tipo_evento: 'observacion',
      observacion: activeObs,
      observacion_resuelta: null,
      comentario: activeObs || 'Solicitud marcada como Observada',
    });
  } else if (estadoLower === 'cancelada' || estadoLower === 'cancelado') {
    synthetic.push({
      estado_anterior: 'Pendiente',
      estado_nuevo: currentEstado,
      fecha: solicitud.fecha_cancelacion || solicitud.fecha_revision || originalDate,
      usuario_nombre: (solicitud.cancelado_por || solicitud.revisado_por || 'Solicitante').trim(),
      tipo_evento: 'cancelacion',
      observacion: null,
      observacion_resuelta: null,
      comentario: (solicitud.motivo_cancelacion || solicitud.observaciones || '').trim() || 'Solicitud cancelada',
    });
  } else if (estadoLower !== 'pendiente') {
    const obsNote = (solicitud.observaciones || '').trim() || null;
    synthetic.push({
      estado_anterior: 'Pendiente',
      estado_nuevo: currentEstado,
      fecha: solicitud.fecha_revision || originalDate,
      usuario_nombre: (solicitud.revisado_por || 'Admin').trim(),
      tipo_evento: 'cambio_estado',
      observacion: obsNote,
      observacion_resuelta: null,
      comentario: obsNote,
    });
  }

  return synthetic
    .map(sanitizeEntry)
    .sort((a, b) => {
      const ta = new Date(a.fecha).getTime();
      const tb = new Date(b.fecha).getTime();
      if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
      return ta - tb;
    });
}

export function appendCarnetHistorialEntry(
  current: CarnetSolicitudTimelineSource,
  entry: Omit<SolicitudEstadoHistorialEntry, 'fecha'> & { fecha?: string },
  adminTokens?: Set<string>
): SolicitudEstadoHistorialEntry[] {
  const base = buildCarnetSolicitudTimeline(current, adminTokens);
  const isAdminEvt = isAdministrativeCarnetEvent(entry);
  const isAdminActor = isLikelyAdminIdentity(entry.usuario_nombre, entry.usuario_email, {
    usuarioId: entry.usuario_id,
    isAdminEvent: isAdminEvt,
    adminTokens,
  });
  return [
    ...base,
    {
      estado_anterior: entry.estado_anterior ?? current.estado_solicitud ?? 'Pendiente',
      estado_nuevo: entry.estado_nuevo,
      fecha: entry.fecha || getElSalvadorIsoTimestamp(),
      usuario_nombre: isAdminActor ? 'Admin' : entry.usuario_nombre || 'Admin',
      usuario_email: isAdminActor ? null : entry.usuario_email || null,
      usuario_id: entry.usuario_id || null,
      tipo_evento: entry.tipo_evento || 'cambio_estado',
      observacion: entry.observacion || null,
      observacion_resuelta: entry.observacion_resuelta || null,
      comentario: entry.comentario || null,
    },
  ];
}

export interface CarnetObservacionResumen {
  fecha: string;
  texto: string;
  revisadoPor: string;
  estado: string;
  resuelta: boolean;
}

export function extractCarnetObservacionesHistorial(
  solicitud: CarnetSolicitudTimelineSource,
  adminTokens?: Set<string>
): CarnetObservacionResumen[] {
  const timeline = buildCarnetSolicitudTimeline(solicitud, adminTokens);
  const items: CarnetObservacionResumen[] = [];
  const seenKey = new Set<string>();

  timeline.forEach((entry, index) => {
    const isObsEvent =
      entry.tipo_evento === 'observacion' ||
      entry.estado_nuevo.toLowerCase() === 'observada' ||
      Boolean(entry.observacion_resuelta);

    if (!isObsEvent) return;

    if (entry.tipo_evento === 'correccion' && entry.observacion_resuelta) {
      const clean = entry.observacion_resuelta.trim();
      const key = clean.toLowerCase();
      if (clean && !seenKey.has(key)) {
        seenKey.add(key);
        items.push({
          fecha: entry.fecha,
          texto: clean,
          revisadoPor: sanitizeCarnetActorName(solicitud.ultima_observacion_por, null, {
            isAdminEvent: true,
            fallback: 'Admin',
            adminTokens,
          }),
          estado: 'Observada',
          resuelta: true,
        });
      }
      return;
    }

    const obsText = (entry.observacion || entry.comentario || '').trim();
    if (!obsText) return;
    const hasLaterCorrectionOrAdvance = timeline
      .slice(index + 1)
      .some(
        (later) =>
          later.tipo_evento === 'correccion' ||
          later.estado_nuevo.toLowerCase() !== 'observada'
      );
    const key = `${obsText.toLowerCase()}|${entry.fecha.slice(0, 16)}`;
    if (!seenKey.has(obsText.toLowerCase()) && !seenKey.has(key)) {
      seenKey.add(obsText.toLowerCase());
      seenKey.add(key);
      items.push({
        fecha: entry.fecha,
        texto: obsText,
        revisadoPor: sanitizeCarnetActorName(entry.usuario_nombre, entry.usuario_email, {
          usuarioId: entry.usuario_id,
          isAdminEvent: true,
          fallback: 'Admin',
          adminTokens,
        }),
        estado: entry.estado_nuevo,
        resuelta: hasLaterCorrectionOrAdvance || (solicitud.estado_solicitud || '').toLowerCase() !== 'observada',
      });
    }
  });

  // Fallback si existe ultima_observacion y no apareció en timeline
  const fallbackObs = (solicitud.ultima_observacion || '').trim();
  if (fallbackObs && !seenKey.has(fallbackObs.toLowerCase())) {
    items.push({
      fecha: solicitud.ultima_observacion_at || solicitud.fecha_correccion || solicitud.fecha_solicitud || '',
      texto: fallbackObs,
      revisadoPor: sanitizeCarnetActorName(solicitud.ultima_observacion_por, null, {
        isAdminEvent: true,
        fallback: 'Admin',
        adminTokens,
      }),
      estado: 'Observada',
      resuelta: (solicitud.estado_solicitud || '').toLowerCase() !== 'observada',
    });
  }

  return items;
}


