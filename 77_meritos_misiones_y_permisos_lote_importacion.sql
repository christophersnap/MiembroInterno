-- ============================================================================
-- MIGRACIÓN 77: Méritos (Fecha de Misión/Acontecimiento, País, Ciudad/Pueblo,
--               Miembros No Registrados, Enlaces) y Permisos Granulares de
--               Solicitud de Carnet en Lote, Méritos e Importación Excel/CSV
--               para Seccionales y Directorio Telefónico
-- Cruz Verde Salvadoreña - Sistema Institucional
-- Fecha: 2026-12-16
-- 100% Idempotente y segura para re-ejecución en Supabase SQL Editor
-- ============================================================================

-- 1. Asegurar tabla public.meritos y agregar nuevas columnas de misión/ubicación y miembros externos
CREATE TABLE IF NOT EXISTS public.meritos (
  id SERIAL PRIMARY KEY,
  titulo TEXT NOT NULL,
  categoria TEXT DEFAULT 'Misión Humanitaria',
  descripcion TEXT,
  institucion_otorgante TEXT DEFAULT 'Cruz Verde Salvadoreña',
  fecha_merito DATE DEFAULT CURRENT_DATE,
  fecha_evento DATE,
  pais TEXT,
  ciudad_pueblo TEXT,
  socorristas_asignados JSONB DEFAULT '[]'::jsonb,
  miembros_no_registrados JSONB DEFAULT '[]'::jsonb,
  enlaces JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE IF EXISTS public.meritos
  ADD COLUMN IF NOT EXISTS categoria TEXT DEFAULT 'Misión Humanitaria',
  ADD COLUMN IF NOT EXISTS descripcion TEXT,
  ADD COLUMN IF NOT EXISTS institucion_otorgante TEXT DEFAULT 'Cruz Verde Salvadoreña',
  ADD COLUMN IF NOT EXISTS fecha_merito DATE DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS fecha_evento DATE,
  ADD COLUMN IF NOT EXISTS pais TEXT,
  ADD COLUMN IF NOT EXISTS ciudad_pueblo TEXT,
  ADD COLUMN IF NOT EXISTS miembros_no_registrados JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS enlaces JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS socorristas_asignados JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Rellenar fecha_evento de forma segura usando fecha_merito (o fecha si existiera en esquemas previos)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'meritos' AND column_name = 'fecha_merito'
  ) THEN
    EXECUTE '
      UPDATE public.meritos
      SET fecha_evento = fecha_merito
      WHERE fecha_evento IS NULL AND fecha_merito IS NOT NULL
    ';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'meritos' AND column_name = 'fecha'
  ) THEN
    EXECUTE '
      UPDATE public.meritos
      SET fecha_evento = COALESCE(fecha_evento, fecha::date),
          fecha_merito = COALESCE(fecha_merito, fecha::date)
      WHERE fecha IS NOT NULL AND (fecha_evento IS NULL OR fecha_merito IS NULL)
    ';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_meritos_created_at_desc ON public.meritos (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_meritos_fecha_evento_desc ON public.meritos (fecha_evento DESC);

-- 2. Función helper segura para verificar un permiso granular (respetando custom_permissions + role_permissions)
CREATE OR REPLACE FUNCTION public.user_has_permission(p_perm_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_custom JSONB;
  v_role_perms JSONB;
  v_val BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT ur.role, COALESCE(ur.custom_permissions, '{}'::jsonb)
  INTO v_role, v_custom
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;

  IF lower(COALESCE(v_role, '')) IN ('admin', 'superadmin') THEN
    RETURN TRUE;
  END IF;

  IF v_custom ? p_perm_key THEN
    BEGIN
      v_val := (v_custom ->> p_perm_key)::boolean;
      RETURN COALESCE(v_val, FALSE);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  SELECT COALESCE(rp.permissions, '{}'::jsonb)
  INTO v_role_perms
  FROM public.role_permissions rp
  WHERE rp.role = v_role
  LIMIT 1;

  IF v_role_perms ? p_perm_key THEN
    BEGIN
      v_val := (v_role_perms ->> p_perm_key)::boolean;
      RETURN COALESCE(v_val, FALSE);
    EXCEPTION WHEN OTHERS THEN
      RETURN FALSE;
    END;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.user_has_permission(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_has_permission(TEXT) TO authenticated;

-- 3. Políticas RLS granulares para public.meritos
ALTER TABLE public.meritos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all on meritos" ON public.meritos;
DROP POLICY IF EXISTS "meritos_select_authenticated" ON public.meritos;
DROP POLICY IF EXISTS "meritos_insert_authorized" ON public.meritos;
DROP POLICY IF EXISTS "meritos_update_authorized" ON public.meritos;
DROP POLICY IF EXISTS "meritos_delete_authorized" ON public.meritos;

CREATE POLICY "meritos_select_authenticated"
  ON public.meritos
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "meritos_insert_authorized"
  ON public.meritos
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.user_has_permission('create_meritos')
    OR public.user_has_permission('edit_meritos')
  );

CREATE POLICY "meritos_update_authorized"
  ON public.meritos
  FOR UPDATE
  TO authenticated
  USING (public.user_has_permission('edit_meritos'))
  WITH CHECK (public.user_has_permission('edit_meritos'));

CREATE POLICY "meritos_delete_authorized"
  ON public.meritos
  FOR DELETE
  TO authenticated
  USING (
    public.user_has_permission('delete_meritos')
    OR public.user_has_permission('edit_meritos')
  );

-- 4. Permitir inserción/actualización en seccionales y directorio_telefonico para usuarios con permiso de importación Excel/CSV
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'seccionales'
  ) THEN
    DROP POLICY IF EXISTS "seccionales_import_excel_insert" ON public.seccionales;
    CREATE POLICY "seccionales_import_excel_insert"
      ON public.seccionales
      FOR INSERT
      TO authenticated
      WITH CHECK (
        public.user_has_permission('edit_seccionales')
        OR public.user_has_permission('import_seccionales_excel')
      );

    DROP POLICY IF EXISTS "seccionales_import_excel_update" ON public.seccionales;
    CREATE POLICY "seccionales_import_excel_update"
      ON public.seccionales
      FOR UPDATE
      TO authenticated
      USING (
        public.user_has_permission('edit_seccionales')
        OR public.user_has_permission('import_seccionales_excel')
      )
      WITH CHECK (
        public.user_has_permission('edit_seccionales')
        OR public.user_has_permission('import_seccionales_excel')
      );
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'directorio_telefonico'
  ) THEN
    DROP POLICY IF EXISTS "directorio_import_excel_insert" ON public.directorio_telefonico;
    CREATE POLICY "directorio_import_excel_insert"
      ON public.directorio_telefonico
      FOR INSERT
      TO authenticated
      WITH CHECK (
        public.user_has_permission('edit_directorio')
        OR public.user_has_permission('import_directorio_excel')
      );

    DROP POLICY IF EXISTS "directorio_import_excel_update" ON public.directorio_telefonico;
    CREATE POLICY "directorio_import_excel_update"
      ON public.directorio_telefonico
      FOR UPDATE
      TO authenticated
      USING (
        public.user_has_permission('edit_directorio')
        OR public.user_has_permission('import_directorio_excel')
      )
      WITH CHECK (
        public.user_has_permission('edit_directorio')
        OR public.user_has_permission('import_directorio_excel')
      );
  END IF;
END $$;

-- 5. Incorporar nuevas claves en public.role_permissions SIN sobrescribir ajustes existentes
UPDATE public.role_permissions
SET permissions = jsonb_build_object(
      'solicitar_carnet_lote', true,
      'create_meritos', true,
      'delete_meritos', true,
      'import_seccionales_excel', true,
      'import_directorio_excel', true
    ) || COALESCE(permissions, '{}'::jsonb)
WHERE lower(role) IN ('admin', 'superadmin');

UPDATE public.role_permissions
SET permissions = jsonb_build_object(
      'solicitar_carnet_lote', true,
      'create_meritos', CASE WHEN lower(COALESCE(permissions ->> 'edit_meritos', '')) = 'false' THEN false ELSE true END,
      'delete_meritos', false,
      'import_seccionales_excel', (lower(COALESCE(permissions ->> 'edit_seccionales', '')) = 'true'),
      'import_directorio_excel', (lower(COALESCE(permissions ->> 'edit_directorio', '')) = 'true')
    ) || COALESCE(permissions, '{}'::jsonb)
WHERE lower(role) IN ('director', 'jefe_seccional');

UPDATE public.role_permissions
SET permissions = jsonb_build_object(
      'solicitar_carnet_lote', false,
      'create_meritos', (lower(COALESCE(permissions ->> 'edit_meritos', '')) = 'true'),
      'delete_meritos', false,
      'import_seccionales_excel', (lower(COALESCE(permissions ->> 'edit_seccionales', '')) = 'true'),
      'import_directorio_excel', (lower(COALESCE(permissions ->> 'edit_directorio', '')) = 'true')
    ) || COALESCE(permissions, '{}'::jsonb)
WHERE lower(role) NOT IN ('admin', 'superadmin', 'director', 'jefe_seccional');

-- 6. Recargar esquema de PostgREST
NOTIFY pgrst, 'reload schema';
