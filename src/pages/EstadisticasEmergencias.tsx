import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Search,
  RotateCcw,
  AlertCircle,
  Lock,
  Calendar,
  Clock,
  Filter,
  X,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { formatFechaHoraSV } from '../utils/dateUtils';
import {
  EmergenciasApiStatus,
  EmergenciasFetchMeta,
  EmergenciasFilterState,
  NormalizedEmergencia,
  CustomAnalyticsConfig,
  SavedEmergenciaView,
  DatePresetKey,
  ApiSchemaSummary,
  FieldMappingOverrides,
  DEFAULT_FILTERS,
  DEFAULT_CUSTOM_CONFIG,
  fetchEmergenciasStatus,
  fetchEmergenciasDatos,
  normalizeEmergenciasDataset,
  loadFieldMappingOverrides,
  saveFieldMappingOverrides,
  resolveDatePresetRange,
  applyEmergenciasFilters,
  aggregateByDimension,
  buildHourlyDistribution,
  loadSavedEmergenciaViews,
  saveEmergenciaView,
  deleteEmergenciaView,
} from '../lib/emergenciasStats';
import EmergenciasConfigModal from '../components/emergencias/EmergenciasConfigModal';
import EmergenciasFieldMapperModal from '../components/emergencias/EmergenciasFieldMapperModal';
import {
  EmergenciasResumenView,
  EmergenciasPorTipoView,
  EmergenciasComparativaAnualView,
  EmergenciasPersonalizadasView,
  EmergenciasTablaView,
} from '../components/emergencias/EmergenciasChartsPanel';

type ActiveTab = 'resumen' | 'tipos' | 'anual' | 'personalizadas' | 'tabla';

const DATE_PRESETS: Array<{ key: DatePresetKey; label: string }> = [
  { key: 'todo', label: 'Todo' },
  { key: 'hoy', label: 'Hoy' },
  { key: 'ultimas_24h', label: '24 h' },
  { key: 'ultimos_7d', label: '7 días' },
  { key: 'ultimos_30d', label: '30 días' },
  { key: 'este_mes', label: 'Este mes' },
  { key: 'mes_anterior', label: 'Mes ant.' },
  { key: 'este_anio', label: 'Este año' },
  { key: 'anio_anterior', label: 'Año ant.' },
];

const AUTO_REFRESH_OPTIONS = [
  { seconds: 0, label: 'Manual' },
  { seconds: 30, label: 'Cada 30s' },
  { seconds: 60, label: 'Cada 1 min' },
  { seconds: 300, label: 'Cada 5 min' },
];

function formatInt(n: number): string {
  return new Intl.NumberFormat('es-SV').format(Math.round(n));
}

export default function EstadisticasEmergencias() {
  const { user, userName, role, permissions } = useAuth();
  const isAdmin = role === 'admin' || role === 'superadmin';
  const canConfigureLocal = isAdmin || Boolean(permissions.config_estadisticas_emergencias);

  const [status, setStatus] = useState<EmergenciasApiStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showFieldMapper, setShowFieldMapper] = useState(false);

  const [rawRecords, setRawRecords] = useState<Record<string, any>[]>([]);
  const [mappingOverrides, setMappingOverrides] = useState<FieldMappingOverrides>(() =>
    loadFieldMappingOverrides()
  );
  const [records, setRecords] = useState<NormalizedEmergencia[]>([]);
  const [rawKeys, setRawKeys] = useState<string[]>([]);
  const [schema, setSchema] = useState<ApiSchemaSummary | null>(null);
  const [meta, setMeta] = useState<EmergenciasFetchMeta | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('resumen');
  const [filters, setFilters] = useState<EmergenciasFilterState>(DEFAULT_FILTERS);
  const [customConfig, setCustomConfig] = useState<CustomAnalyticsConfig>(DEFAULT_CUSTOM_CONFIG);
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(60);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(true);

  const [savedViews, setSavedViews] = useState<SavedEmergenciaView[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const inFlightRef = useRef(false);

  const canConfigure = status?.canConfigure ?? canConfigureLocal;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const handleApplyFieldMapping = useCallback(
    (nextOverrides: FieldMappingOverrides) => {
      saveFieldMappingOverrides(nextOverrides);
      setMappingOverrides(nextOverrides);
      if (rawRecords.length > 0) {
        const res = normalizeEmergenciasDataset(rawRecords, nextOverrides);
        setRecords(res.records);
        setRawKeys(res.rawKeys);
        setSchema(res.schema);
      }
      showToast('Mapeo de campos de la API actualizado.');
    },
    [rawRecords, showToast]
  );

  const loadData = useCallback(
    async (forceRefresh = false) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setDataLoading(true);
      setDataError(null);
      try {
        const result = await fetchEmergenciasDatos({
          refresh: forceRefresh,
          mappingOverrides,
        });
        setRawRecords(result.rawRecords);
        setRecords(result.records);
        setRawKeys(result.rawKeys);
        setSchema(result.schema);
        setMeta(result.meta);
      } catch (err: any) {
        if (err?.code === 'NOT_CONFIGURED') {
          setRawRecords([]);
          setRecords([]);
          setRawKeys([]);
          setSchema(null);
          setMeta(null);
          setDataError(null);
        } else {
          setDataError(err?.message || 'No se pudieron consultar los datos de emergencias.');
        }
      } finally {
        setDataLoading(false);
        inFlightRef.current = false;
      }
    },
    [mappingOverrides]
  );

  const loadStatusAndData = useCallback(
    async (forceRefresh = false) => {
      setStatusLoading(true);
      try {
        const st = await fetchEmergenciasStatus();
        setStatus(st);
        if (st.configured) {
          await loadData(forceRefresh);
        } else {
          setRawRecords([]);
          setRecords([]);
          setRawKeys([]);
          setSchema(null);
          setMeta(null);
        }
      } catch (err: any) {
        setDataError(err?.message || 'No se pudo verificar el estado de la API.');
      } finally {
        setStatusLoading(false);
      }
    },
    [loadData]
  );

  useEffect(() => {
    void loadStatusAndData(false);
  }, [loadStatusAndData]);

  useEffect(() => {
    let active = true;
    loadSavedEmergenciaViews().then((res) => {
      if (active) setSavedViews(res.views);
    });
    return () => {
      active = false;
    };
  }, []);

  // Auto-actualización en tiempo real (solo cuando la pestaña está visible y API configurada)
  useEffect(() => {
    if (!status?.configured || autoRefreshSec <= 0) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void loadData(true);
      }
    }, autoRefreshSec * 1000);
    return () => clearInterval(timer);
  }, [status?.configured, autoRefreshSec, loadData]);

  // Opciones únicas para filtros desplegables
  const filterOptions = useMemo(() => {
    const tipos = new Set<string>();
    const seccionales = new Set<string>();
    const departamentos = new Set<string>();
    const estados = new Set<string>();

    for (const r of records) {
      if (r.tipo) tipos.add(r.tipo);
      if (r.seccional) seccionales.add(r.seccional);
      if (r.departamento) departamentos.add(r.departamento);
      if (r.estado) estados.add(r.estado);
    }

    return {
      tipos: Array.from(tipos).sort((a, b) => a.localeCompare(b, 'es')),
      seccionales: Array.from(seccionales).sort((a, b) => a.localeCompare(b, 'es')),
      departamentos: Array.from(departamentos).sort((a, b) => a.localeCompare(b, 'es')),
      estados: Array.from(estados).sort((a, b) => a.localeCompare(b, 'es')),
    };
  }, [records]);

  // Registros filtrados
  const filteredRecords = useMemo(
    () => applyEmergenciasFilters(records, filters),
    [records, filters]
  );

  // KPIs calculados sobre registros filtrados
  const kpis = useMemo(() => {
    const total = filteredRecords.length;
    let totalPacientes = 0;
    let totalTrasladados = 0;
    const uniqueDays = new Set<string>();

    for (const r of filteredRecords) {
      totalPacientes += r.pacientes;
      totalTrasladados += r.trasladados;
      if (r.fechaISO) uniqueDays.add(r.fechaISO);
    }

    const avgPerDay = uniqueDays.size > 0 ? total / uniqueDays.size : 0;
    const topTipo = aggregateByDimension(filteredRecords, 'tipo', 'conteo', 1)[0] || null;
    const hourly = buildHourlyDistribution(filteredRecords);
    let peakHour = hourly[0];
    for (const h of hourly) {
      if (h.total > peakHour.total) peakHour = h;
    }

    return {
      total,
      totalPacientes,
      totalTrasladados,
      activeDays: uniqueDays.size,
      avgPerDay,
      topTipo,
      peakHour,
    };
  }, [filteredRecords]);

  const hasActiveFilters = useMemo(() => {
    return Boolean(
      filters.fechaInicio ||
        filters.fechaFin ||
        filters.horaInicio ||
        filters.horaFin ||
        filters.tipos.length > 0 ||
        filters.seccional ||
        filters.departamento ||
        filters.estado ||
        filters.busqueda.trim()
    );
  }, [filters]);

  const applyDatePreset = (preset: DatePresetKey) => {
    const range = resolveDatePresetRange(preset);
    setFilters((prev) => ({
      ...prev,
      preset,
      fechaInicio: range.fechaInicio,
      fechaFin: range.fechaFin,
    }));
  };

  const applyShiftHours = (start: string, end: string) => {
    setFilters((prev) => ({ ...prev, horaInicio: start, horaFin: end }));
  };

  const handleToggleTipoFilter = (tipo: string) => {
    setFilters((prev) => {
      const exists = prev.tipos.includes(tipo);
      return {
        ...prev,
        tipos: exists ? prev.tipos.filter((t) => t !== tipo) : [...prev.tipos, tipo],
      };
    });
  };

  const resetFilters = () => {
    setFilters(DEFAULT_FILTERS);
  };

  const handleSaveCustomView = async (
    nombre: string,
    descripcion: string,
    compartida: boolean
  ) => {
    const res = await saveEmergenciaView({
      nombre,
      descripcion,
      filtros: filters,
      grafica_config: customConfig,
      compartida,
      userId: user?.id || null,
      userName: userName || user?.email || 'Usuario',
    });
    setSavedViews((prev) => [res.view, ...prev]);
    showToast(
      res.savedToDb
        ? `Vista "${res.view.nombre}" guardada en Supabase.`
        : `Vista "${res.view.nombre}" guardada localmente.`
    );
  };

  const handleApplySavedView = (view: SavedEmergenciaView) => {
    setFilters({ ...DEFAULT_FILTERS, ...view.filtros });
    setCustomConfig({ ...DEFAULT_CUSTOM_CONFIG, ...view.grafica_config });
    showToast(`Vista "${view.nombre}" aplicada.`);
  };

  const handleDeleteSavedView = async (view: SavedEmergenciaView) => {
    await deleteEmergenciaView(view);
    setSavedViews((prev) => prev.filter((v) => v.id !== view.id));
    showToast(`Vista "${view.nombre}" eliminada.`);
  };

  return (
    <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Cabecera principal (3 zonas limpias) */}
      <header className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Estadísticas de Emergencia en Tiempo Real
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
            <span>Fuente: API REST Cruz Verde (solo lectura)</span>
            {meta?.fetchedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>Actualizado: {formatFechaHoraSV(meta.fetchedAt)}</span>
              </>
            )}
            {status?.configured && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {formatInt(filteredRecords.length)} de {formatInt(records.length)} registros
                </span>
              </>
            )}
            {meta?.truncated && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">
                  Límite de carga alcanzado ({formatInt(meta.count)})
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {status?.configured && (
            <>
              <select
                aria-label="Intervalo de actualización automática"
                value={autoRefreshSec}
                onChange={(e) => setAutoRefreshSec(Number(e.target.value))}
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-emerald-600 cursor-pointer"
              >
                {AUTO_REFRESH_OPTIONS.map((opt) => (
                  <option key={opt.seconds} value={opt.seconds}>
                    Auto: {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void loadData(true)}
                disabled={dataLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
                {dataLoading ? 'Actualizando...' : 'Actualizar'}
              </button>
            </>
          )}

          {rawKeys.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFieldMapper(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Adaptar campos ({rawKeys.length})
            </button>
          )}

          {canConfigure && (
            <button
              type="button"
              onClick={() => setShowConfigModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Configurar API
            </button>
          )}
        </div>
      </header>

      {/* Notificación breve de confirmación */}
      {toastMsg && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{toastMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
            aria-label="Cerrar notificación"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Estado inicial de carga */}
      {statusLoading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-24 rounded-xl bg-white border border-slate-200 p-4 animate-pulse"
              >
                <div className="h-3 w-24 bg-slate-200 rounded mb-3" />
                <div className="h-7 w-20 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
          <div className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
        </div>
      ) : !status?.configured ? (
        /* Estado sin credenciales configuradas */
        <section className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 max-w-2xl mx-auto text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-slate-900">
              Conecta la API REST de Emergencias
            </h2>
            <p className="text-sm text-slate-600 max-w-lg mx-auto">
              Para consultar en tiempo real la base de datos de emergencias de Cruz Verde
              (<span className="font-mono text-xs text-slate-800">cruzverdesv.org/panel/api/v1/datos/emergencias</span>),
              es necesario ingresar las credenciales de acceso de solo lectura en el servidor.
            </p>
          </div>
          {canConfigure ? (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowConfigModal(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                Ingresar usuario y contraseña de forma segura
              </button>
              <p className="text-xs text-slate-500 mt-3">
                Las credenciales se cifran en el servidor y nunca quedan expuestas en el navegador.
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-500 pt-2">
              Solicita a un administrador del sistema que configure el usuario y contraseña de la
              API REST para habilitar estas estadísticas.
            </p>
          )}
        </section>
      ) : (
        <>
          {/* Error de conexión con recuperación directa */}
          {dataError && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-start justify-between gap-3 text-xs text-rose-900">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold">No se pudieron cargar los datos en tiempo real</p>
                  <p className="text-rose-800 break-words">{dataError}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void loadData(true)}
                  className="px-3 py-1.5 font-medium bg-white border border-rose-300 text-rose-800 hover:bg-rose-100 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  Reintentar
                </button>
                {canConfigure && (
                  <button
                    type="button"
                    onClick={() => setShowConfigModal(true)}
                    className="px-3 py-1.5 font-medium bg-rose-700 text-white hover:bg-rose-800 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    Revisar credenciales
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Barra de Filtros: Rango de fecha, rango de hora, tipos, seccional, búsqueda */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            {/* Presets de fecha + botón mostrar/ocultar filtros */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {DATE_PRESETS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => applyDatePreset(p.key)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filters.preset === p.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Limpiar filtros
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAdvancedFilters((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Filter className="w-3.5 h-3.5" />
                  {showAdvancedFilters ? 'Ocultar filtros' : 'Filtros avanzados'}
                </button>
              </div>
            </div>

            {showAdvancedFilters && (
              <div className="space-y-3 pt-3 border-t border-slate-100">
                {/* Fila 1: Rango de fecha + Rango de hora + Turnos rápidos */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                  <div className="lg:col-span-2 space-y-1">
                    <label className="flex items-center gap-1 text-xs font-medium text-slate-700">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      Fecha desde
                    </label>
                    <input
                      type="date"
                      value={filters.fechaInicio}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          preset: 'personalizado',
                          fechaInicio: e.target.value,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div className="lg:col-span-2 space-y-1">
                    <label className="flex items-center gap-1 text-xs font-medium text-slate-700">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      Fecha hasta
                    </label>
                    <input
                      type="date"
                      value={filters.fechaFin}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          preset: 'personalizado',
                          fechaFin: e.target.value,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div className="lg:col-span-2 space-y-1">
                    <label className="flex items-center gap-1 text-xs font-medium text-slate-700">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      Hora desde
                    </label>
                    <input
                      type="time"
                      value={filters.horaInicio}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, horaInicio: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div className="lg:col-span-2 space-y-1">
                    <label className="flex items-center gap-1 text-xs font-medium text-slate-700">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      Hora hasta
                    </label>
                    <input
                      type="time"
                      value={filters.horaFin}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, horaFin: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div className="lg:col-span-4 space-y-1">
                    <span className="block text-xs font-medium text-slate-700">
                      Franjas rápidas de hora
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyShiftHours('06:00', '17:59')}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          filters.horaInicio === '06:00' && filters.horaFin === '17:59'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        Diurno (06–18h)
                      </button>
                      <button
                        type="button"
                        onClick={() => applyShiftHours('18:00', '05:59')}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          filters.horaInicio === '18:00' && filters.horaFin === '05:59'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        Nocturno (18–06h)
                      </button>
                      {(filters.horaInicio || filters.horaFin) && (
                        <button
                          type="button"
                          onClick={() => applyShiftHours('', '')}
                          className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                        >
                          Todas
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Fila 2: Tipo, Seccional, Departamento, Estado, Búsqueda */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <select
                    aria-label="Agregar filtro por tipo de emergencia"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) handleToggleTipoFilter(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">
                      {filters.tipos.length > 0
                        ? `Tipos seleccionados (${filters.tipos.length}) + agregar`
                        : 'Todos los tipos de emergencia'}
                    </option>
                    {filterOptions.tipos.map((t) => (
                      <option key={t} value={t}>
                        {filters.tipos.includes(t) ? `✓ ${t}` : t}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filtrar por seccional"
                    value={filters.seccional}
                    onChange={(e) => setFilters((prev) => ({ ...prev, seccional: e.target.value }))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Todas las seccionales</option>
                    {filterOptions.seccionales.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filtrar por departamento"
                    value={filters.departamento}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, departamento: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Todos los departamentos</option>
                    {filterOptions.departamentos.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filtrar por estado"
                    value={filters.estado}
                    onChange={(e) => setFilters((prev) => ({ ...prev, estado: e.target.value }))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Todos los estados</option>
                    {filterOptions.estados.map((est) => (
                      <option key={est} value={est}>
                        {est}
                      </option>
                    ))}
                  </select>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={filters.busqueda}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, busqueda: e.target.value }))
                      }
                      placeholder="Buscar folio, lugar, detalle..."
                      className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                {/* Controles removibles si hay tipos seleccionados */}
                {filters.tipos.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-xs text-slate-500">Tipos filtrados:</span>
                    {filters.tipos.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => handleToggleTipoFilter(t)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md hover:bg-emerald-100 cursor-pointer"
                      >
                        <span>{t}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Franja de 4 KPIs (Single-elevation, tabular-nums) */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Total emergencias</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {formatInt(kpis.total)}
              </p>
              <p className="text-xs text-slate-500 tabular-nums mt-1">
                {kpis.activeDays > 0
                  ? `${kpis.avgPerDay.toFixed(1)} por día activo (${kpis.activeDays} días)`
                  : 'Sin días activos en el filtro'}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Tipo más frecuente</p>
              <p
                className="text-lg font-bold text-slate-900 truncate mt-1.5"
                title={kpis.topTipo?.label || '—'}
              >
                {kpis.topTipo?.label || '—'}
              </p>
              <p className="text-xs text-slate-500 tabular-nums mt-1">
                {kpis.topTipo
                  ? `${formatInt(kpis.topTipo.count)} eventos · ${kpis.topTipo.percentage.toFixed(1)}%`
                  : 'Sin datos'}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Hora con mayor incidencia</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {kpis.peakHour && kpis.peakHour.total > 0 ? kpis.peakHour.hora : '—'}
              </p>
              <p className="text-xs text-slate-500 tabular-nums mt-1">
                {kpis.peakHour && kpis.peakHour.total > 0
                  ? `${formatInt(kpis.peakHour.total)} emergencias en esa franja`
                  : 'Sin hora registrada'}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Pacientes atendidos</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {formatInt(kpis.totalPacientes)}
              </p>
              <p className="text-xs text-slate-500 tabular-nums mt-1">
                {formatInt(kpis.totalTrasladados)} trasladados en el período
              </p>
            </div>
          </section>

          {/* Navegación segmentada de vistas */}
          <nav
            aria-label="Vistas de estadísticas de emergencia"
            className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit"
          >
            {(
              [
                { id: 'resumen', label: 'Resumen y Tendencias' },
                { id: 'tipos', label: 'Por Tipo de Emergencia' },
                { id: 'anual', label: 'Comparativa por Año' },
                { id: 'personalizadas', label: 'Estadísticas Personalizadas' },
                { id: 'tabla', label: `Tabla de Datos (${formatInt(filteredRecords.length)})` },
              ] as Array<{ id: ActiveTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* Contenido activo */}
          {dataLoading && records.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Consultando registros en tiempo real desde cruzverdesv.org...
            </div>
          ) : records.length === 0 && !dataError ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-800">
                La API respondió correctamente, pero no devolvió registros de emergencias.
              </p>
              <p className="text-xs text-slate-500 max-w-xl mx-auto">
                Verifica que el usuario de la API tenga permisos de consulta sobre emergencias en{' '}
                <span className="font-mono">cruzverdesv.org/panel</span> o revisa el enlace y el
                método de autenticación en Configurar API.
              </p>
              {meta?.rawTopKeys && meta.rawTopKeys.length > 0 && (
                <p className="text-[11px] text-slate-500 font-mono">
                  Claves recibidas en la respuesta: {meta.rawTopKeys.join(', ')}
                </p>
              )}
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void loadData(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reintentar consulta
                </button>
                {canConfigure && (
                  <button
                    type="button"
                    onClick={() => setShowConfigModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Probar en Configurar API
                  </button>
                )}
              </div>
            </div>
          ) : filteredRecords.length === 0 && activeTab !== 'anual' ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-800">
                Ninguna emergencia coincide con los filtros seleccionados.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restablecer filtros
              </button>
            </div>
          ) : (
            <div>
              {activeTab === 'resumen' && (
                <EmergenciasResumenView
                  records={filteredRecords}
                  onSelectTipo={handleToggleTipoFilter}
                />
              )}
              {activeTab === 'tipos' && (
                <EmergenciasPorTipoView
                  records={filteredRecords}
                  onSelectTipo={handleToggleTipoFilter}
                />
              )}
              {activeTab === 'anual' && (
                <EmergenciasComparativaAnualView
                  allRecords={
                    // En comparativa anual respetamos filtros de tipo/seccional/depto/hora/estado, pero dejamos todos los años disponibles
                    applyEmergenciasFilters(records, {
                      ...filters,
                      preset: 'todo',
                      fechaInicio: '',
                      fechaFin: '',
                    })
                  }
                />
              )}
              {activeTab === 'personalizadas' && (
                <EmergenciasPersonalizadasView
                  records={filteredRecords}
                  rawKeys={rawKeys}
                  config={customConfig}
                  onChangeConfig={setCustomConfig}
                  savedViews={savedViews}
                  isAdmin={isAdmin}
                  onSaveView={handleSaveCustomView}
                  onApplyView={handleApplySavedView}
                  onDeleteView={handleDeleteSavedView}
                />
              )}
              {activeTab === 'tabla' && (
                <EmergenciasTablaView
                  records={filteredRecords}
                  rawKeys={rawKeys}
                  schema={schema}
                />
              )}
            </div>
          )}
        </>
      )}

      {/* Modal seguro de credenciales API (solo Admin / permiso config) */}
      <EmergenciasConfigModal
        isOpen={showConfigModal}
        status={status}
        onClose={() => setShowConfigModal(false)}
        onSaved={() => {
          setShowConfigModal(false);
          void loadStatusAndData(true);
        }}
      />

      {/* Modal de adaptación de campos de la API */}
      <EmergenciasFieldMapperModal
        isOpen={showFieldMapper}
        schema={schema}
        overrides={mappingOverrides}
        onClose={() => setShowFieldMapper(false)}
        onApply={handleApplyFieldMapping}
      />
    </div>
  );
}
