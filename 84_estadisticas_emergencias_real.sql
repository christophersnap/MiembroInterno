-- =========================================================================================
-- MIGRACIÓN 84: MÓDULO ESTADÍSTICAS DE EMERGENCIA EN TIEMPO REAL (API REST EXTERNA)
--               (Permisos de acceso + Vistas/Reportes personalizados guardados)
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Nota sobre arquitectura de datos:
--   - Los registros de emergencias se consultan en tiempo real (solo lectura) desde la API
--     REST externa (`https://cruzverdesv.org/panel/api/v1/datos/emergencias`) a través del
--     proxy seguro en el servidor (`/api/emergencias/*`).
--   - Las credenciales (usuario y contraseña) de la API REST NO se almacenan en texto plano
--     en tablas públicas de Supabase; permanecen cifradas en el servidor o en variables de
--     entorno (`EMERGENCIAS_API_USER`, `EMERGENCIAS_API_PASS`).
--   - Esta migración en Supabase es 100% idempotente y habilita:
--       1. Permisos `view_estadisticas_emergencias` y `config_estadisticas_emergencias` en
--          `public.role_permissions` para gestionar el acceso desde el módulo Accesos.
--       2. Tabla `public.estadisticas_emergencias_vistas` para guardar reportes y filtros
--          personalizados (rango de fecha/hora, comparativas anuales, gráficas a medida).
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. TABLA public.estadisticas_emergencias_vistas (Vistas / Reportes Personalizados)
-- -----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.estadisticas_emergencias_vistas (
  id BIGSERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  descripcion TEXT,
  filtros JSONB NOT NULL DEFAULT '{}'::jsonb,
  grafica_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  compartida BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_nombre TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_estadisticas_emergencias_vistas_user
  ON public.estadisticas_emergencias_vistas (created_by, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_estadisticas_emergencias_vistas_shared
  ON public.estadisticas_emergencias_vistas (compartida, updated_at DESC);

ALTER TABLE public.estadisticas_emergencias_vistas
  ADD COLUMN IF NOT EXISTS descripcion TEXT,
  ADD COLUMN IF NOT EXISTS filtros JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS grafica_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS compartida BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by_nombre TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- -----------------------------------------------------------------------------------------
-- 2. TRIGGER DE updated_at
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_touch_est_emerg_vistas_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_est_emerg_vistas_updated_at ON public.estadisticas_emergencias_vistas;
CREATE TRIGGER trg_est_emerg_vistas_updated_at
  BEFORE UPDATE ON public.estadisticas_emergencias_vistas
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_touch_est_emerg_vistas_updated_at();

-- -----------------------------------------------------------------------------------------
-- 3. FUNCIÓN AUXILIAR Y POLÍTICAS RLS
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_is_est_emerg_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.id = auth.uid()
      AND lower(coalesce(ur.role, '')) IN ('admin', 'superadmin')
  )
  OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'christopher.snap@gmail.com';
$$;

ALTER TABLE public.estadisticas_emergencias_vistas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "est_emerg_vistas_select_own_or_shared" ON public.estadisticas_emergencias_vistas;
CREATE POLICY "est_emerg_vistas_select_own_or_shared"
  ON public.estadisticas_emergencias_vistas
  FOR SELECT
  TO authenticated
  USING (
    compartida = TRUE
    OR created_by = auth.uid()
    OR public.fn_is_est_emerg_admin()
  );

DROP POLICY IF EXISTS "est_emerg_vistas_insert_auth" ON public.estadisticas_emergencias_vistas;
CREATE POLICY "est_emerg_vistas_insert_auth"
  ON public.estadisticas_emergencias_vistas
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (created_by = auth.uid() OR created_by IS NULL)
    AND (compartida = FALSE OR public.fn_is_est_emerg_admin())
  );

DROP POLICY IF EXISTS "est_emerg_vistas_update_owner_or_admin" ON public.estadisticas_emergencias_vistas;
CREATE POLICY "est_emerg_vistas_update_owner_or_admin"
  ON public.estadisticas_emergencias_vistas
  FOR UPDATE
  TO authenticated
  USING (
    created_by = auth.uid()
    OR public.fn_is_est_emerg_admin()
  )
  WITH CHECK (
    (created_by = auth.uid() OR public.fn_is_est_emerg_admin())
    AND (compartida = FALSE OR public.fn_is_est_emerg_admin())
  );

DROP POLICY IF EXISTS "est_emerg_vistas_delete_owner_or_admin" ON public.estadisticas_emergencias_vistas;
CREATE POLICY "est_emerg_vistas_delete_owner_or_admin"
  ON public.estadisticas_emergencias_vistas
  FOR DELETE
  TO authenticated
  USING (
    created_by = auth.uid()
    OR public.fn_is_est_emerg_admin()
  );

-- -----------------------------------------------------------------------------------------
-- 4. PERMISOS EN public.role_permissions (Sin sobrescribir configuraciones existentes)
-- -----------------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'role_permissions'
  ) THEN
    UPDATE public.role_permissions
    SET permissions = COALESCE(permissions, '{}'::jsonb)
      || jsonb_build_object(
           'view_estadisticas_emergencias',
           COALESCE((permissions ->> 'view_estadisticas_emergencias')::boolean, lower(role) IN ('admin', 'superadmin', 'director', 'operador')),
           'config_estadisticas_emergencias',
           COALESCE((permissions ->> 'config_estadisticas_emergencias')::boolean, lower(role) IN ('admin', 'superadmin'))
         );
  END IF;
END $$;

-- -----------------------------------------------------------------------------------------
-- 5. REFRESCAR ESTADÍSTICAS Y ESQUEMA DE POSTGREST
-- -----------------------------------------------------------------------------------------
ANALYZE public.estadisticas_emergencias_vistas;
NOTIFY pgrst, 'reload schema';
