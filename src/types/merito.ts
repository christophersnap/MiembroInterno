export interface SocorristaAsignadoMerito {
  socorrista_id: number;
  socorrista_nombre: string;
  socorrista_carnet: string;
  seccional_nombre?: string;
  foto_url?: string | null;
  fecha_asignacion: string;
  nota_distincion?: string;
}

export interface MiembroNoRegistradoMerito {
  id?: string;
  nombre: string;
  seccional?: string;
  nota?: string;
}

export interface MeritoEnlace {
  id?: string;
  titulo: string;
  url: string;
}

export interface Merito {
  id?: number | string;
  titulo: string;
  categoria:
    | 'Misión Humanitaria'
    | 'Condecoración al Valor'
    | 'Antigüedad y Constancia'
    | 'Distinción Especial'
    | 'Reconocimiento Institucional'
    | 'Otro';
  descripcion: string;
  institucion_otorgante: string;
  fecha_merito: string;
  fecha_evento?: string | null;
  pais?: string | null;
  ciudad_pueblo?: string | null;
  socorristas_asignados: SocorristaAsignadoMerito[];
  miembros_no_registrados?: MiembroNoRegistradoMerito[];
  enlaces?: MeritoEnlace[];
  created_at?: string;
  updated_at?: string;
}

export const CATEGORIAS_MERITO = [
  'Misión Humanitaria',
  'Condecoración al Valor',
  'Antigüedad y Constancia',
  'Distinción Especial',
  'Reconocimiento Institucional',
  'Otro',
] as const;
