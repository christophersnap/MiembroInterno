export interface GeoPoint {
  lat: number;
  lng: number;
  precision: 'exact' | 'distrito' | 'seccional' | 'departamento' | 'pais';
  label: string;
}

// Coordenadas reales de los 14 departamentos de El Salvador
export const EL_SALVADOR_DEPARTAMENTOS: Record<string, [number, number]> = {
  'AHUACHAPAN': [13.9214, -89.845],
  'SANTA ANA': [13.9942, -89.5597],
  'SONSONATE': [13.7189, -89.7242],
  'CHALATENANGO': [14.0411, -88.9389],
  'LA LIBERTAD': [13.6894, -89.29],
  'SAN SALVADOR': [13.6929, -89.2182],
  'CUSCATLAN': [13.7261, -88.9353],
  'LA PAZ': [13.5056, -88.9708],
  'CABANAS': [13.8767, -88.6272],
  'SAN VICENTE': [13.6431, -88.7867],
  'USULUTAN': [13.3447, -88.4381],
  'SAN MIGUEL': [13.4833, -88.1833],
  'MORAZAN': [13.6947, -88.1008],
  'LA UNION': [13.3369, -87.8439],
};

// Coordenadas reales de distritos, municipios y seccionales frecuentes de Cruz Verde Salvadoreña
export const EL_SALVADOR_MUNICIPIOS: Record<string, [number, number]> = {
  // San Salvador
  'SAN SALVADOR': [13.6929, -89.2182],
  'SOYAPANGO': [13.7102, -89.1399],
  'MEJICANOS': [13.7406, -89.2131],
  'ILOPANGO': [13.7017, -89.1094],
  'SAN MARTIN': [13.7469, -89.0542],
  'APOPA': [13.8072, -89.1792],
  'DELGADO': [13.7242, -89.1703],
  'CIUDAD DELGADO': [13.7242, -89.1703],
  'CUSCATANCINGO': [13.7364, -89.1819],
  'AYUTUXTEPEQUE': [13.7458, -89.2056],
  'SAN MARCOS': [13.6589, -89.1831],
  'SANTO TOMAS': [13.6408, -89.1333],
  'TONACATEPEQUE': [13.7811, -89.1186],
  'NEJAPA': [13.8167, -89.2333],
  'GUAZAPA': [13.8769, -89.1731],
  'AGUILARES': [13.9572, -89.1897],
  'EL PAISNAL': [13.9722, -89.2167],
  'PANCHIMALCO': [13.6128, -89.18],
  'ROSARIO DE MORA': [13.575, -89.2083],
  'SANTIAGO TEXACUANGOS': [13.6428, -89.1172],
  'ZAPOTITAN': [13.7328, -89.4067],
  'SAN SALVADOR CENTRO': [13.6929, -89.2182],
  'SAN SALVADOR ESTE': [13.7102, -89.1399],
  'SAN SALVADOR NORTE': [13.91, -89.18],
  'SAN SALVADOR OESTE': [13.81, -89.21],
  'SAN SALVADOR SUR': [13.63, -89.17],

  // La Libertad
  'SANTA TECLA': [13.6769, -89.2797],
  'ANTIGUO CUSCATLAN': [13.6649, -89.2532],
  'NUEVO CUSCATLAN': [13.6472, -89.2667],
  'COLON': [13.7025, -89.3611],
  'LOURDES': [13.7267, -89.3736],
  'QUEZALTEPEQUE': [13.8312, -89.2722],
  'SAN JUAN OPICO': [13.8761, -89.3597],
  'OPICO': [13.8761, -89.3597],
  'CIUDAD ARCE': [13.8403, -89.4472],
  'ZARAGOZA': [13.5894, -89.2889],
  'LA LIBERTAD': [13.4883, -89.322],
  'PUERTO DE LA LIBERTAD': [13.4883, -89.322],
  'SAN JOSE VILLANUEVA': [13.5553, -89.2606],
  'HUIZUCAR': [13.5881, -89.2364],
  'COMASAGUA': [13.6383, -89.3792],
  'TALNIQUE': [13.6667, -89.4],
  'SACACOYO': [13.7333, -89.45],
  'TEPECOYO': [13.7, -89.4667],
  'JAYAQUE': [13.6733, -89.4397],
  'TAMANIQUE': [13.5975, -89.42],
  'CHILTIUPAN': [13.5931, -89.4667],
  'JICALAPA': [13.5625, -89.53],
  'TEOTEPEQUE': [13.5819, -89.5208],
  'SAN MATIAS': [13.8833, -89.3167],
  'SAN PABLO TACACHICO': [13.9756, -89.34],
  'TACACHICO': [13.9756, -89.34],
  'LA LIBERTAD CENTRO': [13.79, -89.35],
  'LA LIBERTAD ESTE': [13.65, -89.25],
  'LA LIBERTAD NORTE': [13.9, -89.31],
  'LA LIBERTAD OESTE': [13.72, -89.42],
  'LA LIBERTAD SUR': [13.64, -89.28],
  'LA LIBERTAD COSTA': [13.49, -89.33],

  // Santa Ana
  'SANTA ANA': [13.9942, -89.5597],
  'CHALCHUAPA': [13.9867, -89.6811],
  'METAPAN': [14.3333, -89.45],
  'EL CONGO': [13.9089, -89.4958],
  'COATEPEQUE': [13.9286, -89.5042],
  'CANDELARIA DE LA FRONTERA': [14.1167, -89.65],
  'CANDELARIA': [14.1167, -89.65],
  'TEXISTEPEQUE': [14.1333, -89.5],
  'EL PORVENIR': [14.0833, -89.6],
  'SAN SEBASTIAN SALITRILLO': [13.9667, -89.6167],
  'MASAHUAT': [14.1833, -89.45],
  'SAN ANTONIO PAJONAL': [14.1333, -89.7],
  'SANTIAGO DE LA FRONTERA': [14.1833, -89.7],
  'SANTA ROSA GUACHIPILIN': [14.2167, -89.35],

  // Sonsonate
  'SONSONATE': [13.7189, -89.7242],
  'ACAJUTLA': [13.5928, -89.8275],
  'IZALCO': [13.7447, -89.6731],
  'ARMENIA': [13.7436, -89.4989],
  'NAHUIZALCO': [13.7775, -89.7367],
  'SONZACATE': [13.7342, -89.7147],
  'JUAYUA': [13.8414, -89.7456],
  'SAN ANTONIO DEL MONTE': [13.7164, -89.7383],
  'NAHULINGO': [13.7022, -89.7081],
  'CALUCO': [13.7236, -89.6622],
  'SAN JULIAN': [13.7031, -89.5667],
  'CUISNAHUAT': [13.6431, -89.6056],
  'SANTA ISABEL ISHUATAN': [13.6119, -89.5694],
  'SALCOATITAN': [13.8294, -89.7544],
  'SANTA CATARINA MASAHUAT': [13.8167, -89.7764],
  'SANTO DOMINGO DE GUZMAN': [13.7119, -89.8056],

  // Ahuachapán
  'AHUACHAPAN': [13.9214, -89.845],
  'ATIQUIZAYA': [13.9769, -89.7525],
  'TURIN': [13.9614, -89.7706],
  'EL REFUGIO': [13.9736, -89.7042],
  'APÁNECA': [13.8589, -89.8031],
  'APANECA': [13.8589, -89.8031],
  'CONCEPCION DE ATACO': [13.8703, -89.8486],
  'ATACO': [13.8703, -89.8486],
  'JUJUTLA': [13.7867, -89.8583],
  'SAN FRANCISCO MENENDEZ': [13.8431, -90.0158],
  'CARA SUCIA': [13.7864, -90.0361],
  'TACUBA': [13.9011, -89.9297],
  'GUAYMANGO': [13.7519, -89.8444],

  // Chalatenango
  'CHALATENANGO': [14.0411, -88.9389],
  'NUEVA CONCEPCION': [14.1333, -89.2833],
  'TEJUTLA': [14.1667, -89.1],
  'EL PARAISO': [14.1047, -89.0694],
  'LA PALMA': [14.3167, -89.1667],
  'SAN IGNACIO': [14.3333, -89.1833],
  'CITALA': [14.3667, -89.2],
  'LA REINA': [14.2, -89.15],
  'AGUA CALIENTE': [14.1833, -89.2333],
  'DULCE NOMBRE DE MARIA': [14.15, -89.0167],

  // Cuscatlán
  'COJUTEPEQUE': [13.7167, -88.9333],
  'SUCHITOTO': [13.9381, -88.9722],
  'SAN PEDRO PERULAPAN': [13.765, -89.0431],
  'SAN BARTOLOME PERULAPIA': [13.7611, -89.06],
  'SAN JOSE GUAYABAL': [13.845, -89.0833],
  'TENANCINGO': [13.8333, -88.9833],
  'EL CARMEN': [13.7022, -88.9028],
  'SAN RAFAEL CEDROS': [13.7333, -88.8833],
  'SANTA CRUZ MICHAPA': [13.7367, -88.975],
  'EL ROSARIO': [13.68, -88.99],

  // Cabañas
  'SENSUNTEPEQUE': [13.8767, -88.6272],
  'ILOBASCO': [13.8439, -88.8489],
  'VICTORIA': [13.9467, -88.6417],
  'TEJUTEPEQUE': [13.85, -88.9],
  'SAN ISIDRO': [13.8333, -88.7167],
  'GUACOTECTI': [13.8667, -88.65],
  'JUTIAPA': [13.8833, -88.9],
  'DOLORES': [13.7764, -88.5675],

  // La Paz
  'ZACATECOLUCA': [13.5, -88.8667],
  'OLOCUILTA': [13.5697, -89.1172],
  'SAN JUAN NONUALCO': [13.5167, -88.8958],
  'SANTIAGO NONUALCO': [13.5167, -88.95],
  'SAN PEDRO NONUALCO': [13.6, -88.9167],
  'SAN LUIS TALPA': [13.4733, -89.0831],
  'SAN LUIS LA HERRADURA': [13.35, -88.95],
  'SAN JUAN TALPA': [13.5056, -89.0917],
  'SAN PEDRO MASAHUAT': [13.5436, -89.0389],
  'SAN MIGUEL TEPEZONTES': [13.6114, -89.0206],
  'SAN ANTONIO MASAHUAT': [13.575, -89.0417],
  'EL ROSARIO LA PAZ': [13.4956, -89.0278],
  'CUYULTITAN': [13.55, -89.0833],
  'TAPALHUACA': [13.525, -89.0667],

  // San Vicente
  'SAN VICENTE': [13.6431, -88.7867],
  'TECOLUCA': [13.5394, -88.7853],
  'APASTEPEQUE': [13.6667, -88.7833],
  'SAN SEBASTIAN': [13.7333, -88.8333],
  'SAN ESTEBAN CATARINA': [13.6833, -88.8333],
  'SANTO DOMINGO': [13.65, -88.8],
  'VERAPAZ': [13.6467, -88.8667],
  'GUADALUPE': [13.6214, -88.875],
  'TEPETITAN': [13.64, -88.85],

  // Usulután
  'USULUTAN': [13.3447, -88.4381],
  'JIQUILISCO': [13.3167, -88.5833],
  'SANTIAGO DE MARIA': [13.4833, -88.4667],
  'BERLIN': [13.5, -88.5333],
  'ALEGRIA': [13.5056, -88.4917],
  'MERCEDES UMANA': [13.5625, -88.4947],
  'ESTANZUELAS': [13.55, -88.5167],
  'JUCUAPA': [13.5167, -88.3833],
  'SANTA ELENA': [13.3833, -88.4167],
  'OZATLAN': [13.3833, -88.5],
  'SAN AGUSTIN': [13.4333, -88.6],
  'PUERTO EL TRIUNFO': [13.2833, -88.55],
  'CONCEPCION BATRES': [13.35, -88.3667],
  'EREGUAYQUIN': [13.34, -88.38],

  // San Miguel
  'SAN MIGUEL': [13.4833, -88.1833],
  'CIUDAD BARRIOS': [13.7667, -88.2667],
  'MONCAGUA': [13.5333, -88.25],
  'CHAPELTIQUE': [13.6333, -88.2667],
  'CHINAMECA': [13.5083, -88.35],
  'LOLOTIQUE': [13.55, -88.35],
  'EL TRANSITO': [13.35, -88.35],
  'SAN RAFAEL ORIENTE': [13.3833, -88.35],
  'SESORI': [13.7167, -88.3667],
  'CAROLINA': [13.85, -88.2833],
  'CHIRILAGUA': [13.2167, -88.1333],
  'QUELEPA': [13.5167, -88.2333],
  'COMACARAN': [13.5667, -88.0667],

  // Morazán
  'SAN FRANCISCO GOTERA': [13.6947, -88.1008],
  'GOTERA': [13.6947, -88.1008],
  'JOCORO': [13.6167, -88.0167],
  'SOCIEDAD': [13.7, -88.0167],
  'OSICALA': [13.8, -88.15],
  'MEANGUERA': [13.85, -88.1667],
  'PERQUIN': [13.9667, -88.1667],
  'ARAMBALA': [13.9333, -88.1],
  'JOCOATTQUE': [13.8833, -88.1167],
  'JOCOATIQUE': [13.8833, -88.1167],
  'CORINTO': [13.8167, -87.9667],

  // La Unión
  'LA UNION': [13.3369, -87.8439],
  'SANTA ROSA DE LIMA': [13.6247, -87.8936],
  'PASAQUINA': [13.5833, -87.8333],
  'ANAMOROS': [13.7333, -87.8667],
  'NUEVA ESPARTA': [13.7833, -87.8333],
  'CONCHAGUA': [13.3075, -87.865],
  'EL SAUCE': [13.6667, -87.8],
  'INTIPUCA': [13.2, -88.05],
  'LISLIQUE': [13.7833, -87.8833],
  'SAN ALEJO': [13.4333, -87.9667],
  'YAYANTIQUE': [13.45, -88.0167],
  'BOLIVAR': [13.5833, -87.9333],
};

function normGeo(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\*/g, '')
    .replace(/\b(SEC\.?|SECCIONAL|BASE|FILIAL|DEPTO\.?|DEPARTAMENTO|DISTRITO|MUNICIPIO)\b/gi, ' ')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function applyDeterministicJitter(
  lat: number,
  lng: number,
  seed: string,
  spreadDeg: number
): [number, number] {
  const h1 = stableHash(`${seed}|lat`);
  const h2 = stableHash(`${seed}|lng`);
  const r = Math.sqrt((h1 % 1000) / 1000) * spreadDeg;
  const angle = ((h2 % 3600) / 3600) * Math.PI * 2;
  return [lat + Math.sin(angle) * r, lng + Math.cos(angle) * r];
}

function parseDirectCoords(raw?: Record<string, any>): [number, number] | null {
  if (!raw || typeof raw !== 'object') return null;
  let latVal: number | null = null;
  let lngVal: number | null = null;

  for (const [k, v] of Object.entries(raw)) {
    const kl = k.toLowerCase().trim();
    if (v === null || v === undefined || v === '') continue;
    const str = String(v).trim();
    if (kl === 'lat' || kl === 'latitude' || kl === 'latitud') {
      const n = Number(str.replace(',', '.'));
      if (Number.isFinite(n) && n >= 12.5 && n <= 15.0) latVal = n;
    } else if (kl === 'lng' || kl === 'lon' || kl === 'longitude' || kl === 'longitud') {
      const n = Number(str.replace(',', '.'));
      if (Number.isFinite(n) && n >= -90.8 && n <= -87.0) lngVal = n;
    } else if (
      (kl.includes('coord') || kl.includes('gps') || kl === 'ubicacion_gps') &&
      str.includes(',')
    ) {
      const parts = str.split(',').map((p) => Number(p.trim()));
      if (
        parts.length >= 2 &&
        Number.isFinite(parts[0]) &&
        Number.isFinite(parts[1]) &&
        parts[0] >= 12.5 &&
        parts[0] <= 15.0 &&
        parts[1] >= -90.8 &&
        parts[1] <= -87.0
      ) {
        return [parts[0], parts[1]];
      }
    }
  }

  if (latVal !== null && lngVal !== null) {
    return [latVal, lngVal];
  }
  return null;
}

function findBestGeoMatch(
  candidate: string,
  table: Record<string, [number, number]>
): { key: string; coords: [number, number] } | null {
  const norm = normGeo(candidate);
  if (!norm) return null;
  if (table[norm]) return { key: norm, coords: table[norm] };
  // Buscar coincidencia parcial más larga primero
  const keys = Object.keys(table).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (norm.includes(key) || (norm.length >= 5 && key.includes(norm))) {
      return { key, coords: table[key] };
    }
  }
  return null;
}

/**
 * Resuelve coordenadas aproximadas o exactas dentro de El Salvador para una emergencia.
 * Prioridad:
 *   1) Coordenadas GPS directas del registro API (lat/lng)
 *   2) Distrito / municipio
 *   3) Seccional de Cruz Verde
 *   4) Departamento
 *   5) Centro de El Salvador (fallback)
 */
export function resolveEmergenciaGeoPoint(params: {
  id: string;
  departamento?: string;
  distrito?: string;
  seccional?: string;
  ubicacion?: string;
  raw?: Record<string, any>;
}): GeoPoint {
  const exact = parseDirectCoords(params.raw);
  if (exact) {
    return {
      lat: exact[0],
      lng: exact[1],
      precision: 'exact',
      label: params.distrito || params.ubicacion || params.departamento || 'Coordenada GPS',
    };
  }

  const distMatch = findBestGeoMatch(params.distrito || '', EL_SALVADOR_MUNICIPIOS);
  if (distMatch) {
    const [lat, lng] = applyDeterministicJitter(distMatch.coords[0], distMatch.coords[1], params.id, 0.016);
    return {
      lat,
      lng,
      precision: 'distrito',
      label: params.distrito || distMatch.key,
    };
  }

  const ubiMatch = findBestGeoMatch(params.ubicacion || '', EL_SALVADOR_MUNICIPIOS);
  if (ubiMatch) {
    const [lat, lng] = applyDeterministicJitter(ubiMatch.coords[0], ubiMatch.coords[1], params.id, 0.018);
    return {
      lat,
      lng,
      precision: 'distrito',
      label: params.ubicacion || ubiMatch.key,
    };
  }

  const secMatch = findBestGeoMatch(params.seccional || '', EL_SALVADOR_MUNICIPIOS);
  if (secMatch) {
    const [lat, lng] = applyDeterministicJitter(secMatch.coords[0], secMatch.coords[1], params.id, 0.022);
    return {
      lat,
      lng,
      precision: 'seccional',
      label: params.seccional || secMatch.key,
    };
  }

  const depMatch = findBestGeoMatch(params.departamento || '', EL_SALVADOR_DEPARTAMENTOS);
  if (depMatch) {
    const [lat, lng] = applyDeterministicJitter(depMatch.coords[0], depMatch.coords[1], params.id, 0.045);
    return {
      lat,
      lng,
      precision: 'departamento',
      label: params.departamento || depMatch.key,
    };
  }

  const [lat, lng] = applyDeterministicJitter(13.7942, -88.8965, params.id, 0.04);
  return {
    lat,
    lng,
    precision: 'pais',
    label: 'El Salvador',
  };
}
