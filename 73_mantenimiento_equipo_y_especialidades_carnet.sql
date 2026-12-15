-- ============================================================================
-- MIGRACIÓN 73: Solicitud de Mantenimiento (Equipo / Vehículo por Seccional),
-- Separación de Cargo Institucional vs Especialidades en Socorristas y
-- Configuración de Carnet Oficial (Cargos + hasta 4 Especialidades)
-- Fecha: 2026-12-14
-- 100% Idempotente y segura para re-ejecución
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SOCORRISTAS: Separar Especialidades en columna propia TEXT[]
--    Se conserva cargo_institucional (rol operativo/profesional: Socorrista,
--    Rescatista, Téc. en Enfermería, Lic. en Enfermería, Médico, Instructor)
--    y se mantiene cargos_secundarios por compatibilidad hacia atrás.
-- ----------------------------------------------------------------------------
ALTER TABLE public.socorristas
  ADD COLUMN IF NOT EXISTS especialidades TEXT[] DEFAULT '{}'::TEXT[];

COMMENT ON COLUMN public.socorristas.especialidades IS
  'Especialidades técnicas/operativas del elemento (ej. APAA, Vertical, Vehicular, BREC, Acuático). Hasta 4 visibles en el Carnet Oficial.';

CREATE INDEX IF NOT EXISTS idx_socorristas_especialidades_gin
  ON public.socorristas USING GIN (especialidades);

-- Backfill no destructivo desde cargos_secundarios cuando especialidades está vacío
-- Soporta cargos_secundarios como jsonb, json, text[] o text
DO $$
DECLARE
  v_udt_name TEXT;
BEGIN
  SELECT udt_name
  INTO v_udt_name
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'socorristas'
    AND column_name = 'cargos_secundarios';

  IF v_udt_name = 'jsonb' THEN
    EXECUTE $sql$
      UPDATE public.socorristas
      SET especialidades = ARRAY(
        SELECT trim(elem)
        FROM jsonb_array_elements_text(cargos_secundarios) AS elem
        WHERE trim(elem) <> ''
      )
      WHERE (especialidades IS NULL OR COALESCE(array_length(especialidades, 1), 0) = 0)
        AND cargos_secundarios IS NOT NULL
        AND jsonb_typeof(cargos_secundarios) = 'array'
        AND jsonb_array_length(cargos_secundarios) > 0
    $sql$;
  ELSIF v_udt_name = 'json' THEN
    EXECUTE $sql$
      UPDATE public.socorristas
      SET especialidades = ARRAY(
        SELECT trim(elem)
        FROM json_array_elements_text(cargos_secundarios) AS elem
        WHERE trim(elem) <> ''
      )
      WHERE (especialidades IS NULL OR COALESCE(array_length(especialidades, 1), 0) = 0)
        AND cargos_secundarios IS NOT NULL
        AND json_typeof(cargos_secundarios) = 'array'
        AND json_array_length(cargos_secundarios) > 0
    $sql$;
  ELSIF v_udt_name = '_text' THEN
    EXECUTE $sql$
      UPDATE public.socorristas
      SET especialidades = COALESCE(cargos_secundarios, '{}'::TEXT[])
      WHERE (especialidades IS NULL OR COALESCE(array_length(especialidades, 1), 0) = 0)
        AND cargos_secundarios IS NOT NULL
        AND COALESCE(array_length(cargos_secundarios, 1), 0) > 0
    $sql$;
  ELSIF v_udt_name IN ('text', 'varchar', 'bpchar') THEN
    EXECUTE $sql$
      UPDATE public.socorristas
      SET especialidades = ARRAY(
        SELECT trim(both ' "' FROM elem)
        FROM unnest(string_to_array(regexp_replace(cargos_secundarios, '^\[|\]$', '', 'g'), ',')) AS elem
        WHERE trim(both ' "' FROM elem) <> ''
      )
      WHERE (especialidades IS NULL OR COALESCE(array_length(especialidades, 1), 0) = 0)
        AND cargos_secundarios IS NOT NULL
        AND trim(cargos_secundarios) NOT IN ('', '[]')
    $sql$;
  END IF;
END $$;

-- Copiar especialidades operativas conocidas que antes pudieron guardarse en cargo_institucional
-- sin borrar ni alterar el valor actual de cargo_institucional
UPDATE public.socorristas
SET especialidades = ARRAY[
  CASE lower(trim(cargo_institucional))
    WHEN 'apaa' THEN 'APAA'
    WHEN 'rescatista vertical' THEN 'Vertical'
    WHEN 'vertical' THEN 'Vertical'
    WHEN 'vehicular' THEN 'Vehicular'
    WHEN 'rescate vehicular' THEN 'Vehicular'
    WHEN 'rescatista acuático' THEN 'Acuático'
    WHEN 'rescatista acuatico' THEN 'Acuático'
    WHEN 'acuático' THEN 'Acuático'
    WHEN 'acuatico' THEN 'Acuático'
    WHEN 'búsqueda y rescate (brec)' THEN 'BREC'
    WHEN 'busqueda y rescate (brec)' THEN 'BREC'
    WHEN 'brec' THEN 'BREC'
    WHEN 'tem' THEN 'TEM'
    ELSE trim(cargo_institucional)
  END
]
WHERE (especialidades IS NULL OR COALESCE(array_length(especialidades, 1), 0) = 0)
  AND lower(trim(COALESCE(cargo_institucional, ''))) IN (
    'apaa',
    'rescatista vertical',
    'vertical',
    'vehicular',
    'rescate vehicular',
    'rescatista acuático',
    'rescatista acuatico',
    'acuático',
    'acuatico',
    'búsqueda y rescate (brec)',
    'busqueda y rescate (brec)',
    'brec',
    'tem'
  );

-- ----------------------------------------------------------------------------
-- 2. SOLICITUDES DE MANTENIMIENTO (solicitudes_compra):
--    Asegurar columnas de equipo / vehículo asignado a la seccional
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'solicitudes_compra'
  ) THEN
    ALTER TABLE public.solicitudes_compra
      ADD COLUMN IF NOT EXISTS es_para_vehiculo BOOLEAN DEFAULT false;

    ALTER TABLE public.solicitudes_compra
      ADD COLUMN IF NOT EXISTS vehiculo_id BIGINT;

    ALTER TABLE public.solicitudes_compra
      ADD COLUMN IF NOT EXISTS vehiculo_placa TEXT;

    ALTER TABLE public.solicitudes_compra
      ADD COLUMN IF NOT EXISTS vehiculo_descripcion TEXT;

    ALTER TABLE public.solicitudes_compra
      ADD COLUMN IF NOT EXISTS equipo_nombre TEXT;

    COMMENT ON COLUMN public.solicitudes_compra.equipo_nombre IS
      'Nombre o código del equipo al que aplica la solicitud (vehículo registrado en Vehículos o equipo de seccional).';

    CREATE INDEX IF NOT EXISTS idx_solicitudes_compra_seccional_vehiculo
      ON public.solicitudes_compra (seccional_id, vehiculo_id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. CONFIGURACIÓN: Catálogo inicial de Especialidades (sin sobrescribir si ya existe)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'configuracion'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.configuracion WHERE clave = 'especialidades_catalog'
    ) THEN
      INSERT INTO public.configuracion (clave, valor)
      VALUES (
        'especialidades_catalog',
        '["APAA","Vertical","Vehicular","Acuático","BREC","TEM","Primera Respuesta","Comunicaciones","K9","Rescate en Montaña"]'
      );
    END IF;
  END IF;
END $$;

-- Recargar caché de esquema de PostgREST
NOTIFY pgrst, 'reload schema';
