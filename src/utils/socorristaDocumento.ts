export type TipoDocumentoSocorrista =
  | 'DUI'
  | 'Carnet de Minoridad'
  | 'Carnet de Residencia'
  | 'Pasaporte'
  | 'Menor sin documento';

export const NACIONALIDADES_COMUNES: { value: string; label: string }[] = [
  { value: 'El Salvador', label: 'El Salvador (Salvadoreño/a)' },
  { value: 'Guatemala', label: 'Guatemala (Guatemalteco/a)' },
  { value: 'Honduras', label: 'Honduras (Hondureño/a)' },
  { value: 'Nicaragua', label: 'Nicaragua (Nicaragüense)' },
  { value: 'Costa Rica', label: 'Costa Rica (Costarricense)' },
  { value: 'Panamá', label: 'Panamá (Panameño/a)' },
  { value: 'México', label: 'México (Mexicano/a)' },
  { value: 'Estados Unidos', label: 'Estados Unidos (Estadounidense)' },
  { value: 'Colombia', label: 'Colombia (Colombiano/a)' },
  { value: 'Venezuela', label: 'Venezuela (Venezolano/a)' },
  { value: 'España', label: 'España (Español/a)' },
  { value: 'Otra', label: 'Otra nacionalidad...' },
];

export function isSalvadoreno(nacionalidad?: string | null): boolean {
  const norm = String(nacionalidad || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!norm) return true;
  return (
    norm === 'el salvador' ||
    norm === 'salvadorena' ||
    norm === 'salvadoreno' ||
    norm === 'salvadoreno/a' ||
    norm === 'salvadorena/o' ||
    norm === 'sv' ||
    norm === 'slv'
  );
}

export function formatDuiMask(value: string): string {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length <= 8) return digits;
  return `${digits.slice(0, 8)}-${digits.slice(8, 9)}`;
}

export function formatForeignDocumentInput(value: string): string {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\-\s]/g, '')
    .slice(0, 32);
}

export function normalizeDocumentoAlphanumeric(value?: string | null): string {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export interface SocorristaDocumentoInfo {
  nacionalidad: string;
  isExtranjero: boolean;
  tipoDocumento: TipoDocumentoSocorrista;
  numeroDocumento: string;
  numeroResidencia: string;
  numeroPasaporte: string;
  etiquetaDocumento: string;
}

export function getSocorristaDocumentoInfo(soc?: {
  nacionalidad?: string | null;
  tipo_documento?: string | null;
  dui?: string | null;
  numero_residencia?: string | null;
  numero_pasaporte?: string | null;
} | null): SocorristaDocumentoInfo {
  const rawNac = String(soc?.nacionalidad || '').trim();
  const res = String(soc?.numero_residencia || '').trim();
  const pas = String(soc?.numero_pasaporte || '').trim();
  const dui = String(soc?.dui || '').trim();
  const rawTipo = String(soc?.tipo_documento || '').trim();

  const extranjeroByDoc =
    rawTipo === 'Carnet de Residencia' ||
    rawTipo === 'Pasaporte' ||
    Boolean(res || pas);
  const isExtranjero = !isSalvadoreno(rawNac) || extranjeroByDoc;
  const nacionalidad = rawNac || (isExtranjero ? 'Extranjero' : 'El Salvador');

  let tipoDocumento: TipoDocumentoSocorrista = 'DUI';
  if (rawTipo === 'Carnet de Residencia' || (!rawTipo && res)) {
    tipoDocumento = 'Carnet de Residencia';
  } else if (rawTipo === 'Pasaporte' || (!rawTipo && pas)) {
    tipoDocumento = 'Pasaporte';
  } else if (rawTipo === 'Carnet de Minoridad') {
    tipoDocumento = 'Carnet de Minoridad';
  } else if (
    rawTipo === 'Menor sin documento' ||
    dui.toLowerCase() === 'menor de edad'
  ) {
    tipoDocumento = 'Menor sin documento';
  } else if (isExtranjero) {
    tipoDocumento = res ? 'Carnet de Residencia' : 'Pasaporte';
  } else {
    tipoDocumento = 'DUI';
  }

  let numeroDocumento = dui;
  if (tipoDocumento === 'Carnet de Residencia') {
    numeroDocumento = res || dui;
  } else if (tipoDocumento === 'Pasaporte') {
    numeroDocumento = pas || dui;
  }

  const etiquetaDocumento =
    tipoDocumento === 'Carnet de Residencia'
      ? 'Carnet de Residencia'
      : tipoDocumento === 'Pasaporte'
        ? 'Pasaporte'
        : tipoDocumento === 'Carnet de Minoridad'
          ? 'Carnet de Minoridad'
          : tipoDocumento === 'Menor sin documento'
            ? 'Menor de edad'
            : 'DUI';

  return {
    nacionalidad,
    isExtranjero,
    tipoDocumento,
    numeroDocumento,
    numeroResidencia: res,
    numeroPasaporte: pas,
    etiquetaDocumento,
  };
}
