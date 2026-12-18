import { supabase } from '../lib/supabase';

export interface SeccionalAutoridadData {
  id: number;
  nombre: string;
  director?: string | null;
  director_carnet?: string | null;
  director_id?: string | null;
  director_socorrista_id?: number | null;
  subdirector?: string | null;
  subdirector_carnet?: string | null;
  subdirector_id?: string | null;
  subdirector_socorrista_id?: number | null;
  correo?: string | null;
  estado?: string | null;
  oculta?: boolean | null;
}

/**
 * Determina si una seccional es visible en el sistema (no está marcada como oculta).
 */
export function isSeccionalVisible(sec?: { oculta?: boolean | null } | null): boolean {
  if (!sec) return false;
  return sec.oculta !== true;
}

/**
 * Filtra una lista de seccionales removiendo las ocultas.
 */
export function filterVisibleSeccionales<T extends { oculta?: boolean | null }>(list: T[] | null | undefined): T[] {
  if (!Array.isArray(list)) return [];
  return list.filter((s) => s && s.oculta !== true);
}

/**
 * Máscara institucional de carnet CVS-0000-AA.
 */
export function formatCarnetMask(rawValue: string): string {
  let val = String(rawValue || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!val || val === 'C' || val === 'CV') return '';
  if (val.startsWith('CVS')) {
    val = val.substring(3);
  }
  const numPart = val.substring(0, 4).replace(/[^0-9]/g, '');
  const restAfterNum = val.length > 4 ? val.substring(4) : '';
  const suffixPart = restAfterNum.substring(0, 2).replace(/[^A-Z0-9]/g, '');

  let formatted = 'CVS';
  if (numPart.length > 0) formatted += '-' + numPart;
  if (numPart.length === 4 && suffixPart.length > 0) formatted += '-' + suffixPart;
  return formatted;
}

/**
 * Construye el nombre completo desde las 4 partes institucionales del socorrista.
 */
export function buildSocorristaFullName(person?: {
  primer_nombre?: string | null;
  segundo_nombre?: string | null;
  primer_apellido?: string | null;
  segundo_apellido?: string | null;
  nombre_completo?: string | null;
  nombre_usuario?: string | null;
} | null): string {
  if (!person) return '';
  const composed = [
    person.primer_nombre,
    person.segundo_nombre,
    person.primer_apellido,
    person.segundo_apellido,
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (composed) return composed;
  return String(person.nombre_completo || person.nombre_usuario || '').trim();
}

/**
 * Formatea el nombre completo junto con el código de carnet institucional.
 * Ejemplo: "Juan Carlos Pérez López (Carnet: CVS-0123-SA)"
 */
export function formatAutoridadConCarnet(
  nombre?: string | null,
  carnet?: string | null
): string {
  const cleanName = String(nombre || '').trim();
  const cleanCarnet = String(carnet || '').trim().toUpperCase();

  if (!cleanName || cleanName.toUpperCase() === 'N/A') {
    return cleanCarnet ? `Carnet: ${cleanCarnet}` : '';
  }

  if (!cleanCarnet) return cleanName;

  // Evitar duplicar el carnet si ya viene incrustado en el nombre
  if (cleanName.toUpperCase().includes(cleanCarnet)) {
    return cleanName;
  }

  return `${cleanName} (Carnet: ${cleanCarnet})`;
}

/**
 * Devuelve el nombre completo y carnet del Director de una seccional.
 */
export function formatDirectorSeccional(
  sec?: { director?: string | null; director_carnet?: string | null } | null,
  fallback = ''
): string {
  const formatted = formatAutoridadConCarnet(sec?.director, sec?.director_carnet);
  if (formatted) return formatted;
  return fallback;
}

/**
 * Devuelve el nombre completo y carnet del Subdirector de una seccional.
 */
export function formatSubdirectorSeccional(
  sec?: { subdirector?: string | null; subdirector_carnet?: string | null } | null
): string {
  return formatAutoridadConCarnet(sec?.subdirector, sec?.subdirector_carnet);
}

/**
 * Detecta si un error de Supabase corresponde a columnas nuevas de Migración 70 aún no aplicadas.
 */
export function isMissingSeccionalV70ColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || error.details || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('oculta') ||
    msg.includes('director_carnet') ||
    msg.includes('subdirector_carnet') ||
    msg.includes('subdirector_id') ||
    msg.includes('director_socorrista_id') ||
    msg.includes('subdirector_socorrista_id')
  );
}

/**
 * Consulta segura de seccionales con compatibilidad previa y posterior a Migración 70.
 * Por defecto excluye las seccionales marcadas como ocultas (`oculta = true`).
 */
export async function fetchSeccionalesSafe<T extends Record<string, any> = SeccionalAutoridadData>(options?: {
  columns?: string;
  fallbackColumns?: string;
  includeHidden?: boolean;
  onlyActiva?: boolean;
  orderBy?: string;
}): Promise<{ data: T[]; error: any }> {
  const columns =
    options?.columns ||
    'id, nombre, director, director_carnet, subdirector, subdirector_carnet, correo, estado, oculta';
  const fallbackColumns =
    options?.fallbackColumns ||
    'id, nombre, director, subdirector, correo, estado';
  const includeHidden = Boolean(options?.includeHidden);
  const onlyActiva = Boolean(options?.onlyActiva);
  const orderBy = options?.orderBy ?? 'nombre';

  const runQuery = async (cols: string) => {
    let q = supabase.from('seccionales').select(cols);
    if (onlyActiva) {
      q = q.eq('estado', 'Activa');
    }
    if (orderBy) {
      q = q.order(orderBy);
    }
    return q;
  };

  let { data, error } = await runQuery(columns);

  if (error && isMissingSeccionalV70ColumnError(error)) {
    const retry = await runQuery(fallbackColumns);
    data = retry.data;
    error = retry.error;
  }

  const rows = Array.isArray(data) ? (data as unknown as T[]) : [];
  const filtered = includeHidden ? rows : filterVisibleSeccionales(rows);
  return { data: filtered, error };
}

export const DEPARTAMENTOS_EL_SALVADOR = [
  'San Salvador',
  'La Libertad',
  'Chalatenango',
  'Cuscatlán',
  'Santa Ana',
  'Ahuachapán',
  'Sonsonate',
  'San Miguel',
  'Usulután',
  'Morazán',
  'La Unión',
  'La Paz',
  'Cabañas',
  'San Vicente',
] as const;

export type DepartamentoElSalvador = (typeof DEPARTAMENTOS_EL_SALVADOR)[number];

function normalizeGeoText(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const DEPARTAMENTO_HINTS_BY_CANONICAL: Record<DepartamentoElSalvador, string[]> = {
  'San Salvador': [
    'san salvador',
    'soyapango',
    'mejicanos',
    'apopa',
    'ilopango',
    'ciudad delgado',
    'delgado',
    'cuscatancingo',
    'ayutuxtepeque',
    'san marcos',
    'san martin',
    'tonacatepeque',
    'aguilares',
    'nejapa',
    'guazapa',
    'el paisnal',
    'panchimalco',
    'rosario de mora',
    'santiago texacuangos',
    'santo tomas',
    'san bartolo',
    'altavista',
    'zacamil',
    'escalon',
    'santa anita',
    'centro historico',
  ],
  'La Libertad': [
    'la libertad',
    'santa tecla',
    'antiguo cuscatlan',
    'nuevo cuscatlan',
    'colon',
    'lourdes',
    'quezaltepeque',
    'san juan opico',
    'opico',
    'zaragoza',
    'ciudad arce',
    'san jose villanueva',
    'huizucar',
    'tamanique',
    'teotepeque',
    'chiltiupan',
    'comasagua',
    'jayaque',
    'jicalapa',
    'sacacoyo',
    'san matias',
    'san pablo tacachico',
    'talnique',
    'tepecoyo',
  ],
  Chalatenango: [
    'chalatenango',
    'nueva concepcion',
    'tejutla',
    'la palma',
    'san ignacio',
    'el paraiso',
    'agua caliente',
    'amayo',
    'la reina',
    'dulce nombre de maria',
    'concepcion quezaltepeque',
    'san rafael',
    'san miguel de mercedes',
  ],
  'Cuscatlán': [
    'cuscatlan',
    'cojutepeque',
    'suchitoto',
    'san pedro perulapan',
    'san bartolome perulapia',
    'san jose guayabal',
    'san rafael cedros',
    'monte san juan',
    'santa cruz michapa',
    'tenancingo',
    'oratorio de concepcion',
    'candelaria',
  ],
  'Santa Ana': [
    'santa ana',
    'metapan',
    'chalchuapa',
    'coatepeque',
    'el congo',
    'texistepeque',
    'candelaria de la frontera',
    'san sebastian salitrillo',
    'santiago de la frontera',
    'masahuat',
    'el porvenir',
  ],
  'Ahuachapán': [
    'ahuachapan',
    'atiquizaya',
    'jujutla',
    'cara sucia',
    'san francisco menendez',
    'tacuba',
    'apaneca',
    'concepcion de ataco',
    'ataco',
    'turin',
    'el refugio',
    'guaymango',
    'san lorenzo',
    'san pedro puxtla',
  ],
  Sonsonate: [
    'sonsonate',
    'acajutla',
    'izalco',
    'armenia',
    'juayua',
    'nahuizalco',
    'sonzacate',
    'san antonio del monte',
    'san julian',
    'santa catarina masahuat',
    'santa isabel ishuatan',
    'salcoatitan',
    'santo domingo de guzman',
    'caluco',
    'cuisnahuat',
    'nahulingo',
  ],
  'San Miguel': [
    'san miguel',
    'chinameca',
    'ciudad barrios',
    'el transito',
    'lolotique',
    'moncagua',
    'nueva guadalupe',
    'chapeltique',
    'chirilagua',
    'comacaran',
    'sesori',
    'san rafael oriente',
    'san jorge',
    'quelep',
    'quelepa',
    'uluzapa',
    'uluzuapa',
  ],
  'Usulután': [
    'usulutan',
    'berlin',
    'jiquilisco',
    'santiago de maria',
    'jucuapa',
    'puerto el triunfo',
    'alegria',
    'mercedes umana',
    'santa elena',
    'santa maria',
    'concepcion batres',
    'ereguayquin',
    'ozatlan',
    'tecapan',
    'triunfo',
    'san agustin',
    'san buenaventura',
    'san dionisio',
    'estanzuelas',
    'nueva granada',
  ],
  'Morazán': [
    'morazan',
    'san francisco gotera',
    'gotera',
    'perquin',
    'jocoro',
    'corinto',
    'osicala',
    'sociedad',
    'delicias de concepcion',
    'cacaopera',
    'chilanga',
    'el divisadero',
    'guatajiagua',
    'jocoaitique',
    'meanguera',
    'torola',
    'yamabal',
  ],
  'La Unión': [
    'la union',
    'santa rosa de lima',
    'anamoros',
    'intipuca',
    'conchagua',
    'el carmen',
    'pasaquina',
    'poloros',
    'san alejo',
    'lislique',
    'nueva esparta',
    'meanguera del golfo',
    'yayantique',
    'yucuaiquin',
  ],
  'La Paz': [
    'la paz',
    'zacatecoluca',
    'olocuilta',
    'san luis talpa',
    'santiago nonualco',
    'san pedro nonualco',
    'san juan nonualco',
    'san pedro masahuat',
    'san luis la herradura',
    'la herradura',
    'el rosario',
    'cuyultitan',
    'san antonio masahuat',
    'san francisco chinameca',
    'san juan talpa',
    'san juan tepezontes',
    'san miguel tepezontes',
    'san rafael obrajuello',
    'san rafael obrajuelo',
    'santa maria ostuma',
    'tapalhuaca',
  ],
  'Cabañas': [
    'cabanas',
    'ilobasco',
    'sensuntepeque',
    'victoria',
    'guacotecti',
    'san isidro',
    'tejutepeque',
    'jutiapa',
    'dolores',
    'cinquera',
  ],
  'San Vicente': [
    'san vicente',
    'tecoluca',
    'apastepeque',
    'san sebastian',
    'san ildefonso',
    'san esteban catarina',
    'san lorenzo',
    'santa clara',
    'santo domingo',
    'tepetitan',
    'verapaz',
    'guadalupe',
    'san cayetano istepeque',
  ],
};

/**
 * Detecta el departamento canónico de El Salvador (de los 14 departamentos del filtro)
 * a partir del campo `departamento` (incluso si incluye nuevos municipios/distritos como
 * "San Salvador Centro", "La Libertad Sur", "Santa Ana Oeste", etc.) y opcionalmente
 * de pistas adicionales como nombre o dirección de la seccional.
 */
export function resolveDepartamentoElSalvador(
  rawDepartamento?: string | null,
  extraHints?: (string | null | undefined)[]
): DepartamentoElSalvador | null {
  const candidates = [rawDepartamento, ...(extraHints || [])]
    .map((c) => normalizeGeoText(c))
    .filter(Boolean);

  if (candidates.length === 0) return null;

  // 1. Priorizar coincidencia exacta o prefijo directo con el nombre de uno de los 14 departamentos
  //    (ej. "San Salvador Centro" -> "San Salvador", "La Libertad Costa" -> "La Libertad")
  for (const text of candidates) {
    for (const dep of DEPARTAMENTOS_EL_SALVADOR) {
      const normDep = normalizeGeoText(dep);
      if (
        text === normDep ||
        text.startsWith(`${normDep} `) ||
        text.includes(` ${normDep} `) ||
        text.endsWith(` ${normDep}`)
      ) {
        return dep;
      }
    }
  }

  // 2. Coincidencia por municipios / distritos conocidos
  for (const text of candidates) {
    for (const dep of DEPARTAMENTOS_EL_SALVADOR) {
      const hints = DEPARTAMENTO_HINTS_BY_CANONICAL[dep];
      for (const hint of hints) {
        if (
          text === hint ||
          text.startsWith(`${hint} `) ||
          text.includes(` ${hint} `) ||
          text.endsWith(` ${hint}`)
        ) {
          return dep;
        }
      }
    }
  }

  return null;
}

