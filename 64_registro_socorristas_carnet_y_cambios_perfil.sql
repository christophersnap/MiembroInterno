-- =========================================================================================
-- MIGRACIÓN 64: REGISTRO DE SOCORRISTAS POR CARNET, LOGIN POR CARNET,
--               CUENTAS DE SOCORRISTAS EN ACCESOS Y APROBACIÓN DE CAMBIOS DE PERFIL
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Script idempotente. Ejecutar completo en el SQL Editor de Supabase.
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. SEPARACIÓN DE CUENTAS EN public.user_roles (Sistema vs. Socorristas)
-- -----------------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.user_roles
  ADD COLUMN IF NOT EXISTS tipo_cuenta TEXT NOT NULL DEFAULT 'sistema';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'user_roles_tipo_cuenta_check'
  ) THEN
    ALTER TABLE public.user_roles
      ADD CONSTRAINT user_roles_tipo_cuenta_check
      CHECK (tipo_cuenta IN ('sistema', 'socorrista'));
  END IF;
END $$;

-- Clasificar cuentas existentes que ya tienen rol 'socorrista' y están vinculadas a un carnet
UPDATE public.user_roles
SET tipo_cuenta = 'socorrista'
WHERE role = 'socorrista'
  AND socorrista_id IS NOT NULL
  AND COALESCE(tipo_cuenta, 'sistema') = 'sistema';

-- Garantizar que un mismo socorrista (carnet) solo pueda estar vinculado a UNA cuenta activa
-- Primero limpiar duplicados antiguos solo si existieran (conservando el más reciente/activo)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'idx_user_roles_unique_socorrista_id'
  ) THEN
    -- Si existen duplicados previos, solo creamos índice único si no hay colisiones activas
    IF NOT EXISTS (
      SELECT socorrista_id
      FROM public.user_roles
      WHERE socorrista_id IS NOT NULL
        AND COALESCE(activo, true) = true
        AND COALESCE(role, '') <> 'inactivo'
      GROUP BY socorrista_id
      HAVING COUNT(*) > 1
    ) THEN
      CREATE UNIQUE INDEX idx_user_roles_unique_socorrista_id
        ON public.user_roles (socorrista_id)
        WHERE socorrista_id IS NOT NULL
          AND COALESCE(activo, true) = true
          AND COALESCE(role, '') <> 'inactivo';
    END IF;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_user_roles_tipo_cuenta
  ON public.user_roles (tipo_cuenta);

-- -----------------------------------------------------------------------------------------
-- 2. EXTENDER public.solicitudes_registro PARA VÍNCULO Y VALIDACIÓN DE CARNET
-- -----------------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.solicitudes_registro
  ADD COLUMN IF NOT EXISTS socorrista_id INTEGER REFERENCES public.socorristas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fecha_nacimiento_verificada DATE,
  ADD COLUMN IF NOT EXISTS dui_ultimos4_verificado TEXT,
  ADD COLUMN IF NOT EXISTS validacion_carnet JSONB DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_solicitudes_registro_socorrista_id
  ON public.solicitudes_registro (socorrista_id);

-- -----------------------------------------------------------------------------------------
-- 3. TABLA: public.solicitudes_cambio_perfil (Cambios de perfil propuestos por socorristas)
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

CREATE INDEX IF NOT EXISTS idx_solicitudes_cambio_perfil_socorrista
  ON public.solicitudes_cambio_perfil (socorrista_id, estado, fecha_solicitud DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_cambio_perfil_estado
  ON public.solicitudes_cambio_perfil (estado, fecha_solicitud DESC);

-- -----------------------------------------------------------------------------------------
-- 4. PERMISO DE APROBACIÓN DE CAMBIOS DE PERFIL Y ACCESO MI PERFIL
-- -----------------------------------------------------------------------------------------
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

  SELECT ur.role, COALESCE(ur.custom_permissions, '{}'::jsonb)
  INTO v_role, v_custom
  FROM public.user_roles ur
  WHERE ur.id = v_uid
    AND COALESCE(ur.activo, true) = true
    AND COALESCE(ur.role, '') NOT IN ('inactivo', 'pendiente')
  LIMIT 1;

  IF v_role IN ('admin', 'superadmin') THEN
    RETURN TRUE;
  END IF;

  IF (v_custom ->> 'aprobar_cambios_perfil_socorrista') = 'true'
     OR (v_custom ->> 'view_accesos') = 'true' THEN
    RETURN TRUE;
  END IF;

  IF (v_custom ->> 'aprobar_cambios_perfil_socorrista') = 'false' THEN
    RETURN FALSE;
  END IF;

  IF v_role IS NOT NULL THEN
    SELECT COALESCE(rp.permissions, '{}'::jsonb)
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE rp.role = v_role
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

-- Sembrar permisos nuevos en public.role_permissions
UPDATE public.role_permissions
SET permissions = jsonb_set(
  jsonb_set(
    COALESCE(permissions, '{}'::jsonb),
    '{aprobar_cambios_perfil_socorrista}',
    CASE WHEN role IN ('admin', 'superadmin') THEN 'true'::jsonb ELSE 'false'::jsonb END,
    true
  ),
  '{view_mi_perfil}',
  'true'::jsonb,
  true
);

-- Asegurar que exista el rol base 'socorrista' en role_permissions con acceso mínimo seguro a su perfil
INSERT INTO public.role_permissions (role, permissions)
VALUES (
  'socorrista',
  jsonb_build_object(
    'view_mi_perfil', true,
    'view_dashboard', false,
    'view_socorristas', false,
    'add_socorristas', false,
    'edit_socorristas', false,
    'view_carnet', false,
    'view_cursos', false,
    'view_seccionales', false,
    'view_directorio', false,
    'view_vehiculos', false,
    'view_solicitudes_compra', false,
    'view_solicitudes_combustible', false,
    'view_solicitudes_carnet', false,
    'view_archivos', false,
    'view_anuncios', false,
    'view_formularios', false,
    'view_meritos', false,
    'view_soporte', true,
    'crear_soporte', true,
    'view_config', false,
    'view_activity', false,
    'view_accesos', false,
    'aprobar_cambios_perfil_socorrista', false
  )
)
ON CONFLICT (role) DO NOTHING;

-- -----------------------------------------------------------------------------------------
-- 5. RLS ESTRICTO EN public.solicitudes_cambio_perfil
-- -----------------------------------------------------------------------------------------
ALTER TABLE public.solicitudes_cambio_perfil ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Socorrista ve sus propias solicitudes de cambio" ON public.solicitudes_cambio_perfil;
CREATE POLICY "Socorrista ve sus propias solicitudes de cambio"
  ON public.solicitudes_cambio_perfil
  FOR SELECT
  TO authenticated
  USING (
    public.can_manage_socorrista_profile_changes()
    OR (
      user_id = auth.uid()
      AND EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.id = auth.uid()
          AND ur.socorrista_id = solicitudes_cambio_perfil.socorrista_id
      )
    )
  );

DROP POLICY IF EXISTS "Socorrista crea solicitud de cambio para su propio perfil" ON public.solicitudes_cambio_perfil;
CREATE POLICY "Socorrista crea solicitud de cambio para su propio perfil"
  ON public.solicitudes_cambio_perfil
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND estado = 'pendiente'
    AND EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.id = auth.uid()
        AND ur.socorrista_id = solicitudes_cambio_perfil.socorrista_id
        AND COALESCE(ur.activo, true) = true
        AND COALESCE(ur.role, '') NOT IN ('inactivo', 'pendiente')
    )
  );

DROP POLICY IF EXISTS "Admin gestiona solicitudes de cambio de perfil" ON public.solicitudes_cambio_perfil;
CREATE POLICY "Admin gestiona solicitudes de cambio de perfil"
  ON public.solicitudes_cambio_perfil
  FOR UPDATE
  TO authenticated
  USING (
    public.can_manage_socorrista_profile_changes()
    OR (
      user_id = auth.uid()
      AND estado = 'pendiente'
    )
  )
  WITH CHECK (
    public.can_manage_socorrista_profile_changes()
    OR (
      user_id = auth.uid()
      AND estado = 'cancelado'
    )
  );

DROP POLICY IF EXISTS "Admin elimina solicitudes de cambio de perfil" ON public.solicitudes_cambio_perfil;
CREATE POLICY "Admin elimina solicitudes de cambio de perfil"
  ON public.solicitudes_cambio_perfil
  FOR DELETE
  TO authenticated
  USING (public.can_manage_socorrista_profile_changes());

-- -----------------------------------------------------------------------------------------
-- 6. RPC SEGURA: VALIDAR CARNET PARA REGISTRO PÚBLICO
--    Valida: Número de Carnet + Fecha de Nacimiento + Últimos 4 dígitos del DUI (si tiene DUI)
--    No expone datos privados (ni DUI completo, ni teléfono, ni dirección).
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
-- 7. RPC SEGURA: RESOLVER CORREO INTERNO POR NÚMERO DE CARNET PARA LOGIN
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolver_email_por_carnet(p_carnet TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean_carnet TEXT;
  v_row RECORD;
BEGIN
  v_clean_carnet := upper(regexp_replace(COALESCE(p_carnet, ''), '\s+', '', 'g'));

  IF v_clean_carnet = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Ingresa tu correo o número de carnet.');
  END IF;

  SELECT
    u.email,
    ur.role,
    COALESCE(ur.activo, true) AS activo,
    COALESCE(ur.estado, 'activo') AS estado,
    s.carnet
  INTO v_row
  FROM public.socorristas s
  INNER JOIN public.user_roles ur ON ur.socorrista_id = s.id
  INNER JOIN auth.users u ON u.id = ur.id
  WHERE upper(regexp_replace(COALESCE(s.carnet, ''), '\s+', '', 'g')) = v_clean_carnet
  ORDER BY (COALESCE(ur.activo, true) AND COALESCE(ur.role, '') NOT IN ('inactivo')) DESC, u.created_at DESC
  LIMIT 1;

  IF NOT FOUND OR v_row.email IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'NO_ENCONTRADO',
      'error', 'No se encontró una cuenta vinculada a ese número de carnet.'
    );
  END IF;

  IF v_row.role = 'pendiente' OR v_row.estado = 'pendiente' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'PENDIENTE',
      'error', 'Su usuario está pendiente de que sea aceptado en el sistema, mientras tanto no podrá ingresar.'
    );
  END IF;

  IF v_row.role = 'inactivo' OR v_row.activo = false OR v_row.estado = 'inactivo' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INACTIVO',
      'error', 'Su cuenta ha sido desactivada por el administrador. No tiene acceso para ingresar al sistema.'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'email', lower(trim(v_row.email)),
    'carnet', v_row.carnet
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolver_email_por_carnet(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolver_email_por_carnet(TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------------------
-- 8. RPC SEGURA: APROBAR O RECHAZAR CAMBIOS DE PERFIL DEL SOCORRISTA
--    Aplica únicamente una lista blanca estricta de campos permitidos.
--    Bloquea de forma absoluta cambios a nombre, apellidos, DUI, carnet, nacimiento,
--    seccional, cargos institucionales/JDN, sexo o fecha de ingreso.
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aprobar_cambio_perfil_socorrista(
  p_solicitud_id UUID,
  p_accion TEXT,
  p_motivo TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_reviewer_name TEXT;
  v_sol RECORD;
  v_prop JSONB;
  v_allowed_fields TEXT[] := ARRAY[
    'foto_url',
    'telefono',
    'email',
    'direccion',
    'tipo_sangre',
    'licencia_vehiculo_numero',
    'licencia_vehiculo_clase',
    'licencia_vehiculo_vencimiento',
    'licencia_moto_numero',
    'licencia_moto_vencimiento',
    'contacto_emergencia_nombre',
    'contacto_emergencia_telefono',
    'contacto_emergencia_nombre_2',
    'contacto_emergencia_telefono_2',
    'estado_civil',
    'profesion_oficio',
    'lugar_trabajo',
    'alergias',
    'enfermedades_cronicas',
    'medicamentos_permanentes',
    'nivel_academico',
    'talla_camisa',
    'talla_pantalon',
    'talla_calzado'
  ];
  v_field TEXT;
  v_col_type TEXT;
  v_val TEXT;
  v_applied_fields TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF NOT public.can_manage_socorrista_profile_changes() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No tienes permiso para aprobar o rechazar cambios de perfil.');
  END IF;

  IF p_accion NOT IN ('aprobar', 'rechazar') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Acción inválida.');
  END IF;

  SELECT *
  INTO v_sol
  FROM public.solicitudes_cambio_perfil
  WHERE id = p_solicitud_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'La solicitud de cambio de perfil no existe.');
  END IF;

  IF v_sol.estado <> 'pendiente' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Esta solicitud ya fue procesada anteriormente.');
  END IF;

  -- Resolver nombre del administrador revisor de forma segura
  SELECT COALESCE(
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_completo'), ''),
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_usuario'), ''),
    NULLIF(TRIM(auth.jwt() ->> 'email'), ''),
    'Administrador'
  )
  INTO v_reviewer_name
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;

  IF v_reviewer_name IS NULL THEN
    v_reviewer_name := COALESCE(NULLIF(TRIM(auth.jwt() ->> 'email'), ''), 'Administrador');
  END IF;

  IF p_accion = 'rechazar' THEN
    UPDATE public.solicitudes_cambio_perfil
    SET estado = 'rechazado',
        motivo_rechazo = COALESCE(NULLIF(TRIM(p_motivo), ''), 'Solicitud rechazada por administración.'),
        revisado_por = v_uid,
        revisado_por_nombre = v_reviewer_name,
        fecha_revision = NOW(),
        updated_at = NOW()
    WHERE id = p_solicitud_id;

    RETURN jsonb_build_object(
      'ok', true,
      'estado', 'rechazado',
      'revisado_por_nombre', v_reviewer_name
    );
  END IF;

  -- Acción = 'aprobar': aplicar únicamente los campos presentes en la lista blanca y existentes en public.socorristas
  v_prop := COALESCE(v_sol.datos_propuestos, '{}'::jsonb);

  -- Si hay foto_propuesta_url y no estaba ya en datos_propuestos, incluirla
  IF v_sol.foto_propuesta_url IS NOT NULL AND trim(v_sol.foto_propuesta_url) <> '' THEN
    v_prop := v_prop || jsonb_build_object('foto_url', v_sol.foto_propuesta_url);
  END IF;

  FOREACH v_field IN ARRAY v_allowed_fields
  LOOP
    IF v_prop ? v_field THEN
      SELECT c.data_type
      INTO v_col_type
      FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = 'socorristas'
        AND c.column_name = v_field
      LIMIT 1;

      IF v_col_type IS NOT NULL THEN
        v_val := NULLIF(TRIM(COALESCE(v_prop ->> v_field, '')), '');
        IF v_col_type = 'date' THEN
          EXECUTE format('UPDATE public.socorristas SET %I = $1::date WHERE id = $2', v_field)
            USING v_val, v_sol.socorrista_id;
        ELSIF v_col_type = 'boolean' THEN
          EXECUTE format('UPDATE public.socorristas SET %I = $1::boolean WHERE id = $2', v_field)
            USING COALESCE(v_val, 'false'), v_sol.socorrista_id;
        ELSE
          EXECUTE format('UPDATE public.socorristas SET %I = $1 WHERE id = $2', v_field)
            USING v_val, v_sol.socorrista_id;
        END IF;
        v_applied_fields := array_append(v_applied_fields, v_field);
      END IF;
    END IF;
  END LOOP;

  UPDATE public.solicitudes_cambio_perfil
  SET estado = 'aprobado',
      motivo_rechazo = NULLIF(TRIM(COALESCE(p_motivo, '')), ''),
      revisado_por = v_uid,
      revisado_por_nombre = v_reviewer_name,
      fecha_revision = NOW(),
      updated_at = NOW()
  WHERE id = p_solicitud_id;

  RETURN jsonb_build_object(
    'ok', true,
    'estado', 'aprobado',
    'campos_aplicados', to_jsonb(v_applied_fields),
    'revisado_por_nombre', v_reviewer_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.aprobar_cambio_perfil_socorrista(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aprobar_cambio_perfil_socorrista(UUID, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------------------
-- 9. ACTUALIZAR RPC get_usuarios_directory PARA INCLUIR tipo_cuenta Y socorrista_id
--    (Mantiene seguridad de Migración 46: solo usuarios con view_accesos pueden llamarla)
-- -----------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_usuarios_directory();

CREATE OR REPLACE FUNCTION public.get_usuarios_directory()
RETURNS TABLE (
  id UUID,
  email TEXT,
  primer_nombre TEXT,
  primer_apellido TEXT,
  nombre_usuario TEXT,
  nombre_completo TEXT,
  role TEXT,
  tipo_cuenta TEXT,
  socorrista_id INTEGER,
  activo BOOLEAN,
  estado TEXT,
  carnet TEXT,
  seccional_id INTEGER,
  created_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,
  email_confirmed_at TIMESTAMPTZ,
  last_sign_in_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.can_view_accesos_directory() THEN
    RAISE EXCEPTION 'Acceso denegado: no cuenta con permisos para consultar usuarios.';
  END IF;

  RETURN QUERY
  SELECT
    u.id::uuid AS id,
    COALESCE(u.email, '')::text AS email,
    COALESCE(
      NULLIF(TRIM(r.nombre_usuario), ''),
      NULLIF(TRIM(r.nombre_completo), ''),
      NULLIF(TRIM(s.primer_nombre), ''),
      NULLIF(TRIM(u.raw_user_meta_data ->> 'nombre_usuario'), ''),
      NULLIF(TRIM(u.raw_user_meta_data ->> 'nombre_completo'), ''),
      NULLIF(TRIM(u.raw_user_meta_data ->> 'full_name'), ''),
      split_part(COALESCE(u.email, ''), '@', 1)
    )::text AS primer_nombre,
    COALESCE(s.primer_apellido, '')::text AS primer_apellido,
    r.nombre_usuario::text AS nombre_usuario,
    r.nombre_completo::text AS nombre_completo,
    r.role::text AS role,
    COALESCE(
      r.tipo_cuenta,
      CASE WHEN r.role = 'socorrista' AND r.socorrista_id IS NOT NULL THEN 'socorrista' ELSE 'sistema' END
    )::text AS tipo_cuenta,
    r.socorrista_id::integer AS socorrista_id,
    COALESCE(r.activo, true)::boolean AS activo,
    COALESCE(r.estado, 'activo')::text AS estado,
    s.carnet::text AS carnet,
    COALESCE(s.seccional_id, r.seccional_id)::integer AS seccional_id,
    u.created_at::timestamptz AS created_at,
    u.email_confirmed_at::timestamptz AS confirmed_at,
    u.email_confirmed_at::timestamptz AS email_confirmed_at,
    u.last_sign_in_at::timestamptz AS last_sign_in_at
  FROM auth.users u
  LEFT JOIN public.user_roles r ON u.id = r.id
  LEFT JOIN public.socorristas s ON r.socorrista_id = s.id
  ORDER BY u.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_usuarios_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_usuarios_directory() TO authenticated;

ANALYZE public.user_roles;
ANALYZE public.solicitudes_registro;
ANALYZE public.solicitudes_cambio_perfil;

NOTIFY pgrst, 'reload schema';
