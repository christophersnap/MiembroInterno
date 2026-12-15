import {
  AccountTypeKey,
  AudienceContext,
  AudienceMode,
  formatRoleLabel,
} from './dashboardBuilder';

export interface AnuncioAudienceRule {
  mode: AudienceMode;
  accountTypes: AccountTypeKey[];
  roles: string[];
  userIds: string[];
  userLabels?: Record<string, string>;
}

export interface AnuncioAudienceContext extends AudienceContext {
  userId?: string | null;
}

export const DEFAULT_ANUNCIO_AUDIENCE: AnuncioAudienceRule = {
  mode: 'todos',
  accountTypes: [],
  roles: [],
  userIds: [],
  userLabels: {},
};

export function normalizeAnuncioAudience(raw: any): AnuncioAudienceRule {
  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { ...DEFAULT_ANUNCIO_AUDIENCE };
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ...DEFAULT_ANUNCIO_AUDIENCE };
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ...DEFAULT_ANUNCIO_AUDIENCE };
  }

  const mode: AudienceMode =
    parsed.mode === 'incluir' || parsed.mode === 'excluir' || parsed.mode === 'todos'
      ? parsed.mode
      : 'todos';

  const accountTypes: AccountTypeKey[] = Array.isArray(parsed.accountTypes)
    ? Array.from(
        new Set(
          parsed.accountTypes.filter(
            (v: any): v is AccountTypeKey => v === 'sistema' || v === 'socorrista'
          )
        )
      )
    : [];

  const roles: string[] = Array.isArray(parsed.roles)
    ? Array.from(
        new Set(
          parsed.roles
            .map((r: any) => String(r || '').trim().toLowerCase())
            .filter(Boolean)
        )
      )
    : [];

  const userIds: string[] = Array.isArray(parsed.userIds)
    ? Array.from(
        new Set(
          parsed.userIds
            .map((id: any) => String(id || '').trim().toLowerCase())
            .filter(Boolean)
        )
      )
    : [];

  const userLabels: Record<string, string> = {};
  if (parsed.userLabels && typeof parsed.userLabels === 'object') {
    Object.entries(parsed.userLabels).forEach(([k, v]) => {
      const cleanKey = String(k || '').trim().toLowerCase();
      const cleanVal = String(v || '').trim();
      if (cleanKey && cleanVal && userIds.includes(cleanKey)) {
        userLabels[cleanKey] = cleanVal;
      }
    });
  }

  return { mode, accountTypes, roles, userIds, userLabels };
}

export function matchesAnuncioAudience(
  rawRule: any,
  ctx: AnuncioAudienceContext
): boolean {
  const safe = normalizeAnuncioAudience(rawRule);
  if (safe.mode === 'todos') return true;

  const userRole = String(ctx.role || '').trim().toLowerCase();
  const userAccountType: AccountTypeKey =
    ctx.tipoCuenta === 'socorrista' ? 'socorrista' : 'sistema';
  const cleanUserId = String(ctx.userId || '').trim().toLowerCase();

  const hasAccountFilter = safe.accountTypes.length > 0;
  const hasRoleFilter = safe.roles.length > 0;
  const hasUserFilter = safe.userIds.length > 0;

  if (!hasAccountFilter && !hasRoleFilter && !hasUserFilter) {
    return safe.mode === 'excluir';
  }

  const matchedAccount =
    hasAccountFilter && safe.accountTypes.includes(userAccountType);
  const matchedRole =
    hasRoleFilter &&
    (safe.roles.includes(userRole) ||
      (Boolean(ctx.isSuperAdmin) &&
        (safe.roles.includes('admin') || safe.roles.includes('superadmin'))));
  const matchedUser =
    hasUserFilter && Boolean(cleanUserId) && safe.userIds.includes(cleanUserId);

  const isTarget = matchedAccount || matchedRole || matchedUser;

  if (safe.mode === 'incluir') {
    return isTarget;
  }
  return !isTarget;
}

export function describeAnuncioAudience(rawRule: any): string {
  const safe = normalizeAnuncioAudience(rawRule);
  if (safe.mode === 'todos') return 'Todos los usuarios';

  const parts: string[] = [];
  if (safe.accountTypes.includes('sistema')) parts.push('Usuarios Sistema');
  if (safe.accountTypes.includes('socorrista')) parts.push('Socorristas (Carnet)');
  safe.roles.forEach((r) => parts.push(formatRoleLabel(r)));

  if (safe.userIds.length > 0) {
    if (safe.userIds.length <= 2) {
      safe.userIds.forEach((uid) => {
        parts.push(safe.userLabels?.[uid] || `Usuario (${uid.slice(0, 6)})`);
      });
    } else {
      parts.push(`${safe.userIds.length} usuarios específicos`);
    }
  }

  if (parts.length === 0) {
    return safe.mode === 'incluir'
      ? 'Ningún público seleccionado'
      : 'Todos los usuarios';
  }

  const prefix = safe.mode === 'incluir' ? 'Solo: ' : 'Oculto para: ';
  return `${prefix}${parts.join(', ')}`;
}

export function serializeAnuncioAudienceForStorage(
  rule: AnuncioAudienceRule
): AnuncioAudienceRule {
  const normalized = normalizeAnuncioAudience(rule);
  return {
    mode: normalized.mode,
    accountTypes: normalized.accountTypes,
    roles: normalized.roles,
    userIds: normalized.userIds,
    ...(normalized.userLabels && Object.keys(normalized.userLabels).length > 0
      ? { userLabels: normalized.userLabels }
      : {}),
  };
}

export function sanitizeAnuncioUrl(
  rawUrl?: string | null,
  options?: { allowBlob?: boolean }
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Permitir rutas internas relativas sin protocol-relative '//'
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  if (options?.allowBlob && trimmed.startsWith('blob:')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
