import React from 'react';
import { Clock, User, ArrowRight, History } from 'lucide-react';
import {
  buildSolicitudTimeline,
  extractSolicitudMilestoneDates,
  isEstadoAprobado,
  isEstadoRechazado,
} from '../../utils/solicitudHistorial';
import { isSolicitudFinalizada } from '../../utils/solicitudLimite';
import { formatFechaHoraSV } from '../../utils/dateUtils';

interface SolicitudHistorialProcesosProps {
  solicitud: {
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
  };
  compact?: boolean;
}

function getStatusDotColor(estado: string): string {
  if (isSolicitudFinalizada(estado)) return 'bg-emerald-600';
  if (isEstadoAprobado(estado)) return 'bg-blue-600';
  if (isEstadoRechazado(estado)) return 'bg-rose-500';
  const norm = estado.toLowerCase();
  if (norm.includes('proceso')) return 'bg-sky-500';
  return 'bg-amber-500';
}

function getStatusBadgeClass(estado: string): string {
  if (isSolicitudFinalizada(estado)) {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  }
  if (isEstadoAprobado(estado)) {
    return 'bg-blue-50 text-blue-800 border-blue-200';
  }
  if (isEstadoRechazado(estado)) {
    return 'bg-rose-50 text-rose-800 border-rose-200';
  }
  if (estado.toLowerCase().includes('proceso')) {
    return 'bg-sky-50 text-sky-800 border-sky-200';
  }
  return 'bg-amber-50 text-amber-800 border-amber-200';
}

export default function SolicitudHistorialProcesos({
  solicitud,
  compact = false,
}: SolicitudHistorialProcesosProps) {
  const timeline = buildSolicitudTimeline(solicitud);
  const milestones = extractSolicitudMilestoneDates(solicitud);

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-slate-400" />
          <span>Trazabilidad de procesos</span>
        </h4>
        <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
          {timeline.length} {timeline.length === 1 ? 'registro' : 'registros'}
        </span>
      </div>

      {/* Resumen de hitos oficiales */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-2xs grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
            Solicitud
          </span>
          <span className="font-semibold text-slate-800 font-mono text-[11px] tabular-nums block mt-0.5">
            {milestones.fechaSolicitudTexto}
          </span>
        </div>

        <div className="rounded-xl bg-blue-50/50 border border-blue-100/80 px-3 py-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-blue-600 block">
            Aprobación
          </span>
          <span className="font-semibold text-slate-800 font-mono text-[11px] tabular-nums block mt-0.5">
            {milestones.fechaAprobacionTexto || 'Sin aprobar aún'}
          </span>
          {milestones.aprobadoPor && (
            <span className="text-[10px] text-slate-500 block truncate mt-0.5">
              {milestones.aprobadoPor}
            </span>
          )}
        </div>

        <div className="rounded-xl bg-emerald-50/50 border border-emerald-100/80 px-3 py-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 block">
            Finalización
          </span>
          <span className="font-semibold text-slate-800 font-mono text-[11px] tabular-nums block mt-0.5">
            {milestones.fechaFinalizacionTexto || 'En curso'}
          </span>
          {milestones.finalizadoPor && (
            <span className="text-[10px] text-slate-500 block truncate mt-0.5">
              {milestones.finalizadoPor}
            </span>
          )}
        </div>
      </div>

      {/* Bitácora detallada de cada cambio de estado */}
      <div
        className={`bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden shadow-2xs ${
          compact ? 'max-h-52 overflow-y-auto' : ''
        }`}
      >
        {timeline.map((entry, idx) => (
          <div key={`${entry.fecha}-${entry.estado_nuevo}-${idx}`} className="px-3.5 py-2.5 flex items-start gap-3">
            <div className="pt-1.5 shrink-0">
              <span className={`block w-2 h-2 rounded-full ${getStatusDotColor(entry.estado_nuevo)}`} />
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 flex-wrap">
                  {entry.estado_anterior ? (
                    <>
                      <span className="text-[11px] font-medium text-slate-500">
                        {entry.estado_anterior}
                      </span>
                      <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                    </>
                  ) : null}
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${getStatusBadgeClass(
                      entry.estado_nuevo
                    )}`}
                  >
                    {entry.estado_nuevo}
                  </span>
                </div>

                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-slate-500 tabular-nums shrink-0">
                  <Clock className="w-3 h-3 text-slate-400" />
                  {formatFechaHoraSV(entry.fecha)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                  <User className="w-3 h-3 text-slate-400 shrink-0" />
                  {entry.usuario_nombre}
                </span>
                {entry.usuario_email && entry.usuario_email !== entry.usuario_nombre && (
                  <span className="text-[10px] text-slate-400 truncate">
                    ({entry.usuario_email})
                  </span>
                )}
              </div>

              {entry.comentario && (
                <p className="text-[11px] text-slate-500 leading-snug">
                  {entry.comentario}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
