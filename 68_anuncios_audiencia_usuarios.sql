-- =============================================================================
-- MIGRACIÓN 68: AUDIENCIA / SEGMENTACIÓN DE USUARIOS EN ANUNCIOS
-- + ENDURECIMIENTO DE RLS Y FUNCIÓN DE DESTINATARIOS
-- =============================================================================
-- Idempotente y segura: puedes ejecutarla o volver a ejecutarla en Supabase SQL Editor.
-- Qué hace esta migración:
-- 1. Agrega la columna `audiencia` (JSONB) a `public.anuncios` para definir a qué
--    roles, tipos de cuenta o usuarios específicos se mostrará cada anuncio.
-- 2. Crea la función `public.can_manage_anuncios()` para validar que solo
--    administradores o usuarios con permiso `crear_anuncios` / `edit_anuncios`
--    puedan crear, modificar, eliminar o administrar anuncios.
-- 3. Crea la función `public.anuncio_visible_para_usuario(p_audiencia JSONB)`
--    que evalúa en base de datos si el usuario autenticado pertenece al público
--    objetivo del anuncio (todos, solo incluidos, o excluidos por rol, tipo o usuario).
-- 4. Actualiza las políticas RLS de `public.anuncios` para aplicar este filtro
--    directamente en Supabase y proteger la escritura.
-- 5. Crea la RPC `public.get_anuncios_destinatarios()` para listar usuarios
--    activos seleccionables dentro del módulo de Anuncios.
-- =============================================================================

-- 1. Columna `audiencia` en public.anuncios
ALTER TABLE public.anuncios
  ADD COLUMN IF NOT EXISTS audiencia JSONB NOT NULL DEFAULT '{"mode":"todos","accountTypes":[],"roles":[],"userIds":[]}'::jsonb;

UPDATE public.anuncios
SET audiencia = '{"mode":"todos","accountTypes":[],"roles":[],"userIds":[]}'::jsonb
WHERE audiencia IS NULL OR jsonb_typeof(audiencia) <> 'object';

CREATE INDEX IF NOT EXISTS idx_anuncios_audiencia
  ON public.anuncios USING GIN (audiencia);

-- 2. Función auxiliar segura para validar permisos de gestión de anuncios
CREATE OR REPLACE FUNCTION public.can_manage_anuncios()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_role TEXT := '';
  v_custom JSONB := '{}'::jsonb;
  v_role_perms JSONB := '{}'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_email = 'christopher.snap@gmail.com' THEN
    RETURN TRUE;
  END IF;

  SELECT
    lower(COALESCE(ur.role, '')),
    COALESCE(ur.custom_permissions, '{}'::jsonb)
  INTO v_role, v_custom
  FROM public.user_roles ur
  WHERE ur.id = v_uid
    AND COALESCE(ur.activo, TRUE) = TRUE
    AND lower(COALESCE(ur.role, '')) NOT IN ('inactivo', 'pendiente')
  LIMIT 1;

  IF v_role IN ('admin', 'superadmin', 'administrador') THEN
    RETURN TRUE;
  END IF;

  IF (v_custom ->> 'crear_anuncios') = 'true'
     OR (v_custom ->> 'edit_anuncios') = 'true' THEN
    RETURN TRUE;
  END IF;

  IF v_role IS NOT NULL AND v_role <> '' THEN
    SELECT COALESCE(rp.permissions, '{}'::jsonb)
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE lower(rp.role) = v_role
    LIMIT 1;

    IF (v_role_perms ->> 'crear_anuncios') = 'true'
       OR (v_role_perms ->> 'edit_anuncios') = 'true' THEN
      RETURN TRUE;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_manage_anuncios() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_anuncios() TO authenticated;

-- 3. Función que evalúa si un anuncio es visible para el usuario actual
CREATE OR REPLACE FUNCTION public.anuncio_visible_para_usuario(p_audiencia JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_mode TEXT := 'todos';
  v_role TEXT := '';
  v_tipo_cuenta TEXT := '';
  v_socorrista_id INTEGER := NULL;
  v_activo BOOLEAN := TRUE;
  v_role_clean TEXT := 'usuario';
  v_account_clean TEXT := 'sistema';
  v_roles TEXT[] := ARRAY[]::TEXT[];
  v_account_types TEXT[] := ARRAY[]::TEXT[];
  v_user_ids TEXT[] := ARRAY[]::TEXT[];
  v_is_super BOOLEAN := FALSE;
  v_is_target BOOLEAN := FALSE;
BEGIN
  IF p_audiencia IS NULL OR jsonb_typeof(p_audiencia) <> 'object' THEN
    RETURN TRUE;
  END IF;

  v_mode := lower(COALESCE(NULLIF(TRIM(p_audiencia ->> 'mode'), ''), 'todos'));
  IF v_mode = 'todos' THEN
    RETURN TRUE;
  END IF;

  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT
    ur.role,
    ur.tipo_cuenta,
    ur.socorrista_id,
    COALESCE(ur.activo, TRUE)
  INTO v_role, v_tipo_cuenta, v_socorrista_id, v_activo
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;

  IF v_activo = FALSE THEN
    RETURN FALSE;
  END IF;

  v_role_clean := lower(COALESCE(NULLIF(TRIM(v_role), ''), CASE WHEN v_email = 'christopher.snap@gmail.com' THEN 'admin' ELSE 'usuario' END));
  v_account_clean := lower(
    COALESCE(
      NULLIF(TRIM(v_tipo_cuenta), ''),
      CASE WHEN v_role_clean = 'socorrista' AND v_socorrista_id IS NOT NULL THEN 'socorrista' ELSE 'sistema' END
    )
  );
  v_is_super := (v_email = 'christopher.snap@gmail.com') OR (v_role_clean = 'superadmin');

  IF jsonb_typeof(p_audiencia -> 'roles') = 'array' THEN
    SELECT COALESCE(array_agg(lower(TRIM(val))), ARRAY[]::TEXT[])
    INTO v_roles
    FROM jsonb_array_elements_text(p_audiencia -> 'roles') AS val
    WHERE TRIM(val) <> '';
  END IF;

  IF jsonb_typeof(p_audiencia -> 'accountTypes') = 'array' THEN
    SELECT COALESCE(array_agg(lower(TRIM(val))), ARRAY[]::TEXT[])
    INTO v_account_types
    FROM jsonb_array_elements_text(p_audiencia -> 'accountTypes') AS val
    WHERE TRIM(val) <> '';
  END IF;

  IF jsonb_typeof(p_audiencia -> 'userIds') = 'array' THEN
    SELECT COALESCE(array_agg(lower(TRIM(val))), ARRAY[]::TEXT[])
    INTO v_user_ids
    FROM jsonb_array_elements_text(p_audiencia -> 'userIds') AS val
    WHERE TRIM(val) <> '';
  END IF;

  IF COALESCE(array_length(v_roles, 1), 0) = 0
     AND COALESCE(array_length(v_account_types, 1), 0) = 0
     AND COALESCE(array_length(v_user_ids, 1), 0) = 0 THEN
    RETURN (v_mode = 'excluir');
  END IF;

  v_is_target :=
    (lower(v_uid::text) = ANY(v_user_ids))
    OR (v_account_clean = ANY(v_account_types))
    OR (v_role_clean = ANY(v_roles))
    OR (v_is_super AND ('admin' = ANY(v_roles) OR 'superadmin' = ANY(v_roles)));

  IF v_mode = 'incluir' THEN
    RETURN v_is_target;
  END IF;

  RETURN NOT v_is_target;
END;
$$;

REVOKE ALL ON FUNCTION public.anuncio_visible_para_usuario(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anuncio_visible_para_usuario(JSONB) TO authenticated;

-- 4. Políticas RLS actualizadas sobre public.anuncios
ALTER TABLE public.anuncios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuarios autenticados pueden ver anuncios" ON public.anuncios;
DROP POLICY IF EXISTS "Solo administradores pueden crear anuncios" ON public.anuncios;
DROP POLICY IF EXISTS "Solo administradores pueden modificar anuncios" ON public.anuncios;
DROP POLICY IF EXISTS "Solo administradores pueden eliminar anuncios" ON public.anuncios;
DROP POLICY IF EXISTS "anuncios_select_authenticated" ON public.anuncios;
DROP POLICY IF EXISTS "anuncios_insert_authorized" ON public.anuncios;
DROP POLICY IF EXISTS "anuncios_update_authorized" ON public.anuncios;
DROP POLICY IF EXISTS "anuncios_delete_authorized" ON public.anuncios;

CREATE POLICY "anuncios_select_authenticated"
  ON public.anuncios
  FOR SELECT
  TO authenticated
  USING (
    public.can_manage_anuncios()
    OR (
      COALESCE(activo, TRUE) = TRUE
      AND (fecha_expiracion IS NULL OR fecha_expiracion > now())
      AND public.anuncio_visible_para_usuario(audiencia)
    )
  );

CREATE POLICY "anuncios_insert_authorized"
  ON public.anuncios
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_anuncios());

CREATE POLICY "anuncios_update_authorized"
  ON public.anuncios
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_anuncios())
  WITH CHECK (public.can_manage_anuncios());

CREATE POLICY "anuncios_delete_authorized"
  ON public.anuncios
  FOR DELETE
  TO authenticated
  USING (public.can_manage_anuncios());

-- 5. RPC segura para listar usuarios seleccionables como destinatarios en Anuncios
DROP FUNCTION IF EXISTS public.get_anuncios_destinatarios();

CREATE OR REPLACE FUNCTION public.get_anuncios_destinatarios()
RETURNS TABLE (
  id UUID,
  nombre TEXT,
  role TEXT,
  tipo_cuenta TEXT,
  carnet TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_manage_anuncios() THEN
    RAISE EXCEPTION 'Acceso denegado: no cuenta con permisos para gestionar anuncios.';
  END IF;

  RETURN QUERY
  SELECT
    ur.id,
    COALESCE(
      NULLIF(TRIM(ur.nombre_completo), ''),
      NULLIF(TRIM(CONCAT_WS(' ', s.primer_nombre, s.primer_apellido)), ''),
      NULLIF(TRIM(ur.nombre_usuario), ''),
      'Usuario ' || LEFT(ur.id::text, 8)
    )::text AS nombre,
    lower(COALESCE(NULLIF(TRIM(ur.role), ''), 'usuario'))::text AS role,
    lower(
      COALESCE(
        NULLIF(TRIM(ur.tipo_cuenta), ''),
        CASE WHEN lower(COALESCE(ur.role, '')) = 'socorrista' AND ur.socorrista_id IS NOT NULL THEN 'socorrista' ELSE 'sistema' END
      )
    )::text AS tipo_cuenta,
    NULLIF(TRIM(COALESCE(s.carnet, '')), '')::text AS carnet
  FROM public.user_roles ur
  LEFT JOIN public.socorristas s ON s.id = ur.socorrista_id
  WHERE COALESCE(ur.activo, TRUE) = TRUE
    AND lower(COALESCE(ur.role, '')) NOT IN ('inactivo', 'pendiente')
  ORDER BY nombre ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_anuncios_destinatarios() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_anuncios_destinatarios() TO authenticated;

ANALYZE public.anuncios;
NOTIFY pgrst, 'reload schema';
