-- =========================================================================================
-- MIGRACIÓN 71: BLOQUEO DE SOCORRISTAS INACTIVOS + VISTAS Y REACCIONES POSITIVAS EN
--               ANUNCIOS Y NOTICIAS + PERMISOS GRANULARES EN ACCESOS
-- =========================================================================================
-- Compatible e idempotente (puede ejecutarse múltiples veces sin afectar datos existentes).
--
-- Incluye:
--   1. Actualización de `public.validar_carnet_para_registro` para rechazar el registro de
--      elementos cuyo estado en `socorristas` no sea 'Activo' (devuelve `code: ELEMENTO_INACTIVO`
--      con el mensaje de solicitar al Director el cambio a miembro Activo).
--   2. Tablas `public.contenido_vistas` y `public.contenido_reacciones` (solo reacciones
--      positivas: 'like', 'visto', 'celebracion', 'apoyo') con RLS estricto.
--   3. Función de seguridad `public.can_view_contenido_interacciones_detalle()` que valida
--      en servidor si el usuario autenticado puede ver quiénes vieron/reaccionaron.
--   4. RPCs seguras:
--      - `public.registrar_vista_contenido(p_item_type, p_item_id)`
--      - `public.toggle_reaccion_contenido(p_item_type, p_item_id, p_reaction_type)`
--      - `public.get_contenido_interacciones_resumen(p_item_type, p_item_ids)`
--      - `public.get_contenido_interacciones_detalle(p_item_type, p_item_id)`
--   5. Permisos por defecto en `public.role_permissions`:
--      - `ver_conteo_interacciones_anuncios` (cantidad de vistas y reacciones)
--      - `ver_detalle_interacciones_anuncios` (quiénes vieron y quiénes reaccionaron)
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. ACTUALIZAR RPC `validar_carnet_para_registro`: BLOQUEAR REGISTRO SI ESTÁ INACTIVO
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validar_carnet_para_registro(
  p_carnet TEXT,
  p_fecha_nacimiento DATE,
  p_dui_ultimos4 TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean_carnet TEXT;
  v_clean_dui4 TEXT;
  v_soc RECORD;
  v_soc_dui_digits TEXT;
  v_soc_dui_last4 TEXT;
  v_tiene_dui BOOLEAN := FALSE;
  v_already_account BOOLEAN := FALSE;
  v_already_pending BOOLEAN := FALSE;
  v_iniciales TEXT;
  v_estado_norm TEXT;
BEGIN
  v_clean_carnet := upper(regexp_replace(COALESCE(p_carnet, ''), '\s+', '', 'g'));
  v_clean_dui4 := regexp_replace(COALESCE(p_dui_ultimos4, ''), '\D', '', 'g');

  IF v_clean_carnet = '' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'CARNET_REQUERIDO',
      'error', 'Ingresa tu número de carnet institucional (ej. CVS-0001-24).'
    );
  END IF;

  IF p_fecha_nacimiento IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'FECHA_REQUERIDA',
      'error', 'Ingresa tu fecha de nacimiento para verificar tu identidad.'
    );
  END IF;

  SELECT
    s.id,
    s.carnet,
    s.primer_nombre,
    s.segundo_nombre,
    s.primer_apellido,
    s.segundo_apellido,
    s.fecha_nacimiento,
    s.dui,
    s.estado,
    s.seccional_id,
    sec.nombre AS seccional_nombre
  INTO v_soc
  FROM public.socorristas s
  LEFT JOIN public.seccionales sec ON sec.id = s.seccional_id
  WHERE upper(regexp_replace(COALESCE(s.carnet, ''), '\s+', '', 'g')) = v_clean_carnet
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'NO_ENCONTRADO',
      'error', 'No se encontró un socorrista registrado con ese número de carnet. Verifica el formato o consulta en tu seccional.'
    );
  END IF;

  -- Verificar fecha de nacimiento
  IF v_soc.fecha_nacimiento IS NULL OR v_soc.fecha_nacimiento::date <> p_fecha_nacimiento THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'DATOS_NO_COINCIDEN',
      'error', 'Los datos ingresados no coinciden con el registro oficial del carnet. Verifica tu fecha de nacimiento y los últimos 4 dígitos del DUI.'
    );
  END IF;

  -- Verificar últimos 4 dígitos del DUI únicamente si el socorrista tiene DUI registrado
  v_soc_dui_digits := regexp_replace(COALESCE(v_soc.dui, ''), '\D', '', 'g');
  v_tiene_dui := length(v_soc_dui_digits) >= 4;

  IF v_tiene_dui THEN
    IF length(v_clean_dui4) <> 4 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'DUI_REQUERIDO',
        'tiene_dui', true,
        'error', 'Este carnet tiene DUI registrado. Ingresa los últimos 4 dígitos de tu DUI para confirmar tu identidad.'
      );
    END IF;

    v_soc_dui_last4 := right(v_soc_dui_digits, 4);
    IF v_soc_dui_last4 <> v_clean_dui4 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'DATOS_NO_COINCIDEN',
        'tiene_dui', true,
        'error', 'Los datos ingresados no coinciden con el registro oficial del carnet. Verifica tu fecha de nacimiento y los últimos 4 dígitos del DUI.'
      );
    END IF;
  END IF;

  -- Comprobar si ya existe cuenta vinculada a este socorrista
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.socorrista_id = v_soc.id
      AND COALESCE(ur.activo, true) = true
      AND COALESCE(ur.role, '') <> 'inactivo'
  ) INTO v_already_account;

  IF v_already_account THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'YA_REGISTRADO',
      'error', 'Este número de carnet ya tiene una cuenta activa en el sistema. Inicia sesión con tu carnet o solicita recuperación de contraseña.'
    );
  END IF;

  -- Validar que el elemento esté en estado Activo para poder crear su cuenta
  v_estado_norm := lower(trim(COALESCE(v_soc.estado, 'activo')));
  IF v_estado_norm <> 'activo' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'ELEMENTO_INACTIVO',
      'estado_socorrista', COALESCE(NULLIF(trim(v_soc.estado), ''), 'Inactivo'),
      'seccional_nombre', COALESCE(v_soc.seccional_nombre, 'Cruz Verde Salvadoreña'),
      'error', 'Tu expediente se encuentra en estado ' || COALESCE(NULLIF(trim(v_soc.estado), ''), 'Inactivo') || '. Solicita a tu Director cambiar el estado del elemento a miembro Activo para poder registrar tu cuenta y acceder al sistema.'
    );
  END IF;

  -- Comprobar si ya existe una solicitud pendiente para este socorrista
  SELECT EXISTS (
    SELECT 1
    FROM public.solicitudes_registro sr
    WHERE (
      sr.socorrista_id = v_soc.id
      OR upper(regexp_replace(COALESCE(sr.carnet, ''), '\s+', '', 'g')) = v_clean_carnet
    )
    AND sr.estado = 'pendiente'
  ) INTO v_already_pending;

  IF v_already_pending THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'SOLICITUD_PENDIENTE',
      'error', 'Ya existe una solicitud de registro pendiente de aprobación para este número de carnet.'
    );
  END IF;

  -- Construir iniciales seguras (sin revelar expediente completo)
  v_iniciales := trim(
    COALESCE(left(trim(v_soc.primer_nombre), 1) || '.', '') || ' ' ||
    COALESCE(left(trim(v_soc.primer_apellido), 1) || '.', '')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'socorrista_id', v_soc.id,
    'carnet', v_soc.carnet,
    'iniciales', v_iniciales,
    'seccional_id', v_soc.seccional_id,
    'seccional_nombre', COALESCE(v_soc.seccional_nombre, 'Cruz Verde Salvadoreña'),
    'tiene_dui', v_tiene_dui,
    'estado_socorrista', COALESCE(v_soc.estado, 'Activo')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validar_carnet_para_registro(TEXT, DATE, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validar_carnet_para_registro(TEXT, DATE, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------------------
-- 2. TABLAS DE VISTAS Y REACCIONES POSITIVAS PARA ANUNCIOS Y NOTICIAS
-- -----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contenido_vistas (
  id BIGSERIAL PRIMARY KEY,
  item_type TEXT NOT NULL CHECK (item_type IN ('anuncio', 'noticia')),
  item_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  socorrista_id INTEGER REFERENCES public.socorristas(id) ON DELETE SET NULL,
  usuario_nombre TEXT NOT NULL DEFAULT 'Usuario',
  usuario_carnet TEXT,
  seccional_nombre TEXT,
  foto_url TEXT,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_contenido_vistas_unique UNIQUE (item_type, item_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_contenido_vistas_item
  ON public.contenido_vistas (item_type, item_id, viewed_at DESC);

CREATE INDEX IF NOT EXISTS idx_contenido_vistas_user
  ON public.contenido_vistas (user_id);

CREATE TABLE IF NOT EXISTS public.contenido_reacciones (
  id BIGSERIAL PRIMARY KEY,
  item_type TEXT NOT NULL CHECK (item_type IN ('anuncio', 'noticia')),
  item_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction_type TEXT NOT NULL CHECK (reaction_type IN ('like', 'visto', 'celebracion', 'apoyo')),
  socorrista_id INTEGER REFERENCES public.socorristas(id) ON DELETE SET NULL,
  usuario_nombre TEXT NOT NULL DEFAULT 'Usuario',
  usuario_carnet TEXT,
  seccional_nombre TEXT,
  foto_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_contenido_reacciones_unique UNIQUE (item_type, item_id, user_id, reaction_type)
);

CREATE INDEX IF NOT EXISTS idx_contenido_reacciones_item
  ON public.contenido_reacciones (item_type, item_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_contenido_reacciones_user
  ON public.contenido_reacciones (user_id);

-- -----------------------------------------------------------------------------------------
-- 3. FUNCIÓN HELPER DE PERMISOS: VER DETALLE DE QUIÉNES VIERON / REACCIONARON
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_view_contenido_interacciones_detalle()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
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

  SELECT ur.role, COALESCE(ur.custom_permissions, '{}'::jsonb)
  INTO v_role, v_custom
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;

  IF v_role = 'admin' THEN
    RETURN TRUE;
  END IF;

  -- Override individual explícito tiene prioridad
  IF v_custom ? 'ver_detalle_interacciones_anuncios'
     AND jsonb_typeof(v_custom -> 'ver_detalle_interacciones_anuncios') = 'boolean' THEN
    RETURN (v_custom ->> 'ver_detalle_interacciones_anuncios')::BOOLEAN;
  END IF;

  IF v_role IS NOT NULL THEN
    SELECT COALESCE(rp.permissions, '{}'::jsonb)
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE rp.role = v_role
    LIMIT 1;

    IF v_role_perms ? 'ver_detalle_interacciones_anuncios'
       AND jsonb_typeof(v_role_perms -> 'ver_detalle_interacciones_anuncios') = 'boolean' THEN
      RETURN (v_role_perms ->> 'ver_detalle_interacciones_anuncios')::BOOLEAN;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_view_contenido_interacciones_detalle() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_contenido_interacciones_detalle() TO authenticated;

-- -----------------------------------------------------------------------------------------
-- 4. RLS ESTRICTO EN `contenido_vistas` Y `contenido_reacciones`
--    Los usuarios SIN permiso de detalle NO pueden leer identidades de otros usuarios.
-- -----------------------------------------------------------------------------------------
ALTER TABLE public.contenido_vistas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contenido_reacciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "contenido_vistas_select_policy" ON public.contenido_vistas;
CREATE POLICY "contenido_vistas_select_policy"
  ON public.contenido_vistas
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.can_view_contenido_interacciones_detalle()
  );

DROP POLICY IF EXISTS "contenido_vistas_insert_own" ON public.contenido_vistas;
CREATE POLICY "contenido_vistas_insert_own"
  ON public.contenido_vistas
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "contenido_vistas_update_own" ON public.contenido_vistas;
CREATE POLICY "contenido_vistas_update_own"
  ON public.contenido_vistas
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "contenido_reacciones_select_policy" ON public.contenido_reacciones;
CREATE POLICY "contenido_reacciones_select_policy"
  ON public.contenido_reacciones
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.can_view_contenido_interacciones_detalle()
  );

DROP POLICY IF EXISTS "contenido_reacciones_insert_own" ON public.contenido_reacciones;
CREATE POLICY "contenido_reacciones_insert_own"
  ON public.contenido_reacciones
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "contenido_reacciones_delete_own" ON public.contenido_reacciones;
CREATE POLICY "contenido_reacciones_delete_own"
  ON public.contenido_reacciones
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- -----------------------------------------------------------------------------------------
-- 5. RPCs SEGURAS PARA REGISTRAR VISTAS, REACCIONES POSITIVAS, RESUMEN Y DETALLE
-- -----------------------------------------------------------------------------------------

-- 5A. Registrar vista única por usuario (resuelve nombre, carnet, seccional y foto en servidor)
CREATE OR REPLACE FUNCTION public.registrar_vista_contenido(
  p_item_type TEXT,
  p_item_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_type TEXT := lower(trim(COALESCE(p_item_type, '')));
  v_clean_id TEXT := trim(COALESCE(p_item_id, ''));
  v_nombre TEXT := 'Usuario';
  v_carnet TEXT := NULL;
  v_seccional TEXT := NULL;
  v_foto TEXT := NULL;
  v_soc_id INTEGER := NULL;
  v_views_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No autenticado');
  END IF;

  IF v_clean_type NOT IN ('anuncio', 'noticia') OR v_clean_id = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Parámetros inválidos');
  END IF;

  SELECT
    ur.socorrista_id,
    COALESCE(
      NULLIF(trim(COALESCE(s.primer_nombre, '') || ' ' || COALESCE(s.segundo_nombre, '') || ' ' || COALESCE(s.primer_apellido, '') || ' ' || COALESCE(s.segundo_apellido, '')), ''),
      NULLIF(trim(COALESCE(ur.nombre_completo, '')), ''),
      NULLIF(trim(COALESCE(ur.nombre_usuario, '')), ''),
      COALESCE(au.email, 'Usuario')
    ),
    s.carnet,
    COALESCE(sec.nombre, sec_dir.nombre),
    s.foto_url
  INTO v_soc_id, v_nombre, v_carnet, v_seccional, v_foto
  FROM auth.users au
  LEFT JOIN public.user_roles ur ON ur.id = au.id
  LEFT JOIN public.socorristas s ON s.id = ur.socorrista_id
  LEFT JOIN public.seccionales sec ON sec.id = s.seccional_id
  LEFT JOIN public.seccionales sec_dir ON sec_dir.director_id = au.id
  WHERE au.id = v_uid
  LIMIT 1;

  v_nombre := regexp_replace(COALESCE(v_nombre, 'Usuario'), '\s+', ' ', 'g');

  INSERT INTO public.contenido_vistas (
    item_type, item_id, user_id, socorrista_id,
    usuario_nombre, usuario_carnet, seccional_nombre, foto_url, viewed_at
  )
  VALUES (
    v_clean_type, v_clean_id, v_uid, v_soc_id,
    v_nombre, v_carnet, v_seccional, v_foto, NOW()
  )
  ON CONFLICT (item_type, item_id, user_id)
  DO UPDATE SET
    usuario_nombre = EXCLUDED.usuario_nombre,
    usuario_carnet = COALESCE(EXCLUDED.usuario_carnet, public.contenido_vistas.usuario_carnet),
    seccional_nombre = COALESCE(EXCLUDED.seccional_nombre, public.contenido_vistas.seccional_nombre),
    foto_url = COALESCE(EXCLUDED.foto_url, public.contenido_vistas.foto_url);

  SELECT COUNT(*)::INTEGER
  INTO v_views_count
  FROM public.contenido_vistas
  WHERE item_type = v_clean_type AND item_id = v_clean_id;

  RETURN jsonb_build_object(
    'ok', true,
    'views_count', v_views_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_vista_contenido(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_vista_contenido(TEXT, TEXT) TO authenticated;

-- 5B. Alternar reacción positiva (solo: 'like', 'visto', 'celebracion', 'apoyo')
CREATE OR REPLACE FUNCTION public.toggle_reaccion_contenido(
  p_item_type TEXT,
  p_item_id TEXT,
  p_reaction_type TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_type TEXT := lower(trim(COALESCE(p_item_type, '')));
  v_clean_id TEXT := trim(COALESCE(p_item_id, ''));
  v_clean_reaction TEXT := lower(trim(COALESCE(p_reaction_type, '')));
  v_exists BOOLEAN := FALSE;
  v_active BOOLEAN := FALSE;
  v_nombre TEXT := 'Usuario';
  v_carnet TEXT := NULL;
  v_seccional TEXT := NULL;
  v_foto TEXT := NULL;
  v_soc_id INTEGER := NULL;
  v_views_count INTEGER := 0;
  v_total_reactions INTEGER := 0;
  v_reaction_counts JSONB := '{}'::jsonb;
  v_user_reactions TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No autenticado');
  END IF;

  IF v_clean_type NOT IN ('anuncio', 'noticia') OR v_clean_id = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Contenido inválido');
  END IF;

  IF v_clean_reaction NOT IN ('like', 'visto', 'celebracion', 'apoyo') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Tipo de reacción no permitido');
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.contenido_reacciones
    WHERE item_type = v_clean_type
      AND item_id = v_clean_id
      AND user_id = v_uid
      AND reaction_type = v_clean_reaction
  ) INTO v_exists;

  IF v_exists THEN
    DELETE FROM public.contenido_reacciones
    WHERE item_type = v_clean_type
      AND item_id = v_clean_id
      AND user_id = v_uid
      AND reaction_type = v_clean_reaction;
    v_active := FALSE;
  ELSE
    SELECT
      ur.socorrista_id,
      COALESCE(
        NULLIF(trim(COALESCE(s.primer_nombre, '') || ' ' || COALESCE(s.segundo_nombre, '') || ' ' || COALESCE(s.primer_apellido, '') || ' ' || COALESCE(s.segundo_apellido, '')), ''),
        NULLIF(trim(COALESCE(ur.nombre_completo, '')), ''),
        NULLIF(trim(COALESCE(ur.nombre_usuario, '')), ''),
        COALESCE(au.email, 'Usuario')
      ),
      s.carnet,
      COALESCE(sec.nombre, sec_dir.nombre),
      s.foto_url
    INTO v_soc_id, v_nombre, v_carnet, v_seccional, v_foto
    FROM auth.users au
    LEFT JOIN public.user_roles ur ON ur.id = au.id
    LEFT JOIN public.socorristas s ON s.id = ur.socorrista_id
    LEFT JOIN public.seccionales sec ON sec.id = s.seccional_id
    LEFT JOIN public.seccionales sec_dir ON sec_dir.director_id = au.id
    WHERE au.id = v_uid
    LIMIT 1;

    v_nombre := regexp_replace(COALESCE(v_nombre, 'Usuario'), '\s+', ' ', 'g');

    INSERT INTO public.contenido_reacciones (
      item_type, item_id, user_id, reaction_type, socorrista_id,
      usuario_nombre, usuario_carnet, seccional_nombre, foto_url, created_at
    )
    VALUES (
      v_clean_type, v_clean_id, v_uid, v_clean_reaction, v_soc_id,
      v_nombre, v_carnet, v_seccional, v_foto, NOW()
    )
    ON CONFLICT (item_type, item_id, user_id, reaction_type) DO NOTHING;

    -- Asegurar que también quede registrada su vista si reacciona
    INSERT INTO public.contenido_vistas (
      item_type, item_id, user_id, socorrista_id,
      usuario_nombre, usuario_carnet, seccional_nombre, foto_url, viewed_at
    )
    VALUES (
      v_clean_type, v_clean_id, v_uid, v_soc_id,
      v_nombre, v_carnet, v_seccional, v_foto, NOW()
    )
    ON CONFLICT (item_type, item_id, user_id) DO NOTHING;

    v_active := TRUE;
  END IF;

  SELECT COUNT(*)::INTEGER
  INTO v_views_count
  FROM public.contenido_vistas
  WHERE item_type = v_clean_type AND item_id = v_clean_id;

  SELECT
    COALESCE(SUM(cnt), 0)::INTEGER,
    COALESCE(jsonb_object_agg(reaction_type, cnt), '{}'::jsonb)
  INTO v_total_reactions, v_reaction_counts
  FROM (
    SELECT reaction_type, COUNT(*)::INTEGER AS cnt
    FROM public.contenido_reacciones
    WHERE item_type = v_clean_type AND item_id = v_clean_id
    GROUP BY reaction_type
  ) sub;

  SELECT COALESCE(ARRAY_AGG(reaction_type ORDER BY reaction_type), ARRAY[]::TEXT[])
  INTO v_user_reactions
  FROM public.contenido_reacciones
  WHERE item_type = v_clean_type AND item_id = v_clean_id AND user_id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'active', v_active,
    'views_count', v_views_count,
    'total_reactions', v_total_reactions,
    'reaction_counts', v_reaction_counts,
    'user_reactions', to_jsonb(v_user_reactions)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_reaccion_contenido(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toggle_reaccion_contenido(TEXT, TEXT, TEXT) TO authenticated;

-- 5C. Resumen agregado (solo conteos + reacciones propias del usuario, sin exponer identidades)
CREATE OR REPLACE FUNCTION public.get_contenido_interacciones_resumen(
  p_item_type TEXT,
  p_item_ids TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_type TEXT := lower(trim(COALESCE(p_item_type, '')));
  v_result JSONB := '{}'::jsonb;
  v_id TEXT;
  v_views_count INTEGER;
  v_user_viewed BOOLEAN;
  v_total_reactions INTEGER;
  v_reaction_counts JSONB;
  v_user_reactions TEXT[];
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No autenticado');
  END IF;

  IF v_clean_type NOT IN ('anuncio', 'noticia') OR p_item_ids IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'items', '{}'::jsonb);
  END IF;

  FOREACH v_id IN ARRAY p_item_ids LOOP
    IF trim(COALESCE(v_id, '')) = '' THEN
      CONTINUE;
    END IF;

    SELECT
      COUNT(*)::INTEGER,
      COALESCE(BOOL_OR(user_id = v_uid), FALSE)
    INTO v_views_count, v_user_viewed
    FROM public.contenido_vistas
    WHERE item_type = v_clean_type AND item_id = v_id;

    SELECT
      COALESCE(SUM(cnt), 0)::INTEGER,
      COALESCE(jsonb_object_agg(reaction_type, cnt), '{}'::jsonb)
    INTO v_total_reactions, v_reaction_counts
    FROM (
      SELECT reaction_type, COUNT(*)::INTEGER AS cnt
      FROM public.contenido_reacciones
      WHERE item_type = v_clean_type AND item_id = v_id
      GROUP BY reaction_type
    ) sub;

    SELECT COALESCE(ARRAY_AGG(reaction_type ORDER BY reaction_type), ARRAY[]::TEXT[])
    INTO v_user_reactions
    FROM public.contenido_reacciones
    WHERE item_type = v_clean_type AND item_id = v_id AND user_id = v_uid;

    v_result := v_result || jsonb_build_object(
      v_id,
      jsonb_build_object(
        'views_count', COALESCE(v_views_count, 0),
        'user_viewed', COALESCE(v_user_viewed, FALSE),
        'total_reactions', COALESCE(v_total_reactions, 0),
        'reaction_counts', COALESCE(v_reaction_counts, '{}'::jsonb),
        'user_reactions', to_jsonb(COALESCE(v_user_reactions, ARRAY[]::TEXT[]))
      )
    );
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'items', v_result);
END;
$$;

REVOKE ALL ON FUNCTION public.get_contenido_interacciones_resumen(TEXT, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_contenido_interacciones_resumen(TEXT, TEXT[]) TO authenticated;

-- 5D. Detalle de quiénes vieron y quiénes reaccionaron (SOLO con permiso en Accesos)
CREATE OR REPLACE FUNCTION public.get_contenido_interacciones_detalle(
  p_item_type TEXT,
  p_item_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_type TEXT := lower(trim(COALESCE(p_item_type, '')));
  v_clean_id TEXT := trim(COALESCE(p_item_id, ''));
  v_vistas JSONB := '[]'::jsonb;
  v_reacciones JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No autenticado');
  END IF;

  IF NOT public.can_view_contenido_interacciones_detalle() THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'FORBIDDEN',
      'error', 'No tienes permiso para ver quiénes han visto o reaccionado a esta publicación.'
    );
  END IF;

  IF v_clean_type NOT IN ('anuncio', 'noticia') OR v_clean_id = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Parámetros inválidos');
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'user_id', v.user_id,
        'socorrista_id', v.socorrista_id,
        'usuario_nombre', v.usuario_nombre,
        'usuario_carnet', v.usuario_carnet,
        'seccional_nombre', v.seccional_nombre,
        'foto_url', v.foto_url,
        'viewed_at', v.viewed_at
      )
      ORDER BY v.viewed_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_vistas
  FROM public.contenido_vistas v
  WHERE v.item_type = v_clean_type AND v.item_id = v_clean_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'user_id', r.user_id,
        'socorrista_id', r.socorrista_id,
        'reaction_type', r.reaction_type,
        'usuario_nombre', r.usuario_nombre,
        'usuario_carnet', r.usuario_carnet,
        'seccional_nombre', r.seccional_nombre,
        'foto_url', r.foto_url,
        'created_at', r.created_at
      )
      ORDER BY r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_reacciones
  FROM public.contenido_reacciones r
  WHERE r.item_type = v_clean_type AND r.item_id = v_clean_id;

  RETURN jsonb_build_object(
    'ok', true,
    'vistas', v_vistas,
    'reacciones', v_reacciones
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_contenido_interacciones_detalle(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_contenido_interacciones_detalle(TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------------------
-- 6. PERMISOS POR DEFECTO EN `role_permissions`
--    - `ver_conteo_interacciones_anuncios`: true por defecto en roles (admin puede desactivar)
--    - `ver_detalle_interacciones_anuncios`: true solo para admin por defecto (editable en Accesos)
-- -----------------------------------------------------------------------------------------
UPDATE public.role_permissions
SET permissions = jsonb_set(
  jsonb_set(
    COALESCE(permissions, '{}'::jsonb),
    '{ver_conteo_interacciones_anuncios}',
    COALESCE(permissions -> 'ver_conteo_interacciones_anuncios', 'true'::jsonb),
    true
  ),
  '{ver_detalle_interacciones_anuncios}',
  COALESCE(
    permissions -> 'ver_detalle_interacciones_anuncios',
    CASE WHEN role = 'admin' THEN 'true'::jsonb ELSE 'false'::jsonb END
  ),
  true
)
WHERE role IS NOT NULL;
