import React from 'react';
import { X, IdCard, Download, Calendar } from 'lucide-react';
import WatermarkImage from '../WatermarkImage';
import { formatFechaHoraSV } from '../../utils/dateUtils';
import { formatNumeroEmisionLabel } from '../../lib/carnetHistorial';

interface GeneratedCarnetModalProps {
  open: boolean;
  onClose: () => void;
  carnetUrl: string | null;
  carnetNumber?: string | null;
  fullName: string;
  fechaGeneracion?: string | null;
  numeroEmision?: number | null;
  allowDownload?: boolean;
}

export default function GeneratedCarnetModal({
  open,
  onClose,
  carnetUrl,
  carnetNumber,
  fullName,
  fechaGeneracion,
  numeroEmision,
  allowDownload = false,
}: GeneratedCarnetModalProps) {
  if (!open) return null;

  const handleDownload = async () => {
    if (!carnetUrl) return;
    try {
      const response = await fetch(carnetUrl);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `carnet_${carnetNumber || 'oficial'}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    } catch {
      const link = document.createElement('a');
      link.href = carnetUrl;
      link.download = `carnet_${carnetNumber || 'oficial'}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera limpia iOS */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">Carnet Digital Oficial</h3>
            <p className="text-xs text-slate-500 truncate">
              {fullName}
              {carnetNumber ? ` · ${carnetNumber}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar carnet digital"
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cuerpo: Muestra únicamente el carnet real ya generado */}
        <div className="p-5 sm:p-6 bg-slate-50/70 flex flex-col items-center">
          {carnetUrl ? (
            <>
              <div className="w-full flex justify-center">
                <WatermarkImage
                  src={carnetUrl}
                  alt={`Carnet oficial de ${fullName}`}
                  className="max-w-full max-h-[62vh] rounded-2xl shadow-lg border border-slate-200/80 bg-white object-contain"
                  isRounded={false}
                />
              </div>

              {(fechaGeneracion || (numeroEmision && numeroEmision > 0)) && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono text-slate-500 tabular-nums">
                  {numeroEmision && numeroEmision > 0 && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 font-semibold">
                      {formatNumeroEmisionLabel(numeroEmision)}
                    </span>
                  )}
                  {fechaGeneracion && (
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span>Emitido el {formatFechaHoraSV(fechaGeneracion)}</span>
                    </span>
                  )}
                </div>
              )}

              {allowDownload && (
                <div className="mt-4 w-full flex justify-center">
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2 rounded-2xl bg-slate-900 hover:bg-black text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Descargar carnet</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="py-10 px-4 text-center">
              <div className="w-14 h-14 rounded-2xl bg-slate-200/70 text-slate-400 flex items-center justify-center mx-auto mb-3.5">
                <IdCard className="w-7 h-7" />
              </div>
              <p className="text-sm font-bold text-slate-800">
                Carnet oficial aún no generado
              </p>
              <p className="mt-1.5 text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                Cuando administración genere el carnet institucional en el módulo de Carnet Oficial, aparecerá aquí automáticamente.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
