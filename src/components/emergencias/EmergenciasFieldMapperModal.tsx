import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  SlidersHorizontal,
  RotateCcw,
  CheckCircle2,
  RefreshCw,
  FileText,
  Image as ImageIcon,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  ApiSchemaSummary,
  CanonicalFieldRole,
  FieldMappingOverrides,
} from '../../lib/emergenciasStats';
import { EmergenciasReportConfig } from '../../lib/emergenciasReportConfig';

interface EmergenciasFieldMapperModalProps {
  isOpen: boolean;
  schema: ApiSchemaSummary | null;
  overrides: FieldMappingOverrides;
  reportConfig: EmergenciasReportConfig;
  refreshingApi?: boolean;
  onRefreshApi?: () => Promise<string[] | void>;
  onClose: () => void;
  onApply: (nextOverrides: FieldMappingOverrides, nextReportConfig?: EmergenciasReportConfig) => void;
}

const ROLE_META: Array<{
  role: CanonicalFieldRole;
  label: string;
  hint: string;
}> = [
  {
    role: 'fecha',
    label: 'Fecha / Fecha y hora de salida',
    hint: 'Usada en filtros de fecha/hora, tendencias y comparativa anual (ej. FECHA DE SALIDA)',
  },
  {
    role: 'hora',
    label: 'Hora (si viene separada)',
    hint: 'Opcional si la fecha ya incluye hora (YYYY-MM-DD HH:mm:ss)',
  },
  {
    role: 'tipo',
    label: 'Tipo de emergencia',
    hint: 'Clasificación principal del evento (ej. TIPO DE EMERGENCIA)',
  },
  {
    role: 'seccional',
    label: 'Seccional / Base',
    hint: 'Sede o filial que atendió el servicio (ej. SECCIONAL)',
  },
  {
    role: 'departamento',
    label: 'Departamento o Depto/Distrito',
    hint: 'Separa automáticamente "DEPARTAMENTO - DISTRITO *" (ej. DISTRITO/DEPTO)',
  },
  {
    role: 'municipio',
    label: 'Distrito / Municipio (si viene separado)',
    hint: 'Solo si viene en columna aparte de departamento',
  },
  {
    role: 'unidad',
    label: 'Equipo / Unidad / Ambulancia',
    hint: 'Unidad asignada al despacho (ej. EQUIPO)',
  },
  {
    role: 'genero',
    label: 'Género del paciente',
    hint: 'HOMBRE, MUJER o ND (ej. GENERO)',
  },
  {
    role: 'edad',
    label: 'Edad del paciente',
    hint: 'Usada en filtros de edad y grupos etarios (ej. EDAD)',
  },
  {
    role: 'nombre',
    label: 'Nombre del paciente',
    hint: 'Nombre de la persona atendida (ej. NOMBRE)',
  },
  {
    role: 'ubicacion',
    label: 'Ubicación / Dirección exacta',
    hint: 'Referencia adicional del lugar si existe',
  },
  {
    role: 'subtipo',
    label: 'Subtipo / Causa',
    hint: 'Detalle secundario si existe en la API',
  },
  {
    role: 'estado',
    label: 'Estado / Resultado',
    hint: 'Condición o estatus de atención',
  },
  {
    role: 'pacientes',
    label: 'Pacientes (conteo numérico)',
    hint: 'Solo si la API envía columna numérica; si no, se cuenta 1 por atención efectiva',
  },
  {
    role: 'fallecidos',
    label: 'Fallecidos (conteo numérico)',
    hint: 'Solo si existe columna aparte; si no, se detecta automáticamente por tipo',
  },
  {
    role: 'id',
    label: 'Identificador / Folio',
    hint: 'Código único del registro',
  },
];

const ROLE_SHORT_LABELS: Partial<Record<CanonicalFieldRole, string>> = {
  fecha: 'Fecha/Hora',
  hora: 'Hora',
  tipo: 'Tipo',
  seccional: 'Seccional',
  departamento: 'Depto/Distrito',
  municipio: 'Distrito',
  unidad: 'Equipo',
  genero: 'Género',
  edad: 'Edad',
  nombre: 'Nombre',
  ubicacion: 'Ubicación',
  subtipo: 'Subtipo',
  estado: 'Estado',
  pacientes: 'Pacientes',
  fallecidos: 'Fallecidos',
  id: 'ID',
};

type MapperTab = 'columnas' | 'mapeo';

export default function EmergenciasFieldMapperModal({
  isOpen,
  schema,
  overrides,
  reportConfig,
  refreshingApi = false,
  onRefreshApi,
  onClose,
  onApply,
}: EmergenciasFieldMapperModalProps) {
  const [activeTab, setActiveTab] = useState<MapperTab>('columnas');
  const [draft, setDraft] = useState<FieldMappingOverrides>({});
  const [extraPdf, setExtraPdf] = useState<string[]>([]);
  const [extraRedes, setExtraRedes] = useState<string[]>([]);
  const [autoIncludePdf, setAutoIncludePdf] = useState<boolean>(false);
  const [autoIncludeRedes, setAutoIncludeRedes] = useState<boolean>(false);
  const [searchCol, setSearchCol] = useState<string>('');
  const [newlyDetectedKeys, setNewlyDetectedKeys] = useState<string[]>([]);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    setDraft({ ...overrides });
    setExtraPdf(Array.isArray(reportConfig.extraFieldsPdf) ? [...reportConfig.extraFieldsPdf] : []);
    setExtraRedes(
      Array.isArray(reportConfig.extraFieldsRedes) ? [...reportConfig.extraFieldsRedes] : []
    );
    setAutoIncludePdf(Boolean(reportConfig.autoIncludeNewFieldsPdf));
    setAutoIncludeRedes(Boolean(reportConfig.autoIncludeNewFieldsRedes));
    setSearchCol('');
    setScanMessage(null);

    const knownSet = new Set(reportConfig.knownApiFields || []);
    if (schema && knownSet.size > 0) {
      const fresh = schema.rawKeys.filter((k) => !knownSet.has(k));
      setNewlyDetectedKeys(fresh);
    } else {
      setNewlyDetectedKeys([]);
    }
  }, [isOpen, overrides, reportConfig, schema?.rawKeys.join('|')]);

  const mappedRoleByKey = useMemo(() => {
    const map = new Map<string, string>();
    if (!schema) return map;
    for (const [role, key] of Object.entries(schema.effectiveMapping)) {
      if (!key) continue;
      const custom = draft[role as CanonicalFieldRole];
      const finalKey = custom !== undefined ? custom : key;
      if (finalKey && !map.has(finalKey)) {
        map.set(finalKey, ROLE_SHORT_LABELS[role as CanonicalFieldRole] || role);
      }
    }
    for (const [role, key] of Object.entries(draft)) {
      if (key) {
        map.set(key, ROLE_SHORT_LABELS[role as CanonicalFieldRole] || role);
      }
    }
    return map;
  }, [schema, draft]);

  const filteredProfiles = useMemo(() => {
    if (!schema) return [];
    const q = searchCol.trim().toLowerCase();
    if (!q) return schema.profiles;
    return schema.profiles.filter(
      (p) =>
        p.key.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q) ||
        p.dataTypeLabel.toLowerCase().includes(q) ||
        p.detectedFormat.toLowerCase().includes(q)
    );
  }, [schema, searchCol]);

  if (!isOpen || !schema) return null;

  const newKeySet = new Set(newlyDetectedKeys);

  const toggleExtraPdf = (key: string) => {
    setExtraPdf((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const toggleExtraRedes = (key: string) => {
    setExtraRedes((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleScanApi = async () => {
    if (!onRefreshApi || isScanning) return;
    const prevKeys = new Set(schema.rawKeys);
    setIsScanning(true);
    setScanMessage(null);
    try {
      const updatedKeys = await onRefreshApi();
      const latestKeys = Array.isArray(updatedKeys) ? updatedKeys : schema.rawKeys;
      const discovered = latestKeys.filter((k) => !prevKeys.has(k));
      if (discovered.length > 0) {
        setNewlyDetectedKeys((prev) => Array.from(new Set([...prev, ...discovered])));
        if (autoIncludePdf) {
          setExtraPdf((prev) => Array.from(new Set([...prev, ...discovered])));
        }
        if (autoIncludeRedes) {
          setExtraRedes((prev) => Array.from(new Set([...prev, ...discovered])));
        }
        setScanMessage(
          `Se detectaron ${discovered.length} columna(s) nueva(s) en la API: ${discovered.join(', ')}.`
        );
      } else {
        setScanMessage(
          `Esquema actualizado desde la API: ${latestKeys.length} columna(s) analizadas sin columnas nuevas pendientes.`
        );
      }
    } catch (err: any) {
      setScanMessage(err?.message || 'No se pudo consultar la API en este momento.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleSelectAllExtra = (target: 'pdf' | 'redes', onlyUnmapped: boolean) => {
    const keys = schema.profiles
      .filter((p) => (!onlyUnmapped ? true : !mappedRoleByKey.has(p.key)))
      .map((p) => p.key);
    if (target === 'pdf') setExtraPdf(keys);
    else setExtraRedes(keys);
  };

  const handleReset = () => {
    setDraft({});
    const nextCfg: EmergenciasReportConfig = {
      ...reportConfig,
      extraFieldsPdf: [],
      extraFieldsRedes: [],
      autoIncludeNewFieldsPdf: false,
      autoIncludeNewFieldsRedes: false,
      knownApiFields: schema.rawKeys,
    };
    onApply({}, nextCfg);
    onClose();
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const validKeySet = new Set(schema.rawKeys);
    const nextCfg: EmergenciasReportConfig = {
      ...reportConfig,
      extraFieldsPdf: extraPdf.filter((k) => validKeySet.has(k)),
      extraFieldsRedes: extraRedes.filter((k) => validKeySet.has(k)),
      autoIncludeNewFieldsPdf: autoIncludePdf,
      autoIncludeNewFieldsRedes: autoIncludeRedes,
      knownApiFields: Array.from(new Set([...(reportConfig.knownApiFields || []), ...schema.rawKeys])),
    };
    onApply(draft, nextCfg);
    onClose();
  };

  const busy = refreshingApi || isScanning;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="em-field-mapper-title"
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-emerald-700 shrink-0" />
            <div className="min-w-0">
              <h2
                id="em-field-mapper-title"
                className="text-base font-semibold text-slate-900 truncate"
              >
                Campos de la API ({schema.rawKeys.length} columnas detectadas)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Inspecciona nombre exacto, tipo de dato, formato recibido y define qué campos se
                muestran en Reporte PDF y Consolidado Redes
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onRefreshApi && (
              <button
                type="button"
                onClick={() => void handleScanApi()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                {busy ? 'Detectando...' : 'Actualizar / Detectar campos API'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
              aria-label="Cerrar campos de la API"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-navegación */}
        <div className="px-6 pt-3 pb-2 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('columnas')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'columnas'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Columnas detectadas y visibilidad ({schema.profiles.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mapeo')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'mapeo'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mapeo de campos del sistema
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-600 tabular-nums">
            <span className="inline-flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-emerald-700" />
              Extras en PDF: <strong className="text-slate-900">{extraPdf.length}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <ImageIcon className="w-3.5 h-3.5 text-slate-700" />
              Extras en Redes: <strong className="text-slate-900">{extraRedes.length}</strong>
            </span>
          </div>
        </div>

        <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
          <div className="p-6 overflow-y-auto space-y-4 flex-1">
            {scanMessage && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>{scanMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setScanMessage(null)}
                  className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
                  aria-label="Ocultar aviso"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {activeTab === 'columnas' ? (
              <>
                {/* Automatización de nuevos campos + buscador */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <div className="lg:col-span-8 space-y-2">
                    <p className="text-xs font-semibold text-slate-900">
                      Incorporación automática de futuras columnas de la API
                    </p>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoIncludePdf}
                          onChange={(e) => setAutoIncludePdf(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                        />
                        <span>Agregar automáticamente nuevos campos a Reporte PDF</span>
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoIncludeRedes}
                          onChange={(e) => setAutoIncludeRedes(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                        />
                        <span>Agregar automáticamente nuevos campos a Consolidado Redes</span>
                      </label>
                    </div>
                  </div>
                  <div className="lg:col-span-4 relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchCol}
                      onChange={(e) => setSearchCol(e.target.value)}
                      placeholder="Filtrar por columna, tipo o formato..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                {/* Acciones rápidas de selección */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    Marca cualquier columna (estándar o adicional) para incluir su resumen analítico
                    en el Reporte PDF y/o una tarjeta adicional en el Consolidado Digital Redes.
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectAllExtra('pdf', true)}
                      className="px-2 py-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      + Campos adicionales a PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectAllExtra('redes', true)}
                      className="px-2 py-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      + Campos adicionales a Redes
                    </button>
                  </div>
                </div>

                {/* Tabla de columnas detectadas */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                          <th className="py-2.5 px-3">Columna API</th>
                          <th className="py-2.5 px-3">Tipo de dato</th>
                          <th className="py-2.5 px-3">Formato detectado</th>
                          <th className="py-2.5 px-3">Cobertura y muestra</th>
                          <th className="py-2.5 px-3 text-center whitespace-nowrap">Visible PDF</th>
                          <th className="py-2.5 px-3 text-center whitespace-nowrap">
                            Visible Redes
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredProfiles.map((p) => {
                          const mappedLabel = mappedRoleByKey.get(p.key);
                          const isNew = newKeySet.has(p.key);
                          const inPdf = extraPdf.includes(p.key);
                          const inRedes = extraRedes.includes(p.key);
                          return (
                            <tr key={p.key} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-2.5 px-3 align-top">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono font-semibold text-slate-900">
                                    {p.key}
                                  </span>
                                  {isNew && (
                                    <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800 rounded">
                                      Nuevo
                                    </span>
                                  )}
                                  {mappedLabel ? (
                                    <span className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-700 rounded">
                                      Base: {mappedLabel}
                                    </span>
                                  ) : (
                                    <span className="px-1.5 py-0.5 text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200/70 rounded">
                                      Campo adicional
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500 mt-0.5">{p.label}</p>
                              </td>
                              <td className="py-2.5 px-3 align-top whitespace-nowrap">
                                <span className="font-medium text-slate-800">{p.dataTypeLabel}</span>
                              </td>
                              <td className="py-2.5 px-3 align-top">
                                <span className="font-mono text-[11px] text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded inline-block">
                                  {p.detectedFormat}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 align-top max-w-xs">
                                <p className="text-[11px] text-slate-600 tabular-nums">
                                  {p.coveragePct}% con datos · {p.uniqueCount} únicos
                                </p>
                                {p.sampleValues.length > 0 && (
                                  <p
                                    className="text-[11px] font-mono text-slate-500 truncate mt-0.5"
                                    title={p.sampleValues.join(' | ')}
                                  >
                                    {p.sampleValues.slice(0, 2).join(' · ')}
                                  </p>
                                )}
                              </td>
                              <td className="py-2.5 px-3 align-top text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`Mostrar ${p.key} en Reporte PDF`}
                                  checked={inPdf}
                                  onChange={() => toggleExtraPdf(p.key)}
                                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2.5 px-3 align-top text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`Mostrar ${p.key} en Consolidado Redes`}
                                  checked={inRedes}
                                  onChange={() => toggleExtraRedes(p.key)}
                                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 cursor-pointer"
                                />
                              </td>
                            </tr>
                          );
                        })}
                        {filteredProfiles.length === 0 && (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-slate-500">
                              Ninguna columna coincide con "{searchCol}".
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  El sistema detecta los campos automáticamente según su nombre y contenido. Si
                  alguna columna de <span className="font-mono">cruzverdesv.org</span> cambia de
                  nombre, selecciónala aquí y las tablas y gráficas se adaptarán al instante.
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
                                {p.key} · {p.dataTypeLabel} ({p.detectedFormat})
                              </option>
                            ))}
                          </select>
                          {activeProfile && activeProfile.sampleValues.length > 0 && (
                            <p className="text-[11px] text-slate-500 truncate">
                              Formato: <span className="font-mono text-slate-700">{activeProfile.detectedFormat}</span>{' '}
                              · Muestras:{' '}
                              <span className="font-mono text-slate-700">
                                {activeProfile.sampleValues.join(' · ')}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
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
                Guardar y aplicar campos
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
