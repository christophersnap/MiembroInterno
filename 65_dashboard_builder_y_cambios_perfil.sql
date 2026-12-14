-- =========================================================================================
-- MIGRACIÓN 65: DASHBOARD BUILDER (ELEMENTOR INSTITUCIONAL) + REFUERZO DE APROBACIÓN
--               DE CAMBIOS DE PERFIL DE SOCORRISTAS Y PERMISOS SQL
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Script idempotente. Ejecutar completo en el SQL Editor de Supabase.
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. ASEGURAR TABLA Y PERMISOS EXPLÍCITOS EN public.solicitudes_cambio_perfil
-- -----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.solicitudes_cambio_perfil (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  socorrista_id INTEGER NOT NULL REFERENCES public.socorristas(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  carnet TEXT,
  socorrista_nombre TEXT,
  seccional_id INTEGER REFERENCES public.seccionales(id) ON DELETE SET NULL,
  seccional_nombre TEXT,
  datos_anteriores JSONB NOT NULL DEFAULT '{}'::jsonb,
  datos_propuestos JSONB NOT NULL DEFAULT '{}'::jsonb,
  campos_modificados TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  foto_anterior_url TEXT,
  foto_propuesta_url TEXT,
  comentario_socorrista TEXT,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobado', 'rechazado', 'cancelado')),
  motivo_rechazo TEXT,
  revisado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  revisado_por_nombre TEXT,
  fecha_solicitud TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fecha_revision TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.solicitudes_cambio_perfil TO authenticated;

-- Reforzar función de verificación de permisos de administración (insensible a mayúsculas/minúsculas)
CREATE OR REPLACE FUNCTION public.can_manage_socorrista_profile_changes()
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

  IF (v_custom ->> 'aprobar_cambios_perfil_socorrista') = 'true'
     OR (v_custom ->> 'view_accesos') = 'true'
     OR (v_custom ->> 'edit_socorristas') = 'true' THEN
    RETURN TRUE;
  END IF;

  IF (v_custom ->> 'aprobar_cambios_perfil_socorrista') = 'false' THEN
    RETURN FALSE;
  END IF;

  IF v_role IS NOT NULL AND v_role <> '' THEN
    SELECT COALESCE(rp.permissions, '{}'::jsonb)
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE lower(rp.role) = v_role
    LIMIT 1;

    IF (v_role_perms ->> 'aprobar_cambios_perfil_socorrista') = 'true'
       OR (v_role_perms ->> 'view_accesos') = 'true' THEN
      RETURN TRUE;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_manage_socorrista_profile_changes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_socorrista_profile_changes() TO authenticated;

-- RPC directa y confiable para que los administradores carguen TODAS las solicitudes de cambio de perfil
CREATE OR REPLACE FUNCTION public.get_solicitudes_cambio_perfil_admin()
RETURNS SETOF public.solicitudes_cambio_perfil
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.can_manage_socorrista_profile_changes() THEN
    RAISE EXCEPTION 'Acceso denegado: no cuenta con permisos para revisar cambios de perfil.';
  END IF;

  RETURN QUERY
  SELECT s.*
  FROM public.solicitudes_cambio_perfil s
  ORDER BY
    CASE WHEN s.estado = 'pendiente' THEN 0 ELSE 1 END,
    s.fecha_solicitud DESC
  LIMIT 300;
END;
$$;

REVOKE ALL ON FUNCTION public.get_solicitudes_cambio_perfil_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_solicitudes_cambio_perfil_admin() TO authenticated;

-- RPC ligera para contador de notificaciones en menú lateral y pestañas
CREATE OR REPLACE FUNCTION public.get_cambios_perfil_pendientes_count()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  IF NOT public.can_manage_socorrista_profile_changes() THEN
    RETURN 0;
  END IF;

  SELECT COUNT(*)::INTEGER
  INTO v_count
  FROM public.solicitudes_cambio_perfil
  WHERE estado = 'pendiente';

  RETURN COALESCE(v_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.get_cambios_perfil_pendientes_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_cambios_perfil_pendientes_count() TO authenticated;

-- -----------------------------------------------------------------------------------------
-- 2. DASHBOARD BUILDER (ELEMENTOR INSTITUCIONAL) - ALMACENAMIENTO Y PERMISOS
-- -----------------------------------------------------------------------------------------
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

-- Tabla dedicada de versiones/configuración del Dashboard Builder
CREATE TABLE IF NOT EXISTS public.dashboard_builder_settings (
  id TEXT PRIMARY KEY DEFAULT 'principal',
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE ON public.dashboard_builder_settings TO authenticated;

ALTER TABLE public.dashboard_builder_settings ENABLE ROW LEVEL SECURITY;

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

-- RPC segura para guardar configuración del Dashboard Builder (sincroniza tabla dedicada + public.configuracion)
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

  -- Espejo en public.configuracion para compatibilidad general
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
-- 3. SEMBRAR PERMISO edit_dashboard_builder EN public.role_permissions
-- -----------------------------------------------------------------------------------------
UPDATE public.role_permissions
SET permissions = jsonb_set(
  COALESCE(permissions, '{}'::jsonb),
  '{edit_dashboard_builder}',
  CASE WHEN lower(role) IN ('admin', 'superadmin') THEN 'true'::jsonb ELSE 'false'::jsonb END,
  true
);

ANALYZE public.solicitudes_cambio_perfil;
ANALYZE public.dashboard_builder_settings;

NOTIFY pgrst, 'reload schema';
