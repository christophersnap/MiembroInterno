-- ============================================================================
-- MIGRACIÓN 80: Socorristas Extranjeros (Nacionalidad, Residencia y Pasaporte),
--               Verificación de Registro Multidocumento, Alcance "Por Usuario"
--               en Solicitudes de Carnet e Índice por Fecha de Evento en Méritos
-- Fecha: 2026-12-18
-- 100% Idempotente y segura para re-ejecución
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. COLUMNAS DE NACIONALIDAD Y DOCUMENTO EN public.socorristas
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.socorristas
  ADD COLUMN IF NOT EXISTS nacionalidad TEXT DEFAULT 'El Salvador',
  ADD COLUMN IF NOT EXISTS tipo_documento TEXT DEFAULT 'DUI',
  ADD COLUMN IF NOT EXISTS numero_residencia TEXT,
  ADD COLUMN IF NOT EXISTS numero_pasaporte TEXT;

-- Asegurar valor por defecto 'El Salvador' incluso si la columna ya existía previamente
ALTER TABLE IF EXISTS public.socorristas
  ALTER COLUMN nacionalidad SET DEFAULT 'El Salvador',
  ALTER COLUMN tipo_documento SET DEFAULT 'DUI';

-- Asignar 'El Salvador' en nacionalidad a todos los socorristas registrados en la tabla public.socorristas
UPDATE public.socorristas
SET nacionalidad = 'El Salvador'
WHERE nacionalidad IS DISTINCT FROM 'El Salvador';

-- Completar tipo_documento en los socorristas existentes según su DUI registrado
UPDATE public.socorristas
SET tipo_documento = CASE
  WHEN lower(btrim(COALESCE(dui, ''))) IN ('menor de edad', 'sin documento', 'n/a', '')
    THEN 'Menor sin documento'
  ELSE 'DUI'
END
WHERE tipo_documento IS NULL OR btrim(tipo_documento) = '';

-- Índices de consulta para documentos de residencia y pasaporte (no únicos para evitar bloqueos por registros vacíos)
CREATE INDEX IF NOT EXISTS idx_socorristas_numero_residencia
  ON public.socorristas (upper(btrim(numero_residencia)))
  WHERE numero_residencia IS NOT NULL AND btrim(numero_residencia) <> '';

CREATE INDEX IF NOT EXISTS idx_socorristas_numero_pasaporte
  ON public.socorristas (upper(btrim(numero_pasaporte)))
  WHERE numero_pasaporte IS NOT NULL AND btrim(numero_pasaporte) <> '';

-- ----------------------------------------------------------------------------
-- 2. RPC SEGURA: CONSULTAR TIPO DE DOCUMENTO POR CARNET (SIN EXPONER PII)
--    Usada en /registro para mostrar automáticamente si el elemento debe
--    verificar los últimos 4 caracteres de su DUI, Carnet de Residencia,
--    Pasaporte o Carnet de Minoridad.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consultar_tipo_documento_por_carnet(
  p_carnet TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_carnet TEXT;
  v_soc RECORD;
  v_nac_norm TEXT;
  v_es_extranjero BOOLEAN := FALSE;
  v_tipo_doc TEXT := 'DUI';
  v_etiqueta TEXT := 'DUI';
  v_doc_alnum TEXT := '';
  v_res_alnum TEXT := '';
  v_pas_alnum TEXT := '';
  v_dui_alnum TEXT := '';
  v_tiene_doc BOOLEAN := FALSE;
BEGIN
  v_clean_carnet := upper(regexp_replace(COALESCE(p_carnet, ''), '\s+', '', 'g'));

  IF v_clean_carnet = '' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'encontrado', false,
      'tiene_documento', false,
      'tipo_documento', 'DUI',
      'etiqueta_documento', 'DUI',
      'es_extranjero', false
    );
  END IF;

  SELECT
    s.id,
    s.dui,
    s.nacionalidad,
    s.tipo_documento,
    s.numero_residencia,
    s.numero_pasaporte
  INTO v_soc
  FROM public.socorristas s
  WHERE upper(regexp_replace(COALESCE(s.carnet, ''), '\s+', '', 'g')) = v_clean_carnet
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'encontrado', false,
      'tiene_documento', false,
      'tipo_documento', 'DUI',
      'etiqueta_documento', 'DUI',
      'es_extranjero', false
    );
  END IF;

  v_nac_norm := lower(btrim(COALESCE(v_soc.nacionalidad, 'el salvador')));
  v_es_extranjero := (
    v_nac_norm NOT IN ('', 'el salvador', 'salvadoreño', 'salvadoreña', 'salvadoreno', 'salvadorena', 'sv', 'slv')
    OR COALESCE(v_soc.tipo_documento, '') IN ('Carnet de Residencia', 'Pasaporte')
    OR NULLIF(btrim(COALESCE(v_soc.numero_residencia, '')), '') IS NOT NULL
    OR NULLIF(btrim(COALESCE(v_soc.numero_pasaporte, '')), '') IS NOT NULL
  );

  v_res_alnum := upper(regexp_replace(COALESCE(v_soc.numero_residencia, ''), '[^A-Za-z0-9]', '', 'g'));
  v_pas_alnum := upper(regexp_replace(COALESCE(v_soc.numero_pasaporte, ''), '[^A-Za-z0-9]', '', 'g'));
  v_dui_alnum := CASE
    WHEN lower(btrim(COALESCE(v_soc.dui, ''))) IN ('menor de edad', 'sin documento', 'n/a') THEN ''
    ELSE upper(regexp_replace(COALESCE(v_soc.dui, ''), '[^A-Za-z0-9]', '', 'g'))
  END;

  IF v_es_extranjero THEN
    IF COALESCE(v_soc.tipo_documento, '') = 'Pasaporte' AND (length(v_pas_alnum) >= 4 OR length(v_dui_alnum) >= 4) THEN
      v_tipo_doc := 'Pasaporte';
      v_etiqueta := 'Pasaporte';
      v_doc_alnum := COALESCE(NULLIF(v_pas_alnum, ''), v_dui_alnum);
    ELSIF COALESCE(v_soc.tipo_documento, '') = 'Carnet de Residencia' AND (length(v_res_alnum) >= 4 OR length(v_dui_alnum) >= 4) THEN
      v_tipo_doc := 'Carnet de Residencia';
      v_etiqueta := 'Carnet de Residencia';
      v_doc_alnum := COALESCE(NULLIF(v_res_alnum, ''), v_dui_alnum);
    ELSIF length(v_res_alnum) >= 4 THEN
      v_tipo_doc := 'Carnet de Residencia';
      v_etiqueta := 'Carnet de Residencia';
      v_doc_alnum := v_res_alnum;
    ELSIF length(v_pas_alnum) >= 4 THEN
      v_tipo_doc := 'Pasaporte';
      v_etiqueta := 'Pasaporte';
      v_doc_alnum := v_pas_alnum;
    ELSIF length(v_dui_alnum) >= 4 THEN
      v_tipo_doc := COALESCE(NULLIF(btrim(v_soc.tipo_documento), ''), 'Carnet de Residencia');
      v_etiqueta := v_tipo_doc;
      v_doc_alnum := v_dui_alnum;
    ELSE
      v_tipo_doc := 'Menor sin documento';
      v_etiqueta := 'Documento de identificación';
      v_doc_alnum := '';
    END IF;
  ELSE
    IF COALESCE(v_soc.tipo_documento, '') = 'Carnet de Minoridad' AND length(v_dui_alnum) >= 4 THEN
      v_tipo_doc := 'Carnet de Minoridad';
      v_etiqueta := 'Carnet de Minoridad';
      v_doc_alnum := v_dui_alnum;
    ELSIF length(v_dui_alnum) >= 4 THEN
      v_tipo_doc := 'DUI';
      v_etiqueta := 'DUI';
      v_doc_alnum := v_dui_alnum;
    ELSE
      v_tipo_doc := 'Menor sin documento';
      v_etiqueta := 'DUI';
      v_doc_alnum := '';
    END IF;
  END IF;

  v_tiene_doc := length(v_doc_alnum) >= 4;

  RETURN jsonb_build_object(
    'ok', true,
    'encontrado', true,
    'tiene_documento', v_tiene_doc,
    'tipo_documento', v_tipo_doc,
    'etiqueta_documento', v_etiqueta,
    'es_extranjero', v_es_extranjero
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consultar_tipo_documento_por_carnet(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consultar_tipo_documento_por_carnet(TEXT) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. ACTUALIZAR RPC `validar_carnet_para_registro`
--    Mantiene todas las validaciones de Migración 71 (estado Activo, cuenta
--    existente, solicitud pendiente, fecha de nacimiento) y añade soporte
--    alfanumérico para Carnet de Residencia, Pasaporte y Carnet de Minoridad.
-- ----------------------------------------------------------------------------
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
  v_clean_doc4 TEXT;
  v_soc RECORD;
  v_nac_norm TEXT;
  v_es_extranjero BOOLEAN := FALSE;
  v_tipo_doc TEXT := 'DUI';
  v_etiqueta TEXT := 'DUI';
  v_dui_alnum TEXT := '';
  v_res_alnum TEXT := '';
  v_pas_alnum TEXT := '';
  v_tiene_doc BOOLEAN := FALSE;
  v_match_doc BOOLEAN := FALSE;
  v_already_account BOOLEAN := FALSE;
  v_already_pending BOOLEAN := FALSE;
  v_iniciales TEXT;
  v_estado_norm TEXT;
BEGIN
  v_clean_carnet := upper(regexp_replace(COALESCE(p_carnet, ''), '\s+', '', 'g'));
  v_clean_doc4 := upper(regexp_replace(COALESCE(p_dui_ultimos4, ''), '[^A-Za-z0-9]', '', 'g'));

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
    s.nacionalidad,
    s.tipo_documento,
    s.numero_residencia,
    s.numero_pasaporte,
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

  -- Determinar nacionalidad y tipo de documento oficial del socorrista
  v_nac_norm := lower(btrim(COALESCE(v_soc.nacionalidad, 'el salvador')));
  v_es_extranjero := (
    v_nac_norm NOT IN ('', 'el salvador', 'salvadoreño', 'salvadoreña', 'salvadoreno', 'salvadorena', 'sv', 'slv')
    OR COALESCE(v_soc.tipo_documento, '') IN ('Carnet de Residencia', 'Pasaporte')
    OR NULLIF(btrim(COALESCE(v_soc.numero_residencia, '')), '') IS NOT NULL
    OR NULLIF(btrim(COALESCE(v_soc.numero_pasaporte, '')), '') IS NOT NULL
  );

  v_res_alnum := upper(regexp_replace(COALESCE(v_soc.numero_residencia, ''), '[^A-Za-z0-9]', '', 'g'));
  v_pas_alnum := upper(regexp_replace(COALESCE(v_soc.numero_pasaporte, ''), '[^A-Za-z0-9]', '', 'g'));
  v_dui_alnum := CASE
    WHEN lower(btrim(COALESCE(v_soc.dui, ''))) IN ('menor de edad', 'sin documento', 'n/a') THEN ''
    ELSE upper(regexp_replace(COALESCE(v_soc.dui, ''), '[^A-Za-z0-9]', '', 'g'))
  END;

  IF v_es_extranjero THEN
    IF COALESCE(v_soc.tipo_documento, '') = 'Pasaporte' AND (length(v_pas_alnum) >= 4 OR length(v_dui_alnum) >= 4) THEN
      v_tipo_doc := 'Pasaporte';
      v_etiqueta := 'Pasaporte';
    ELSIF COALESCE(v_soc.tipo_documento, '') = 'Carnet de Residencia' AND (length(v_res_alnum) >= 4 OR length(v_dui_alnum) >= 4) THEN
      v_tipo_doc := 'Carnet de Residencia';
      v_etiqueta := 'Carnet de Residencia';
    ELSIF length(v_res_alnum) >= 4 THEN
      v_tipo_doc := 'Carnet de Residencia';
      v_etiqueta := 'Carnet de Residencia';
    ELSIF length(v_pas_alnum) >= 4 THEN
      v_tipo_doc := 'Pasaporte';
      v_etiqueta := 'Pasaporte';
    ELSIF length(v_dui_alnum) >= 4 THEN
      v_tipo_doc := COALESCE(NULLIF(btrim(v_soc.tipo_documento), ''), 'Carnet de Residencia');
      v_etiqueta := v_tipo_doc;
    ELSE
      v_tipo_doc := 'Menor sin documento';
      v_etiqueta := 'Documento de identificación';
    END IF;
  ELSE
    IF COALESCE(v_soc.tipo_documento, '') = 'Carnet de Minoridad' AND length(v_dui_alnum) >= 4 THEN
      v_tipo_doc := 'Carnet de Minoridad';
      v_etiqueta := 'Carnet de Minoridad';
    ELSIF length(v_dui_alnum) >= 4 THEN
      v_tipo_doc := 'DUI';
      v_etiqueta := 'DUI';
    ELSE
      v_tipo_doc := 'Menor sin documento';
      v_etiqueta := 'DUI';
    END IF;
  END IF;

  v_tiene_doc := (
    length(v_res_alnum) >= 4
    OR length(v_pas_alnum) >= 4
    OR length(v_dui_alnum) >= 4
  );

  -- Verificar fecha de nacimiento
  IF v_soc.fecha_nacimiento IS NULL OR v_soc.fecha_nacimiento::date <> p_fecha_nacimiento THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'DATOS_NO_COINCIDEN',
      'tiene_dui', v_tiene_doc,
      'tipo_documento', v_tipo_doc,
      'etiqueta_documento', v_etiqueta,
      'es_extranjero', v_es_extranjero,
      'error', 'Los datos ingresados no coinciden con el registro oficial del carnet. Verifica tu fecha de nacimiento y los últimos 4 caracteres de tu ' || v_etiqueta || '.'
    );
  END IF;

  -- Verificar últimos 4 caracteres del documento si el expediente posee documento registrado
  IF v_tiene_doc THEN
    IF length(v_clean_doc4) <> 4 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', CASE WHEN v_es_extranjero THEN 'DOCUMENTO_REQUERIDO' ELSE 'DUI_REQUERIDO' END,
        'tiene_dui', true,
        'tipo_documento', v_tipo_doc,
        'etiqueta_documento', v_etiqueta,
        'es_extranjero', v_es_extranjero,
        'error', 'Este carnet tiene ' || v_etiqueta || ' registrado. Ingresa los últimos 4 caracteres de tu ' || v_etiqueta || ' para confirmar tu identidad.'
      );
    END IF;

    v_match_doc := (
      (length(v_res_alnum) >= 4 AND right(v_res_alnum, 4) = v_clean_doc4)
      OR (length(v_pas_alnum) >= 4 AND right(v_pas_alnum, 4) = v_clean_doc4)
      OR (length(v_dui_alnum) >= 4 AND right(v_dui_alnum, 4) = v_clean_doc4)
    );

    IF NOT v_match_doc THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'DATOS_NO_COINCIDEN',
        'tiene_dui', true,
        'tipo_documento', v_tipo_doc,
        'etiqueta_documento', v_etiqueta,
        'es_extranjero', v_es_extranjero,
        'error', 'Los datos ingresados no coinciden con el registro oficial del carnet. Verifica tu fecha de nacimiento y los últimos 4 caracteres de tu ' || v_etiqueta || '.'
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
  v_estado_norm := lower(btrim(COALESCE(v_soc.estado, 'activo')));
  IF v_estado_norm <> 'activo' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'ELEMENTO_INACTIVO',
      'estado_socorrista', COALESCE(NULLIF(btrim(v_soc.estado), ''), 'Inactivo'),
      'seccional_nombre', COALESCE(v_soc.seccional_nombre, 'Cruz Verde Salvadoreña'),
      'error', 'Tu expediente se encuentra en estado ' || COALESCE(NULLIF(btrim(v_soc.estado), ''), 'Inactivo') || '. Solicita a tu Director cambiar el estado del elemento a miembro Activo para poder registrar tu cuenta y acceder al sistema.'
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
  v_iniciales := btrim(
    COALESCE(left(btrim(v_soc.primer_nombre), 1) || '.', '') || ' ' ||
    COALESCE(left(btrim(v_soc.primer_apellido), 1) || '.', '')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'socorrista_id', v_soc.id,
    'carnet', v_soc.carnet,
    'iniciales', v_iniciales,
    'seccional_id', v_soc.seccional_id,
    'seccional_nombre', COALESCE(v_soc.seccional_nombre, 'Cruz Verde Salvadoreña'),
    'tiene_dui', v_tiene_doc,
    'tipo_documento', v_tipo_doc,
    'etiqueta_documento', v_etiqueta,
    'es_extranjero', v_es_extranjero,
    'estado_socorrista', COALESCE(v_soc.estado, 'Activo')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validar_carnet_para_registro(TEXT, DATE, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validar_carnet_para_registro(TEXT, DATE, TEXT) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. SEMBRAR ALCANCE POR DEFECTO DE SOLICITUDES DE CARNET EN role_permissions
--    - admin / superadmin / administrador -> 'global'
--    - socorrista -> 'usuario' (solo ve sus propias solicitudes de carnet)
--    - director / instructor / otros -> 'seccional' (ve las de su seccional)
--    No sobrescribe si ya fue configurado manualmente.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  rec RECORD;
  v_perms JSONB;
  v_role_lower TEXT;
BEGIN
  IF to_regclass('public.role_permissions') IS NOT NULL THEN
    FOR rec IN SELECT role, permissions FROM public.role_permissions LOOP
      v_perms := COALESCE(rec.permissions, '{}'::jsonb);
      v_role_lower := lower(COALESCE(rec.role, ''));

      IF NOT (v_perms ? 'alcance_solicitudes_carnet') THEN
        v_perms := v_perms || jsonb_build_object(
          'alcance_solicitudes_carnet',
          CASE
            WHEN v_role_lower IN ('admin', 'superadmin', 'administrador') THEN 'global'
            WHEN v_role_lower = 'socorrista' THEN 'usuario'
            ELSE 'seccional'
          END
        );

        UPDATE public.role_permissions
        SET permissions = v_perms
        WHERE role = rec.role;
      END IF;
    END LOOP;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. ÍNDICE PARA ORDENAMIENTO RÁPIDO DE MÉRITOS POR FECHA DE ACONTECIMIENTO
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.meritos') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'meritos'
        AND column_name = 'fecha_evento'
    ) THEN
      CREATE INDEX IF NOT EXISTS idx_meritos_fecha_evento_desc
        ON public.meritos (fecha_evento DESC NULLS LAST, created_at DESC);
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
