import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  AlertTriangle,
  ArrowRight,
  UserCheck,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { logActivity } from '../../lib/logger';
import { formatFechaHoraSV } from '../../utils/dateUtils';
import {
  EDITABLE_PERFIL_FIELD_LABELS,
  SolicitudCambioPerfil,
} from '../../utils/socorristaPerfilCambios';

interface CambiosPerfilTabProps {
  cambios: SolicitudCambioPerfil[];
  tableMissing: boolean;
  onRefresh: () => void;
  onNotify: (text: string, type?: 'success' | 'error') => void;
}

export default function CambiosPerfilTab({
  cambios,
  tableMissing,
  onRefresh,
  onNotify,
}: CambiosPerfilTabProps) {
  const [filterEstado, setFilterEstado] = useState<'pendiente' | 'aprobado' | 'rechazado' | 'todas'>('pendiente');
  const [search, setSearch] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<SolicitudCambioPerfil | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const counts = useMemo(
    () => ({
      pendiente: cambios.filter((c) => c.estado === 'pendiente').length,
      aprobado: cambios.filter((c) => c.estado === 'aprobado').length,
      rechazado: cambios.filter((c) => c.estado === 'rechazado').length,
      todas: cambios.length,
    }),
    [cambios]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cambios.filter((item) => {
      if (filterEstado !== 'todas' && item.estado !== filterEstado) return false;
      if (!q) return true;
      return (
        String(item.socorrista_nombre || '').toLowerCase().includes(q) ||
        String(item.carnet || '').toLowerCase().includes(q) ||
        String(item.seccional_nombre || '').toLowerCase().includes(q)
      );
    });
  }, [cambios, filterEstado, search]);

  const handleApprove = async (item: SolicitudCambioPerfil) => {
    setProcessingId(item.id);
    try {
      const { data, error } = await supabase.rpc('aprobar_cambio_perfil_socorrista', {
        p_solicitud_id: item.id,
        p_accion: 'aprobar',
        p_motivo: null,
      });

      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'No se pudieron aplicar los cambios.');
      }

      await logActivity('Aprobó cambios de perfil de socorrista', 'Socorristas', String(item.socorrista_id), {
        carnet: item.carnet,
        nombre: item.socorrista_nombre,
        campos: item.campos_modificados,
      });

      onNotify(
        `Cambios aprobados y aplicados al expediente de ${item.socorrista_nombre || item.carnet}.`,
        'success'
      );
      window.dispatchEvent(new Event('solicitudes_updated'));
      onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Error al aprobar cambios de perfil.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const motivo = rejectReason.trim() || 'Solicitud rechazada por administración.';
    setProcessingId(rejectTarget.id);
    try {
      const { data, error } = await supabase.rpc('aprobar_cambio_perfil_socorrista', {
        p_solicitud_id: rejectTarget.id,
        p_accion: 'rechazar',
        p_motivo: motivo,
      });

      if (error) throw error;
      if (data && data.ok === false) {
        throw new Error(data.error || 'No se pudo rechazar la solicitud.');
      }

      await logActivity('Rechazó cambios de perfil de socorrista', 'Socorristas', String(rejectTarget.socorrista_id), {
        carnet: rejectTarget.carnet,
        motivo,
      });

      setRejectTarget(null);
      setRejectReason('');
      onNotify('Solicitud de cambio rechazada correctamente.', 'success');
      window.dispatchEvent(new Event('solicitudes_updated'));
      onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Error al rechazar la solicitud.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {tableMissing && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3 text-xs text-amber-950">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Migración SQL 64 pendiente en Supabase</p>
            <p className="mt-0.5 text-amber-900">
              Ejecuta <strong className="font-mono">64_registro_socorristas_carnet_y_cambios_perfil.sql</strong> en el SQL Editor de Supabase para habilitar las solicitudes de cambio de perfil.
            </p>
          </div>
        </div>
      )}

      {/* Barra de filtros y búsqueda */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
          {(
            [
              { id: 'pendiente', label: `Pendientes (${counts.pendiente})` },
              { id: 'aprobado', label: `Aprobados (${counts.aprobado})` },
              { id: 'rechazado', label: `Rechazados (${counts.rechazado})` },
              { id: 'todas', label: `Todas (${counts.todas})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterEstado(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                filterEstado === tab.id
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, carnet..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-100/80 border border-transparent focus:bg-white focus:border-slate-300 rounded-xl outline-none"
          />
        </div>
      </div>

      {/* Lista de solicitudes */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 py-14 px-6 text-center">
          <UserCheck className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
          <p className="text-sm font-semibold text-slate-700">
            {filterEstado === 'pendiente'
              ? 'No hay cambios de perfil pendientes de revisión'
              : 'No se encontraron solicitudes en esta categoría'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Cuando un socorrista solicite actualizar su fotografía, teléfono, licencia o datos editables aparecerá aquí para aprobación.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const fieldsToCompare = (item.campos_modificados || []).filter((k) => k !== 'foto_url');
            const hasPhotoChange = Boolean(item.foto_propuesta_url);
            const isBusy = processingId === item.id;

            return (
              <article
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden"
              >
                {/* Encabezado */}
                <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h3 className="text-sm font-bold text-slate-900 truncate">
                        {item.socorrista_nombre || 'Socorrista'}
                      </h3>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
                        {item.carnet || `ID #${item.socorrista_id}`}
                      </span>
                      {item.seccional_nombre && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-xs text-slate-500">{item.seccional_nombre}</span>
                        </>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                      Solicitado el {formatFechaHoraSV(item.fecha_solicitud)}
                      {item.revisado_por_nombre
                        ? ` · Revisado por ${item.revisado_por_nombre}${
                            item.fecha_revision ? ` (${formatFechaHoraSV(item.fecha_revision)})` : ''
                          }`
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.estado === 'pendiente' ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApprove(item)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isBusy ? 'Aplicando...' : 'Aprobar y aplicar'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Rechazar</span>
                        </button>
                      </>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold capitalize ${
                          item.estado === 'aprobado'
                            ? 'text-emerald-700'
                            : item.estado === 'rechazado'
                            ? 'text-rose-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {item.estado === 'aprobado' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : item.estado === 'rechazado' ? (
                          <XCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" />
                        )}
                        <span>{item.estado}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Detalle comparativo Antes -> Después */}
                <div className="p-5 space-y-4">
                  {item.comentario_socorrista && (
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/70 rounded-xl px-3.5 py-2.5">
                      <span className="font-semibold text-slate-800">Nota del socorrista:</span>{' '}
                      {item.comentario_socorrista}
                    </p>
                  )}

                  {item.motivo_rechazo && item.estado === 'rechazado' && (
                    <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
                      <span className="font-semibold">Motivo de rechazo:</span> {item.motivo_rechazo}
                    </p>
                  )}

                  {hasPhotoChange && (
                    <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-slate-100">
                      <div className="text-center">
                        <p className="text-[11px] font-medium text-slate-400 mb-1.5">Foto actual</p>
                        {item.foto_anterior_url ? (
                          <img
                            src={item.foto_anterior_url}
                            alt="Foto actual"
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-xl object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-[11px] text-slate-400">
                            Sin foto
                          </div>
                        )}
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                      <div className="text-center">
                        <p className="text-[11px] font-semibold text-emerald-700 mb-1.5">Foto propuesta</p>
                        <img
                          src={item.foto_propuesta_url!}
                          alt="Foto propuesta"
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-xl object-cover border-2 border-emerald-400"
                        />
                      </div>
                    </div>
                  )}

                  {fieldsToCompare.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-slate-100 text-xs">
                        <thead>
                          <tr className="text-[11px] font-semibold text-slate-400">
                            <th className="py-2 pr-4 text-left">Campo</th>
                            <th className="py-2 px-4 text-left">Valor actual</th>
                            <th className="py-2 pl-4 text-left text-emerald-700">Valor propuesto</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {fieldsToCompare.map((fieldKey) => {
                            const prevVal = item.datos_anteriores?.[fieldKey];
                            const nextVal = item.datos_propuestos?.[fieldKey];
                            return (
                              <tr key={fieldKey}>
                                <td className="py-2.5 pr-4 font-semibold text-slate-700 whitespace-nowrap">
                                  {EDITABLE_PERFIL_FIELD_LABELS[fieldKey] || fieldKey}
                                </td>
                                <td className="py-2.5 px-4 text-slate-500">
                                  {prevVal ? String(prevVal) : <span className="italic text-slate-300">Vacío</span>}
                                </td>
                                <td className="py-2.5 pl-4 font-semibold text-slate-900">
                                  {nextVal ? String(nextVal) : <span className="italic text-slate-400">Eliminar valor</span>}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal limpio de rechazo */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-slate-200 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">Rechazar actualización de perfil</h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmReject} className="mt-4 space-y-4">
              <p className="text-xs text-slate-600">
                Indica el motivo del rechazo para{' '}
                <strong>{rejectTarget.socorrista_nombre || rejectTarget.carnet}</strong>. El socorrista verá esta observación en su historial.
              </p>
              <textarea
                rows={3}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ej. La fotografía debe tener fondo claro y rostro visible."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:border-primary"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={processingId === rejectTarget.id}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {processingId === rejectTarget.id ? 'Rechazando...' : 'Confirmar rechazo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
