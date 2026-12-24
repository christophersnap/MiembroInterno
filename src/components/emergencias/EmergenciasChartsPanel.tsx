import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns,
  Download,
  Eye,
  FileSpreadsheet,
  Save,
  Trash2,
  X,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import {
  NormalizedEmergencia,
  CustomAnalyticsConfig,
  CustomDimensionKey,
  CustomMetricKey,
  CustomChartType,
  SavedEmergenciaView,
  ApiSchemaSummary,
  aggregateByDimension,
  buildCrossTabMatrix,
  buildHourlyDistribution,
  buildTimelineSeries,
  buildYearlyComparison,
  exportEmergenciasToCsv,
  exportEmergenciasToExcel,
  formatRawFieldLabel,
} from '../../lib/emergenciasStats';

const CHART_PALETTE = [
  '#047857', // emerald-700
  '#0f766e', // teal-700
  '#2563eb', // blue-600
  '#d97706', // amber-600
  '#dc2626', // red-600
  '#4f46e5', // indigo-600
  '#0891b2', // cyan-600
  '#65a30d', // lime-600
  '#9333ea', // purple-600
  '#ea580c', // orange-600
];

const YEAR_COLORS = ['#047857', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2'];

const STANDARD_DIMENSIONS: Array<{ value: CustomDimensionKey; label: string }> = [
  { value: 'tipo', label: 'Tipo de emergencia' },
  { value: 'subtipo', label: 'Subtipo / Causa' },
  { value: 'seccional', label: 'Seccional / Base' },
  { value: 'departamento', label: 'Departamento' },
  { value: 'municipio', label: 'Municipio' },
  { value: 'estado', label: 'Estado' },
  { value: 'unidad', label: 'Unidad / Ambulancia' },
  { value: 'franja_horaria', label: 'Franja horaria (Turno)' },
  { value: 'hora', label: 'Hora del día (00h–23h)' },
  { value: 'dia_semana', label: 'Día de la semana' },
  { value: 'mes', label: 'Mes del año' },
  { value: 'anio', label: 'Año' },
];

const METRIC_LABELS: Record<CustomMetricKey, string> = {
  conteo: 'Cantidad de emergencias',
  pacientes: 'Pacientes atendidos',
  trasladados: 'Pacientes trasladados',
  fallecidos: 'Fallecidos reportados',
};

function formatNumber(n: number): string {
  return new Intl.NumberFormat('es-SV').format(Math.round(n));
}

function formatPercent(p: number): string {
  return `${p.toFixed(1)}%`;
}

// ============================================================================
// 1. VISTA RESUMEN & TENDENCIAS
// ============================================================================
export function EmergenciasResumenView({
  records,
  onSelectTipo,
}: {
  records: NormalizedEmergencia[];
  onSelectTipo: (tipo: string) => void;
}) {
  const timeline = useMemo(() => buildTimelineSeries(records), [records]);
  const hourly = useMemo(() => buildHourlyDistribution(records), [records]);
  const topTipos = useMemo(() => aggregateByDimension(records, 'tipo', 'conteo', 8), [records]);
  const topSeccionales = useMemo(() => aggregateByDimension(records, 'seccional', 'conteo', 8), [records]);

  const peakHour = useMemo(() => {
    let best = hourly[0];
    for (const h of hourly) {
      if (h.total > best.total) best = h;
    }
    return best;
  }, [hourly]);

  const granularityLabel =
    timeline.granularity === 'hora'
      ? 'por hora'
      : timeline.granularity === 'dia'
      ? 'por día'
      : 'por mes';

  return (
    <div className="space-y-6">
      {/* Gráfica principal de tendencia temporal */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Evolución de emergencias ({granularityLabel})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {formatNumber(records.length)} registros en el período seleccionado
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            Hora pico: <strong className="text-slate-800">{peakHour?.hora || '-'}</strong> ({formatNumber(peakHour?.total || 0)})
          </span>
        </div>

        <div className="h-72 w-full">
          {timeline.points.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-400">
              Sin fechas disponibles para graficar la tendencia temporal.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeline.points} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="emTrendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#047857" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#047857" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                  width={42}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                  formatter={(val: any, name: any) => [
                    formatNumber(Number(val) || 0),
                    name === 'total' ? 'Emergencias' : 'Pacientes',
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="total"
                  name="total"
                  stroke="#047857"
                  strokeWidth={2}
                  fill="url(#emTrendFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Fila secundaria: Distribución por Tipo + Distribución por Hora (24h) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Principales tipos de emergencia
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Haz clic en un tipo para filtrar el resto del panel
              </p>
            </div>
          </div>
          <div className="space-y-3">
            {topTipos.map((item, idx) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  if (!item.label.startsWith('Otros (')) onSelectTipo(item.label);
                }}
                className="w-full text-left group cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs mb-1 gap-2">
                  <span className="font-medium text-slate-800 group-hover:text-emerald-700 truncate">
                    {item.label}
                  </span>
                  <span className="text-slate-600 tabular-nums shrink-0">
                    <strong className="text-slate-900">{formatNumber(item.count)}</strong> ·{' '}
                    {formatPercent(item.percentage)}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${Math.max(2, item.percentage)}%`,
                      backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length],
                    }}
                  />
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Distribución por hora del día (00h – 23h)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Hora oficial de El Salvador (UTC-6)
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="hora"
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                  interval={1}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                />
                <Tooltip
                  contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                  formatter={(val: any) => [formatNumber(Number(val) || 0), 'Emergencias']}
                />
                <Bar dataKey="total" fill="#0f766e" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Distribución por Seccional */}
      {topSeccionales.length > 1 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Emergencias por seccional / base
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Top {topSeccionales.length} seccionales con mayor volumen
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topSeccionales}
                layout="vertical"
                margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={150}
                  tick={{ fontSize: 11, fill: '#334155' }}
                />
                <Tooltip
                  contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                  formatter={(val: any) => [formatNumber(Number(val) || 0), 'Emergencias']}
                />
                <Bar dataKey="count" fill="#047857" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
    </div>
  );
}

// ============================================================================
// 2. VISTA ANÁLISIS POR TIPO DE EMERGENCIA
// ============================================================================
export function EmergenciasPorTipoView({
  records,
  onSelectTipo,
}: {
  records: NormalizedEmergencia[];
  onSelectTipo: (tipo: string) => void;
}) {
  const allTipos = useMemo(() => aggregateByDimension(records, 'tipo', 'conteo', 0), [records]);
  const topForPie = useMemo(() => aggregateByDimension(records, 'tipo', 'conteo', 8), [records]);
  const crossByBand = useMemo(
    () => buildCrossTabMatrix(records, 'tipo', 'franja_horaria', 'conteo', 10, 4),
    [records]
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">Participación por tipo</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Proporción sobre el total filtrado ({formatNumber(records.length)})
          </p>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={topForPie}
                  dataKey="count"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={95}
                  paddingAngle={2}
                >
                  {topForPie.map((entry, idx) => (
                    <Cell key={entry.label} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                  formatter={(val: any, name: any) => [formatNumber(Number(val) || 0), String(name)]}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 overflow-hidden">
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Desglose completo por tipo de emergencia
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {allTipos.length} tipos distintos detectados
              </p>
            </div>
          </div>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left font-medium py-2.5 px-3">Tipo de emergencia</th>
                  <th className="text-right font-medium py-2.5 px-3">Eventos</th>
                  <th className="text-right font-medium py-2.5 px-3">% Total</th>
                  <th className="text-right font-medium py-2.5 px-3">Pacientes</th>
                  <th className="text-right font-medium py-2.5 px-3">Trasladados</th>
                  <th className="text-right font-medium py-2.5 px-3">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allTipos.map((row) => (
                  <tr key={row.label} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-3 font-medium text-slate-900">{row.label}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 font-semibold">
                      {formatNumber(row.count)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatPercent(row.percentage)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatNumber(row.pacientes)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatNumber(row.trasladados)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectTipo(row.label)}
                        className="text-emerald-700 hover:text-emerald-900 font-medium cursor-pointer whitespace-nowrap"
                      >
                        Filtrar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Matriz Tipo x Franja horaria */}
      {crossByBand.rows.length > 0 && crossByBand.columns.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Incidencia por tipo de emergencia según turno / franja horaria
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Cruce de los 10 tipos más frecuentes contra madrugada, mañana, tarde y noche
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left font-medium py-2.5 px-3">Tipo de emergencia</th>
                  {crossByBand.columns.map((col) => (
                    <th key={col} className="text-right font-medium py-2.5 px-3 whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                  <th className="text-right font-medium py-2.5 px-3">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {crossByBand.rows.map((r) => (
                  <tr key={r.label} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-medium text-slate-900">{r.label}</td>
                    {crossByBand.columns.map((col) => (
                      <td
                        key={col}
                        className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700"
                      >
                        {formatNumber(r.values[col] || 0)}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatNumber(r.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

// ============================================================================
// 3. VISTA COMPARATIVA POR AÑO
// ============================================================================
export function EmergenciasComparativaAnualView({
  allRecords,
}: {
  allRecords: NormalizedEmergencia[];
}) {
  const availableYears = useMemo(() => {
    const set = new Set<number>();
    for (const r of allRecords) {
      if (r.anio && r.anio >= 1990 && r.anio <= 2100) set.add(r.anio);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [allRecords]);

  const [selectedYears, setSelectedYears] = useState<number[]>(() => availableYears.slice(0, 3));
  const [chartStyle, setChartStyle] = useState<'bar' | 'line'>('bar');

  const activeYears = useMemo(() => {
    const valid = selectedYears.filter((y) => availableYears.includes(y));
    return valid.length > 0 ? valid : availableYears.slice(0, 3);
  }, [selectedYears, availableYears]);

  const toggleYear = (y: number) => {
    setSelectedYears((prev) => {
      const current = prev.filter((item) => availableYears.includes(item));
      if (current.includes(y)) {
        return current.length > 1 ? current.filter((item) => item !== y) : current;
      }
      return [...current, y].sort((a, b) => b - a).slice(0, 6);
    });
  };

  const comparison = useMemo(
    () => buildYearlyComparison(allRecords, activeYears),
    [allRecords, activeYears]
  );

  if (availableYears.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        No se encontraron registros con año válido para generar la comparativa anual.
      </div>
    );
  }

  const latestYear = comparison.years[comparison.years.length - 1];
  const prevYear = comparison.years.length >= 2 ? comparison.years[comparison.years.length - 2] : null;
  const latestTotal = latestYear ? comparison.yearTotals[latestYear]?.total || 0 : 0;
  const prevTotal = prevYear ? comparison.yearTotals[prevYear]?.total || 0 : 0;
  const overallDelta =
    prevYear && prevTotal > 0 ? ((latestTotal - prevTotal) / prevTotal) * 100 : null;

  return (
    <div className="space-y-6">
      {/* Selector de años y estilo de gráfica */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Comparativa interanual de emergencias
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Selecciona hasta 6 años para comparar mes a mes y por tipo de emergencia
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setChartStyle('bar')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartStyle === 'bar'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Barras agrupadas
            </button>
            <button
              type="button"
              onClick={() => setChartStyle('line')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartStyle === 'line'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Líneas de tendencia
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500 mr-1">Años a comparar:</span>
          {availableYears.map((y) => {
            const isSelected = activeYears.includes(y);
            const idx = comparison.years.indexOf(y);
            const swatch = idx >= 0 ? YEAR_COLORS[idx % YEAR_COLORS.length] : '#64748b';
            return (
              <button
                key={y}
                type="button"
                onClick={() => toggleYear(y)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors tabular-nums whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: isSelected ? swatch : '#cbd5e1' }}
                />
                {y}
              </button>
            );
          })}
        </div>

        {/* Resumen KPI por año seleccionado */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-100">
          {comparison.years.map((y, idx) => {
            const totals = comparison.yearTotals[y];
            const isLatest = y === latestYear && overallDelta !== null;
            return (
              <div key={y} className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-800 tabular-nums">{y}</span>
                  <span
                    className="w-2.5 h-2.5 rounded-xs"
                    style={{ backgroundColor: YEAR_COLORS[idx % YEAR_COLORS.length] }}
                  />
                </div>
                <p className="text-xl font-bold text-slate-900 tabular-nums mt-1">
                  {formatNumber(totals?.total || 0)}
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                  {isLatest && overallDelta !== null
                    ? `${overallDelta >= 0 ? '+' : ''}${overallDelta.toFixed(1)}% vs ${prevYear}`
                    : `${formatNumber(totals?.pacientes || 0)} pacientes`}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Gráfica mensual comparativa */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-1">
          Comparativa mensual (Enero – Diciembre)
        </h3>
        <p className="text-xs text-slate-500 mb-4">
          Total de emergencias registradas por mes en cada año seleccionado
        </p>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartStyle === 'bar' ? (
              <BarChart data={comparison.monthlySeries} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} width={42} />
                <Tooltip
                  contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                  formatter={(val: any, name: any) => [
                    formatNumber(Number(val) || 0),
                    String(name).replace('y_', 'Año '),
                  ]}
                />
                <Legend formatter={(v) => String(v).replace('y_', 'Año ')} />
                {comparison.years.map((y, idx) => (
                  <Bar
                    key={y}
                    dataKey={`y_${y}`}
                    name={`y_${y}`}
                    fill={YEAR_COLORS[idx % YEAR_COLORS.length]}
                    radius={[3, 3, 0, 0]}
                  />
                ))}
              </BarChart>
            ) : (
              <LineChart data={comparison.monthlySeries} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} width={42} />
                <Tooltip
                  contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                  formatter={(val: any, name: any) => [
                    formatNumber(Number(val) || 0),
                    String(name).replace('y_', 'Año '),
                  ]}
                />
                <Legend formatter={(v) => String(v).replace('y_', 'Año ')} />
                {comparison.years.map((y, idx) => (
                  <Line
                    key={y}
                    type="monotone"
                    dataKey={`y_${y}`}
                    name={`y_${y}`}
                    stroke={YEAR_COLORS[idx % YEAR_COLORS.length]}
                    strokeWidth={2.2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                ))}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      </section>

      {/* Tabla comparativa por Tipo de Emergencia entre años */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Variación interanual por tipo de emergencia
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {prevYear
              ? `Comparación directa de cada tipo entre ${prevYear} y ${latestYear}`
              : 'Distribución anual por tipo de emergencia'}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
              <tr>
                <th className="text-left font-medium py-2.5 px-3">Tipo de emergencia</th>
                {comparison.years.map((y) => (
                  <th key={y} className="text-right font-medium py-2.5 px-3 tabular-nums">
                    {y}
                  </th>
                ))}
                <th className="text-right font-medium py-2.5 px-3">Acumulado</th>
                {prevYear && (
                  <th className="text-right font-medium py-2.5 px-3 whitespace-nowrap">
                    Var. {prevYear}→{latestYear}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {comparison.typeComparison.map((row) => (
                <tr key={row.tipo} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-medium text-slate-900">{row.tipo}</td>
                  {comparison.years.map((y) => (
                    <td
                      key={y}
                      className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700"
                    >
                      {formatNumber(row.countsByYear[y] || 0)}
                    </td>
                  ))}
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatNumber(row.total)}
                  </td>
                  {prevYear && (
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {row.deltaPct === null ? (
                        <span className="text-slate-400">—</span>
                      ) : row.deltaPct > 0.05 ? (
                        <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                          <TrendingUp className="w-3.5 h-3.5" />+{row.deltaPct.toFixed(1)}%
                        </span>
                      ) : row.deltaPct < -0.05 ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <TrendingDown className="w-3.5 h-3.5" />
                          {row.deltaPct.toFixed(1)}%
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Minus className="w-3.5 h-3.5" />
                          0.0%
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ============================================================================
// 4. VISTA ESTADÍSTICAS PERSONALIZADAS + VISTAS GUARDADAS
// ============================================================================
export function EmergenciasPersonalizadasView({
  records,
  rawKeys,
  config,
  onChangeConfig,
  savedViews,
  isAdmin,
  onSaveView,
  onApplyView,
  onDeleteView,
}: {
  records: NormalizedEmergencia[];
  rawKeys: string[];
  config: CustomAnalyticsConfig;
  onChangeConfig: (next: CustomAnalyticsConfig) => void;
  savedViews: SavedEmergenciaView[];
  isAdmin: boolean;
  onSaveView: (nombre: string, descripcion: string, compartida: boolean) => Promise<void>;
  onApplyView: (view: SavedEmergenciaView) => void;
  onDeleteView: (view: SavedEmergenciaView) => Promise<void>;
}) {
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [viewName, setViewName] = useState('');
  const [viewDesc, setViewDesc] = useState('');
  const [viewShared, setViewShared] = useState(false);
  const [savingView, setSavingView] = useState(false);

  const allDimensions = useMemo(() => {
    const extra: Array<{ value: CustomDimensionKey; label: string }> = rawKeys
      .slice(0, 40)
      .map((k) => ({
        value: `raw:${k}` as CustomDimensionKey,
        label: `Campo API: ${k}`,
      }));
    return { standard: STANDARD_DIMENSIONS, extra };
  }, [rawKeys]);

  const aggregated = useMemo(
    () => aggregateByDimension(records, config.dimension, config.metric, config.topN),
    [records, config.dimension, config.metric, config.topN]
  );

  const crossTab = useMemo(() => {
    if (!config.secondaryDimension || config.secondaryDimension === config.dimension) return null;
    return buildCrossTabMatrix(
      records,
      config.dimension,
      config.secondaryDimension,
      config.metric,
      Math.min(config.topN || 12, 20),
      6
    );
  }, [records, config.dimension, config.secondaryDimension, config.metric, config.topN]);

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewName.trim()) return;
    setSavingView(true);
    try {
      await onSaveView(viewName, viewDesc, isAdmin && viewShared);
      setViewName('');
      setViewDesc('');
      setViewShared(false);
      setShowSaveForm(false);
    } finally {
      setSavingView(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Constructor interactivo */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Constructor de estadísticas personalizadas
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Agrupa por cualquier campo de la API, cruza dos variables y guarda tus reportes favoritos
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowSaveForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Guardar vista actual
          </button>
        </div>

        {/* Formulario inline para guardar vista */}
        {showSaveForm && (
          <form
            onSubmit={handleSaveSubmit}
            className="p-4 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-4 space-y-1">
              <label className="block text-xs font-medium text-slate-700">Nombre del reporte</label>
              <input
                type="text"
                required
                value={viewName}
                onChange={(e) => setViewName(e.target.value)}
                placeholder="Ej. Accidentes nocturnos por seccional"
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div className="md:col-span-4 space-y-1">
              <label className="block text-xs font-medium text-slate-700">Descripción breve</label>
              <input
                type="text"
                value={viewDesc}
                onChange={(e) => setViewDesc(e.target.value)}
                placeholder="Opcional"
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div className="md:col-span-2 flex items-center h-8">
              {isAdmin && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={viewShared}
                    onChange={(e) => setViewShared(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  Compartir a todos
                </label>
              )}
            </div>
            <div className="md:col-span-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSaveForm(false)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingView}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {savingView ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </form>
        )}

        {/* Controles del constructor */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">Agrupar por (Eje principal)</label>
            <select
              value={config.dimension}
              onChange={(e) =>
                onChangeConfig({ ...config, dimension: e.target.value as CustomDimensionKey })
              }
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              <optgroup label="Campos estandarizados">
                {allDimensions.standard.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </optgroup>
              {allDimensions.extra.length > 0 && (
                <optgroup label="Columnas directas de la API">
                  {allDimensions.extra.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">Cruce secundario (Tabla pivote)</label>
            <select
              value={config.secondaryDimension}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  secondaryDimension: e.target.value as CustomDimensionKey | '',
                })
              }
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              <option value="">Sin cruce secundario</option>
              <optgroup label="Campos estandarizados">
                {allDimensions.standard.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </optgroup>
              {allDimensions.extra.length > 0 && (
                <optgroup label="Columnas directas de la API">
                  {allDimensions.extra.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">Métrica</label>
            <select
              value={config.metric}
              onChange={(e) =>
                onChangeConfig({ ...config, metric: e.target.value as CustomMetricKey })
              }
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              {Object.entries(METRIC_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">Tipo de gráfico</label>
            <select
              value={config.chartType}
              onChange={(e) =>
                onChangeConfig({ ...config, chartType: e.target.value as CustomChartType })
              }
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              <option value="horizontal_bar">Barras horizontales</option>
              <option value="bar">Barras verticales</option>
              <option value="line">Líneas</option>
              <option value="area">Área</option>
              <option value="pie">Pastel / Dona</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">Límite Top categorías</label>
            <select
              value={config.topN}
              onChange={(e) => onChangeConfig({ ...config, topN: Number(e.target.value) })}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              <option value={8}>Top 8</option>
              <option value={12}>Top 12</option>
              <option value={20}>Top 20</option>
              <option value={0}>Mostrar todas</option>
            </select>
          </div>
        </div>
      </section>

      {/* Vistas guardadas */}
      {savedViews.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Reportes y vistas guardadas ({savedViews.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {savedViews.map((v) => (
              <div
                key={v.id}
                className="p-3.5 rounded-lg border border-slate-200 hover:border-emerald-300 transition-colors flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onApplyView(v)}
                      className="text-xs font-semibold text-slate-900 hover:text-emerald-700 text-left cursor-pointer"
                    >
                      {v.nombre}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteView(v)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                      aria-label={`Eliminar vista ${v.nombre}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {v.descripcion && (
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">{v.descripcion}</p>
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-100">
                  <span>
                    {v.compartida ? 'Compartida' : 'Personal'} · {v.created_by_nombre || 'Usuario'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onApplyView(v)}
                    className="text-emerald-700 hover:text-emerald-900 font-medium cursor-pointer"
                  >
                    Aplicar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Visualización generada */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {METRIC_LABELS[config.metric]} por{' '}
              {STANDARD_DIMENSIONS.find((d) => d.value === config.dimension)?.label ||
                config.dimension.replace('raw:', '')}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {aggregated.length} categorías · {formatNumber(records.length)} registros analizados
            </p>
          </div>
        </div>

        <div className="h-80 w-full">
          {aggregated.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-400">
              No hay datos que coincidan con los filtros actuales.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {config.chartType === 'horizontal_bar' ? (
                <BarChart
                  data={aggregated}
                  layout="vertical"
                  margin={{ top: 4, right: 24, left: 12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={165}
                    tick={{ fontSize: 11, fill: '#334155' }}
                  />
                  <Tooltip
                    contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                    formatter={(val: any) => [formatNumber(Number(val) || 0), METRIC_LABELS[config.metric]]}
                  />
                  <Bar dataKey="value" fill="#047857" radius={[0, 4, 4, 0]} />
                </BarChart>
              ) : config.chartType === 'bar' ? (
                <BarChart data={aggregated} margin={{ top: 8, right: 16, left: 0, bottom: 32 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    angle={-25}
                    textAnchor="end"
                    height={56}
                    tick={{ fontSize: 10, fill: '#475569' }}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} width={42} />
                  <Tooltip
                    contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                    formatter={(val: any) => [formatNumber(Number(val) || 0), METRIC_LABELS[config.metric]]}
                  />
                  <Bar dataKey="value" fill="#047857" radius={[4, 4, 0, 0]} />
                </BarChart>
              ) : config.chartType === 'line' ? (
                <LineChart data={aggregated} margin={{ top: 8, right: 16, left: 0, bottom: 32 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    angle={-25}
                    textAnchor="end"
                    height={56}
                    tick={{ fontSize: 10, fill: '#475569' }}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} width={42} />
                  <Tooltip
                    contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                    formatter={(val: any) => [formatNumber(Number(val) || 0), METRIC_LABELS[config.metric]]}
                  />
                  <Line type="monotone" dataKey="value" stroke="#047857" strokeWidth={2.2} dot={{ r: 3 }} />
                </LineChart>
              ) : config.chartType === 'area' ? (
                <AreaChart data={aggregated} margin={{ top: 8, right: 16, left: 0, bottom: 32 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    angle={-25}
                    textAnchor="end"
                    height={56}
                    tick={{ fontSize: 10, fill: '#475569' }}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} width={42} />
                  <Tooltip
                    contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                    formatter={(val: any) => [formatNumber(Number(val) || 0), METRIC_LABELS[config.metric]]}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#047857"
                    fill="#047857"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                </AreaChart>
              ) : (
                <PieChart>
                  <Pie
                    data={aggregated}
                    dataKey="value"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={105}
                    paddingAngle={2}
                  >
                    {aggregated.map((item, idx) => (
                      <Cell key={item.label} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                    formatter={(val: any, name: any) => [formatNumber(Number(val) || 0), String(name)]}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              )}
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Tabla pivote o tabla de resumen */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">
          {crossTab ? 'Tabla pivote cruzada' : 'Tabla resumen de resultados'}
        </h3>
        <div className="overflow-x-auto">
          {crossTab ? (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left font-medium py-2.5 px-3">Categoría</th>
                  {crossTab.columns.map((c) => (
                    <th key={c} className="text-right font-medium py-2.5 px-3 whitespace-nowrap">
                      {c}
                    </th>
                  ))}
                  <th className="text-right font-medium py-2.5 px-3">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {crossTab.rows.map((r) => (
                  <tr key={r.label} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-medium text-slate-900">{r.label}</td>
                    {crossTab.columns.map((c) => (
                      <td key={c} className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatNumber(r.values[c] || 0)}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatNumber(r.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left font-medium py-2.5 px-3">Categoría</th>
                  <th className="text-right font-medium py-2.5 px-3">{METRIC_LABELS[config.metric]}</th>
                  <th className="text-right font-medium py-2.5 px-3">% Participación</th>
                  <th className="text-right font-medium py-2.5 px-3">Registros</th>
                  <th className="text-right font-medium py-2.5 px-3">Pacientes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {aggregated.map((item) => (
                  <tr key={item.label} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-medium text-slate-900">{item.label}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatNumber(item.value)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatPercent(item.percentage)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatNumber(item.count)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatNumber(item.pacientes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}

// ============================================================================
// 5. VISTA TABLA DETALLADA DE REGISTROS + MODO CAMPOS REALES API + EXPORTACIÓN
// ============================================================================
type SortField = 'fecha' | 'tipo' | 'seccional' | 'departamento' | 'estado' | 'pacientes' | `raw:${string}`;

function formatCellRaw(val: any): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'object') {
    const nested = val.nombre ?? val.name ?? val.titulo ?? val.descripcion ?? val.label;
    if (nested !== undefined && nested !== null) return String(nested);
    return JSON.stringify(val);
  }
  return String(val);
}

export function EmergenciasTablaView({
  records,
  rawKeys,
  schema,
}: {
  records: NormalizedEmergencia[];
  rawKeys: string[];
  schema?: ApiSchemaSummary | null;
}) {
  // Si la API trae campos que no coinciden con los estándar principales, iniciar en modo columnas directas de la API
  const autoPreferApiCols = Boolean(
    rawKeys.length > 0 && schema && !schema.hasStandardMatches
  );
  const [tableMode, setTableMode] = useState<'auto_api' | 'estandar'>(
    autoPreferApiCols ? 'auto_api' : 'auto_api'
  );
  const [sortField, setSortField] = useState<SortField>('fecha');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedApiCols, setSelectedApiCols] = useState<string[]>([]);
  const [extraCols, setExtraCols] = useState<string[]>([]);
  const [showColPicker, setShowColPicker] = useState(false);
  const [detailRow, setDetailRow] = useState<NormalizedEmergencia | null>(null);

  // Columnas directas visibles por defecto: prioriza las que tienen datos reales (hasta 10 columnas)
  const defaultApiCols = useMemo(() => {
    if (schema && schema.profiles.length > 0) {
      const withData = schema.profiles
        .filter((p) => p.nonEmptyCount > 0)
        .map((p) => p.key);
      return (withData.length > 0 ? withData : rawKeys).slice(0, 10);
    }
    return rawKeys.slice(0, 10);
  }, [rawKeys, schema]);

  const activeApiCols = useMemo(() => {
    const validSelected = selectedApiCols.filter((c) => rawKeys.includes(c));
    return validSelected.length > 0 ? validSelected : defaultApiCols;
  }, [selectedApiCols, rawKeys, defaultApiCols]);

  const isApiColsMode = tableMode === 'auto_api' && activeApiCols.length > 0;

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'fecha' || field === 'pacientes' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const sortedRecords = useMemo(() => {
    const copy = [...records];
    const mult = sortDir === 'asc' ? 1 : -1;
    copy.sort((a, b) => {
      if (sortField.startsWith('raw:')) {
        const key = sortField.slice(4);
        const va = formatCellRaw(a.raw?.[key]);
        const vb = formatCellRaw(b.raw?.[key]);
        const na = Number(va);
        const nb = Number(vb);
        if (va !== '—' && vb !== '—' && Number.isFinite(na) && Number.isFinite(nb)) {
          return (na - nb) * mult;
        }
        return va.localeCompare(vb, 'es', { numeric: true }) * mult;
      }
      switch (sortField) {
        case 'fecha': {
          const ka = `${a.fechaISO} ${a.hora24}`;
          const kb = `${b.fechaISO} ${b.hora24}`;
          return ka.localeCompare(kb) * mult;
        }
        case 'tipo':
          return a.tipo.localeCompare(b.tipo, 'es') * mult;
        case 'seccional':
          return a.seccional.localeCompare(b.seccional, 'es') * mult;
        case 'departamento':
          return a.departamento.localeCompare(b.departamento, 'es') * mult;
        case 'estado':
          return a.estado.localeCompare(b.estado, 'es') * mult;
        case 'pacientes':
          return (a.pacientes - b.pacientes) * mult;
        default:
          return 0;
      }
    });
    return copy;
  }, [records, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRecords.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageSlice = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedRecords.slice(start, start + pageSize);
  }, [sortedRecords, safePage, pageSize]);

  const toggleColumn = (col: string) => {
    if (isApiColsMode) {
      setSelectedApiCols((prev) => {
        const base = prev.length > 0 ? prev : defaultApiCols;
        if (base.includes(col)) {
          return base.length > 1 ? base.filter((c) => c !== col) : base;
        }
        return [...base, col];
      });
    } else {
      setExtraCols((prev) =>
        prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col].slice(0, 10)
      );
    }
  };

  const selectAllApiCols = () => {
    if (isApiColsMode) {
      setSelectedApiCols([...rawKeys]);
    }
  };

  const resetApiCols = () => {
    if (isApiColsMode) {
      setSelectedApiCols([]);
    } else {
      setExtraCols([]);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Barra superior de la tabla */}
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs text-slate-600 tabular-nums">
            Mostrando <strong className="text-slate-900">{formatNumber(pageSlice.length)}</strong> de{' '}
            <strong className="text-slate-900">{formatNumber(sortedRecords.length)}</strong> registros
          </div>

          {rawKeys.length > 0 && (
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-[11px]">
              <button
                type="button"
                onClick={() => setTableMode('auto_api')}
                className={`px-2.5 py-1 font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  isApiColsMode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Campos reales de la API ({activeApiCols.length}/{rawKeys.length})
              </button>
              <button
                type="button"
                onClick={() => setTableMode('estandar')}
                className={`px-2.5 py-1 font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  !isApiColsMode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Vista resumida
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 relative">
          {rawKeys.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowColPicker((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Columns className="w-3.5 h-3.5" />
                {isApiColsMode
                  ? `Columnas (${activeApiCols.length}/${rawKeys.length})`
                  : `Columnas API ${extraCols.length > 0 ? `(+${extraCols.length})` : ''}`}
              </button>

              {showColPicker && (
                <div className="absolute right-0 mt-1.5 w-72 max-h-80 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg p-3 z-30">
                  <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-100">
                    <span className="text-xs font-semibold text-slate-800">
                      Columnas de la API ({rawKeys.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowColPicker(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2 mb-2 text-[11px]">
                    {isApiColsMode && (
                      <button
                        type="button"
                        onClick={selectAllApiCols}
                        className="text-emerald-700 hover:text-emerald-900 font-medium cursor-pointer"
                      >
                        Mostrar todas
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={resetApiCols}
                      className="text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Restablecer
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {rawKeys.map((k) => {
                      const checked = isApiColsMode
                        ? activeApiCols.includes(k)
                        : extraCols.includes(k);
                      return (
                        <label
                          key={k}
                          className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer hover:text-slate-950"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleColumn(k)}
                              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 shrink-0"
                            />
                            <span className="truncate">{formatRawFieldLabel(k)}</span>
                          </span>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">{k}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() =>
              exportEmergenciasToCsv(sortedRecords, isApiColsMode ? activeApiCols : [])
            }
            disabled={sortedRecords.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>

          <button
            type="button"
            onClick={() =>
              exportEmergenciasToExcel(
                sortedRecords,
                isApiColsMode ? activeApiCols : extraCols,
                'estadisticas_emergencias',
                isApiColsMode
              )
            }
            disabled={sortedRecords.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Exportar Excel
          </button>
        </div>
      </div>

      {/* Tabla */}
      <div className="overflow-x-auto">
        {isApiColsMode ? (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                {activeApiCols.map((col) => (
                  <th key={col} className="text-left font-medium py-2.5 px-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort(`raw:${col}`)}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      title={`Campo API: ${col}`}
                    >
                      <span>{formatRawFieldLabel(col)}</span>
                      <ArrowUpDown className="w-3 h-3 shrink-0" />
                    </button>
                  </th>
                ))}
                <th className="text-right font-medium py-2.5 px-3 whitespace-nowrap">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageSlice.length === 0 ? (
                <tr>
                  <td colSpan={activeApiCols.length + 1} className="py-12 text-center text-slate-400">
                    No hay registros para mostrar con los filtros actuales.
                  </td>
                </tr>
              ) : (
                pageSlice.map((row, idx) => (
                  <tr key={`${row.id}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                    {activeApiCols.map((col) => {
                      const str = formatCellRaw(row.raw?.[col]);
                      return (
                        <td
                          key={col}
                          className="py-2.5 px-3 text-slate-700 max-w-[220px] truncate"
                          title={str.length > 28 ? str : undefined}
                        >
                          {str}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setDetailRow(row)}
                        className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-medium cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Ver
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left font-medium py-2.5 px-3 whitespace-nowrap">ID</th>
                <th className="text-left font-medium py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('fecha')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Fecha / Hora <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left font-medium py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('tipo')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Tipo de emergencia <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left font-medium py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('seccional')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Seccional <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left font-medium py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('departamento')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Ubicación <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left font-medium py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('estado')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Estado <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-right font-medium py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('pacientes')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Pacientes <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                {extraCols.map((col) => (
                  <th key={col} className="text-left font-medium py-2.5 px-3 whitespace-nowrap font-mono">
                    {col}
                  </th>
                ))}
                <th className="text-right font-medium py-2.5 px-3 whitespace-nowrap">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageSlice.length === 0 ? (
                <tr>
                  <td colSpan={8 + extraCols.length} className="py-12 text-center text-slate-400">
                    No hay registros para mostrar con los filtros actuales.
                  </td>
                </tr>
              ) : (
                pageSlice.map((row, idx) => (
                  <tr key={`${row.id}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {row.id}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {row.fechaISO || '—'}
                      {row.hora24 ? <span className="text-slate-500 ml-1.5">{row.hora24}</span> : null}
                    </td>
                    <td className="py-2.5 px-3 max-w-xs">
                      <div className="font-medium text-slate-900 truncate">{row.tipo}</div>
                      {row.subtipo && (
                        <div className="text-[11px] text-slate-500 truncate">{row.subtipo}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{row.seccional}</td>
                    <td className="py-2.5 px-3 max-w-xs">
                      <div className="text-slate-800 truncate">{row.departamento}</div>
                      {row.ubicacion && row.ubicacion !== row.departamento && (
                        <div className="text-[11px] text-slate-500 truncate">{row.ubicacion}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{row.estado}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatNumber(row.pacientes)}
                    </td>
                    {extraCols.map((col) => {
                      const str = formatCellRaw(row.raw?.[col]);
                      return (
                        <td key={col} className="py-2.5 px-3 text-slate-600 max-w-[180px] truncate">
                          {str}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setDetailRow(row)}
                        className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-medium cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Ver
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Paginación */}
      <div className="px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <span>Filas por página:</span>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="px-2 py-1 bg-white border border-slate-300 rounded-md text-xs text-slate-900"
          >
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </div>

        <div className="flex items-center gap-2 tabular-nums">
          <span>
            Página <strong>{safePage}</strong> de <strong>{totalPages}</strong>
          </span>
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            aria-label="Página anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            aria-label="Página siguiente"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Modal de detalle completo del registro de la API */}
      {detailRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 truncate">
                  Detalle del registro #{detailRow.id}
                </h3>
                <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                  {detailRow.fechaISO || 'Sin fecha'} {detailRow.hora24 ? `· ${detailRow.hora24}` : ''} · {detailRow.tipo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Cerrar detalle"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 max-h-[75vh] overflow-y-auto">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs">
                {Object.entries(detailRow.raw || {}).map(([k, v]) => (
                  <div key={k} className="border-b border-slate-100 pb-2">
                    <dt className="font-mono text-[11px] text-slate-500">{k}</dt>
                    <dd className="text-slate-900 font-medium mt-0.5 break-words">
                      {formatCellRaw(v)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
