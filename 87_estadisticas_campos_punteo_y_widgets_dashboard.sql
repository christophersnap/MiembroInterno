-- =========================================================================================
-- MIGRACIÓN 87: CAMPOS DINÁMICOS, PUNTEO PARA MEDIOS, ESCALA HD REDES Y WIDGETS DE
--               ESTADÍSTICAS DE EMERGENCIAS EN DASHBOARD BUILDER
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Propósito:
--   1) Confirmar y reforzar de manera idempotente la tabla singleton
--      public.estadisticas_emergencias_reporte_config (JSONB) que ahora persiste también:
--        * extraFieldsPdf / extraFieldsRedes (columnas adicionales detectadas de la API)
--        * autoIncludeNewFieldsPdf / autoIncludeNewFieldsRedes / knownApiFields
--        * pdfIncluirPunteoMediosDefault (guía determinista para medios, sin IA)
--        * redesEscalaDefault (1 = 100% Full HD, 2 = 200% Ultra HD WhatsApp, 3 = 300% Máx. HD)
--   2) Confirmar y reforzar de manera idempotente public.dashboard_builder_settings (JSONB)
--      y su RPC save_dashboard_builder_config para persistir bloques independientes de tipo
--      `estadisticas_emergencias_widget` con su `emergenciaConfig`:
--        * metricMode, dateRangeMode, customDays, fechaInicio, fechaFin
--        * filtros opcionales (seccional, departamento, categoría, tipo)
--        * refreshIntervalSec, topLimit, showLastUpdated, showLinkToModule
--        * reglas de audiencia por rol / tipo de cuenta
--   3) Recargar esquema PostgREST.
--   * 100% idempotente: no altera ni elimina datos existentes.
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. REFORZAR public.estadisticas_emergencias_reporte_config (JSONB)
-- -----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.estadisticas_emergencias_reporte_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by_nombre TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.estadisticas_emergencias_reporte_config IS
  'Plantilla compartida de Reporte PDF y Consolidado Digital Redes (incluye extraFieldsPdf, extraFieldsRedes, autoIncludeNewFields*, knownApiFields, pdfIncluirPunteoMediosDefault y redesEscalaDefault en config JSONB).';

GRANT SELECT, INSERT, UPDATE ON public.estadisticas_emergencias_reporte_config TO authenticated;

INSERT INTO public.estadisticas_emergencias_reporte_config (id, config)
VALUES (1, '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- Inicializar claves nuevas únicamente si no existen (sin sobrescribir personalización previa)
UPDATE public.estadisticas_emergencias_reporte_config
SET config =
  jsonb_build_object(
    'extraFieldsPdf', COALESCE(config -> 'extraFieldsPdf', '[]'::jsonb),
    'extraFieldsRedes', COALESCE(config -> 'extraFieldsRedes', '[]'::jsonb),
    'autoIncludeNewFieldsPdf', COALESCE(config -> 'autoIncludeNewFieldsPdf', 'false'::jsonb),
    'autoIncludeNewFieldsRedes', COALESCE(config -> 'autoIncludeNewFieldsRedes', 'false'::jsonb),
    'knownApiFields', COALESCE(config -> 'knownApiFields', '[]'::jsonb),
    'pdfIncluirPunteoMediosDefault', COALESCE(config -> 'pdfIncluirPunteoMediosDefault', 'true'::jsonb),
    'redesEscalaDefault', COALESCE(config -> 'redesEscalaDefault', '2'::jsonb)
  ) || COALESCE(config, '{}'::jsonb)
WHERE id = 1;

-- -----------------------------------------------------------------------------------------
-- 2. REFORZAR public.dashboard_builder_settings (JSONB) Y PERMISOS
-- -----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dashboard_builder_settings (
  id TEXT PRIMARY KEY DEFAULT 'principal',
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.dashboard_builder_settings IS
  'Configuración del Dashboard Builder institucional (incluye widgets independientes estadisticas_emergencias_widget con emergenciaConfig: métrica, rango de fechas, filtros y frecuencia de actualización en JSONB).';

GRANT SELECT, INSERT, UPDATE ON public.dashboard_builder_settings TO authenticated;

ALTER TABLE public.dashboard_builder_settings ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_manage_dashboard_builder()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_role TEXT;
  v_custom JSONB;
  v_role_perms JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_email = 'christopher.snap@gmail.com' THEN
    RETURN TRUE;
  END IF;

  SELECT lower(COALESCE(ur.role, '')), COALESCE(ur.custom_permissions, '{}'::jsonb)
  INTO v_role, v_custom
  FROM public.user_roles ur
  WHERE ur.id = v_uid
    AND COALESCE(ur.activo, true) = true
    AND lower(COALESCE(ur.role, '')) NOT IN ('inactivo', 'pendiente')
  LIMIT 1;

  IF v_role IN ('admin', 'superadmin', 'administrador') THEN
    RETURN TRUE;
  END IF;

  IF (v_custom ->> 'edit_dashboard_builder') = 'true'
     OR (v_custom ->> 'view_config') = 'true' THEN
    RETURN TRUE;
  END IF;

  IF (v_custom ->> 'edit_dashboard_builder') = 'false' THEN
    RETURN FALSE;
  END IF;

  IF v_role IS NOT NULL AND v_role <> '' THEN
    SELECT COALESCE(rp.permissions, '{}'::jsonb)
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE lower(rp.role) = v_role
    LIMIT 1;

    IF (v_role_perms ->> 'edit_dashboard_builder') = 'true'
       OR (v_role_perms ->> 'view_config') = 'true' THEN
      RETURN TRUE;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_manage_dashboard_builder() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_dashboard_builder() TO authenticated;

DROP POLICY IF EXISTS "Usuarios autenticados leen configuracion de dashboard builder" ON public.dashboard_builder_settings;
CREATE POLICY "Usuarios autenticados leen configuracion de dashboard builder"
  ON public.dashboard_builder_settings
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins guardan configuracion de dashboard builder" ON public.dashboard_builder_settings;
CREATE POLICY "Admins guardan configuracion de dashboard builder"
  ON public.dashboard_builder_settings
  FOR ALL
  TO authenticated
  USING (public.can_manage_dashboard_builder())
  WITH CHECK (public.can_manage_dashboard_builder());

CREATE OR REPLACE FUNCTION public.save_dashboard_builder_config(p_config JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_name TEXT;
BEGIN
  IF NOT public.can_manage_dashboard_builder() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No tienes permiso para modificar el diseño del Dashboard.');
  END IF;

  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'La configuración proporcionada no es válida.');
  END IF;

  SELECT COALESCE(
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_completo'), ''),
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_usuario'), ''),
    NULLIF(TRIM(auth.jwt() ->> 'email'), ''),
    'Administrador'
  )
  INTO v_name
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;

  INSERT INTO public.dashboard_builder_settings (id, config, updated_by, updated_by_name, updated_at)
  VALUES ('principal', p_config, v_uid, COALESCE(v_name, 'Administrador'), NOW())
  ON CONFLICT (id) DO UPDATE
    SET config = EXCLUDED.config,
        updated_by = EXCLUDED.updated_by,
        updated_by_name = EXCLUDED.updated_by_name,
        updated_at = NOW();

  IF EXISTS (SELECT 1 FROM public.configuracion WHERE clave = 'dashboard_builder_config') THEN
    UPDATE public.configuracion
    SET valor = p_config::text
    WHERE clave = 'dashboard_builder_config';
  ELSE
    INSERT INTO public.configuracion (clave, valor)
    VALUES ('dashboard_builder_config', p_config::text);
  END IF;

  RETURN jsonb_build_object('ok', true, 'updated_at', NOW(), 'updated_by_name', COALESCE(v_name, 'Administrador'));
END;
$$;

REVOKE ALL ON FUNCTION public.save_dashboard_builder_config(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_dashboard_builder_config(JSONB) TO authenticated;

-- -----------------------------------------------------------------------------------------
-- 3. ACTUALIZAR ESTADÍSTICAS Y RECARGAR ESQUEMA POSTGREST
-- -----------------------------------------------------------------------------------------
ANALYZE public.estadisticas_emergencias_reporte_config;
ANALYZE public.dashboard_builder_settings;
NOTIFY pgrst, 'reload schema';
