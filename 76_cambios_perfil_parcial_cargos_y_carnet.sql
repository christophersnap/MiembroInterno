-- ============================================================================
-- MIGRACIÓN 76: Aprobación Individual por Campo en Solicitudes de Cambio de Perfil,
--               Solicitud de Cambio de Cargo Institucional y Especialidades,
--               y Validación / Actualización de Rango Oficial en Solicitud de Carnet
-- Cruz Verde Salvadoreña - Sistema Institucional
-- Fecha: 2026-12-14
-- 100% Idempotente y segura para re-ejecución en Supabase SQL Editor
-- ============================================================================

-- 1. Asegurar columna especialidades en public.socorristas
ALTER TABLE IF EXISTS public.socorristas
  ADD COLUMN IF NOT EXISTS especialidades TEXT[] DEFAULT '{}'::TEXT[];

-- 2. Extender public.solicitudes_cambio_perfil para decisiones por campo individual
ALTER TABLE IF EXISTS public.solicitudes_cambio_perfil
  ADD COLUMN IF NOT EXISTS campos_aprobados TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS campos_rechazados TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS decisiones_campos JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. Actualizar restricción CHECK de estado en public.solicitudes_cambio_perfil para admitir 'parcial'
DO $$
DECLARE
  v_con RECORD;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'solicitudes_cambio_perfil'
  ) THEN
    FOR v_con IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'solicitudes_cambio_perfil'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%estado%'
    LOOP
      EXECUTE format('ALTER TABLE public.solicitudes_cambio_perfil DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.solicitudes_cambio_perfil
      ADD CONSTRAINT solicitudes_cambio_perfil_estado_check
      CHECK (estado IN ('pendiente', 'aprobado', 'parcial', 'rechazado', 'cancelado'));
  END IF;
END $$;

-- 4. RPC SEGURA: Aprobar o rechazar campos individuales, un subconjunto o toda la solicitud
--    Soporta cargo_institucional, especialidades (TEXT[] / JSONB / TEXT), y foto_url con override editado
CREATE OR REPLACE FUNCTION public.resolver_campos_cambio_perfil_socorrista(
  p_solicitud_id UUID,
  p_accion TEXT,
  p_campos TEXT[] DEFAULT NULL,
  p_motivo TEXT DEFAULT NULL,
  p_foto_url_override TEXT DEFAULT NULL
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
    'cargo_institucional',
    'especialidades',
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
  v_all_fields TEXT[] := ARRAY[]::TEXT[];
  v_target_fields TEXT[] := ARRAY[]::TEXT[];
  v_aprobados TEXT[] := ARRAY[]::TEXT[];
  v_rechazados TEXT[] := ARRAY[]::TEXT[];
  v_decisiones JSONB := '{}'::jsonb;
  v_field TEXT;
  v_col_type TEXT;
  v_udt_name TEXT;
  v_val TEXT;
  v_esp_json JSONB;
  v_esp_arr TEXT[];
  v_applied_fields TEXT[] := ARRAY[]::TEXT[];
  v_rejected_now TEXT[] := ARRAY[]::TEXT[];
  v_pending_remaining INTEGER := 0;
  v_next_estado TEXT := 'pendiente';
  v_clean_motivo TEXT := NULLIF(TRIM(COALESCE(p_motivo, '')), '');
  v_clean_foto_override TEXT := NULLIF(TRIM(COALESCE(p_foto_url_override, '')), '');
  v_final_foto_url TEXT;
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
    RETURN jsonb_build_object('ok', false, 'error', 'Esta solicitud ya fue finalizada anteriormente.');
  END IF;

  -- Resolver nombre del revisor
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

  v_prop := COALESCE(v_sol.datos_propuestos, '{}'::jsonb);
  v_final_foto_url := COALESCE(v_clean_foto_override, NULLIF(TRIM(COALESCE(v_sol.foto_propuesta_url, '')), ''));

  IF v_final_foto_url IS NOT NULL THEN
    v_prop := v_prop || jsonb_build_object('foto_url', v_final_foto_url);
  END IF;

  -- Construir universo de campos de la solicitud (sin duplicados)
  SELECT COALESCE(array_agg(DISTINCT f), ARRAY[]::TEXT[])
  INTO v_all_fields
  FROM unnest(
    COALESCE(v_sol.campos_modificados, ARRAY[]::TEXT[])
    || CASE WHEN v_final_foto_url IS NOT NULL THEN ARRAY['foto_url']::TEXT[] ELSE ARRAY[]::TEXT[] END
  ) AS f
  WHERE NULLIF(TRIM(f), '') IS NOT NULL;

  v_aprobados := COALESCE(v_sol.campos_aprobados, ARRAY[]::TEXT[]);
  v_rechazados := COALESCE(v_sol.campos_rechazados, ARRAY[]::TEXT[]);
  v_decisiones := COALESCE(v_sol.decisiones_campos, '{}'::jsonb);

  -- Determinar campos objetivo (solo pendientes)
  IF p_campos IS NULL OR COALESCE(array_length(p_campos, 1), 0) = 0 THEN
    SELECT COALESCE(array_agg(f), ARRAY[]::TEXT[])
    INTO v_target_fields
    FROM unnest(v_all_fields) AS f
    WHERE NOT (f = ANY(v_aprobados))
      AND NOT (f = ANY(v_rechazados));
  ELSE
    SELECT COALESCE(array_agg(DISTINCT f), ARRAY[]::TEXT[])
    INTO v_target_fields
    FROM unnest(p_campos) AS f
    WHERE f = ANY(v_all_fields)
      AND NOT (f = ANY(v_aprobados))
      AND NOT (f = ANY(v_rechazados));
  END IF;

  IF COALESCE(array_length(v_target_fields, 1), 0) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Los campos indicados ya fueron procesados anteriormente.');
  END IF;

  IF p_accion = 'rechazar' THEN
    FOREACH v_field IN ARRAY v_target_fields
    LOOP
      IF NOT (v_field = ANY(v_rechazados)) THEN
        v_rechazados := array_append(v_rechazados, v_field);
      END IF;
      v_rejected_now := array_append(v_rejected_now, v_field);
      v_decisiones := v_decisiones || jsonb_build_object(
        v_field,
        jsonb_build_object(
          'estado', 'rechazado',
          'motivo', COALESCE(v_clean_motivo, 'Campo rechazado por administración.'),
          'revisado_por', v_uid,
          'revisado_por_nombre', v_reviewer_name,
          'fecha', NOW()
        )
      );
    END LOOP;
  ELSE
    -- Acción = 'aprobar': aplicar cada campo objetivo permitido a public.socorristas
    FOREACH v_field IN ARRAY v_target_fields
    LOOP
      IF v_field = ANY(v_allowed_fields) AND (v_prop ? v_field) THEN
        SELECT c.data_type, c.udt_name
        INTO v_col_type, v_udt_name
        FROM information_schema.columns c
        WHERE c.table_schema = 'public'
          AND c.table_name = 'socorristas'
          AND c.column_name = v_field
        LIMIT 1;

        IF v_col_type IS NOT NULL THEN
          IF v_field = 'especialidades' THEN
            v_esp_json := v_prop -> 'especialidades';
            v_esp_arr := ARRAY[]::TEXT[];

            IF v_esp_json IS NOT NULL AND jsonb_typeof(v_esp_json) = 'array' THEN
              SELECT COALESCE(array_agg(TRIM(val)), ARRAY[]::TEXT[])
              INTO v_esp_arr
              FROM jsonb_array_elements_text(v_esp_json) AS val
              WHERE NULLIF(TRIM(val), '') IS NOT NULL;
            ELSIF v_esp_json IS NOT NULL AND jsonb_typeof(v_esp_json) = 'string' THEN
              SELECT COALESCE(array_agg(TRIM(val)), ARRAY[]::TEXT[])
              INTO v_esp_arr
              FROM regexp_split_to_table(COALESCE(v_prop ->> 'especialidades', ''), '[,|]+') AS val
              WHERE NULLIF(TRIM(val), '') IS NOT NULL;
            END IF;

            IF v_col_type = 'ARRAY' OR v_udt_name = '_text' THEN
              EXECUTE format('UPDATE public.socorristas SET %I = $1 WHERE id = $2', v_field)
                USING v_esp_arr, v_sol.socorrista_id;
            ELSIF v_col_type = 'jsonb' THEN
              EXECUTE format('UPDATE public.socorristas SET %I = $1::jsonb WHERE id = $2', v_field)
                USING to_jsonb(v_esp_arr), v_sol.socorrista_id;
            ELSE
              EXECUTE format('UPDATE public.socorristas SET %I = $1 WHERE id = $2', v_field)
                USING to_jsonb(v_esp_arr)::text, v_sol.socorrista_id;
            END IF;
          ELSE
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
          END IF;

          v_applied_fields := array_append(v_applied_fields, v_field);
        END IF;
      END IF;

      IF NOT (v_field = ANY(v_aprobados)) THEN
        v_aprobados := array_append(v_aprobados, v_field);
      END IF;
      v_decisiones := v_decisiones || jsonb_build_object(
        v_field,
        jsonb_build_object(
          'estado', 'aprobado',
          'motivo', NULL,
          'revisado_por', v_uid,
          'revisado_por_nombre', v_reviewer_name,
          'fecha', NOW()
        )
      );
    END LOOP;
  END IF;

  -- Evaluar cuántos campos quedan pendientes en la solicitud
  SELECT COUNT(*)
  INTO v_pending_remaining
  FROM unnest(v_all_fields) AS f
  WHERE NOT (f = ANY(v_aprobados))
    AND NOT (f = ANY(v_rechazados));

  IF v_pending_remaining > 0 THEN
    v_next_estado := 'pendiente';
  ELSIF COALESCE(array_length(v_aprobados, 1), 0) > 0 AND COALESCE(array_length(v_rechazados, 1), 0) > 0 THEN
    v_next_estado := 'parcial';
  ELSIF COALESCE(array_length(v_aprobados, 1), 0) > 0 THEN
    v_next_estado := 'aprobado';
  ELSE
    v_next_estado := 'rechazado';
  END IF;

  UPDATE public.solicitudes_cambio_perfil
  SET estado = v_next_estado,
      campos_aprobados = v_aprobados,
      campos_rechazados = v_rechazados,
      decisiones_campos = v_decisiones,
      datos_propuestos = CASE
        WHEN v_clean_foto_override IS NOT NULL AND ('foto_url' = ANY(v_target_fields))
          THEN COALESCE(datos_propuestos, '{}'::jsonb) || jsonb_build_object('foto_url', v_clean_foto_override)
        ELSE datos_propuestos
      END,
      foto_propuesta_url = CASE
        WHEN v_clean_foto_override IS NOT NULL AND ('foto_url' = ANY(v_target_fields))
          THEN v_clean_foto_override
        ELSE foto_propuesta_url
      END,
      motivo_rechazo = CASE
        WHEN p_accion = 'rechazar' AND v_clean_motivo IS NOT NULL THEN v_clean_motivo
        WHEN v_next_estado = 'rechazado' THEN COALESCE(v_clean_motivo, motivo_rechazo, 'Solicitud rechazada por administración.')
        ELSE motivo_rechazo
      END,
      revisado_por = v_uid,
      revisado_por_nombre = v_reviewer_name,
      fecha_revision = NOW(),
      updated_at = NOW()
  WHERE id = p_solicitud_id;

  RETURN jsonb_build_object(
    'ok', true,
    'estado', v_next_estado,
    'pendientes_restantes', v_pending_remaining,
    'campos_aplicados', to_jsonb(v_applied_fields),
    'campos_rechazados_ahora', to_jsonb(v_rejected_now),
    'campos_aprobados', to_jsonb(v_aprobados),
    'campos_rechazados', to_jsonb(v_rechazados),
    'revisado_por_nombre', v_reviewer_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolver_campos_cambio_perfil_socorrista(UUID, TEXT, TEXT[], TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolver_campos_cambio_perfil_socorrista(UUID, TEXT, TEXT[], TEXT, TEXT) TO authenticated;

-- 5. Mantener compatibilidad total de aprobar_cambio_perfil_socorrista delegando al nuevo resolver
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
BEGIN
  RETURN public.resolver_campos_cambio_perfil_socorrista(
    p_solicitud_id,
    p_accion,
    NULL,
    p_motivo,
    NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.aprobar_cambio_perfil_socorrista(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aprobar_cambio_perfil_socorrista(UUID, TEXT, TEXT) TO authenticated;

-- 6. RPC SEGURA: Validar y actualizar cargo_institucional oficial al solicitar Carnet
--    Valida que el elemento esté Activo, que su carnet coincida, que el rango pertenezca al
--    catálogo oficial de rangos y que los menores de edad (< 18 años o DUI "Menor de edad")
--    únicamente puedan recibir "Aspirante a Socorrista".
CREATE OR REPLACE FUNCTION public.actualizar_cargo_socorrista_carnet(
  p_socorrista_id INTEGER,
  p_carnet TEXT,
  p_cargo_institucional TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_soc RECORD;
  v_cfg_val TEXT;
  v_catalog TEXT[] := ARRAY[
    'Socorrista',
    'Rescatista',
    'Téc. en Enfermería',
    'Lic. en Enfermería',
    'Médico',
    'Paramédico / TEM',
    'Instructor',
    'Jefe de Brigada',
    'Motorista',
    'Aspirante a Socorrista'
  ];
  v_is_minor BOOLEAN := false;
  v_clean_cargo TEXT := TRIM(COALESCE(p_cargo_institucional, ''));
  v_canonical TEXT := NULL;
  v_item TEXT;
BEGIN
  IF p_socorrista_id IS NULL OR v_clean_cargo = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Datos incompletos para actualizar el cargo institucional.');
  END IF;

  SELECT id, carnet, estado, fecha_nacimiento, dui
  INTO v_soc
  FROM public.socorristas
  WHERE id = p_socorrista_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Elemento no encontrado.');
  END IF;

  IF lower(trim(COALESCE(v_soc.estado, 'Activo'))) <> 'activo' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'El elemento debe estar en estado Activo.');
  END IF;

  IF NULLIF(TRIM(COALESCE(p_carnet, '')), '') IS NOT NULL
     AND upper(trim(COALESCE(v_soc.carnet, ''))) <> upper(trim(p_carnet)) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'El carnet no coincide con el expediente del elemento.');
  END IF;

  -- Cargar catálogo oficial de rangos desde configuracion si existe
  SELECT valor
  INTO v_cfg_val
  FROM public.configuracion
  WHERE clave = 'cargos_institucionales_catalog'
  LIMIT 1;

  IF v_cfg_val IS NOT NULL AND TRIM(v_cfg_val) LIKE '[%' THEN
    BEGIN
      SELECT COALESCE(array_agg(TRIM(x)), v_catalog)
      INTO v_catalog
      FROM jsonb_array_elements_text(v_cfg_val::jsonb) AS x
      WHERE NULLIF(TRIM(x), '') IS NOT NULL;
    EXCEPTION WHEN OTHERS THEN
      -- Mantener catálogo por defecto si el JSON no es válido
      NULL;
    END;
  END IF;

  -- Detectar minoría de edad
  IF lower(trim(COALESCE(v_soc.dui, ''))) = 'menor de edad' THEN
    v_is_minor := true;
  ELSIF v_soc.fecha_nacimiento IS NOT NULL THEN
    IF age(CURRENT_DATE, v_soc.fecha_nacimiento) < INTERVAL '18 years' THEN
      v_is_minor := true;
    END IF;
  END IF;

  -- Buscar coincidencia en el catálogo oficial
  FOREACH v_item IN ARRAY v_catalog
  LOOP
    IF lower(trim(v_item)) = lower(v_clean_cargo) THEN
      v_canonical := v_item;
      EXIT;
    END IF;
  END LOOP;

  IF v_canonical IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'El cargo seleccionado no pertenece al listado oficial de rangos.');
  END IF;

  IF v_is_minor AND lower(v_canonical) NOT LIKE '%aspirante%' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Los elementos menores de edad únicamente pueden tener el cargo de Aspirante a Socorrista.');
  END IF;

  UPDATE public.socorristas
  SET cargo_institucional = v_canonical
  WHERE id = p_socorrista_id;

  RETURN jsonb_build_object(
    'ok', true,
    'cargo_institucional', v_canonical,
    'is_minor', v_is_minor
  );
END;
$$;

REVOKE ALL ON FUNCTION public.actualizar_cargo_socorrista_carnet(INTEGER, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.actualizar_cargo_socorrista_carnet(INTEGER, TEXT, TEXT) TO anon, authenticated;

-- 7. Recargar esquema de PostgREST
NOTIFY pgrst, 'reload schema';
