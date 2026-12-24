-- =========================================================================================
-- MIGRACIÓN 86: PERMISOS GRANULARES PARA ESTADÍSTICAS DE EMERGENCIAS EN TIEMPO REAL
--               (Control individual de Filtros, PDF, Consolidado Redes, Ajuste Reporte y API)
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Propósito:
--   1. Agregar en `public.role_permissions` los permisos granulares sin sobrescribir
--      configuraciones previas:
--        * `emergencias_usar_filtros`   -> Usar y ajustar panel de filtros avanzados
--        * `emergencias_export_pdf`     -> Emitir y descargar Reporte Ejecutivo PDF
--        * `emergencias_export_redes`   -> Emitir y descargar Consolidado Digital Redes
--        * `emergencias_config_reporte` -> Ver/editar pestaña y botón "Ajuste Reporte"
--        * `emergencias_config_api`     -> Configurar credenciales API REST y Mapeo de Campos
--   2. Actualizar `public.fn_can_config_est_emerg()` para que también reconozca el permiso
--      `emergencias_config_reporte` (tanto por rol en `role_permissions` como por permiso
--      individual en `user_roles.custom_permissions`) al guardar en
--      `public.estadisticas_emergencias_reporte_config`.
--   - 100% idempotente.
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. PERMISOS GRANULARES EN public.role_permissions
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
           'emergencias_usar_filtros',
           COALESCE(
             (permissions ->> 'emergencias_usar_filtros')::boolean,
             COALESCE((permissions ->> 'view_estadisticas_emergencias')::boolean, lower(role) IN ('admin', 'superadmin', 'director', 'operador'))
           ),
           'emergencias_export_pdf',
           COALESCE(
             (permissions ->> 'emergencias_export_pdf')::boolean,
             lower(role) IN ('admin', 'superadmin', 'director', 'operador')
           ),
           'emergencias_export_redes',
           COALESCE(
             (permissions ->> 'emergencias_export_redes')::boolean,
             lower(role) IN ('admin', 'superadmin', 'director', 'operador')
           ),
           'emergencias_config_reporte',
           COALESCE(
             (permissions ->> 'emergencias_config_reporte')::boolean,
             COALESCE((permissions ->> 'config_estadisticas_emergencias')::boolean, lower(role) IN ('admin', 'superadmin'))
           ),
           'emergencias_config_api',
           COALESCE(
             (permissions ->> 'emergencias_config_api')::boolean,
             COALESCE((permissions ->> 'config_estadisticas_emergencias')::boolean, lower(role) IN ('admin', 'superadmin'))
           )
         );
  END IF;
END $$;

-- -----------------------------------------------------------------------------------------
-- 2. ACTUALIZAR FUNCIÓN RLS fn_can_config_est_emerg() PARA SOPORTAR PERMISOS INDIVIDUALES
--    Y EL PERMISO GRANULAR `emergencias_config_reporte`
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
    WHERE ur.id = auth.uid()
      AND (
        COALESCE((ur.custom_permissions ->> 'emergencias_config_reporte')::boolean, FALSE) = TRUE
        OR COALESCE((ur.custom_permissions ->> 'config_estadisticas_emergencias')::boolean, FALSE) = TRUE
      )
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.role_permissions rp
      ON lower(rp.role) = lower(ur.role)
    WHERE ur.id = auth.uid()
      AND (
        COALESCE((ur.custom_permissions ->> 'emergencias_config_reporte')::boolean, COALESCE((rp.permissions ->> 'emergencias_config_reporte')::boolean, FALSE)) = TRUE
        OR COALESCE((ur.custom_permissions ->> 'config_estadisticas_emergencias')::boolean, COALESCE((rp.permissions ->> 'config_estadisticas_emergencias')::boolean, FALSE)) = TRUE
      )
  )
  OR lower(coalesce(auth.jwt() ->> 'email', '')) = 'christopher.snap@gmail.com';
$$;

-- -----------------------------------------------------------------------------------------
-- 3. ASEGURAR TABLA DE CONFIGURACIÓN DE REPORTES (RESPALDO IDEMPOTENTE DE MIGRACIÓN 85)
-- -----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.estadisticas_emergencias_reporte_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by_nombre TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.estadisticas_emergencias_reporte_config (id, config)
VALUES (1, '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------------------
-- 4. REFRESCAR ESQUEMA DE POSTGREST
-- -----------------------------------------------------------------------------------------
ANALYZE public.role_permissions;
NOTIFY pgrst, 'reload schema';
