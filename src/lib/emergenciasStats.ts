import * as XLSX from 'xlsx';
import { supabase } from './supabase';
import { getApiUrl } from './api';
import { getElSalvadorDateString, parseSafeDateSV } from '../utils/dateUtils';

export type EmergenciasAuthMode = 'auto' | 'basic' | 'bearer_login' | 'post_body';

export interface EmergenciasApiStatus {
  configured: boolean;
  source: 'env' | 'vault' | 'none';
  url: string;
  authMode: EmergenciasAuthMode;
  loginUrl: string;
  usernameMasked: string;
  username?: string;
  hasPassword: boolean;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  updatedBy: string | null;
  updatedAt: string | null;
  canConfigure: boolean;
}

export interface EmergenciasFetchMeta {
  count: number;
  totalReported: number | null;
  pagesFetched: number;
  truncated: boolean;
  usedAuth: string;
  fetchedAt: string;
  cached: boolean;
  sourceUrl: string;
}

export interface NormalizedEmergencia {
  id: string;
  fechaDate: Date | null;
  fechaISO: string; // YYYY-MM-DD (El Salvador)
  hora24: string; // HH:mm
  horaNum: number | null; // 0..23
  minutoNum: number | null; // 0..59
  minutosDelDia: number | null; // 0..1439
  anio: number | null;
  mes: number | null; // 1..12
  diaSemana: number | null; // 0=Dom .. 6=Sab
  tipo: string;
  subtipo: string;
  seccional: string;
  departamento: string;
  municipio: string;
  ubicacion: string;
  estado: string;
  unidad: string;
  pacientes: number;
  trasladados: number;
  fallecidos: number;
  descripcion: string;
  raw: Record<string, any>;
}

export type DatePresetKey =
  | 'todo'
  | 'hoy'
  | 'ultimas_24h'
  | 'ultimos_7d'
  | 'ultimos_30d'
  | 'este_mes'
  | 'mes_anterior'
  | 'este_anio'
  | 'anio_anterior'
  | 'personalizado';

export interface EmergenciasFilterState {
  preset: DatePresetKey;
  fechaInicio: string; // YYYY-MM-DD or ''
  fechaFin: string; // YYYY-MM-DD or ''
  horaInicio: string; // HH:mm or ''
  horaFin: string; // HH:mm or ''
  tipos: string[];
  seccional: string;
  departamento: string;
  estado: string;
  busqueda: string;
}

export type CustomDimensionKey =
  | 'tipo'
  | 'subtipo'
  | 'seccional'
  | 'departamento'
  | 'municipio'
  | 'estado'
  | 'unidad'
  | 'anio'
  | 'mes'
  | 'dia_semana'
  | 'franja_horaria'
  | 'hora'
  | `raw:${string}`;

export type CustomMetricKey = 'conteo' | 'pacientes' | 'trasladados' | 'fallecidos';
export type CustomChartType = 'bar' | 'horizontal_bar' | 'line' | 'area' | 'pie';

export interface CustomAnalyticsConfig {
  dimension: CustomDimensionKey;
  secondaryDimension: CustomDimensionKey | '';
  metric: CustomMetricKey;
  chartType: CustomChartType;
  topN: number;
}

export interface SavedEmergenciaView {
  id: string;
  dbId?: number;
  nombre: string;
  descripcion: string;
  filtros: EmergenciasFilterState;
  grafica_config: CustomAnalyticsConfig;
  compartida: boolean;
  created_by?: string | null;
  created_by_nombre?: string | null;
  created_at?: string;
  source: 'supabase' | 'local';
}

export const DEFAULT_FILTERS: EmergenciasFilterState = {
  preset: 'todo',
  fechaInicio: '',
  fechaFin: '',
  horaInicio: '',
  horaFin: '',
  tipos: [],
  seccional: '',
  departamento: '',
  estado: '',
  busqueda: '',
};

export const DEFAULT_CUSTOM_CONFIG: CustomAnalyticsConfig = {
  dimension: 'tipo',
  secondaryDimension: '',
  metric: 'conteo',
  chartType: 'horizontal_bar',
  topN: 12,
};

export const MESES_CORTOS = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
  'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
];

export const MESES_LARGOS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

export const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const LOCAL_VIEWS_STORAGE_KEY = 'cvs_estadisticas_emergencias_vistas_v1';

// --- Helper de autenticación y enrutamiento dual (Node Express + Hostinger PHP) ---
async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function requestEmergenciasProxy(
  action: 'status' | 'config' | 'test' | 'datos',
  method: 'GET' | 'POST' | 'DELETE',
  options?: { body?: any; query?: URLSearchParams }
): Promise<{ status: number; ok: boolean; json: any }> {
  const headers = await getAuthHeaders();
  const qs = options?.query ? options.query.toString() : '';

  const phpQs = new URLSearchParams(options?.query || undefined);
  phpQs.set('action', action);
  const phpQueryStr = phpQs.toString();

  const nodePath = `/api/emergencias/${action}${qs ? `?${qs}` : ''}`;
  const phpPath = `/api/emergencias.php?${phpQueryStr}`;

  const candidates = Array.from(
    new Set([
      getApiUrl(nodePath),
      nodePath,
      getApiUrl(phpPath),
      phpPath,
      `/miembros${phpPath}`,
    ])
  );

  let lastNetworkError = 'No se pudo comunicar con el servidor de estadísticas de emergencia.';
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
      const text = await res.text();
      const trimmed = text.trim();
      // Si el servidor devolvió el HTML del SPA (Apache/Hostinger rewrite sin ruta Node), probar siguiente candidato
      if (
        trimmed.startsWith('<!DOCTYPE') ||
        trimmed.startsWith('<html') ||
        trimmed.startsWith('<HTML')
      ) {
        continue;
      }
      // Si el endpoint no existe (404 sin JSON de nuestra API), probar siguiente candidato
      let json: any = null;
      try {
        json = trimmed ? JSON.parse(trimmed) : {};
      } catch {
        if (res.status === 404) continue;
        lastNetworkError = `Respuesta inesperada del servidor (${res.status}).`;
        continue;
      }
      if (res.status === 404 && !json?.error) {
        continue;
      }
      return { status: res.status, ok: res.ok, json };
    } catch (err: any) {
      lastNetworkError = err?.message || lastNetworkError;
    }
  }

  throw new Error(lastNetworkError);
}

export async function fetchEmergenciasStatus(): Promise<EmergenciasApiStatus> {
  const { ok, status, json } = await requestEmergenciasProxy('status', 'GET');
  if (!ok) {
    throw new Error(json?.error || `Error consultando estado (${status})`);
  }
  return json as EmergenciasApiStatus;
}

export async function saveEmergenciasConfig(payload: {
  url: string;
  username: string;
  password: string;
  authMode: EmergenciasAuthMode;
  loginUrl: string;
}): Promise<{ success: boolean; message: string }> {
  const { ok, status, json } = await requestEmergenciasProxy('config', 'POST', { body: payload });
  if (!ok) {
    throw new Error(json?.error || `No se pudo guardar la configuración (${status})`);
  }
  return json;
}

export async function clearEmergenciasConfig(): Promise<{ success: boolean; message: string }> {
  const { ok, status, json } = await requestEmergenciasProxy('config', 'DELETE');
  if (!ok) {
    throw new Error(json?.error || `No se pudieron eliminar las credenciales (${status})`);
  }
  return json;
}

export async function testEmergenciasConnection(payload?: {
  url?: string;
  username?: string;
  password?: string;
  authMode?: EmergenciasAuthMode;
  loginUrl?: string;
}): Promise<{
  success: boolean;
  message: string;
  usedAuth?: string;
  sampleCount?: number;
  totalReported?: number | null;
  sampleFields?: string[];
  elapsedMs?: number;
}> {
  const { ok, status, json } = await requestEmergenciasProxy('test', 'POST', { body: payload || {} });
  if (!ok || json?.success === false) {
    throw new Error(json?.error || `Fallo en la prueba de conexión (${status})`);
  }
  return json;
}

export async function fetchEmergenciasDatos(options?: {
  refresh?: boolean;
  desde?: string;
  hasta?: string;
  upstreamFilter?: boolean;
}): Promise<{
  records: NormalizedEmergencia[];
  rawKeys: string[];
  meta: EmergenciasFetchMeta;
}> {
  const qs = new URLSearchParams();
  if (options?.refresh) qs.set('refresh', '1');
  if (options?.upstreamFilter) qs.set('upstream_filter', '1');
  if (options?.desde) qs.set('desde', options.desde);
  if (options?.hasta) qs.set('hasta', options.hasta);

  const { ok, status, json } = await requestEmergenciasProxy('datos', 'GET', { query: qs });
  if (!ok) {
    const err: any = new Error(json?.error || `Error consultando emergencias (${status})`);
    err.code = json?.code;
    err.status = status;
    throw err;
  }

  const rawList: Record<string, any>[] = Array.isArray(json.records) ? json.records : [];
  const rawKeysSet = new Set<string>();
  const normalized = rawList.map((row, idx) => {
    if (row && typeof row === 'object') {
      Object.keys(row).forEach((k) => rawKeysSet.add(k));
    }
    return normalizeEmergenciaRecord(row, idx);
  });

  // Ordenar por fecha más reciente primero
  normalized.sort((a, b) => {
    const ta = a.fechaDate ? a.fechaDate.getTime() : 0;
    const tb = b.fechaDate ? b.fechaDate.getTime() : 0;
    return tb - ta;
  });

  return {
    records: normalized,
    rawKeys: Array.from(rawKeysSet),
    meta: json.meta as EmergenciasFetchMeta,
  };
}

// --- Motor de normalización adaptativo para esquemas de la API REST ---
function normalizeKeyName(k: string): string {
  return k
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function buildKeyLookup(raw: Record<string, any>): Map<string, any> {
  const map = new Map<string, any>();
  for (const [k, v] of Object.entries(raw || {})) {
    const nk = normalizeKeyName(k);
    if (!map.has(nk)) {
      map.set(nk, v);
    }
    // Aplanar un nivel si el campo viene como objeto { nombre: '...' }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const nestedName = v.nombre ?? v.name ?? v.titulo ?? v.descripcion ?? v.label ?? v.valor;
      if (nestedName !== undefined && nestedName !== null) {
        map.set(nk, nestedName);
      }
      for (const [subK, subV] of Object.entries(v)) {
        const subKey = `${nk}_${normalizeKeyName(subK)}`;
        if (!map.has(subKey) && (typeof subV === 'string' || typeof subV === 'number')) {
          map.set(subKey, subV);
        }
      }
    }
  }
  return map;
}

function pickString(lookup: Map<string, any>, candidates: string[], fallback = ''): string {
  for (const cand of candidates) {
    const val = lookup.get(cand);
    if (val !== undefined && val !== null) {
      const str = String(val).trim();
      if (str !== '' && str.toLowerCase() !== 'null' && str.toLowerCase() !== 'undefined') {
        return str;
      }
    }
  }
  return fallback;
}

function pickNumber(lookup: Map<string, any>, candidates: string[], fallback = 0): number {
  for (const cand of candidates) {
    const val = lookup.get(cand);
    if (val !== undefined && val !== null && val !== '') {
      const num = Number(val);
      if (!Number.isNaN(num) && Number.isFinite(num)) {
        return num;
      }
    }
  }
  return fallback;
}

function parseFlexibleDateAndTime(
  rawDateVal: any,
  rawTimeVal: any
): {
  date: Date | null;
  fechaISO: string;
  hora24: string;
  horaNum: number | null;
  minutoNum: number | null;
  minutosDelDia: number | null;
  anio: number | null;
  mes: number | null;
  diaSemana: number | null;
} {
  let dateStr = rawDateVal !== undefined && rawDateVal !== null ? String(rawDateVal).trim() : '';
  const timeStr = rawTimeVal !== undefined && rawTimeVal !== null ? String(rawTimeVal).trim() : '';

  // Convertir DD/MM/YYYY o DD-MM-YYYY a YYYY-MM-DD
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?$/.exec(dateStr);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, '0');
    const mm = dmyMatch[2].padStart(2, '0');
    const yyyy = dmyMatch[3];
    const embeddedTime = dmyMatch[4] || '';
    dateStr = embeddedTime ? `${yyyy}-${mm}-${dd} ${embeddedTime}` : `${yyyy}-${mm}-${dd}`;
  }

  let parsedHour: number | null = null;
  let parsedMinute: number | null = null;

  // Extraer hora explícita si viene separada (HH:mm, HH:mm:ss, hh:mm AM/PM)
  if (timeStr) {
    const tMatch = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm|a\.?\s*m\.?|p\.?\s*m\.?)?/i.exec(timeStr);
    if (tMatch) {
      let hh = parseInt(tMatch[1], 10);
      const mi = parseInt(tMatch[2], 10);
      const meridiem = (tMatch[3] || '').toLowerCase();
      if (meridiem.startsWith('p') && hh < 12) hh += 12;
      if (meridiem.startsWith('a') && hh === 12) hh = 0;
      if (hh >= 0 && hh <= 23 && mi >= 0 && mi <= 59) {
        parsedHour = hh;
        parsedMinute = mi;
      }
    }
  }

  // Si dateStr es solo YYYY-MM-DD y tenemos hora separada, combinarlas
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr) && parsedHour !== null && parsedMinute !== null) {
    dateStr = `${dateStr}T${String(parsedHour).padStart(2, '0')}:${String(parsedMinute).padStart(2, '0')}:00`;
  }

  let d: Date | null = null;
  if (typeof rawDateVal === 'number' && Number.isFinite(rawDateVal)) {
    const ms = rawDateVal < 1e12 ? rawDateVal * 1000 : rawDateVal;
    d = new Date(ms);
    if (Number.isNaN(d.getTime())) d = null;
  } else if (dateStr) {
    d = parseSafeDateSV(dateStr);
  }

  if (!d) {
    const hora24 =
      parsedHour !== null && parsedMinute !== null
        ? `${String(parsedHour).padStart(2, '0')}:${String(parsedMinute).padStart(2, '0')}`
        : '';
    return {
      date: null,
      fechaISO: '',
      hora24,
      horaNum: parsedHour,
      minutoNum: parsedMinute,
      minutosDelDia:
        parsedHour !== null && parsedMinute !== null ? parsedHour * 60 + parsedMinute : null,
      anio: null,
      mes: null,
      diaSemana: null,
    };
  }

  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/El_Salvador',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = dtf.formatToParts(d);
  const pMap: Record<string, string> = {};
  for (const p of parts) pMap[p.type] = p.value;

  const yyyy = parseInt(pMap.year || String(d.getFullYear()), 10);
  const mm = parseInt(pMap.month || String(d.getMonth() + 1), 10);
  const dd = parseInt(pMap.day || String(d.getDate()), 10);

  // Si la entrada original era solo YYYY-MM-DD sin hora, no inventar 12:00 como hora real
  const inputHadTime =
    parsedHour !== null ||
    /\d{1,2}:\d{2}/.test(dateStr) ||
    dateStr.includes('T') ||
    typeof rawDateVal === 'number';

  let hh: number | null = parsedHour;
  let mi: number | null = parsedMinute;
  if (hh === null && inputHadTime) {
    const rawH = parseInt(pMap.hour || '0', 10);
    hh = rawH === 24 ? 0 : rawH;
    mi = parseInt(pMap.minute || '0', 10);
  }

  // Día de la semana en El Salvador (0 = Domingo ... 6 = Sábado)
  const midDayUtc = new Date(Date.UTC(yyyy, mm - 1, dd, 12, 0, 0));
  const diaSemana = midDayUtc.getUTCDay();

  return {
    date: d,
    fechaISO: `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
    hora24:
      hh !== null && mi !== null
        ? `${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}`
        : '',
    horaNum: hh,
    minutoNum: mi,
    minutosDelDia: hh !== null && mi !== null ? hh * 60 + mi : null,
    anio: yyyy,
    mes: mm,
    diaSemana,
  };
}

export function normalizeEmergenciaRecord(raw: Record<string, any>, index: number): NormalizedEmergencia {
  const lookup = buildKeyLookup(raw || {});

  const id = pickString(
    lookup,
    ['id', 'id_emergencia', 'codigo', 'correlativo', 'folio', 'numero', 'num_emergencia', 'uuid'],
    `REG-${index + 1}`
  );

  const rawDateVal =
    lookup.get('fecha_hora') ??
    lookup.get('fechahora') ??
    lookup.get('fecha_emergencia') ??
    lookup.get('fecha_incidente') ??
    lookup.get('fecha_atencion') ??
    lookup.get('fecha_despacho') ??
    lookup.get('fecha_registro') ??
    lookup.get('fecha') ??
    lookup.get('created_at') ??
    lookup.get('timestamp') ??
    lookup.get('date') ??
    lookup.get('dia') ??
    null;

  const rawTimeVal =
    lookup.get('hora') ??
    lookup.get('hora_emergencia') ??
    lookup.get('hora_llamada') ??
    lookup.get('hora_atencion') ??
    lookup.get('hora_despacho') ??
    lookup.get('hora_salida') ??
    lookup.get('time') ??
    null;

  const dt = parseFlexibleDateAndTime(rawDateVal, rawTimeVal);

  const tipo = pickString(
    lookup,
    [
      'tipo_emergencia',
      'tipo_de_emergencia',
      'tipo_incidente',
      'tipo_servicio',
      'tipo_evento',
      'categoria_emergencia',
      'categoria',
      'clasificacion',
      'emergencia',
      'incidente',
      'tipo',
      'motivo',
      'naturaleza',
      'evento',
      'servicio',
    ],
    'Sin clasificar'
  );

  const subtipo = pickString(
    lookup,
    [
      'subtipo',
      'subtipo_emergencia',
      'subcategoria',
      'causa',
      'diagnostico',
      'detalle_tipo',
      'motivo_detalle',
      'tipo_lesion',
    ],
    ''
  );

  const seccional = pickString(
    lookup,
    [
      'seccional',
      'seccional_nombre',
      'nombre_seccional',
      'base',
      'sede',
      'delegacion',
      'filial',
      'estacion',
      'centro',
      'seccional_atencion',
    ],
    'Sin seccional'
  );

  const departamento = pickString(
    lookup,
    ['departamento', 'depto', 'dpto', 'departamento_nombre', 'region', 'zona_geo'],
    'Sin departamento'
  );

  const municipio = pickString(
    lookup,
    ['municipio', 'distrito', 'ciudad', 'localidad', 'municipio_nombre'],
    ''
  );

  const ubicacion = pickString(
    lookup,
    ['ubicacion', 'direccion', 'lugar', 'referencia', 'punto_referencia', 'zona', 'colonia'],
    municipio || departamento
  );

  const estado = pickString(
    lookup,
    ['estado', 'status', 'estatus', 'estado_emergencia', 'condicion', 'resultado', 'resolucion'],
    'Registrada'
  );

  const unidad = pickString(
    lookup,
    ['unidad', 'ambulancia', 'vehiculo', 'unidad_asignada', 'movil', 'placa', 'recurso', 'equipo'],
    ''
  );

  const pacientes = pickNumber(
    lookup,
    ['pacientes', 'personas_atendidas', 'atendidos', 'cantidad_pacientes', 'total_pacientes', 'lesionados', 'heridos', 'victimas'],
    0
  );
  const trasladados = pickNumber(
    lookup,
    ['trasladados', 'cantidad_trasladados', 'traslados', 'total_trasladados'],
    0
  );
  const fallecidos = pickNumber(
    lookup,
    ['fallecidos', 'cantidad_fallecidos', 'decesos', 'muertos', 'total_fallecidos'],
    0
  );

  const descripcion = pickString(
    lookup,
    ['descripcion', 'observaciones', 'observacion', 'detalle', 'notas', 'resumen', 'informe', 'comentario'],
    ''
  );

  return {
    id,
    fechaDate: dt.date,
    fechaISO: dt.fechaISO,
    hora24: dt.hora24,
    horaNum: dt.horaNum,
    minutoNum: dt.minutoNum,
    minutosDelDia: dt.minutosDelDia,
    anio: dt.anio,
    mes: dt.mes,
    diaSemana: dt.diaSemana,
    tipo,
    subtipo,
    seccional,
    departamento,
    municipio,
    ubicacion,
    estado,
    unidad,
    pacientes,
    trasladados,
    fallecidos,
    descripcion,
    raw: raw || {},
  };
}

// --- Rangos de fecha rápidos ---
export function resolveDatePresetRange(preset: DatePresetKey): { fechaInicio: string; fechaFin: string } {
  const todayISO = getElSalvadorDateString(new Date());
  const [yStr, mStr, dStr] = todayISO.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);

  const pad = (n: number) => String(n).padStart(2, '0');
  const shiftDays = (delta: number) => {
    const base = new Date(Date.UTC(y, m - 1, d + delta, 12, 0, 0));
    return `${base.getUTCFullYear()}-${pad(base.getUTCMonth() + 1)}-${pad(base.getUTCDate())}`;
  };

  switch (preset) {
    case 'hoy':
      return { fechaInicio: todayISO, fechaFin: todayISO };
    case 'ultimas_24h':
      return { fechaInicio: shiftDays(-1), fechaFin: todayISO };
    case 'ultimos_7d':
      return { fechaInicio: shiftDays(-6), fechaFin: todayISO };
    case 'ultimos_30d':
      return { fechaInicio: shiftDays(-29), fechaFin: todayISO };
    case 'este_mes':
      return { fechaInicio: `${y}-${pad(m)}-01`, fechaFin: todayISO };
    case 'mes_anterior': {
      const prevMonthEnd = new Date(Date.UTC(y, m - 1, 0, 12, 0, 0));
      const py = prevMonthEnd.getUTCFullYear();
      const pm = prevMonthEnd.getUTCMonth() + 1;
      const pd = prevMonthEnd.getUTCDate();
      return {
        fechaInicio: `${py}-${pad(pm)}-01`,
        fechaFin: `${py}-${pad(pm)}-${pad(pd)}`,
      };
    }
    case 'este_anio':
      return { fechaInicio: `${y}-01-01`, fechaFin: todayISO };
    case 'anio_anterior':
      return { fechaInicio: `${y - 1}-01-01`, fechaFin: `${y - 1}-12-31` };
    case 'todo':
    default:
      return { fechaInicio: '', fechaFin: '' };
  }
}

function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!match) return null;
  const hh = parseInt(match[1], 10);
  const mm = parseInt(match[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function applyEmergenciasFilters(
  records: NormalizedEmergencia[],
  filters: EmergenciasFilterState
): NormalizedEmergencia[] {
  const startMin = parseTimeToMinutes(filters.horaInicio);
  const endMin = parseTimeToMinutes(filters.horaFin);
  const searchLower = filters.busqueda.trim().toLowerCase();
  const tiposSet = filters.tipos.length > 0 ? new Set(filters.tipos) : null;

  return records.filter((rec) => {
    if (filters.fechaInicio && (!rec.fechaISO || rec.fechaISO < filters.fechaInicio)) {
      return false;
    }
    if (filters.fechaFin && (!rec.fechaISO || rec.fechaISO > filters.fechaFin)) {
      return false;
    }

    // Filtro de rango de hora (soporta turnos diurnos 06:00-18:00 y nocturnos 18:00-06:00)
    if (startMin !== null || endMin !== null) {
      if (rec.minutosDelDia === null) return false;
      if (startMin !== null && endMin !== null) {
        if (startMin <= endMin) {
          if (rec.minutosDelDia < startMin || rec.minutosDelDia > endMin) return false;
        } else {
          // Turno nocturno que cruza medianoche
          if (rec.minutosDelDia < startMin && rec.minutosDelDia > endMin) return false;
        }
      } else if (startMin !== null) {
        if (rec.minutosDelDia < startMin) return false;
      } else if (endMin !== null) {
        if (rec.minutosDelDia > endMin) return false;
      }
    }

    if (tiposSet && !tiposSet.has(rec.tipo)) return false;
    if (filters.seccional && rec.seccional !== filters.seccional) return false;
    if (filters.departamento && rec.departamento !== filters.departamento) return false;
    if (filters.estado && rec.estado !== filters.estado) return false;

    if (searchLower) {
      const hay = [
        rec.id,
        rec.tipo,
        rec.subtipo,
        rec.seccional,
        rec.departamento,
        rec.municipio,
        rec.ubicacion,
        rec.estado,
        rec.unidad,
        rec.descripcion,
        rec.fechaISO,
        rec.hora24,
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }

    return true;
  });
}

// --- Extracción de dimensiones y métricas ---
export function getTimeBandLabel(hour: number | null): string {
  if (hour === null) return 'Sin hora';
  if (hour >= 0 && hour < 6) return 'Madrugada (00:00–05:59)';
  if (hour >= 6 && hour < 12) return 'Mañana (06:00–11:59)';
  if (hour >= 12 && hour < 18) return 'Tarde (12:00–17:59)';
  return 'Noche (18:00–23:59)';
}

export function getDimensionValue(rec: NormalizedEmergencia, dim: CustomDimensionKey): string {
  if (dim.startsWith('raw:')) {
    const rawKey = dim.slice(4);
    const val = rec.raw?.[rawKey];
    if (val === undefined || val === null || String(val).trim() === '') return 'Sin especificar';
    if (typeof val === 'object') return JSON.stringify(val).slice(0, 60);
    return String(val).trim();
  }
  switch (dim) {
    case 'tipo':
      return rec.tipo || 'Sin clasificar';
    case 'subtipo':
      return rec.subtipo || 'Sin subtipo';
    case 'seccional':
      return rec.seccional || 'Sin seccional';
    case 'departamento':
      return rec.departamento || 'Sin departamento';
    case 'municipio':
      return rec.municipio || 'Sin municipio';
    case 'estado':
      return rec.estado || 'Sin estado';
    case 'unidad':
      return rec.unidad || 'Sin unidad';
    case 'anio':
      return rec.anio ? String(rec.anio) : 'Sin año';
    case 'mes':
      return rec.mes ? `${String(rec.mes).padStart(2, '0')} · ${MESES_CORTOS[rec.mes - 1]}` : 'Sin mes';
    case 'dia_semana':
      return rec.diaSemana !== null ? DIAS_SEMANA[rec.diaSemana] : 'Sin día';
    case 'franja_horaria':
      return getTimeBandLabel(rec.horaNum);
    case 'hora':
      return rec.horaNum !== null ? `${String(rec.horaNum).padStart(2, '0')}:00` : 'Sin hora';
    default:
      return 'Sin especificar';
  }
}

export function getMetricIncrement(rec: NormalizedEmergencia, metric: CustomMetricKey): number {
  switch (metric) {
    case 'pacientes':
      return rec.pacientes;
    case 'trasladados':
      return rec.trasladados;
    case 'fallecidos':
      return rec.fallecidos;
    case 'conteo':
    default:
      return 1;
  }
}

export interface AggregatedBucket {
  label: string;
  value: number;
  count: number;
  percentage: number;
  pacientes: number;
  trasladados: number;
  fallecidos: number;
}

export function aggregateByDimension(
  records: NormalizedEmergencia[],
  dimension: CustomDimensionKey,
  metric: CustomMetricKey = 'conteo',
  topN = 15
): AggregatedBucket[] {
  const map = new Map<
    string,
    { value: number; count: number; pacientes: number; trasladados: number; fallecidos: number }
  >();

  let totalValue = 0;
  for (const rec of records) {
    const label = getDimensionValue(rec, dimension);
    const inc = getMetricIncrement(rec, metric);
    totalValue += inc;
    const prev = map.get(label) || { value: 0, count: 0, pacientes: 0, trasladados: 0, fallecidos: 0 };
    prev.value += inc;
    prev.count += 1;
    prev.pacientes += rec.pacientes;
    prev.trasladados += rec.trasladados;
    prev.fallecidos += rec.fallecidos;
    map.set(label, prev);
  }

  let items: AggregatedBucket[] = Array.from(map.entries()).map(([label, agg]) => ({
    label,
    value: agg.value,
    count: agg.count,
    percentage: totalValue > 0 ? (agg.value / totalValue) * 100 : 0,
    pacientes: agg.pacientes,
    trasladados: agg.trasladados,
    fallecidos: agg.fallecidos,
  }));

  // Orden cronológico para dimensiones de tiempo
  if (dimension === 'hora' || dimension === 'mes' || dimension === 'anio') {
    items.sort((a, b) => a.label.localeCompare(b.label, 'es'));
  } else if (dimension === 'dia_semana') {
    items.sort((a, b) => DIAS_SEMANA.indexOf(a.label) - DIAS_SEMANA.indexOf(b.label));
  } else {
    items.sort((a, b) => b.value - a.value);
    if (topN > 0 && items.length > topN) {
      const head = items.slice(0, topN);
      const rest = items.slice(topN);
      const restSum = rest.reduce(
        (acc, r) => ({
          value: acc.value + r.value,
          count: acc.count + r.count,
          pacientes: acc.pacientes + r.pacientes,
          trasladados: acc.trasladados + r.trasladados,
          fallecidos: acc.fallecidos + r.fallecidos,
        }),
        { value: 0, count: 0, pacientes: 0, trasladados: 0, fallecidos: 0 }
      );
      head.push({
        label: `Otros (${rest.length})`,
        value: restSum.value,
        count: restSum.count,
        percentage: totalValue > 0 ? (restSum.value / totalValue) * 100 : 0,
        pacientes: restSum.pacientes,
        trasladados: restSum.trasladados,
        fallecidos: restSum.fallecidos,
      });
      items = head;
    }
  }

  return items;
}

export function buildCrossTabMatrix(
  records: NormalizedEmergencia[],
  rowDim: CustomDimensionKey,
  colDim: CustomDimensionKey,
  metric: CustomMetricKey = 'conteo',
  maxRows = 12,
  maxCols = 6
): {
  columns: string[];
  rows: Array<{ label: string; total: number; values: Record<string, number> }>;
} {
  const topCols = aggregateByDimension(records, colDim, metric, maxCols)
    .filter((c) => !c.label.startsWith('Otros ('))
    .map((c) => c.label);
  const colSet = new Set(topCols);
  const hasOtherCol =
    new Set(records.map((r) => getDimensionValue(r, colDim))).size > topCols.length;
  const finalCols = hasOtherCol ? [...topCols, 'Otros'] : topCols;

  const rowMap = new Map<string, { total: number; values: Record<string, number> }>();
  for (const rec of records) {
    const rKey = getDimensionValue(rec, rowDim);
    const rawCol = getDimensionValue(rec, colDim);
    const cKey = colSet.has(rawCol) ? rawCol : 'Otros';
    const inc = getMetricIncrement(rec, metric);
    let entry = rowMap.get(rKey);
    if (!entry) {
      entry = { total: 0, values: {} };
      for (const c of finalCols) entry.values[c] = 0;
      rowMap.set(rKey, entry);
    }
    entry.total += inc;
    entry.values[cKey] = (entry.values[cKey] || 0) + inc;
  }

  const sortedRows = Array.from(rowMap.entries())
    .map(([label, d]) => ({ label, ...d }))
    .sort((a, b) => b.total - a.total)
    .slice(0, maxRows);

  return { columns: finalCols, rows: sortedRows };
}

export function buildTimelineSeries(
  records: NormalizedEmergencia[]
): { granularity: 'hora' | 'dia' | 'mes'; points: Array<{ label: string; key: string; total: number; pacientes: number }> } {
  const dated = records.filter((r) => r.fechaISO);
  if (dated.length === 0) return { granularity: 'dia', points: [] };

  const uniqueDays = new Set(dated.map((r) => r.fechaISO));
  if (uniqueDays.size <= 2) {
    // Granularidad por hora
    const buckets = Array.from({ length: 24 }, (_, h) => ({
      key: String(h).padStart(2, '0'),
      label: `${String(h).padStart(2, '0')}:00`,
      total: 0,
      pacientes: 0,
    }));
    for (const r of dated) {
      if (r.horaNum !== null && buckets[r.horaNum]) {
        buckets[r.horaNum].total += 1;
        buckets[r.horaNum].pacientes += r.pacientes;
      }
    }
    return { granularity: 'hora', points: buckets };
  }

  if (uniqueDays.size <= 95) {
    const map = new Map<string, { total: number; pacientes: number }>();
    for (const r of dated) {
      const prev = map.get(r.fechaISO) || { total: 0, pacientes: 0 };
      prev.total += 1;
      prev.pacientes += r.pacientes;
      map.set(r.fechaISO, prev);
    }
    const points = Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([iso, agg]) => {
        const [, mm, dd] = iso.split('-');
        return {
          key: iso,
          label: `${dd}/${mm}`,
          total: agg.total,
          pacientes: agg.pacientes,
        };
      });
    return { granularity: 'dia', points };
  }

  // Granularidad por mes
  const map = new Map<string, { total: number; pacientes: number }>();
  for (const r of dated) {
    const ym = r.fechaISO.slice(0, 7);
    const prev = map.get(ym) || { total: 0, pacientes: 0 };
    prev.total += 1;
    prev.pacientes += r.pacientes;
    map.set(ym, prev);
  }
  const points = Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([ym, agg]) => {
      const [yy, mm] = ym.split('-');
      const mIdx = Math.max(0, Math.min(11, parseInt(mm, 10) - 1));
      return {
        key: ym,
        label: `${MESES_CORTOS[mIdx]} ${yy.slice(2)}`,
        total: agg.total,
        pacientes: agg.pacientes,
      };
    });
  return { granularity: 'mes', points };
}

export function buildHourlyDistribution(records: NormalizedEmergencia[]) {
  const hours = Array.from({ length: 24 }, (_, h) => ({
    hora: `${String(h).padStart(2, '0')}h`,
    horaNum: h,
    total: 0,
  }));
  for (const r of records) {
    if (r.horaNum !== null && hours[r.horaNum]) {
      hours[r.horaNum].total += 1;
    }
  }
  return hours;
}

export function buildYearlyComparison(
  records: NormalizedEmergencia[],
  selectedYears: number[]
): {
  years: number[];
  monthlySeries: Array<Record<string, any>>;
  yearTotals: Record<number, { total: number; pacientes: number; trasladados: number; fallecidos: number }>;
  typeComparison: Array<{
    tipo: string;
    countsByYear: Record<number, number>;
    total: number;
    deltaPct: number | null;
  }>;
} {
  const years = [...selectedYears].sort((a, b) => a - b);
  const yearSet = new Set(years);

  const yearTotals: Record<
    number,
    { total: number; pacientes: number; trasladados: number; fallecidos: number }
  > = {};
  for (const y of years) {
    yearTotals[y] = { total: 0, pacientes: 0, trasladados: 0, fallecidos: 0 };
  }

  const monthlySeries = MESES_CORTOS.map((mesLabel, idx) => {
    const row: Record<string, any> = { mes: mesLabel, mesNum: idx + 1 };
    for (const y of years) row[`y_${y}`] = 0;
    return row;
  });

  const typeMap = new Map<string, Record<number, number>>();

  for (const rec of records) {
    if (!rec.anio || !yearSet.has(rec.anio)) continue;
    const yt = yearTotals[rec.anio];
    yt.total += 1;
    yt.pacientes += rec.pacientes;
    yt.trasladados += rec.trasladados;
    yt.fallecidos += rec.fallecidos;

    if (rec.mes && rec.mes >= 1 && rec.mes <= 12) {
      monthlySeries[rec.mes - 1][`y_${rec.anio}`] += 1;
    }

    const tKey = rec.tipo || 'Sin clasificar';
    let tCounts = typeMap.get(tKey);
    if (!tCounts) {
      tCounts = {};
      for (const y of years) tCounts[y] = 0;
      typeMap.set(tKey, tCounts);
    }
    tCounts[rec.anio] = (tCounts[rec.anio] || 0) + 1;
  }

  const latestYear = years[years.length - 1];
  const prevYear = years.length >= 2 ? years[years.length - 2] : null;

  const typeComparison = Array.from(typeMap.entries())
    .map(([tipo, countsByYear]) => {
      const total = years.reduce((acc, y) => acc + (countsByYear[y] || 0), 0);
      let deltaPct: number | null = null;
      if (prevYear !== null && latestYear !== undefined) {
        const prevVal = countsByYear[prevYear] || 0;
        const currVal = countsByYear[latestYear] || 0;
        if (prevVal > 0) {
          deltaPct = ((currVal - prevVal) / prevVal) * 100;
        } else if (currVal > 0) {
          deltaPct = 100;
        } else {
          deltaPct = 0;
        }
      }
      return { tipo, countsByYear, total, deltaPct };
    })
    .sort((a, b) => b.total - a.total);

  return { years, monthlySeries, yearTotals, typeComparison };
}

// --- Exportación a Excel y CSV ---
export function exportEmergenciasToExcel(
  records: NormalizedEmergencia[],
  extraColumns: string[] = [],
  filenamePrefix = 'estadisticas_emergencias'
) {
  const rows = records.map((r) => {
    const base: Record<string, any> = {
      ID: r.id,
      Fecha: r.fechaISO || '-',
      Hora: r.hora24 || '-',
      'Tipo de Emergencia': r.tipo,
      Subtipo: r.subtipo || '-',
      Seccional: r.seccional,
      Departamento: r.departamento,
      Municipio: r.municipio || '-',
      Ubicación: r.ubicacion || '-',
      Estado: r.estado,
      Unidad: r.unidad || '-',
      Pacientes: r.pacientes,
      Trasladados: r.trasladados,
      Fallecidos: r.fallecidos,
      Descripción: r.descripcion || '-',
    };
    for (const col of extraColumns) {
      const val = r.raw?.[col];
      base[col] = val !== undefined && val !== null ? (typeof val === 'object' ? JSON.stringify(val) : val) : '';
    }
    return base;
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Emergencias');
  const stamp = getElSalvadorDateString(new Date());
  XLSX.writeFile(wb, `${filenamePrefix}_${stamp}.xlsx`);
}

export function exportEmergenciasToCsv(records: NormalizedEmergencia[], filenamePrefix = 'estadisticas_emergencias') {
  const headers = [
    'ID',
    'Fecha',
    'Hora',
    'Tipo de Emergencia',
    'Subtipo',
    'Seccional',
    'Departamento',
    'Municipio',
    'Ubicacion',
    'Estado',
    'Unidad',
    'Pacientes',
    'Trasladados',
    'Fallecidos',
  ];
  const escapeCsv = (val: unknown) => {
    const s = String(val ?? '').replace(/\r?\n/g, ' ');
    return /[",;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    headers.join(','),
    ...records.map((r) =>
      [
        r.id,
        r.fechaISO,
        r.hora24,
        r.tipo,
        r.subtipo,
        r.seccional,
        r.departamento,
        r.municipio,
        r.ubicacion,
        r.estado,
        r.unidad,
        r.pacientes,
        r.trasladados,
        r.fallecidos,
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}_${getElSalvadorDateString(new Date())}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// --- Vistas Personalizadas Guardadas (Supabase con fallback a localStorage) ---
function readLocalViews(): SavedEmergenciaView[] {
  try {
    const raw = localStorage.getItem(LOCAL_VIEWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalViews(views: SavedEmergenciaView[]) {
  try {
    localStorage.setItem(LOCAL_VIEWS_STORAGE_KEY, JSON.stringify(views));
  } catch {}
}

export async function loadSavedEmergenciaViews(): Promise<{
  views: SavedEmergenciaView[];
  tableReady: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('estadisticas_emergencias_vistas')
      .select('*')
      .order('updated_at', { ascending: false });

    if (error) {
      return { views: readLocalViews(), tableReady: false };
    }

    const dbViews: SavedEmergenciaView[] = (data || []).map((row: any) => ({
      id: `db-${row.id}`,
      dbId: Number(row.id),
      nombre: String(row.nombre || 'Vista sin nombre'),
      descripcion: String(row.descripcion || ''),
      filtros: { ...DEFAULT_FILTERS, ...(row.filtros || {}) },
      grafica_config: { ...DEFAULT_CUSTOM_CONFIG, ...(row.grafica_config || {}) },
      compartida: Boolean(row.compartida),
      created_by: row.created_by || null,
      created_by_nombre: row.created_by_nombre || null,
      created_at: row.created_at,
      source: 'supabase',
    }));

    return { views: dbViews, tableReady: true };
  } catch {
    return { views: readLocalViews(), tableReady: false };
  }
}

export async function saveEmergenciaView(input: {
  nombre: string;
  descripcion: string;
  filtros: EmergenciasFilterState;
  grafica_config: CustomAnalyticsConfig;
  compartida: boolean;
  userId?: string | null;
  userName?: string | null;
}): Promise<{ view: SavedEmergenciaView; savedToDb: boolean }> {
  try {
    const { data, error } = await supabase
      .from('estadisticas_emergencias_vistas')
      .insert({
        nombre: input.nombre.trim(),
        descripcion: input.descripcion.trim() || null,
        filtros: input.filtros,
        grafica_config: input.grafica_config,
        compartida: input.compartida,
        created_by: input.userId || null,
        created_by_nombre: input.userName || 'Usuario',
      })
      .select()
      .single();

    if (!error && data) {
      return {
        savedToDb: true,
        view: {
          id: `db-${data.id}`,
          dbId: Number(data.id),
          nombre: data.nombre,
          descripcion: data.descripcion || '',
          filtros: { ...DEFAULT_FILTERS, ...(data.filtros || {}) },
          grafica_config: { ...DEFAULT_CUSTOM_CONFIG, ...(data.grafica_config || {}) },
          compartida: Boolean(data.compartida),
          created_by: data.created_by,
          created_by_nombre: data.created_by_nombre,
          created_at: data.created_at,
          source: 'supabase',
        },
      };
    }
  } catch {
    // Fallback local
  }

  const localView: SavedEmergenciaView = {
    id: `local-${Date.now()}`,
    nombre: input.nombre.trim(),
    descripcion: input.descripcion.trim(),
    filtros: input.filtros,
    grafica_config: input.grafica_config,
    compartida: false,
    created_by: input.userId || null,
    created_by_nombre: input.userName || 'Usuario',
    created_at: new Date().toISOString(),
    source: 'local',
  };
  const existing = readLocalViews();
  writeLocalViews([localView, ...existing]);
  return { view: localView, savedToDb: false };
}

export async function deleteEmergenciaView(view: SavedEmergenciaView): Promise<void> {
  if (view.source === 'supabase' && view.dbId) {
    const { error } = await supabase
      .from('estadisticas_emergencias_vistas')
      .delete()
      .eq('id', view.dbId);
    if (error) {
      throw new Error(error.message || 'No se pudo eliminar la vista guardada.');
    }
    return;
  }
  const remaining = readLocalViews().filter((v) => v.id !== view.id);
  writeLocalViews(remaining);
}
