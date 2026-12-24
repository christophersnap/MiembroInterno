import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import type Database from 'better-sqlite3';

export type EmergenciasAuthMode = 'auto' | 'basic' | 'bearer_login' | 'post_body';

const DEFAULT_API_URL = 'https://cruzverdesv.org/panel/api/v1/datos/emergencias';
const DEFAULT_SUPABASE_URL = 'https://jdulcedfnxfwjhfdxxsk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_Fsj872ZIHQ3AmAwwT3tD8g_1mORaBhD';
const SUPERADMIN_EMAIL = 'christopher.snap@gmail.com';

const ALLOWED_BASE_HOSTS = new Set(['cruzverdesv.org', 'www.cruzverdesv.org']);

const CONFIG_KEYS = {
  url: 'emergencias_api_url',
  user: 'emergencias_api_user',
  passEnc: 'emergencias_api_pass_enc',
  authMode: 'emergencias_api_auth_mode',
  loginUrl: 'emergencias_api_login_url',
  lastTestedAt: 'emergencias_api_last_tested_at',
  lastTestOk: 'emergencias_api_last_test_ok',
  updatedBy: 'emergencias_api_updated_by',
  updatedAt: 'emergencias_api_updated_at',
  kdfSeed: 'emergencias_api_kdf_seed',
} as const;

interface VerifiedCaller {
  userId: string;
  email: string;
  role: string;
  isAdmin: boolean;
  canView: boolean;
  canConfigure: boolean;
}

interface ResolvedApiConfig {
  url: string;
  username: string;
  password: string;
  authMode: EmergenciasAuthMode;
  loginUrl: string;
  source: 'env' | 'vault' | 'none';
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  updatedBy: string | null;
  updatedAt: string | null;
}

function getAllowedHosts(): Set<string> {
  const hosts = new Set(ALLOWED_BASE_HOSTS);
  const envUrl = (process.env.EMERGENCIAS_API_URL || '').trim();
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' && parsed.hostname) {
        hosts.add(parsed.hostname.toLowerCase());
      }
    } catch {
      // Ignore invalid env URL
    }
  }
  return hosts;
}

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().trim();
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '::1' ||
    h === '[::1]'
  ) {
    return true;
  }
  // Block raw IPv4 or IPv6 literals to prevent private/metadata SSRF
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':')) {
    return true;
  }
  return false;
}

export function validateEmergenciasUrl(rawUrl: string): { ok: boolean; url?: string; error?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: true, url: DEFAULT_API_URL };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'La URL de la API no tiene un formato válido.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Solo se permiten conexiones seguras HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'No incluyas usuario ni contraseña directamente dentro de la URL.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (isBlockedHost(host) || !getAllowedHosts().has(host)) {
    return {
      ok: false,
      error: 'El dominio permitido para esta integración es exclusivamente cruzverdesv.org.',
    };
  }
  return { ok: true, url: parsed.toString() };
}

function maskUsername(username: string): string {
  const clean = username.trim();
  if (!clean) return '';
  if (clean.includes('@')) {
    const [local, domain] = clean.split('@');
    if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
    return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
  }
  if (clean.length <= 3) return `${clean[0]}**`;
  return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
}

function getOrCreateEncryptionKey(db: Database.Database): Buffer {
  const envSecret = (process.env.EMERGENCIAS_CRED_SECRET || '').trim();
  if (envSecret) {
    return crypto.scryptSync(envSecret, 'cvs-emergencias-vault-v1', 32);
  }

  let seed = '';
  try {
    const row = db
      .prepare('SELECT valor FROM configuracion WHERE clave = ?')
      .get(CONFIG_KEYS.kdfSeed) as { valor?: string } | undefined;
    if (row?.valor && row.valor.length >= 32) {
      seed = row.valor;
    }
  } catch {
    // Fallback below
  }

  if (!seed) {
    seed = crypto.randomBytes(32).toString('hex');
    try {
      db.prepare(
        'INSERT OR REPLACE INTO configuracion (id, clave, valor) VALUES ((SELECT id FROM configuracion WHERE clave = ?), ?, ?)'
      ).run(CONFIG_KEYS.kdfSeed, CONFIG_KEYS.kdfSeed, seed);
    } catch {
      // Ephemeral in-memory fallback if DB is read-only
    }
  }

  return crypto.scryptSync(seed, 'cvs-emergencias-vault-v1', 32);
}

function encryptSecret(db: Database.Database, plaintext: string): string {
  const key = getOrCreateEncryptionKey(db);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptSecret(db: Database.Database, payload: string): string {
  if (!payload || !payload.startsWith('v1:')) return '';
  const parts = payload.split(':');
  if (parts.length !== 4) return '';
  try {
    const key = getOrCreateEncryptionKey(db);
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const ciphertext = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

function readDbConfigMap(db: Database.Database): Record<string, string> {
  const map: Record<string, string> = {};
  try {
    const rows = db
      .prepare("SELECT clave, valor FROM configuracion WHERE clave LIKE 'emergencias_api_%'")
      .all() as Array<{ clave: string; valor: string }>;
    for (const r of rows) {
      map[r.clave] = r.valor;
    }
  } catch {
    // Ignore read error
  }
  return map;
}

function normalizeAuthMode(raw: unknown): EmergenciasAuthMode {
  const v = String(raw || 'auto').trim().toLowerCase();
  if (v === 'basic' || v === 'bearer_login' || v === 'post_body' || v === 'auto') {
    return v;
  }
  return 'auto';
}

function resolveApiConfig(db: Database.Database): ResolvedApiConfig {
  const dbMap = readDbConfigMap(db);
  const envUser = (process.env.EMERGENCIAS_API_USER || '').trim();
  const envPass = (process.env.EMERGENCIAS_API_PASS || '').trim();
  const envUrl = (process.env.EMERGENCIAS_API_URL || '').trim();
  const envLoginUrl = (process.env.EMERGENCIAS_API_LOGIN_URL || '').trim();
  const envAuthMode = (process.env.EMERGENCIAS_API_AUTH_MODE || '').trim();

  if (envUser && envPass) {
    const urlCheck = validateEmergenciasUrl(envUrl || dbMap[CONFIG_KEYS.url] || DEFAULT_API_URL);
    return {
      url: urlCheck.ok ? urlCheck.url : DEFAULT_API_URL,
      username: envUser,
      password: envPass,
      authMode: normalizeAuthMode(envAuthMode || dbMap[CONFIG_KEYS.authMode] || 'auto'),
      loginUrl: envLoginUrl || dbMap[CONFIG_KEYS.loginUrl] || '',
      source: 'env',
      lastTestedAt: dbMap[CONFIG_KEYS.lastTestedAt] || null,
      lastTestOk:
        dbMap[CONFIG_KEYS.lastTestOk] === 'true'
          ? true
          : dbMap[CONFIG_KEYS.lastTestOk] === 'false'
          ? false
          : null,
      updatedBy: dbMap[CONFIG_KEYS.updatedBy] || 'Variables de entorno',
      updatedAt: dbMap[CONFIG_KEYS.updatedAt] || null,
    };
  }

  const vaultUser = (dbMap[CONFIG_KEYS.user] || '').trim();
  const vaultPass = decryptSecret(db, dbMap[CONFIG_KEYS.passEnc] || '');
  const urlCheck = validateEmergenciasUrl(dbMap[CONFIG_KEYS.url] || envUrl || DEFAULT_API_URL);

  if (vaultUser && vaultPass) {
    return {
      url: urlCheck.ok ? urlCheck.url : DEFAULT_API_URL,
      username: vaultUser,
      password: vaultPass,
      authMode: normalizeAuthMode(dbMap[CONFIG_KEYS.authMode] || envAuthMode || 'auto'),
      loginUrl: dbMap[CONFIG_KEYS.loginUrl] || envLoginUrl || '',
      source: 'vault',
      lastTestedAt: dbMap[CONFIG_KEYS.lastTestedAt] || null,
      lastTestOk:
        dbMap[CONFIG_KEYS.lastTestOk] === 'true'
          ? true
          : dbMap[CONFIG_KEYS.lastTestOk] === 'false'
          ? false
          : null,
      updatedBy: dbMap[CONFIG_KEYS.updatedBy] || null,
      updatedAt: dbMap[CONFIG_KEYS.updatedAt] || null,
    };
  }

  return {
    url: urlCheck.ok ? urlCheck.url : DEFAULT_API_URL,
    username: vaultUser,
    password: '',
    authMode: normalizeAuthMode(dbMap[CONFIG_KEYS.authMode] || 'auto'),
    loginUrl: dbMap[CONFIG_KEYS.loginUrl] || '',
    source: 'none',
    lastTestedAt: dbMap[CONFIG_KEYS.lastTestedAt] || null,
    lastTestOk: null,
    updatedBy: dbMap[CONFIG_KEYS.updatedBy] || null,
    updatedAt: dbMap[CONFIG_KEYS.updatedAt] || null,
  };
}

function upsertDbKey(db: Database.Database, clave: string, valor: string) {
  db.prepare(
    'INSERT OR REPLACE INTO configuracion (id, clave, valor) VALUES ((SELECT id FROM configuracion WHERE clave = ?), ?, ?)'
  ).run(clave, clave, valor);
}

// --- Verificación de sesión Supabase en el servidor ---
const callerVerifyCache = new Map<string, { expiresAt: number; caller: VerifiedCaller }>();

async function verifySupabaseCaller(req: Request, skipCache = false): Promise<VerifiedCaller | null> {
  const authHeader = String(
    req.headers.authorization || req.headers['x-supabase-auth'] || ''
  ).trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 20 || token.length > 8192) {
    return null;
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  if (!skipCache) {
    const cached = callerVerifyCache.get(tokenHash);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.caller;
    }
  }

  const supabaseUrl = (process.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const supabaseAnonKey = (process.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!userRes.ok) {
      return null;
    }
    const userJson: any = await userRes.json();
    const userId = String(userJson?.id || '').trim();
    const email = String(userJson?.email || '').trim().toLowerCase();
    if (!userId) return null;

    let role = 'socorrista';
    let customPerms: Record<string, any> = {};
    let rolePerms: Record<string, any> = {};

    const isSuperAdmin = email === SUPERADMIN_EMAIL;

    try {
      const urRes = await fetch(
        `${supabaseUrl}/rest/v1/user_roles?id=eq.${encodeURIComponent(userId)}&select=role,custom_permissions`,
        {
          method: 'GET',
          signal: controller.signal,
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        }
      );
      if (urRes.ok) {
        const rows: any = await urRes.json();
        if (Array.isArray(rows) && rows[0]) {
          role = String(rows[0].role || 'socorrista').trim().toLowerCase();
          if (rows[0].custom_permissions && typeof rows[0].custom_permissions === 'object') {
            customPerms = rows[0].custom_permissions;
          }
        }
      }
    } catch {
      // Continuar con rol por defecto
    }

    if (!isSuperAdmin && role) {
      try {
        const rpRes = await fetch(
          `${supabaseUrl}/rest/v1/role_permissions?role=eq.${encodeURIComponent(role)}&select=permissions`,
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              apikey: supabaseAnonKey,
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
            },
          }
        );
        if (rpRes.ok) {
          const rpRows: any = await rpRes.json();
          if (Array.isArray(rpRows) && rpRows[0]?.permissions) {
            rolePerms = rpRows[0].permissions;
          }
        }
      } catch {
        // Ignorar si falla lectura de permisos por rol
      }
    }

    const isAdmin = isSuperAdmin || role === 'admin' || role === 'superadmin';
    const defaultRoleCanView = isAdmin || role === 'director' || role === 'operador';

    const canView =
      isAdmin ||
      (typeof customPerms.view_estadisticas_emergencias === 'boolean'
        ? customPerms.view_estadisticas_emergencias
        : typeof rolePerms.view_estadisticas_emergencias === 'boolean'
        ? rolePerms.view_estadisticas_emergencias
        : defaultRoleCanView);

    const canConfigureApi =
      typeof customPerms.emergencias_config_api === 'boolean'
        ? customPerms.emergencias_config_api
        : typeof customPerms.config_estadisticas_emergencias === 'boolean'
        ? customPerms.config_estadisticas_emergencias
        : typeof rolePerms.emergencias_config_api === 'boolean'
        ? rolePerms.emergencias_config_api
        : typeof rolePerms.config_estadisticas_emergencias === 'boolean'
        ? rolePerms.config_estadisticas_emergencias
        : false;

    const canConfigure = isAdmin || canConfigureApi;

    const caller: VerifiedCaller = {
      userId,
      email,
      role: isSuperAdmin ? 'admin' : role,
      isAdmin,
      canView,
      canConfigure,
    };

    if (callerVerifyCache.size >= 250) {
      const oldestKey = callerVerifyCache.keys().next().value;
      if (oldestKey) callerVerifyCache.delete(oldestKey);
    }
    callerVerifyCache.set(tokenHash, { expiresAt: Date.now() + 60_000, caller });
    return caller;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// --- Cliente HTTP seguro con redirecciones validadas y soporte de múltiples esquemas Auth ---
interface UpstreamTokenCache {
  key: string;
  token: string;
  expiresAt: number;
}
let cachedUpstreamBearer: UpstreamTokenCache | null = null;

async function safeFetchAllowlisted(
  targetUrl: string,
  init: RequestInit,
  timeoutMs = 60_000
): Promise<globalThis.Response> {
  let currentUrl = targetUrl;
  for (let hop = 0; hop < 3; hop++) {
    const check = validateEmergenciasUrl(currentUrl);
    if (!check.ok) {
      throw new Error(check.error);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const mergedHeaders: Record<string, string> = {
        'User-Agent': 'CruzVerdeSV-Miembros/1.0',
        ...((init.headers as Record<string, string>) || {}),
      };
      const response = await fetch(check.url, {
        ...init,
        headers: mergedHeaders,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) return response;
        currentUrl = new URL(loc, check.url).toString();
        continue;
      }
      return response;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Demasiadas redirecciones al consultar la API externa.');
}

function extractTokenFromPayload(payload: any): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const direct =
    payload.token ||
    payload.access_token ||
    payload.jwt ||
    payload.bearer ||
    payload.api_token;
  if (typeof direct === 'string' && direct.trim().length > 8) return direct.trim();
  if (payload.data && typeof payload.data === 'object') {
    return extractTokenFromPayload(payload.data);
  }
  return null;
}

async function obtainBearerToken(
  loginUrl: string,
  username: string,
  password: string
): Promise<string> {
  const cacheKey = crypto
    .createHash('sha256')
    .update(`${loginUrl}|${username}|${password}`)
    .digest('hex');

  if (cachedUpstreamBearer && cachedUpstreamBearer.key === cacheKey && cachedUpstreamBearer.expiresAt > Date.now()) {
    return cachedUpstreamBearer.token;
  }

  const loginCheck = validateEmergenciasUrl(loginUrl);
  if (!loginCheck.ok) {
    throw new Error(loginCheck.error);
  }

  const res = await safeFetchAllowlisted(
    loginCheck.url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        username,
        user: username,
        usuario: username,
        email: username,
        password,
        clave: password,
      }),
    },
    12_000
  );

  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok) {
    const detail = json?.message || json?.error || `HTTP ${res.status}`;
    throw new Error(`No se pudo autenticar en el endpoint de login (${res.status}): ${String(detail).slice(0, 180)}`);
  }

  const token = extractTokenFromPayload(json);
  if (!token) {
    throw new Error('El endpoint de inicio de sesión respondió correctamente pero no devolvió un token Bearer.');
  }

  cachedUpstreamBearer = {
    key: cacheKey,
    token,
    expiresAt: Date.now() + 12 * 60_000,
  };
  return token;
}

function isLikelyErrorEnvelope(obj: Record<string, any>): boolean {
  const keys = Object.keys(obj).map((k) => k.toLowerCase());
  if (keys.length <= 4 && (keys.includes('error') || keys.includes('messages')) && keys.includes('status')) {
    return true;
  }
  return false;
}

function convertColumnarRows(columns: unknown[], rows: unknown[]): Record<string, any>[] {
  const headers = columns.map((c, idx) =>
    typeof c === 'string' && c.trim()
      ? c.trim()
      : c && typeof c === 'object' && typeof (c as any).name === 'string'
      ? (c as any).name
      : `col_${idx + 1}`
  );
  return rows
    .filter((r) => Array.isArray(r))
    .map((r) => {
      const rec: Record<string, any> = {};
      headers.forEach((h, i) => {
        rec[h] = (r as unknown[])[i] ?? null;
      });
      return rec;
    });
}

function extractRecordsArray(
  payload: any,
  depth = 0
): {
  records: Record<string, any>[];
  nextPageUrl: string | null;
  totalReported: number | null;
  structureHint: string;
} {
  if (depth > 4) {
    return { records: [], nextPageUrl: null, totalReported: 0, structureHint: 'max_depth' };
  }

  if (Array.isArray(payload)) {
    const objs = payload.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
    if (objs.length > 0 || payload.length === 0) {
      return {
        records: objs,
        nextPageUrl: null,
        totalReported: objs.length,
        structureHint: 'root_array',
      };
    }
    // Arreglo de arreglos con primera fila como encabezados
    if (Array.isArray(payload[0]) && payload.length > 1 && payload[0].every((v: any) => typeof v === 'string')) {
      const converted = convertColumnarRows(payload[0], payload.slice(1));
      return {
        records: converted,
        nextPageUrl: null,
        totalReported: converted.length,
        structureHint: 'matrix_array',
      };
    }
    return { records: [], nextPageUrl: null, totalReported: 0, structureHint: 'primitive_array' };
  }

  if (!payload || typeof payload !== 'object') {
    return { records: [], nextPageUrl: null, totalReported: 0, structureHint: 'primitive' };
  }

  // Formato tabular { columns/headers: [...], rows/data: [[...]] }
  const cols = payload.columns || payload.headers || payload.fields;
  const matRows = payload.rows || payload.data || payload.values;
  if (
    Array.isArray(cols) &&
    Array.isArray(matRows) &&
    matRows.length > 0 &&
    Array.isArray(matRows[0])
  ) {
    const converted = convertColumnarRows(cols, matRows);
    return {
      records: converted,
      nextPageUrl: null,
      totalReported: converted.length,
      structureHint: 'columnar',
    };
  }

  const candidateKeys = [
    'datos_actual',
    'data',
    'emergencias',
    'registros',
    'results',
    'items',
    'rows',
    'records',
    'datos',
    'servicios',
    'incidentes',
    'listado',
    'lista',
    'reportes',
    'atenciones',
    'casos',
    'eventos',
    'respuesta',
    'response',
    'payload',
    'body',
    'content',
    'emergencia',
  ];

  const extractPaginationMeta = (obj: Record<string, any>) => {
    const nextUrl =
      typeof obj.next_page_url === 'string'
        ? obj.next_page_url
        : typeof obj.next === 'string'
        ? obj.next
        : typeof obj.links?.next === 'string'
        ? obj.links.next
        : null;
    const total =
      typeof obj.total === 'number'
        ? obj.total
        : typeof obj.meta?.total === 'number'
        ? obj.meta.total
        : typeof obj.count === 'number'
        ? obj.count
        : typeof obj.total_records === 'number'
        ? obj.total_records
        : null;
    return { nextUrl, total };
  };

  for (const key of candidateKeys) {
    const val = payload[key];
    if (val === undefined || val === null) continue;
    if (Array.isArray(val)) {
      const { nextUrl, total } = extractPaginationMeta(payload);
      const objs = val.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
      return {
        records: objs,
        nextPageUrl: nextUrl,
        totalReported: total ?? objs.length,
        structureHint: `wrapped:${key}`,
      };
    }
    if (typeof val === 'object') {
      const nested = extractRecordsArray(val, depth + 1);
      if (nested.records.length > 0) {
        const outerMeta = extractPaginationMeta(payload);
        return {
          records: nested.records,
          nextPageUrl: nested.nextPageUrl || outerMeta.nextUrl,
          totalReported: nested.totalReported ?? outerMeta.total,
          structureHint: `${key}.${nested.structureHint}`,
        };
      }
    }
  }

  // Buscar cualquier otra propiedad que sea un arreglo de objetos
  for (const [k, val] of Object.entries(payload)) {
    if (Array.isArray(val) && val.some((item) => item && typeof item === 'object' && !Array.isArray(item))) {
      const { nextUrl, total } = extractPaginationMeta(payload);
      const objs = val.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
      return {
        records: objs,
        nextPageUrl: nextUrl,
        totalReported: total ?? objs.length,
        structureHint: `discovered:${k}`,
      };
    }
  }

  // Objeto asociativo / diccionario indexado por ID (muy común en PHP json_encode tras array_filter)
  const values = Object.values(payload);
  const objectValues = values.filter((v) => v && typeof v === 'object' && !Array.isArray(v));
  if (objectValues.length >= 2 && objectValues.length / Math.max(1, values.length) >= 0.7) {
    return {
      records: objectValues as Record<string, any>[],
      nextPageUrl: null,
      totalReported: objectValues.length,
      structureHint: 'dict_of_records',
    };
  }

  // Si hay un único objeto con >= 3 campos que parece un registro individual (y no un sobre de error)
  const keys = Object.keys(payload);
  if (depth === 0 && keys.length >= 3 && !isLikelyErrorEnvelope(payload)) {
    const hasPrimitiveData = values.some((v) => typeof v === 'string' || typeof v === 'number');
    if (hasPrimitiveData) {
      return {
        records: [payload],
        nextPageUrl: null,
        totalReported: 1,
        structureHint: 'single_record',
      };
    }
  }

  return { records: [], nextPageUrl: null, totalReported: 0, structureHint: 'empty_object' };
}

/**
 * Parsea JSON de forma tolerante y eficiente (O(1) en memoria) por si el servidor PHP remoto
 * imprime texto de depuración (ej. Basic ...stdClass Object(...) o avisos PHP) antes o después del JSON.
 */
function parseJsonTolerant(rawText: string): { json: any; hadPrefixNoise: boolean } {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return { json: null, hadPrefixNoise: false };

  // 1. Intento directo si comienza con '{' o '['
  if (trimmed[0] === '{' || trimmed[0] === '[') {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed !== null && typeof parsed === 'object') {
        return { json: parsed, hadPrefixNoise: false };
      }
    } catch {
      // Continuar con limpieza de prefijo/sufijo
    }
  }

  // Determinar posible posición final válida (último '}' o ']')
  const lastBrace = trimmed.lastIndexOf('}');
  const lastBracket = trimmed.lastIndexOf(']');
  const endPos = Math.max(lastBrace, lastBracket);
  if (endPos < 0) return { json: null, hadPrefixNoise: false };

  const expectedOpener = endPos === lastBracket ? '[' : '{';

  // Analizar solo la ventana inicial (hasta 32 KB) para evitar escanear millones de bytes
  const prefixWindow = trimmed.slice(0, Math.min(trimmed.length, 32_768));
  const candidateStarts: number[] = [];

  // Prioridad 1: justo después de cierre de print_r stdClass Object(...) -> ") {" o ") ["
  const afterParenRe = /\)\s*([{\[])/g;
  let m: RegExpExecArray | null;
  while ((m = afterParenRe.exec(prefixWindow)) !== null) {
    const openerOffset = m.index + m[0].length - 1;
    if (prefixWindow[openerOffset] === expectedOpener) {
      candidateStarts.push(openerOffset);
    }
  }

  // Prioridad 2: inicios de JSON válidos en la ventana inicial (omite [catuser_id] de PHP print_r)
  const jsonStartRe =
    expectedOpener === '{'
      ? /\{\s*(?:"|\})/g
      : /\[\s*(?:\{|\[|"|\]|-?\d|true|false|null)/g;
  while ((m = jsonStartRe.exec(prefixWindow)) !== null) {
    if (!candidateStarts.includes(m.index)) {
      candidateStarts.push(m.index);
    }
    if (candidateStarts.length >= 25) break;
  }

  // Fallback si la estructura termina con el otro delimitador
  if (candidateStarts.length === 0) {
    const anyJsonRe = /\{\s*"|\[\s*\{/g;
    while ((m = anyJsonRe.exec(prefixWindow)) !== null) {
      candidateStarts.push(m.index);
      if (candidateStarts.length >= 15) break;
    }
  }

  const sliceEnd = endPos + 1;
  for (const start of candidateStarts) {
    if (start >= sliceEnd) continue;
    try {
      const parsed = JSON.parse(trimmed.slice(start, sliceEnd));
      if (parsed !== null && typeof parsed === 'object') {
        return { json: parsed, hadPrefixNoise: start > 0 || sliceEnd < trimmed.length };
      }
    } catch {
      // Probar siguiente candidato
    }
  }

  return { json: null, hadPrefixNoise: false };
}

function extractUpstreamErrorMessage(json: any, status: number): string {
  const ciMsg =
    typeof json?.messages?.error === 'string'
      ? json.messages.error
      : typeof json?.messages === 'string'
      ? json.messages
      : json?.messages && typeof json.messages === 'object'
      ? Object.values(json.messages)
          .filter((v) => typeof v === 'string')
          .join(' ')
      : '';

  const directMsg =
    ciMsg ||
    (typeof json?.message === 'string' ? json.message : '') ||
    (typeof json?.error === 'string' ? json.error : '');

  if (directMsg.trim()) {
    if (status === 401) {
      return `API Cruz Verde (HTTP 401): ${directMsg.trim()} Verifica el usuario y la contraseña registrados en cruzverdesv.org/panel.`;
    }
    return `API Cruz Verde (HTTP ${status}): ${directMsg.trim()}`;
  }

  if (status === 401) {
    return 'Credenciales rechazadas por la API de Cruz Verde (HTTP 401). Verifica el usuario y contraseña en cruzverdesv.org/panel.';
  }
  if (status === 403) {
    return 'Acceso denegado por la API externa (HTTP 403).';
  }
  if (status === 404) {
    return 'Endpoint no encontrado en cruzverdesv.org (HTTP 404).';
  }
  return `La API externa respondió con error HTTP ${status}.`;
}

async function fetchSingleUpstreamPage(
  pageUrl: string,
  config: { username: string; password: string; authMode: EmergenciasAuthMode; loginUrl: string }
): Promise<{ status: number; ok: boolean; json: any; hadPrefixNoise: boolean; usedAuth: string }> {
  const basicToken = Buffer.from(`${config.username}:${config.password}`, 'utf8').toString('base64');

  const performBasicGet = async () => {
    const res = await safeFetchAllowlisted(pageUrl, {
      method: 'GET',
      headers: {
        Authorization: `Basic ${basicToken}`,
        Accept: 'application/json',
      },
    });
    const text = await res.text();
    const { json, hadPrefixNoise } = parseJsonTolerant(text);
    return { status: res.status, ok: res.ok, json, hadPrefixNoise, usedAuth: 'basic' };
  };

  const performPostBody = async () => {
    const res = await safeFetchAllowlisted(pageUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        username: config.username,
        user: config.username,
        usuario: config.username,
        password: config.password,
      }),
    });
    const text = await res.text();
    const { json, hadPrefixNoise } = parseJsonTolerant(text);
    return { status: res.status, ok: res.ok, json, hadPrefixNoise, usedAuth: 'post_body' };
  };

  const performBearer = async () => {
    if (!config.loginUrl) {
      throw new Error('Para autenticación con Token (Bearer) debes indicar la URL de inicio de sesión en cruzverdesv.org.');
    }
    const bearer = await obtainBearerToken(config.loginUrl, config.username, config.password);
    const res = await safeFetchAllowlisted(pageUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${bearer}`,
        Accept: 'application/json',
      },
    });
    const text = await res.text();
    const { json, hadPrefixNoise } = parseJsonTolerant(text);
    return { status: res.status, ok: res.ok, json, hadPrefixNoise, usedAuth: 'bearer_login' };
  };

  if (config.authMode === 'basic') {
    return performBasicGet();
  }
  if (config.authMode === 'post_body') {
    return performPostBody();
  }
  if (config.authMode === 'bearer_login') {
    return performBearer();
  }

  // Modo automático: intenta Basic Auth GET; si 401/403 y hay loginUrl prueba Bearer; si 405 prueba POST
  const first = await performBasicGet();
  if (first.ok) return first;

  if ((first.status === 401 || first.status === 403) && config.loginUrl) {
    return performBearer();
  }
  if (first.status === 405) {
    return performPostBody();
  }
  return first;
}

async function fetchAllUpstreamRecords(
  baseUrl: string,
  config: { username: string; password: string; authMode: EmergenciasAuthMode; loginUrl: string },
  queryParams: Record<string, string>,
  maxPages = 20,
  maxRecords = 120_000
): Promise<{
  records: Record<string, any>[];
  pagesFetched: number;
  truncated: boolean;
  totalReported: number | null;
  usedAuth: string;
  hadPrefixNoise: boolean;
  rawTopKeys: string[];
  rawStructureHint: string;
  upstreamTimestamp: string | null;
}> {
  const urlObj = new URL(baseUrl);
  for (const [k, v] of Object.entries(queryParams)) {
    if (v) urlObj.searchParams.set(k, v);
  }

  let nextUrl: string | null = urlObj.toString();
  const visited = new Set<string>();
  const allRecords: Record<string, any>[] = [];
  let pagesFetched = 0;
  let truncated = false;
  let totalReported: number | null = null;
  let usedAuth: string = config.authMode;
  let hadPrefixNoise = false;
  let rawTopKeys: string[] = [];
  let rawStructureHint = 'unknown';
  let upstreamTimestamp: string | null = null;

  while (nextUrl && pagesFetched < maxPages && allRecords.length < maxRecords) {
    if (visited.has(nextUrl)) break;
    visited.add(nextUrl);

    const pageRes = await fetchSingleUpstreamPage(nextUrl, config);
    usedAuth = pageRes.usedAuth;
    if (pageRes.hadPrefixNoise) hadPrefixNoise = true;

    if (!pageRes.ok) {
      const apiMsg = extractUpstreamErrorMessage(pageRes.json, pageRes.status);
      const err: any = new Error(String(apiMsg).slice(0, 320));
      err.statusCode = 502;
      err.upstreamStatus = pageRes.status;
      throw err;
    }

    if (pageRes.json === null) {
      const err: any = new Error(
        'La API no devolvió un JSON válido. Es posible que requiera otro método de autenticación o que el servidor haya respondido HTML.'
      );
      err.statusCode = 502;
      err.upstreamStatus = pageRes.status;
      throw err;
    }

    if (pagesFetched === 0 && pageRes.json && typeof pageRes.json === 'object' && !Array.isArray(pageRes.json)) {
      rawTopKeys = Object.keys(pageRes.json).slice(0, 20);
      if (typeof pageRes.json.timestamp === 'string' && pageRes.json.timestamp.trim()) {
        upstreamTimestamp = pageRes.json.timestamp.trim();
      }
    }

    const extracted = extractRecordsArray(pageRes.json);
    if (pagesFetched === 0) {
      rawStructureHint = extracted.structureHint;
    }
    pagesFetched += 1;
    if (extracted.totalReported !== null && totalReported === null) {
      totalReported = extracted.totalReported;
    }

    for (const rec of extracted.records) {
      allRecords.push(rec);
      if (allRecords.length >= maxRecords) {
        truncated = true;
        break;
      }
    }

    if (extracted.nextPageUrl && allRecords.length < maxRecords) {
      try {
        const resolvedNext = new URL(extracted.nextPageUrl, nextUrl).toString();
        const checkNext = validateEmergenciasUrl(resolvedNext);
        nextUrl = checkNext.ok ? checkNext.url : null;
      } catch {
        nextUrl = null;
      }
    } else {
      nextUrl = null;
    }
  }

  if (nextUrl) {
    truncated = true;
  }

  return {
    records: allRecords,
    pagesFetched,
    truncated,
    totalReported,
    usedAuth,
    hadPrefixNoise,
    rawTopKeys,
    rawStructureHint,
    upstreamTimestamp,
  };
}

// Caché corto en memoria para lecturas en tiempo real (30s)
interface DataCacheEntry {
  expiresAt: number;
  fetchedAt: string;
  payload: {
    records: Record<string, any>[];
    pagesFetched: number;
    truncated: boolean;
    totalReported: number | null;
    usedAuth: string;
    hadPrefixNoise: boolean;
    rawTopKeys: string[];
    rawStructureHint: string;
    upstreamTimestamp: string | null;
  };
}
const dataCache = new Map<string, DataCacheEntry>();

export function registerEmergenciasRoutes(app: Express, db: Database.Database) {
  // 1. Estado de conexión (nunca devuelve contraseña ni secretos)
  app.get('/api/emergencias/status', async (req: Request, res: Response) => {
    try {
      const caller = await verifySupabaseCaller(req);
      if (!caller) {
        return res.status(401).json({ error: 'Sesión no válida o expirada. Inicia sesión nuevamente.' });
      }
      if (!caller.canView && !caller.canConfigure) {
        return res.status(403).json({ error: 'No tienes permiso para consultar Estadísticas de Emergencias.' });
      }

      const cfg = resolveApiConfig(db);
      res.json({
        configured: Boolean(cfg.username && cfg.password),
        source: cfg.source,
        url: cfg.url,
        authMode: cfg.authMode,
        loginUrl: cfg.loginUrl || '',
        usernameMasked: cfg.username ? maskUsername(cfg.username) : '',
        username: caller.canConfigure && cfg.source !== 'env' ? cfg.username : undefined,
        hasPassword: Boolean(cfg.password),
        lastTestedAt: cfg.lastTestedAt,
        lastTestOk: cfg.lastTestOk,
        updatedBy: cfg.updatedBy,
        updatedAt: cfg.updatedAt,
        canConfigure: caller.canConfigure,
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'Error consultando el estado de la API.' });
    }
  });

  // 2. Guardar configuración segura (solo Admin / permiso config_estadisticas_emergencias)
  app.post('/api/emergencias/config', async (req: Request, res: Response) => {
    try {
      const caller = await verifySupabaseCaller(req, true);
      if (!caller) {
        return res.status(401).json({ error: 'Sesión no válida o expirada.' });
      }
      if (!caller.canConfigure) {
        return res.status(403).json({ error: 'Solo los administradores pueden configurar las credenciales de la API.' });
      }

      const body = req.body || {};
      const rawUrl = typeof body.url === 'string' && body.url.trim() ? body.url.trim() : DEFAULT_API_URL;
      const urlCheck = validateEmergenciasUrl(rawUrl);
      if (!urlCheck.ok) {
        return res.status(400).json({ error: urlCheck.error });
      }

      const authMode = normalizeAuthMode(body.authMode);
      const rawLoginUrl = typeof body.loginUrl === 'string' ? body.loginUrl.trim() : '';
      if (rawLoginUrl) {
        const loginCheck = validateEmergenciasUrl(rawLoginUrl);
        if (!loginCheck.ok) {
          return res.status(400).json({ error: `URL de autenticación inválida: ${loginCheck.error}` });
        }
      }

      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const existing = resolveApiConfig(db);

      if (!username) {
        return res.status(400).json({ error: 'El usuario de la API REST es obligatorio.' });
      }
      if (username.length > 200 || password.length > 300) {
        return res.status(400).json({ error: 'Longitud de credenciales fuera de rango permitido.' });
      }

      const passwordToStore = password.trim() !== '' ? password : existing.source === 'vault' ? existing.password : '';
      if (!passwordToStore) {
        return res.status(400).json({ error: 'Debes ingresar la contraseña de la API REST.' });
      }

      const encryptedPass = encryptSecret(db, passwordToStore);
      const nowIso = new Date().toISOString();

      const tx = db.transaction(() => {
        upsertDbKey(db, CONFIG_KEYS.url, urlCheck.url);
        upsertDbKey(db, CONFIG_KEYS.user, username);
        upsertDbKey(db, CONFIG_KEYS.passEnc, encryptedPass);
        upsertDbKey(db, CONFIG_KEYS.authMode, authMode);
        upsertDbKey(db, CONFIG_KEYS.loginUrl, rawLoginUrl);
        upsertDbKey(db, CONFIG_KEYS.updatedBy, caller.email || caller.role);
        upsertDbKey(db, CONFIG_KEYS.updatedAt, nowIso);
      });
      tx();

      // Limpiar cachés al actualizar credenciales
      dataCache.clear();
      cachedUpstreamBearer = null;

      res.json({
        success: true,
        message: 'Credenciales guardadas y cifradas de forma segura en el servidor.',
        configured: true,
        url: urlCheck.url,
        authMode,
        usernameMasked: maskUsername(username),
      });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'No se pudo guardar la configuración.' });
    }
  });

  // 3. Eliminar credenciales guardadas en la bóveda del servidor (solo Admin)
  app.delete('/api/emergencias/config', async (req: Request, res: Response) => {
    try {
      const caller = await verifySupabaseCaller(req, true);
      if (!caller) {
        return res.status(401).json({ error: 'Sesión no válida o expirada.' });
      }
      if (!caller.canConfigure) {
        return res.status(403).json({ error: 'Solo los administradores pueden eliminar estas credenciales.' });
      }

      const keysToRemove = [
        CONFIG_KEYS.user,
        CONFIG_KEYS.passEnc,
        CONFIG_KEYS.lastTestedAt,
        CONFIG_KEYS.lastTestOk,
        CONFIG_KEYS.loginUrl,
      ];
      const delStmt = db.prepare('DELETE FROM configuracion WHERE clave = ?');
      const tx = db.transaction(() => {
        for (const k of keysToRemove) {
          delStmt.run(k);
        }
      });
      tx();

      dataCache.clear();
      cachedUpstreamBearer = null;

      res.json({ success: true, message: 'Credenciales eliminadas de la bóveda del servidor.' });
    } catch (error: any) {
      res.status(500).json({ error: error?.message || 'No se pudieron eliminar las credenciales.' });
    }
  });

  // 4. Probar conexión contra la API REST (solo Admin)
  app.post('/api/emergencias/test', async (req: Request, res: Response) => {
    try {
      const caller = await verifySupabaseCaller(req, true);
      if (!caller) {
        return res.status(401).json({ error: 'Sesión no válida o expirada.' });
      }
      if (!caller.canConfigure) {
        return res.status(403).json({ error: 'Solo los administradores pueden probar credenciales de la API.' });
      }

      const body = req.body || {};
      const saved = resolveApiConfig(db);

      const testUrlRaw = typeof body.url === 'string' && body.url.trim() ? body.url.trim() : saved.url;
      const urlCheck = validateEmergenciasUrl(testUrlRaw);
      if (!urlCheck.ok) {
        return res.status(400).json({ success: false, error: urlCheck.error });
      }

      const testLoginUrl = typeof body.loginUrl === 'string' ? body.loginUrl.trim() : saved.loginUrl;
      if (testLoginUrl) {
        const loginCheck = validateEmergenciasUrl(testLoginUrl);
        if (!loginCheck.ok) {
          return res.status(400).json({ success: false, error: loginCheck.error });
        }
      }

      const testUser = typeof body.username === 'string' && body.username.trim() ? body.username.trim() : saved.username;
      const testPass = typeof body.password === 'string' && body.password.trim() ? body.password : saved.password;
      const testAuthMode = body.authMode ? normalizeAuthMode(body.authMode) : saved.authMode;

      if (!testUser || !testPass) {
        return res.status(400).json({
          success: false,
          error: 'Ingresa usuario y contraseña para probar la conexión.',
        });
      }

      const startMs = Date.now();
      const result = await fetchAllUpstreamRecords(
        urlCheck.url,
        {
          username: testUser,
          password: testPass,
          authMode: testAuthMode,
          loginUrl: testLoginUrl,
        },
        {},
        1,
        50
      );
      const elapsedMs = Date.now() - startMs;

      const sampleKeys =
        result.records.length > 0 ? Object.keys(result.records[0]).slice(0, 25) : [];

      try {
        upsertDbKey(db, CONFIG_KEYS.lastTestedAt, new Date().toISOString());
        upsertDbKey(db, CONFIG_KEYS.lastTestOk, 'true');
      } catch {}

      res.json({
        success: true,
        message:
          result.records.length > 0
            ? `Conexión exitosa con Cruz Verde API (${result.records.length} registro(s) en la primera página).`
            : 'Conexión exitosa (HTTP 200), pero la API no devolvió registros en esta consulta.',
        usedAuth: result.usedAuth,
        sampleCount: result.records.length,
        totalReported: result.totalReported,
        sampleFields: sampleKeys,
        rawTopKeys: result.rawTopKeys,
        rawStructureHint: result.rawStructureHint,
        hadPrefixNoise: result.hadPrefixNoise,
        elapsedMs,
      });
    } catch (error: any) {
      try {
        upsertDbKey(db, CONFIG_KEYS.lastTestedAt, new Date().toISOString());
        upsertDbKey(db, CONFIG_KEYS.lastTestOk, 'false');
      } catch {}
      res.status(error?.statusCode || 502).json({
        success: false,
        error: error?.message || 'Error al conectar con la API de emergencias.',
        upstreamStatus: error?.upstreamStatus || null,
      });
    }
  });

  // 5. Consultar datos de emergencias (Proxy seguro de solo lectura)
  app.get('/api/emergencias/datos', async (req: Request, res: Response) => {
    try {
      const caller = await verifySupabaseCaller(req);
      if (!caller) {
        return res.status(401).json({ error: 'Sesión no válida o expirada. Inicia sesión nuevamente.' });
      }
      const isWidgetMode = req.query.mode === 'dashboard_widget';
      if (!caller.canView && !isWidgetMode) {
        return res.status(403).json({ error: 'No tienes permiso para acceder a Estadísticas de Emergencias.' });
      }

      const stripPatientPii = (rows: Record<string, any>[]): Record<string, any>[] => {
        if (caller.canView) return rows;
        const piiKeys = new Set([
          'nombre',
          'paciente',
          'nombre_paciente',
          'persona',
          'nombre_completo',
          'afectado',
          'victima',
          'identidad',
          'dui',
          'telefono',
          'celular',
        ]);
        return rows.map((row) => {
          const clean: Record<string, any> = {};
          for (const [k, v] of Object.entries(row)) {
            if (!piiKeys.has(k.trim().toLowerCase())) {
              clean[k] = v;
            }
          }
          return clean;
        });
      };

      const cfg = resolveApiConfig(db);
      if (!cfg.username || !cfg.password) {
        return res.status(503).json({
          code: 'NOT_CONFIGURED',
          error: 'La conexión a la API REST de emergencias aún no ha sido configurada por un administrador.',
        });
      }

      // Parámetros opcionales validados (solo fechas seguras si se solicitan al servidor remoto)
      const safeParams: Record<string, string> = {};
      const dateRe = /^\d{4}-\d{2}-\d{2}$/;
      const qFrom = String(req.query.desde || req.query.fecha_inicio || '').trim();
      const qTo = String(req.query.hasta || req.query.fecha_fin || '').trim();
      const passDateUpstream = req.query.upstream_filter === '1';

      if (passDateUpstream && dateRe.test(qFrom)) {
        safeParams.fecha_inicio = qFrom;
        safeParams.desde = qFrom;
      }
      if (passDateUpstream && dateRe.test(qTo)) {
        safeParams.fecha_fin = qTo;
        safeParams.hasta = qTo;
      }

      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const cacheKey = `${cfg.url}|${JSON.stringify(safeParams)}`;

      if (!forceRefresh) {
        const cached = dataCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          const outRecords = isWidgetMode ? stripPatientPii(cached.payload.records) : cached.payload.records;
          return res.json({
            records: outRecords,
            meta: {
              count: outRecords.length,
              totalReported: cached.payload.totalReported,
              pagesFetched: cached.payload.pagesFetched,
              truncated: cached.payload.truncated,
              usedAuth: cached.payload.usedAuth,
              hadPrefixNoise: cached.payload.hadPrefixNoise,
              rawTopKeys: cached.payload.rawTopKeys,
              rawStructureHint: cached.payload.rawStructureHint,
              upstreamTimestamp: cached.payload.upstreamTimestamp,
              fetchedAt: cached.fetchedAt,
              cached: true,
              anonymized: isWidgetMode && !caller.canView,
              sourceUrl: cfg.url,
            },
          });
        }
      }

      const payload = await fetchAllUpstreamRecords(cfg.url, cfg, safeParams);
      const fetchedAt = new Date().toISOString();

      if (dataCache.size >= 20) {
        const oldest = dataCache.keys().next().value;
        if (oldest) dataCache.delete(oldest);
      }
      dataCache.set(cacheKey, {
        expiresAt: Date.now() + 30_000,
        fetchedAt,
        payload,
      });

      const outRecords = isWidgetMode ? stripPatientPii(payload.records) : payload.records;
      res.json({
        records: outRecords,
        meta: {
          count: outRecords.length,
          totalReported: payload.totalReported,
          pagesFetched: payload.pagesFetched,
          truncated: payload.truncated,
          usedAuth: payload.usedAuth,
          hadPrefixNoise: payload.hadPrefixNoise,
          rawTopKeys: payload.rawTopKeys,
          rawStructureHint: payload.rawStructureHint,
          upstreamTimestamp: payload.upstreamTimestamp,
          fetchedAt,
          cached: false,
          anonymized: isWidgetMode && !caller.canView,
          sourceUrl: cfg.url,
        },
      });
    } catch (error: any) {
      res.status(error?.statusCode || 502).json({
        error: error?.message || 'Error al obtener datos desde la API de emergencias.',
        upstreamStatus: error?.upstreamStatus || null,
      });
    }
  });
}
