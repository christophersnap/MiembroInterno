import { supabase } from './supabase';

import { parseEspecialidades } from '../utils/cargosCatalog';

export type BadgeStyleVariant = 'solid' | 'soft' | 'outline' | 'gradient' | 'glow';
export type BadgeIconKey = 'badge_check' | 'shield_check' | 'award' | 'star' | 'crown';
export type BadgeId = 'badge_1' | 'badge_2' | 'badge_3' | 'badge_4' | 'badge_5';

export interface PeerProfileVisibilityConfig {
  directorio_seccional_habilitado: boolean;
  foto_perfil: boolean;
  carnet_numero: boolean;
  seccional: boolean;
  cargo_institucional: boolean;
  cargo_administrativo: boolean;
  especialidades: boolean;
  estado: boolean;
  fecha_ingreso: boolean;
  // Documentos e información personal
  dui: boolean;
  sexo: boolean;
  estado_civil: boolean;
  fecha_nacimiento: boolean;
  telefono: boolean;
  email: boolean;
  direccion: boolean;
  tipo_sangre: boolean;
  // Licencias y conducción
  licencia_vehiculo: boolean;
  licencia_moto: boolean;
  motorista_autorizado: boolean;
  // Emergencia, salud, profesión y tallas
  contactos_emergencia: boolean;
  profesion_trabajo: boolean;
  salud_medica: boolean;
  tallas_uniforme: boolean;
  // Historial y credencial
  cursos: boolean;
  meritos: boolean;
  carnet_digital: boolean;
  insignias: boolean;
}

/**
 * Campos de perfil visibles para un elemento que posee una insignia específica
 * cuando otros usuarios lo consultan gracias a dicha insignia.
 */
export type BadgeFieldVisibilityConfig = Omit<
  PeerProfileVisibilityConfig,
  'directorio_seccional_habilitado'
>;

export interface VerificationBadgeDefinition {
  id: BadgeId;
  nombre: string;
  tooltip: string;
  color: string;
  estilo: BadgeStyleVariant;
  icono: BadgeIconKey;
  enabled: boolean;
  /** Si está activo, cualquier elemento con esta insignia es visible para otros usuarios (incluso de otras seccionales). */
  visible_otros_usuarios: boolean;
  /** Aparecer en la sección institucional de "Socorristas". */
  mostrar_en_socorristas: boolean;
  /** Aparecer en la sección institucional de "Mi Seccional". */
  mostrar_en_mi_seccional: boolean;
  /** Control granular de qué datos pueden verse del elemento que porta esta insignia. */
  campos_visibles: BadgeFieldVisibilityConfig;
}

export interface SocorristaProfileSettings {
  peer_visibility: PeerProfileVisibilityConfig;
  insignias_catalog: VerificationBadgeDefinition[];
}

export const PEER_VISIBILITY_GROUPS: {
  title: string;
  description: string;
  fields: { key: keyof PeerProfileVisibilityConfig; label: string; hint: string }[];
}[] = [
  {
    title: 'Identidad y Directorio «Mi Seccional»',
    description: 'Controla qué información institucional ven los socorristas de sus compañeros.',
    fields: [
      {
        key: 'directorio_seccional_habilitado',
        label: 'Habilitar directorio «Mi Seccional» para ver compañeros',
        hint: 'Permite a los socorristas consultar el listado/tarjetas de compañeros activos de su seccional.',
      },
      {
        key: 'foto_perfil',
        label: 'Fotografía de perfil',
        hint: 'Muestra la foto del compañero; si se desactiva se muestran únicamente sus iniciales.',
      },
      {
        key: 'carnet_numero',
        label: 'Número de carnet (@carnet)',
        hint: 'Muestra el código institucional CVS-0000-AA en tarjetas y perfil.',
      },
      {
        key: 'insignias',
        label: 'Insignias de verificación',
        hint: 'Muestra los íconos de insignias asignados por administración junto al nombre.',
      },
      {
        key: 'seccional',
        label: 'Seccional asignada',
        hint: 'Muestra el nombre de la seccional a la que pertenece.',
      },
      {
        key: 'cargo_institucional',
        label: 'Cargo / Rango institucional',
        hint: 'Muestra el rango operativo (ej. Socorrista, Técnico, etc.).',
      },
      {
        key: 'cargo_administrativo',
        label: 'Cargo administrativo / JDN',
        hint: 'Muestra jefaturas, dirección de seccional o cargos en Junta Directiva.',
      },
      {
        key: 'especialidades',
        label: 'Especialidades operativas y técnicas',
        hint: 'Muestra las especialidades asignadas al elemento (ej. APAA, Vertical, Vehicular, BREC).',
      },
      {
        key: 'estado',
        label: 'Estado institucional (Activo / Inactivo)',
        hint: 'Indica el estado operativo actual en el perfil.',
      },
      {
        key: 'fecha_ingreso',
        label: 'Fecha de ingreso y años de servicio',
        hint: 'Muestra antigüedad y fecha de ingreso a la institución.',
      },
    ],
  },
  {
    title: 'Documentos e Información Personal',
    description: 'Activa o desactiva datos personales sensibles como DUI, teléfono, correo o dirección.',
    fields: [
      {
        key: 'dui',
        label: 'Número de DUI',
        hint: 'Muestra u oculta el Documento Único de Identidad del compañero.',
      },
      {
        key: 'fecha_nacimiento',
        label: 'Fecha de nacimiento',
        hint: 'Muestra la fecha de cumpleaños del elemento.',
      },
      {
        key: 'sexo',
        label: 'Sexo / Género',
        hint: 'Muestra el dato de sexo registrado en la ficha personal.',
      },
      {
        key: 'estado_civil',
        label: 'Estado civil',
        hint: 'Muestra el estado civil del compañero.',
      },
      {
        key: 'telefono',
        label: 'Teléfono personal',
        hint: 'Permite ver el número de teléfono del compañero.',
      },
      {
        key: 'email',
        label: 'Correo electrónico',
        hint: 'Muestra el correo electrónico registrado.',
      },
      {
        key: 'direccion',
        label: 'Dirección de residencia',
        hint: 'Muestra la dirección domiciliar registrada.',
      },
      {
        key: 'tipo_sangre',
        label: 'Tipo de sangre',
        hint: 'Útil para referencia rápida en operativos y emergencias.',
      },
    ],
  },
  {
    title: 'Licencias de Conducir y Motoristas',
    description: 'Controla si otros compañeros pueden ver información de licencias y autorización de conducción.',
    fields: [
      {
        key: 'licencia_vehiculo',
        label: 'Licencia de vehículo (Número, clase y vencimiento)',
        hint: 'Muestra los datos completos de la licencia de conducir vehículo.',
      },
      {
        key: 'licencia_moto',
        label: 'Licencia de motocicleta (Número y vencimiento)',
        hint: 'Muestra los datos de la licencia para motocicleta.',
      },
      {
        key: 'motorista_autorizado',
        label: 'Estado de motorista autorizado',
        hint: 'Indica si el elemento cuenta con autorización institucional para conducir unidades.',
      },
    ],
  },
  {
    title: 'Emergencia, Salud, Profesión e Historial',
    description: 'Información médica, laboral, tallas, formación y carnet oficial generado.',
    fields: [
      {
        key: 'contactos_emergencia',
        label: 'Contactos de emergencia',
        hint: 'Muestra nombres y teléfonos de familiares o contactos de emergencia.',
      },
      {
        key: 'profesion_trabajo',
        label: 'Profesión, trabajo y nivel académico',
        hint: 'Muestra oficio, lugar de trabajo/estudio y escolaridad.',
      },
      {
        key: 'salud_medica',
        label: 'Alergias, enfermedades crónicas y medicamentos',
        hint: 'Muestra antecedentes médicos y medicación permanente.',
      },
      {
        key: 'tallas_uniforme',
        label: 'Tallas de uniforme (Camisa, pantalón y calzado)',
        hint: 'Muestra las tallas registradas para dotación de uniforme.',
      },
      {
        key: 'cursos',
        label: 'Pestaña y contador de Cursos',
        hint: 'Muestra capacitaciones y cursos aprobados por el compañero.',
      },
      {
        key: 'meritos',
        label: 'Pestaña y contador de Méritos',
        hint: 'Muestra reconocimientos y condecoraciones institucionales.',
      },
      {
        key: 'carnet_digital',
        label: 'Botón «Carnet digital» generado',
        hint: 'Permite visualizar la imagen del carnet oficial generado del compañero.',
      },
    ],
  },
];

/**
 * Grupos de campos individuales disponibles para configurar en cada insignia
 * (idénticos a PEER_VISIBILITY_GROUPS pero omitiendo el interruptor global del directorio).
 */
export const BADGE_FIELD_VISIBILITY_GROUPS: {
  title: string;
  fields: { key: keyof BadgeFieldVisibilityConfig; label: string; hint: string }[];
}[] = PEER_VISIBILITY_GROUPS.map((g) => ({
  title: g.title.replace(' y Directorio «Mi Seccional»', ' Institucional'),
  fields: g.fields.filter(
    (f): f is { key: keyof BadgeFieldVisibilityConfig; label: string; hint: string } =>
      f.key !== 'directorio_seccional_habilitado'
  ),
}));

export const DEFAULT_PEER_VISIBILITY: PeerProfileVisibilityConfig = {
  directorio_seccional_habilitado: true,
  foto_perfil: true,
  carnet_numero: true,
  seccional: true,
  cargo_institucional: true,
  cargo_administrativo: true,
  especialidades: true,
  estado: true,
  fecha_ingreso: true,
  dui: false,
  sexo: false,
  estado_civil: false,
  fecha_nacimiento: false,
  telefono: false,
  email: false,
  direccion: false,
  tipo_sangre: true,
  licencia_vehiculo: false,
  licencia_moto: false,
  motorista_autorizado: false,
  contactos_emergencia: false,
  profesion_trabajo: false,
  salud_medica: false,
  tallas_uniforme: false,
  cursos: true,
  meritos: true,
  carnet_digital: false,
  insignias: true,
};

/**
 * Valores por defecto seguros cuando una insignia habilita visibilidad hacia otros usuarios:
 * solo identidad institucional pública; todos los datos personales/sensibles apagados por defecto.
 */
export const DEFAULT_BADGE_CAMPOS_VISIBLES: BadgeFieldVisibilityConfig = {
  foto_perfil: true,
  carnet_numero: true,
  seccional: true,
  cargo_institucional: true,
  cargo_administrativo: true,
  especialidades: true,
  estado: true,
  fecha_ingreso: true,
  dui: false,
  sexo: false,
  estado_civil: false,
  fecha_nacimiento: false,
  telefono: false,
  email: false,
  direccion: false,
  tipo_sangre: false,
  licencia_vehiculo: false,
  licencia_moto: false,
  motorista_autorizado: false,
  contactos_emergencia: false,
  profesion_trabajo: false,
  salud_medica: false,
  tallas_uniforme: false,
  cursos: true,
  meritos: true,
  carnet_digital: false,
  insignias: true,
};

export const DEFAULT_INSIGNIAS_CATALOG: VerificationBadgeDefinition[] = [
  {
    id: 'badge_1',
    nombre: 'Verificado Institucional',
    tooltip: 'Socorrista activo verificado por Cruz Verde Salvadoreña',
    color: '#059669',
    estilo: 'solid',
    icono: 'badge_check',
    enabled: true,
    visible_otros_usuarios: false,
    mostrar_en_socorristas: false,
    mostrar_en_mi_seccional: false,
    campos_visibles: { ...DEFAULT_BADGE_CAMPOS_VISIBLES },
  },
  {
    id: 'badge_2',
    nombre: 'Mando / Junta Directiva',
    tooltip: 'Miembro de Junta Directiva o jefatura institucional',
    color: '#d97706',
    estilo: 'gradient',
    icono: 'crown',
    enabled: true,
    visible_otros_usuarios: false,
    mostrar_en_socorristas: true,
    mostrar_en_mi_seccional: true,
    campos_visibles: { ...DEFAULT_BADGE_CAMPOS_VISIBLES },
  },
  {
    id: 'badge_3',
    nombre: 'Instructor Certificado',
    tooltip: 'Instructor acreditado de formación institucional',
    color: '#2563eb',
    estilo: 'solid',
    icono: 'shield_check',
    enabled: true,
    visible_otros_usuarios: false,
    mostrar_en_socorristas: true,
    mostrar_en_mi_seccional: true,
    campos_visibles: { ...DEFAULT_BADGE_CAMPOS_VISIBLES },
  },
  {
    id: 'badge_4',
    nombre: 'Mérito Destacado',
    tooltip: 'Reconocimiento especial por servicio y trayectoria',
    color: '#7c3aed',
    estilo: 'glow',
    icono: 'award',
    enabled: true,
    visible_otros_usuarios: false,
    mostrar_en_socorristas: false,
    mostrar_en_mi_seccional: false,
    campos_visibles: { ...DEFAULT_BADGE_CAMPOS_VISIBLES },
  },
  {
    id: 'badge_5',
    nombre: 'Veterano / Fundador',
    tooltip: 'Trayectoria distinguida al servicio de la institución',
    color: '#e11d48',
    estilo: 'solid',
    icono: 'star',
    enabled: true,
    visible_otros_usuarios: false,
    mostrar_en_socorristas: false,
    mostrar_en_mi_seccional: false,
    campos_visibles: { ...DEFAULT_BADGE_CAMPOS_VISIBLES },
  },
];

export const BADGE_COLOR_SWATCHES = [
  { label: 'Esmeralda', hex: '#059669' },
  { label: 'Azul Verificado', hex: '#0284c7' },
  { label: 'Azul Real', hex: '#2563eb' },
  { label: 'Dorado', hex: '#d97706' },
  { label: 'Violeta', hex: '#7c3aed' },
  { label: 'Carmesí', hex: '#e11d48' },
  { label: 'Turquesa', hex: '#0d9488' },
  { label: 'Obsidiana', hex: '#0f172a' },
];

export const BADGE_STYLE_OPTIONS: { id: BadgeStyleVariant; label: string; desc: string }[] = [
  { id: 'solid', label: 'Ícono relleno', desc: 'Ícono sólido de color vibrante estilo verificado' },
  { id: 'gradient', label: 'Degradado metálico', desc: 'Ícono con degradado de color premium' },
  { id: 'glow', label: 'Con resplandor', desc: 'Ícono sólido con brillo luminoso sutil' },
  { id: 'soft', label: 'Translúcido suave', desc: 'Ícono con relleno ligero y trazo de color' },
  { id: 'outline', label: 'Contorno fino', desc: 'Ícono delineado únicamente en color' },
];

export const BADGE_ICON_OPTIONS: { id: BadgeIconKey; label: string }[] = [
  { id: 'badge_check', label: 'Sello verificado' },
  { id: 'shield_check', label: 'Escudo verificado' },
  { id: 'crown', label: 'Corona / Mando' },
  { id: 'award', label: 'Medalla / Mérito' },
  { id: 'star', label: 'Estrella' },
];

export function sanitizeHexColor(raw: unknown, fallback = '#059669'): string {
  const s = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s) || /^#[0-9a-fA-F]{3}$/.test(s)) {
    return s;
  }
  return fallback;
}

export function normalizeBadgeCamposVisibles(raw: any): BadgeFieldVisibilityConfig {
  const base = { ...DEFAULT_BADGE_CAMPOS_VISIBLES };
  if (!raw || typeof raw !== 'object') return base;
  (Object.keys(base) as (keyof BadgeFieldVisibilityConfig)[]).forEach((k) => {
    if (typeof raw[k] === 'boolean') {
      base[k] = raw[k];
    }
  });
  return base;
}

export function normalizePeerVisibility(raw: any): PeerProfileVisibilityConfig {
  const base = { ...DEFAULT_PEER_VISIBILITY };
  if (!raw || typeof raw !== 'object') return base;

  // Compatibilidad con claves previas agrupadas (licencias / salud_profesion)
  if (typeof raw.licencias === 'boolean') {
    if (typeof raw.licencia_vehiculo !== 'boolean') base.licencia_vehiculo = raw.licencias;
    if (typeof raw.licencia_moto !== 'boolean') base.licencia_moto = raw.licencias;
  }
  if (typeof raw.salud_profesion === 'boolean') {
    if (typeof raw.profesion_trabajo !== 'boolean') base.profesion_trabajo = raw.salud_profesion;
    if (typeof raw.salud_medica !== 'boolean') base.salud_medica = raw.salud_profesion;
    if (typeof raw.tallas_uniforme !== 'boolean') base.tallas_uniforme = raw.salud_profesion;
    if (typeof raw.estado_civil !== 'boolean') base.estado_civil = raw.salud_profesion;
  }

  (Object.keys(base) as (keyof PeerProfileVisibilityConfig)[]).forEach((k) => {
    if (typeof raw[k] === 'boolean') {
      base[k] = raw[k];
    }
  });
  return base;
}

export function normalizeInsigniasCatalog(raw: any): VerificationBadgeDefinition[] {
  const incoming = Array.isArray(raw) ? raw : [];
  return DEFAULT_INSIGNIAS_CATALOG.map((def) => {
    const match = incoming.find((item: any) => item?.id === def.id);
    if (!match) {
      return {
        ...def,
        campos_visibles: { ...def.campos_visibles },
      };
    }
    const estilo: BadgeStyleVariant = ['solid', 'soft', 'outline', 'gradient', 'glow'].includes(
      match.estilo
    )
      ? match.estilo
      : def.estilo;
    const icono: BadgeIconKey = ['badge_check', 'shield_check', 'award', 'star', 'crown'].includes(
      match.icono
    )
      ? match.icono
      : def.icono;
    return {
      id: def.id,
      nombre: String(match.nombre || def.nombre).slice(0, 60),
      tooltip: String(match.tooltip ?? def.tooltip).slice(0, 180),
      color: sanitizeHexColor(match.color, def.color),
      estilo,
      icono,
      enabled: typeof match.enabled === 'boolean' ? match.enabled : def.enabled,
      visible_otros_usuarios:
        typeof match.visible_otros_usuarios === 'boolean'
          ? match.visible_otros_usuarios
          : def.visible_otros_usuarios,
      mostrar_en_socorristas:
        typeof match.mostrar_en_socorristas === 'boolean'
          ? match.mostrar_en_socorristas
          : def.mostrar_en_socorristas,
      mostrar_en_mi_seccional:
        typeof match.mostrar_en_mi_seccional === 'boolean'
          ? match.mostrar_en_mi_seccional
          : def.mostrar_en_mi_seccional,
      campos_visibles: normalizeBadgeCamposVisibles(match.campos_visibles),
    };
  });
}

/**
 * Calcula la visibilidad efectiva combinando (OR) los campos visibles de las
 * insignias activas con visible_otros_usuarios = true que porta un socorrista.
 */
export function computeBadgeOnlyVisibility(
  assignedIds: string[],
  catalog: VerificationBadgeDefinition[]
): PeerProfileVisibilityConfig | null {
  const activePublicBadges = catalog.filter(
    (b) => b.enabled && b.visible_otros_usuarios && assignedIds.includes(b.id)
  );
  if (activePublicBadges.length === 0) return null;

  const merged: PeerProfileVisibilityConfig = {
    directorio_seccional_habilitado: true,
    foto_perfil: false,
    carnet_numero: false,
    seccional: false,
    cargo_institucional: false,
    cargo_administrativo: false,
    especialidades: false,
    estado: false,
    fecha_ingreso: false,
    dui: false,
    sexo: false,
    estado_civil: false,
    fecha_nacimiento: false,
    telefono: false,
    email: false,
    direccion: false,
    tipo_sangre: false,
    licencia_vehiculo: false,
    licencia_moto: false,
    motorista_autorizado: false,
    contactos_emergencia: false,
    profesion_trabajo: false,
    salud_medica: false,
    tallas_uniforme: false,
    cursos: false,
    meritos: false,
    carnet_digital: false,
    insignias: true,
  };

  (Object.keys(DEFAULT_BADGE_CAMPOS_VISIBLES) as (keyof BadgeFieldVisibilityConfig)[]).forEach(
    (fieldKey) => {
      merged[fieldKey] = activePublicBadges.some((b) => Boolean(b.campos_visibles?.[fieldKey]));
    }
  );

  return merged;
}

const LOCAL_CACHE_KEY = 'cvs_socorrista_profile_settings_v3';

export async function fetchSocorristaProfileSettings(): Promise<{
  settings: SocorristaProfileSettings;
  tableMissing: boolean;
}> {
  let tableMissing = false;

  try {
    const { data, error } = await supabase
      .from('socorrista_profile_settings')
      .select('peer_visibility, insignias_catalog')
      .eq('id', 'default')
      .maybeSingle();

    if (!error && data) {
      const normalized: SocorristaProfileSettings = {
        peer_visibility: normalizePeerVisibility(data.peer_visibility),
        insignias_catalog: normalizeInsigniasCatalog(data.insignias_catalog),
      };
      try {
        localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(normalized));
      } catch {}
      return { settings: normalized, tableMissing: false };
    }

    if (error) {
      const msg = String(error.message || '').toLowerCase();
      if (msg.includes('does not exist') || msg.includes('schema cache') || error.code === '42P01') {
        tableMissing = true;
      }
    }
  } catch {
    tableMissing = true;
  }

  // Fallback a public.configuracion
  try {
    const { data: cfgRows } = await supabase
      .from('configuracion')
      .select('clave, valor')
      .in('clave', ['socorrista_peer_visibility', 'socorrista_insignias_catalog']);

    if (Array.isArray(cfgRows) && cfgRows.length > 0) {
      let rawVis: any = null;
      let rawCat: any = null;
      cfgRows.forEach((r: any) => {
        if (r.clave === 'socorrista_peer_visibility' && r.valor) {
          try {
            rawVis = typeof r.valor === 'string' ? JSON.parse(r.valor) : r.valor;
          } catch {}
        }
        if (r.clave === 'socorrista_insignias_catalog' && r.valor) {
          try {
            rawCat = typeof r.valor === 'string' ? JSON.parse(r.valor) : r.valor;
          } catch {}
        }
      });
      if (rawVis || rawCat) {
        return {
          settings: {
            peer_visibility: normalizePeerVisibility(rawVis),
            insignias_catalog: normalizeInsigniasCatalog(rawCat),
          },
          tableMissing,
        };
      }
    }
  } catch {}

  // Fallback a caché local
  try {
    const cached = localStorage.getItem(LOCAL_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      return {
        settings: {
          peer_visibility: normalizePeerVisibility(parsed?.peer_visibility),
          insignias_catalog: normalizeInsigniasCatalog(parsed?.insignias_catalog),
        },
        tableMissing,
      };
    }
  } catch {}

  return {
    settings: {
      peer_visibility: { ...DEFAULT_PEER_VISIBILITY },
      insignias_catalog: DEFAULT_INSIGNIAS_CATALOG.map((b) => ({
        ...b,
        campos_visibles: { ...b.campos_visibles },
      })),
    },
    tableMissing,
  };
}

export async function saveSocorristaProfileSettings(
  settings: SocorristaProfileSettings
): Promise<{ ok: boolean; error?: string }> {
  const payload: SocorristaProfileSettings = {
    peer_visibility: normalizePeerVisibility(settings.peer_visibility),
    insignias_catalog: normalizeInsigniasCatalog(settings.insignias_catalog),
  };

  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(payload));
  } catch {}

  // 1. Intentar RPC SECURITY DEFINER (Migración 66)
  try {
    const { data, error } = await supabase.rpc('save_socorrista_profile_settings', {
      p_peer_visibility: payload.peer_visibility,
      p_insignias_catalog: payload.insignias_catalog,
    });
    if (!error && (!data || data.ok !== false)) {
      window.dispatchEvent(new Event('perfil_social_settings_updated'));
      return { ok: true };
    }
    if (data && data.ok === false) {
      return { ok: false, error: data.error || 'No se pudo guardar la configuración.' };
    }
  } catch {}

  // 2. Fallback directo a tabla socorrista_profile_settings
  try {
    const { error } = await supabase.from('socorrista_profile_settings').upsert({
      id: 'default',
      peer_visibility: payload.peer_visibility,
      insignias_catalog: payload.insignias_catalog,
      updated_at: new Date().toISOString(),
    });
    if (!error) {
      window.dispatchEvent(new Event('perfil_social_settings_updated'));
      return { ok: true };
    }
  } catch {}

  // 3. Fallback a public.configuracion
  try {
    const { error } = await supabase.from('configuracion').upsert(
      [
        { clave: 'socorrista_peer_visibility', valor: JSON.stringify(payload.peer_visibility) },
        { clave: 'socorrista_insignias_catalog', valor: JSON.stringify(payload.insignias_catalog) },
      ],
      { onConflict: 'clave' }
    );
    if (!error) {
      window.dispatchEvent(new Event('perfil_social_settings_updated'));
      return { ok: true };
    }
    return { ok: false, error: error.message };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error guardando configuración.' };
  }
}

export async function fetchSocorristaInsignias(socorristaId: number): Promise<BadgeId[]> {
  try {
    const { data, error } = await supabase
      .from('socorrista_insignias')
      .select('insignia_id')
      .eq('socorrista_id', socorristaId)
      .order('insignia_id', { ascending: true });
    if (!error && Array.isArray(data)) {
      return data.map((r: any) => r.insignia_id as BadgeId);
    }
  } catch {}
  return [];
}

export async function fetchAllSocorristasInsigniasMap(): Promise<{
  map: Record<number, BadgeId[]>;
  tableMissing: boolean;
}> {
  const map: Record<number, BadgeId[]> = {};
  try {
    const { data, error } = await supabase
      .from('socorrista_insignias')
      .select('socorrista_id, insignia_id')
      .order('insignia_id', { ascending: true });
    if (error) {
      const msg = String(error.message || '').toLowerCase();
      const missing =
        msg.includes('does not exist') || msg.includes('schema cache') || error.code === '42P01';
      return { map, tableMissing: missing };
    }
    (data || []).forEach((row: any) => {
      const sid = Number(row.socorrista_id);
      if (!map[sid]) map[sid] = [];
      map[sid].push(row.insignia_id as BadgeId);
    });
    return { map, tableMissing: false };
  } catch {
    return { map, tableMissing: true };
  }
}

export async function saveSocorristaInsignias(
  socorristaId: number,
  insigniaIds: BadgeId[]
): Promise<{ ok: boolean; error?: string }> {
  const uniqueIds = Array.from(new Set(insigniaIds));
  try {
    const { data, error } = await supabase.rpc('set_socorrista_insignias', {
      p_socorrista_id: socorristaId,
      p_insignia_ids: uniqueIds,
    });
    if (!error && (!data || data.ok !== false)) {
      window.dispatchEvent(new Event('socorrista_insignias_updated'));
      return { ok: true };
    }
    if (data && data.ok === false) {
      return { ok: false, error: data.error || 'No se pudieron asignar las insignias.' };
    }
  } catch {}

  // Fallback directo
  try {
    const { error: delErr } = await supabase
      .from('socorrista_insignias')
      .delete()
      .eq('socorrista_id', socorristaId);
    if (delErr) return { ok: false, error: delErr.message };

    if (uniqueIds.length > 0) {
      const { error: insErr } = await supabase
        .from('socorrista_insignias')
        .insert(uniqueIds.map((id) => ({ socorrista_id: socorristaId, insignia_id: id })));
      if (insErr) return { ok: false, error: insErr.message };
    }
    window.dispatchEvent(new Event('socorrista_insignias_updated'));
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error guardando insignias.' };
  }
}

export interface VisibleBadgedElement {
  id: number;
  primer_nombre?: string | null;
  segundo_nombre?: string | null;
  primer_apellido?: string | null;
  segundo_apellido?: string | null;
  foto_url?: string | null;
  carnet?: string | null;
  seccional_id?: number | null;
  seccional_nombre?: string | null;
  cargo_institucional?: string | null;
  cargo_administrativo?: string | null;
  segundo_cargo_administrativo?: string | null;
  cargo_jdn?: string | null;
  especialidades?: string[] | null;
  estado?: string | null;
  fecha_ingreso?: string | null;
  antiguedad_orden?: number | null;
  telefono?: string | null;
  tipo_sangre?: string | null;
  motorista_autorizado?: boolean | null;
  insignia_ids: BadgeId[];
  visibilidad_insignia?: Partial<BadgeFieldVisibilityConfig>;
}

/**
 * Obtiene los elementos activos que poseen al menos una insignia habilitada como
 * visible para otros usuarios en el contexto solicitado ('mi_seccional' o 'socorristas').
 */
export async function fetchVisibleBadgedElements(
  contexto: 'mi_seccional' | 'socorristas',
  catalogOverride?: VerificationBadgeDefinition[]
): Promise<VisibleBadgedElement[]> {
  // 1. Intentar RPC SECURITY DEFINER en Supabase (filtra campos en servidor)
  try {
    const { data, error } = await supabase.rpc('get_elementos_insignias_visibles', {
      p_contexto: contexto,
    });
    if (!error && data && data.ok && Array.isArray(data.items)) {
      return data.items as VisibleBadgedElement[];
    }
  } catch {}

  // 2. Respaldo cliente si aún no se re-ejecutó la migración 66 actualizada
  try {
    const catalog =
      catalogOverride || (await fetchSocorristaProfileSettings()).settings.insignias_catalog;
    const qualifyingBadges = catalog.filter(
      (b) =>
        b.enabled &&
        b.visible_otros_usuarios &&
        (contexto === 'mi_seccional' ? b.mostrar_en_mi_seccional : b.mostrar_en_socorristas)
    );
    if (qualifyingBadges.length === 0) return [];

    const qualifyingIds = qualifyingBadges.map((b) => b.id);
    const { data: assignRows, error: assignErr } = await supabase
      .from('socorrista_insignias')
      .select('socorrista_id, insignia_id')
      .in('insignia_id', qualifyingIds);

    if (assignErr || !Array.isArray(assignRows) || assignRows.length === 0) return [];

    const socIds = Array.from(new Set(assignRows.map((r: any) => Number(r.socorrista_id))));
    const [socRes, allBadgesRes] = await Promise.all([
      supabase
        .from('socorristas')
        .select(
          'id, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, foto_url, carnet, seccional_id, cargo_institucional, cargo_administrativo, segundo_cargo_administrativo, cargo_jdn, especialidades, cargos_secundarios, estado, fecha_ingreso, telefono, tipo_sangre, motorista_autorizado, seccionales!socorristas_seccional_id_fkey(nombre)'
        )
        .in('id', socIds)
        .ilike('estado', 'activo')
        .order('primer_nombre', { ascending: true }),
      supabase
        .from('socorrista_insignias')
        .select('socorrista_id, insignia_id')
        .in('socorrista_id', socIds),
    ]);

    const fullBadgeMap: Record<number, BadgeId[]> = {};
    (allBadgesRes.data || []).forEach((r: any) => {
      const sid = Number(r.socorrista_id);
      if (!fullBadgeMap[sid]) fullBadgeMap[sid] = [];
      fullBadgeMap[sid].push(r.insignia_id as BadgeId);
    });

    const rawRows = socRes.data || [];
    const byAntiguedad = [...rawRows].sort((a: any, b: any) => {
      const aDate = a.fecha_ingreso ? String(a.fecha_ingreso) : '9999-99-99';
      const bDate = b.fecha_ingreso ? String(b.fecha_ingreso) : '9999-99-99';
      return aDate.localeCompare(bDate) || Number(a.id) - Number(b.id);
    });
    const antiguedadRank = new Map<number, number>();
    byAntiguedad.forEach((r: any, idx: number) => antiguedadRank.set(Number(r.id), idx + 1));

    return rawRows.map((row: any) => {
      const sid = Number(row.id);
      const assigned = fullBadgeMap[sid] || [];
      const eff = computeBadgeOnlyVisibility(assigned, catalog) || DEFAULT_PEER_VISIBILITY;
      const secRel: any = row.seccionales;
      const secNm = Array.isArray(secRel) ? secRel[0]?.nombre : secRel?.nombre;

      return {
        id: sid,
        primer_nombre: row.primer_nombre,
        segundo_nombre: row.segundo_nombre,
        primer_apellido: row.primer_apellido,
        segundo_apellido: row.segundo_apellido,
        foto_url: eff.foto_perfil ? row.foto_url : null,
        carnet: eff.carnet_numero ? row.carnet : null,
        seccional_id: row.seccional_id,
        seccional_nombre: eff.seccional ? secNm || 'Sin seccional' : null,
        cargo_institucional: eff.cargo_institucional ? row.cargo_institucional : null,
        cargo_administrativo: eff.cargo_administrativo ? row.cargo_administrativo : null,
        segundo_cargo_administrativo: eff.cargo_administrativo
          ? row.segundo_cargo_administrativo
          : null,
        cargo_jdn: eff.cargo_administrativo ? row.cargo_jdn : null,
        especialidades: eff.especialidades
          ? parseEspecialidades(row.especialidades, row.cargos_secundarios)
          : [],
        estado: eff.estado ? row.estado : null,
        fecha_ingreso: eff.fecha_ingreso ? row.fecha_ingreso : null,
        antiguedad_orden: antiguedadRank.get(sid) ?? 999999,
        telefono: eff.telefono ? row.telefono : null,
        tipo_sangre: eff.tipo_sangre ? row.tipo_sangre : null,
        motorista_autorizado: eff.motorista_autorizado ? row.motorista_autorizado : null,
        insignia_ids: eff.insignias ? assigned : [],
        visibilidad_insignia: eff,
      };
    });
  } catch {
    return [];
  }
}

/**
 * Resuelve la URL del carnet oficial ya generado para un socorrista
 * (primero la columna carnet_generado_url y luego respaldo en activity_logs).
 */
export async function resolveGeneratedCarnetUrl(socorrista: {
  id: number | string;
  carnet_generado_url?: string | null;
  fecha_generacion_carnet?: string | null;
}): Promise<{ url: string | null; fechaGeneracion: string | null }> {
  if (socorrista.carnet_generado_url) {
    return {
      url: socorrista.carnet_generado_url,
      fechaGeneracion: socorrista.fecha_generacion_carnet || null,
    };
  }

  try {
    const { data } = await supabase
      .from('activity_logs')
      .select('created_at, details')
      .eq('entity_type', 'Socorrista')
      .eq('entity_id', String(socorrista.id))
      .eq('action', 'Generó carnet')
      .order('created_at', { ascending: false })
      .limit(1);

    if (data && data.length > 0) {
      return {
        url: data[0]?.details?.url || null,
        fechaGeneracion: data[0]?.created_at || null,
      };
    }
  } catch {}

  return { url: null, fechaGeneracion: null };
}
