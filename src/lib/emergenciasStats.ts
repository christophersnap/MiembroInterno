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
  uniqueCount: number;
  inferredKind: 'date' | 'time' | 'number' | 'category' | 'text' | 'id';
}

export interface ApiSchemaSummary {
  rawKeys: string[];
  profiles: DetectedFieldProfile[];
  detectedMapping: Partial<Record<CanonicalFieldRole, string>>;
  effectiveMapping: Partial<Record<CanonicalFieldRole, string>>;
  hasStandardMatches: boolean;
  unmappedPrimary: CanonicalFieldRole[];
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
const FIELD_MAPPING_STORAGE_KEY = 'cvs_estadisticas_emergencias_mapping_v1';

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
  return String(key || '')
    .replace(/^(cat|tbl|emg|emer|srv|inc|reg)_?/i, '')
    .replace(/_id$/i, '')
    .replace(/[._-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase()) || key;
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
    // Cabecera de respaldo por si Apache/LiteSpeed en Hostinger filtra Authorization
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

function pickStringFuzzy(
  lookup: Map<string, any>,
  exactCandidates: string[],
  substringPatterns: RegExp[],
  fallback = ''
): string {
  const exact = pickString(lookup, exactCandidates, '');
  if (exact) return exact;
  for (const re of substringPatterns) {
    for (const [k, v] of lookup.entries()) {
      if (re.test(k) && v !== undefined && v !== null) {
        const str = String(v).trim();
        if (str !== '' && str.toLowerCase() !== 'null' && str.toLowerCase() !== 'undefined') {
          return str;
        }
      }
    }
  }
  return fallback;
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
  const sampleLimit = Math.min(rawList.length, 150);

  for (let i = 0; i < rawList.length; i++) {
    const row = rawList[i];
    if (row && typeof row === 'object' && !Array.isArray(row)) {
      for (const k of Object.keys(row)) rawKeysSet.add(k);
    }
  }
  const rawKeys = Array.from(rawKeysSet);

  const profiles: DetectedFieldProfile[] = rawKeys.map((key) => {
    let nonEmpty = 0;
    let dateHits = 0;
    let timeHits = 0;
    let numHits = 0;
    let totalLen = 0;
    const uniques = new Set<string>();
    const samples: string[] = [];

    for (let i = 0; i < sampleLimit; i++) {
      const val = getRawCellValue(rawList[i], key);
      if (val === undefined || val === null) continue;
      const str = String(val).trim();
      if (!str || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') continue;
      nonEmpty++;
      uniques.add(str);
      totalLen += str.length;
      if (samples.length < 3 && !samples.includes(str)) {
        samples.push(str.slice(0, 48));
      }
      if (isDateLikeString(str)) dateHits++;
      else if (isTimeOnlyString(str)) timeHits++;
      else if (/^-?\d+(?:\.\d+)?$/.test(str)) numHits++;
    }

    const nk = normalizeKeyName(key);
    let inferredKind: DetectedFieldProfile['inferredKind'] = 'text';
    if (nonEmpty > 0) {
      if (dateHits / nonEmpty >= 0.6) inferredKind = 'date';
      else if (timeHits / nonEmpty >= 0.6) inferredKind = 'time';
      else if (/(^id$|_id$|^cod|correlativo|folio|^num_?emerg)/.test(nk)) inferredKind = 'id';
      else if (numHits / nonEmpty >= 0.8) inferredKind = 'number';
      else if (uniques.size <= Math.max(25, nonEmpty * 0.45) && totalLen / nonEmpty <= 60) {
        inferredKind = 'category';
      }
    }

    return {
      key,
      label: formatRawFieldLabel(key),
      sampleValues: samples,
      nonEmptyCount: nonEmpty,
      uniqueCount: uniques.size,
      inferredKind,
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

  // 1. Detección por nombre de campo (incluye convenciones CodeIgniter / cat* de Cruz Verde)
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
        'fecha_hora', 'fechahora', 'fecha_emergencia', 'fecha_incidente', 'fecha_atencion',
        'fecha_despacho', 'fecha_registro', 'fecha_servicio', 'fecha_reporte', 'fecha_ingreso',
        'fecha', 'created_at', 'fec_emergencia', 'fec_registro', 'timestamp', 'date', 'dia',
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
        'tipo_emergencia', 'tipo_de_emergencia', 'catemergencia', 'cattipoemergencia', 'cattipo',
        'tipo_incidente', 'tipo_servicio', 'tipo_evento', 'categoria_emergencia', 'categoria',
        'clasificacion', 'emergencia', 'incidente', 'tipo', 'motivo', 'naturaleza', 'evento',
        'servicio', 'nombre_emergencia', 'nombre_tipo', 'tipo_atencion',
      ],
      [/tipo_?emerg|cat_?tipo|tipo_?incid|tipo_?serv|clasif|categ|motivo|emergencia/]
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
      ['departamento', 'depto', 'dpto', 'departamento_nombre', 'catdepartamento', 'catdepto', 'region', 'zona_geo', 'estado_geo'],
      [/depart|depto|dpto|region/]
    )
  );
  assign(
    'municipio',
    findBestKeyByName(
      rawKeys,
      ['municipio', 'catmunicipio', 'distrito', 'ciudad', 'localidad', 'municipio_nombre', 'canton'],
      [/municip|distrito|ciudad|canton/]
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
      ['unidad', 'ambulancia', 'vehiculo', 'unidad_asignada', 'movil', 'placa', 'recurso', 'equipo', 'catunidad', 'unidad_id'],
      [/unidad|ambulanc|vehic|movil|placa/]
    )
  );
  assign(
    'pacientes',
    findBestKeyByName(
      rawKeys,
      ['pacientes', 'personas_atendidas', 'atendidos', 'cantidad_pacientes', 'total_pacientes', 'lesionados', 'heridos', 'victimas', 'num_pacientes', 'personas'],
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

  // 2. Respaldo inteligente por contenido real de los datos si algún campo clave no coincidió por nombre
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
  const lookup = buildKeyLookup(raw || {});

  const mappedString = (role: CanonicalFieldRole): string => {
    const key = effectiveMapping?.[role];
    if (!key) return '';
    const v = getRawCellValue(raw, key);
    if (v === undefined || v === null) return '';
    const s = String(v).trim();
    return s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined' ? s : '';
  };

  const mappedNumber = (role: CanonicalFieldRole): number | null => {
    const key = effectiveMapping?.[role];
    if (!key) return null;
    const v = getRawCellValue(raw, key);
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const id =
    mappedString('id') ||
    pickStringFuzzy(
      lookup,
      ['id', 'emergencia_id', 'id_emergencia', 'catemergencia_id', 'codigo', 'correlativo', 'folio', 'numero', 'num_emergencia', 'uuid'],
      [/^id_?emerg/, /emergencia_?id$/, /correlativo|folio/],
      `REG-${index + 1}`
    );

  const rawDateVal =
    (effectiveMapping?.fecha ? getRawCellValue(raw, effectiveMapping.fecha) : undefined) ??
    lookup.get('fecha_hora') ??
    lookup.get('fechahora') ??
    lookup.get('fecha_emergencia') ??
    lookup.get('fecha_incidente') ??
    lookup.get('fecha_atencion') ??
    lookup.get('fecha_despacho') ??
    lookup.get('fecha_registro') ??
    lookup.get('fecha_servicio') ??
    lookup.get('fecha') ??
    lookup.get('created_at') ??
    lookup.get('timestamp') ??
    lookup.get('date') ??
    lookup.get('dia') ??
    null;

  const rawTimeVal =
    (effectiveMapping?.hora ? getRawCellValue(raw, effectiveMapping.hora) : undefined) ??
    lookup.get('hora') ??
    lookup.get('hora_emergencia') ??
    lookup.get('hora_llamada') ??
    lookup.get('hora_atencion') ??
    lookup.get('hora_despacho') ??
    lookup.get('hora_salida') ??
    lookup.get('hora_registro') ??
    lookup.get('time') ??
    null;

  const dt = parseFlexibleDateAndTime(rawDateVal, rawTimeVal);

  const tipo =
    mappedString('tipo') ||
    pickStringFuzzy(
      lookup,
      [
        'tipo_emergencia', 'tipo_de_emergencia', 'catemergencia', 'cattipoemergencia', 'cattipo',
        'tipo_incidente', 'tipo_servicio', 'tipo_evento', 'categoria_emergencia', 'categoria',
        'clasificacion', 'emergencia', 'incidente', 'tipo', 'motivo', 'naturaleza', 'evento', 'servicio',
      ],
      [/tipo_?emerg|cat_?tipo|tipo_?incid|tipo_?serv|clasif|categ|motivo/],
      'Sin clasificar'
    );

  const subtipo =
    mappedString('subtipo') ||
    pickStringFuzzy(
      lookup,
      ['subtipo', 'subtipo_emergencia', 'subcategoria', 'causa', 'diagnostico', 'detalle_tipo', 'motivo_detalle', 'tipo_lesion', 'lesion'],
      [/subtipo|subcat|causa|diagnos|lesion/],
      ''
    );

  const seccional =
    mappedString('seccional') ||
    pickStringFuzzy(
      lookup,
      [
        'seccional', 'seccional_nombre', 'nombre_seccional', 'catseccional', 'catseccional_nombre',
        'catseccional_id', 'seccional_id', 'base', 'sede', 'delegacion', 'filial', 'estacion', 'centro', 'seccional_atencion',
      ],
      [/seccional|filial|delegacion|estacion/],
      'Sin seccional'
    );

  const departamento =
    mappedString('departamento') ||
    pickStringFuzzy(
      lookup,
      ['departamento', 'depto', 'dpto', 'departamento_nombre', 'catdepartamento', 'region', 'zona_geo'],
      [/depart|depto|dpto|region/],
      'Sin departamento'
    );

  const municipio =
    mappedString('municipio') ||
    pickStringFuzzy(
      lookup,
      ['municipio', 'catmunicipio', 'distrito', 'ciudad', 'localidad', 'municipio_nombre'],
      [/municip|distrito|ciudad/],
      ''
    );

  const ubicacion =
    mappedString('ubicacion') ||
    pickStringFuzzy(
      lookup,
      ['ubicacion', 'direccion', 'lugar', 'referencia', 'punto_referencia', 'zona', 'colonia'],
      [/ubicac|direcc|lugar|referenc|colonia/],
      municipio || departamento
    );

  const estado =
    mappedString('estado') ||
    pickStringFuzzy(
      lookup,
      ['estado', 'status', 'estatus', 'estado_emergencia', 'condicion', 'resultado', 'resolucion', 'catestado'],
      [/estado|status|estatus|condic|result/],
      'Registrada'
    );

  const unidad =
    mappedString('unidad') ||
    pickStringFuzzy(
      lookup,
      ['unidad', 'ambulancia', 'vehiculo', 'unidad_asignada', 'movil', 'placa', 'recurso', 'equipo', 'catunidad'],
      [/unidad|ambulanc|vehic|movil|placa/],
      ''
    );

  const pacientes =
    mappedNumber('pacientes') ??
    pickNumber(
      lookup,
      ['pacientes', 'personas_atendidas', 'atendidos', 'cantidad_pacientes', 'total_pacientes', 'lesionados', 'heridos', 'victimas'],
      0
    );
  const trasladados =
    mappedNumber('trasladados') ??
    pickNumber(
      lookup,
      ['trasladados', 'cantidad_trasladados', 'traslados', 'total_trasladados', 'hospitalizados'],
      0
    );
  const fallecidos =
    mappedNumber('fallecidos') ??
    pickNumber(
      lookup,
      ['fallecidos', 'cantidad_fallecidos', 'decesos', 'muertos', 'total_fallecidos'],
      0
    );

  const descripcion =
    mappedString('descripcion') ||
    pickStringFuzzy(
      lookup,
      ['descripcion', 'observaciones', 'observacion', 'detalle', 'notas', 'resumen', 'informe', 'comentario'],
      [/descrip|observac|detalle|nota|resumen|informe/],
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

export function normalizeEmergenciasDataset(
  rawList: Record<string, any>[],
  overrides: FieldMappingOverrides = {}
): {
  records: NormalizedEmergencia[];
  rawKeys: string[];
  schema: ApiSchemaSummary;
} {
  const schema = inferApiSchema(rawList, overrides);
  const normalized = rawList.map((row, idx) =>
    normalizeEmergenciaRecord(row, idx, schema.effectiveMapping)
  );
  normalized.sort((a, b) => {
    const ta = a.fechaDate ? a.fechaDate.getTime() : 0;
    const tb = b.fechaDate ? b.fechaDate.getTime() : 0;
    return tb - ta;
  });
  return { records: normalized, rawKeys: schema.rawKeys, schema };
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
    lines = [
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
