import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Car,
  Flame,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import {
  DashboardEmergenciaDateRange,
  DashboardEmergenciaWidgetConfig,
  DashboardSectionConfig,
  normalizeEmergenciaWidgetConfig,
} from '../../lib/dashboardBuilder';
import {
  applyValueAliasesToRecords,
  EmergenciasValueAliases,
  fetchEmergenciasDatosForWidget,
  NormalizedEmergencia,
} from '../../lib/emergenciasStats';
import {
  DEFAULT_REPORT_CONFIG,
  loadEmergenciasReportConfig,
  MapaTileLayer,
} from '../../lib/emergenciasReportConfig';
import EmergenciasMapaPanel from '../emergencias/EmergenciasMapaPanel';
import { formatFechaHoraSV, getElSalvadorDateString } from '../../utils/dateUtils';

interface DashboardEmergenciasWidgetProps {
  section: DashboardSectionConfig;
  previewMode?: boolean;
}

function normText(v: string): string {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function computeRangeBounds(
  cfg: DashboardEmergenciaWidgetConfig
): { start: string; end: string; label: string } {
  const today = getElSalvadorDateString();
  const [yearStr, monthStr] = today.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);

  switch (cfg.dateRangeMode) {
    case 'hoy':
      return { start: today, end: today, label: `Hoy (${today})` };
    case 'ultimos_7d':
      return { start: shiftIsoDate(today, -6), end: today, label: 'Últimos 7 días' };
    case 'ultimos_30d':
      return { start: shiftIsoDate(today, -29), end: today, label: 'Últimos 30 días' };
    case 'ultimos_n_dias': {
      const days = Math.max(1, Math.min(365, cfg.customDays || 7));
      return {
        start: shiftIsoDate(today, -(days - 1)),
        end: today,
        label: days === 1 ? 'Último día' : `Últimos ${days} días`,
      };
    }
    case 'este_mes': {
      const start = `${yearStr}-${monthStr}-01`;
      return { start, end: today, label: 'Este mes' };
    }
    case 'mes_anterior': {
      const prevYear = month === 1 ? year - 1 : year;
      const prevMonth = month === 1 ? 12 : month - 1;
      const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
      const pm = String(prevMonth).padStart(2, '0');
      return {
        start: `${prevYear}-${pm}-01`,
        end: `${prevYear}-${pm}-${String(lastDay).padStart(2, '0')}`,
        label: 'Mes anterior',
      };
    }
    case 'este_anio':
      return { start: `${yearStr}-01-01`, end: today, label: `Año ${yearStr}` };
    case 'rango_fechas': {
      const start = cfg.fechaInicio || '';
      const end = cfg.fechaFin || '';
      if (start && end) return { start, end, label: `${start} al ${end}` };
      if (start) return { start, end: '', label: `Desde ${start}` };
      if (end) return { start: '', end, label: `Hasta ${end}` };
      return { start: '', end: '', label: 'Rango personalizado (sin fechas)' };
    }
    case 'todo':
    default:
      return { start: '', end: '', label: 'Histórico completo' };
  }
}

export function getDateRangeLabel(mode: DashboardEmergenciaDateRange): string {
  switch (mode) {
    case 'hoy':
      return 'Hoy';
    case 'ultimos_7d':
      return 'Últimos 7 días';
    case 'ultimos_30d':
      return 'Últimos 30 días';
    case 'este_mes':
      return 'Este mes';
    case 'mes_anterior':
      return 'Mes anterior';
    case 'este_anio':
      return 'Este año';
    case 'ultimos_n_dias':
      return 'Últimos N días';
    case 'rango_fechas':
      return 'Rango de fechas';
    case 'todo':
    default:
      return 'Todo el histórico';
  }
}

function getRefreshLabel(sec: number): string {
  if (!sec || sec <= 0) return 'Actualización manual';
  if (sec < 60) return `Cada ${sec}s`;
  if (sec < 3600) return `Cada ${Math.round(sec / 60)} min`;
  const hrs = Math.round((sec / 3600) * 10) / 10;
  return hrs === 1 ? 'Cada 1 hora' : `Cada ${hrs} horas`;
}

function getHeaderIcon(
  mode: DashboardEmergenciaWidgetConfig['metricMode'],
  accentColor?: string
) {
  const style = accentColor ? { color: accentColor } : undefined;
  switch (mode) {
    case 'accidentes_transito':
      return <Car className="w-4 h-4 text-emerald-700" style={style} />;
    case 'por_seccional':
      return <Building2 className="w-4 h-4 text-emerald-700" style={style} />;
    case 'por_departamento':
    case 'mapa_en_vivo':
      return <MapPin className="w-4 h-4 text-emerald-700" style={style} />;
    case 'fallecidos_rescates':
      return <Flame className="w-4 h-4 text-emerald-700" style={style} />;
    case 'por_tipo':
    case 'resumen_general':
    default:
      return <Activity className="w-4 h-4 text-emerald-700" style={style} />;
  }
}

function classifyTransitoSubtipo(r: NormalizedEmergencia): 'moto' | 'vehiculo' | 'atropellado' | 'otros' {
  const hay = normText(`${r.tipo} ${r.subtipo} ${r.descripcion}`);
  if (hay.includes('atropell')) return 'atropellado';
  if (hay.includes('moto') || hay.includes('motocicl')) return 'moto';
  if (
    hay.includes('vehic') ||
    hay.includes('colis') ||
    hay.includes('choque') ||
    hay.includes('volcad') ||
    hay.includes('auto') ||
    hay.includes('bus') ||
    hay.includes('camion')
  ) {
    return 'vehiculo';
  }
  return 'otros';
}

function isAccidenteTransito(r: NormalizedEmergencia): boolean {
  const cat = normText(r.categoriaOperativa);
  const tipo = normText(r.tipo);
  return (
    cat.includes('transito') ||
    cat.includes('accidente') ||
    tipo.includes('transito') ||
    tipo.includes('atropell') ||
    tipo.includes('motocicl') ||
    tipo.includes('vehiculo') ||
    tipo.includes('colision') ||
    tipo.includes('volcadura')
  );
}

function isFallecidoRecord(r: NormalizedEmergencia): boolean {
  return r.condicionAtencion === 'Fallecido / Recuperación' || r.fallecidos > 0;
}

function isRescateRecord(r: NormalizedEmergencia): boolean {
  const hay = normText(`${r.categoriaOperativa} ${r.tipo} ${r.subtipo}`);
  return hay.includes('rescate');
}

function isIncendioRecord(r: NormalizedEmergencia): boolean {
  const hay = normText(`${r.categoriaOperativa} ${r.tipo} ${r.subtipo}`);
  return hay.includes('incendio') || hay.includes('quema');
}

function isEmergenciaMedica(r: NormalizedEmergencia): boolean {
  const cat = normText(r.categoriaOperativa);
  const tipo = normText(r.tipo);
  return cat.includes('medic') || tipo.includes('medic') || cat.includes('prehospital');
}

function buildTopRanking(
  rows: NormalizedEmergencia[],
  extractor: (r: NormalizedEmergencia) => string,
  limit: number
): Array<{ label: string; count: number; pct: number }> {
  const map = new Map<string, number>();
  for (const r of rows) {
    const raw = extractor(r)?.trim() || 'Sin especificar';
    map.set(raw, (map.get(raw) || 0) + 1);
  }
  const total = rows.length || 1;
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, count]) => ({
      label,
      count,
      pct: Math.round((count / total) * 1000) / 10,
    }));
}

export default function DashboardEmergenciasWidget({
  section,
  previewMode = false,
}: DashboardEmergenciasWidgetProps) {
  const cfg = useMemo(
    () => normalizeEmergenciaWidgetConfig(section.emergenciaConfig),
    [section.emergenciaConfig]
  );

  const [records, setRecords] = useState<NormalizedEmergencia[]>([]);
  const [valueAliases, setValueAliases] = useState<EmergenciasValueAliases>({});
  const [mapaDefaults, setMapaDefaults] = useState<{
    recentHours: number;
    recentMaxCount: number;
    maxMarkers: number;
    tileLayer: MapaTileLayer;
  }>({
    recentHours: DEFAULT_REPORT_CONFIG.mapaRecentHours,
    recentMaxCount: DEFAULT_REPORT_CONFIG.mapaRecentMaxCount,
    maxMarkers: DEFAULT_REPORT_CONFIG.mapaMaxMarkers,
    tileLayer: DEFAULT_REPORT_CONFIG.mapaTileLayer,
  });
  const [newRecordIds, setNewRecordIds] = useState<string[]>([]);
  const [fetchedAtMs, setFetchedAtMs] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notConfigured, setNotConfigured] = useState<boolean>(false);
  const hasRecordsRef = React.useRef(false);
  const seenIdsRef = React.useRef<Set<string>>(new Set());

  useEffect(() => {
    hasRecordsRef.current = records.length > 0;
  }, [records.length]);

  useEffect(() => {
    let active = true;
    const syncGlobalConfig = () => {
      loadEmergenciasReportConfig()
        .then((res) => {
          if (!active || !res.config) return;
          if (res.config.valueAliases) {
            setValueAliases(res.config.valueAliases);
          }
          setMapaDefaults({
            recentHours: res.config.mapaRecentHours ?? DEFAULT_REPORT_CONFIG.mapaRecentHours,
            recentMaxCount: res.config.mapaRecentMaxCount ?? DEFAULT_REPORT_CONFIG.mapaRecentMaxCount,
            maxMarkers: res.config.mapaMaxMarkers ?? DEFAULT_REPORT_CONFIG.mapaMaxMarkers,
            tileLayer: res.config.mapaTileLayer ?? DEFAULT_REPORT_CONFIG.mapaTileLayer,
          });
        })
        .catch(() => {});
    };
    syncGlobalConfig();
    window.addEventListener('emergencias_report_config_updated', syncGlobalConfig);
    return () => {
      active = false;
      window.removeEventListener('emergencias_report_config_updated', syncGlobalConfig);
    };
  }, []);

  const loadData = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) {
        setRefreshing(true);
      } else if (!hasRecordsRef.current) {
        setLoading(true);
      }
      setErrorMsg(null);
      setNotConfigured(false);
      try {
        const maxAgeMs =
          cfg.refreshIntervalSec > 0 ? Math.max(30_000, cfg.refreshIntervalSec * 1000) : 120_000;
        const entry = await fetchEmergenciasDatosForWidget({
          refresh: forceRefresh,
          maxAgeMs,
        });
        if (seenIdsRef.current.size === 0) {
          const seed = new Set<string>();
          for (const rec of entry.records) seed.add(rec.id);
          seenIdsRef.current = seed;
        } else {
          const added: string[] = [];
          for (const rec of entry.records) {
            if (!seenIdsRef.current.has(rec.id)) {
              added.push(rec.id);
              seenIdsRef.current.add(rec.id);
            }
          }
          if (added.length > 0) {
            setNewRecordIds((prev) => Array.from(new Set([...added, ...prev])).slice(0, 120));
          }
        }
        setRecords(entry.records);
        setFetchedAtMs(entry.fetchedAtMs);
      } catch (err: any) {
        if (err?.code === 'NOT_CONFIGURED' || err?.status === 503) {
          setNotConfigured(true);
          setErrorMsg(
            err?.message ||
              'La API de emergencias aún no está configurada por un administrador.'
          );
        } else {
          setErrorMsg(err?.message || 'No se pudieron consultar las estadísticas en vivo.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [cfg.refreshIntervalSec]
  );

  useEffect(() => {
    void loadData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.refreshIntervalSec]);

  useEffect(() => {
    if (previewMode || !cfg.refreshIntervalSec || cfg.refreshIntervalSec <= 0) return;
    const intervalMs = Math.max(30_000, cfg.refreshIntervalSec * 1000);
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadData(true);
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [previewMode, cfg.refreshIntervalSec, loadData]);

  const rangeInfo = useMemo(() => computeRangeBounds(cfg), [cfg]);

  const aliasedRecords = useMemo(
    () => applyValueAliasesToRecords(records, valueAliases),
    [records, valueAliases]
  );

  const filtered = useMemo(() => {
    const fCat = normText(cfg.filterCategoria || '');
    const fTipo = normText(cfg.filterTipo || '');
    const fSec = normText(cfg.filterSeccional || '');
    const fDep = normText(cfg.filterDepartamento || '');

    return aliasedRecords.filter((r) => {
      if (rangeInfo.start && (!r.fechaISO || r.fechaISO < rangeInfo.start)) return false;
      if (rangeInfo.end && (!r.fechaISO || r.fechaISO > rangeInfo.end)) return false;
      if (fCat && !normText(r.categoriaOperativa).includes(fCat)) return false;
      if (fTipo && !normText(r.tipo).includes(fTipo) && !normText(r.subtipo).includes(fTipo)) {
        return false;
      }
      if (fSec && !normText(r.seccional).includes(fSec)) return false;
      if (fDep && !normText(r.departamento).includes(fDep)) return false;
      return true;
    });
  }, [aliasedRecords, rangeInfo.start, rangeInfo.end, cfg.filterCategoria, cfg.filterTipo, cfg.filterSeccional, cfg.filterDepartamento]);

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (cfg.filterSeccional) parts.push(`Seccional: ${cfg.filterSeccional}`);
    if (cfg.filterDepartamento) parts.push(`Depto: ${cfg.filterDepartamento}`);
    if (cfg.filterCategoria) parts.push(`Categoría: ${cfg.filterCategoria}`);
    if (cfg.filterTipo) parts.push(`Tipo: ${cfg.filterTipo}`);
    return parts;
  }, [cfg.filterSeccional, cfg.filterDepartamento, cfg.filterCategoria, cfg.filterTipo]);

  const metrics = useMemo(() => {
    const total = filtered.length;
    const efectivas = filtered.filter((r) => r.condicionAtencion === 'Atención efectiva').length;
    const transitoRows = filtered.filter(isAccidenteTransito);
    const medicas = filtered.filter(isEmergenciaMedica).length;
    const rescates = filtered.filter(isRescateRecord).length;
    const incendios = filtered.filter(isIncendioRecord).length;
    const fallecidos = filtered.reduce((acc, r) => acc + (r.fallecidos > 0 ? r.fallecidos : isFallecidoRecord(r) ? 1 : 0), 0);
    const trasladados = filtered.reduce((acc, r) => acc + (Number(r.trasladados) || 0), 0);
    const pacientes = filtered.reduce((acc, r) => acc + (Number(r.pacientes) || 0), 0);
    const tasaEfectiva = total > 0 ? Math.round((efectivas / total) * 100) : 0;

    let moto = 0;
    let vehiculo = 0;
    let atropellado = 0;
    let otrosTransito = 0;
    for (const r of transitoRows) {
      const sub = classifyTransitoSubtipo(r);
      if (sub === 'moto') moto++;
      else if (sub === 'vehiculo') vehiculo++;
      else if (sub === 'atropellado') atropellado++;
      else otrosTransito++;
    }

    const limit = cfg.topLimit || 5;
    const rankingSeccional = buildTopRanking(filtered, (r) => r.seccional, limit);
    const rankingTipo = buildTopRanking(filtered, (r) => r.tipo, limit);
    const rankingDepto = buildTopRanking(filtered, (r) => r.departamento, limit);

    return {
      total,
      efectivas,
      tasaEfectiva,
      transitoTotal: transitoRows.length,
      moto,
      vehiculo,
      atropellado,
      otrosTransito,
      medicas,
      rescates,
      incendios,
      fallecidos,
      trasladados,
      pacientes,
      rankingSeccional,
      rankingTipo,
      rankingDepto,
    };
  }, [filtered, cfg.topLimit]);

  const title = section.title || 'Estadísticas de Emergencias';
  const subtitle = section.subtitle || '';
  const cs = section.customStyle;
  const labels = cs?.customLabels || {};

  const containerStyle: React.CSSProperties = {
    ...(cs?.bgColor ? { backgroundColor: cs.bgColor } : {}),
    ...(cs?.borderColor ? { borderColor: cs.borderColor } : {}),
  };

  const innerCardStyle: React.CSSProperties = {
    ...(cs?.innerCardBg ? { backgroundColor: cs.innerCardBg } : {}),
    ...(cs?.borderColor ? { borderColor: cs.borderColor } : {}),
  };

  const accentCardStyle: React.CSSProperties = {
    ...(cs?.accentColor ? { backgroundColor: cs.accentColor, borderColor: cs.accentColor } : {}),
    ...(cs?.accentTextColor ? { color: cs.accentTextColor } : {}),
  };

  const innerTitleStyle: React.CSSProperties | undefined = cs?.innerTitleColor
    ? { color: cs.innerTitleColor }
    : undefined;

  const innerValueStyle: React.CSSProperties | undefined = cs?.innerValueColor
    ? { color: cs.innerValueColor }
    : undefined;

  const cardColors = cs?.cardColors;
  const getCardStyles = (key: string, isAccent = false) => {
    const cc = cardColors?.[key];
    const box: React.CSSProperties = {
      ...(isAccent ? accentCardStyle : innerCardStyle),
      ...(cc?.bg ? { backgroundColor: cc.bg } : {}),
      ...(cc?.border ? { borderColor: cc.border, borderWidth: '1px', borderStyle: 'solid' } : {}),
    };
    const titleSt: React.CSSProperties | undefined = cc?.title
      ? { color: cc.title }
      : isAccent
      ? cc?.value
        ? undefined
        : cs?.accentTextColor
        ? { color: cs.accentTextColor }
        : undefined
      : innerTitleStyle;
    const valueSt: React.CSSProperties | undefined = cc?.value
      ? { color: cc.value }
      : isAccent
      ? cs?.accentTextColor
        ? { color: cs.accentTextColor }
        : undefined
      : innerValueStyle;
    const subSt: React.CSSProperties | undefined = cc?.sub
      ? { color: cc.sub }
      : isAccent
      ? cs?.accentTextColor
        ? { color: cs.accentTextColor }
        : undefined
      : cs?.subtitleColor
      ? { color: cs.subtitleColor }
      : undefined;
    return { box, titleSt, valueSt, subSt, hasCustomBox: Boolean(cc?.bg || cc?.border) };
  };

  // Modo Mapa en Vivo independiente en el Dashboard
  if (cfg.metricMode === 'mapa_en_vivo' && !errorMsg && !(loading && records.length === 0)) {
    return (
      <EmergenciasMapaPanel
        records={filtered}
        newRecordIds={newRecordIds}
        title={title}
        subtitle={`${subtitle ? `${subtitle} · ` : ''}${rangeInfo.label}${activeFiltersSummary.length > 0 ? ` · ${activeFiltersSummary.join(' · ')}` : ''}`}
        compact
        onRefresh={() => void loadData(true)}
        refreshing={refreshing}
        recentHours={cfg.mapRecentHours ?? mapaDefaults.recentHours}
        recentMaxCount={cfg.mapRecentMaxCount ?? mapaDefaults.recentMaxCount}
        maxMarkers={cfg.mapMaxMarkers ?? mapaDefaults.maxMarkers}
        defaultTileLayer={cfg.mapTileLayer ?? mapaDefaults.tileLayer}
        lastUpdatedLabel={
          cfg.showLastUpdated !== false && fetchedAtMs
            ? `Actualizado ${formatFechaHoraSV(new Date(fetchedAtMs).toISOString())}`
            : undefined
        }
        customStyle={cs}
      />
    );
  }

  return (
    <section
      style={containerStyle}
      className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4"
    >
      {/* Header limpio */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0 mt-0.5"
            style={cs?.innerCardBg ? { backgroundColor: cs.innerCardBg } : undefined}
          >
            {getHeaderIcon(cfg.metricMode, cs?.accentColor)}
          </div>
          <div className="min-w-0">
            <h2
              className="text-base font-bold text-slate-900 tracking-tight truncate"
              style={cs?.titleColor ? { color: cs.titleColor } : undefined}
            >
              {title}
            </h2>
            <p
              className="text-xs text-slate-500 mt-0.5"
              style={cs?.subtitleColor ? { color: cs.subtitleColor } : undefined}
            >
              {subtitle ? `${subtitle} · ` : ''}
              <span className="font-medium text-slate-700" style={cs?.titleColor ? { color: cs.titleColor } : undefined}>
                {rangeInfo.label}
              </span>
              {activeFiltersSummary.length > 0 ? ` · ${activeFiltersSummary.join(' · ')}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
            title="Actualizar ahora"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>

          {cfg.showLinkToModule !== false && !previewMode && (
            <Link
              to="/estadisticas-emergencias"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-emerald-800 text-white text-[11px] font-semibold transition-colors whitespace-nowrap"
              style={
                cs?.accentColor
                  ? {
                      backgroundColor: cs.accentColor,
                      color: cs.accentTextColor || '#ffffff',
                    }
                  : undefined
              }
            >
              <span>{labels.verModuloLabel || 'Ver módulo'}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      </div>

      {/* Estados: Cargando / Error / Sin configurar / Datos */}
      {loading && records.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-20 rounded-2xl bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : errorMsg ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 flex items-start gap-3">
          <AlertTriangle
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              notConfigured ? 'text-amber-600' : 'text-rose-600'
            }`}
          />
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold text-slate-800">
              {notConfigured
                ? 'Integración de emergencias pendiente de configuración'
                : 'No fue posible actualizar el cuadro en vivo'}
            </p>
            <p className="text-[11px] text-slate-500">{errorMsg}</p>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div
          style={innerCardStyle}
          className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center space-y-1"
        >
          <p className="text-xs font-semibold text-slate-700" style={innerTitleStyle}>
            {labels.emptyText || 'Sin emergencias registradas para este rango o filtro'}
          </p>
          <p className="text-[11px] text-slate-500" style={cs?.subtitleColor ? { color: cs.subtitleColor } : undefined}>
            Período evaluado: {rangeInfo.label}. Ajusta el rango de fechas o los filtros en el constructor si deseas ampliar la consulta.
          </p>
        </div>
      ) : cfg.metricMode === 'resumen_general' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {(() => {
            const c = getCardStyles('total', true);
            return (
              <div style={c.box} className="rounded-2xl bg-emerald-950 text-white p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium opacity-85">
                  {labels.totalLabel || 'Total casos'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono tabular-nums">
                  {metrics.total.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] opacity-80 tabular-nums">
                  {metrics.tasaEfectiva}% atención efectiva
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('transito');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.transitoLabel || 'Accidentes tránsito'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {metrics.transitoTotal.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500 tabular-nums">
                  {metrics.total > 0 ? Math.round((metrics.transitoTotal / metrics.total) * 100) : 0}% del total
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('medicas');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.medicasLabel || 'Emerg. médicas'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {metrics.medicas.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500 tabular-nums">
                  {metrics.total > 0 ? Math.round((metrics.medicas / metrics.total) * 100) : 0}% del total
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('rescates');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.rescatesLabel || 'Rescates e incendios'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {(metrics.rescates + metrics.incendios).toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500 tabular-nums">
                  {metrics.rescates} resc. · {metrics.incendios} inc.
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('fallecidos');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1 col-span-2 sm:col-span-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.fallecidosLabel || 'Fallecidos'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {metrics.fallecidos.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500 tabular-nums">
                  {metrics.fallecidos === 0 ? 'Saldo blanco' : `${metrics.trasladados} trasladados`}
                </p>
              </div>
            );
          })()}
        </div>
      ) : cfg.metricMode === 'accidentes_transito' ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(() => {
            const c = getCardStyles('total', true);
            return (
              <div style={c.box} className="rounded-2xl bg-slate-900 text-white p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium opacity-85">
                  {labels.totalLabel || 'Total accidentes'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono tabular-nums">
                  {metrics.transitoTotal.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] opacity-80 tabular-nums">
                  {metrics.total > 0 ? Math.round((metrics.transitoTotal / metrics.total) * 100) : 0}% de {metrics.total} casos
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('moto');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.motoLabel || 'Motociclista'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {metrics.moto.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500 tabular-nums">
                  {metrics.transitoTotal > 0 ? Math.round((metrics.moto / metrics.transitoTotal) * 100) : 0}% viales
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('vehiculo');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.vehiculoLabel || 'Vehículo'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {metrics.vehiculo.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500 tabular-nums">
                  {metrics.transitoTotal > 0 ? Math.round((metrics.vehiculo / metrics.transitoTotal) * 100) : 0}% viales
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('atropellado');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.atropelladoLabel || 'Atropellados'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {metrics.atropellado.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500 tabular-nums">
                  {metrics.otrosTransito > 0 ? `${metrics.otrosTransito} otros` : 'Sin otros subtipos'}
                </p>
              </div>
            );
          })()}
        </div>
      ) : cfg.metricMode === 'fallecidos_rescates' ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(() => {
            const c = getCardStyles('fallecidos', true);
            return (
              <div style={c.box} className="rounded-2xl bg-slate-900 text-white p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium opacity-85">
                  {labels.fallecidosLabel || 'Fallecidos / Recup.'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono tabular-nums">
                  {metrics.fallecidos.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] opacity-80">
                  {metrics.fallecidos === 0 ? 'Saldo blanco' : 'En el período evaluado'}
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('rescates');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.rescatesLabel || 'Rescates técnicos'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {metrics.rescates.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500">
                  Intervenciones
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('incendios');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.incendiosLabel || 'Incendios / Quemas'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {metrics.incendios.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500">
                  Atenciones de fuego
                </p>
              </div>
            );
          })()}

          {(() => {
            const c = getCardStyles('traslados');
            return (
              <div style={c.box} className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-1">
                <p style={c.titleSt} className="text-[11px] font-medium text-slate-500">
                  {labels.trasladosLabel || 'Traslados registrados'}
                </p>
                <p style={c.valueSt} className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {metrics.trasladados.toLocaleString('es-SV')}
                </p>
                <p style={c.subSt} className="text-[11px] text-slate-500 tabular-nums">
                  De {metrics.pacientes.toLocaleString('es-SV')} pacientes
                </p>
              </div>
            );
          })()}
        </div>
      ) : (
        <div className="space-y-2.5">
          {(() => {
            const list =
              cfg.metricMode === 'por_seccional'
                ? metrics.rankingSeccional
                : cfg.metricMode === 'por_tipo'
                ? metrics.rankingTipo
                : metrics.rankingDepto;
            const maxVal = list[0]?.count || 1;
            return list.map((row, idx) => {
              const cc = cardColors?.[`row_${idx}`];
              const rowBox: React.CSSProperties | undefined =
                cc?.bg || cc?.border
                  ? {
                      ...(cc?.bg ? { backgroundColor: cc.bg } : {}),
                      ...(cc?.border ? { borderColor: cc.border, borderWidth: '1px', borderStyle: 'solid' } : {}),
                    }
                  : undefined;
              const barColor = cc?.value || cc?.border || cs?.accentColor;
              return (
                <div
                  key={`${row.label}-${idx}`}
                  style={rowBox}
                  className={rowBox ? 'space-y-1 rounded-xl px-2.5 py-2' : 'space-y-1'}
                >
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span
                      style={cc?.title ? { color: cc.title } : innerTitleStyle}
                      className="font-medium text-slate-800 truncate"
                    >
                      {idx + 1}. {row.label}
                    </span>
                    <span
                      style={cc?.value ? { color: cc.value } : innerValueStyle}
                      className="font-mono font-semibold text-slate-900 tabular-nums shrink-0"
                    >
                      {row.count.toLocaleString('es-SV')}{' '}
                      <span
                        style={
                          cc?.sub
                            ? { color: cc.sub }
                            : cs?.subtitleColor
                            ? { color: cs.subtitleColor }
                            : undefined
                        }
                        className="text-[11px] font-normal text-slate-500"
                      >
                        ({row.pct}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-700 transition-all duration-300"
                      style={{
                        width: `${Math.max(3, Math.round((row.count / maxVal) * 100))}%`,
                        ...(barColor ? { backgroundColor: barColor } : {}),
                      }}
                    />
                  </div>
                </div>
              );
            });
          })()}
        </div>
      )}

      {/* Footer unboxed metadata */}
      {cfg.showLastUpdated !== false && (
        <div
          style={{
            ...(cs?.borderColor ? { borderColor: cs.borderColor } : {}),
            ...(cs?.subtitleColor ? { color: cs.subtitleColor } : {}),
          }}
          className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500"
        >
          <span className="tabular-nums">
            Base analizada: {filtered.length.toLocaleString('es-SV')} registro(s)
            {fetchedAtMs ? ` · Actualizado ${formatFechaHoraSV(new Date(fetchedAtMs).toISOString())}` : ''}
          </span>
          <span>{getRefreshLabel(cfg.refreshIntervalSec)}</span>
        </div>
      )}
    </section>
  );
}
