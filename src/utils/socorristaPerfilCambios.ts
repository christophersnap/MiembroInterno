export interface CampoDecisionPerfil {
  estado: 'aprobado' | 'rechazado';
  motivo?: string | null;
  revisado_por?: string | null;
  revisado_por_nombre?: string | null;
  fecha?: string | null;
}

export interface SolicitudCambioPerfil {
  id: string;
  socorrista_id: number;
  user_id: string;
  carnet?: string | null;
  socorrista_nombre?: string | null;
  seccional_id?: number | null;
  seccional_nombre?: string | null;
  datos_anteriores: Record<string, any>;
  datos_propuestos: Record<string, any>;
  campos_modificados: string[];
  campos_aprobados?: string[] | null;
  campos_rechazados?: string[] | null;
  decisiones_campos?: Record<string, CampoDecisionPerfil> | null;
  foto_anterior_url?: string | null;
  foto_propuesta_url?: string | null;
  comentario_socorrista?: string | null;
  estado: 'pendiente' | 'aprobado' | 'parcial' | 'rechazado' | 'cancelado';
  motivo_rechazo?: string | null;
  revisado_por?: string | null;
  revisado_por_nombre?: string | null;
  fecha_solicitud: string;
  fecha_revision?: string | null;
}

export interface EditablePerfilFieldMeta {
  key: string;
  label: string;
  section: 'contacto' | 'institucional' | 'licencias' | 'emergencia' | 'adicional';
}

export const EDITABLE_PERFIL_FIELDS: EditablePerfilFieldMeta[] = [
  { key: 'foto_url', label: 'Fotografía de perfil', section: 'contacto' },
  { key: 'cargo_institucional', label: 'Cargo institucional / Rango', section: 'institucional' },
  { key: 'especialidades', label: 'Especialidades', section: 'institucional' },
  { key: 'telefono', label: 'Teléfono', section: 'contacto' },
  { key: 'email', label: 'Correo electrónico', section: 'contacto' },
  { key: 'direccion', label: 'Dirección de residencia', section: 'contacto' },
  { key: 'tipo_sangre', label: 'Tipo de sangre', section: 'contacto' },
  { key: 'licencia_vehiculo_numero', label: 'Licencia de vehículo (Número)', section: 'licencias' },
  { key: 'licencia_vehiculo_clase', label: 'Licencia de vehículo (Clase)', section: 'licencias' },
  { key: 'licencia_vehiculo_vencimiento', label: 'Licencia de vehículo (Vencimiento)', section: 'licencias' },
  { key: 'licencia_moto_numero', label: 'Licencia de motocicleta (Número)', section: 'licencias' },
  { key: 'licencia_moto_vencimiento', label: 'Licencia de motocicleta (Vencimiento)', section: 'licencias' },
  { key: 'contacto_emergencia_nombre', label: 'Contacto de emergencia 1 (Nombre)', section: 'emergencia' },
  { key: 'contacto_emergencia_telefono', label: 'Contacto de emergencia 1 (Teléfono)', section: 'emergencia' },
  { key: 'contacto_emergencia_nombre_2', label: 'Contacto de emergencia 2 (Nombre)', section: 'emergencia' },
  { key: 'contacto_emergencia_telefono_2', label: 'Contacto de emergencia 2 (Teléfono)', section: 'emergencia' },
  { key: 'estado_civil', label: 'Estado civil', section: 'adicional' },
  { key: 'profesion_oficio', label: 'Profesión u oficio', section: 'adicional' },
  { key: 'lugar_trabajo', label: 'Lugar de trabajo / estudio', section: 'adicional' },
  { key: 'nivel_academico', label: 'Nivel académico', section: 'adicional' },
  { key: 'alergias', label: 'Alergias', section: 'adicional' },
  { key: 'enfermedades_cronicas', label: 'Enfermedades crónicas', section: 'adicional' },
  { key: 'medicamentos_permanentes', label: 'Medicamentos permanentes', section: 'adicional' },
  { key: 'talla_camisa', label: 'Talla de camisa', section: 'adicional' },
  { key: 'talla_pantalon', label: 'Talla de pantalón', section: 'adicional' },
  { key: 'talla_calzado', label: 'Talla de calzado', section: 'adicional' },
];

export const EDITABLE_PERFIL_FIELD_LABELS: Record<string, string> = Object.fromEntries(
  EDITABLE_PERFIL_FIELDS.map((f) => [f.key, f.label])
);

/**
 * Campos fijos institucionales que el socorrista NUNCA puede modificar por sí mismo.
 */
export const IMMUTABLE_SOCORRISTA_FIELDS = [
  'primer_nombre',
  'segundo_nombre',
  'primer_apellido',
  'segundo_apellido',
  'dui',
  'carnet',
  'fecha_nacimiento',
  'sexo',
  'seccional_id',
  'fecha_ingreso',
  'cargo_administrativo',
  'segundo_cargo_administrativo',
  'cargo_jdn',
  'estado',
  'activo',
] as const;

export function normalizeCarnetInput(raw: string): string {
  const cleaned = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  let digits = cleaned;
  if (digits.startsWith('CVS')) {
    digits = digits.slice(3);
  }
  let formatted = 'CVS';
  if (digits.length > 0) formatted += '-' + digits.slice(0, 4);
  if (digits.length > 4) formatted += '-' + digits.slice(4, 6);
  return formatted;
}

export function looksLikeCarnet(identifier: string): boolean {
  const trimmed = String(identifier || '').trim().toUpperCase();
  if (!trimmed || trimmed.includes('@')) return false;
  return /^CVS[- ]?\d{1,5}([- ]?[A-Z0-9]{1,4})?$/.test(trimmed);
}

export function isSocorristaAccountUser(userRow: any): boolean {
  if (!userRow) return false;
  if (userRow.tipo_cuenta === 'socorrista') return true;
  if (userRow.tipo_cuenta === 'sistema') return false;
  // Fallback previo a Migración 64: cuentas con rol socorrista vinculadas a un carnet
  return userRow.role === 'socorrista' && Boolean(userRow.socorrista_id || userRow.socorristas?.carnet);
}

export function normalizeFieldValue(val: any): string {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) {
    return val
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .join(', ');
  }
  return String(val).trim();
}

export function formatPerfilFieldDisplay(fieldKey: string, val: any): string {
  if (val === null || val === undefined) return '';
  if (fieldKey === 'especialidades') {
    if (Array.isArray(val)) {
      return val.map((x) => String(x || '').trim()).filter(Boolean).join(', ');
    }
    if (typeof val === 'string' && val.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x || '').trim()).filter(Boolean).join(', ');
        }
      } catch {}
    }
  }
  return normalizeFieldValue(val);
}

export function getCampoDecisionEstado(
  item: SolicitudCambioPerfil,
  fieldKey: string
): 'pendiente' | 'aprobado' | 'rechazado' {
  const dec = item.decisiones_campos?.[fieldKey];
  if (dec?.estado === 'aprobado' || dec?.estado === 'rechazado') {
    return dec.estado;
  }
  if (Array.isArray(item.campos_aprobados) && item.campos_aprobados.includes(fieldKey)) {
    return 'aprobado';
  }
  if (Array.isArray(item.campos_rechazados) && item.campos_rechazados.includes(fieldKey)) {
    return 'rechazado';
  }
  if (item.estado === 'aprobado') return 'aprobado';
  if (item.estado === 'rechazado') return 'rechazado';
  return 'pendiente';
}

