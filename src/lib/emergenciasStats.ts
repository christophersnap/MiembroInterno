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
  hadPrefixNoise?: boolean;
  rawTopKeys?: string[];
  rawStructureHint?: string;
  upstreamTimestamp?: string | null;
  fetchedAt: string;
  cached: boolean;
  sourceUrl: string;
}

export type CanonicalFieldRole =
  | 'id'
  | 'fecha'
  | 'hora'
  | 'tipo'
  | 'subtipo'
  | 'seccional'
  | 'departamento'
  | 'municipio'
  | 'ubicacion'
  | 'estado'
  | 'unidad'
  | 'nombre'
  | 'edad'
  | 'genero'
  | 'pacientes'
  | 'trasladados'
  | 'fallecidos'
  | 'descripcion';

export type FieldMappingOverrides = Partial<Record<CanonicalFieldRole, string>>;

export interface DetectedFieldProfile {
  key: string;
  label: string;
  sampleValues: string[];
  nonEmptyCount: number;
  sampleSize: number;
  coveragePct: number;
  uniqueCount: number;
  inferredKind: 'date' | 'time' | 'number' | 'category' | 'text' | 'id' | 'boolean';
  dataTypeLabel: string;
  detectedFormat: string;
}

export interface ApiSchemaSummary {
  rawKeys: string[];
  profiles: DetectedFieldProfile[];
  detectedMapping: Partial<Record<CanonicalFieldRole, string>>;
  effectiveMapping: Partial<Record<CanonicalFieldRole, string>>;
  hasStandardMatches: boolean;
  unmappedPrimary: CanonicalFieldRole[];
}

export type CondicionAtencion =
  | 'Atención efectiva'
  | 'Fallecido / Recuperación'
  | 'No atendido'
  | 'Falsa alarma';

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
  categoriaOperativa: string;
  condicionAtencion: CondicionAtencion;
  subtipo: string;
  seccional: string;
  departamento: string;
  distrito: string;
  municipio: string; // alias de distrito para compatibilidad
  distritoDepto: string;
  esCabecera: boolean;
  ubicacion: string;
  estado: string;
  equipo: string;
  unidad: string; // alias de equipo para compatibilidad
  nombrePaciente: string;
  edadRaw: string;
  edadNum: number | null; // 0..120 válido
  grupoEtario: string;
  genero: string; // HOMBRE | MUJER | ND | ...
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
  diaSemana: string; // '' or '0'..'6'
  tipos: string[];
  categoriaOperativa: string;
  condicionAtencion: string;
  seccional: string;
  departamento: string;
  distrito: string;
  equipo: string;
  genero: string;
  grupoEtario: string;
  edadMin: string;
  edadMax: string;
  estado: string;
  busqueda: string;
}

export type CustomDimensionKey =
  | 'tipo'
  | 'categoria_operativa'
  | 'condicion_atencion'
  | 'subtipo'
  | 'seccional'
  | 'departamento'
  | 'distrito'
  | 'municipio'
  | 'equipo'
  | 'unidad'
  | 'genero'
  | 'grupo_etario'
  | 'estado'
  | 'anio'
  | 'mes'
  | 'dia_semana'
  | 'franja_horaria'
  | 'hora'
  | `raw:${string}`;

export type CustomMetricKey = 'conteo' | 'pacientes' | 'fallecidos' | 'trasladados';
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
  diaSemana: '',
  tipos: [],
  categoriaOperativa: '',
  condicionAtencion: '',
  seccional: '',
  departamento: '',
  distrito: '',
  equipo: '',
  genero: '',
  grupoEtario: '',
  edadMin: '',
  edadMax: '',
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

export const DIAS_SEMANA = [
  'Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado',
];

export const GRUPOS_ETARIOS_ORDEN = [
  '0–11 años Niñez',
  '12–17 años Adolescencia',
  '18–35 años Adulto joven',
  '36–59 años Adulto',
  '60 años o más Adulto mayor',
  'No especificado',
];

export type AliasFieldCategory =
  | 'tipo'
  | 'categoriaOperativa'
  | 'seccional'
  | 'departamento'
  | 'distrito'
  | 'equipo'
  | 'estado'
  | 'genero';

export type EmergenciasValueAliases = Partial<Record<AliasFieldCategory, Record<string, string>>>;

function normalizeAliasLookupKey(val: string): string {
  return String(val || '').trim().toUpperCase();
}

export function resolveAliasedValue(
  category: AliasFieldCategory,
  originalValue: string,
  aliases?: EmergenciasValueAliases
): string {
  if (!aliases || !originalValue) return originalValue;
  const bucket = aliases[category];
  if (!bucket) return originalValue;
  const direct = bucket[originalValue];
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const norm = normalizeAliasLookupKey(originalValue);
  for (const [k, v] of Object.entries(bucket)) {
    if (normalizeAliasLookupKey(k) === norm && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return originalValue;
}

/**
 * Aplica alias de nombres personalizados en memoria sin perder los valores originales en `rec.raw`.
 * Permite renombrar por ejemplo "EMERGENCIA MEDICA" -> "Emergencias General" en gráficas, filtros y PDF.
 */
export function applyValueAliasesToRecords(
  records: NormalizedEmergencia[],
  aliases?: EmergenciasValueAliases
): NormalizedEmergencia[] {
  if (!aliases) return records;
  const hasAny = Object.values(aliases).some(
    (map) => map && Object.values(map).some((v) => typeof v === 'string' && v.trim() !== '')
  );
  if (!hasAny) return records;

  return records.map((rec) => {
    const tipo = resolveAliasedValue('tipo', rec.tipo, aliases);
    const categoriaOperativa = resolveAliasedValue(
      'categoriaOperativa',
      rec.categoriaOperativa,
      aliases
    );
    const seccional = resolveAliasedValue('seccional', rec.seccional, aliases);
    const departamento = resolveAliasedValue('departamento', rec.departamento, aliases);
    const distrito = resolveAliasedValue('distrito', rec.distrito, aliases);
    const equipo = resolveAliasedValue('equipo', rec.equipo, aliases);
    const estado = resolveAliasedValue('estado', rec.estado, aliases);
    const genero = resolveAliasedValue('genero', rec.genero, aliases);

    if (
      tipo === rec.tipo &&
      categoriaOperativa === rec.categoriaOperativa &&
      seccional === rec.seccional &&
      departamento === rec.departamento &&
      distrito === rec.distrito &&
      equipo === rec.equipo &&
      estado === rec.estado &&
      genero === rec.genero
    ) {
      return rec;
    }

    return {
      ...rec,
      tipo,
      categoriaOperativa,
      seccional,
      departamento,
      distrito,
      municipio: distrito,
      equipo,
      unidad: equipo,
      estado,
      genero,
    };
  });
}

export const FRANJAS_HORARIAS_ORDEN = [
  'Madrugada (00:00–05:59)',
  'Mañana (06:00–11:59)',
  'Tarde (12:00–17:59)',
  'Noche (18:00–23:59)',
  'Sin hora',
];

const LOCAL_VIEWS_STORAGE_KEY = 'cvs_estadisticas_emergencias_vistas_v1';
const FIELD_MAPPING_STORAGE_KEY = 'cvs_estadisticas_emergencias_mapping_v1';

// Instancia única de Intl.DateTimeFormat para el fallback de fechas con zona horaria
const SV_DATE_PARTS_DTF = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/El_Salvador',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function loadFieldMappingOverrides(): FieldMappingOverrides {
  try {
    const raw = localStorage.getItem(FIELD_MAPPING_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveFieldMappingOverrides(overrides: FieldMappingOverrides): void {
  try {
    const clean: FieldMappingOverrides = {};
    for (const [k, v] of Object.entries(overrides || {})) {
      if (typeof v === 'string' && v.trim() !== '') {
        clean[k as CanonicalFieldRole] = v.trim();
      }
    }
    localStorage.setItem(FIELD_MAPPING_STORAGE_KEY, JSON.stringify(clean));
  } catch {}
}

export function formatRawFieldLabel(key: string): string {
  const cleaned = String(key || '').trim();
  const knownLabels: Record<string, string> = {
    'FECHA DE SALIDA': 'Fecha de Salida',
    NOMBRE: 'Paciente / Nombre',
    EDAD: 'Edad',
    GENERO: 'Género',
    'DISTRITO/DEPTO': 'Depto / Distrito',
    'TIPO DE EMERGENCIA': 'Tipo de Emergencia',
    SECCIONAL: 'Seccional',
    EQUIPO: 'Equipo / Unidad',
  };
  if (knownLabels[cleaned]) return knownLabels[cleaned];
  return (
    cleaned
      .replace(/^(cat|tbl|emg|emer|srv|inc|reg)_?/i, '')
      .replace(/_id$/i, '')
      .replace(/[._-]+/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .trim()
      .replace(/\b\w/g, (ch) => ch.toUpperCase()) || key
  );
}

export function formatGeneroLabel(g: string): string {
  const u = String(g || '').trim().toUpperCase();
  if (u === 'HOMBRE' || u === 'M' || u === 'MASCULINO') return 'Hombre';
  if (u === 'MUJER' || u === 'F' || u === 'FEMENINO') return 'Mujer';
  if (u === 'ND' || u === '' || u === 'N/D') return 'No definido (ND)';
  return g;
}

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
    headers['X-Supabase-Auth'] = `Bearer ${token}`;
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
      if (
        trimmed.startsWith('<!DOCTYPE') ||
        trimmed.startsWith('<html') ||
        trimmed.startsWith('<HTML')
      ) {
        continue;
      }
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
  rawTopKeys?: string[];
  rawStructureHint?: string;
  hadPrefixNoise?: boolean;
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
  mappingOverrides?: FieldMappingOverrides;
}): Promise<{
  rawRecords: Record<string, any>[];
  records: NormalizedEmergencia[];
  rawKeys: string[];
  schema: ApiSchemaSummary;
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
  const overrides = options?.mappingOverrides ?? loadFieldMappingOverrides();
  const { records, rawKeys, schema } = normalizeEmergenciasDataset(rawList, overrides);

  return {
    rawRecords: rawList,
    records,
    rawKeys,
    schema,
    meta: json.meta as EmergenciasFetchMeta,
  };
}

// --- Caché compartido en cliente para widgets independientes del Dashboard ---
interface WidgetDatasetCacheEntry {
  fetchedAtMs: number;
  records: NormalizedEmergencia[];
  rawKeys: string[];
  meta: EmergenciasFetchMeta;
}

let widgetDatasetCache: WidgetDatasetCacheEntry | null = null;
let widgetInFlightPromise: Promise<WidgetDatasetCacheEntry> | null = null;

export async function fetchEmergenciasDatosForWidget(options?: {
  refresh?: boolean;
  maxAgeMs?: number;
}): Promise<WidgetDatasetCacheEntry> {
  const maxAgeMs = options?.maxAgeMs ?? 60_000;
  const now = Date.now();

  if (
    !options?.refresh &&
    widgetDatasetCache &&
    now - widgetDatasetCache.fetchedAtMs < maxAgeMs
  ) {
    return widgetDatasetCache;
  }

  if (widgetInFlightPromise) {
    return widgetInFlightPromise;
  }

  const run = (async (): Promise<WidgetDatasetCacheEntry> => {
    const qs = new URLSearchParams();
    qs.set('mode', 'dashboard_widget');
    if (options?.refresh) qs.set('refresh', '1');

    const { ok, status, json } = await requestEmergenciasProxy('datos', 'GET', { query: qs });
    if (!ok) {
      const err: any = new Error(json?.error || `Error consultando emergencias (${status})`);
      err.code = json?.code;
      err.status = status;
      throw err;
    }

    const rawList: Record<string, any>[] = Array.isArray(json.records) ? json.records : [];
    const overrides = loadFieldMappingOverrides();
    const { records, rawKeys } = normalizeEmergenciasDataset(rawList, overrides);

    const entry: WidgetDatasetCacheEntry = {
      fetchedAtMs: Date.now(),
      records,
      rawKeys,
      meta: json.meta as EmergenciasFetchMeta,
    };
    widgetDatasetCache = entry;
    return entry;
  })();

  widgetInFlightPromise = run;
  try {
    return await run;
  } finally {
    if (widgetInFlightPromise === run) {
      widgetInFlightPromise = null;
    }
  }
}

export interface ExtraApiFieldSummary {
  key: string;
  label: string;
  nonEmptyCount: number;
  coveragePct: number;
  uniqueCount: number;
  isNumeric: boolean;
  numericSum?: number;
  numericAvg?: number;
  topValues: Array<{ label: string; count: number; percentage: number }>;
}

export function summarizeExtraApiField(
  records: NormalizedEmergencia[],
  rawKey: string,
  topN = 6
): ExtraApiFieldSummary {
  const counts = new Map<string, number>();
  let nonEmpty = 0;
  let numCount = 0;
  let numSum = 0;

  for (const r of records) {
    const val = r.raw?.[rawKey];
    if (val === undefined || val === null) continue;
    const str = (typeof val === 'object' ? JSON.stringify(val) : String(val)).trim();
    if (!str || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') continue;
    nonEmpty++;
    counts.set(str, (counts.get(str) || 0) + 1);
    if (/^-?\d+(?:\.\d+)?$/.test(str)) {
      const n = Number(str);
      if (Number.isFinite(n)) {
        numCount++;
        numSum += n;
      }
    }
  }

  const isNumeric = nonEmpty > 0 && numCount / nonEmpty >= 0.85;
  const topValues = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(([label, count]) => ({
      label,
      count,
      percentage: nonEmpty > 0 ? (count / nonEmpty) * 100 : 0,
    }));

  return {
    key: rawKey,
    label: formatRawFieldLabel(rawKey),
    nonEmptyCount: nonEmpty,
    coveragePct: records.length > 0 ? (nonEmpty / records.length) * 100 : 0,
    uniqueCount: counts.size,
    isNumeric,
    numericSum: isNumeric ? numSum : undefined,
    numericAvg: isNumeric && numCount > 0 ? numSum / numCount : undefined,
    topValues,
  };
}

// --- Motor de normalización optimizado para la API real de Cruz Verde (30,000+ filas) ---
function normalizeKeyName(k: string): string {
  return k
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function cleanSpaces(str: string): string {
  return str.replace(/\s+/g, ' ').trim();
}

function getRawCellValue(raw: Record<string, any>, rawKey: string): any {
  if (!raw || !rawKey) return undefined;
  if (Object.prototype.hasOwnProperty.call(raw, rawKey)) {
    const val = raw[rawKey];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return val.nombre ?? val.name ?? val.titulo ?? val.descripcion ?? val.label ?? val.valor ?? JSON.stringify(val);
    }
    return val;
  }
  return undefined;
}

function buildKeyLookup(raw: Record<string, any>): Map<string, any> {
  const map = new Map<string, any>();
  for (const [k, v] of Object.entries(raw || {})) {
    const nk = normalizeKeyName(k);
    if (!map.has(nk)) {
      map.set(nk, v);
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const nestedName = v.nombre ?? v.name ?? v.titulo ?? v.descripcion ?? v.label ?? v.valor;
      if (nestedName !== undefined && nestedName !== null) {
        map.set(nk, nestedName);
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

function pickNumberOrNull(lookup: Map<string, any>, candidates: string[]): number | null {
  for (const cand of candidates) {
    const val = lookup.get(cand);
    if (val !== undefined && val !== null && val !== '') {
      const num = Number(val);
      if (!Number.isNaN(num) && Number.isFinite(num)) {
        return num;
      }
    }
  }
  return null;
}

const FAST_MYSQL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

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

  // Ruta rápida O(1) para formato oficial MySQL "YYYY-MM-DD HH:mm:ss" (hora local El Salvador)
  if (!timeStr && typeof rawDateVal === 'string') {
    const fast = FAST_MYSQL_DATETIME_RE.exec(dateStr);
    if (fast) {
      const yyyy = parseInt(fast[1], 10);
      const mm = parseInt(fast[2], 10);
      const dd = parseInt(fast[3], 10);
      const hasTime = fast[4] !== undefined && fast[5] !== undefined;
      const hh = hasTime ? parseInt(fast[4], 10) : null;
      const mi = hasTime ? parseInt(fast[5], 10) : null;
      const ss = fast[6] !== undefined ? parseInt(fast[6], 10) : 0;

      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
        const fechaISO = `${fast[1]}-${fast[2]}-${fast[3]}`;
        const hora24 = hasTime ? `${fast[4]}:${fast[5]}` : '';
        // El Salvador es UTC-06:00 fijo sin DST -> timestamp UTC exacto
        const utcMs = Date.UTC(yyyy, mm - 1, dd, (hh ?? 12) + 6, mi ?? 0, ss);
        const date = new Date(utcMs);
        const diaSemana = new Date(Date.UTC(yyyy, mm - 1, dd, 12, 0, 0)).getUTCDay();
        return {
          date,
          fechaISO,
          hora24,
          horaNum: hh,
          minutoNum: mi,
          minutosDelDia: hh !== null && mi !== null ? hh * 60 + mi : null,
          anio: yyyy,
          mes: mm,
          diaSemana,
        };
      }
    }
  }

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

  const parts = SV_DATE_PARTS_DTF.formatToParts(d);
  const pMap: Record<string, string> = {};
  for (const p of parts) pMap[p.type] = p.value;

  const yyyy = parseInt(pMap.year || String(d.getFullYear()), 10);
  const mm = parseInt(pMap.month || String(d.getMonth() + 1), 10);
  const dd = parseInt(pMap.day || String(d.getDate()), 10);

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

  const diaSemana = new Date(Date.UTC(yyyy, mm - 1, dd, 12, 0, 0)).getUTCDay();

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

/**
 * Parsea el formato oficial de la API de Cruz Verde: "DEPARTAMENTO - DISTRITO *"
 * Ej. "LA PAZ - ZACATECOLUCA *" -> { departamento: "LA PAZ", distrito: "ZACATECOLUCA", esCabecera: true }
 */
export function parseDistritoDepto(rawCombined: string): {
  departamento: string;
  distrito: string;
  esCabecera: boolean;
  formatted: string;
} {
  const cleaned = cleanSpaces(String(rawCombined || ''));
  if (!cleaned) {
    return { departamento: '', distrito: '', esCabecera: false, formatted: '' };
  }
  const dashIdx = cleaned.indexOf(' - ');
  if (dashIdx > 0) {
    const dep = cleaned.slice(0, dashIdx).trim();
    const rightRaw = cleaned.slice(dashIdx + 3).trim();
    const esCabecera = rightRaw.endsWith('*');
    const dist = rightRaw.replace(/\*+$/, '').trim();
    return {
      departamento: dep,
      distrito: dist,
      esCabecera,
      formatted: dist ? `${dep} — ${dist}` : dep,
    };
  }
  return {
    departamento: cleaned.replace(/\*+$/, '').trim(),
    distrito: '',
    esCabecera: cleaned.endsWith('*'),
    formatted: cleaned.replace(/\*+$/, '').trim(),
  };
}

/**
 * Clasifica la edad en grupos etarios estándar de salud y respuesta prehospitalaria.
 * Filtra datos atípicos de digitación (< 0 o > 120 años) para no sesgar promedios.
 */
export function parseEdadInfo(rawEdad: unknown): {
  edadRaw: string;
  edadNum: number | null;
  grupoEtario: string;
} {
  const rawStr = rawEdad !== undefined && rawEdad !== null ? String(rawEdad).trim() : '';
  if (!rawStr) {
    return { edadRaw: '', edadNum: null, grupoEtario: 'No especificado' };
  }
  const numMatch = /^-?\d+$/.exec(rawStr);
  if (!numMatch) {
    return { edadRaw: rawStr, edadNum: null, grupoEtario: 'No especificado' };
  }
  const n = parseInt(rawStr, 10);
  if (!Number.isFinite(n) || n < 0 || n > 120) {
    return { edadRaw: rawStr, edadNum: null, grupoEtario: 'No especificado' };
  }
  let grupoEtario = 'No especificado';
  if (n <= 11) grupoEtario = '0–11 años Niñez';
  else if (n <= 17) grupoEtario = '12–17 años Adolescencia';
  else if (n <= 35) grupoEtario = '18–35 años Adulto joven';
  else if (n <= 59) grupoEtario = '36–59 años Adulto';
  else grupoEtario = '60 años o más Adulto mayor';

  return { edadRaw: rawStr, edadNum: n, grupoEtario };
}

/**
 * Agrupa los 51 tipos de emergencia oficiales de Cruz Verde en categorías operativas ejecutivas.
 */
export function classifyCategoriaOperativa(tipoRaw: string): string {
  const t = cleanSpaces(tipoRaw).toUpperCase();
  if (!t || t === 'SIN CLASIFICAR') return 'Otras Emergencias';
  if (t.includes('FALSA ALARMA')) return 'Falsa Alarma';
  if (t.includes('FALLECIDO') || t.includes('CADAVER') || t.includes('SUB-ACUATICA')) {
    return 'Fallecidos y Recuperación';
  }
  if (
    t.includes('TRANSITO') ||
    t.includes('ATROPELLADO') ||
    t.includes('RESCATE VEHICULAR')
  ) {
    return 'Accidentes de Tránsito';
  }
  if (
    t.includes('EMERGENCIA MEDICA') ||
    t.includes('GINECOBSTETRICO') ||
    t.includes('INTOXICADO') ||
    t.includes('QUEMADURA') ||
    t.includes('MORDEDURA')
  ) {
    return 'Emergencia Médica';
  }
  if (
    t.includes('CAIDA') ||
    t.includes('HERIDA') ||
    t.includes('VAPULEADO') ||
    t.includes('SOTERRADO')
  ) {
    return 'Trauma y Lesiones';
  }
  if (
    t.includes('AMBULANCIA') ||
    t.includes('SERVICIO SOCIAL') ||
    t.includes('DILIGENCIAS')
  ) {
    return 'Ambulancia y Servicio Social';
  }
  if (
    t.includes('INCENDIO') ||
    t.includes('RESCATE') ||
    t.includes('DESLAVE') ||
    t.includes('MONITOREO') ||
    t.includes('EVACUACION') ||
    t.includes('EXTRAVIADO') ||
    t.includes('ARBOL') ||
    t.includes('ACCIDENTE AEREO')
  ) {
    return 'Rescate, Incendios y Riesgos';
  }
  return 'Otras Emergencias';
}

export function classifyCondicionAtencion(
  tipoRaw: string,
  explicitFallecidos: number | null
): CondicionAtencion {
  const t = cleanSpaces(tipoRaw).toUpperCase();
  if (
    (explicitFallecidos !== null && explicitFallecidos > 0) ||
    t.includes('FALLECIDO') ||
    t.includes('CADAVER')
  ) {
    return 'Fallecido / Recuperación';
  }
  if (t.includes('FALSA ALARMA')) {
    return 'Falsa alarma';
  }
  if (t.includes('NO ATENDIDO')) {
    return 'No atendido';
  }
  return 'Atención efectiva';
}

function isDateLikeString(val: string): boolean {
  const s = val.trim();
  if (!s) return false;
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s]\d{1,2}:\d{2}(?::\d{2})?)?/.test(s)) return true;
  if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?/.test(s)) return true;
  return false;
}

function isTimeOnlyString(val: string): boolean {
  const s = val.trim();
  return /^\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm|a\.?\s*m\.?|p\.?\s*m\.?))?$/i.test(s);
}

function findBestKeyByName(
  rawKeys: string[],
  exactNormalized: string[],
  substringPatterns: RegExp[]
): string | undefined {
  const normToOrig = new Map<string, string>();
  for (const k of rawKeys) {
    const nk = normalizeKeyName(k);
    if (!normToOrig.has(nk)) normToOrig.set(nk, k);
  }
  for (const cand of exactNormalized) {
    if (normToOrig.has(cand)) return normToOrig.get(cand);
  }
  for (const re of substringPatterns) {
    for (const [nk, orig] of normToOrig.entries()) {
      if (re.test(nk)) return orig;
    }
  }
  return undefined;
}

export function inferApiSchema(
  rawList: Record<string, any>[],
  overrides: FieldMappingOverrides = {}
): ApiSchemaSummary {
  const rawKeysSet = new Set<string>();

  // Construir muestra estratificada (primeros 250 + centro 100 + últimos 150) para detectar
  // columnas nuevas aunque solo vengan en registros recientes o históricos.
  const sampleIndices: number[] = [];
  const seenIdx = new Set<number>();
  const addIdx = (i: number) => {
    if (i >= 0 && i < rawList.length && !seenIdx.has(i)) {
      seenIdx.add(i);
      sampleIndices.push(i);
    }
  };
  const headEnd = Math.min(rawList.length, 250);
  for (let i = 0; i < headEnd; i++) addIdx(i);
  if (rawList.length > 350) {
    const midStart = Math.floor(rawList.length / 2) - 50;
    for (let i = midStart; i < midStart + 100; i++) addIdx(i);
  }
  if (rawList.length > 250) {
    const tailStart = Math.max(headEnd, rawList.length - 150);
    for (let i = tailStart; i < rawList.length; i++) addIdx(i);
  }

  for (const idx of sampleIndices) {
    const row = rawList[idx];
    if (row && typeof row === 'object' && !Array.isArray(row)) {
      for (const k of Object.keys(row)) rawKeysSet.add(k);
    }
  }
  const rawKeys = Array.from(rawKeysSet);
  const sampleSize = sampleIndices.length;

  const profiles: DetectedFieldProfile[] = rawKeys.map((key) => {
    let nonEmpty = 0;
    let isoDateTimeHits = 0;
    let isoDateOnlyHits = 0;
    let dmyDateTimeHits = 0;
    let dmyDateOnlyHits = 0;
    let timeHits = 0;
    let intHits = 0;
    let decimalHits = 0;
    let boolHits = 0;
    let geoCompositeHits = 0;
    let emailHits = 0;
    let urlHits = 0;
    let totalLen = 0;
    const uniques = new Set<string>();
    const samples: string[] = [];

    for (const idx of sampleIndices) {
      const val = getRawCellValue(rawList[idx], key);
      if (val === undefined || val === null) continue;
      if (typeof val === 'boolean') {
        nonEmpty++;
        boolHits++;
        const s = val ? 'true' : 'false';
        uniques.add(s);
        if (samples.length < 3 && !samples.includes(s)) samples.push(s);
        continue;
      }
      const str = String(val).trim();
      if (!str || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') continue;
      nonEmpty++;
      uniques.add(str);
      totalLen += str.length;
      if (samples.length < 3 && !samples.includes(str)) {
        samples.push(str.slice(0, 48));
      }

      if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}[T\s]\d{1,2}:\d{2}(?::\d{2})?/.test(str)) {
        isoDateTimeHits++;
      } else if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(str)) {
        isoDateOnlyHits++;
      } else if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?/.test(str)) {
        dmyDateTimeHits++;
      } else if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(str)) {
        dmyDateOnlyHits++;
      } else if (isTimeOnlyString(str)) {
        timeHits++;
      } else if (/^(?:true|false|si|sí|no|s|n)$/i.test(str)) {
        boolHits++;
      } else if (/^-?\d+$/.test(str)) {
        intHits++;
      } else if (/^-?\d+\.\d+$/.test(str)) {
        decimalHits++;
      } else if (/^[A-ZÁÉÍÓÚÑ\s]{3,}\s+-\s+[A-ZÁÉÍÓÚÑ0-9\s.*]+$/i.test(str)) {
        geoCompositeHits++;
      } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str)) {
        emailHits++;
      } else if (/^https?:\/\//i.test(str)) {
        urlHits++;
      }
    }

    const nk = normalizeKeyName(key);
    const dateHits = isoDateTimeHits + isoDateOnlyHits + dmyDateTimeHits + dmyDateOnlyHits;
    const numHits = intHits + decimalHits;
    const coveragePct = sampleSize > 0 ? Math.round((nonEmpty / sampleSize) * 100) : 0;

    let inferredKind: DetectedFieldProfile['inferredKind'] = 'text';
    let dataTypeLabel = 'Texto';
    let detectedFormat = nonEmpty === 0 ? 'Sin datos en muestra' : 'Texto libre';

    if (nonEmpty > 0) {
      if (dateHits / nonEmpty >= 0.6) {
        inferredKind = 'date';
        if (isoDateTimeHits >= isoDateOnlyHits && isoDateTimeHits >= dmyDateTimeHits) {
          dataTypeLabel = 'Fecha y hora';
          detectedFormat = 'YYYY-MM-DD HH:mm:ss';
        } else if (isoDateOnlyHits >= dmyDateOnlyHits && isoDateOnlyHits >= dmyDateTimeHits) {
          dataTypeLabel = 'Fecha';
          detectedFormat = 'YYYY-MM-DD';
        } else if (dmyDateTimeHits >= dmyDateOnlyHits) {
          dataTypeLabel = 'Fecha y hora';
          detectedFormat = 'DD/MM/YYYY HH:mm';
        } else {
          dataTypeLabel = 'Fecha';
          detectedFormat = 'DD/MM/YYYY';
        }
      } else if (timeHits / nonEmpty >= 0.6) {
        inferredKind = 'time';
        dataTypeLabel = 'Hora';
        detectedFormat = samples.some((s) => /am|pm/i.test(s)) ? 'hh:mm AM/PM' : 'HH:mm:ss';
      } else if (/(^id$|_id$|^cod|correlativo|folio|^num_?emerg)/.test(nk)) {
        inferredKind = 'id';
        dataTypeLabel = 'Identificador';
        detectedFormat = numHits / nonEmpty >= 0.8 ? 'Numérico único' : 'Alfanumérico';
      } else if (boolHits / nonEmpty >= 0.8 && uniques.size <= 3) {
        inferredKind = 'boolean';
        dataTypeLabel = 'Booleano';
        detectedFormat = 'Sí / No · true / false';
      } else if (numHits / nonEmpty >= 0.8) {
        inferredKind = 'number';
        if (decimalHits > 0) {
          dataTypeLabel = 'Número decimal';
          detectedFormat = 'Decimal (0.00)';
        } else {
          dataTypeLabel = 'Número entero';
          detectedFormat = 'Entero (0–9)';
        }
      } else if (geoCompositeHits / nonEmpty >= 0.5) {
        inferredKind = 'category';
        dataTypeLabel = 'Ubicación compuesta';
        detectedFormat = 'DEPARTAMENTO - DISTRITO';
      } else if (emailHits / nonEmpty >= 0.7) {
        inferredKind = 'text';
        dataTypeLabel = 'Correo electrónico';
        detectedFormat = 'usuario@dominio';
      } else if (urlHits / nonEmpty >= 0.7) {
        inferredKind = 'text';
        dataTypeLabel = 'Enlace URL';
        detectedFormat = 'https://...';
      } else if (uniques.size <= Math.max(30, nonEmpty * 0.45) && totalLen / nonEmpty <= 65) {
        inferredKind = 'category';
        dataTypeLabel = 'Categoría / Catálogo';
        detectedFormat = `Catálogo (${uniques.size} únicos)`;
      } else {
        inferredKind = 'text';
        dataTypeLabel = 'Texto libre';
        detectedFormat = `Cadena (prom. ${Math.round(totalLen / nonEmpty)} car.)`;
      }
    }

    return {
      key,
      label: formatRawFieldLabel(key),
      sampleValues: samples,
      nonEmptyCount: nonEmpty,
      sampleSize,
      coveragePct,
      uniqueCount: uniques.size,
      inferredKind,
      dataTypeLabel,
      detectedFormat,
    };
  });

  const detected: Partial<Record<CanonicalFieldRole, string>> = {};
  const used = new Set<string>();
  const assign = (role: CanonicalFieldRole, key?: string) => {
    if (key && rawKeysSet.has(key)) {
      detected[role] = key;
      used.add(key);
    }
  };

  assign(
    'id',
    findBestKeyByName(
      rawKeys,
      ['id', 'emergencia_id', 'id_emergencia', 'catemergencia_id', 'registro_id', 'codigo', 'correlativo', 'folio', 'numero', 'num_emergencia', 'uuid'],
      [/^id_?emerg/, /emergencia_?id$/, /correlativo|folio/]
    )
  );
  assign(
    'fecha',
    findBestKeyByName(
      rawKeys,
      [
        'fecha_de_salida', 'fecha_salida', 'fecha_hora', 'fechahora', 'fecha_emergencia',
        'fecha_incidente', 'fecha_atencion', 'fecha_despacho', 'fecha_registro', 'fecha_servicio',
        'fecha_reporte', 'fecha_ingreso', 'fecha', 'created_at', 'fec_emergencia', 'fec_registro',
        'timestamp', 'date', 'dia',
      ],
      [/fecha|fechahora|created_at|timestamp|fch_|fec_/]
    )
  );
  assign(
    'hora',
    findBestKeyByName(
      rawKeys,
      [
        'hora', 'hora_emergencia', 'hora_llamada', 'hora_atencion', 'hora_despacho',
        'hora_salida', 'hora_aviso', 'hora_registro', 'hora_llegada', 'time',
      ],
      [/^hora|hora_|_hora$/]
    )
  );
  assign(
    'tipo',
    findBestKeyByName(
      rawKeys,
      [
        'tipo_de_emergencia', 'tipo_emergencia', 'catemergencia', 'cattipoemergencia', 'cattipo',
        'tipo_incidente', 'tipo_servicio', 'tipo_evento', 'categoria_emergencia', 'categoria',
        'clasificacion', 'emergencia', 'incidente', 'tipo', 'motivo', 'naturaleza', 'evento',
        'servicio', 'nombre_emergencia', 'nombre_tipo', 'tipo_atencion',
      ],
      [/tipo_?(de_)?emerg|cat_?tipo|tipo_?incid|tipo_?serv|clasif|categ|motivo|emergencia/]
    )
  );
  assign(
    'subtipo',
    findBestKeyByName(
      rawKeys,
      ['subtipo', 'subtipo_emergencia', 'subcategoria', 'causa', 'diagnostico', 'detalle_tipo', 'motivo_detalle', 'tipo_lesion', 'lesion', 'afeccion'],
      [/subtipo|subcat|causa|diagnos|lesion/]
    )
  );
  assign(
    'seccional',
    findBestKeyByName(
      rawKeys,
      [
        'seccional', 'seccional_nombre', 'nombre_seccional', 'catseccional', 'catseccional_nombre',
        'catseccional_id', 'seccional_id', 'base', 'sede', 'delegacion', 'filial', 'estacion',
        'centro', 'seccional_atencion', 'sucursal',
      ],
      [/seccional|filial|delegacion|estacion|^base$/]
    )
  );
  assign(
    'departamento',
    findBestKeyByName(
      rawKeys,
      ['distrito_depto', 'departamento', 'depto', 'dpto', 'departamento_nombre', 'catdepartamento', 'catdepto', 'region', 'zona_geo'],
      [/distrito_?depto|depart|depto|dpto|region/]
    )
  );
  assign(
    'municipio',
    findBestKeyByName(
      rawKeys,
      ['municipio', 'catmunicipio', 'distrito', 'ciudad', 'localidad', 'municipio_nombre', 'canton'],
      [/^municip|^distrito$|ciudad|canton/]
    )
  );
  assign(
    'ubicacion',
    findBestKeyByName(
      rawKeys,
      ['ubicacion', 'direccion', 'lugar', 'referencia', 'punto_referencia', 'zona', 'colonia', 'sector', 'calle', 'km'],
      [/ubicac|direcc|lugar|referenc|colonia|sector/]
    )
  );
  assign(
    'estado',
    findBestKeyByName(
      rawKeys,
      ['estado', 'status', 'estatus', 'estado_emergencia', 'condicion', 'resultado', 'resolucion', 'situacion', 'catestado', 'activo'],
      [/estado|status|estatus|condic|result|resoluc/]
    )
  );
  assign(
    'unidad',
    findBestKeyByName(
      rawKeys,
      ['equipo', 'unidad', 'ambulancia', 'vehiculo', 'unidad_asignada', 'movil', 'placa', 'recurso', 'catunidad', 'unidad_id'],
      [/equipo|unidad|ambulanc|vehic|movil|placa/]
    )
  );
  assign(
    'nombre',
    findBestKeyByName(
      rawKeys,
      ['nombre', 'paciente', 'nombre_paciente', 'persona', 'nombre_completo', 'afectado'],
      [/^nombre$|nombre_?pac|paciente_?nom/]
    )
  );
  assign(
    'edad',
    findBestKeyByName(
      rawKeys,
      ['edad', 'edad_paciente', 'anios', 'age'],
      [/^edad$|edad_/]
    )
  );
  assign(
    'genero',
    findBestKeyByName(
      rawKeys,
      ['genero', 'sexo', 'gender'],
      [/genero|sexo/]
    )
  );
  assign(
    'pacientes',
    findBestKeyByName(
      rawKeys,
      ['pacientes', 'personas_atendidas', 'atendidos', 'cantidad_pacientes', 'total_pacientes', 'lesionados', 'heridos', 'victimas', 'num_pacientes'],
      [/pacient|atendid|lesionad|herid|victim/]
    )
  );
  assign(
    'trasladados',
    findBestKeyByName(
      rawKeys,
      ['trasladados', 'cantidad_trasladados', 'traslados', 'total_trasladados', 'hospitalizados', 'referidos'],
      [/traslad|hospital|referid/]
    )
  );
  assign(
    'fallecidos',
    findBestKeyByName(
      rawKeys,
      ['fallecidos', 'cantidad_fallecidos', 'decesos', 'muertos', 'total_fallecidos', 'occisos'],
      [/fallecid|deceso|muert|occiso/]
    )
  );
  assign(
    'descripcion',
    findBestKeyByName(
      rawKeys,
      ['descripcion', 'observaciones', 'observacion', 'detalle', 'notas', 'resumen', 'informe', 'comentario', 'relato', 'narrativa'],
      [/descrip|observac|detalle|nota|resumen|informe|coment/]
    )
  );

  // Respaldo inteligente por contenido si algún campo clave no coincidió por nombre
  if (!detected.fecha) {
    const dateProfile = profiles.find((p) => p.inferredKind === 'date' && p.nonEmptyCount > 0);
    if (dateProfile) assign('fecha', dateProfile.key);
  }
  if (!detected.hora) {
    const timeProfile = profiles.find((p) => p.inferredKind === 'time' && p.nonEmptyCount > 0 && !used.has(p.key));
    if (timeProfile) assign('hora', timeProfile.key);
  }
  if (!detected.tipo) {
    const catProfile = profiles.find((p) => p.inferredKind === 'category' && p.nonEmptyCount > 0 && !used.has(p.key));
    if (catProfile) assign('tipo', catProfile.key);
  }
  if (!detected.seccional) {
    const catProfile = profiles.find((p) => p.inferredKind === 'category' && p.nonEmptyCount > 0 && !used.has(p.key));
    if (catProfile) assign('seccional', catProfile.key);
  }

  const effective: Partial<Record<CanonicalFieldRole, string>> = { ...detected };
  for (const [role, customKey] of Object.entries(overrides || {})) {
    if (typeof customKey === 'string' && customKey && rawKeysSet.has(customKey)) {
      effective[role as CanonicalFieldRole] = customKey;
    }
  }

  const primaryRoles: CanonicalFieldRole[] = ['fecha', 'tipo', 'seccional', 'departamento'];
  const unmappedPrimary = primaryRoles.filter((r) => !effective[r]);
  const hasStandardMatches = Boolean(effective.fecha || effective.tipo || effective.seccional);

  return {
    rawKeys,
    profiles,
    detectedMapping: detected,
    effectiveMapping: effective,
    hasStandardMatches,
    unmappedPrimary,
  };
}

export function normalizeEmergenciaRecord(
  raw: Record<string, any>,
  index: number,
  effectiveMapping?: Partial<Record<CanonicalFieldRole, string>>
): NormalizedEmergencia {
  const mappedVal = (role: CanonicalFieldRole): any => {
    const key = effectiveMapping?.[role];
    return key ? getRawCellValue(raw, key) : undefined;
  };

  const mappedString = (role: CanonicalFieldRole): string => {
    const v = mappedVal(role);
    if (v === undefined || v === null) return '';
    const s = String(v).trim();
    return s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined' ? s : '';
  };

  const mappedNumber = (role: CanonicalFieldRole): number | null => {
    const v = mappedVal(role);
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  // Solo construir lookup normalizado si faltan roles principales en effectiveMapping (evita overhead en 30k filas)
  let _lookup: Map<string, any> | null = null;
  const getLookup = () => {
    if (!_lookup) _lookup = buildKeyLookup(raw || {});
    return _lookup;
  };

  const id =
    mappedString('id') ||
    (effectiveMapping?.id
      ? `REG-${index + 1}`
      : pickString(getLookup(), ['id', 'emergencia_id', 'id_emergencia', 'codigo', 'folio'], `REG-${index + 1}`));

  const rawDateVal =
    mappedVal('fecha') ??
    (effectiveMapping?.fecha
      ? null
      : getLookup().get('fecha_de_salida') ??
        getLookup().get('fecha_hora') ??
        getLookup().get('fecha') ??
        null);

  const rawTimeVal =
    mappedVal('hora') ??
    (effectiveMapping?.hora ? null : getLookup().get('hora') ?? null);

  const dt = parseFlexibleDateAndTime(rawDateVal, rawTimeVal);

  const tipoRaw =
    mappedString('tipo') ||
    (effectiveMapping?.tipo
      ? ''
      : pickString(getLookup(), ['tipo_de_emergencia', 'tipo_emergencia', 'tipo', 'emergencia'], ''));
  const tipo = cleanSpaces(tipoRaw) || 'Sin clasificar';

  const subtipo = cleanSpaces(mappedString('subtipo'));

  const seccionalRaw =
    mappedString('seccional') ||
    (effectiveMapping?.seccional ? '' : pickString(getLookup(), ['seccional', 'base', 'sede'], ''));
  const seccional = cleanSpaces(seccionalRaw) || 'Sin seccional';

  // Parsing exacto de "DEPARTAMENTO - DISTRITO *"
  const rawDeptoField =
    mappedString('departamento') ||
    (effectiveMapping?.departamento
      ? ''
      : pickString(getLookup(), ['distrito_depto', 'departamento', 'depto'], ''));
  const rawMuniField = mappedString('municipio');

  let departamento = 'Sin departamento';
  let distrito = '';
  let esCabecera = false;
  let distritoDepto = '';

  if (rawDeptoField.includes(' - ')) {
    const parsedGeo = parseDistritoDepto(rawDeptoField);
    departamento = parsedGeo.departamento || 'Sin departamento';
    distrito = rawMuniField ? cleanSpaces(rawMuniField).replace(/\*+$/, '').trim() : parsedGeo.distrito;
    esCabecera = parsedGeo.esCabecera;
    distritoDepto = parsedGeo.formatted;
  } else {
    departamento = cleanSpaces(rawDeptoField).replace(/\*+$/, '').trim() || 'Sin departamento';
    distrito = cleanSpaces(rawMuniField).replace(/\*+$/, '').trim();
    esCabecera = rawDeptoField.endsWith('*') || rawMuniField.endsWith('*');
    distritoDepto = distrito ? `${departamento} — ${distrito}` : departamento;
  }

  const ubicacion = cleanSpaces(mappedString('ubicacion')) || distritoDepto || departamento;

  const equipoRaw =
    mappedString('unidad') ||
    (effectiveMapping?.unidad ? '' : pickString(getLookup(), ['equipo', 'unidad', 'ambulancia'], ''));
  const equipo = cleanSpaces(equipoRaw);

  const nombrePaciente = cleanSpaces(
    mappedString('nombre') ||
      (effectiveMapping?.nombre ? '' : pickString(getLookup(), ['nombre', 'paciente'], ''))
  );

  const rawEdadVal =
    mappedVal('edad') ??
    (effectiveMapping?.edad ? undefined : getLookup().get('edad'));
  const { edadRaw, edadNum, grupoEtario } = parseEdadInfo(rawEdadVal);

  const generoRaw =
    mappedString('genero') ||
    (effectiveMapping?.genero ? '' : pickString(getLookup(), ['genero', 'sexo'], ''));
  const generoNorm = cleanSpaces(generoRaw).toUpperCase() || 'ND';

  const explicitPacientes =
    mappedNumber('pacientes') ??
    (effectiveMapping?.pacientes ? null : pickNumberOrNull(getLookup(), ['pacientes', 'atendidos']));
  const explicitTrasladados =
    mappedNumber('trasladados') ??
    (effectiveMapping?.trasladados ? null : pickNumberOrNull(getLookup(), ['trasladados', 'traslados']));
  const explicitFallecidos =
    mappedNumber('fallecidos') ??
    (effectiveMapping?.fallecidos ? null : pickNumberOrNull(getLookup(), ['fallecidos', 'decesos']));

  const categoriaOperativa = classifyCategoriaOperativa(tipo);
  const condicionAtencion = classifyCondicionAtencion(tipo, explicitFallecidos);

  const fallecidos =
    explicitFallecidos !== null
      ? explicitFallecidos
      : condicionAtencion === 'Fallecido / Recuperación'
      ? 1
      : 0;

  // Cada fila de la API de Cruz Verde representa 1 atención/persona registrada.
  // Contamos como paciente atendido cuando es atención efectiva (no falsa alarma ni no atendido).
  const pacientes =
    explicitPacientes !== null
      ? explicitPacientes
      : condicionAtencion === 'Atención efectiva'
      ? 1
      : 0;

  const trasladados = explicitTrasladados ?? 0;

  const estado = cleanSpaces(mappedString('estado')) || condicionAtencion;
  const descripcion = cleanSpaces(mappedString('descripcion'));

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
    categoriaOperativa,
    condicionAtencion,
    subtipo,
    seccional,
    departamento,
    distrito,
    municipio: distrito,
    distritoDepto,
    esCabecera,
    ubicacion,
    estado,
    equipo,
    unidad: equipo,
    nombrePaciente,
    edadRaw,
    edadNum,
    grupoEtario,
    genero: generoNorm,
    pacientes,
    trasladados,
    fallecidos,
    descripcion,
    raw: raw || {},
  };
}

export function normalizeEmergenciasDataset(
  rawList: Record<string, any>[],
  overrides: FieldMappingOverrides = {}
): {
  records: NormalizedEmergencia[];
  rawKeys: string[];
  schema: ApiSchemaSummary;
} {
  const schema = inferApiSchema(rawList, overrides);
  const normalized = new Array<NormalizedEmergencia>(rawList.length);
  for (let i = 0; i < rawList.length; i++) {
    normalized[i] = normalizeEmergenciaRecord(rawList[i], i, schema.effectiveMapping);
  }
  normalized.sort((a, b) => {
    const ta = a.fechaDate ? a.fechaDate.getTime() : 0;
    const tb = b.fechaDate ? b.fechaDate.getTime() : 0;
    return tb - ta;
  });
  return { records: normalized, rawKeys: schema.rawKeys, schema };
}

// --- Rangos de fecha rápidos (basados en la fecha máxima de los datos o fecha SV actual) ---
export function resolveDatePresetRange(
  preset: DatePresetKey,
  referenceISO?: string
): { fechaInicio: string; fechaFin: string } {
  const todayISO = referenceISO || getElSalvadorDateString(new Date());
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
  const diaFilter = filters.diaSemana !== '' ? Number(filters.diaSemana) : null;
  const minEdad =
    filters.edadMin.trim() !== '' && Number.isFinite(Number(filters.edadMin))
      ? Number(filters.edadMin)
      : null;
  const maxEdad =
    filters.edadMax.trim() !== '' && Number.isFinite(Number(filters.edadMax))
      ? Number(filters.edadMax)
      : null;

  const hasDateBounds = Boolean(filters.fechaInicio || filters.fechaFin);

  return records.filter((rec) => {
    // Filtro combinado Fecha + Hora (24h) cuando hay fecha definida:
    // evalúa el timestamp exacto "YYYY-MM-DD HH:mm" de inicio a fin.
    if (hasDateBounds) {
      if (!rec.fechaISO) return false;
      const recTime = rec.hora24 || '00:00';
      const recStamp = `${rec.fechaISO} ${recTime}`;

      if (filters.fechaInicio) {
        const startStamp = `${filters.fechaInicio} ${filters.horaInicio || '00:00'}`;
        if (recStamp < startStamp) return false;
      }
      if (filters.fechaFin) {
        const endStamp = `${filters.fechaFin} ${filters.horaFin || '23:59'}`;
        if (recStamp > endStamp) return false;
      }
    } else if (startMin !== null || endMin !== null) {
      // Sin fechas: filtro por franja horaria diaria (soporta turnos nocturnos 18:00-05:59)
      if (rec.minutosDelDia === null) return false;
      if (startMin !== null && endMin !== null) {
        if (startMin <= endMin) {
          if (rec.minutosDelDia < startMin || rec.minutosDelDia > endMin) return false;
        } else {
          if (rec.minutosDelDia < startMin && rec.minutosDelDia > endMin) return false;
        }
      } else if (startMin !== null) {
        if (rec.minutosDelDia < startMin) return false;
      } else if (endMin !== null) {
        if (rec.minutosDelDia > endMin) return false;
      }
    }

    if (diaFilter !== null && rec.diaSemana !== diaFilter) {
      return false;
    }

    if (tiposSet && !tiposSet.has(rec.tipo)) return false;
    if (filters.categoriaOperativa && rec.categoriaOperativa !== filters.categoriaOperativa) {
      return false;
    }
    if (filters.condicionAtencion && rec.condicionAtencion !== filters.condicionAtencion) {
      return false;
    }
    if (filters.seccional && rec.seccional !== filters.seccional) return false;
    if (filters.departamento && rec.departamento !== filters.departamento) return false;
    if (filters.distrito && rec.distrito !== filters.distrito) return false;
    if (filters.equipo && rec.equipo !== filters.equipo) return false;
    if (filters.genero && rec.genero !== filters.genero) return false;
    if (filters.grupoEtario && rec.grupoEtario !== filters.grupoEtario) return false;
    if (minEdad !== null && (rec.edadNum === null || rec.edadNum < minEdad)) return false;
    if (maxEdad !== null && (rec.edadNum === null || rec.edadNum > maxEdad)) return false;
    if (filters.estado && rec.estado !== filters.estado) return false;

    if (searchLower) {
      const hay = `${rec.tipo} ${rec.seccional} ${rec.departamento} ${rec.distrito} ${rec.equipo} ${rec.nombrePaciente} ${rec.genero} ${rec.fechaISO} ${rec.hora24} ${rec.id}`.toLowerCase();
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
    case 'categoria_operativa':
      return rec.categoriaOperativa || 'Otras Emergencias';
    case 'condicion_atencion':
      return rec.condicionAtencion || 'Atención efectiva';
    case 'subtipo':
      return rec.subtipo || 'Sin subtipo';
    case 'seccional':
      return rec.seccional || 'Sin seccional';
    case 'departamento':
      return rec.departamento || 'Sin departamento';
    case 'distrito':
    case 'municipio':
      return rec.distrito ? `${rec.distrito} (${rec.departamento})` : 'Sin distrito';
    case 'equipo':
    case 'unidad':
      return rec.equipo || 'Sin equipo asignado';
    case 'genero':
      return formatGeneroLabel(rec.genero);
    case 'grupo_etario':
      return rec.grupoEtario || 'No especificado';
    case 'estado':
      return rec.estado || 'Atención efectiva';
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

  if (dimension === 'hora' || dimension === 'mes' || dimension === 'anio') {
    items.sort((a, b) => a.label.localeCompare(b.label, 'es'));
  } else if (dimension === 'dia_semana') {
    items.sort((a, b) => DIAS_SEMANA.indexOf(a.label) - DIAS_SEMANA.indexOf(b.label));
  } else if (dimension === 'grupo_etario') {
    items.sort(
      (a, b) => GRUPOS_ETARIOS_ORDEN.indexOf(a.label) - GRUPOS_ETARIOS_ORDEN.indexOf(b.label)
    );
  } else if (dimension === 'franja_horaria') {
    items.sort(
      (a, b) => FRANJAS_HORARIAS_ORDEN.indexOf(a.label) - FRANJAS_HORARIAS_ORDEN.indexOf(b.label)
    );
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
  const uniqueCols = new Set<string>();
  for (const r of records) uniqueCols.add(getDimensionValue(r, colDim));
  const hasOtherCol = uniqueCols.size > topCols.length;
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
): { granularity: 'hora' | 'dia' | 'mes'; points: Array<{ label: string; key: string; total: number; pacientes: number; fallecidos: number }> } {
  const dated = records.filter((r) => r.fechaISO);
  if (dated.length === 0) return { granularity: 'dia', points: [] };

  const uniqueDays = new Set<string>();
  for (const r of dated) uniqueDays.add(r.fechaISO);

  if (uniqueDays.size <= 2) {
    const buckets = Array.from({ length: 24 }, (_, h) => ({
      key: String(h).padStart(2, '0'),
      label: `${String(h).padStart(2, '0')}:00`,
      total: 0,
      pacientes: 0,
      fallecidos: 0,
    }));
    for (const r of dated) {
      if (r.horaNum !== null && buckets[r.horaNum]) {
        buckets[r.horaNum].total += 1;
        buckets[r.horaNum].pacientes += r.pacientes;
        buckets[r.horaNum].fallecidos += r.fallecidos;
      }
    }
    return { granularity: 'hora', points: buckets };
  }

  if (uniqueDays.size <= 95) {
    const map = new Map<string, { total: number; pacientes: number; fallecidos: number }>();
    for (const r of dated) {
      const prev = map.get(r.fechaISO) || { total: 0, pacientes: 0, fallecidos: 0 };
      prev.total += 1;
      prev.pacientes += r.pacientes;
      prev.fallecidos += r.fallecidos;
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
          fallecidos: agg.fallecidos,
        };
      });
    return { granularity: 'dia', points };
  }

  const map = new Map<string, { total: number; pacientes: number; fallecidos: number }>();
  for (const r of dated) {
    const ym = r.fechaISO.slice(0, 7);
    const prev = map.get(ym) || { total: 0, pacientes: 0, fallecidos: 0 };
    prev.total += 1;
    prev.pacientes += r.pacientes;
    prev.fallecidos += r.fallecidos;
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
        fallecidos: agg.fallecidos,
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

// --- Resumen Ejecutivo Integral (usado por Dashboard y Generador de Reporte PDF) ---
export interface ExecutiveEmergenciasSummary {
  total: number;
  atencionesEfectivas: number;
  tasaEfectividadPct: number;
  noAtendidos: number;
  falsasAlarmas: number;
  fallecidos: number;
  activeDays: number;
  avgPerDay: number;
  dateMin: string;
  dateMax: string;
  edadPromedio: number | null;
  edadValidosCount: number;
  hombreCount: number;
  mujerCount: number;
  ndGeneroCount: number;
  hombrePct: number;
  mujerPct: number;
  ndGeneroPct: number;
  seccionalesActivas: number;
  departamentosActivos: number;
  equiposActivos: number;
  topTipo: AggregatedBucket | null;
  topSeccional: AggregatedBucket | null;
  topDepartamento: AggregatedBucket | null;
  topEquipo: AggregatedBucket | null;
  peakHour: { hora: string; horaNum: number; total: number };
  peakDay: AggregatedBucket | null;
  byTipo: AggregatedBucket[];
  byCategoria: AggregatedBucket[];
  bySeccional: AggregatedBucket[];
  byDepartamento: AggregatedBucket[];
  byDistrito: AggregatedBucket[];
  byEquipo: AggregatedBucket[];
  byGenero: AggregatedBucket[];
  byGrupoEtario: AggregatedBucket[];
  byFranja: AggregatedBucket[];
  byDiaSemana: AggregatedBucket[];
  byMes: AggregatedBucket[];
  hourly: Array<{ hora: string; horaNum: number; total: number }>;
}

export function computeExecutiveSummary(
  records: NormalizedEmergencia[]
): ExecutiveEmergenciasSummary {
  const total = records.length;
  let atencionesEfectivas = 0;
  let noAtendidos = 0;
  let falsasAlarmas = 0;
  let fallecidos = 0;
  let edadSum = 0;
  let edadValidosCount = 0;
  let hombreCount = 0;
  let mujerCount = 0;
  let ndGeneroCount = 0;
  let dateMin = '';
  let dateMax = '';

  const uniqueDays = new Set<string>();
  const seccSet = new Set<string>();
  const deptoSet = new Set<string>();
  const equipoSet = new Set<string>();

  for (const r of records) {
    if (r.condicionAtencion === 'Atención efectiva') atencionesEfectivas++;
    else if (r.condicionAtencion === 'No atendido') noAtendidos++;
    else if (r.condicionAtencion === 'Falsa alarma') falsasAlarmas++;

    fallecidos += r.fallecidos;

    if (r.edadNum !== null) {
      edadSum += r.edadNum;
      edadValidosCount++;
    }

    if (r.genero === 'HOMBRE') hombreCount++;
    else if (r.genero === 'MUJER') mujerCount++;
    else ndGeneroCount++;

    if (r.fechaISO) {
      uniqueDays.add(r.fechaISO);
      if (!dateMin || r.fechaISO < dateMin) dateMin = r.fechaISO;
      if (!dateMax || r.fechaISO > dateMax) dateMax = r.fechaISO;
    }
    if (r.seccional && r.seccional !== 'Sin seccional') seccSet.add(r.seccional);
    if (r.departamento && r.departamento !== 'Sin departamento') deptoSet.add(r.departamento);
    if (r.equipo) equipoSet.add(r.equipo);
  }

  const activeDays = uniqueDays.size;
  const avgPerDay = activeDays > 0 ? total / activeDays : 0;
  const tasaEfectividadPct = total > 0 ? (atencionesEfectivas / total) * 100 : 0;
  const edadPromedio = edadValidosCount > 0 ? edadSum / edadValidosCount : null;

  const byTipo = aggregateByDimension(records, 'tipo', 'conteo', 0);
  const byCategoria = aggregateByDimension(records, 'categoria_operativa', 'conteo', 0);
  const bySeccional = aggregateByDimension(records, 'seccional', 'conteo', 0);
  const byDepartamento = aggregateByDimension(records, 'departamento', 'conteo', 0);
  const byDistrito = aggregateByDimension(records, 'distrito', 'conteo', 20);
  const byEquipo = aggregateByDimension(records, 'equipo', 'conteo', 20);
  const byGenero = aggregateByDimension(records, 'genero', 'conteo', 0);
  const byGrupoEtario = aggregateByDimension(records, 'grupo_etario', 'conteo', 0);
  const byFranja = aggregateByDimension(records, 'franja_horaria', 'conteo', 0);
  const byDiaSemana = aggregateByDimension(records, 'dia_semana', 'conteo', 0);
  const byMes = aggregateByDimension(records, 'mes', 'conteo', 0);
  const hourly = buildHourlyDistribution(records);

  let peakHour = hourly[0];
  for (const h of hourly) {
    if (h.total > peakHour.total) peakHour = h;
  }

  let peakDay: AggregatedBucket | null = null;
  for (const d of byDiaSemana) {
    if (!peakDay || d.count > peakDay.count) peakDay = d;
  }

  return {
    total,
    atencionesEfectivas,
    tasaEfectividadPct,
    noAtendidos,
    falsasAlarmas,
    fallecidos,
    activeDays,
    avgPerDay,
    dateMin,
    dateMax,
    edadPromedio,
    edadValidosCount,
    hombreCount,
    mujerCount,
    ndGeneroCount,
    hombrePct: total > 0 ? (hombreCount / total) * 100 : 0,
    mujerPct: total > 0 ? (mujerCount / total) * 100 : 0,
    ndGeneroPct: total > 0 ? (ndGeneroCount / total) * 100 : 0,
    seccionalesActivas: seccSet.size,
    departamentosActivos: deptoSet.size,
    equiposActivos: equipoSet.size,
    topTipo: byTipo[0] || null,
    topSeccional: bySeccional[0] || null,
    topDepartamento: byDepartamento[0] || null,
    topEquipo: byEquipo[0] || null,
    peakHour,
    peakDay,
    byTipo,
    byCategoria,
    bySeccional,
    byDepartamento,
    byDistrito,
    byEquipo,
    byGenero,
    byGrupoEtario,
    byFranja,
    byDiaSemana,
    byMes,
    hourly,
  };
}

export function describeActiveFilters(filters: EmergenciasFilterState): string[] {
  const parts: string[] = [];
  if (filters.fechaInicio || filters.fechaFin) {
    parts.push(`Período: ${filters.fechaInicio || 'Inicio'} a ${filters.fechaFin || 'Actualidad'}`);
  } else {
    parts.push('Período: Todos los registros disponibles');
  }
  if (filters.horaInicio || filters.horaFin) {
    parts.push(`Horario: ${filters.horaInicio || '00:00'} a ${filters.horaFin || '23:59'}`);
  }
  if (filters.diaSemana !== '') {
    const idx = Number(filters.diaSemana);
    if (DIAS_SEMANA[idx]) parts.push(`Día: ${DIAS_SEMANA[idx]}`);
  }
  if (filters.categoriaOperativa) parts.push(`Categoría: ${filters.categoriaOperativa}`);
  if (filters.condicionAtencion) parts.push(`Condición: ${filters.condicionAtencion}`);
  if (filters.tipos.length > 0) parts.push(`Tipos: ${filters.tipos.join(', ')}`);
  if (filters.seccional) parts.push(`Seccional: ${filters.seccional}`);
  if (filters.departamento) parts.push(`Departamento: ${filters.departamento}`);
  if (filters.distrito) parts.push(`Distrito: ${filters.distrito}`);
  if (filters.equipo) parts.push(`Equipo: ${filters.equipo}`);
  if (filters.genero) parts.push(`Género: ${formatGeneroLabel(filters.genero)}`);
  if (filters.grupoEtario) parts.push(`Grupo etario: ${filters.grupoEtario}`);
  if (filters.edadMin || filters.edadMax) {
    parts.push(`Edad: ${filters.edadMin || '0'} a ${filters.edadMax || '120'} años`);
  }
  if (filters.busqueda.trim()) parts.push(`Búsqueda: "${filters.busqueda.trim()}"`);
  return parts;
}

// --- Exportación a Excel y CSV ---
export function exportEmergenciasToExcel(
  records: NormalizedEmergencia[],
  extraColumns: string[] = [],
  filenamePrefix = 'estadisticas_emergencias',
  useRawOnly = false
) {
  const rows = records.map((r) => {
    if (useRawOnly && extraColumns.length > 0) {
      const rawRow: Record<string, any> = {};
      for (const col of extraColumns) {
        const val = r.raw?.[col];
        rawRow[formatRawFieldLabel(col)] =
          val !== undefined && val !== null ? (typeof val === 'object' ? JSON.stringify(val) : val) : '';
      }
      return rawRow;
    }
    const base: Record<string, any> = {
      Fecha: r.fechaISO || '-',
      Hora: r.hora24 || '-',
      'Tipo de Emergencia': r.tipo,
      'Categoría Operativa': r.categoriaOperativa,
      Condición: r.condicionAtencion,
      Seccional: r.seccional,
      Departamento: r.departamento,
      Distrito: r.distrito || '-',
      'Equipo / Unidad': r.equipo || '-',
      Género: formatGeneroLabel(r.genero),
      Edad: r.edadNum !== null ? r.edadNum : r.edadRaw || '-',
      'Grupo Etario': r.grupoEtario,
      Paciente: r.nombrePaciente || '-',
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

export function exportEmergenciasToCsv(
  records: NormalizedEmergencia[],
  rawColumns: string[] = [],
  filenamePrefix = 'estadisticas_emergencias'
) {
  const escapeCsv = (val: unknown) => {
    const s = String(val ?? '').replace(/\r?\n/g, ' ');
    return /[",;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  let lines: string[];
  if (rawColumns.length > 0) {
    lines = [
      rawColumns.map(escapeCsv).join(','),
      ...records.map((r) =>
        rawColumns
          .map((col) => {
            const val = r.raw?.[col];
            return val !== undefined && val !== null
              ? typeof val === 'object'
                ? JSON.stringify(val)
                : val
              : '';
          })
          .map(escapeCsv)
          .join(',')
      ),
    ];
  } else {
    const headers = [
      'Fecha',
      'Hora',
      'Tipo de Emergencia',
      'Categoria Operativa',
      'Condicion',
      'Seccional',
      'Departamento',
      'Distrito',
      'Equipo',
      'Genero',
      'Edad',
      'Grupo Etario',
      'Paciente',
    ];
    lines = [
      headers.join(','),
      ...records.map((r) =>
        [
          r.fechaISO,
          r.hora24,
          r.tipo,
          r.categoriaOperativa,
          r.condicionAtencion,
          r.seccional,
          r.departamento,
          r.distrito,
          r.equipo,
          formatGeneroLabel(r.genero),
          r.edadNum !== null ? r.edadNum : r.edadRaw,
          r.grupoEtario,
          r.nombrePaciente,
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];
  }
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
