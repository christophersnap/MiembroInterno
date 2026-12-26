import { supabase } from './supabase';
import {
  AggregatedBucket,
  DatePresetKey,
  EmergenciasFilterState,
  EmergenciasValueAliases,
  ExecutiveEmergenciasSummary,
  MESES_LARGOS,
  NormalizedEmergencia,
  resolveDatePresetRange,
} from './emergenciasStats';

export type PdfOrientation = 'portrait' | 'landscape';
export type RedesOrientation = 'horizontal' | 'vertical';
export type RedesImageFormat = 'png' | 'jpg';
export type MapaTileLayer = 'google' | 'osm' | 'esri_street' | 'esri_sat' | 'topo';
export type DefaultFilterPreset =
  | Exclude<DatePresetKey, 'personalizado'>
  | 'rango_fijo';

export interface EmergenciasReportConfig {
  // Identidad institucional y doble logo
  institucionNombre: string;
  subtituloInstitucional: string;
  mostrarLogoIzquierdo: boolean;
  logoIzquierdoUrl: string; // vacío = usa logo principal del sistema (/logo.png o logos.dashboard)
  mostrarLogoDerecho: boolean;
  logoDerechoUrl: string; // dataURL o URL del logo secundario (ej. Escudo Nacional)
  etiquetaLogoDerecho: string;

  // Reporte PDF
  pdfTitulo: string;
  pdfSubtitulo: string;
  pdfPiePagina: string;
  pdfOrientacionDefault: PdfOrientation;
  pdfColorPrimario: string;
  pdfColorSecundario: string;
  pdfIncluirPunteoMediosDefault: boolean;

  // Campos dinámicos detectados de la API visibles en Reporte PDF y Consolidado Redes
  extraFieldsPdf: string[];
  extraFieldsRedes: string[];
  autoIncludeNewFieldsPdf: boolean;
  autoIncludeNewFieldsRedes: boolean;
  knownApiFields: string[];
  // Alias personalizados para renombrar valores recibidos de la API en reportes/gráficas
  valueAliases: EmergenciasValueAliases;

  // Filtro fijo inicial al abrir Estadísticas (optimiza consultas a la API)
  defaultFilterPreset: DefaultFilterPreset;
  defaultFechaInicio: string;
  defaultFechaFin: string;
  defaultSendToApi: boolean;

  // Mapa Geográfico en Vivo (sin API key requerida)
  mapaRecentHours: number;
  mapaRecentMaxCount: number;
  mapaMaxMarkers: number;
  mapaTileLayer: MapaTileLayer;

  // Consolidado Digital para Redes (Estilo iOS)
  redesTitulo: string;
  redesSubtitulo: string;
  redesOrientacionDefault: RedesOrientation;
  redesFormatoDefault: RedesImageFormat;
  redesEscalaDefault: 1 | 2 | 3;
  redesTemaPreset: string;

  // Colores base generales
  redesColorPrimario: string;
  redesColorSecundario: string;
  redesColorAcentoHero: string;
  redesColorAlerta: string;
  redesColorFondo: string;
  redesColorTarjeta: string;
  redesColorTitulos: string;
  redesColorTexto: string;
  redesColorTextoSecundario: string;
  redesColorFallecidosBg: string;

  // Colores individuales por tarjeta, cuadros internos, títulos y textos
  redesHeroBg: string;
  redesHeroText: string;
  redesTransitoBg: string;
  redesTransitoInnerBg: string;
  redesTransitoTitleColor: string;
  redesTransitoAccent: string;
  redesTransitoText: string;
  redesMedicasBg: string;
  redesMedicasInnerBg: string;
  redesMedicasTitleColor: string;
  redesMedicasAccent: string;
  redesMedicasText: string;
  redesRescatesBg: string;
  redesRescatesInnerBg: string;
  redesRescatesTitleColor: string;
  redesRescatesAccent: string;
  redesRescatesText: string;
  redesGinecoBg: string;
  redesGinecoTitleColor: string;
  redesGinecoAccent: string;
  redesGinecoText: string;
  redesServicioBg: string;
  redesServicioTitleColor: string;
  redesServicioAccent: string;
  redesServicioText: string;
  redesIncendiosBg: string;
  redesIncendiosTitleColor: string;
  redesIncendiosAccent: string;
  redesIncendiosText: string;
  redesMonitoreoBg: string;
  redesMonitoreoTitleColor: string;
  redesMonitoreoAccent: string;
  redesMonitoreoText: string;
  redesFalsaBg: string;
  redesFalsaTitleColor: string;
  redesFalsaAccent: string;
  redesFalsaText: string;
  redesFallecidosInnerBg: string;
  redesFallecidosTitleColor: string;
  redesFallecidosAccent: string;
  redesFallecidosText: string;
  redesGeneroBg: string;
  redesMujeresAccent: string;
  redesHombresAccent: string;
  redesGeneroText: string;
  redesRankingsBg: string;
  redesRankingsBarColor: string;
  redesRankingsTitleColor: string;
  redesRankingsText: string;
  redesFooterBg: string;
  redesFooterPhoneBg: string;
  redesFooterPhoneText: string;
  redesFooterNoteBg: string;

  // Visibilidad de bloques
  redesMostrarGenero: boolean;
  redesMostrarSeccionales: boolean;
  redesMostrarDepartamentos: boolean;
  redesMostrarEquipos: boolean;
  redesMostrarTipos: boolean;
  redesMostrarFallecidos: boolean;

  // Visibilidad de textos secundarios debajo de las cifras
  redesMostrarSubtextos: boolean;
  redesMostrarSubtextoHero: boolean;
  redesMostrarSubtextoRescates: boolean;
  redesMostrarSubtextoMicro: boolean;
  redesMostrarSubtextoFallecidos: boolean;

  // Pie institucional y redes sociales (con logos subibles por red)
  redesTelefonoEmergencia: string;
  redesSitioWeb: string;
  redesTwitter: string;
  redesFacebook: string;
  redesInstagram: string;
  redesTwitterLogoUrl: string;
  redesFacebookLogoUrl: string;
  redesInstagramLogoUrl: string;
  redesFuente: string;
}

export type RedesPresetColors = Pick<
  EmergenciasReportConfig,
  | 'redesColorPrimario'
  | 'redesColorSecundario'
  | 'redesColorAcentoHero'
  | 'redesColorAlerta'
  | 'redesColorFondo'
  | 'redesColorTarjeta'
  | 'redesColorTitulos'
  | 'redesColorTexto'
  | 'redesColorTextoSecundario'
  | 'redesColorFallecidosBg'
  | 'redesHeroBg'
  | 'redesHeroText'
  | 'redesTransitoBg'
  | 'redesTransitoInnerBg'
  | 'redesTransitoTitleColor'
  | 'redesTransitoAccent'
  | 'redesTransitoText'
  | 'redesMedicasBg'
  | 'redesMedicasInnerBg'
  | 'redesMedicasTitleColor'
  | 'redesMedicasAccent'
  | 'redesMedicasText'
  | 'redesRescatesBg'
  | 'redesRescatesInnerBg'
  | 'redesRescatesTitleColor'
  | 'redesRescatesAccent'
  | 'redesRescatesText'
  | 'redesGinecoBg'
  | 'redesGinecoTitleColor'
  | 'redesGinecoAccent'
  | 'redesGinecoText'
  | 'redesServicioBg'
  | 'redesServicioTitleColor'
  | 'redesServicioAccent'
  | 'redesServicioText'
  | 'redesIncendiosBg'
  | 'redesIncendiosTitleColor'
  | 'redesIncendiosAccent'
  | 'redesIncendiosText'
  | 'redesMonitoreoBg'
  | 'redesMonitoreoTitleColor'
  | 'redesMonitoreoAccent'
  | 'redesMonitoreoText'
  | 'redesFalsaBg'
  | 'redesFalsaTitleColor'
  | 'redesFalsaAccent'
  | 'redesFalsaText'
  | 'redesFallecidosInnerBg'
  | 'redesFallecidosTitleColor'
  | 'redesFallecidosAccent'
  | 'redesFallecidosText'
  | 'redesGeneroBg'
  | 'redesMujeresAccent'
  | 'redesHombresAccent'
  | 'redesGeneroText'
  | 'redesRankingsBg'
  | 'redesRankingsBarColor'
  | 'redesRankingsTitleColor'
  | 'redesRankingsText'
  | 'redesFooterBg'
  | 'redesFooterPhoneBg'
  | 'redesFooterPhoneText'
  | 'redesFooterNoteBg'
>;

export interface RedesColorPreset {
  id: string;
  name: string;
  description: string;
  colors: RedesPresetColors;
}

export const REDES_COLOR_PRESETS: RedesColorPreset[] = [
  {
    id: 'cruz_verde_ios',
    name: 'Cruz Verde iOS',
    description: 'Blanco limpio estilo iOS con esmeralda institucional y acento carmesí',
    colors: {
      redesColorPrimario: '#047857',
      redesColorSecundario: '#0F766E',
      redesColorAcentoHero: '#DC2626',
      redesColorAlerta: '#D97706',
      redesColorFondo: '#F2F2F7',
      redesColorTarjeta: '#FFFFFF',
      redesColorTitulos: '#0F172A',
      redesColorTexto: '#0F172A',
      redesColorTextoSecundario: '#64748B',
      redesColorFallecidosBg: '#111827',
      redesHeroBg: '#DC2626',
      redesHeroText: '#FFFFFF',
      redesTransitoBg: '#FFFFFF',
      redesTransitoInnerBg: '#ECFDF5',
      redesTransitoTitleColor: '#475569',
      redesTransitoAccent: '#047857',
      redesTransitoText: '#0F172A',
      redesMedicasBg: '#FFFFFF',
      redesMedicasInnerBg: '#F0FDFA',
      redesMedicasTitleColor: '#475569',
      redesMedicasAccent: '#0F766E',
      redesMedicasText: '#0F172A',
      redesRescatesBg: '#FFFFFF',
      redesRescatesInnerBg: '#ECFDF5',
      redesRescatesTitleColor: '#475569',
      redesRescatesAccent: '#047857',
      redesRescatesText: '#0F172A',
      redesGinecoBg: '#FFFFFF',
      redesGinecoTitleColor: '#475569',
      redesGinecoAccent: '#0F766E',
      redesGinecoText: '#0F172A',
      redesServicioBg: '#FFFFFF',
      redesServicioTitleColor: '#475569',
      redesServicioAccent: '#047857',
      redesServicioText: '#0F172A',
      redesIncendiosBg: '#FFFFFF',
      redesIncendiosTitleColor: '#475569',
      redesIncendiosAccent: '#DC2626',
      redesIncendiosText: '#0F172A',
      redesMonitoreoBg: '#FFFFFF',
      redesMonitoreoTitleColor: '#475569',
      redesMonitoreoAccent: '#047857',
      redesMonitoreoText: '#0F172A',
      redesFalsaBg: '#FFFBEB',
      redesFalsaTitleColor: '#B45309',
      redesFalsaAccent: '#D97706',
      redesFalsaText: '#78350F',
      redesFallecidosInnerBg: '#1F2937',
      redesFallecidosTitleColor: '#CBD5E1',
      redesFallecidosAccent: '#EF4444',
      redesFallecidosText: '#FFFFFF',
      redesGeneroBg: '#FFFFFF',
      redesMujeresAccent: '#0F766E',
      redesHombresAccent: '#047857',
      redesGeneroText: '#0F172A',
      redesRankingsBg: '#FFFFFF',
      redesRankingsBarColor: '#047857',
      redesRankingsTitleColor: '#0F172A',
      redesRankingsText: '#0F172A',
      redesFooterBg: '#FFFFFF',
      redesFooterPhoneBg: '#DC2626',
      redesFooterPhoneText: '#FFFFFF',
      redesFooterNoteBg: '#ECFDF5',
    },
  },
  {
    id: 'cruz_verde_clasico',
    name: 'Verde Institucional Sólido',
    description: 'Tarjetas verdes sólidas inspiradas en el consolidado histórico con acabado iOS',
    colors: {
      redesColorPrimario: '#15803D',
      redesColorSecundario: '#166534',
      redesColorAcentoHero: '#B91C1C',
      redesColorAlerta: '#F59E0B',
      redesColorFondo: '#F3F4F6',
      redesColorTarjeta: '#FFFFFF',
      redesColorTitulos: '#0F172A',
      redesColorTexto: '#0F172A',
      redesColorTextoSecundario: '#64748B',
      redesColorFallecidosBg: '#09090B',
      redesHeroBg: '#B91C1C',
      redesHeroText: '#FFFFFF',
      redesTransitoBg: '#15803D',
      redesTransitoInnerBg: '#166534',
      redesTransitoTitleColor: '#DCFCE7',
      redesTransitoAccent: '#FFFFFF',
      redesTransitoText: '#FFFFFF',
      redesMedicasBg: '#15803D',
      redesMedicasInnerBg: '#166534',
      redesMedicasTitleColor: '#DCFCE7',
      redesMedicasAccent: '#FFFFFF',
      redesMedicasText: '#FFFFFF',
      redesRescatesBg: '#15803D',
      redesRescatesInnerBg: '#166534',
      redesRescatesTitleColor: '#DCFCE7',
      redesRescatesAccent: '#FFFFFF',
      redesRescatesText: '#FFFFFF',
      redesGinecoBg: '#15803D',
      redesGinecoTitleColor: '#DCFCE7',
      redesGinecoAccent: '#FFFFFF',
      redesGinecoText: '#FFFFFF',
      redesServicioBg: '#15803D',
      redesServicioTitleColor: '#DCFCE7',
      redesServicioAccent: '#FFFFFF',
      redesServicioText: '#FFFFFF',
      redesIncendiosBg: '#15803D',
      redesIncendiosTitleColor: '#DCFCE7',
      redesIncendiosAccent: '#FFFFFF',
      redesIncendiosText: '#FFFFFF',
      redesMonitoreoBg: '#15803D',
      redesMonitoreoTitleColor: '#DCFCE7',
      redesMonitoreoAccent: '#FFFFFF',
      redesMonitoreoText: '#FFFFFF',
      redesFalsaBg: '#F59E0B',
      redesFalsaTitleColor: '#FEF3C7',
      redesFalsaAccent: '#FFFFFF',
      redesFalsaText: '#FFFFFF',
      redesFallecidosInnerBg: '#18181B',
      redesFallecidosTitleColor: '#D4D4D8',
      redesFallecidosAccent: '#EF4444',
      redesFallecidosText: '#FFFFFF',
      redesGeneroBg: '#FFFFFF',
      redesMujeresAccent: '#16A34A',
      redesHombresAccent: '#15803D',
      redesGeneroText: '#0F172A',
      redesRankingsBg: '#FFFFFF',
      redesRankingsBarColor: '#15803D',
      redesRankingsTitleColor: '#0F172A',
      redesRankingsText: '#0F172A',
      redesFooterBg: '#FFFFFF',
      redesFooterPhoneBg: '#DC2626',
      redesFooterPhoneText: '#FFFFFF',
      redesFooterNoteBg: '#F1F5F9',
    },
  },
  {
    id: 'azul_ejecutivo_ios',
    name: 'Azul Institucional iOS',
    description: 'Estética limpia tipo Apple Health / reporte ejecutivo moderno',
    colors: {
      redesColorPrimario: '#0369A1',
      redesColorSecundario: '#0D9488',
      redesColorAcentoHero: '#DC2626',
      redesColorAlerta: '#D97706',
      redesColorFondo: '#F1F5F9',
      redesColorTarjeta: '#FFFFFF',
      redesColorTitulos: '#0F172A',
      redesColorTexto: '#0F172A',
      redesColorTextoSecundario: '#64748B',
      redesColorFallecidosBg: '#0F172A',
      redesHeroBg: '#DC2626',
      redesHeroText: '#FFFFFF',
      redesTransitoBg: '#FFFFFF',
      redesTransitoInnerBg: '#F0F9FF',
      redesTransitoTitleColor: '#475569',
      redesTransitoAccent: '#0369A1',
      redesTransitoText: '#0F172A',
      redesMedicasBg: '#FFFFFF',
      redesMedicasInnerBg: '#F0FDFA',
      redesMedicasTitleColor: '#475569',
      redesMedicasAccent: '#0D9488',
      redesMedicasText: '#0F172A',
      redesRescatesBg: '#FFFFFF',
      redesRescatesInnerBg: '#EFF6FF',
      redesRescatesTitleColor: '#475569',
      redesRescatesAccent: '#1D4ED8',
      redesRescatesText: '#0F172A',
      redesGinecoBg: '#FFFFFF',
      redesGinecoTitleColor: '#475569',
      redesGinecoAccent: '#0D9488',
      redesGinecoText: '#0F172A',
      redesServicioBg: '#FFFFFF',
      redesServicioTitleColor: '#475569',
      redesServicioAccent: '#0369A1',
      redesServicioText: '#0F172A',
      redesIncendiosBg: '#FFFFFF',
      redesIncendiosTitleColor: '#475569',
      redesIncendiosAccent: '#DC2626',
      redesIncendiosText: '#0F172A',
      redesMonitoreoBg: '#FFFFFF',
      redesMonitoreoTitleColor: '#475569',
      redesMonitoreoAccent: '#0369A1',
      redesMonitoreoText: '#0F172A',
      redesFalsaBg: '#FFFBEB',
      redesFalsaTitleColor: '#B45309',
      redesFalsaAccent: '#D97706',
      redesFalsaText: '#78350F',
      redesFallecidosInnerBg: '#1E293B',
      redesFallecidosTitleColor: '#CBD5E1',
      redesFallecidosAccent: '#EF4444',
      redesFallecidosText: '#FFFFFF',
      redesGeneroBg: '#FFFFFF',
      redesMujeresAccent: '#0D9488',
      redesHombresAccent: '#0369A1',
      redesGeneroText: '#0F172A',
      redesRankingsBg: '#FFFFFF',
      redesRankingsBarColor: '#0369A1',
      redesRankingsTitleColor: '#0F172A',
      redesRankingsText: '#0F172A',
      redesFooterBg: '#FFFFFF',
      redesFooterPhoneBg: '#DC2626',
      redesFooterPhoneText: '#FFFFFF',
      redesFooterNoteBg: '#E0F2FE',
    },
  },
  {
    id: 'grafito_nocturno_ios',
    name: 'Modo Oscuro iOS',
    description: 'Tarjetas elevadas en grafito profundo ideales para pantallas y redes nocturnas',
    colors: {
      redesColorPrimario: '#10B981',
      redesColorSecundario: '#14B8A6',
      redesColorAcentoHero: '#EF4444',
      redesColorAlerta: '#F59E0B',
      redesColorFondo: '#0B1120',
      redesColorTarjeta: '#162033',
      redesColorTitulos: '#F8FAFC',
      redesColorTexto: '#F8FAFC',
      redesColorTextoSecundario: '#94A3B8',
      redesColorFallecidosBg: '#020617',
      redesHeroBg: '#DC2626',
      redesHeroText: '#FFFFFF',
      redesTransitoBg: '#162033',
      redesTransitoInnerBg: '#1E2D45',
      redesTransitoTitleColor: '#94A3B8',
      redesTransitoAccent: '#10B981',
      redesTransitoText: '#F8FAFC',
      redesMedicasBg: '#162033',
      redesMedicasInnerBg: '#1A2D3E',
      redesMedicasTitleColor: '#94A3B8',
      redesMedicasAccent: '#14B8A6',
      redesMedicasText: '#F8FAFC',
      redesRescatesBg: '#162033',
      redesRescatesInnerBg: '#1E2D45',
      redesRescatesTitleColor: '#94A3B8',
      redesRescatesAccent: '#34D399',
      redesRescatesText: '#F8FAFC',
      redesGinecoBg: '#162033',
      redesGinecoTitleColor: '#94A3B8',
      redesGinecoAccent: '#2DD4BF',
      redesGinecoText: '#F8FAFC',
      redesServicioBg: '#162033',
      redesServicioTitleColor: '#94A3B8',
      redesServicioAccent: '#10B981',
      redesServicioText: '#F8FAFC',
      redesIncendiosBg: '#162033',
      redesIncendiosTitleColor: '#94A3B8',
      redesIncendiosAccent: '#F87171',
      redesIncendiosText: '#F8FAFC',
      redesMonitoreoBg: '#162033',
      redesMonitoreoTitleColor: '#94A3B8',
      redesMonitoreoAccent: '#34D399',
      redesMonitoreoText: '#F8FAFC',
      redesFalsaBg: '#2A2111',
      redesFalsaTitleColor: '#FCD34D',
      redesFalsaAccent: '#F59E0B',
      redesFalsaText: '#FEF3C7',
      redesFallecidosInnerBg: '#0F172A',
      redesFallecidosTitleColor: '#94A3B8',
      redesFallecidosAccent: '#EF4444',
      redesFallecidosText: '#FFFFFF',
      redesGeneroBg: '#162033',
      redesMujeresAccent: '#14B8A6',
      redesHombresAccent: '#10B981',
      redesGeneroText: '#F8FAFC',
      redesRankingsBg: '#162033',
      redesRankingsBarColor: '#10B981',
      redesRankingsTitleColor: '#F8FAFC',
      redesRankingsText: '#F8FAFC',
      redesFooterBg: '#162033',
      redesFooterPhoneBg: '#DC2626',
      redesFooterPhoneText: '#FFFFFF',
      redesFooterNoteBg: '#1E293B',
    },
  },
];

export const DEFAULT_REPORT_CONFIG: EmergenciasReportConfig = {
  institucionNombre: 'CRUZ VERDE SALVADOREÑA',
  subtituloInstitucional: 'CENTRO ESTADÍSTICO DE EMERGENCIAS',
  mostrarLogoIzquierdo: true,
  logoIzquierdoUrl: '',
  mostrarLogoDerecho: true,
  logoDerechoUrl: '',
  etiquetaLogoDerecho: 'Logo institucional derecho',

  pdfTitulo: 'Informe Estadístico de Emergencias Atendidas',
  pdfSubtitulo: '',
  pdfPiePagina: 'Cruz Verde Salvadoreña · Centro Estadístico de Emergencias',
  pdfOrientacionDefault: 'portrait',
  pdfColorPrimario: '#047857',
  pdfColorSecundario: '#0F766E',
  pdfIncluirPunteoMediosDefault: true,

  extraFieldsPdf: [],
  extraFieldsRedes: [],
  autoIncludeNewFieldsPdf: false,
  autoIncludeNewFieldsRedes: false,
  knownApiFields: [],
  valueAliases: {},

  defaultFilterPreset: 'todo',
  defaultFechaInicio: '',
  defaultFechaFin: '',
  defaultSendToApi: true,

  mapaRecentHours: 24,
  mapaRecentMaxCount: 150,
  mapaMaxMarkers: 450,
  mapaTileLayer: 'osm',

  redesTitulo: 'Consolidado de Emergencias Atendidas',
  redesSubtitulo: 'PLAN OPERATIVO INSTITUCIONAL',
  redesOrientacionDefault: 'horizontal',
  redesFormatoDefault: 'png',
  redesEscalaDefault: 2,
  redesTemaPreset: 'cruz_verde_ios',
  ...REDES_COLOR_PRESETS[0].colors,
  redesMostrarGenero: true,
  redesMostrarSeccionales: true,
  redesMostrarDepartamentos: true,
  redesMostrarEquipos: true,
  redesMostrarTipos: true,
  redesMostrarFallecidos: true,
  redesMostrarSubtextos: true,
  redesMostrarSubtextoHero: true,
  redesMostrarSubtextoRescates: true,
  redesMostrarSubtextoMicro: true,
  redesMostrarSubtextoFallecidos: true,
  redesTelefonoEmergencia: '2284-5792',
  redesSitioWeb: 'www.cruzverdesv.org',
  redesTwitter: '@CvsOficial',
  redesFacebook: 'Cruz Verde Salvadoreña',
  redesInstagram: '@CruzVerdeOficialSv',
  redesTwitterLogoUrl: '',
  redesFacebookLogoUrl: '',
  redesInstagramLogoUrl: '',
  redesFuente: 'Fuente: Cruz Verde Salvadoreña',
};

const LOCAL_REPORT_CONFIG_KEY = 'cvs_estadisticas_emergencias_report_config_v1';

function readLocalReportConfig(): EmergenciasReportConfig {
  try {
    const raw = localStorage.getItem(LOCAL_REPORT_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_REPORT_CONFIG };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { ...DEFAULT_REPORT_CONFIG, ...parsed };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_REPORT_CONFIG };
}

function writeLocalReportConfig(cfg: EmergenciasReportConfig): void {
  try {
    localStorage.setItem(LOCAL_REPORT_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedEmergenciasReportConfig(): EmergenciasReportConfig {
  return readLocalReportConfig();
}

export function resolveDefaultEmergenciasFilterRange(
  cfg: Pick<
    EmergenciasReportConfig,
    'defaultFilterPreset' | 'defaultFechaInicio' | 'defaultFechaFin'
  >
): { preset: DatePresetKey; fechaInicio: string; fechaFin: string } {
  const rawPreset = cfg.defaultFilterPreset || 'todo';
  if (rawPreset === 'rango_fijo') {
    const start = String(cfg.defaultFechaInicio || '').trim();
    const end = String(cfg.defaultFechaFin || '').trim();
    if (!start && !end) {
      return { preset: 'todo', fechaInicio: '', fechaFin: '' };
    }
    return {
      preset: 'personalizado',
      fechaInicio: start,
      fechaFin: end,
    };
  }
  const range = resolveDatePresetRange(rawPreset);
  return {
    preset: rawPreset,
    fechaInicio: range.fechaInicio,
    fechaFin: range.fechaFin,
  };
}

export async function loadEmergenciasReportConfig(): Promise<{
  config: EmergenciasReportConfig;
  source: 'supabase' | 'local';
  updatedAt?: string | null;
  updatedByNombre?: string | null;
}> {
  try {
    const { data, error } = await supabase
      .from('estadisticas_emergencias_reporte_config')
      .select('config, updated_at, updated_by_nombre')
      .eq('id', 1)
      .maybeSingle();

    if (!error && data && data.config && typeof data.config === 'object') {
      const merged: EmergenciasReportConfig = {
        ...DEFAULT_REPORT_CONFIG,
        ...(data.config as Partial<EmergenciasReportConfig>),
      };
      writeLocalReportConfig(merged);
      return {
        config: merged,
        source: 'supabase',
        updatedAt: data.updated_at || null,
        updatedByNombre: data.updated_by_nombre || null,
      };
    }
  } catch {
    // fallback to localStorage
  }
  return {
    config: readLocalReportConfig(),
    source: 'local',
    updatedAt: null,
    updatedByNombre: null,
  };
}

export async function saveEmergenciasReportConfig(
  cfg: EmergenciasReportConfig,
  user?: { id?: string | null; name?: string | null }
): Promise<{ savedToDb: boolean; errorMessage?: string }> {
  writeLocalReportConfig(cfg);
  const notifyUpdated = () => {
    try {
      window.dispatchEvent(new Event('emergencias_report_config_updated'));
    } catch {}
  };
  try {
    const { error } = await supabase
      .from('estadisticas_emergencias_reporte_config')
      .upsert(
        {
          id: 1,
          config: cfg,
          updated_by: user?.id || null,
          updated_by_nombre: user?.name || 'Administrador',
        },
        { onConflict: 'id' }
      );

    notifyUpdated();
    if (!error) {
      return { savedToDb: true };
    }
    return { savedToDb: false, errorMessage: error.message };
  } catch (err: any) {
    notifyUpdated();
    return { savedToDb: false, errorMessage: err?.message };
  }
}

/**
 * Convierte un color hexadecimal (#RRGGBB) en tupla RGB para jsPDF o Canvas.
 */
export function hexToRgbTuple(
  hex: string,
  fallback: [number, number, number] = [4, 120, 87]
): [number, number, number] {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return fallback;
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgbTuple(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function isDarkHex(hex: string): boolean {
  const [r, g, b] = hexToRgbTuple(hex, [255, 255, 255]);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.48;
}

/**
 * Comprime una imagen subida por el usuario (logo) a DataURL PNG nítido (máx 420x420)
 * para almacenarla de forma liviana y evitar problemas de CORS en jsPDF y Canvas 2D.
 */
export async function compressLogoFileToDataUrl(file: File, maxSize = 420): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'));
      img.onload = () => {
        const ratio = Math.min(1, maxSize / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || maxSize) * ratio));
        const h = Math.max(1, Math.round((img.naturalHeight || maxSize) * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen en el navegador.'));
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// --- Formato oficial de rango de fecha y horas para PDF y Consolidado Digital ---
function formatIsoDateHuman(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!match) return iso || '—';
  const y = match[1];
  const mIdx = parseInt(match[2], 10) - 1;
  const d = match[3];
  const monthName = MESES_LARGOS[mIdx] || match[2];
  return `${d} de ${monthName} de ${y}`;
}

function formatIsoDateShort(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!match) return iso || '—';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export interface ReportDateTimeRangeInfo {
  startDateISO: string;
  endDateISO: string;
  startTime: string;
  endTime: string;
  hasExplicitHourFilter: boolean;
  shortLabel: string;
  formalNote: string;
  hourFilterNote: string | null;
}

/**
 * Calcula el rango completo de fechas y horas para mostrar en reportes PDF y Consolidado Digital.
 * Prioriza el filtro de fecha/hora configurado por el usuario y se complementa con los
 * timestamps reales (FECHA DE SALIDA) de los registros filtrados.
 */
export function formatReportDateTimeRange(
  records: NormalizedEmergencia[],
  filters: EmergenciasFilterState
): ReportDateTimeRangeInfo {
  let minStamp = '';
  let maxStamp = '';
  let minDate = '';
  let maxDate = '';
  let minTime = '';
  let maxTime = '';

  for (const r of records) {
    if (!r.fechaISO) continue;
    const t = r.hora24 || '00:00';
    const stamp = `${r.fechaISO} ${t}`;
    if (!minStamp || stamp < minStamp) {
      minStamp = stamp;
      minDate = r.fechaISO;
      minTime = r.hora24 || '';
    }
    if (!maxStamp || stamp > maxStamp) {
      maxStamp = stamp;
      maxDate = r.fechaISO;
      maxTime = r.hora24 || '';
    }
  }

  const startDateISO = filters.fechaInicio || minDate;
  const endDateISO = filters.fechaFin || maxDate;

  const hasExplicitHourFilter = Boolean(filters.horaInicio || filters.horaFin);
  const startTime = filters.horaInicio || minTime || '00:00';
  const endTime = filters.horaFin || maxTime || '23:59';

  if (!startDateISO && !endDateISO) {
    return {
      startDateISO: '',
      endDateISO: '',
      startTime,
      endTime,
      hasExplicitHourFilter,
      shortLabel: hasExplicitHourFilter
        ? `Horario ${startTime} h — ${endTime} h`
        : 'Todos los registros disponibles',
      formalNote: hasExplicitHourFilter
        ? `Datos obtenidos en la franja horaria de ${startTime} horas a ${endTime} horas.`
        : 'Datos obtenidos del registro histórico disponible.',
      hourFilterNote: hasExplicitHourFilter ? `${startTime} h a ${endTime} h` : null,
    };
  }

  const sameDay = startDateISO && endDateISO && startDateISO === endDateISO;

  let shortLabel = '';
  let formalNote = '';

  if (sameDay) {
    shortLabel = `${formatIsoDateShort(startDateISO)} · ${startTime} h a ${endTime} h`;
    formalNote = `Datos obtenidos desde las ${startTime} horas hasta las ${endTime} horas del ${formatIsoDateHuman(startDateISO)}`;
  } else {
    shortLabel = `${formatIsoDateShort(startDateISO)} ${startTime} h — ${formatIsoDateShort(endDateISO)} ${endTime} h`;
    formalNote = `Datos obtenidos desde las ${startTime} horas del ${formatIsoDateHuman(startDateISO)} hasta las ${endTime} horas del ${formatIsoDateHuman(endDateISO)}`;
  }

  const hourFilterNote = hasExplicitHourFilter
    ? `Franja horaria filtrada: ${filters.horaInicio || '00:00'} h a ${filters.horaFin || '23:59'} h`
    : null;

  return {
    startDateISO,
    endDateISO,
    startTime,
    endTime,
    hasExplicitHourFilter,
    shortLabel,
    formalNote,
    hourFilterNote,
  };
}

// --- Agregación exacta para Consolidado Digital Redes (100% basado en los 51 tipos reales de la API) ---
export interface ConsolidadoSubMetric {
  label: string;
  count: number;
}

export interface ConsolidadoRedesData {
  totalCasos: number;
  atencionesEfectivas: number;
  efectividadPct: number;
  mujeres: number;
  hombres: number;
  ndGenero: number;
  mujeresPct: number;
  hombresPct: number;

  // Bloque 1: Accidentes de Tránsito
  transitoTotal: number;
  transitoSubs: ConsolidadoSubMetric[];

  // Bloque 2: Emergencias Médicas y Trauma
  medicasTotal: number;
  medicasSubs: ConsolidadoSubMetric[];

  // Bloque 3: Rescates
  rescatesTotal: number;
  rescatesSubs: ConsolidadoSubMetric[];

  // Bloque 4: Operaciones / Micro-tarjetas
  ginecoobstetrico: number;
  servicioSocialYAmbulancia: number;
  ambulanciasCount: number;
  servicioSocialCount: number;
  monitoreoYRiesgos: number;
  falsaAlarma: number;
  incendiosTotal: number;
  incendiosSubs: ConsolidadoSubMetric[];

  // Bloque 5: Fallecidos y Recuperación
  fallecidosTotal: number;
  fallecidosSubs: ConsolidadoSubMetric[];

  // Rankings limpios
  topSeccionales: AggregatedBucket[];
  topDepartamentos: AggregatedBucket[];
  topEquipos: AggregatedBucket[];
  topTipos: AggregatedBucket[];

  // Rango de fecha + hora
  dateRange: ReportDateTimeRangeInfo;
}

export function computeConsolidadoRedesData(
  records: NormalizedEmergencia[],
  summary: ExecutiveEmergenciasSummary,
  filters: EmergenciasFilterState
): ConsolidadoRedesData {
  // Accidentes de tránsito (vivos/atenciones y no atendidos; fallecidos de tránsito van en bloque Fallecidos)
  let accTransito = 0;
  let accNoAtendido = 0;
  let accAtropellado = 0;
  let rescateVehicular = 0;

  // Emergencias médicas y trauma
  let emMedica = 0;
  let caidaAltura = 0;
  let traumaHeridas = 0;
  let otrosMedicos = 0;

  // Rescates
  let rescateVertical = 0;
  let rescateAcuaticoSimple = 0;
  let rescateAcuaticoProfundo = 0;
  let rescateAnimalesOtros = 0;

  // Micro-tarjetas operativas
  let ginecoobstetrico = 0;
  let ambulanciasCount = 0;
  let servicioSocialCount = 0;
  let monitoreoYRiesgos = 0;
  let falsaAlarma = 0;

  // Incendios
  let incEstructural = 0;
  let incForestal = 0;
  let incVehiculo = 0;

  // Fallecidos / Recuperación
  let fallEm = 0;
  let fallAtropellado = 0;
  let fallMoto = 0;
  let fallVehiculo = 0;
  let fallOtros = 0;

  for (const r of records) {
    const t = r.tipo.toUpperCase();

    // 1. Fallecidos / Recuperación
    if (r.condicionAtencion === 'Fallecido / Recuperación' || t.includes('FALLECIDO') || t.includes('CADAVER') || t.includes('SUB-ACUATICA')) {
      if (t.includes('FALLECIDO EM') || t.includes('EMERGENCIA')) fallEm++;
      else if (t.includes('ATROPELLADO')) fallAtropellado++;
      else if (t.includes('MOTO')) fallMoto++;
      else if (t.includes('VEHICULO')) fallVehiculo++;
      else fallOtros++;
      continue;
    }

    // 2. Falsa alarma
    if (t.includes('FALSA ALARMA')) {
      falsaAlarma++;
      continue;
    }

    // 3. Rescates
    if (t.includes('RESCATE') || t.includes('EXTRAVIADO') || t.includes('SOTERRADO')) {
      if (t.includes('VEHICULAR')) {
        rescateVehicular++;
      } else if (t.includes('VERTICAL')) {
        rescateVertical++;
      } else if (t.includes('ACUATICO PROFUNDO')) {
        rescateAcuaticoProfundo++;
      } else if (t.includes('ACUATICO')) {
        rescateAcuaticoSimple++;
      } else {
        rescateAnimalesOtros++;
      }
      continue;
    }

    // 4. Accidentes de Tránsito
    if (t.includes('TRANSITO') || t.includes('ATROPELLADO')) {
      if (t.includes('NO ATENDIDO')) accNoAtendido++;
      else if (t.includes('ATROPELLADO')) accAtropellado++;
      else accTransito++;
      continue;
    }

    // 5. Incendios
    if (t.includes('INCENDIO')) {
      if (t.includes('ESTRUCTURAL')) incEstructural++;
      else if (t.includes('FORESTAL')) incForestal++;
      else incVehiculo++;
      continue;
    }

    // 6. Monitoreo y riesgos
    if (
      t.includes('MONITOREO') ||
      t.includes('ARBOL') ||
      t.includes('DESLAVE') ||
      t.includes('DERRUMBE') ||
      t.includes('EVACUACION')
    ) {
      monitoreoYRiesgos++;
      continue;
    }

    // 7. Ginecoobstétrico
    if (t.includes('GINECO')) {
      ginecoobstetrico++;
      continue;
    }

    // 8. Servicio social / ambulancia
    if (t.includes('AMBULANCIA')) {
      ambulanciasCount++;
      continue;
    }
    if (t.includes('SERVICIO SOCIAL') || t.includes('DILIGENCIAS')) {
      servicioSocialCount++;
      continue;
    }

    // 9. Emergencias médicas y trauma
    if (t.includes('EMERGENCIA MEDICA')) {
      emMedica++;
    } else if (t.includes('CAIDA')) {
      caidaAltura++;
    } else if (t.includes('HERIDA') || t.includes('VAPULEADO')) {
      traumaHeridas++;
    } else {
      otrosMedicos++;
    }
  }

  const transitoTotal = accTransito + accAtropellado + accNoAtendido;
  const medicasTotal = emMedica + caidaAltura + traumaHeridas + otrosMedicos;
  const rescatesTotal =
    rescateVertical +
    rescateVehicular +
    rescateAcuaticoSimple +
    rescateAcuaticoProfundo +
    rescateAnimalesOtros;
  const incendiosTotal = incEstructural + incForestal + incVehiculo;
  const fallecidosTotal = fallEm + fallAtropellado + fallMoto + fallVehiculo + fallOtros;

  const knownGender = summary.mujerCount;
  const knownMen = summary.hombreCount;
  const genderBase = knownGender + knownMen;

  return {
    totalCasos: summary.total,
    atencionesEfectivas: summary.atencionesEfectivas,
    efectividadPct: summary.tasaEfectividadPct,
    mujeres: summary.mujerCount,
    hombres: summary.hombreCount,
    ndGenero: summary.ndGeneroCount,
    mujeresPct: genderBase > 0 ? (summary.mujerCount / genderBase) * 100 : 0,
    hombresPct: genderBase > 0 ? (summary.hombreCount / genderBase) * 100 : 0,

    transitoTotal,
    transitoSubs: [
      { label: 'Acc. Tránsito', count: accTransito },
      { label: 'Atropellado', count: accAtropellado },
      { label: 'No Atendido', count: accNoAtendido },
    ],

    medicasTotal,
    medicasSubs: [
      { label: 'Emerg. Médica', count: emMedica },
      { label: 'Caída Altura', count: caidaAltura },
      { label: 'Trauma / Herida', count: traumaHeridas },
      { label: 'Quem. / Intox. / Otros', count: otrosMedicos },
    ],

    rescatesTotal,
    rescatesSubs: [
      { label: 'Vertical', count: rescateVertical },
      { label: 'Vehicular', count: rescateVehicular },
      { label: 'Acuát. Simple', count: rescateAcuaticoSimple },
      { label: 'Acuát. Profundo', count: rescateAcuaticoProfundo },
      { label: 'Animales / Otros', count: rescateAnimalesOtros },
    ],

    ginecoobstetrico,
    servicioSocialYAmbulancia: ambulanciasCount + servicioSocialCount,
    ambulanciasCount,
    servicioSocialCount,
    monitoreoYRiesgos,
    falsaAlarma,

    incendiosTotal,
    incendiosSubs: [
      { label: 'Estructural', count: incEstructural },
      { label: 'Forestal', count: incForestal },
      { label: 'Vehículo', count: incVehiculo },
    ],

    fallecidosTotal,
    fallecidosSubs: [
      { label: 'Emerg. Médica', count: fallEm },
      { label: 'Atropellado', count: fallAtropellado },
      { label: 'Acc. Moto', count: fallMoto },
      { label: 'Acc. Vehículo', count: fallVehiculo },
      { label: 'Inmersión / Otros', count: fallOtros },
    ],

    topSeccionales: summary.bySeccional
      .filter((s) => !s.label.startsWith('Otros ('))
      .slice(0, 14),
    topDepartamentos: summary.byDepartamento
      .filter((d) => !d.label.startsWith('Otros ('))
      .slice(0, 14),
    topEquipos: summary.byEquipo
      .filter((e) => !e.label.startsWith('Otros (') && e.label !== 'Sin dato')
      .slice(0, 15),
    topTipos: summary.byTipo
      .filter((t) => !t.label.startsWith('Otros ('))
      .slice(0, 15),

    dateRange: formatReportDateTimeRange(records, filters),
  };
}
