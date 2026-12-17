import React, { useState, useEffect } from 'react';
import {
  RotateCcw,
  Lock,
  X,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import {
  TipoSolicitudReactivable,
  getReactivacionTargetStates,
  requestSolicitudReactivacion,
  reactivateClosedSolicitud,
} from '../../utils/solicitudReactivacion';
import { formatFechaHoraSV } from '../../utils/dateUtils';

export interface SolicitudReactivacionTarget {
  tipo: TipoSolicitudReactivable;
  id: string | number;
  folio: string;
  estadoActual: string;
  reactivacionSolicitada?: boolean | null;
  reactivacionMotivo?: string | null;
  reactivacionSolicitadaPor?: string | null;
  reactivacionSolicitadaAt?: string | null;
  historialEstados?: unknown;
  observaciones?: string | null;
  isConfigFallbackCarnet?: boolean;
  configClave?: string;
  configRawValue?: Record<string, any>;
}

interface SolicitudReactivacionModalProps {
  open: boolean;
  mode: 'request' | 'reactivate';
  target: SolicitudReactivacionTarget | null;
  actor: {
    id?: string | null;
    nombre: string;
    email?: string | null;
  };
  onClose: () => void;
  onSuccess: (message: string) => void | Promise<void>;
}

export default function SolicitudReactivacionModal({
  open,
  mode,
  target,
  actor,
  onClose,
  onSuccess,
}: SolicitudReactivacionModalProps) {
  const [motivo, setMotivo] = useState('');
  const [nuevoEstado, setNuevoEstado] = useState('Pendiente');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open && target) {
      setMotivo('');
      setErrorMsg(null);
      const states = getReactivacionTargetStates(target.tipo);
      setNuevoEstado(states[0]?.value || 'Pendiente');
    }
  }, [open, target, mode]);

  if (!open || !target) return null;

  const targetStates = getReactivacionTargetStates(target.tipo);
  const tipoLabel =
    target.tipo === 'carnet'
      ? 'Solicitud de Carnet'
      : target.tipo === 'combustible'
        ? 'Solicitud de Combustible'
        : 'Solicitud de Mantenimiento / Compra';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (mode === 'request' && !motivo.trim()) {
      setErrorMsg('Por favor explica brevemente por qué necesitas reactivar esta solicitud.');
      return;
    }

    setSaving(true);
    try {
      if (mode === 'request') {
        const res = await requestSolicitudReactivacion({
          tipo: target.tipo,
          id: target.id,
          folio: target.folio,
          motivo,
          actor,
          currentEstado: target.estadoActual,
          currentHistorial: target.historialEstados,
          currentObservaciones: target.observaciones,
          isConfigFallbackCarnet: target.isConfigFallbackCarnet,
          configClave: target.configClave,
          configRawValue: target.configRawValue,
        });
        if (!res.ok) {
          setErrorMsg(res.error || 'No se pudo enviar la solicitud de reactivación.');
          return;
        }
        await onSuccess(
          `Se envió la solicitud de reactivación para ${target.folio}. Un administrador podrá revisarla y reactivarla.`
        );
        onClose();
      } else {
        const res = await reactivateClosedSolicitud({
          tipo: target.tipo,
          id: target.id,
          folio: target.folio,
          nuevoEstado,
          motivo,
          actor,
          currentEstado: target.estadoActual,
          currentHistorial: target.historialEstados,
          currentObservaciones: target.observaciones,
          isConfigFallbackCarnet: target.isConfigFallbackCarnet,
          configClave: target.configClave,
          configRawValue: target.configRawValue,
        });
        if (!res.ok) {
          setErrorMsg(res.error || 'No se pudo reactivar la solicitud.');
          return;
        }
        await onSuccess(
          `La solicitud ${target.folio} fue reactivada correctamente y pasó al estado «${nuevoEstado}».`
        );
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error inesperado al procesar la reactivación.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={() => !saving && onClose()}
    >
      <div
        className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`px-6 py-4 border-b flex items-center justify-between gap-3 ${
            mode === 'reactivate'
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                mode === 'reactivate'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-amber-600 text-white'
              }`}
            >
              {mode === 'reactivate' ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <RotateCcw className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900 truncate">
                {mode === 'reactivate'
                  ? 'Reactivar Solicitud Cerrada'
                  : 'Solicitar Reactivación de Solicitud'}
              </h3>
              <p className="text-xs text-slate-600 truncate">
                {tipoLabel} • <span className="font-mono font-bold">{target.folio}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-white/70 transition-colors"
            title="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
            <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-800">
                Estado actual: <span className="uppercase">{target.estadoActual}</span>
              </p>
              <p className="mt-0.5 text-slate-600 leading-relaxed">
                {mode === 'reactivate'
                  ? 'Al reactivar esta solicitud volverá a mostrarse en las solicitudes activas y se habilitarán nuevamente sus acciones de gestión.'
                  : 'Esta solicitud ya fue marcada como finalizada o cancelada y sus acciones están bloqueadas. Puedes enviar una solicitud de reactivación para que un usuario autorizado la revise.'}
              </p>
            </div>
          </div>

          {mode === 'reactivate' && target.reactivacionSolicitada && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                <Clock className="w-4 h-4 text-amber-600" />
                Solicitud de reactivación pendiente
              </div>
              {target.reactivacionMotivo && (
                <p className="text-xs text-amber-900 bg-white/80 rounded-lg p-2.5 border border-amber-200/80 whitespace-pre-wrap">
                  “{target.reactivacionMotivo}”
                </p>
              )}
              <p className="text-[11px] text-amber-700">
                Solicitada por <strong>{target.reactivacionSolicitadaPor || 'Usuario'}</strong>
                {target.reactivacionSolicitadaAt
                  ? ` el ${formatFechaHoraSV(target.reactivacionSolicitadaAt)}`
                  : ''}
              </p>
            </div>
          )}

          {mode === 'reactivate' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Nuevo estado al reactivar *
              </label>
              <select
                value={nuevoEstado}
                onChange={(e) => setNuevoEstado(e.target.value)}
                disabled={saving}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
              >
                {targetStates.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              {mode === 'reactivate'
                ? 'Motivo o nota de reactivación (opcional)'
                : 'Motivo para solicitar la reactivación *'}
            </label>
            <textarea
              rows={3}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              disabled={saving}
              required={mode === 'request'}
              placeholder={
                mode === 'reactivate'
                  ? 'Ej: Reactivada para corrección de datos o seguimiento administrativo...'
                  : 'Ej: Se cerró por error / falta completar entrega o corregir información...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 resize-none"
            />
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-60 ${
                mode === 'reactivate'
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Procesando...
                </>
              ) : mode === 'reactivate' ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Confirmar Reactivación
                </>
              ) : (
                <>
                  <RotateCcw className="w-4 h-4" />
                  Enviar Solicitud de Reactivación
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
