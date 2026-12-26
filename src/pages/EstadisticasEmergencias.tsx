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
  FileText,
  Image as ImageIcon,
  Sliders,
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
  DIAS_SEMANA,
  GRUPOS_ETARIOS_ORDEN,
  fetchEmergenciasStatus,
  fetchEmergenciasDatos,
  normalizeEmergenciasDataset,
  loadFieldMappingOverrides,
  saveFieldMappingOverrides,
  resolveDatePresetRange,
  applyEmergenciasFilters,
  applyValueAliasesToRecords,
  EmergenciasValueAliases,
  computeExecutiveSummary,
  formatGeneroLabel,
  loadSavedEmergenciaViews,
  saveEmergenciaView,
  deleteEmergenciaView,
} from '../lib/emergenciasStats';
import EmergenciasConfigModal from '../components/emergencias/EmergenciasConfigModal';
import EmergenciasFieldMapperModal from '../components/emergencias/EmergenciasFieldMapperModal';
import EmergenciasPdfReportModal from '../components/emergencias/EmergenciasPdfReportModal';
import EmergenciasConsolidadoRedesModal from '../components/emergencias/EmergenciasConsolidadoRedesModal';
import EmergenciasReportConfigTab from '../components/emergencias/EmergenciasReportConfigTab';
import EmergenciasValueAliasesTab from '../components/emergencias/EmergenciasValueAliasesTab';
import EmergenciasMapaPanel from '../components/emergencias/EmergenciasMapaPanel';
import {
  DEFAULT_REPORT_CONFIG,
  EmergenciasReportConfig,
  getCachedEmergenciasReportConfig,
  loadEmergenciasReportConfig,
  resolveDefaultEmergenciasFilterRange,
  saveEmergenciasReportConfig,
} from '../lib/emergenciasReportConfig';
import {
  EmergenciasResumenView,
  EmergenciasTerritorioDemografiaView,
  EmergenciasPorTipoView,
  EmergenciasComparativaAnualView,
  EmergenciasPersonalizadasView,
  EmergenciasTablaView,
} from '../components/emergencias/EmergenciasChartsPanel';

type ActiveTab =
  | 'resumen'
  | 'mapa'
  | 'territorio'
  | 'tipos'
  | 'anual'
  | 'personalizadas'
  | 'tabla'
  | 'config_reporte'
  | 'alias';

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

const DATE_PRESETS: Array<{ key: DatePresetKey; label: string }> = [
  { key: 'todo', label: 'Todo' },
  { key: 'hoy', label: 'Último día' },
  { key: 'ultimos_7d', label: '7 días' },
  { key: 'ultimos_30d', label: '30 días' },
  { key: 'este_mes', label: 'Mes actual' },
  { key: 'mes_anterior', label: 'Mes ant.' },
  { key: 'este_anio', label: 'Año actual' },
];

const SHIFT_PRESETS: Array<{ label: string; start: string; end: string }> = [
  { label: 'Madrugada (00–06h)', start: '00:00', end: '05:59' },
  { label: 'Mañana (06–12h)', start: '06:00', end: '11:59' },
  { label: 'Tarde (12–18h)', start: '12:00', end: '17:59' },
  { label: 'Noche (18–00h)', start: '18:00', end: '23:59' },
  { label: 'Diurno (06–18h)', start: '06:00', end: '17:59' },
  { label: 'Nocturno (18–06h)', start: '18:00', end: '05:59' },
];

const AUTO_REFRESH_OPTIONS = [
  { seconds: 0, label: 'Manual' },
  { seconds: 60, label: 'Cada 1 min' },
  { seconds: 300, label: 'Cada 5 min' },
];

function formatInt(n: number): string {
  return new Intl.NumberFormat('es-SV').format(Math.round(n));
}

export default function EstadisticasEmergencias() {
  const { user, userName, role, permissions } = useAuth();
  const isAdmin = role === 'admin' || role === 'superadmin';
  const canUseFilters = isAdmin || Boolean(permissions.emergencias_usar_filtros);
  const canExportPdf = isAdmin || Boolean(permissions.emergencias_export_pdf);
  const canExportRedes = isAdmin || Boolean(permissions.emergencias_export_redes);
  const canConfigReporte =
    isAdmin ||
    Boolean(permissions.emergencias_config_reporte || permissions.config_estadisticas_emergencias);
  const canConfigApiLocal =
    isAdmin ||
    Boolean(permissions.emergencias_config_api || permissions.config_estadisticas_emergencias);

  const [status, setStatus] = useState<EmergenciasApiStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showFieldMapper, setShowFieldMapper] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [showRedesModal, setShowRedesModal] = useState(false);
  const [reportConfig, setReportConfig] = useState<EmergenciasReportConfig>(DEFAULT_REPORT_CONFIG);
  const [reportConfigSource, setReportConfigSource] = useState<'supabase' | 'local'>('local');
  const [reportConfigUpdatedAt, setReportConfigUpdatedAt] = useState<string | null>(null);
  const [reportConfigUpdatedBy, setReportConfigUpdatedBy] = useState<string | null>(null);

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
  const [filters, setFilters] = useState<EmergenciasFilterState>(() => {
    const cached = getCachedEmergenciasReportConfig();
    const def = resolveDefaultEmergenciasFilterRange(cached);
    return {
      ...DEFAULT_FILTERS,
      preset: def.preset,
      fechaInicio: def.fechaInicio,
      fechaFin: def.fechaFin,
    };
  });
  const [customConfig, setCustomConfig] = useState<CustomAnalyticsConfig>(DEFAULT_CUSTOM_CONFIG);
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(300);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(true);

  const [savedViews, setSavedViews] = useState<SavedEmergenciaView[]>([]);
  const [newRecordIds, setNewRecordIds] = useState<string[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const rawKeysRef = useRef<string[]>([]);
  const mappingOverridesRef = useRef<FieldMappingOverrides>(mappingOverrides);
  const reportConfigRef = useRef<EmergenciasReportConfig>(reportConfig);
  const processedNewFieldsRef = useRef<Set<string>>(new Set());
  const seenRecordIdsRef = useRef<Set<string>>(new Set());
  const loadedUpstreamRangeRef = useRef<{ desde: string; hasta: string } | null>(null);
  const initialDefaultAppliedRef = useRef(false);
  const canConfigApi = status?.canConfigure ?? canConfigApiLocal;

  useEffect(() => {
    rawKeysRef.current = rawKeys;
  }, [rawKeys]);

  useEffect(() => {
    mappingOverridesRef.current = mappingOverrides;
  }, [mappingOverrides]);

  useEffect(() => {
    reportConfigRef.current = reportConfig;
  }, [reportConfig]);

  useEffect(() => {
    if (!canConfigReporte && (activeTab === 'config_reporte' || activeTab === 'alias')) {
      setActiveTab('resumen');
    }
  }, [canConfigReporte, activeTab]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const handleApplyFieldMapping = useCallback(
    (nextOverrides: FieldMappingOverrides, nextReportConfig?: EmergenciasReportConfig) => {
      saveFieldMappingOverrides(nextOverrides);
      mappingOverridesRef.current = nextOverrides;
      setMappingOverrides(nextOverrides);
      if (rawRecords.length > 0) {
        const res = normalizeEmergenciasDataset(rawRecords, nextOverrides);
        setRecords(res.records);
        rawKeysRef.current = res.rawKeys;
        setRawKeys(res.rawKeys);
        setSchema(res.schema);
      }
      if (nextReportConfig) {
        reportConfigRef.current = nextReportConfig;
        setReportConfig(nextReportConfig);
        void saveEmergenciasReportConfig(nextReportConfig, {
          id: user?.id || null,
          name: userName || user?.email || 'Administrador',
        });
        showToast('Campos de la API y visibilidad en PDF/Redes guardados.');
      } else {
        showToast('Mapeo de campos de la API actualizado.');
      }
    },
    [rawRecords, showToast, user?.id, user?.email, userName]
  );

  const loadData = useCallback(
    async (
      forceRefresh = false,
      rangeOverride?: { desde?: string; hasta?: string; upstreamFilter?: boolean }
    ): Promise<string[]> => {
      if (inFlightRef.current) return rawKeysRef.current;
      inFlightRef.current = true;
      setDataLoading(true);
      setDataError(null);
      try {
        const useUpstream = Boolean(
          rangeOverride?.upstreamFilter && (rangeOverride.desde || rangeOverride.hasta)
        );
        const result = await fetchEmergenciasDatos({
          refresh: forceRefresh,
          desde: useUpstream ? rangeOverride?.desde : undefined,
          hasta: useUpstream ? rangeOverride?.hasta : undefined,
          upstreamFilter: useUpstream,
          mappingOverrides: mappingOverridesRef.current,
        });
        loadedUpstreamRangeRef.current = useUpstream
          ? { desde: rangeOverride?.desde || '', hasta: rangeOverride?.hasta || '' }
          : null;
        // Detectar nuevos registros agregados después de la carga inicial
        if (seenRecordIdsRef.current.size === 0) {
          const seed = new Set<string>();
          for (const rec of result.records) seed.add(rec.id);
          seenRecordIdsRef.current = seed;
          setNewRecordIds([]);
        } else {
          const added: string[] = [];
          for (const rec of result.records) {
            if (!seenRecordIdsRef.current.has(rec.id)) {
              added.push(rec.id);
              seenRecordIdsRef.current.add(rec.id);
            }
          }
          if (added.length > 0) {
            setNewRecordIds((prev) => Array.from(new Set([...added, ...prev])).slice(0, 150));
          }
        }
        setRawRecords(result.rawRecords);
        setRecords(result.records);
        rawKeysRef.current = result.rawKeys;
        setRawKeys(result.rawKeys);
        setSchema(result.schema);
        setMeta(result.meta);
        return result.rawKeys;
      } catch (err: any) {
        if (err?.code === 'NOT_CONFIGURED') {
          setRawRecords([]);
          setRecords([]);
          rawKeysRef.current = [];
          setRawKeys([]);
          setSchema(null);
          setMeta(null);
          setDataError(null);
        } else {
          setDataError(err?.message || 'No se pudieron consultar los datos de emergencias.');
        }
        return [];
      } finally {
        setDataLoading(false);
        inFlightRef.current = false;
      }
    },
    []
  );

  const loadStatusAndData = useCallback(
    async (forceRefresh = false) => {
      setStatusLoading(true);
      try {
        const [st, cfgRes] = await Promise.all([
          fetchEmergenciasStatus(),
          loadEmergenciasReportConfig(),
        ]);
        setStatus(st);
        setReportConfig(cfgRes.config);
        reportConfigRef.current = cfgRes.config;
        setReportConfigSource(cfgRes.source);
        setReportConfigUpdatedAt(cfgRes.updatedAt || null);
        setReportConfigUpdatedBy(cfgRes.updatedByNombre || null);

        const defRange = resolveDefaultEmergenciasFilterRange(cfgRes.config);
        if (!initialDefaultAppliedRef.current) {
          initialDefaultAppliedRef.current = true;
          setFilters({
            ...DEFAULT_FILTERS,
            preset: defRange.preset,
            fechaInicio: defRange.fechaInicio,
            fechaFin: defRange.fechaFin,
          });
        }

        if (st.configured) {
          const shouldSendUpstream =
            cfgRes.config.defaultSendToApi !== false &&
            cfgRes.config.defaultFilterPreset !== 'todo' &&
            Boolean(defRange.fechaInicio || defRange.fechaFin);
          await loadData(
            forceRefresh,
            shouldSendUpstream
              ? {
                  desde: defRange.fechaInicio,
                  hasta: defRange.fechaFin,
                  upstreamFilter: true,
                }
              : { upstreamFilter: false }
          );
        } else {
          setRawRecords([]);
          setRecords([]);
          rawKeysRef.current = [];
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

  useEffect(() => {
    if (!status?.configured || autoRefreshSec <= 0) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void loadData(true);
      }
    }, autoRefreshSec * 1000);
    return () => clearInterval(timer);
  }, [status?.configured, autoRefreshSec, loadData]);

  // Detección automática de nuevas columnas de la API cuando las opciones automáticas están activas
  useEffect(() => {
    if (rawKeys.length === 0) return;
    const currentCfg = reportConfigRef.current;
    const known = currentCfg.knownApiFields || [];
    if (known.length === 0) return;
    const knownSet = new Set(known);
    const newlyFound = rawKeys.filter(
      (k) => !knownSet.has(k) && !processedNewFieldsRef.current.has(k)
    );
    if (newlyFound.length === 0) return;

    newlyFound.forEach((k) => processedNewFieldsRef.current.add(k));

    const nextExtraPdf = currentCfg.autoIncludeNewFieldsPdf
      ? Array.from(new Set([...(currentCfg.extraFieldsPdf || []), ...newlyFound]))
      : currentCfg.extraFieldsPdf || [];
    const nextExtraRedes = currentCfg.autoIncludeNewFieldsRedes
      ? Array.from(new Set([...(currentCfg.extraFieldsRedes || []), ...newlyFound]))
      : currentCfg.extraFieldsRedes || [];

    const nextCfg: EmergenciasReportConfig = {
      ...currentCfg,
      knownApiFields: Array.from(new Set([...known, ...newlyFound])),
      extraFieldsPdf: nextExtraPdf,
      extraFieldsRedes: nextExtraRedes,
    };
    reportConfigRef.current = nextCfg;
    setReportConfig(nextCfg);
    if (canConfigReporte || canConfigApi) {
      void saveEmergenciasReportConfig(nextCfg, {
        id: user?.id || null,
        name: userName || user?.email || 'Sistema',
      });
    }
    if (currentCfg.autoIncludeNewFieldsPdf || currentCfg.autoIncludeNewFieldsRedes) {
      showToast(
        `Nuevos campos API detectados y agregados automáticamente: ${newlyFound.join(', ')}`
      );
    }
  }, [rawKeys, canConfigReporte, canConfigApi, user?.id, user?.email, userName, showToast]);

  // Registros con alias personalizados aplicados (conservando `records` y `rec.raw` intactos)
  const aliasedRecords = useMemo(
    () => applyValueAliasesToRecords(records, reportConfig.valueAliases),
    [records, reportConfig.valueAliases]
  );

  // Fecha máxima real del dataset (para que presets como "Último día / 7 días / 30 días" siempre cuadren con los datos reales)
  const datasetDateBounds = useMemo(() => {
    let min = '';
    let max = '';
    for (const r of aliasedRecords) {
      if (!r.fechaISO) continue;
      if (!min || r.fechaISO < min) min = r.fechaISO;
      if (!max || r.fechaISO > max) max = r.fechaISO;
    }
    return { min, max };
  }, [aliasedRecords]);

  // Catálogos únicos derivados de la API (incluyendo distritos en cascada según departamento)
  const filterOptions = useMemo(() => {
    const tipos = new Set<string>();
    const categorias = new Set<string>();
    const seccionales = new Set<string>();
    const departamentos = new Set<string>();
    const distritosByDepto = new Map<string, Set<string>>();
    const allDistritos = new Set<string>();
    const equipos = new Set<string>();
    const generos = new Set<string>();

    for (const r of aliasedRecords) {
      if (r.tipo) tipos.add(r.tipo);
      if (r.categoriaOperativa) categorias.add(r.categoriaOperativa);
      if (r.seccional) seccionales.add(r.seccional);
      if (r.departamento) departamentos.add(r.departamento);
      if (r.distrito) {
        allDistritos.add(r.distrito);
        if (r.departamento) {
          let set = distritosByDepto.get(r.departamento);
          if (!set) {
            set = new Set<string>();
            distritosByDepto.set(r.departamento, set);
          }
          set.add(r.distrito);
        }
      }
      if (r.equipo) equipos.add(r.equipo);
      if (r.genero) generos.add(r.genero);
    }

    const activeDistritos = filters.departamento
      ? Array.from(distritosByDepto.get(filters.departamento) || [])
      : Array.from(allDistritos);

    return {
      tipos: Array.from(tipos).sort((a, b) => a.localeCompare(b, 'es')),
      categorias: Array.from(categorias).sort((a, b) => a.localeCompare(b, 'es')),
      seccionales: Array.from(seccionales).sort((a, b) => a.localeCompare(b, 'es')),
      departamentos: Array.from(departamentos).sort((a, b) => a.localeCompare(b, 'es')),
      distritos: activeDistritos.sort((a, b) => a.localeCompare(b, 'es')),
      equipos: Array.from(equipos).sort((a, b) => a.localeCompare(b, 'es', { numeric: true })),
      generos: Array.from(generos).sort((a, b) => a.localeCompare(b, 'es')),
    };
  }, [aliasedRecords, filters.departamento]);

  // Registros filtrados
  const filteredRecords = useMemo(
    () => applyEmergenciasFilters(aliasedRecords, filters),
    [aliasedRecords, filters]
  );

  // Resumen ejecutivo integral (alimenta KPIs, gráficas y el generador de Reporte PDF)
  const executiveSummary = useMemo(
    () => computeExecutiveSummary(filteredRecords),
    [filteredRecords]
  );

  // Conteo de filtros activos
  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (filters.fechaInicio || filters.fechaFin) n++;
    if (filters.horaInicio || filters.horaFin) n++;
    if (filters.diaSemana !== '') n++;
    if (filters.tipos.length > 0) n += filters.tipos.length;
    if (filters.categoriaOperativa) n++;
    if (filters.condicionAtencion) n++;
    if (filters.seccional) n++;
    if (filters.departamento) n++;
    if (filters.distrito) n++;
    if (filters.equipo) n++;
    if (filters.genero) n++;
    if (filters.grupoEtario) n++;
    if (filters.edadMin || filters.edadMax) n++;
    if (filters.busqueda.trim()) n++;
    return n;
  }, [filters]);

  const applyDatePreset = (preset: DatePresetKey) => {
    const range = resolveDatePresetRange(preset, preset === 'todo' ? undefined : datasetDateBounds.max || undefined);
    setFilters((prev) => ({
      ...prev,
      preset,
      fechaInicio: range.fechaInicio,
      fechaFin: range.fechaFin,
    }));
    const loaded = loadedUpstreamRangeRef.current;
    if (loaded) {
      const needsFull =
        preset === 'todo' ||
        (loaded.desde && (!range.fechaInicio || range.fechaInicio < loaded.desde)) ||
        (loaded.hasta && (!range.fechaFin || range.fechaFin > loaded.hasta));
      if (needsFull && status?.configured) {
        void loadData(false, { upstreamFilter: false });
      }
    }
  };

  const applyShiftHours = (start: string, end: string) => {
    setFilters((prev) => ({ ...prev, horaInicio: start, horaFin: end }));
  };

  const handleToggleTipoFilter = (tipo: string) => {
    if (!canUseFilters) return;
    setFilters((prev) => {
      const exists = prev.tipos.includes(tipo);
      return {
        ...prev,
        tipos: exists ? prev.tipos.filter((t) => t !== tipo) : [...prev.tipos, tipo],
      };
    });
  };

  const handleSelectDepartamento = (depto: string) => {
    if (!canUseFilters) return;
    setFilters((prev) => ({
      ...prev,
      departamento: prev.departamento === depto ? '' : depto,
      distrito: '',
    }));
  };

  const handleSelectSeccional = (secc: string) => {
    if (!canUseFilters) return;
    setFilters((prev) => ({
      ...prev,
      seccional: prev.seccional === secc ? '' : secc,
    }));
  };

  const handleSelectEquipo = (eq: string) => {
    if (!canUseFilters) return;
    setFilters((prev) => ({
      ...prev,
      equipo: prev.equipo === eq ? '' : eq,
    }));
  };

  const resetFilters = () => {
    const defRange = resolveDefaultEmergenciasFilterRange(reportConfigRef.current);
    setFilters({
      ...DEFAULT_FILTERS,
      preset: defRange.preset,
      fechaInicio: defRange.fechaInicio,
      fechaFin: defRange.fechaFin,
    });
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

  const handleSaveReportConfig = async (next: EmergenciasReportConfig) => {
    setReportConfig(next);
    const res = await saveEmergenciasReportConfig(next, {
      id: user?.id || null,
      name: userName || user?.email || 'Administrador',
    });
    if (res.savedToDb) {
      setReportConfigSource('supabase');
      setReportConfigUpdatedAt(new Date().toISOString());
      setReportConfigUpdatedBy(userName || user?.email || 'Administrador');
      showToast('Configuración de reporte y consolidado guardada en Supabase.');
    } else {
      setReportConfigSource('local');
      showToast('Configuración de reporte guardada localmente.');
    }
    return res;
  };

  const handleSaveValueAliases = async (nextAliases: EmergenciasValueAliases) => {
    const nextCfg: EmergenciasReportConfig = {
      ...reportConfigRef.current,
      valueAliases: nextAliases,
    };
    return handleSaveReportConfig(nextCfg);
  };

  return (
    <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Cabecera ejecutiva */}
      <header className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Centro Estadístico de Emergencias en Tiempo Real
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
            <span>Fuente: API REST Cruz Verde (solo lectura)</span>
            {datasetDateBounds.min && datasetDateBounds.max && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Cobertura: {datasetDateBounds.min} al {datasetDateBounds.max}
                </span>
              </>
            )}
            {meta?.fetchedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>Actualizado: {formatFechaHoraSV(meta.fetchedAt)}</span>
              </>
            )}
            {status?.configured && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-slate-700">
                  {formatInt(filteredRecords.length)} de {formatInt(records.length)} registros
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {status?.configured && records.length > 0 && (
            <>
              {canExportPdf && (
                <button
                  type="button"
                  onClick={() => setShowPdfModal(true)}
                  disabled={filteredRecords.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Emitir Reporte PDF
                </button>
              )}

              {canExportRedes && (
                <button
                  type="button"
                  onClick={() => setShowRedesModal(true)}
                  disabled={filteredRecords.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Emitir Consolidado Digital Redes
                </button>
              )}

              {canConfigReporte && (
                <button
                  type="button"
                  onClick={() => setActiveTab('config_reporte')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === 'config_reporte'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
                  }`}
                  title="Personalizar encabezados, logos, colores y formatos del PDF y Consolidado Redes"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  Ajuste Reporte
                </button>
              )}
            </>
          )}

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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
                {dataLoading ? 'Actualizando...' : 'Actualizar'}
              </button>
            </>
          )}

          {canConfigApi && rawKeys.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFieldMapper(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Revisar o ajustar mapeo de columnas de la API"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Campos ({rawKeys.length})
            </button>
          )}

          {canConfigApi && (
            <button
              type="button"
              onClick={() => setShowConfigModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
              API
            </button>
          )}
        </div>
      </header>

      {/* Toast breve */}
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
        <section className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 max-w-2xl mx-auto text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-slate-900">
              Conecta la API REST de Emergencias
            </h2>
            <p className="text-sm text-slate-600 max-w-lg mx-auto">
              Para consultar en tiempo real la base de datos de emergencias de Cruz Verde (
              <span className="font-mono text-xs text-slate-800">
                cruzverdesv.org/panel/api/v1/datos/emergencias
              </span>
              ), ingresa las credenciales de solo lectura en el servidor.
            </p>
          </div>
          {canConfigApi ? (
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
              API REST para habilitar este centro estadístico.
            </p>
          )}
        </section>
      ) : (
        <>
          {/* Error de conexión */}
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
                {canConfigApi && (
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

          {/* Panel de Filtros Avanzados (controlado por permiso emergencias_usar_filtros) */}
          {canUseFilters && (
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            {/* Presets de fecha + controles de colapso/limpieza */}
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
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-950 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Limpiar ({activeFilterCount})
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
              <div className="space-y-3.5 pt-3 border-t border-slate-100">
                {/* Fila 1: Fecha y hora combinada en formato 24h, Día de semana, Búsqueda libre */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                  <div className="lg:col-span-4 space-y-1">
                    <label className="flex items-center gap-1 text-xs font-medium text-slate-700">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      Fecha y hora desde (24h)
                    </label>
                    <div className="flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden focus-within:border-emerald-600 transition-colors">
                      <input
                        type="date"
                        aria-label="Fecha desde"
                        value={filters.fechaInicio}
                        min={datasetDateBounds.min || undefined}
                        max={datasetDateBounds.max || undefined}
                        onChange={(e) =>
                          setFilters((prev) => ({
                            ...prev,
                            preset: 'personalizado',
                            fechaInicio: e.target.value,
                          }))
                        }
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-transparent text-slate-900 focus:outline-none"
                      />
                      <span className="h-5 w-px bg-slate-200 shrink-0" aria-hidden="true" />
                      <div className="flex items-center px-1.5 gap-0.5 shrink-0 bg-slate-50/70">
                        <Clock className="w-3 h-3 text-slate-400 mr-0.5" />
                        <select
                          aria-label="Hora desde (00 a 23)"
                          value={filters.horaInicio ? filters.horaInicio.split(':')[0] || '' : ''}
                          onChange={(e) => {
                            const h = e.target.value;
                            setFilters((prev) => {
                              if (!h) return { ...prev, horaInicio: '' };
                              const mm = prev.horaInicio.split(':')[1] || '00';
                              return { ...prev, horaInicio: `${h}:${mm}` };
                            });
                          }}
                          className="py-1.5 text-xs font-mono tabular-nums bg-transparent text-slate-900 focus:outline-none cursor-pointer"
                        >
                          <option value="">--</option>
                          {HOURS_24.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </select>
                        <span className="text-xs font-mono text-slate-400">:</span>
                        <select
                          aria-label="Minuto desde (00 a 59)"
                          value={filters.horaInicio ? filters.horaInicio.split(':')[1] || '00' : ''}
                          onChange={(e) => {
                            const m = e.target.value;
                            setFilters((prev) => {
                              if (!m) return { ...prev, horaInicio: '' };
                              const hh = prev.horaInicio.split(':')[0] || '00';
                              return { ...prev, horaInicio: `${hh}:${m}` };
                            });
                          }}
                          className="py-1.5 text-xs font-mono tabular-nums bg-transparent text-slate-900 focus:outline-none cursor-pointer"
                        >
                          <option value="">--</option>
                          {MINUTES_60.map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-4 space-y-1">
                    <label className="flex items-center gap-1 text-xs font-medium text-slate-700">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      Fecha y hora hasta (24h)
                    </label>
                    <div className="flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden focus-within:border-emerald-600 transition-colors">
                      <input
                        type="date"
                        aria-label="Fecha hasta"
                        value={filters.fechaFin}
                        min={datasetDateBounds.min || undefined}
                        max={datasetDateBounds.max || undefined}
                        onChange={(e) =>
                          setFilters((prev) => ({
                            ...prev,
                            preset: 'personalizado',
                            fechaFin: e.target.value,
                          }))
                        }
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-transparent text-slate-900 focus:outline-none"
                      />
                      <span className="h-5 w-px bg-slate-200 shrink-0" aria-hidden="true" />
                      <div className="flex items-center px-1.5 gap-0.5 shrink-0 bg-slate-50/70">
                        <Clock className="w-3 h-3 text-slate-400 mr-0.5" />
                        <select
                          aria-label="Hora hasta (00 a 23)"
                          value={filters.horaFin ? filters.horaFin.split(':')[0] || '' : ''}
                          onChange={(e) => {
                            const h = e.target.value;
                            setFilters((prev) => {
                              if (!h) return { ...prev, horaFin: '' };
                              const mm = prev.horaFin.split(':')[1] || '59';
                              return { ...prev, horaFin: `${h}:${mm}` };
                            });
                          }}
                          className="py-1.5 text-xs font-mono tabular-nums bg-transparent text-slate-900 focus:outline-none cursor-pointer"
                        >
                          <option value="">--</option>
                          {HOURS_24.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </select>
                        <span className="text-xs font-mono text-slate-400">:</span>
                        <select
                          aria-label="Minuto hasta (00 a 59)"
                          value={filters.horaFin ? filters.horaFin.split(':')[1] || '59' : ''}
                          onChange={(e) => {
                            const m = e.target.value;
                            setFilters((prev) => {
                              if (!m) return { ...prev, horaFin: '' };
                              const hh = prev.horaFin.split(':')[0] || '23';
                              return { ...prev, horaFin: `${hh}:${m}` };
                            });
                          }}
                          className="py-1.5 text-xs font-mono tabular-nums bg-transparent text-slate-900 focus:outline-none cursor-pointer"
                        >
                          <option value="">--</option>
                          {MINUTES_60.map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-2 space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Día de la semana
                    </label>
                    <select
                      value={filters.diaSemana}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, diaSemana: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                    >
                      <option value="">Todos los días</option>
                      {DIAS_SEMANA.map((d, idx) => (
                        <option key={d} value={String(idx)}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-2 space-y-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Búsqueda rápida
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={filters.busqueda}
                        onChange={(e) =>
                          setFilters((prev) => ({ ...prev, busqueda: e.target.value }))
                        }
                        placeholder="Paciente, distrito, equipo..."
                        className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>
                </div>

                {/* Franjas rápidas de turno */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500 mr-1">Turnos rápidos:</span>
                  {SHIFT_PRESETS.map((s) => {
                    const active = filters.horaInicio === s.start && filters.horaFin === s.end;
                    return (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() =>
                          active ? applyShiftHours('', '') : applyShiftHours(s.start, s.end)
                        }
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                  {(filters.horaInicio || filters.horaFin) && (
                    <button
                      type="button"
                      onClick={() => applyShiftHours('', '')}
                      className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      Quitar horario
                    </button>
                  )}
                </div>

                {/* Fila 2: Operativo y Geográfico (Categoría, Tipo, Condición, Seccional, Departamento, Distrito en cascada) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                  <select
                    aria-label="Filtrar por categoría operativa"
                    value={filters.categoriaOperativa}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, categoriaOperativa: e.target.value }))
                    }
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Todas las categorías</option>
                    {filterOptions.categorias.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Agregar filtro por tipo de emergencia"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) handleToggleTipoFilter(e.target.value);
                    }}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">
                      {filters.tipos.length > 0
                        ? `Tipos (${filters.tipos.length}) + agregar`
                        : `Todos los tipos (${filterOptions.tipos.length})`}
                    </option>
                    {filterOptions.tipos.map((t) => (
                      <option key={t} value={t}>
                        {filters.tipos.includes(t) ? `✓ ${t}` : t}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filtrar por condición de atención"
                    value={filters.condicionAtencion}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, condicionAtencion: e.target.value }))
                    }
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Todas las condiciones</option>
                    <option value="Atención efectiva">Atención efectiva</option>
                    <option value="Fallecido / Recuperación">Fallecido / Recuperación</option>
                    <option value="No atendido">No atendido</option>
                    <option value="Falsa alarma">Falsa alarma</option>
                  </select>

                  <select
                    aria-label="Filtrar por seccional"
                    value={filters.seccional}
                    onChange={(e) => setFilters((prev) => ({ ...prev, seccional: e.target.value }))}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Todas las seccionales ({filterOptions.seccionales.length})</option>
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
                      setFilters((prev) => ({
                        ...prev,
                        departamento: e.target.value,
                        distrito: '',
                      }))
                    }
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Todos los deptos. ({filterOptions.departamentos.length})</option>
                    {filterOptions.departamentos.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filtrar por distrito"
                    value={filters.distrito}
                    onChange={(e) => setFilters((prev) => ({ ...prev, distrito: e.target.value }))}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">
                      {filters.departamento
                        ? `Distritos de ${filters.departamento} (${filterOptions.distritos.length})`
                        : `Todos los distritos (${filterOptions.distritos.length})`}
                    </option>
                    {filterOptions.distritos.map((dist) => (
                      <option key={dist} value={dist}>
                        {dist}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Fila 3: Equipo/Unidad + Demografía (Género, Grupo Etario, Rango de Edad Mín/Máx) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                  <div className="lg:col-span-3">
                    <select
                      aria-label="Filtrar por equipo o unidad"
                      value={filters.equipo}
                      onChange={(e) => setFilters((prev) => ({ ...prev, equipo: e.target.value }))}
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                    >
                      <option value="">Todos los equipos ({filterOptions.equipos.length})</option>
                      {filterOptions.equipos.map((eq) => (
                        <option key={eq} value={eq}>
                          Equipo {eq}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-3">
                    <select
                      aria-label="Filtrar por género"
                      value={filters.genero}
                      onChange={(e) => setFilters((prev) => ({ ...prev, genero: e.target.value }))}
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                    >
                      <option value="">Todos los géneros</option>
                      {filterOptions.generos.map((g) => (
                        <option key={g} value={g}>
                          {formatGeneroLabel(g)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-3">
                    <select
                      aria-label="Filtrar por grupo etario"
                      value={filters.grupoEtario}
                      onChange={(e) =>
                        setFilters((prev) => ({ ...prev, grupoEtario: e.target.value }))
                      }
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                    >
                      <option value="">Todos los grupos de edad</option>
                      {GRUPOS_ETARIOS_ORDEN.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="lg:col-span-3 grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={filters.edadMin}
                      onChange={(e) => setFilters((prev) => ({ ...prev, edadMin: e.target.value }))}
                      placeholder="Edad mín."
                      aria-label="Edad mínima"
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={filters.edadMax}
                      onChange={(e) => setFilters((prev) => ({ ...prev, edadMax: e.target.value }))}
                      placeholder="Edad máx."
                      aria-label="Edad máxima"
                      className="w-full px-2.5 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                {/* Tipos seleccionados removibles */}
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
          )}

          {/* Franja Ejecutiva de 4 KPIs reales (Single-elevation, tabular-nums) */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Total emergencias</p>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {formatInt(executiveSummary.total)}
              </p>
              <p className="text-xs text-slate-500 tabular-nums mt-1">
                {executiveSummary.activeDays > 0
                  ? `${executiveSummary.avgPerDay.toFixed(1)} prom./día · ${executiveSummary.activeDays} días activos`
                  : 'Sin días activos en el filtro'}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Atenciones efectivas</p>
              <div className="flex items-baseline gap-2 mt-1">
                <p className="text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                  {formatInt(executiveSummary.atencionesEfectivas)}
                </p>
                <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
                  ({executiveSummary.tasaEfectividadPct.toFixed(1)}%)
                </span>
              </div>
              <p className="text-xs text-slate-500 tabular-nums mt-1">
                {formatInt(executiveSummary.noAtendidos)} no atend. ·{' '}
                {formatInt(executiveSummary.falsasAlarmas)} falsas alarmas
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Fallecidos / Recuperación</p>
              <div className="flex items-baseline gap-2 mt-1">
                <p className="text-2xl font-bold text-rose-700 font-mono tabular-nums">
                  {formatInt(executiveSummary.fallecidos)}
                </p>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  ({executiveSummary.total > 0
                    ? ((executiveSummary.fallecidos / executiveSummary.total) * 100).toFixed(1)
                    : '0.0'}
                  %)
                </span>
              </div>
              <p
                className="text-xs text-slate-500 truncate mt-1"
                title={executiveSummary.topTipo?.label || ''}
              >
                Principal: {executiveSummary.topTipo?.label || '—'}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Perfil demográfico y cobertura</p>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {executiveSummary.edadPromedio !== null
                  ? `${executiveSummary.edadPromedio.toFixed(1)} años`
                  : '—'}
              </p>
              <p className="text-xs text-slate-500 tabular-nums mt-1">
                H {executiveSummary.hombrePct.toFixed(0)}% · M {executiveSummary.mujerPct.toFixed(0)}% ·{' '}
                {executiveSummary.seccionalesActivas} secc. · {executiveSummary.equiposActivos} eq.
              </p>
            </div>
          </section>

          {/* Navegación segmentada de vistas */}
          <nav
            aria-label="Vistas del centro estadístico de emergencias"
            className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit"
          >
            {(
              [
                { id: 'resumen', label: 'Resumen Ejecutivo' },
                { id: 'mapa', label: newRecordIds.length > 0 ? `Mapa en Vivo (+${newRecordIds.length})` : 'Mapa en Vivo' },
                { id: 'territorio', label: 'Territorio, Demografía y Equipos' },
                { id: 'tipos', label: 'Por Tipo de Emergencia' },
                { id: 'anual', label: 'Comparativa Anual' },
                { id: 'personalizadas', label: 'Análisis Personalizado' },
                { id: 'tabla', label: `Tabla de Datos (${formatInt(filteredRecords.length)})` },
                ...(canConfigReporte
                  ? [
                      { id: 'config_reporte' as ActiveTab, label: 'Configuración de Reporte' },
                      { id: 'alias' as ActiveTab, label: 'Alias de Valores' },
                    ]
                  : []),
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
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void loadData(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reintentar consulta
                </button>
                {canConfigApi && (
                  <button
                    type="button"
                    onClick={() => setShowConfigModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Configurar API
                  </button>
                )}
              </div>
            </div>
          ) : filteredRecords.length === 0 &&
            activeTab !== 'anual' &&
            activeTab !== 'config_reporte' &&
            activeTab !== 'alias' ? (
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
                  summary={executiveSummary}
                  onSelectTipo={handleToggleTipoFilter}
                  onSelectSeccional={handleSelectSeccional}
                />
              )}
              {activeTab === 'mapa' && (
                <EmergenciasMapaPanel
                  records={filteredRecords}
                  newRecordIds={newRecordIds}
                  onRefresh={() => void loadData(true)}
                  refreshing={dataLoading}
                  recentHours={reportConfig.mapaRecentHours}
                  recentMaxCount={reportConfig.mapaRecentMaxCount}
                  maxMarkers={reportConfig.mapaMaxMarkers}
                  defaultTileLayer={reportConfig.mapaTileLayer}
                  lastUpdatedLabel={
                    meta?.fetchedAt ? `Actualizado ${formatFechaHoraSV(meta.fetchedAt)}` : undefined
                  }
                />
              )}
              {activeTab === 'territorio' && (
                <EmergenciasTerritorioDemografiaView
                  summary={executiveSummary}
                  onSelectDepartamento={handleSelectDepartamento}
                  onSelectEquipo={handleSelectEquipo}
                />
              )}
              {activeTab === 'tipos' && (
                <EmergenciasPorTipoView
                  records={filteredRecords}
                  summary={executiveSummary}
                  onSelectTipo={handleToggleTipoFilter}
                />
              )}
              {activeTab === 'anual' && (
                <EmergenciasComparativaAnualView
                  allRecords={applyEmergenciasFilters(aliasedRecords, {
                    ...filters,
                    preset: 'todo',
                    fechaInicio: '',
                    fechaFin: '',
                  })}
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
                  onOpenPdfModal={canExportPdf ? () => setShowPdfModal(true) : undefined}
                />
              )}
              {activeTab === 'config_reporte' && canConfigReporte && (
                <EmergenciasReportConfigTab
                  config={reportConfig}
                  canSaveGlobal={canConfigReporte}
                  canExportPdf={canExportPdf}
                  canExportRedes={canExportRedes}
                  configSource={reportConfigSource}
                  updatedAt={reportConfigUpdatedAt}
                  updatedByNombre={reportConfigUpdatedBy}
                  onChangeConfig={setReportConfig}
                  onSaveConfig={handleSaveReportConfig}
                  onOpenPdfModal={() => setShowPdfModal(true)}
                  onOpenRedesModal={() => setShowRedesModal(true)}
                />
              )}
              {activeTab === 'alias' && canConfigReporte && (
                <EmergenciasValueAliasesTab
                  records={records}
                  valueAliases={reportConfig.valueAliases || {}}
                  canSaveGlobal={canConfigReporte}
                  onChangeAliases={(nextAliases) =>
                    setReportConfig((prev) => ({ ...prev, valueAliases: nextAliases }))
                  }
                  onSaveAliases={handleSaveValueAliases}
                />
              )}
            </div>
          )}
        </>
      )}

      {/* Modal seguro de credenciales API */}
      <EmergenciasConfigModal
        isOpen={showConfigModal && canConfigApi}
        status={status}
        onClose={() => setShowConfigModal(false)}
        onSaved={() => {
          setShowConfigModal(false);
          void loadStatusAndData(true);
        }}
      />

      {/* Modal de adaptación y detección de campos de la API */}
      <EmergenciasFieldMapperModal
        isOpen={showFieldMapper && canConfigApi}
        schema={schema}
        overrides={mappingOverrides}
        reportConfig={reportConfig}
        refreshingApi={dataLoading}
        onRefreshApi={() => loadData(true)}
        onClose={() => setShowFieldMapper(false)}
        onApply={handleApplyFieldMapping}
      />

      {/* Modal de Generador de Reporte PDF Ejecutivo */}
      <EmergenciasPdfReportModal
        isOpen={showPdfModal && canExportPdf}
        onClose={() => setShowPdfModal(false)}
        records={filteredRecords}
        summary={executiveSummary}
        filters={filters}
        issuedBy={userName || user?.email || 'Usuario'}
        reportConfig={reportConfig}
        onOpenConfigTab={canConfigReporte ? () => setActiveTab('config_reporte') : undefined}
      />

      {/* Modal de Consolidado Digital para Redes Sociales (Estilo iOS) */}
      <EmergenciasConsolidadoRedesModal
        isOpen={showRedesModal && canExportRedes}
        onClose={() => setShowRedesModal(false)}
        records={filteredRecords}
        summary={executiveSummary}
        filters={filters}
        reportConfig={reportConfig}
        onOpenConfigTab={canConfigReporte ? () => setActiveTab('config_reporte') : undefined}
      />
    </div>
  );
}
