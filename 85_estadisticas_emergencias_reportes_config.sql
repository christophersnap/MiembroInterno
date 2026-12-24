-- =========================================================================================
-- MIGRACIÓN 85: CONFIGURACIÓN DE REPORTES PDF Y CONSOLIDADO DIGITAL REDES
--               (Módulo Estadísticas de Emergencias en Tiempo Real)
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Propósito:
--   - Persistir de forma centralizada en Supabase la configuración institucional compartida
--     para los Reportes PDF y el Consolidado Digital para Redes Sociales (estilo iOS):
--       * Encabezados, títulos, subtítulos / Plan Operativo y pie de página
--       * Logo izquierdo (emblema Cruz Verde) y Logo derecho (Escudo / logo secundario)
--       * Orientación por defecto (Vertical / Horizontal) y formato de descarga (PNG / JPG)
--       * Paleta de colores personalizable (temas iOS limpios y colores de acento)
--       * Teléfono de emergencias, sitio web, redes sociales y visibilidad de bloques
--   - 100% idempotente: puede ejecutarse varias veces sin afectar datos existentes.
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. TABLA SINGLETON public.estadisticas_emergencias_reporte_config
-- -----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.estadisticas_emergencias_reporte_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by_nombre TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.estadisticas_emergencias_reporte_config
  ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by_nombre TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- -----------------------------------------------------------------------------------------
-- 2. TRIGGER DE updated_at
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_touch_est_emerg_rep_cfg_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_est_emerg_rep_cfg_updated_at ON public.estadisticas_emergencias_reporte_config;
CREATE TRIGGER trg_est_emerg_rep_cfg_updated_at
  BEFORE UPDATE ON public.estadisticas_emergencias_reporte_config
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_touch_est_emerg_rep_cfg_updated_at();

-- -----------------------------------------------------------------------------------------
-- 3. FUNCIÓN AUXILIAR DE PERMISOS PARA EDITAR CONFIGURACIÓN DE REPORTES
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_can_config_est_emerg()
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
  OR EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.role_permissions rp
      ON lower(rp.role) = lower(ur.role)
    WHERE ur.id = auth.uid()
      AND COALESCE((rp.permissions ->> 'config_estadisticas_emergencias')::boolean, FALSE) = TRUE
  )
  OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'christopher.snap@gmail.com';
$$;

-- -----------------------------------------------------------------------------------------
-- 4. SEGURIDAD RLS
--    - Lectura: cualquier usuario autenticado (para emitir reportes con la plantilla oficial)
--    - Escritura: administradores o roles con permiso `config_estadisticas_emergencias`
-- -----------------------------------------------------------------------------------------
ALTER TABLE public.estadisticas_emergencias_reporte_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "est_emerg_rep_cfg_select_auth" ON public.estadisticas_emergencias_reporte_config;
CREATE POLICY "est_emerg_rep_cfg_select_auth"
  ON public.estadisticas_emergencias_reporte_config
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "est_emerg_rep_cfg_insert_cfg" ON public.estadisticas_emergencias_reporte_config;
CREATE POLICY "est_emerg_rep_cfg_insert_cfg"
  ON public.estadisticas_emergencias_reporte_config
  FOR INSERT
  TO authenticated
  WITH CHECK (
    id = 1
    AND public.fn_can_config_est_emerg()
  );

DROP POLICY IF EXISTS "est_emerg_rep_cfg_update_cfg" ON public.estadisticas_emergencias_reporte_config;
CREATE POLICY "est_emerg_rep_cfg_update_cfg"
  ON public.estadisticas_emergencias_reporte_config
  FOR UPDATE
  TO authenticated
  USING (public.fn_can_config_est_emerg())
  WITH CHECK (
    id = 1
    AND public.fn_can_config_est_emerg()
  );

-- -----------------------------------------------------------------------------------------
-- 5. REGISTRO INICIAL SINGLETON (id = 1)
-- -----------------------------------------------------------------------------------------
INSERT INTO public.estadisticas_emergencias_reporte_config (id, config)
VALUES (1, '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------------------
-- 6. REFRESCAR ESTADÍSTICAS Y ESQUEMA DE POSTGREST
-- -----------------------------------------------------------------------------------------
ANALYZE public.estadisticas_emergencias_reporte_config;
NOTIFY pgrst, 'reload schema';
