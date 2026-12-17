-- ============================================================================
-- MIGRACIÓN 79: Control de Acceso a Solicitudes de Carnet (Público / Roles /
-- Usuarios + Mensaje Editable) y Flujo de Bloqueo / Reactivación para
-- Solicitudes Finalizadas o Canceladas (Combustible, Mantenimiento y Carnet)
-- Fecha: 2026-12-16
-- 100% Idempotente y segura para re-ejecución
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. HELPERS DE PERMISOS EN SERVIDOR
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin_or_accesos_manager()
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

  SELECT
    lower(COALESCE(ur.role, '')),
    COALESCE(to_jsonb(ur) -> 'custom_permissions', '{}'::jsonb)
  INTO v_role, v_custom
  FROM public.user_roles ur
  WHERE ur.id = v_uid
    AND COALESCE(ur.activo, true) = true
    AND lower(COALESCE(ur.role, '')) NOT IN ('inactivo', 'pendiente')
  LIMIT 1;

  IF v_role IN ('admin', 'superadmin', 'administrador') THEN
    RETURN TRUE;
  END IF;

  IF jsonb_typeof(v_custom -> 'view_accesos') = 'boolean' THEN
    RETURN (v_custom ->> 'view_accesos')::boolean;
  END IF;

  IF to_regclass('public.role_permissions') IS NOT NULL AND v_role IS NOT NULL AND v_role <> '' THEN
    SELECT rp.permissions
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE lower(rp.role) = v_role
    LIMIT 1;

    IF v_role_perms IS NOT NULL AND jsonb_typeof(v_role_perms -> 'view_accesos') = 'boolean' THEN
      RETURN (v_role_perms ->> 'view_accesos')::boolean;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.is_admin_or_accesos_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_or_accesos_manager() TO authenticated;

CREATE OR REPLACE FUNCTION public.user_can_reactivar_solicitudes()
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

  SELECT
    lower(COALESCE(ur.role, '')),
    COALESCE(to_jsonb(ur) -> 'custom_permissions', '{}'::jsonb)
  INTO v_role, v_custom
  FROM public.user_roles ur
  WHERE ur.id = v_uid
    AND COALESCE(ur.activo, true) = true
    AND lower(COALESCE(ur.role, '')) NOT IN ('inactivo', 'pendiente')
  LIMIT 1;

  IF v_role IN ('admin', 'superadmin', 'administrador') THEN
    RETURN TRUE;
  END IF;

  -- Permiso explícito individual tiene prioridad
  IF jsonb_typeof(v_custom -> 'reactivar_solicitudes') = 'boolean' THEN
    RETURN (v_custom ->> 'reactivar_solicitudes')::boolean;
  END IF;

  -- Permiso por rol (por defecto FALSE para no-admin)
  IF to_regclass('public.role_permissions') IS NOT NULL AND v_role IS NOT NULL AND v_role <> '' THEN
    SELECT rp.permissions
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE lower(rp.role) = v_role
    LIMIT 1;

    IF v_role_perms IS NOT NULL AND jsonb_typeof(v_role_perms -> 'reactivar_solicitudes') = 'boolean' THEN
      RETURN (v_role_perms ->> 'reactivar_solicitudes')::boolean;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.user_can_reactivar_solicitudes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_can_reactivar_solicitudes() TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. CONFIGURACIÓN DE ACCESO A SOLICITUDES DE CARNET (PÚBLICO + MENSAJE)
--    Usa la clave 'carnet_solicitud_acceso_config' (no colisiona con
--    solicitud_carnet_% usada como respaldo de solicitudes).
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.configuracion') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.configuracion
      WHERE clave = 'carnet_solicitud_acceso_config'
    ) THEN
      INSERT INTO public.configuracion (clave, valor)
      VALUES (
        'carnet_solicitud_acceso_config',
        '{"allowPublic":true,"restrictedMessage":"Por el momento solo directores o personal autorizado pueden realizar solicitudes de carnet. Inicia sesión con una cuenta autorizada o comunícate con tu seccional.","updatedAt":null,"updatedBy":null}'
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'configuracion'
        AND policyname = 'Lectura publica acceso solicitud carnet'
    ) THEN
      CREATE POLICY "Lectura publica acceso solicitud carnet"
        ON public.configuracion
        FOR SELECT
        TO anon, authenticated
        USING (clave = 'carnet_solicitud_acceso_config');
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.save_solicitud_carnet_acceso_config(p_config JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor TEXT;
  v_allow_public BOOLEAN;
  v_message TEXT;
  v_payload JSONB;
BEGIN
  IF NOT public.is_admin_or_accesos_manager() THEN
    RAISE EXCEPTION 'No tienes permiso para modificar los ajustes de acceso de solicitudes de carnet.';
  END IF;

  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RAISE EXCEPTION 'La configuración proporcionada no es válida.';
  END IF;

  v_allow_public := COALESCE((p_config ->> 'allowPublic')::boolean, true);
  v_message := COALESCE(
    NULLIF(TRIM(p_config ->> 'restrictedMessage'), ''),
    'Por el momento solo directores o personal autorizado pueden realizar solicitudes de carnet. Inicia sesión con una cuenta autorizada o comunícate con tu seccional.'
  );

  SELECT COALESCE(
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_completo'), ''),
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_usuario'), ''),
    NULLIF(TRIM(auth.jwt() ->> 'email'), ''),
    'Administrador'
  )
  INTO v_actor
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;

  v_payload := jsonb_build_object(
    'allowPublic', v_allow_public,
    'restrictedMessage', v_message,
    'updatedAt', NOW(),
    'updatedBy', COALESCE(v_actor, 'Administrador')
  );

  IF EXISTS (
    SELECT 1 FROM public.configuracion WHERE clave = 'carnet_solicitud_acceso_config'
  ) THEN
    UPDATE public.configuracion
    SET valor = v_payload::text
    WHERE clave = 'carnet_solicitud_acceso_config';
  ELSE
    INSERT INTO public.configuracion (clave, valor)
    VALUES ('carnet_solicitud_acceso_config', v_payload::text);
  END IF;

  RETURN jsonb_build_object('ok', true, 'config', v_payload);
END;
$$;

REVOKE ALL ON FUNCTION public.save_solicitud_carnet_acceso_config(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_solicitud_carnet_acceso_config(JSONB) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. COLUMNAS DE REACTIVACIÓN EN SOLICITUDES (COMPRA, COMBUSTIBLE Y CARNET)
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.solicitudes_compra
  ADD COLUMN IF NOT EXISTS reactivacion_solicitada BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS reactivacion_motivo TEXT,
  ADD COLUMN IF NOT EXISTS reactivacion_solicitada_por TEXT,
  ADD COLUMN IF NOT EXISTS reactivacion_solicitada_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reactivado_por TEXT,
  ADD COLUMN IF NOT EXISTS reactivado_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.solicitudes_combustible
  ADD COLUMN IF NOT EXISTS reactivacion_solicitada BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS reactivacion_motivo TEXT,
  ADD COLUMN IF NOT EXISTS reactivacion_solicitada_por TEXT,
  ADD COLUMN IF NOT EXISTS reactivacion_solicitada_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reactivado_por TEXT,
  ADD COLUMN IF NOT EXISTS reactivado_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.solicitudes_carnet
  ADD COLUMN IF NOT EXISTS reactivacion_solicitada BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS reactivacion_motivo TEXT,
  ADD COLUMN IF NOT EXISTS reactivacion_solicitada_por TEXT,
  ADD COLUMN IF NOT EXISTS reactivacion_solicitada_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reactivado_por TEXT,
  ADD COLUMN IF NOT EXISTS reactivado_at TIMESTAMPTZ;

-- ----------------------------------------------------------------------------
-- 4. ASEGURAR QUE 'Cancelada' SEA ADMITIDO EN CHECK CONSTRAINTS DE ESTADO
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  -- Revisar posibles CHECK constraints antiguos en solicitudes_compra sobre columna estado
  IF to_regclass('public.solicitudes_compra') IS NOT NULL THEN
    FOR r IN
      SELECT conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint
      WHERE conrelid = 'public.solicitudes_compra'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%estado%'
        AND pg_get_constraintdef(oid) NOT ILIKE '%Cancelada%'
    LOOP
      EXECUTE format('ALTER TABLE public.solicitudes_compra DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;
  END IF;

  -- Revisar posibles CHECK constraints antiguos en solicitudes_combustible sobre columna estado
  IF to_regclass('public.solicitudes_combustible') IS NOT NULL THEN
    FOR r IN
      SELECT conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint
      WHERE conrelid = 'public.solicitudes_combustible'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%estado%'
        AND pg_get_constraintdef(oid) NOT ILIKE '%Cancelada%'
    LOOP
      EXECUTE format('ALTER TABLE public.solicitudes_combustible DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. RPC SEGURA: SOLICITAR REACTIVACIÓN DE SOLICITUD FINALIZADA O CANCELADA
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.solicitar_reactivacion_solicitud(
  p_tipo TEXT,
  p_id TEXT,
  p_motivo TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor TEXT;
  v_email TEXT := NULLIF(TRIM(COALESCE(auth.jwt() ->> 'email', '')), '');
  v_motivo TEXT := NULLIF(TRIM(COALESCE(p_motivo, '')), '');
  v_estado_actual TEXT;
  v_estado_norm TEXT;
  v_id_num BIGINT;
  v_has_historial BOOLEAN := false;
  v_hist_entry JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para solicitar una reactivación.';
  END IF;

  IF v_motivo IS NULL THEN
    RAISE EXCEPTION 'Debes indicar el motivo de la solicitud de reactivación.';
  END IF;

  IF p_tipo NOT IN ('compra', 'combustible', 'carnet') THEN
    RAISE EXCEPTION 'Tipo de solicitud no válido: %', p_tipo;
  END IF;

  SELECT COALESCE(
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_completo'), ''),
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_usuario'), ''),
    v_email,
    'Usuario'
  )
  INTO v_actor
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;
  v_actor := COALESCE(v_actor, v_email, 'Usuario');

  v_hist_entry := jsonb_build_object(
    'estado_anterior', NULL,
    'estado_nuevo', 'Reactivación solicitada',
    'fecha', NOW(),
    'usuario_id', v_uid,
    'usuario_nombre', v_actor,
    'usuario_email', v_email,
    'comentario', 'Solicitud de reactivación: ' || v_motivo
  );

  IF p_tipo = 'compra' THEN
    v_id_num := p_id::bigint;
    SELECT estado INTO v_estado_actual FROM public.solicitudes_compra WHERE id = v_id_num;
    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de mantenimiento no encontrada.';
    END IF;
    v_estado_norm := lower(trim(v_estado_actual));
    IF v_estado_norm NOT IN ('finalizada', 'finalizado', 'completada', 'completado', 'entregada', 'entregado', 'cancelada', 'cancelado') THEN
      RAISE EXCEPTION 'Solo se puede solicitar reactivación en solicitudes finalizadas o canceladas.';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'solicitudes_compra' AND column_name = 'historial_estados'
    ) INTO v_has_historial;

    IF v_has_historial THEN
      UPDATE public.solicitudes_compra
      SET reactivacion_solicitada = true,
          reactivacion_motivo = v_motivo,
          reactivacion_solicitada_por = v_actor,
          reactivacion_solicitada_at = NOW(),
          historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(
            v_hist_entry || jsonb_build_object('estado_anterior', v_estado_actual)
          ),
          updated_at = NOW()
      WHERE id = v_id_num;
    ELSE
      UPDATE public.solicitudes_compra
      SET reactivacion_solicitada = true,
          reactivacion_motivo = v_motivo,
          reactivacion_solicitada_por = v_actor,
          reactivacion_solicitada_at = NOW(),
          updated_at = NOW()
      WHERE id = v_id_num;
    END IF;

  ELSIF p_tipo = 'combustible' THEN
    v_id_num := p_id::bigint;
    SELECT estado INTO v_estado_actual FROM public.solicitudes_combustible WHERE id = v_id_num;
    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de combustible no encontrada.';
    END IF;
    v_estado_norm := lower(trim(v_estado_actual));
    IF v_estado_norm NOT IN ('finalizada', 'finalizado', 'completada', 'completado', 'entregada', 'entregado', 'cancelada', 'cancelado') THEN
      RAISE EXCEPTION 'Solo se puede solicitar reactivación en solicitudes finalizadas o canceladas.';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'solicitudes_combustible' AND column_name = 'historial_estados'
    ) INTO v_has_historial;

    IF v_has_historial THEN
      UPDATE public.solicitudes_combustible
      SET reactivacion_solicitada = true,
          reactivacion_motivo = v_motivo,
          reactivacion_solicitada_por = v_actor,
          reactivacion_solicitada_at = NOW(),
          historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(
            v_hist_entry || jsonb_build_object('estado_anterior', v_estado_actual)
          ),
          updated_at = NOW()
      WHERE id = v_id_num;
    ELSE
      UPDATE public.solicitudes_combustible
      SET reactivacion_solicitada = true,
          reactivacion_motivo = v_motivo,
          reactivacion_solicitada_por = v_actor,
          reactivacion_solicitada_at = NOW(),
          updated_at = NOW()
      WHERE id = v_id_num;
    END IF;

  ELSE
    -- carnet (el id puede ser BIGINT o UUID según la instalación; comparar como TEXT)
    SELECT estado_solicitud INTO v_estado_actual
    FROM public.solicitudes_carnet
    WHERE id::text = p_id
    LIMIT 1;

    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de carnet no encontrada.';
    END IF;
    v_estado_norm := lower(trim(v_estado_actual));
    IF v_estado_norm NOT IN ('finalizada', 'finalizado', 'completada', 'completado', 'entregada', 'entregado', 'cancelada', 'cancelado') THEN
      RAISE EXCEPTION 'Solo se puede solicitar reactivación en solicitudes finalizadas o canceladas.';
    END IF;

    UPDATE public.solicitudes_carnet
    SET reactivacion_solicitada = true,
        reactivacion_motivo = v_motivo,
        reactivacion_solicitada_por = v_actor,
        reactivacion_solicitada_at = NOW(),
        updated_at = NOW()
    WHERE id::text = p_id;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.solicitar_reactivacion_solicitud(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.solicitar_reactivacion_solicitud(TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. RPC SEGURA: REACTIVAR SOLICITUD CERRADA (VALIDA PERMISO reactivar_solicitudes)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reactivar_solicitud_cerrada(
  p_tipo TEXT,
  p_id TEXT,
  p_nuevo_estado TEXT,
  p_motivo TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor TEXT;
  v_email TEXT := NULLIF(TRIM(COALESCE(auth.jwt() ->> 'email', '')), '');
  v_nuevo_estado TEXT := COALESCE(NULLIF(TRIM(p_nuevo_estado), ''), 'Pendiente');
  v_nuevo_norm TEXT := lower(trim(v_nuevo_estado));
  v_motivo TEXT := NULLIF(TRIM(COALESCE(p_motivo, '')), '');
  v_estado_actual TEXT;
  v_id_num BIGINT;
  v_has_historial BOOLEAN := false;
  v_hist_entry JSONB;
BEGIN
  IF NOT public.user_can_reactivar_solicitudes() THEN
    RAISE EXCEPTION 'No tienes permiso para reactivar o cambiar el estado de solicitudes finalizadas o canceladas.';
  END IF;

  IF p_tipo NOT IN ('compra', 'combustible', 'carnet') THEN
    RAISE EXCEPTION 'Tipo de solicitud no válido: %', p_tipo;
  END IF;

  IF v_nuevo_norm IN ('finalizada', 'finalizado', 'completada', 'completado', 'entregada', 'entregado', 'cancelada', 'cancelado') THEN
    RAISE EXCEPTION 'El nuevo estado debe ser un estado activo (no finalizado ni cancelado).';
  END IF;

  SELECT COALESCE(
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_completo'), ''),
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_usuario'), ''),
    v_email,
    'Administrador'
  )
  INTO v_actor
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;
  v_actor := COALESCE(v_actor, v_email, 'Administrador');

  IF p_tipo = 'compra' THEN
    v_id_num := p_id::bigint;
    SELECT estado INTO v_estado_actual FROM public.solicitudes_compra WHERE id = v_id_num;
    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de mantenimiento no encontrada.';
    END IF;

    v_hist_entry := jsonb_build_object(
      'estado_anterior', v_estado_actual,
      'estado_nuevo', v_nuevo_estado,
      'fecha', NOW(),
      'usuario_id', v_uid,
      'usuario_nombre', v_actor,
      'usuario_email', v_email,
      'comentario', CASE
        WHEN v_motivo IS NOT NULL THEN 'Reactivada desde ' || v_estado_actual || ': ' || v_motivo
        ELSE 'Reactivada desde ' || v_estado_actual
      END
    );

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'solicitudes_compra' AND column_name = 'historial_estados'
    ) INTO v_has_historial;

    IF v_has_historial THEN
      UPDATE public.solicitudes_compra
      SET estado = v_nuevo_estado,
          reactivacion_solicitada = false,
          reactivado_por = v_actor,
          reactivado_at = NOW(),
          historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(v_hist_entry),
          updated_at = NOW()
      WHERE id = v_id_num;
    ELSE
      UPDATE public.solicitudes_compra
      SET estado = v_nuevo_estado,
          reactivacion_solicitada = false,
          reactivado_por = v_actor,
          reactivado_at = NOW(),
          updated_at = NOW()
      WHERE id = v_id_num;
    END IF;

  ELSIF p_tipo = 'combustible' THEN
    v_id_num := p_id::bigint;
    SELECT estado INTO v_estado_actual FROM public.solicitudes_combustible WHERE id = v_id_num;
    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de combustible no encontrada.';
    END IF;

    v_hist_entry := jsonb_build_object(
      'estado_anterior', v_estado_actual,
      'estado_nuevo', v_nuevo_estado,
      'fecha', NOW(),
      'usuario_id', v_uid,
      'usuario_nombre', v_actor,
      'usuario_email', v_email,
      'comentario', CASE
        WHEN v_motivo IS NOT NULL THEN 'Reactivada desde ' || v_estado_actual || ': ' || v_motivo
        ELSE 'Reactivada desde ' || v_estado_actual
      END
    );

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'solicitudes_combustible' AND column_name = 'historial_estados'
    ) INTO v_has_historial;

    IF v_has_historial THEN
      UPDATE public.solicitudes_combustible
      SET estado = v_nuevo_estado,
          reactivacion_solicitada = false,
          reactivado_por = v_actor,
          reactivado_at = NOW(),
          historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(v_hist_entry),
          updated_at = NOW()
      WHERE id = v_id_num;
    ELSE
      UPDATE public.solicitudes_combustible
      SET estado = v_nuevo_estado,
          reactivacion_solicitada = false,
          reactivado_por = v_actor,
          reactivado_at = NOW(),
          updated_at = NOW()
      WHERE id = v_id_num;
    END IF;

  ELSE
    SELECT estado_solicitud INTO v_estado_actual
    FROM public.solicitudes_carnet
    WHERE id::text = p_id
    LIMIT 1;

    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de carnet no encontrada.';
    END IF;

    UPDATE public.solicitudes_carnet
    SET estado_solicitud = v_nuevo_estado,
        reactivacion_solicitada = false,
        reactivado_por = v_actor,
        reactivado_at = NOW(),
        revisado_por = v_actor,
        fecha_revision = NOW(),
        observaciones = CASE
          WHEN v_motivo IS NOT NULL THEN
            TRIM(BOTH E'\n' FROM COALESCE(observaciones, '') || E'\n[Reactivada por ' || v_actor || ']: ' || v_motivo)
          ELSE observaciones
        END,
        updated_at = NOW()
    WHERE id::text = p_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'estado', v_nuevo_estado);
END;
$$;

REVOKE ALL ON FUNCTION public.reactivar_solicitud_cerrada(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reactivar_solicitud_cerrada(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. SEMBRAR PERMISOS EN public.role_permissions (SIN SOBRESCRIBIR EXISTENTES)
--    - solicitar_carnet: hereda view_solicitar_carnet (false para socorrista)
--    - reactivar_solicitudes: ACTIVO SOLO PARA ADMIN POR DEFECTO
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  rec RECORD;
  v_perms JSONB;
  v_role_lower TEXT;
  v_changed BOOLEAN;
BEGIN
  IF to_regclass('public.role_permissions') IS NOT NULL THEN
    FOR rec IN SELECT role, permissions FROM public.role_permissions LOOP
      v_perms := COALESCE(rec.permissions, '{}'::jsonb);
      v_role_lower := lower(COALESCE(rec.role, ''));
      v_changed := false;

      IF NOT (v_perms ? 'solicitar_carnet') THEN
        v_perms := v_perms || jsonb_build_object(
          'solicitar_carnet',
          CASE
            WHEN jsonb_typeof(v_perms -> 'view_solicitar_carnet') = 'boolean'
              THEN (v_perms ->> 'view_solicitar_carnet')::boolean
            WHEN v_role_lower = 'socorrista' THEN false
            ELSE true
          END
        );
        v_changed := true;
      END IF;

      IF NOT (v_perms ? 'reactivar_solicitudes') THEN
        v_perms := v_perms || jsonb_build_object(
          'reactivar_solicitudes',
          v_role_lower IN ('admin', 'superadmin', 'administrador')
        );
        v_changed := true;
      END IF;

      IF v_changed THEN
        UPDATE public.role_permissions
        SET permissions = v_perms
        WHERE role = rec.role;
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
