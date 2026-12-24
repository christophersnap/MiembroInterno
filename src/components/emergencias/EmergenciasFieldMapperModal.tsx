import React, { useState, useEffect } from 'react';
import { X, SlidersHorizontal, RotateCcw, CheckCircle2 } from 'lucide-react';
import {
  ApiSchemaSummary,
  CanonicalFieldRole,
  FieldMappingOverrides,
} from '../../lib/emergenciasStats';

interface EmergenciasFieldMapperModalProps {
  isOpen: boolean;
  schema: ApiSchemaSummary | null;
  overrides: FieldMappingOverrides;
  onClose: () => void;
  onApply: (next: FieldMappingOverrides) => void;
}

const ROLE_META: Array<{
  role: CanonicalFieldRole;
  label: string;
  hint: string;
}> = [
  { role: 'fecha', label: 'Fecha / Fecha y hora de salida', hint: 'Usada en filtros de fecha/hora, tendencias y comparativa anual (ej. FECHA DE SALIDA)' },
  { role: 'hora', label: 'Hora (si viene separada)', hint: 'Opcional si la fecha ya incluye hora (YYYY-MM-DD HH:mm:ss)' },
  { role: 'tipo', label: 'Tipo de emergencia', hint: 'Clasificación principal del evento (ej. TIPO DE EMERGENCIA)' },
  { role: 'seccional', label: 'Seccional / Base', hint: 'Sede o filial que atendió el servicio (ej. SECCIONAL)' },
  { role: 'departamento', label: 'Departamento o Depto/Distrito', hint: 'Separa automáticamente "DEPARTAMENTO - DISTRITO *" (ej. DISTRITO/DEPTO)' },
  { role: 'municipio', label: 'Distrito / Municipio (si viene separado)', hint: 'Solo si viene en columna aparte de departamento' },
  { role: 'unidad', label: 'Equipo / Unidad / Ambulancia', hint: 'Unidad asignada al despacho (ej. EQUIPO)' },
  { role: 'genero', label: 'Género del paciente', hint: 'HOMBRE, MUJER o ND (ej. GENERO)' },
  { role: 'edad', label: 'Edad del paciente', hint: 'Usada en filtros de edad y grupos etarios (ej. EDAD)' },
  { role: 'nombre', label: 'Nombre del paciente', hint: 'Nombre de la persona atendida (ej. NOMBRE)' },
  { role: 'ubicacion', label: 'Ubicación / Dirección exacta', hint: 'Referencia adicional del lugar si existe' },
  { role: 'subtipo', label: 'Subtipo / Causa', hint: 'Detalle secundario si existe en la API' },
  { role: 'estado', label: 'Estado / Resultado', hint: 'Condición o estatus de atención' },
  { role: 'pacientes', label: 'Pacientes (conteo numérico)', hint: 'Solo si la API envía columna numérica; si no, se cuenta 1 por atención efectiva' },
  { role: 'fallecidos', label: 'Fallecidos (conteo numérico)', hint: 'Solo si existe columna aparte; si no, se detecta automáticamente por tipo' },
  { role: 'id', label: 'Identificador / Folio', hint: 'Código único del registro' },
];

export default function EmergenciasFieldMapperModal({
  isOpen,
  schema,
  overrides,
  onClose,
  onApply,
}: EmergenciasFieldMapperModalProps) {
  const [draft, setDraft] = useState<FieldMappingOverrides>({});

  useEffect(() => {
    if (!isOpen) return;
    setDraft({ ...overrides });
  }, [isOpen, overrides]);

  if (!isOpen || !schema) return null;

  const handleReset = () => {
    setDraft({});
    onApply({});
    onClose();
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onApply(draft);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="em-field-mapper-title"
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-3xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0 flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-emerald-700 shrink-0" />
            <div className="min-w-0">
              <h2 id="em-field-mapper-title" className="text-base font-semibold text-slate-900 truncate">
                Adaptar campos de la API ({schema.rawKeys.length} columnas detectadas)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ajusta qué columna real de la API alimenta cada métrica, gráfica y filtro
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            aria-label="Cerrar mapeo de campos"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex flex-col max-h-[82vh]">
          <div className="p-6 overflow-y-auto space-y-3">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              El sistema detecta los campos automáticamente según su nombre y contenido. Si alguna
              columna de <span className="font-mono">cruzverdesv.org</span> tiene un nombre distinto,
              selecciónala aquí y las tablas y gráficas se adaptarán al instante.
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {ROLE_META.map(({ role, label, hint }) => {
                const autoKey = schema.detectedMapping[role] || '';
                const currentVal = draft[role] !== undefined ? draft[role] || '' : autoKey;
                const activeProfile = schema.profiles.find((p) => p.key === currentVal);
                return (
                  <div
                    key={role}
                    className="p-3 bg-white grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                  >
                    <div className="sm:col-span-5 min-w-0">
                      <p className="text-xs font-semibold text-slate-900">{label}</p>
                      <p className="text-[11px] text-slate-500">{hint}</p>
                    </div>
                    <div className="sm:col-span-7 space-y-1">
                      <select
                        value={draft[role] ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraft((prev) => {
                            const next = { ...prev };
                            if (!val) delete next[role];
                            else next[role] = val;
                            return next;
                          });
                        }}
                        className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                      >
                        <option value="">
                          {autoKey ? `Automático (${autoKey})` : 'Automático (no detectado)'}
                        </option>
                        {schema.profiles.map((p) => (
                          <option key={p.key} value={p.key}>
                            {p.key} · {p.label}
                            {p.sampleValues.length > 0 ? ` (ej: ${p.sampleValues[0]})` : ''}
                          </option>
                        ))}
                      </select>
                      {activeProfile && activeProfile.sampleValues.length > 0 && (
                        <p className="text-[11px] text-slate-500 truncate">
                          Muestras: <span className="font-mono text-slate-700">{activeProfile.sampleValues.join(' · ')}</span>
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar detección automática
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Aplicar adaptación
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
