import { supabase } from '../lib/supabase';
import { fileToCompactDataUrl } from './cropImage';
import { optimizeImageForUpload, getExtensionFromFile } from './imageOptimizer';
import { formatFechaHoraSV, getElSalvadorIsoTimestamp } from './dateUtils';
import { DEFAULT_CARGOS_INSTITUCIONALES, normalizeCargoRuleKey } from './cargosCatalog';
import {
  SolicitudEstadoHistorialEntry,
  appendCarnetHistorialEntry,
  normalizeSolicitudHistorial,
} from './solicitudHistorial';

export interface InvalidNameFieldDetail {
  field: 'primer_nombre' | 'segundo_nombre' | 'primer_apellido' | 'segundo_apellido' | 'nombre_completo';
  label: string;
  value: string;
  symbols: string[];
}

export interface SocorristaNameValidationResult {
  isValid: boolean;
  missingRequired: boolean;
  invalidSymbols: string[];
  invalidFields: InvalidNameFieldDetail[];
  fullName: string;
  message: string;
}

const VALID_NAME_CHAR_REGEX = /^[\p{L}\s]+$/u;
const INVALID_NAME_CHAR_GLOBAL_REGEX = /[^\p{L}\s]/gu;

function extractInvalidNameSymbols(text: string): string[] {
  const matches = text.match(INVALID_NAME_CHAR_GLOBAL_REGEX);
  if (!matches) return [];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const ch of matches) {
    if (!seen.has(ch)) {
      seen.add(ch);
      unique.push(ch);
    }
  }
  return unique;
}

/**
 * Valida que el nombre de un socorrista no contenga números ni símbolos impropios
 * de un nombre antes de solicitar o emitir un carnet institucional.
 * Únicamente permite letras (incluyendo tildes, diéresis y ñ/Ñ) y espacios.
 */
export function validateSocorristaNameForCarnet(socorrista?: {
  primer_nombre?: string | null;
  segundo_nombre?: string | null;
  primer_apellido?: string | null;
  segundo_apellido?: string | null;
  nombre_completo?: string | null;
} | null): SocorristaNameValidationResult {
  if (!socorrista) {
    return {
      isValid: false,
      missingRequired: true,
      invalidSymbols: [],
      invalidFields: [],
      fullName: '',
      message: 'No se encontró el nombre del elemento para validar.',
    };
  }

  const hasStructuredFields =
    socorrista.primer_nombre !== undefined ||
    socorrista.segundo_nombre !== undefined ||
    socorrista.primer_apellido !== undefined ||
    socorrista.segundo_apellido !== undefined;

  const invalidFields: InvalidNameFieldDetail[] = [];
  const allSymbolsSet = new Set<string>();
  let missingRequired = false;

  if (hasStructuredFields) {
    const fields: Array<{
      field: InvalidNameFieldDetail['field'];
      label: string;
      value: string;
      required: boolean;
    }> = [
      { field: 'primer_nombre', label: 'Primer nombre', value: String(socorrista.primer_nombre || '').trim(), required: true },
      { field: 'segundo_nombre', label: 'Segundo nombre', value: String(socorrista.segundo_nombre || '').trim(), required: false },
      { field: 'primer_apellido', label: 'Primer apellido', value: String(socorrista.primer_apellido || '').trim(), required: true },
      { field: 'segundo_apellido', label: 'Segundo apellido', value: String(socorrista.segundo_apellido || '').trim(), required: false },
    ];

    for (const item of fields) {
      if (item.required && !item.value) {
        missingRequired = true;
      }
      if (item.value && !VALID_NAME_CHAR_REGEX.test(item.value)) {
        const symbols = extractInvalidNameSymbols(item.value);
        symbols.forEach((s) => allSymbolsSet.add(s));
        invalidFields.push({
          field: item.field,
          label: item.label,
          value: item.value,
          symbols,
        });
      }
    }
  } else {
    const full = String(socorrista.nombre_completo || '').trim();
    if (!full) {
      missingRequired = true;
    } else if (!VALID_NAME_CHAR_REGEX.test(full)) {
      const symbols = extractInvalidNameSymbols(full);
      symbols.forEach((s) => allSymbolsSet.add(s));
      invalidFields.push({
        field: 'nombre_completo',
        label: 'Nombre completo',
        value: full,
        symbols,
      });
    }
  }

  const fullName = hasStructuredFields
    ? [
        socorrista.primer_nombre,
        socorrista.segundo_nombre,
        socorrista.primer_apellido,
        socorrista.segundo_apellido,
      ]
        .filter((part) => Boolean(part && String(part).trim()))
        .join(' ')
    : String(socorrista.nombre_completo || '').trim();

  const invalidSymbols = Array.from(allSymbolsSet);
  const isValid = !missingRequired && invalidFields.length === 0;

  let message = '';
  if (missingRequired && invalidSymbols.length > 0) {
    message = `El nombre del elemento está incompleto y contiene símbolos no permitidos (${invalidSymbols.map((s) => `"${s}"`).join(', ')}). Corrige el nombre en el perfil antes de solicitar el carnet.`;
  } else if (missingRequired) {
    message = 'El elemento no tiene registrados su primer nombre y primer apellido completos. Corrige el perfil antes de solicitar el carnet.';
  } else if (invalidSymbols.length > 0) {
    const fieldsSummary = invalidFields
      .map((f) => `${f.label}: "${f.value}"`)
      .join(' · ');
    message = `El nombre del elemento contiene caracteres o símbolos que no corresponden a un nombre (${invalidSymbols.map((s) => `"${s}"`).join(', ')}). Detectado en ${fieldsSummary}. Debe corregirse en el perfil del socorrista antes de solicitar el carnet.`;
  }

  return {
    isValid,
    missingRequired,
    invalidSymbols,
    invalidFields,
    fullName,
    message,
  };
}

export interface SocorristaCargoValidationResult {
  isValid: boolean;
  isMinor: boolean;
  age: number | null;
  currentCargo: string;
  matchedCanonicalCargo: string | null;
  requiredCargoForMinor: string;
  allowedOptions: string[];
  reason: 'ok' | 'missing' | 'not_in_catalog' | 'minor_must_be_aspirante';
  message: string;
}

export function isSocorristaMinor(socorrista?: {
  fecha_nacimiento?: string | null;
  dui?: string | null;
} | null): { isMinor: boolean; age: number | null } {
  if (!socorrista) return { isMinor: false, age: null };
  let age: number | null = null;
  if (socorrista.fecha_nacimiento) {
    const parts = String(socorrista.fecha_nacimiento).split('T')[0].split('-');
    if (parts.length === 3) {
      const birth = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      if (!Number.isNaN(birth.getTime())) {
        const now = new Date();
        let computed = now.getFullYear() - birth.getFullYear();
        const m = now.getMonth() - birth.getMonth();
        if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) {
          computed -= 1;
        }
        if (computed >= 0 && computed < 130) {
          age = computed;
        }
      }
    }
  }
  const duiMinor = String(socorrista.dui || '').trim().toLowerCase() === 'menor de edad';
  const isMinor = (age !== null && age < 18) || duiMinor;
  return { isMinor, age };
}

/**
 * Valida que el cargo_institucional del socorrista pertenezca al catálogo oficial de rangos.
 * Regla institucional: los menores de edad (< 18 años o DUI "Menor de edad") deben ser
 * "Aspirante a Socorrista".
 */
export function validateSocorristaCargoForCarnet(
  socorrista?: {
    cargo_institucional?: string | null;
    fecha_nacimiento?: string | null;
    dui?: string | null;
  } | null,
  officialCargos?: string[]
): SocorristaCargoValidationResult {
  const catalog =
    Array.isArray(officialCargos) && officialCargos.length > 0
      ? officialCargos
      : DEFAULT_CARGOS_INSTITUCIONALES;

  const aspiranteCanonical =
    catalog.find((c) => normalizeCargoRuleKey(c).includes('aspirante')) || 'Aspirante a Socorrista';

  const currentCargo = String(socorrista?.cargo_institucional || '').trim();
  const { isMinor, age } = isSocorristaMinor(socorrista);

  if (isMinor) {
    const isAspirante =
      Boolean(currentCargo) &&
      (normalizeCargoRuleKey(currentCargo) === normalizeCargoRuleKey(aspiranteCanonical) ||
        normalizeCargoRuleKey(currentCargo).includes('aspirante'));

    if (isAspirante) {
      return {
        isValid: true,
        isMinor: true,
        age,
        currentCargo,
        matchedCanonicalCargo: aspiranteCanonical,
        requiredCargoForMinor: aspiranteCanonical,
        allowedOptions: [aspiranteCanonical],
        reason: 'ok',
        message: '',
      };
    }

    return {
      isValid: false,
      isMinor: true,
      age,
      currentCargo,
      matchedCanonicalCargo: null,
      requiredCargoForMinor: aspiranteCanonical,
      allowedOptions: [aspiranteCanonical],
      reason: 'minor_must_be_aspirante',
      message: `Este elemento es menor de edad${
        age !== null ? ` (${age} años)` : ''
      }. Su cargo institucional para el carnet debe ser "${aspiranteCanonical}".`,
    };
  }

  if (!currentCargo) {
    return {
      isValid: false,
      isMinor: false,
      age,
      currentCargo: '',
      matchedCanonicalCargo: null,
      requiredCargoForMinor: aspiranteCanonical,
      allowedOptions: catalog,
      reason: 'missing',
      message:
        'El elemento no tiene un cargo institucional registrado. Selecciona un rango oficial del listado antes de enviar la solicitud.',
    };
  }

  const normalizedCurrent = normalizeCargoRuleKey(currentCargo);
  const matched = catalog.find((c) => normalizeCargoRuleKey(c) === normalizedCurrent) || null;

  if (matched) {
    return {
      isValid: true,
      isMinor: false,
      age,
      currentCargo,
      matchedCanonicalCargo: matched,
      requiredCargoForMinor: aspiranteCanonical,
      allowedOptions: catalog,
      reason: 'ok',
      message: '',
    };
  }

  return {
    isValid: false,
    isMinor: false,
    age,
    currentCargo,
    matchedCanonicalCargo: null,
    requiredCargoForMinor: aspiranteCanonical,
    allowedOptions: catalog,
    reason: 'not_in_catalog',
    message: `El cargo actual ("${currentCargo}") no coincide con el listado oficial de rangos. Selecciona un rango válido del listado para continuar.`,
  };
}

export async function updateSocorristaCargoForCarnetSafe(
  socorristaId: number,
  carnet: string,
  newCargo: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanCargo = String(newCargo || '').trim();
  if (!cleanCargo) {
    return { ok: false, error: 'Debes seleccionar un cargo institucional válido.' };
  }

  try {
    const { data, error } = await supabase.rpc('actualizar_cargo_socorrista_carnet', {
      p_socorrista_id: socorristaId,
      p_carnet: String(carnet || '').trim().toUpperCase(),
      p_cargo_institucional: cleanCargo,
    });

    if (!error) {
      if (data && typeof data === 'object' && (data as any).ok === false) {
        return { ok: false, error: (data as any).error || 'No se pudo actualizar el cargo institucional.' };
      }
      return { ok: true };
    }

    const msg = String(error.message || '').toLowerCase();
    const isMissingRpc =
      error.code === '42883' ||
      error.code === 'PGRST202' ||
      msg.includes('could not find the function') ||
      msg.includes('does not exist');

    if (!isMissingRpc) {
      return { ok: false, error: error.message };
    }
  } catch {
    // Continuar a fallback directo
  }

  try {
    const { error: updErr } = await supabase
      .from('socorristas')
      .update({ cargo_institucional: cleanCargo })
      .eq('id', socorristaId);

    if (!updErr) return { ok: true };
    return {
      ok: false,
      error:
        'No se pudo guardar el cargo institucional en el perfil. Ejecuta la migración 76 en Supabase o actualiza el rango desde el perfil del elemento.',
    };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Error al actualizar cargo institucional.' };
  }
}

export async function uploadCarnetPhotoWithFallback(
  rawFile: File,
  prefix: string
): Promise<string> {
  if (!rawFile || rawFile.size < 100) {
    throw new Error('El archivo de fotografía está vacío o dañado. Vuelve a tomar o seleccionar la imagen.');
  }

  const file = await optimizeImageForUpload(rawFile, {
    profile: 'carnet',
    modulo: 'carnet',
    bucketId: 'socorristas',
  });

  const safePrefix = (prefix || 'carnet')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40);
  const ext = getExtensionFromFile(file, 'jpg');
  const fileName = `${safePrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;

  try {
    let { error: uploadError } = await supabase.storage
      .from('socorristas')
      .upload(fileName, file, { upsert: true, contentType: file.type || 'image/jpeg' });

    if (uploadError) {
      const retry = await supabase.storage.from('socorristas').upload(fileName, file);
      uploadError = retry.error;
    }

    if (!uploadError) {
      const { data } = supabase.storage.from('socorristas').getPublicUrl(fileName);
      if (data?.publicUrl) {
        return data.publicUrl;
      }
    } else {
      console.warn('Subida a Storage rechazada por permisos, usando imagen compacta de respaldo:', uploadError);
    }
  } catch (err) {
    console.warn('Error subiendo fotografía a Storage, usando respaldo compacto:', err);
  }

  // Respaldo garantizado en formato data:image/jpeg compacto (~30-45 KB) si Storage aún no tiene política pública
  return fileToCompactDataUrl(file, 520, 0.82);
}

export const BLOCKING_CARNET_STATES = [
  'Pendiente',
  'En revisión',
  'Aprobada',
  'Aceptada',
  'En impresión',
  'Lista para entrega',
] as const;

export const UNBLOCKED_CARNET_STATES = [
  'Observada',
  'Completado',
  'Completada',
  'Finalizada',
  'Rechazada',
  'Cancelada',
  'Cancelado',
] as const;

export function isCompletedCarnetEstado(estado?: string | null): boolean {
  return estado === 'Completado' || estado === 'Completada' || estado === 'Finalizada';
}

export function isCancelledCarnetEstado(estado?: string | null): boolean {
  return estado === 'Cancelada' || estado === 'Cancelado';
}

export function isClosedCarnetEstado(estado?: string | null): boolean {
  return isCompletedCarnetEstado(estado) || isCancelledCarnetEstado(estado);
}

export function isAcceptedCarnetEstado(estado?: string | null): boolean {
  return estado === 'Aprobada' || estado === 'Aceptada';
}

export interface CarnetRequestStatusInfo {
  id: string | number;
  socorrista_id: number;
  estado_solicitud: string;
  fecha_solicitud: string;
  fecha_solicitud_original?: string | null;
  tipo_solicitud: string;
  motivo: string | null;
  detalles_motivo: string | null;
  observaciones: string | null;
  ultima_observacion?: string | null;
  ultima_observacion_at?: string | null;
  ultima_observacion_por?: string | null;
  fue_observada?: boolean;
  nota_correccion?: string | null;
  fecha_correccion?: string | null;
  revisado_por?: string | null;
  fecha_revision?: string | null;
  historial_estados?: SolicitudEstadoHistorialEntry[];
  solicitado_por: string | null;
  foto_url: string | null;
  lote_id: string | null;
  es_lote: boolean;
  source: 'db' | 'config';
  config_clave?: string;
}

export function isBlockingCarnetState(estado?: string | null): boolean {
  if (!estado) return false;
  return (BLOCKING_CARNET_STATES as readonly string[]).includes(estado);
}

export function formatCarnetRequestDate(isoDate?: string | null): string {
  if (!isoDate) return 'Fecha no disponible';
  const formatted = formatFechaHoraSV(isoDate, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: undefined,
    hour12: true,
  });
  return formatted === '-' ? 'Fecha no disponible' : formatted;
}

export async function fetchLatestCarnetRequestsMap(
  socorristaIds?: number[]
): Promise<Record<number, CarnetRequestStatusInfo>> {
  const result: Record<number, CarnetRequestStatusInfo> = {};

  const pickIfNewer = (entry: CarnetRequestStatusInfo) => {
    if (!entry.socorrista_id) return;
    const existing = result[entry.socorrista_id];
    if (!existing) {
      result[entry.socorrista_id] = entry;
      return;
    }
    const existingTime = new Date(existing.fecha_solicitud).getTime() || 0;
    const candidateTime = new Date(entry.fecha_solicitud).getTime() || 0;
    if (candidateTime > existingTime) {
      result[entry.socorrista_id] = entry;
    } else if (candidateTime === existingTime && existing.source === 'config' && entry.source === 'db') {
      result[entry.socorrista_id] = entry;
    }
  };

  try {
    let query = supabase
      .from('solicitudes_carnet')
      .select('*')
      .order('fecha_solicitud', { ascending: false });

    if (socorristaIds && socorristaIds.length > 0 && socorristaIds.length <= 200) {
      query = query.in('socorrista_id', socorristaIds);
    }

    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      data.forEach((row: any) => {
        const originalFecha =
          row.fecha_solicitud_original || row.fecha_solicitud || row.created_at || getElSalvadorIsoTimestamp();
        pickIfNewer({
          id: row.id,
          socorrista_id: Number(row.socorrista_id),
          estado_solicitud: row.estado_solicitud || 'Pendiente',
          fecha_solicitud: originalFecha,
          fecha_solicitud_original: row.fecha_solicitud_original || originalFecha,
          tipo_solicitud: row.tipo_solicitud || 'Nuevo',
          motivo: row.motivo || null,
          detalles_motivo: row.detalles_motivo || null,
          observaciones: row.observaciones || null,
          ultima_observacion: row.ultima_observacion || null,
          ultima_observacion_at: row.ultima_observacion_at || null,
          ultima_observacion_por: row.ultima_observacion_por || null,
          fue_observada: Boolean(row.fue_observada || row.estado_solicitud === 'Observada' || row.ultima_observacion),
          nota_correccion: row.nota_correccion || null,
          fecha_correccion: row.fecha_correccion || null,
          revisado_por: row.revisado_por || null,
          fecha_revision: row.fecha_revision || null,
          historial_estados: normalizeSolicitudHistorial(row.historial_estados),
          solicitado_por: row.solicitado_por || null,
          foto_url: row.foto_url || null,
          lote_id: row.lote_id || null,
          es_lote: Boolean(row.es_lote || row.lote_id),
          source: 'db',
        });
      });
    }
  } catch (e) {
    console.warn('Error consultando solicitudes_carnet:', e);
  }

  // Consultar respaldo en configuracion (`solicitud_carnet_%`)
  try {
    const { data: cfgRows } = await supabase
      .from('configuracion')
      .select('clave, valor')
      .like('clave', 'solicitud_carnet_%');

    if (Array.isArray(cfgRows)) {
      const idFilterSet = socorristaIds && socorristaIds.length > 0 ? new Set(socorristaIds.map(Number)) : null;
      cfgRows.forEach((row: any) => {
        try {
          const parsed = JSON.parse(row.valor);
          const socId = Number(parsed?.socorrista_id || 0);
          if (!socId) return;
          if (idFilterSet && !idFilterSet.has(socId)) return;
          const originalFecha =
            parsed.fecha_solicitud_original || parsed.fecha_solicitud || getElSalvadorIsoTimestamp();
          pickIfNewer({
            id: row.clave,
            socorrista_id: socId,
            estado_solicitud: parsed.estado_solicitud || 'Pendiente',
            fecha_solicitud: originalFecha,
            fecha_solicitud_original: parsed.fecha_solicitud_original || originalFecha,
            tipo_solicitud: parsed.tipo_solicitud || 'Nuevo',
            motivo: parsed.motivo || null,
            detalles_motivo: parsed.detalles_motivo || null,
            observaciones: parsed.observaciones || null,
            ultima_observacion: parsed.ultima_observacion || null,
            ultima_observacion_at: parsed.ultima_observacion_at || null,
            ultima_observacion_por: parsed.ultima_observacion_por || null,
            fue_observada: Boolean(parsed.fue_observada || parsed.estado_solicitud === 'Observada' || parsed.ultima_observacion),
            nota_correccion: parsed.nota_correccion || null,
            fecha_correccion: parsed.fecha_correccion || null,
            revisado_por: parsed.revisado_por || null,
            fecha_revision: parsed.fecha_revision || null,
            historial_estados: normalizeSolicitudHistorial(parsed.historial_estados),
            solicitado_por: parsed.solicitado_por || parsed.nombre_completo || null,
            foto_url: parsed.foto_url || null,
            lote_id: parsed.lote_id || null,
            es_lote: Boolean(parsed.es_lote || parsed.lote_id),
            source: 'config',
            config_clave: row.clave,
          });
        } catch {
          // Ignorar fila malformada
        }
      });
    }
  } catch (e) {
    console.warn('Error consultando respaldo configuracion solicitudes:', e);
  }

  return result;
}

export interface CreateCarnetSolicitudInput {
  socorrista_id: number;
  carnet?: string | null;
  nombre_completo?: string;
  seccional_id?: number | null;
  seccional_nombre?: string | null;
  tipo_solicitud: string;
  motivo?: string | null;
  detalles_motivo?: string | null;
  foto_url?: string | null;
  solicitado_por?: string | null;
  solicitado_por_email?: string | null;
  lote_id?: string | null;
  es_lote?: boolean;
}

export async function createCarnetSolicitudSafe(
  input: CreateCarnetSolicitudInput
): Promise<{ ok: boolean; via: 'db' | 'config'; error?: string }> {
  if (input.nombre_completo && input.nombre_completo.trim()) {
    const nameCheck = validateSocorristaNameForCarnet({ nombre_completo: input.nombre_completo });
    if (!nameCheck.isValid) {
      return { ok: false, via: 'db', error: nameCheck.message };
    }
  }

  const nowIso = getElSalvadorIsoTimestamp();

  const corePayload = {
    socorrista_id: input.socorrista_id,
    tipo_solicitud: input.tipo_solicitud,
    motivo: input.motivo || null,
    detalles_motivo: input.detalles_motivo || null,
    foto_url: input.foto_url || null,
    estado_solicitud: 'Pendiente',
    fecha_solicitud: nowIso,
  };

  const extendedPayload = {
    ...corePayload,
    seccional_id: input.seccional_id ?? null,
    seccional_nombre: input.seccional_nombre ?? null,
    solicitado_por: input.solicitado_por ?? input.nombre_completo ?? null,
    solicitado_por_email: input.solicitado_por_email ?? null,
  };

  const initialHistorial: SolicitudEstadoHistorialEntry[] = [
    {
      estado_anterior: null,
      estado_nuevo: 'Pendiente',
      fecha: nowIso,
      usuario_nombre: input.solicitado_por || input.nombre_completo || 'Solicitante',
      usuario_email: input.solicitado_por_email || null,
      tipo_evento: 'creacion',
      observacion: null,
      observacion_resuelta: null,
      comentario: input.es_lote
        ? 'Solicitud de carnet registrada en lote'
        : 'Solicitud de carnet registrada',
    },
  ];

  const batchPayload = {
    ...extendedPayload,
    lote_id: input.lote_id ?? null,
    es_lote: Boolean(input.es_lote),
  };

  const fullAuditPayload = {
    ...batchPayload,
    fecha_solicitud_original: nowIso,
    historial_estados: initialHistorial,
    fue_observada: false,
    total_observaciones: 0,
    total_correcciones: 0,
  };

  // 0. Intento completo con historial_estados y fecha_solicitud_original (migración 81)
  let { error: err0 } = await supabase.from('solicitudes_carnet').insert([fullAuditPayload]);
  if (!err0) return { ok: true, via: 'db' };

  // 1. Intento completo con lote_id / es_lote (migración 35)
  let { error: err1 } = await supabase.from('solicitudes_carnet').insert([batchPayload]);
  if (!err1) return { ok: true, via: 'db' };

  // 2. Fallback sin lote_id / es_lote (migración 31)
  let { error: err2 } = await supabase.from('solicitudes_carnet').insert([extendedPayload]);
  if (!err2) {
    // Guardar metadato del lote en configuracion si era lote para no perder trazabilidad
    if (input.es_lote && input.lote_id) {
      try {
        await supabase.from('configuracion').insert({
          clave: `solicitud_carnet_${input.socorrista_id}_${Date.now()}`,
          valor: JSON.stringify({
            ...fullAuditPayload,
            carnet: input.carnet || '',
            nombre_completo: input.nombre_completo || '',
            fecha_solicitud: nowIso,
          }),
        });
      } catch {}
    }
    return { ok: true, via: 'db' };
  }

  // 3. Fallback mínimo corePayload
  let { error: err3 } = await supabase.from('solicitudes_carnet').insert([corePayload]);
  if (!err3) return { ok: true, via: 'db' };

  // 4. Fallback a configuracion si RLS impide INSERT directo
  try {
    const { error: cfgErr } = await supabase.from('configuracion').insert({
      clave: `solicitud_carnet_${input.socorrista_id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      valor: JSON.stringify({
        ...fullAuditPayload,
        carnet: input.carnet || '',
        nombre_completo: input.nombre_completo || '',
        fecha_solicitud: nowIso,
      }),
    });
    if (!cfgErr) return { ok: true, via: 'config' };
    return { ok: false, via: 'config', error: cfgErr.message };
  } catch (e: any) {
    return { ok: false, via: 'config', error: e?.message || err3.message || err1.message || err0.message };
  }
}

export interface ResubmitCarnetSolicitudInput extends CreateCarnetSolicitudInput {
  previousRequest: CarnetRequestStatusInfo;
}

export async function resubmitCarnetSolicitudSafe(
  input: ResubmitCarnetSolicitudInput
): Promise<{ ok: boolean; via: 'db' | 'config'; error?: string }> {
  if (input.nombre_completo && input.nombre_completo.trim()) {
    const nameCheck = validateSocorristaNameForCarnet({ nombre_completo: input.nombre_completo });
    if (!nameCheck.isValid) {
      return { ok: false, via: 'db', error: nameCheck.message };
    }
  }

  const nowIso = getElSalvadorIsoTimestamp();
  const prev = input.previousRequest;
  const originalFecha = prev.fecha_solicitud_original || prev.fecha_solicitud || nowIso;
  const prevObservacion = (prev.observaciones || prev.ultima_observacion || '').trim() || null;
  const actorName = input.solicitado_por || input.nombre_completo || prev.solicitado_por || 'Solicitante';

  const changesSummaryParts: string[] = [];
  if (input.foto_url && input.foto_url !== prev.foto_url) {
    changesSummaryParts.push('Fotografía actualizada');
  }
  if (input.tipo_solicitud && input.tipo_solicitud !== prev.tipo_solicitud) {
    changesSummaryParts.push(`Tipo cambiado a ${input.tipo_solicitud}`);
  }
  const correctionSummary =
    changesSummaryParts.length > 0
      ? `Solicitud corregida y reenviada (${changesSummaryParts.join(' · ')})`
      : 'Solicitud corregida y reenviada para nueva revisión';

  const nextHistorial = appendCarnetHistorialEntry(
    {
      estado_solicitud: prev.estado_solicitud,
      fecha_solicitud: originalFecha,
      fecha_solicitud_original: originalFecha,
      historial_estados: prev.historial_estados,
      solicitado_por: prev.solicitado_por,
      revisado_por: prev.revisado_por,
      fecha_revision: prev.fecha_revision,
      observaciones: prev.observaciones,
      ultima_observacion: prev.ultima_observacion,
      es_lote: prev.es_lote,
    },
    {
      estado_anterior: prev.estado_solicitud || 'Observada',
      estado_nuevo: 'Pendiente',
      fecha: nowIso,
      usuario_nombre: actorName,
      usuario_email: input.solicitado_por_email || null,
      tipo_evento: 'correccion',
      observacion: null,
      observacion_resuelta: prevObservacion,
      comentario: correctionSummary,
    }
  );

  // Importante: MANTENER fecha_solicitud original sin sobrescribirla al corregir/reenviar
  const baseUpdateFields = {
    tipo_solicitud: input.tipo_solicitud,
    motivo: input.motivo || null,
    detalles_motivo: input.detalles_motivo || null,
    foto_url: input.foto_url || prev.foto_url || null,
    estado_solicitud: 'Pendiente',
    observaciones: null,
    revisado_por: null,
    fecha_revision: null,
    solicitado_por: input.solicitado_por ?? input.nombre_completo ?? prev.solicitado_por ?? null,
    solicitado_por_email: input.solicitado_por_email ?? null,
    fecha_solicitud: originalFecha,
    updated_at: nowIso,
  };

  const fullUpdateFields = {
    ...baseUpdateFields,
    fecha_solicitud_original: originalFecha,
    fecha_correccion: nowIso,
    nota_correccion: correctionSummary,
    fue_observada: true,
    ultima_observacion: prevObservacion,
    ultima_observacion_por: prev.revisado_por || prev.ultima_observacion_por || null,
    ultima_observacion_at: prev.fecha_revision || prev.ultima_observacion_at || null,
    historial_estados: nextHistorial,
  };

  if (prev.source === 'config' && prev.config_clave) {
    try {
      const updatedCfgPayload = {
        socorrista_id: input.socorrista_id,
        carnet: input.carnet || '',
        nombre_completo: input.nombre_completo || '',
        seccional_id: input.seccional_id ?? null,
        seccional_nombre: input.seccional_nombre ?? null,
        ...fullUpdateFields,
        lote_id: prev.lote_id ?? null,
        es_lote: Boolean(prev.es_lote),
      };
      const { error: cfgUpdErr } = await supabase
        .from('configuracion')
        .update({ valor: JSON.stringify(updatedCfgPayload) })
        .eq('clave', prev.config_clave);

      if (!cfgUpdErr) return { ok: true, via: 'config' };
    } catch {}
  }

  if (prev.source === 'db' && prev.id !== undefined && prev.id !== null) {
    try {
      const { data: fullRows, error: fullErr } = await supabase
        .from('solicitudes_carnet')
        .update(fullUpdateFields)
        .eq('id', prev.id)
        .select('id');

      if (!fullErr && Array.isArray(fullRows) && fullRows.length > 0) {
        return { ok: true, via: 'db' };
      }

      const { data: updRows, error: updErr } = await supabase
        .from('solicitudes_carnet')
        .update(baseUpdateFields)
        .eq('id', prev.id)
        .select('id');

      if (!updErr && Array.isArray(updRows) && updRows.length > 0) {
        return { ok: true, via: 'db' };
      }

      // Fallback sin columnas opcionales revisado_por / updated_at / solicitado_por_email
      const { revisado_por: _r, fecha_revision: _fr, solicitado_por_email: _e, updated_at: _u, ...minimalUpdate } =
        baseUpdateFields;
      const { data: retryRows, error: retryErr } = await supabase
        .from('solicitudes_carnet')
        .update(minimalUpdate)
        .eq('id', prev.id)
        .select('id');

      if (!retryErr && Array.isArray(retryRows) && retryRows.length > 0) {
        return { ok: true, via: 'db' };
      }
    } catch {}
  }

  // Fallback seguro si RLS aún no permite UPDATE a usuarios públicos sobre filas Observadas/Rechazadas:
  // crear nueva solicitud para que el cambio quede registrado de inmediato.
  return createCarnetSolicitudSafe(input);
}

export interface CorrectObservedCarnetInput {
  solicitudId: number | string;
  source: 'db' | 'config';
  configClave?: string;
  socorristaId: number;
  primer_nombre: string;
  segundo_nombre?: string | null;
  primer_apellido: string;
  segundo_apellido?: string | null;
  foto_url?: string | null;
  foto_analisis?: {
    status: string;
    score: number;
    summary: string;
    checked_at?: string;
  } | null;
  foto_fondo_reemplazado?: boolean | null;
  nota_correccion?: string | null;
  fecha_solicitud_original?: string | null;
  previous_estado?: string | null;
  previous_observacion?: string | null;
  previous_revisado_por?: string | null;
  previous_fecha_revision?: string | null;
  previous_historial?: SolicitudEstadoHistorialEntry[];
  solicitado_por?: string | null;
  actor_nombre?: string | null;
  actor_email?: string | null;
  name_changed?: boolean;
  photo_changed?: boolean;
}

export async function correctObservedCarnetSolicitudSafe(
  input: CorrectObservedCarnetInput
): Promise<{
  ok: boolean;
  via: 'rpc' | 'db' | 'config';
  fullName: string;
  updatedAt: string;
  fechaSolicitudOriginal: string;
  ultimaObservacion: string | null;
  historialEstados: SolicitudEstadoHistorialEntry[];
  error?: string;
}> {
  const primerNombre = String(input.primer_nombre || '').trim().toUpperCase();
  const segundoNombre = String(input.segundo_nombre || '').trim().toUpperCase();
  const primerApellido = String(input.primer_apellido || '').trim().toUpperCase();
  const segundoApellido = String(input.segundo_apellido || '').trim().toUpperCase();

  const nameValidation = validateSocorristaNameForCarnet({
    primer_nombre: primerNombre,
    segundo_nombre: segundoNombre || null,
    primer_apellido: primerApellido,
    segundo_apellido: segundoApellido || null,
  });

  const nowIso = getElSalvadorIsoTimestamp();
  const originalFecha = input.fecha_solicitud_original || nowIso;
  const prevObs = (input.previous_observacion || '').trim() || null;

  if (!nameValidation.isValid) {
    return {
      ok: false,
      via: 'db',
      fullName: nameValidation.fullName,
      updatedAt: nowIso,
      fechaSolicitudOriginal: originalFecha,
      ultimaObservacion: prevObs,
      historialEstados: normalizeSolicitudHistorial(input.previous_historial),
      error: nameValidation.message,
    };
  }

  const fullName = [primerNombre, segundoNombre, primerApellido, segundoApellido]
    .filter(Boolean)
    .join(' ');
  const notaLimpia = input.nota_correccion ? input.nota_correccion.trim() : null;
  const fotoAnalisisPayload = input.foto_analisis
    ? {
        ...input.foto_analisis,
        checked_at: input.foto_analisis.checked_at || nowIso,
      }
    : null;

  const changeParts: string[] = [];
  if (input.name_changed) changeParts.push(`Nombre actualizado a ${fullName}`);
  if (input.photo_changed) changeParts.push('Fotografía actualizada');
  if (notaLimpia) changeParts.push(notaLimpia);
  const correctionSummary =
    changeParts.length > 0 ? changeParts.join(' · ') : 'Corrección reenviada para nueva revisión';

  const nextHistorialLocal = appendCarnetHistorialEntry(
    {
      estado_solicitud: input.previous_estado || 'Observada',
      fecha_solicitud: originalFecha,
      fecha_solicitud_original: originalFecha,
      historial_estados: input.previous_historial,
      solicitado_por: input.solicitado_por || fullName,
      revisado_por: input.previous_revisado_por,
      fecha_revision: input.previous_fecha_revision,
      observaciones: prevObs,
      ultima_observacion: prevObs,
    },
    {
      estado_anterior: input.previous_estado || 'Observada',
      estado_nuevo: 'Pendiente',
      fecha: nowIso,
      usuario_nombre: input.actor_nombre || input.solicitado_por || fullName || 'Solicitante',
      usuario_email: input.actor_email || null,
      tipo_evento: 'correccion',
      observacion: null,
      observacion_resuelta: prevObs,
      comentario: correctionSummary,
    }
  );

  if (input.source === 'config' && input.configClave) {
    try {
      // Actualizar perfil de socorrista si hay permisos
      if (input.socorristaId > 0) {
        const socPatch: Record<string, any> = {
          primer_nombre: primerNombre,
          segundo_nombre: segundoNombre || null,
          primer_apellido: primerApellido,
          segundo_apellido: segundoApellido || null,
        };
        if (input.foto_url) socPatch.foto_url = input.foto_url;
        await supabase.from('socorristas').update(socPatch).eq('id', input.socorristaId);
      }

      const { data: existing } = await supabase
        .from('configuracion')
        .select('valor')
        .eq('clave', input.configClave)
        .maybeSingle();
      const currentObj = existing?.valor ? JSON.parse(existing.valor) : {};
      const keptOriginalFecha =
        currentObj.fecha_solicitud_original || currentObj.fecha_solicitud || originalFecha;
      const keptPrevObs =
        (currentObj.observaciones || currentObj.ultima_observacion || prevObs || '').trim() || null;

      const { error: cfgErr } = await supabase
        .from('configuracion')
        .update({
          valor: JSON.stringify({
            ...currentObj,
            nombre_completo: fullName,
            primer_nombre: primerNombre,
            segundo_nombre: segundoNombre || null,
            primer_apellido: primerApellido,
            segundo_apellido: segundoApellido || null,
            foto_url: input.foto_url ?? currentObj.foto_url ?? null,
            estado_solicitud: 'Pendiente',
            observaciones: null,
            revisado_por: null,
            fecha_revision: null,
            nota_correccion: notaLimpia,
            fecha_correccion: nowIso,
            fecha_solicitud: keptOriginalFecha,
            fecha_solicitud_original: keptOriginalFecha,
            fue_observada: true,
            ultima_observacion: keptPrevObs,
            ultima_observacion_por:
              currentObj.revisado_por || currentObj.ultima_observacion_por || input.previous_revisado_por || null,
            ultima_observacion_at:
              currentObj.fecha_revision || currentObj.ultima_observacion_at || input.previous_fecha_revision || null,
            total_correcciones: Number(currentObj.total_correcciones || 0) + 1,
            historial_estados: nextHistorialLocal,
            updated_at: nowIso,
          }),
        })
        .eq('clave', input.configClave);

      if (!cfgErr) {
        return {
          ok: true,
          via: 'config',
          fullName,
          updatedAt: nowIso,
          fechaSolicitudOriginal: keptOriginalFecha,
          ultimaObservacion: keptPrevObs,
          historialEstados: nextHistorialLocal,
        };
      }
      return {
        ok: false,
        via: 'config',
        fullName,
        updatedAt: nowIso,
        fechaSolicitudOriginal: keptOriginalFecha,
        ultimaObservacion: keptPrevObs,
        historialEstados: nextHistorialLocal,
        error: cfgErr.message,
      };
    } catch (e: any) {
      return {
        ok: false,
        via: 'config',
        fullName,
        updatedAt: nowIso,
        fechaSolicitudOriginal: originalFecha,
        ultimaObservacion: prevObs,
        historialEstados: nextHistorialLocal,
        error: e?.message || 'Error al guardar corrección.',
      };
    }
  }

  // 1. Intentar vía RPC SECURITY DEFINER (Migración 81 / 56 — permite corregir nombre y foto sin requerir edit_socorristas)
  const numericId = Number(input.solicitudId);
  if (!Number.isNaN(numericId) && numericId > 0) {
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('corregir_solicitud_carnet', {
        p_solicitud_id: numericId,
        p_primer_nombre: primerNombre,
        p_segundo_nombre: segundoNombre || null,
        p_primer_apellido: primerApellido,
        p_segundo_apellido: segundoApellido || null,
        p_foto_url: input.foto_url ?? null,
        p_foto_analisis: fotoAnalisisPayload,
        p_foto_fondo_reemplazado:
          typeof input.foto_fondo_reemplazado === 'boolean' ? input.foto_fondo_reemplazado : null,
        p_nota_correccion: notaLimpia,
      });

      if (!rpcErr) {
        const rpcObj = rpcData && typeof rpcData === 'object' ? (rpcData as any) : null;
        const returnedHistory = rpcObj?.historial_estados
          ? normalizeSolicitudHistorial(rpcObj.historial_estados)
          : nextHistorialLocal;
        const returnedOriginalFecha = rpcObj?.fecha_solicitud || originalFecha;
        const returnedLastObs = rpcObj?.ultima_observacion ?? prevObs;

        // Si el servidor aún tenía la versión previa de la RPC (Migración 56 sin historial_estados),
        // restaurar en segundo plano la fecha original de la solicitud para que no se sobrescriba.
        if (!rpcObj?.historial_estados && input.fecha_solicitud_original) {
          try {
            await supabase
              .from('solicitudes_carnet')
              .update({ fecha_solicitud: input.fecha_solicitud_original })
              .eq('id', numericId);
          } catch {}
        }

        return {
          ok: true,
          via: 'rpc',
          fullName,
          updatedAt: rpcObj?.fecha_correccion || nowIso,
          fechaSolicitudOriginal: returnedOriginalFecha,
          ultimaObservacion: returnedLastObs,
          historialEstados: returnedHistory,
        };
      }

      const rpcMsg = (rpcErr.message || '').toLowerCase();
      const isMissingRpc =
        rpcErr.code === '42883' ||
        rpcErr.code === 'PGRST202' ||
        rpcMsg.includes('could not find the function') ||
        rpcMsg.includes('does not exist');

      if (!isMissingRpc) {
        return {
          ok: false,
          via: 'rpc',
          fullName,
          updatedAt: nowIso,
          fechaSolicitudOriginal: originalFecha,
          ultimaObservacion: prevObs,
          historialEstados: nextHistorialLocal,
          error: rpcErr.message,
        };
      }
    } catch {
      // Continuar al fallback directo de tablas
    }
  }

  // 2. Fallback directo sobre tablas si Migración 56/81 aún no ha sido ejecutada
  try {
    if (input.socorristaId > 0) {
      const socPatch: Record<string, any> = {
        primer_nombre: primerNombre,
        segundo_nombre: segundoNombre || null,
        primer_apellido: primerApellido,
        segundo_apellido: segundoApellido || null,
      };
      if (input.foto_url) {
        socPatch.foto_url = input.foto_url;
      }
      const { error: socErr } = await supabase
        .from('socorristas')
        .update(socPatch)
        .eq('id', input.socorristaId);

      if (socErr) {
        return {
          ok: false,
          via: 'db',
          fullName,
          updatedAt: nowIso,
          fechaSolicitudOriginal: originalFecha,
          ultimaObservacion: prevObs,
          historialEstados: nextHistorialLocal,
          error:
            'No se pudo actualizar el nombre del elemento en la base de datos. Ejecuta la migración 81 en Supabase para habilitar la corrección directa con historial.',
        };
      }
    }

    // Importante: MANTENER fecha_solicitud original sin sobrescribirla
    const fullAuditUpdate: Record<string, any> = {
      estado_solicitud: 'Pendiente',
      observaciones: null,
      revisado_por: null,
      fecha_revision: null,
      fecha_solicitud: originalFecha,
      fecha_solicitud_original: originalFecha,
      updated_at: nowIso,
      nota_correccion: notaLimpia,
      fecha_correccion: nowIso,
      fue_observada: true,
      ultima_observacion: prevObs,
      ultima_observacion_por: input.previous_revisado_por || null,
      ultima_observacion_at: input.previous_fecha_revision || null,
      historial_estados: nextHistorialLocal,
    };
    if (input.foto_url) {
      fullAuditUpdate.foto_url = input.foto_url;
    }
    if (fotoAnalisisPayload) {
      fullAuditUpdate.foto_analisis = fotoAnalisisPayload;
    }
    if (typeof input.foto_fondo_reemplazado === 'boolean') {
      fullAuditUpdate.foto_fondo_reemplazado = input.foto_fondo_reemplazado;
    }

    const { data: auditRows, error: err0 } = await supabase
      .from('solicitudes_carnet')
      .update(fullAuditUpdate)
      .eq('id', input.solicitudId)
      .select('id');

    if (!err0 && Array.isArray(auditRows) && auditRows.length > 0) {
      return {
        ok: true,
        via: 'db',
        fullName,
        updatedAt: nowIso,
        fechaSolicitudOriginal: originalFecha,
        ultimaObservacion: prevObs,
        historialEstados: nextHistorialLocal,
      };
    }

    const fullUpdate: Record<string, any> = {
      estado_solicitud: 'Pendiente',
      observaciones: null,
      revisado_por: null,
      fecha_revision: null,
      fecha_solicitud: originalFecha,
      updated_at: nowIso,
      nota_correccion: notaLimpia,
      fecha_correccion: nowIso,
    };
    if (input.foto_url) {
      fullUpdate.foto_url = input.foto_url;
    }
    if (fotoAnalisisPayload) {
      fullUpdate.foto_analisis = fotoAnalisisPayload;
    }
    if (typeof input.foto_fondo_reemplazado === 'boolean') {
      fullUpdate.foto_fondo_reemplazado = input.foto_fondo_reemplazado;
    }

    const { data: updRows, error: err1 } = await supabase
      .from('solicitudes_carnet')
      .update(fullUpdate)
      .eq('id', input.solicitudId)
      .select('id');

    if (!err1 && Array.isArray(updRows) && updRows.length > 0) {
      return {
        ok: true,
        via: 'db',
        fullName,
        updatedAt: nowIso,
        fechaSolicitudOriginal: originalFecha,
        ultimaObservacion: prevObs,
        historialEstados: nextHistorialLocal,
      };
    }

    // Fallback sin columnas nuevas de migración 56 / 53
    const baseUpdate: Record<string, any> = {
      estado_solicitud: 'Pendiente',
      observaciones: null,
      revisado_por: null,
      fecha_revision: null,
      fecha_solicitud: originalFecha,
    };
    if (input.foto_url) {
      baseUpdate.foto_url = input.foto_url;
    }
    const { data: retryRows, error: err2 } = await supabase
      .from('solicitudes_carnet')
      .update(baseUpdate)
      .eq('id', input.solicitudId)
      .select('id');

    if (!err2 && Array.isArray(retryRows) && retryRows.length > 0) {
      return {
        ok: true,
        via: 'db',
        fullName,
        updatedAt: nowIso,
        fechaSolicitudOriginal: originalFecha,
        ultimaObservacion: prevObs,
        historialEstados: nextHistorialLocal,
      };
    }

    return {
      ok: false,
      via: 'db',
      fullName,
      updatedAt: nowIso,
      fechaSolicitudOriginal: originalFecha,
      ultimaObservacion: prevObs,
      historialEstados: nextHistorialLocal,
      error: err2?.message || err1?.message || err0?.message || 'No se pudo reenviar la solicitud corregida.',
    };
  } catch (e: any) {
    return {
      ok: false,
      via: 'db',
      fullName,
      updatedAt: nowIso,
      fechaSolicitudOriginal: originalFecha,
      ultimaObservacion: prevObs,
      historialEstados: nextHistorialLocal,
      error: e?.message || 'Error de red al guardar la corrección.',
    };
  }
}

export interface CancelCarnetSolicitudInput {
  solicitudId: number | string;
  source: 'db' | 'config';
  configClave?: string;
  motivo_cancelacion?: string | null;
  cancelado_por?: string | null;
}

export async function cancelCarnetSolicitudSafe(
  input: CancelCarnetSolicitudInput
): Promise<{ ok: boolean; via: 'rpc' | 'db' | 'config'; updatedAt: string; error?: string }> {
  const nowIso = getElSalvadorIsoTimestamp();
  const motivoLimpio = input.motivo_cancelacion ? input.motivo_cancelacion.trim() : null;
  const canceladoPor = input.cancelado_por ? input.cancelado_por.trim() : null;

  if (input.source === 'config' && input.configClave) {
    try {
      const { data: existing } = await supabase
        .from('configuracion')
        .select('valor')
        .eq('clave', input.configClave)
        .maybeSingle();
      const currentObj = existing?.valor ? JSON.parse(existing.valor) : {};
      const nextHist = appendCarnetHistorialEntry(currentObj, {
        estado_anterior: currentObj.estado_solicitud || 'Pendiente',
        estado_nuevo: 'Cancelada',
        fecha: nowIso,
        usuario_nombre: canceladoPor || 'Solicitante',
        tipo_evento: 'cancelacion',
        comentario: motivoLimpio || 'Solicitud cancelada',
      });
      const { error: cfgErr } = await supabase
        .from('configuracion')
        .update({
          valor: JSON.stringify({
            ...currentObj,
            estado_solicitud: 'Cancelada',
            motivo_cancelacion: motivoLimpio,
            cancelado_por: canceladoPor,
            fecha_cancelacion: nowIso,
            historial_estados: nextHist,
            updated_at: nowIso,
          }),
        })
        .eq('clave', input.configClave);

      if (!cfgErr) {
        return { ok: true, via: 'config', updatedAt: nowIso };
      }
      return { ok: false, via: 'config', updatedAt: nowIso, error: cfgErr.message };
    } catch (e: any) {
      return { ok: false, via: 'config', updatedAt: nowIso, error: e?.message || 'Error al cancelar la solicitud.' };
    }
  }

  // 1. Intentar vía RPC SECURITY DEFINER (Migración 81 / 56)
  const numericId = Number(input.solicitudId);
  if (!Number.isNaN(numericId) && numericId > 0) {
    try {
      const { error: rpcErr } = await supabase.rpc('cancelar_solicitud_carnet', {
        p_solicitud_id: numericId,
        p_motivo: motivoLimpio,
        p_cancelado_por: canceladoPor,
      });

      if (!rpcErr) {
        return { ok: true, via: 'rpc', updatedAt: nowIso };
      }

      const rpcMsg = (rpcErr.message || '').toLowerCase();
      const isMissingRpc =
        rpcErr.code === '42883' ||
        rpcErr.code === 'PGRST202' ||
        rpcMsg.includes('could not find the function') ||
        rpcMsg.includes('does not exist');

      if (!isMissingRpc) {
        return { ok: false, via: 'rpc', updatedAt: nowIso, error: rpcErr.message };
      }
    } catch {
      // Continuar al fallback directo
    }
  }

  // 2. Fallback directo sobre tabla
  try {
    const fullPayload: Record<string, any> = {
      estado_solicitud: 'Cancelada',
      motivo_cancelacion: motivoLimpio,
      cancelado_por: canceladoPor,
      fecha_cancelacion: nowIso,
      updated_at: nowIso,
    };

    const { data: rows1, error: err1 } = await supabase
      .from('solicitudes_carnet')
      .update(fullPayload)
      .eq('id', input.solicitudId)
      .select('id');

    if (!err1 && Array.isArray(rows1) && rows1.length > 0) {
      return { ok: true, via: 'db', updatedAt: nowIso };
    }

    // Fallback sin columnas nuevas de migración 56
    const { data: rows2, error: err2 } = await supabase
      .from('solicitudes_carnet')
      .update({
        estado_solicitud: 'Cancelada',
        observaciones: motivoLimpio
          ? `Cancelada por solicitante: ${motivoLimpio}`
          : 'Cancelada por solicitante',
      })
      .eq('id', input.solicitudId)
      .select('id');

    if (!err2 && Array.isArray(rows2) && rows2.length > 0) {
      return { ok: true, via: 'db', updatedAt: nowIso };
    }

    const errMsg = err2?.message || err1?.message || '';
    if (err2?.code === '23514' || err1?.code === '23514' || errMsg.toLowerCase().includes('check constraint')) {
      return {
        ok: false,
        via: 'db',
        updatedAt: nowIso,
        error:
          'La base de datos aún no tiene habilitado el estado "Cancelada". Ejecuta el archivo 56_correccion_cancelacion_solicitudes_carnet.sql en Supabase.',
      };
    }

    return {
      ok: false,
      via: 'db',
      updatedAt: nowIso,
      error: errMsg || 'No se pudo cancelar la solicitud.',
    };
  } catch (e: any) {
    return {
      ok: false,
      via: 'db',
      updatedAt: nowIso,
      error: e?.message || 'Error de red al cancelar la solicitud.',
    };
  }
}
