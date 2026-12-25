import { supabase } from '../lib/supabase';

export type AudienceMode = 'todos' | 'incluir' | 'excluir';
export type AccountTypeKey = 'sistema' | 'socorrista';

export interface AudienceRule {
  mode: AudienceMode;
  accountTypes: AccountTypeKey[];
  roles: string[];
}

export interface AudienceContext {
  role: string | null;
  tipoCuenta: AccountTypeKey;
  isSuperAdmin?: boolean;
}

export const DEFAULT_AUDIENCE_RULE: AudienceRule = {
  mode: 'todos',
  accountTypes: [],
  roles: [],
};

export interface DashboardContentItem {
  id: string;
  key?: string;
  title: string;
  subtitle?: string;
  description?: string;
  badge?: string;
  valueText?: string;
  url?: string;
  dateText?: string;
  locationText?: string;
  icon?: string;
  visible: boolean;
  audience: AudienceRule;
}

export type DashboardSectionType =
  | 'hero_header'
  | 'banner_noticias'
  | 'countdown_eventos'
  | 'anuncios_box'
  | 'ticker_noticias'
  | 'kpi_widgets'
  | 'junta_directiva'
  | 'graficas'
  | 'cumple_aniversarios'
  | 'meritos'
  // Bloques agregables estilo Elementor Pro (Institucional & Comunidad)
  | 'mensaje_institucional'
  | 'accesos_rapidos'
  | 'mision_vision_valores'
  | 'telefonos_emergencia'
  | 'proximas_actividades'
  | 'reconocimiento_mes'
  | 'reglamento_recursos'
  | 'banner_texto_libre'
  | 'estadisticas_emergencias_widget';

export type DashboardSectionCategory = 'institucional' | 'comunidad' | 'operativo' | 'contenido';

export type DashboardEmergenciaMetricMode =
  | 'resumen_general'
  | 'accidentes_transito'
  | 'por_seccional'
  | 'por_tipo'
  | 'por_departamento'
  | 'fallecidos_rescates'
  | 'mapa_en_vivo';

export interface DashboardCardColorSet {
  bg?: string;
  title?: string;
  value?: string;
  sub?: string;
  border?: string;
}

export type DashboardMapaTileLayer = 'google' | 'osm' | 'esri_street' | 'esri_sat' | 'topo';

export interface DashboardWidgetCustomStyle {
  bgColor?: string;
  borderColor?: string;
  titleColor?: string;
  subtitleColor?: string;
  bodyColor?: string;
  accentColor?: string;
  accentTextColor?: string;
  innerCardBg?: string;
  innerTitleColor?: string;
  innerValueColor?: string;
  customLabels?: Record<string, string>;
  cardColors?: Record<string, DashboardCardColorSet>;
}

export function normalizeWidgetCustomStyle(raw: any): DashboardWidgetCustomStyle | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const pickHex = (v: any): string | undefined => {
    if (typeof v !== 'string') return undefined;
    const t = v.trim();
    return t ? t : undefined;
  };
  let customLabels: Record<string, string> | undefined;
  if (raw.customLabels && typeof raw.customLabels === 'object' && !Array.isArray(raw.customLabels)) {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw.customLabels)) {
      if (typeof v === 'string' && v.trim() !== '') {
        clean[k] = v.trim();
      }
    }
    if (Object.keys(clean).length > 0) {
      customLabels = clean;
    }
  }
  let cardColors: Record<string, DashboardCardColorSet> | undefined;
  if (raw.cardColors && typeof raw.cardColors === 'object' && !Array.isArray(raw.cardColors)) {
    const cleanCards: Record<string, DashboardCardColorSet> = {};
    for (const [k, v] of Object.entries(raw.cardColors)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const cObj = v as Record<string, any>;
        const entry: DashboardCardColorSet = {
          bg: pickHex(cObj.bg),
          title: pickHex(cObj.title),
          value: pickHex(cObj.value),
          sub: pickHex(cObj.sub),
          border: pickHex(cObj.border),
        };
        if (Object.values(entry).some((val) => val !== undefined)) {
          cleanCards[k] = entry;
        }
      }
    }
    if (Object.keys(cleanCards).length > 0) {
      cardColors = cleanCards;
    }
  }
  const result: DashboardWidgetCustomStyle = {
    bgColor: pickHex(raw.bgColor),
    borderColor: pickHex(raw.borderColor),
    titleColor: pickHex(raw.titleColor),
    subtitleColor: pickHex(raw.subtitleColor),
    bodyColor: pickHex(raw.bodyColor),
    accentColor: pickHex(raw.accentColor),
    accentTextColor: pickHex(raw.accentTextColor),
    innerCardBg: pickHex(raw.innerCardBg),
    innerTitleColor: pickHex(raw.innerTitleColor),
    innerValueColor: pickHex(raw.innerValueColor),
    customLabels,
    cardColors,
  };
  const hasAny = Object.values(result).some((v) => v !== undefined);
  return hasAny ? result : undefined;
}

export type DashboardEmergenciaDateRange =
  | 'hoy'
  | 'ultimos_7d'
  | 'ultimos_30d'
  | 'este_mes'
  | 'mes_anterior'
  | 'este_anio'
  | 'ultimos_n_dias'
  | 'rango_fechas'
  | 'todo';

export interface DashboardEmergenciaWidgetConfig {
  metricMode: DashboardEmergenciaMetricMode;
  dateRangeMode: DashboardEmergenciaDateRange;
  customDays?: number;
  fechaInicio?: string;
  fechaFin?: string;
  filterTipo?: string;
  filterCategoria?: string;
  filterSeccional?: string;
  filterDepartamento?: string;
  topLimit?: number;
  refreshIntervalSec: number; // 0 = manual, 60, 300, 900, 1800, 3600
  showLastUpdated?: boolean;
  showLinkToModule?: boolean;
  mapRecentHours?: number;
  mapRecentMaxCount?: number;
  mapMaxMarkers?: number;
  mapTileLayer?: DashboardMapaTileLayer;
}

export const DEFAULT_EMERGENCIA_WIDGET_CONFIG: DashboardEmergenciaWidgetConfig = {
  metricMode: 'resumen_general',
  dateRangeMode: 'este_mes',
  customDays: 7,
  fechaInicio: '',
  fechaFin: '',
  filterTipo: '',
  filterCategoria: '',
  filterSeccional: '',
  filterDepartamento: '',
  topLimit: 5,
  refreshIntervalSec: 300,
  showLastUpdated: true,
  showLinkToModule: true,
};

export function normalizeEmergenciaWidgetConfig(raw: any): DashboardEmergenciaWidgetConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_EMERGENCIA_WIDGET_CONFIG };
  }
  const validModes: DashboardEmergenciaMetricMode[] = [
    'resumen_general',
    'accidentes_transito',
    'por_seccional',
    'por_tipo',
    'por_departamento',
    'fallecidos_rescates',
    'mapa_en_vivo',
  ];
  const validRanges: DashboardEmergenciaDateRange[] = [
    'hoy',
    'ultimos_7d',
    'ultimos_30d',
    'este_mes',
    'mes_anterior',
    'este_anio',
    'ultimos_n_dias',
    'rango_fechas',
    'todo',
  ];
  const validTileLayers: DashboardMapaTileLayer[] = ['google', 'osm', 'esri_street', 'esri_sat', 'topo'];
  const metricMode: DashboardEmergenciaMetricMode = validModes.includes(raw.metricMode)
    ? raw.metricMode
    : 'resumen_general';
  const dateRangeMode: DashboardEmergenciaDateRange = validRanges.includes(raw.dateRangeMode)
    ? raw.dateRangeMode
    : 'este_mes';
  const customDaysNum = Number(raw.customDays);
  const customDays =
    Number.isFinite(customDaysNum) && customDaysNum >= 1 && customDaysNum <= 365
      ? Math.round(customDaysNum)
      : 7;
  const topLimitNum = Number(raw.topLimit);
  const topLimit =
    Number.isFinite(topLimitNum) && topLimitNum >= 3 && topLimitNum <= 12
      ? Math.round(topLimitNum)
      : 5;
  const refreshRaw = Number(raw.refreshIntervalSec);
  const refreshIntervalSec =
    Number.isFinite(refreshRaw) && refreshRaw >= 0 && refreshRaw <= 86400
      ? Math.round(refreshRaw)
      : 300;
  const mapRecentHoursRaw = Number(raw.mapRecentHours);
  const mapRecentHours =
    Number.isFinite(mapRecentHoursRaw) && mapRecentHoursRaw >= 1 && mapRecentHoursRaw <= 720
      ? Math.round(mapRecentHoursRaw)
      : undefined;
  const mapRecentMaxRaw = Number(raw.mapRecentMaxCount);
  const mapRecentMaxCount =
    Number.isFinite(mapRecentMaxRaw) && mapRecentMaxRaw >= 10 && mapRecentMaxRaw <= 1000
      ? Math.round(mapRecentMaxRaw)
      : undefined;
  const mapMaxMarkersRaw = Number(raw.mapMaxMarkers);
  const mapMaxMarkers =
    Number.isFinite(mapMaxMarkersRaw) && mapMaxMarkersRaw >= 50 && mapMaxMarkersRaw <= 2500
      ? Math.round(mapMaxMarkersRaw)
      : undefined;
  const mapTileLayer: DashboardMapaTileLayer | undefined = validTileLayers.includes(raw.mapTileLayer)
    ? raw.mapTileLayer
    : undefined;

  return {
    metricMode,
    dateRangeMode,
    customDays,
    fechaInicio: typeof raw.fechaInicio === 'string' ? raw.fechaInicio.trim() : '',
    fechaFin: typeof raw.fechaFin === 'string' ? raw.fechaFin.trim() : '',
    filterTipo: typeof raw.filterTipo === 'string' ? raw.filterTipo.trim() : '',
    filterCategoria: typeof raw.filterCategoria === 'string' ? raw.filterCategoria.trim() : '',
    filterSeccional: typeof raw.filterSeccional === 'string' ? raw.filterSeccional.trim() : '',
    filterDepartamento:
      typeof raw.filterDepartamento === 'string' ? raw.filterDepartamento.trim() : '',
    topLimit,
    refreshIntervalSec,
    showLastUpdated: raw.showLastUpdated !== false,
    showLinkToModule: raw.showLinkToModule !== false,
    ...(mapRecentHours !== undefined ? { mapRecentHours } : {}),
    ...(mapRecentMaxCount !== undefined ? { mapRecentMaxCount } : {}),
    ...(mapMaxMarkers !== undefined ? { mapMaxMarkers } : {}),
    ...(mapTileLayer !== undefined ? { mapTileLayer } : {}),
  };
}

export interface DashboardSectionConfig {
  id: string;
  type: DashboardSectionType;
  label: string;
  category: DashboardSectionCategory;
  visible: boolean;
  audience: AudienceRule;
  locked?: boolean; // Los bloques base pueden ocultarse pero no borrarse accidentalmente
  title?: string;
  subtitle?: string;
  eyebrow?: string;
  body?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  secondaryText?: string;
  tone?: 'esmeralda' | 'pizarra' | 'azul' | 'ambar';
  columns?: 1 | 2 | 3 | 4;
  compact?: boolean;
  items?: DashboardContentItem[];
  emergenciaConfig?: DashboardEmergenciaWidgetConfig;
  customStyle?: DashboardWidgetCustomStyle;
}

export interface DashboardBuilderConfig {
  version: number;
  updatedAt?: string;
  updatedBy?: string;
  sections: DashboardSectionConfig[];
}

const LS_KEY = 'cvs_dashboard_builder_config_v1';

export const BUILTIN_ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  superadmin: 'Super Admin',
  director: 'Director de Seccional',
  subdirector: 'Subdirector',
  coordinador: 'Coordinador',
  logistica: 'Logística',
  secretaria: 'Secretaría',
  socorrista: 'Socorrista (Carnet)',
  usuario: 'Usuario General',
};

export function formatRoleLabel(role: string): string {
  const key = String(role || '').trim().toLowerCase();
  if (BUILTIN_ROLE_LABELS[key]) return BUILTIN_ROLE_LABELS[key];
  return key
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function normalizeAudienceRule(raw: any): AudienceRule {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AUDIENCE_RULE };
  }
  const mode: AudienceMode =
    raw.mode === 'incluir' || raw.mode === 'excluir' || raw.mode === 'todos' ? raw.mode : 'todos';
  const accountTypes: AccountTypeKey[] = Array.isArray(raw.accountTypes)
    ? raw.accountTypes.filter((v: any): v is AccountTypeKey => v === 'sistema' || v === 'socorrista')
    : [];
  const roles: string[] = Array.isArray(raw.roles)
    ? Array.from(new Set(raw.roles.map((r: any) => String(r || '').trim().toLowerCase()).filter(Boolean)))
    : [];
  return { mode, accountTypes, roles };
}

export function matchesAudience(rule: AudienceRule | undefined | null, ctx: AudienceContext): boolean {
  const safe = normalizeAudienceRule(rule);
  if (safe.mode === 'todos') return true;

  const userRole = String(ctx.role || '').trim().toLowerCase();
  const userAccountType: AccountTypeKey = ctx.tipoCuenta === 'socorrista' ? 'socorrista' : 'sistema';

  const hasAccountFilter = safe.accountTypes.length > 0;
  const hasRoleFilter = safe.roles.length > 0;

  if (!hasAccountFilter && !hasRoleFilter) {
    return safe.mode === 'excluir';
  }

  const matchedAccount = hasAccountFilter && safe.accountTypes.includes(userAccountType);
  const matchedRole =
    hasRoleFilter &&
    (safe.roles.includes(userRole) || (ctx.isSuperAdmin && safe.roles.includes('admin')));

  const isTarget = matchedAccount || matchedRole;

  if (safe.mode === 'incluir') {
    return isTarget;
  }
  // mode === 'excluir'
  return !isTarget;
}

export function describeAudienceRule(rule: AudienceRule | undefined | null): string {
  const safe = normalizeAudienceRule(rule);
  if (safe.mode === 'todos') return 'Todos los usuarios';

  const parts: string[] = [];
  if (safe.accountTypes.includes('sistema')) parts.push('Usuarios del Sistema');
  if (safe.accountTypes.includes('socorrista')) parts.push('Socorristas (Carnet)');
  safe.roles.forEach((r) => parts.push(formatRoleLabel(r)));

  if (parts.length === 0) {
    return safe.mode === 'incluir' ? 'Ningún público seleccionado' : 'Todos los usuarios';
  }

  const prefix = safe.mode === 'incluir' ? 'Solo: ' : 'Oculto para: ';
  return `${prefix}${parts.join(', ')}`;
}

export function createDefaultDashboardBuilderConfig(): DashboardBuilderConfig {
  return {
    version: 1,
    sections: [
      {
        id: 'sec_hero_header',
        type: 'hero_header',
        label: 'Encabezado Institucional',
        category: 'institucional',
        visible: true,
        locked: true,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        eyebrow: 'Cruz Verde Salvadoreña',
        subtitle: 'Centro de Operaciones y Estadísticas',
        title: 'Dashboard Institucional',
        items: [
          {
            id: 'hero_online',
            key: 'online_counter',
            title: 'Indicador de personas conectadas en vivo',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
          {
            id: 'hero_date',
            key: 'official_date',
            title: 'Fecha oficial de El Salvador',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
        ],
      },
      {
        id: 'sec_banner_noticias',
        type: 'banner_noticias',
        label: 'Banner Slide de Noticias',
        category: 'comunidad',
        visible: true,
        locked: true,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        title: '',
      },
      {
        id: 'sec_countdown_eventos',
        type: 'countdown_eventos',
        label: 'Cuenta Regresiva de Eventos',
        category: 'comunidad',
        visible: true,
        locked: true,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        title: '',
      },
      {
        id: 'sec_anuncios_box',
        type: 'anuncios_box',
        label: 'Cuadro de Anuncios Oficiales',
        category: 'comunidad',
        visible: true,
        locked: true,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        eyebrow: 'Aviso Oficial',
      },
      {
        id: 'sec_ticker_noticias',
        type: 'ticker_noticias',
        label: 'Cintillo / Ticker de Noticias',
        category: 'comunidad',
        visible: true,
        locked: true,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        title: 'NOTICIAS CVS:',
      },
      {
        id: 'sec_kpi_widgets',
        type: 'kpi_widgets',
        label: 'Tarjetas de Estadísticas (KPIs)',
        category: 'operativo',
        visible: true,
        locked: true,
        columns: 3,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        title: '',
        subtitle: '',
        items: [
          {
            id: 'kpi_total',
            key: 'totalSocorristas',
            title: 'Total Elementos',
            subtitle: 'Personal registrado',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
          {
            id: 'kpi_activos',
            key: 'activos',
            title: 'Elementos Activos',
            subtitle: 'En servicio activo',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
          {
            id: 'kpi_inactivos',
            key: 'inactivos',
            title: 'Inactivos / Permiso',
            subtitle: 'Bajas temporales',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
          {
            id: 'kpi_seccionales',
            key: 'seccionalesActivas',
            title: 'Seccionales Activas',
            subtitle: 'Bases en El Salvador',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
          {
            id: 'kpi_cursos',
            key: 'cursosActivos',
            title: 'Cursos Impartidos',
            subtitle: 'Capacitaciones vigentes',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
          {
            id: 'kpi_certs',
            key: 'certsPorVencer',
            title: 'Certs. por Vencer',
            subtitle: 'Requieren renovación',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
        ],
      },
      {
        id: 'sec_junta_directiva',
        type: 'junta_directiva',
        label: 'Junta Directiva Nacional (JDN)',
        category: 'institucional',
        visible: true,
        locked: true,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        title: '',
      },
      {
        id: 'sec_graficas',
        type: 'graficas',
        label: 'Gráficas de Personal y Género',
        category: 'operativo',
        visible: true,
        locked: true,
        columns: 2,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        items: [
          {
            id: 'chart_seccional',
            key: 'elementos_seccional',
            title: 'Elementos por Seccional',
            subtitle: 'Distribución geográfica del personal',
            badge: 'Personal Activo',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
          {
            id: 'chart_genero',
            key: 'distribucion_genero',
            title: 'Distribución por Género',
            subtitle: 'Equidad e integración en la institución',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
        ],
      },
      {
        id: 'sec_cumple_aniversarios',
        type: 'cumple_aniversarios',
        label: 'Cumpleañeros y Aniversarios (Activos)',
        category: 'comunidad',
        visible: true,
        locked: true,
        columns: 2,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        items: [
          {
            id: 'panel_cumpleaneros',
            key: 'cumpleaneros',
            title: 'Cumpleañeros de {mes}',
            subtitle: 'Elementos activos celebrando este mes',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
          {
            id: 'panel_aniversarios',
            key: 'aniversarios',
            title: 'Aniversarios de {mes}',
            subtitle: 'Elementos activos en aniversario institucional',
            visible: true,
            audience: { ...DEFAULT_AUDIENCE_RULE },
          },
        ],
      },
      {
        id: 'sec_meritos',
        type: 'meritos',
        label: 'Méritos y Condecoraciones',
        category: 'comunidad',
        visible: true,
        locked: true,
        audience: { ...DEFAULT_AUDIENCE_RULE },
        title: 'Méritos y Condecoraciones Institucionales',
        subtitle: 'Reconocimientos al valor, misiones humanitarias y trayectoria del personal socorrista',
        eyebrow: 'Honor y Distinción',
        ctaLabel: 'Ver todos los méritos',
        ctaUrl: '/meritos',
      },
    ],
  };
}

export interface WidgetTemplateMeta {
  id?: string;
  type: DashboardSectionType;
  name: string;
  shortDesc: string;
  category: DashboardSectionCategory;
  isPro?: boolean;
  createSection: () => DashboardSectionConfig;
}

const makeId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

export const WIDGET_LIBRARY_TEMPLATES: WidgetTemplateMeta[] = [
  {
    type: 'mensaje_institucional',
    name: 'Mensaje Institucional',
    shortDesc: 'Hero o comunicado destacado con llamado a la acción para toda la comunidad.',
    category: 'comunidad',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_msg'),
      type: 'mensaje_institucional',
      label: 'Mensaje Institucional',
      category: 'comunidad',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      eyebrow: 'Mensaje de Presidencia',
      title: 'Unidos en servicio y vocación humanitaria',
      body: 'Gracias a cada elemento activo y seccional por su compromiso diario con el pueblo salvadoreño. Mantén tu perfil, certificaciones y carnets siempre al día.',
      ctaLabel: 'Ir a Mi Perfil',
      ctaUrl: '/mi-perfil',
      tone: 'esmeralda',
    }),
  },
  {
    type: 'accesos_rapidos',
    name: 'Accesos Rápidos',
    shortDesc: 'Tarjetas de navegación rápida con visibilidad individual por tipo de usuario.',
    category: 'operativo',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_links'),
      type: 'accesos_rapidos',
      label: 'Accesos Rápidos',
      category: 'operativo',
      visible: true,
      columns: 4,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Accesos Rápidos',
      subtitle: 'Herramientas frecuentes según tu función dentro de la institución',
      items: [
        {
          id: makeId('item'),
          title: 'Mi Perfil Socorrista',
          description: 'Consulta tu carnet, cursos y solicita actualización de datos',
          url: '/mi-perfil',
          icon: 'user',
          visible: true,
          audience: { mode: 'incluir', accountTypes: ['socorrista'], roles: [] },
        },
        {
          id: makeId('item'),
          title: 'Directorio Nacional',
          description: 'Contactos oficiales de seccionales y jefaturas',
          url: '/directorio',
          icon: 'phone',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
        {
          id: makeId('item'),
          title: 'Archivos y Formatos',
          description: 'Descarga manuales, reglamentos y documentos oficiales',
          url: '/archivos',
          icon: 'folder',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
        {
          id: makeId('item'),
          title: 'Solicitudes Logísticas',
          description: 'Gestiona vales de combustible y compras institucionales',
          url: '/solicitudes',
          icon: 'clipboard',
          visible: true,
          audience: { mode: 'incluir', accountTypes: ['sistema'], roles: ['admin', 'director'] },
        },
      ],
    }),
  },
  {
    type: 'mision_vision_valores',
    name: 'Misión, Visión y Valores',
    shortDesc: 'Identidad y principios humanitarios de Cruz Verde Salvadoreña.',
    category: 'institucional',
    createSection: () => ({
      id: makeId('sec_mvv'),
      type: 'mision_vision_valores',
      label: 'Misión, Visión y Valores',
      category: 'institucional',
      visible: true,
      columns: 3,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Nuestra Identidad Institucional',
      subtitle: 'Principios que guían cada atención prehospitalaria, rescate y servicio comunitario',
      items: [
        {
          id: makeId('item'),
          title: 'Misión',
          description: 'Brindar atención prehospitalaria, rescate y auxilio humanitario gratuito, oportuno y profesional a toda la población salvadoreña.',
          badge: 'Propósito',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
        {
          id: makeId('item'),
          title: 'Visión',
          description: 'Ser la institución de socorro referente en El Salvador por la excelencia técnica, disciplina y calidez humana de nuestros voluntarios.',
          badge: 'Horizonte',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
        {
          id: makeId('item'),
          title: 'Valores',
          description: 'Humanidad, voluntariado, disciplina, imparcialidad, respeto a la vida y trabajo en equipo en cada seccional del país.',
          badge: 'Principios',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
      ],
    }),
  },
  {
    type: 'telefonos_emergencia',
    name: 'Central y Teléfonos Clave',
    shortDesc: 'Directorio visible de emergencias, despacho central y canales operativos.',
    category: 'comunidad',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_tel'),
      type: 'telefonos_emergencia',
      label: 'Central y Teléfonos Clave',
      category: 'comunidad',
      visible: true,
      columns: 3,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Líneas de Emergencia y Despacho',
      subtitle: 'Números directos institucionales disponibles para coordinación operativa',
      items: [
        {
          id: makeId('item'),
          title: 'Central Nacional de Emergencias',
          valueText: '2284-5792',
          description: 'Despacho y coordinación de unidades 24/7',
          badge: '24 Horas',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
        {
          id: makeId('item'),
          title: 'Control de Combustible y Logística',
          valueText: '2284-5792 / 7695-7911',
          description: 'Autorizaciones y seguimiento operativo de flota',
          badge: 'Administración',
          visible: true,
          audience: { mode: 'incluir', accountTypes: ['sistema'], roles: ['admin', 'director'] },
        },
        {
          id: makeId('item'),
          title: 'Soporte del Sistema Institucional',
          valueText: 'Módulo Soporte',
          description: 'Asistencia con carnets, cuentas y accesos',
          url: '/soporte',
          badge: 'Mesa de Ayuda',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
      ],
    }),
  },
  {
    type: 'proximas_actividades',
    name: 'Agenda y Actividades',
    shortDesc: 'Calendario comunitario de jornadas, capacitaciones, planes operativos y simulacros.',
    category: 'comunidad',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_agenda'),
      type: 'proximas_actividades',
      label: 'Agenda y Actividades',
      category: 'comunidad',
      visible: true,
      columns: 3,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Próximas Actividades de la Comunidad',
      subtitle: 'Capacitaciones, jornadas médicas, simulacros y convocatorias institucionales',
      items: [
        {
          id: makeId('item'),
          title: 'Jornada de Actualización Prehospitalaria',
          dateText: 'Sábado · 08:00 AM',
          locationText: 'Base Central San Salvador',
          badge: 'Capacitación',
          description: 'Repaso de protocolos de trauma y estabilización en escena para elementos activos.',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
        {
          id: makeId('item'),
          title: 'Reunión Mensual de Directores de Seccional',
          dateText: 'Último domingo del mes · 09:00 AM',
          locationText: 'Salón Institucional / Virtual',
          badge: 'Directores',
          description: 'Evaluación operativa, liquidaciones y planificación del siguiente período.',
          visible: true,
          audience: { mode: 'incluir', accountTypes: ['sistema'], roles: ['admin', 'director'] },
        },
      ],
    }),
  },
  {
    type: 'reconocimiento_mes',
    name: 'Destacado del Mes',
    shortDesc: 'Espacio comunitario para resaltar a un socorrista, guardia o seccional ejemplar.',
    category: 'comunidad',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_destacado'),
      type: 'reconocimiento_mes',
      label: 'Destacado del Mes',
      category: 'comunidad',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      eyebrow: 'Orgullo Cruz Verde',
      title: 'Reconocimiento Comunitario del Mes',
      secondaryText: 'Seccional destacada por respuesta oportuna y disciplina operativa',
      body: 'Reconocemos la entrega, puntualidad en turnos y espíritu de servicio demostrado durante las emergencias cotidianas y planes operativos del mes.',
      tone: 'ambar',
    }),
  },
  {
    type: 'reglamento_recursos',
    name: 'Guías y Recursos',
    shortDesc: 'Lista curada de protocolos, manuales y enlaces útiles para la comunidad.',
    category: 'contenido',
    createSection: () => ({
      id: makeId('sec_recursos'),
      type: 'reglamento_recursos',
      label: 'Guías y Recursos',
      category: 'contenido',
      visible: true,
      columns: 2,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Recursos y Protocolos Institucionales',
      subtitle: 'Consulta rápida de documentación y lineamientos vigentes',
      items: [
        {
          id: makeId('item'),
          title: 'Manual de Uniformidad y Presentación',
          description: 'Normas oficiales de porte de uniforme e insignias por rango.',
          url: '/archivos',
          badge: 'Normativa',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
        {
          id: makeId('item'),
          title: 'Guía de Renovación y Verificación de Carnet',
          description: 'Pasos para mantener tu credencial institucional actualizada.',
          url: '/verificar',
          badge: 'Credenciales',
          visible: true,
          audience: { ...DEFAULT_AUDIENCE_RULE },
        },
      ],
    }),
  },
  {
    type: 'banner_texto_libre',
    name: 'Bloque Editorial / Aviso',
    shortDesc: 'Sección de texto libre personalizable para comunicados, notas o bienvenida.',
    category: 'contenido',
    createSection: () => ({
      id: makeId('sec_text'),
      type: 'banner_texto_libre',
      label: 'Bloque Editorial',
      category: 'contenido',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      eyebrow: 'Comunidad Cruz Verde',
      title: 'Título del bloque personalizado',
      body: 'Escribe aquí un comunicado, recordatorio o mensaje especial para los usuarios seleccionados en la pestaña de Audiencia.',
      tone: 'pizarra',
    }),
  },
  {
    id: 'emerg_resumen_general',
    type: 'estadisticas_emergencias_widget',
    name: 'Emergencias: Resumen General',
    shortDesc: 'Cuadro en vivo con total de emergencias, atención efectiva, tránsito, médicas y rescates.',
    category: 'operativo',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_emerg_res'),
      type: 'estadisticas_emergencias_widget',
      label: 'Emergencias: Resumen General',
      category: 'operativo',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Resumen Operativo de Emergencias',
      subtitle: 'Atenciones reportadas en tiempo real desde la central',
      emergenciaConfig: {
        ...DEFAULT_EMERGENCIA_WIDGET_CONFIG,
        metricMode: 'resumen_general',
        dateRangeMode: 'este_mes',
        refreshIntervalSec: 300,
      },
    }),
  },
  {
    id: 'emerg_accidentes_transito',
    type: 'estadisticas_emergencias_widget',
    name: 'Emergencias: Accidentes de Tránsito',
    shortDesc: 'Indicador independiente de accidentes viales (moto, vehículo y atropellados).',
    category: 'operativo',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_emerg_acc'),
      type: 'estadisticas_emergencias_widget',
      label: 'Emergencias: Accidentes de Tránsito',
      category: 'operativo',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Accidentes de Tránsito Atendidos',
      subtitle: 'Desglose por motocicleta, vehículo y atropellado',
      emergenciaConfig: {
        ...DEFAULT_EMERGENCIA_WIDGET_CONFIG,
        metricMode: 'accidentes_transito',
        dateRangeMode: 'ultimos_7d',
        refreshIntervalSec: 300,
      },
    }),
  },
  {
    id: 'emerg_por_seccional',
    type: 'estadisticas_emergencias_widget',
    name: 'Emergencias por Seccional',
    shortDesc: 'Ranking en vivo de las seccionales con mayor número de atenciones en el período.',
    category: 'operativo',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_emerg_sec'),
      type: 'estadisticas_emergencias_widget',
      label: 'Emergencias por Seccional',
      category: 'operativo',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Atenciones por Seccional',
      subtitle: 'Ranking operativo según rango de fechas configurado',
      emergenciaConfig: {
        ...DEFAULT_EMERGENCIA_WIDGET_CONFIG,
        metricMode: 'por_seccional',
        dateRangeMode: 'este_mes',
        topLimit: 6,
        refreshIntervalSec: 300,
      },
    }),
  },
  {
    id: 'emerg_por_tipo',
    type: 'estadisticas_emergencias_widget',
    name: 'Emergencias por Tipo',
    shortDesc: 'Principales tipos de casos y emergencias atendidas en el período seleccionado.',
    category: 'operativo',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_emerg_tipo'),
      type: 'estadisticas_emergencias_widget',
      label: 'Emergencias por Tipo',
      category: 'operativo',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Emergencias por Tipo de Caso',
      subtitle: 'Incidencia clasificada en tiempo real',
      emergenciaConfig: {
        ...DEFAULT_EMERGENCIA_WIDGET_CONFIG,
        metricMode: 'por_tipo',
        dateRangeMode: 'este_mes',
        topLimit: 6,
        refreshIntervalSec: 300,
      },
    }),
  },
  {
    id: 'emerg_por_departamento',
    type: 'estadisticas_emergencias_widget',
    name: 'Emergencias por Departamento',
    shortDesc: 'Cobertura territorial en vivo de atenciones agrupadas por departamento.',
    category: 'operativo',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_emerg_depto'),
      type: 'estadisticas_emergencias_widget',
      label: 'Emergencias por Departamento',
      category: 'operativo',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Cobertura por Departamento',
      subtitle: 'Distribución geográfica de emergencias atendidas',
      emergenciaConfig: {
        ...DEFAULT_EMERGENCIA_WIDGET_CONFIG,
        metricMode: 'por_departamento',
        dateRangeMode: 'este_mes',
        topLimit: 6,
        refreshIntervalSec: 300,
      },
    }),
  },
  {
    id: 'emerg_fallecidos_rescates',
    type: 'estadisticas_emergencias_widget',
    name: 'Emergencias: Rescates, Incendios y Fallecidos',
    shortDesc: 'Resumen de eventos críticos: fallecidos, rescates técnicos, incendios y traslados.',
    category: 'operativo',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_emerg_crit'),
      type: 'estadisticas_emergencias_widget',
      label: 'Emergencias: Rescates y Fallecidos',
      category: 'operativo',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Rescates, Incendios y Fallecidos',
      subtitle: 'Monitoreo de intervenciones críticas y recuperaciones',
      emergenciaConfig: {
        ...DEFAULT_EMERGENCIA_WIDGET_CONFIG,
        metricMode: 'fallecidos_rescates',
        dateRangeMode: 'este_mes',
        refreshIntervalSec: 300,
      },
    }),
  },
  {
    id: 'emerg_mapa_en_vivo',
    type: 'estadisticas_emergencias_widget',
    name: 'Emergencias: Mapa en Vivo',
    shortDesc: 'Mapa geográfico de El Salvador con panel de nuevos ingresos y opción de pantalla completa.',
    category: 'operativo',
    isPro: true,
    createSection: () => ({
      id: makeId('sec_emerg_mapa'),
      type: 'estadisticas_emergencias_widget',
      label: 'Emergencias: Mapa en Vivo',
      category: 'operativo',
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
      title: 'Mapa de Emergencias en Vivo',
      subtitle: 'Ubicaciones recientes e ingresos actualizados en tiempo real',
      emergenciaConfig: {
        ...DEFAULT_EMERGENCIA_WIDGET_CONFIG,
        metricMode: 'mapa_en_vivo',
        dateRangeMode: 'ultimos_7d',
        refreshIntervalSec: 300,
      },
    }),
  },
];

export function mergeWithDefaultDashboardConfig(raw: any): DashboardBuilderConfig {
  const defaults = createDefaultDashboardBuilderConfig();
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sections) || raw.sections.length === 0) {
    return defaults;
  }

  const normalizedSections: DashboardSectionConfig[] = raw.sections
    .filter((s: any) => s && typeof s === 'object' && typeof s.id === 'string' && typeof s.type === 'string')
    .map((s: any) => {
      const defMatch = defaults.sections.find((d) => d.type === s.type && d.locked);
      const mergedItems: DashboardContentItem[] | undefined = Array.isArray(s.items)
        ? s.items.map((it: any) => ({
            id: String(it.id || makeId('item')),
            key: it.key ? String(it.key) : undefined,
            title: String(it.title ?? ''),
            subtitle: it.subtitle !== undefined ? String(it.subtitle) : undefined,
            description: it.description !== undefined ? String(it.description) : undefined,
            badge: it.badge !== undefined ? String(it.badge) : undefined,
            valueText: it.valueText !== undefined ? String(it.valueText) : undefined,
            url: it.url !== undefined ? String(it.url) : undefined,
            dateText: it.dateText !== undefined ? String(it.dateText) : undefined,
            locationText: it.locationText !== undefined ? String(it.locationText) : undefined,
            icon: it.icon !== undefined ? String(it.icon) : undefined,
            visible: it.visible !== false,
            audience: normalizeAudienceRule(it.audience),
          }))
        : defMatch?.items;

      return {
        id: String(s.id),
        type: s.type as DashboardSectionType,
        label: String(s.label || defMatch?.label || 'Sección'),
        category: (s.category || defMatch?.category || 'contenido') as DashboardSectionCategory,
        visible: s.visible !== false,
        locked: Boolean(s.locked ?? defMatch?.locked),
        audience: normalizeAudienceRule(s.audience),
        title: s.title !== undefined ? String(s.title) : defMatch?.title,
        subtitle: s.subtitle !== undefined ? String(s.subtitle) : defMatch?.subtitle,
        eyebrow: s.eyebrow !== undefined ? String(s.eyebrow) : defMatch?.eyebrow,
        body: s.body !== undefined ? String(s.body) : defMatch?.body,
        ctaLabel: s.ctaLabel !== undefined ? String(s.ctaLabel) : defMatch?.ctaLabel,
        ctaUrl: s.ctaUrl !== undefined ? String(s.ctaUrl) : defMatch?.ctaUrl,
        secondaryText: s.secondaryText !== undefined ? String(s.secondaryText) : defMatch?.secondaryText,
        tone: s.tone || defMatch?.tone,
        columns: s.columns || defMatch?.columns,
        compact: Boolean(s.compact),
        items: mergedItems,
        emergenciaConfig:
          s.type === 'estadisticas_emergencias_widget' || s.emergenciaConfig
            ? normalizeEmergenciaWidgetConfig(s.emergenciaConfig)
            : undefined,
        customStyle: normalizeWidgetCustomStyle(s.customStyle),
      };
    });

  // Asegurar que ningún bloque base nuevo falte si se añadiera en futuras versiones
  const existingTypes = new Set(normalizedSections.map((s) => s.type));
  defaults.sections.forEach((defSec) => {
    if (defSec.locked && !existingTypes.has(defSec.type)) {
      normalizedSections.push(defSec);
    }
  });

  return {
    version: Number(raw.version || 1),
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
    sections: normalizedSections,
  };
}

export function getCachedDashboardBuilderConfig(): DashboardBuilderConfig {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      return mergeWithDefaultDashboardConfig(JSON.parse(raw));
    }
  } catch {
    // ignore storage errors
  }
  return createDefaultDashboardBuilderConfig();
}

export async function fetchDashboardBuilderConfig(): Promise<DashboardBuilderConfig> {
  // 1. Intentar tabla dedicada dashboard_builder_settings (Migración 65)
  try {
    const { data, error } = await supabase
      .from('dashboard_builder_settings')
      .select('config, updated_at, updated_by_name')
      .eq('id', 'principal')
      .maybeSingle();

    if (!error && data?.config && typeof data.config === 'object' && Array.isArray((data.config as any).sections)) {
      const merged = mergeWithDefaultDashboardConfig({
        ...(data.config as any),
        updatedAt: data.updated_at || (data.config as any).updatedAt,
        updatedBy: data.updated_by_name || (data.config as any).updatedBy,
      });
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(merged));
      } catch {}
      return merged;
    }
  } catch {
    // Fallback a configuracion
  }

  // 2. Fallback a public.configuracion
  try {
    const { data, error } = await supabase
      .from('configuracion')
      .select('valor')
      .eq('clave', 'dashboard_builder_config')
      .maybeSingle();

    if (!error && data?.valor) {
      const parsed = typeof data.valor === 'string' ? JSON.parse(data.valor) : data.valor;
      const merged = mergeWithDefaultDashboardConfig(parsed);
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(merged));
      } catch {}
      return merged;
    }
  } catch {
    // Fallback a caché local o defaults
  }

  return getCachedDashboardBuilderConfig();
}

export async function saveDashboardBuilderConfig(
  config: DashboardBuilderConfig
): Promise<{ ok: boolean; via: 'rpc' | 'configuracion' | 'local'; error?: string }> {
  const payload: DashboardBuilderConfig = {
    ...config,
    version: 1,
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(LS_KEY, JSON.stringify(payload));
  } catch {}

  // 1. Intentar RPC segura de Migración 65
  try {
    const { data, error } = await supabase.rpc('save_dashboard_builder_config', {
      p_config: payload,
    });
    if (!error && data?.ok) {
      window.dispatchEvent(new Event('dashboard_builder_updated'));
      return { ok: true, via: 'rpc' };
    }
  } catch {
    // continuar con respaldo directo en public.configuracion
  }

  // 2. Respaldo directo en public.configuracion (funciona incluso antes de ejecutar Migración 65)
  try {
    const serialized = JSON.stringify(payload);
    const { data: existing } = await supabase
      .from('configuracion')
      .select('id')
      .eq('clave', 'dashboard_builder_config')
      .maybeSingle();

    if (existing?.id) {
      const { error } = await supabase
        .from('configuracion')
        .update({ valor: serialized })
        .eq('id', existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from('configuracion')
        .insert([{ clave: 'dashboard_builder_config', valor: serialized }]);
      if (error) throw error;
    }

    window.dispatchEvent(new Event('dashboard_builder_updated'));
    return { ok: true, via: 'configuracion' };
  } catch (err: any) {
    return {
      ok: false,
      via: 'local',
      error: err?.message || 'No se pudo guardar en Supabase. Ejecuta la Migración SQL 65.',
    };
  }
}

export function isSafeActionUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
