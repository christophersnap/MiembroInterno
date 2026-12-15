-- ============================================================================
-- MIGRACIÓN 74: Especialidades y Cargos visibles en Perfiles de Socorristas
--               y en Directorio "Mi Seccional" / Referentes Institucionales
-- Fecha: 2026-12-14
-- 100% Idempotente y segura para re-ejecución
-- ============================================================================

-- 1. Asegurar columna especialidades en socorristas (por si no se corrió Migración 73)
ALTER TABLE public.socorristas
  ADD COLUMN IF NOT EXISTS especialidades TEXT[] DEFAULT '{}'::TEXT[];

-- 2. Activar por defecto el campo 'especialidades' en la configuración social (sin pisar si ya existe)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'socorrista_profile_settings'
  ) THEN
    UPDATE public.socorrista_profile_settings
    SET peer_visibility = peer_visibility || jsonb_build_object('especialidades', true)
    WHERE id = 'default'
      AND NOT (peer_visibility ? 'especialidades');
  END IF;
END $$;

-- 3. Actualizar helper de resolución de especialidades en JSONB (soporta especialidades TEXT[] y respaldo cargos_secundarios jsonb/text[])
CREATE OR REPLACE FUNCTION public.extract_socorrista_especialidades_jsonb(p_row JSONB)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_esp JSONB;
  v_sec JSONB;
BEGIN
  IF p_row IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  v_esp := p_row -> 'especialidades';
  IF v_esp IS NOT NULL AND jsonb_typeof(v_esp) = 'array' AND jsonb_array_length(v_esp) > 0 THEN
    RETURN v_esp;
  END IF;

  v_sec := p_row -> 'cargos_secundarios';
  IF v_sec IS NOT NULL AND jsonb_typeof(v_sec) = 'array' AND jsonb_array_length(v_sec) > 0 THEN
    RETURN v_sec;
  END IF;

  RETURN '[]'::jsonb;
END;
$$;

-- 4. Actualizar RPC: lista de compañeros de la misma seccional del socorrista logueado
CREATE OR REPLACE FUNCTION public.get_compas_seccional_socorrista()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_my_socorrista_id BIGINT;
  v_my_seccional_id BIGINT;
  v_vis JSONB := '{}'::jsonb;
  v_rows JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Sesión requerida.');
  END IF;

  SELECT ur.socorrista_id, COALESCE(s.seccional_id, ur.seccional_id)
  INTO v_my_socorrista_id, v_my_seccional_id
  FROM public.user_roles ur
  LEFT JOIN public.socorristas s ON s.id = ur.socorrista_id
  WHERE ur.id = v_uid
  LIMIT 1;

  IF v_my_seccional_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'items', '[]'::jsonb);
  END IF;

  SELECT COALESCE(peer_visibility, '{}'::jsonb)
  INTO v_vis
  FROM public.socorrista_profile_settings
  WHERE id = 'default'
  LIMIT 1;

  IF COALESCE((v_vis->>'directorio_seccional_habilitado')::boolean, TRUE) = FALSE THEN
    RETURN jsonb_build_object('ok', true, 'disabled', true, 'items', '[]'::jsonb);
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'primer_nombre', s.primer_nombre,
        'segundo_nombre', s.segundo_nombre,
        'primer_apellido', s.primer_apellido,
        'segundo_apellido', s.segundo_apellido,
        'foto_url', CASE WHEN COALESCE((v_vis->>'foto_perfil')::boolean, TRUE) THEN to_jsonb(s)->>'foto_url' ELSE NULL END,
        'carnet', CASE WHEN COALESCE((v_vis->>'carnet_numero')::boolean, TRUE) THEN to_jsonb(s)->>'carnet' ELSE NULL END,
        'seccional_id', s.seccional_id,
        'seccional_nombre', CASE WHEN COALESCE((v_vis->>'seccional')::boolean, TRUE) THEN COALESCE(sec.nombre, 'Sin seccional') ELSE NULL END,
        'cargo_institucional', CASE WHEN COALESCE((v_vis->>'cargo_institucional')::boolean, TRUE) THEN to_jsonb(s)->>'cargo_institucional' ELSE NULL END,
        'cargo_administrativo', CASE WHEN COALESCE((v_vis->>'cargo_administrativo')::boolean, TRUE) THEN to_jsonb(s)->>'cargo_administrativo' ELSE NULL END,
        'segundo_cargo_administrativo', CASE WHEN COALESCE((v_vis->>'cargo_administrativo')::boolean, TRUE) THEN to_jsonb(s)->>'segundo_cargo_administrativo' ELSE NULL END,
        'cargo_jdn', CASE WHEN COALESCE((v_vis->>'cargo_administrativo')::boolean, TRUE) THEN to_jsonb(s)->>'cargo_jdn' ELSE NULL END,
        'especialidades', CASE WHEN COALESCE((v_vis->>'especialidades')::boolean, TRUE) THEN public.extract_socorrista_especialidades_jsonb(to_jsonb(s)) ELSE '[]'::jsonb END,
        'estado', CASE WHEN COALESCE((v_vis->>'estado')::boolean, TRUE) THEN to_jsonb(s)->>'estado' ELSE NULL END,
        'fecha_ingreso', CASE WHEN COALESCE((v_vis->>'fecha_ingreso')::boolean, TRUE) THEN to_jsonb(s)->>'fecha_ingreso' ELSE NULL END,
        'antiguedad_orden', s.antiguedad_orden,
        'telefono', CASE WHEN COALESCE((v_vis->>'telefono')::boolean, FALSE) THEN to_jsonb(s)->>'telefono' ELSE NULL END,
        'tipo_sangre', CASE WHEN COALESCE((v_vis->>'tipo_sangre')::boolean, TRUE) THEN to_jsonb(s)->>'tipo_sangre' ELSE NULL END,
        'motorista_autorizado', CASE WHEN COALESCE((v_vis->>'motorista_autorizado')::boolean, FALSE) THEN (to_jsonb(s)->'motorista_autorizado') ELSE NULL END,
        'insignia_ids', CASE
          WHEN COALESCE((v_vis->>'insignias')::boolean, TRUE) THEN COALESCE(
            (SELECT jsonb_agg(si.insignia_id ORDER BY si.insignia_id) FROM public.socorrista_insignias si WHERE si.socorrista_id = s.id),
            '[]'::jsonb
          )
          ELSE '[]'::jsonb
        END
      )
      ORDER BY s.primer_nombre ASC, s.primer_apellido ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT
      soc.*,
      ROW_NUMBER() OVER (
        ORDER BY
          CASE WHEN NULLIF(trim(COALESCE(to_jsonb(soc)->>'fecha_ingreso', '')), '') IS NULL THEN 1 ELSE 0 END ASC,
          NULLIF(trim(COALESCE(to_jsonb(soc)->>'fecha_ingreso', '')), '') ASC,
          soc.id ASC
      ) AS antiguedad_orden
    FROM public.socorristas soc
    WHERE soc.seccional_id = v_my_seccional_id
      AND (v_my_socorrista_id IS NULL OR soc.id <> v_my_socorrista_id)
      AND lower(COALESCE(soc.estado, 'activo')) = 'activo'
  ) s
  LEFT JOIN public.seccionales sec ON sec.id = s.seccional_id;

  RETURN jsonb_build_object('ok', true, 'items', v_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.get_compas_seccional_socorrista() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_compas_seccional_socorrista() TO authenticated;

-- 5. Actualizar RPC: lista de elementos con insignias habilitadas para otros usuarios
CREATE OR REPLACE FUNCTION public.get_elementos_insignias_visibles(
  p_contexto TEXT DEFAULT 'mi_seccional'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_my_socorrista_id BIGINT;
  v_catalog JSONB := '[]'::jsonb;
  v_ctx TEXT := CASE WHEN p_contexto = 'socorristas' THEN 'socorristas' ELSE 'mi_seccional' END;
  v_rows JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Sesión requerida.');
  END IF;

  SELECT ur.socorrista_id
  INTO v_my_socorrista_id
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;

  SELECT COALESCE(insignias_catalog, '[]'::jsonb)
  INTO v_catalog
  FROM public.socorrista_profile_settings
  WHERE id = 'default'
  LIMIT 1;

  WITH matching_soc AS (
    SELECT
      s.*,
      COALESCE(sec.nombre, 'Sin seccional') AS seccional_nombre,
      public.resolve_badge_visibility_for_socorrista(s.id, v_catalog, v_ctx) AS bvis,
      ROW_NUMBER() OVER (
        ORDER BY
          CASE WHEN NULLIF(trim(COALESCE(to_jsonb(s)->>'fecha_ingreso', '')), '') IS NULL THEN 1 ELSE 0 END ASC,
          NULLIF(trim(COALESCE(to_jsonb(s)->>'fecha_ingreso', '')), '') ASC,
          s.id ASC
      ) AS antiguedad_orden
    FROM public.socorristas s
    LEFT JOIN public.seccionales sec ON sec.id = s.seccional_id
    WHERE lower(COALESCE(s.estado, 'activo')) = 'activo'
      AND (v_my_socorrista_id IS NULL OR s.id <> v_my_socorrista_id)
      AND EXISTS (
        SELECT 1 FROM public.socorrista_insignias si WHERE si.socorrista_id = s.id
      )
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'primer_nombre', m.primer_nombre,
        'segundo_nombre', m.segundo_nombre,
        'primer_apellido', m.primer_apellido,
        'segundo_apellido', m.segundo_apellido,
        'foto_url', CASE WHEN COALESCE((m.bvis->>'foto_perfil')::boolean, FALSE) THEN to_jsonb(m)->>'foto_url' ELSE NULL END,
        'carnet', CASE WHEN COALESCE((m.bvis->>'carnet_numero')::boolean, FALSE) THEN to_jsonb(m)->>'carnet' ELSE NULL END,
        'seccional_id', m.seccional_id,
        'seccional_nombre', CASE WHEN COALESCE((m.bvis->>'seccional')::boolean, FALSE) THEN m.seccional_nombre ELSE NULL END,
        'cargo_institucional', CASE WHEN COALESCE((m.bvis->>'cargo_institucional')::boolean, FALSE) THEN to_jsonb(m)->>'cargo_institucional' ELSE NULL END,
        'cargo_administrativo', CASE WHEN COALESCE((m.bvis->>'cargo_administrativo')::boolean, FALSE) THEN to_jsonb(m)->>'cargo_administrativo' ELSE NULL END,
        'segundo_cargo_administrativo', CASE WHEN COALESCE((m.bvis->>'cargo_administrativo')::boolean, FALSE) THEN to_jsonb(m)->>'segundo_cargo_administrativo' ELSE NULL END,
        'cargo_jdn', CASE WHEN COALESCE((m.bvis->>'cargo_administrativo')::boolean, FALSE) THEN to_jsonb(m)->>'cargo_jdn' ELSE NULL END,
        'especialidades', CASE WHEN COALESCE((m.bvis->>'especialidades')::boolean, COALESCE((m.bvis->>'cargo_institucional')::boolean, TRUE)) THEN public.extract_socorrista_especialidades_jsonb(to_jsonb(m)) ELSE '[]'::jsonb END,
        'estado', CASE WHEN COALESCE((m.bvis->>'estado')::boolean, FALSE) THEN to_jsonb(m)->>'estado' ELSE NULL END,
        'fecha_ingreso', CASE WHEN COALESCE((m.bvis->>'fecha_ingreso')::boolean, FALSE) THEN to_jsonb(m)->>'fecha_ingreso' ELSE NULL END,
        'antiguedad_orden', m.antiguedad_orden,
        'telefono', CASE WHEN COALESCE((m.bvis->>'telefono')::boolean, FALSE) THEN to_jsonb(m)->>'telefono' ELSE NULL END,
        'tipo_sangre', CASE WHEN COALESCE((m.bvis->>'tipo_sangre')::boolean, FALSE) THEN to_jsonb(m)->>'tipo_sangre' ELSE NULL END,
        'motorista_autorizado', CASE WHEN COALESCE((m.bvis->>'motorista_autorizado')::boolean, FALSE) THEN (to_jsonb(m)->'motorista_autorizado') ELSE NULL END,
        'insignia_ids', CASE
          WHEN COALESCE((m.bvis->>'insignias')::boolean, TRUE) THEN COALESCE(
            (SELECT jsonb_agg(si.insignia_id ORDER BY si.insignia_id) FROM public.socorrista_insignias si WHERE si.socorrista_id = m.id),
            '[]'::jsonb
          )
          ELSE '[]'::jsonb
        END,
        'visibilidad_insignia', m.bvis
      )
      ORDER BY m.primer_nombre ASC, m.primer_apellido ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM matching_soc m
  WHERE m.bvis IS NOT NULL;

  RETURN jsonb_build_object('ok', true, 'items', v_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.get_elementos_insignias_visibles(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_elementos_insignias_visibles(TEXT) TO authenticated;

-- 6. Actualizar RPC: detalle de perfil de un compañero o referente con insignia
CREATE OR REPLACE FUNCTION public.get_perfil_compa_socorrista(
  p_target_socorrista_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_my_socorrista_id BIGINT;
  v_my_seccional_id BIGINT;
  v_my_role TEXT := '';
  v_target_json JSONB;
  v_target_seccional_id BIGINT;
  v_target_seccional_nombre TEXT;
  v_peer_vis JSONB := '{}'::jsonb;
  v_catalog JSONB := '[]'::jsonb;
  v_badge_vis JSONB := NULL;
  v_vis JSONB := '{}'::jsonb;
  v_is_admin BOOLEAN := FALSE;
  v_is_same_seccional BOOLEAN := FALSE;
  v_cursos JSONB := '[]'::jsonb;
  v_meritos JSONB := '[]'::jsonb;
  v_insignias JSONB := '[]'::jsonb;
  v_carnet_url TEXT := NULL;
  v_show_lic_veh BOOLEAN := FALSE;
  v_show_lic_moto BOOLEAN := FALSE;
  v_show_prof BOOLEAN := FALSE;
  v_show_salud BOOLEAN := FALSE;
  v_show_tallas BOOLEAN := FALSE;
  v_show_ecivil BOOLEAN := FALSE;
  v_show_especialidades BOOLEAN := TRUE;
  v_key TEXT;
  v_keys TEXT[] := ARRAY[
    'foto_perfil', 'carnet_numero', 'seccional', 'cargo_institucional',
    'cargo_administrativo', 'especialidades', 'estado', 'fecha_ingreso', 'dui', 'sexo',
    'estado_civil', 'fecha_nacimiento', 'telefono', 'email', 'direccion',
    'tipo_sangre', 'licencia_vehiculo', 'licencia_moto', 'motorista_autorizado',
    'contactos_emergencia', 'profesion_trabajo', 'salud_medica', 'tallas_uniforme',
    'cursos', 'meritos', 'carnet_digital', 'insignias'
  ];
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Sesión requerida.');
  END IF;

  SELECT
    ur.socorrista_id,
    COALESCE(s.seccional_id, ur.seccional_id),
    lower(COALESCE(ur.role, ''))
  INTO v_my_socorrista_id, v_my_seccional_id, v_my_role
  FROM public.user_roles ur
  LEFT JOIN public.socorristas s ON s.id = ur.socorrista_id
  WHERE ur.id = v_uid
  LIMIT 1;

  v_is_admin := (v_email = 'christopher.snap@gmail.com') OR (v_my_role IN ('admin', 'superadmin', 'administrador'));

  SELECT
    to_jsonb(s),
    s.seccional_id,
    COALESCE(sec.nombre, 'Sin seccional')
  INTO v_target_json, v_target_seccional_id, v_target_seccional_nombre
  FROM public.socorristas s
  LEFT JOIN public.seccionales sec ON sec.id = s.seccional_id
  WHERE s.id = p_target_socorrista_id
  LIMIT 1;

  IF v_target_json IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Perfil de socorrista no encontrado.');
  END IF;

  SELECT COALESCE(peer_visibility, '{}'::jsonb), COALESCE(insignias_catalog, '[]'::jsonb)
  INTO v_peer_vis, v_catalog
  FROM public.socorrista_profile_settings
  WHERE id = 'default'
  LIMIT 1;

  v_badge_vis := public.resolve_badge_visibility_for_socorrista(p_target_socorrista_id, v_catalog, NULL);
  v_is_same_seccional := (v_my_seccional_id IS NOT NULL AND v_target_seccional_id IS NOT DISTINCT FROM v_my_seccional_id)
                         OR (v_my_socorrista_id IS NOT NULL AND v_my_socorrista_id = p_target_socorrista_id);

  IF NOT v_is_admin AND NOT v_is_same_seccional AND v_badge_vis IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Solo puedes consultar perfiles de elementos de tu misma seccional o referentes institucionales habilitados.');
  END IF;

  IF NOT v_is_same_seccional AND v_badge_vis IS NOT NULL THEN
    v_vis := v_badge_vis;
  ELSIF v_badge_vis IS NOT NULL THEN
    v_vis := v_peer_vis;
    FOREACH v_key IN ARRAY v_keys
    LOOP
      IF COALESCE((v_badge_vis->>v_key)::boolean, FALSE) = TRUE THEN
        v_vis := jsonb_set(v_vis, ARRAY[v_key], 'true'::jsonb, TRUE);
      END IF;
    END LOOP;
  ELSE
    v_vis := v_peer_vis;
  END IF;

  v_show_lic_veh := COALESCE((v_vis->>'licencia_vehiculo')::boolean, (v_vis->>'licencias')::boolean, FALSE);
  v_show_lic_moto := COALESCE((v_vis->>'licencia_moto')::boolean, (v_vis->>'licencias')::boolean, FALSE);
  v_show_prof := COALESCE((v_vis->>'profesion_trabajo')::boolean, (v_vis->>'salud_profesion')::boolean, FALSE);
  v_show_salud := COALESCE((v_vis->>'salud_medica')::boolean, (v_vis->>'salud_profesion')::boolean, FALSE);
  v_show_tallas := COALESCE((v_vis->>'tallas_uniforme')::boolean, (v_vis->>'salud_profesion')::boolean, FALSE);
  v_show_ecivil := COALESCE((v_vis->>'estado_civil')::boolean, (v_vis->>'salud_profesion')::boolean, FALSE);
  v_show_especialidades := COALESCE((v_vis->>'especialidades')::boolean, COALESCE((v_vis->>'cargo_institucional')::boolean, TRUE));

  IF COALESCE((v_vis->>'cursos')::boolean, FALSE) THEN
    BEGIN
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', sc.id,
            'curso_nombre', COALESCE(c.nombre, 'Curso institucional'),
            'curso_horas', c.duracion_horas,
            'estado', sc.estado,
            'fecha_finalizacion', sc.fecha_finalizacion,
            'fecha_inscripcion', sc.fecha_inscripcion
          )
          ORDER BY sc.fecha_finalizacion DESC NULLS LAST
        ),
        '[]'::jsonb
      )
      INTO v_cursos
      FROM public.socorrista_cursos sc
      LEFT JOIN public.cursos c ON c.id = sc.curso_id
      WHERE sc.socorrista_id = p_target_socorrista_id;
    EXCEPTION WHEN OTHERS THEN
      v_cursos := '[]'::jsonb;
    END;
  END IF;

  IF COALESCE((v_vis->>'meritos')::boolean, FALSE) THEN
    BEGIN
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', m.id,
            'titulo', COALESCE(to_jsonb(m)->>'titulo', to_jsonb(m)->>'nombre', 'Reconocimiento institucional'),
            'descripcion', to_jsonb(m)->>'descripcion',
            'fecha_otorgamiento', to_jsonb(m)->>'fecha_otorgamiento'
          )
          ORDER BY m.fecha_otorgamiento DESC NULLS LAST
        ),
        '[]'::jsonb
      )
      INTO v_meritos
      FROM public.meritos m
      WHERE COALESCE(m.activo, TRUE) = TRUE
        AND jsonb_typeof(m.socorristas_asignados) = 'array'
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(m.socorristas_asignados) elem
          WHERE (elem->>'socorrista_id')::bigint = p_target_socorrista_id
        );
    EXCEPTION WHEN OTHERS THEN
      v_meritos := '[]'::jsonb;
    END;
  END IF;

  IF COALESCE((v_vis->>'insignias')::boolean, TRUE) THEN
    SELECT COALESCE(jsonb_agg(si.insignia_id ORDER BY si.insignia_id), '[]'::jsonb)
    INTO v_insignias
    FROM public.socorrista_insignias si
    WHERE si.socorrista_id = p_target_socorrista_id;
  END IF;

  IF COALESCE((v_vis->>'carnet_digital')::boolean, FALSE) THEN
    v_carnet_url := v_target_json->>'carnet_generado_url';
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'visibility', v_vis || jsonb_build_object('especialidades', v_show_especialidades),
    'access_via_badge', (NOT v_is_same_seccional AND v_badge_vis IS NOT NULL),
    'socorrista', jsonb_build_object(
      'id', (v_target_json->>'id')::bigint,
      'primer_nombre', v_target_json->>'primer_nombre',
      'segundo_nombre', v_target_json->>'segundo_nombre',
      'primer_apellido', v_target_json->>'primer_apellido',
      'segundo_apellido', v_target_json->>'segundo_apellido',
      'foto_url', CASE WHEN COALESCE((v_vis->>'foto_perfil')::boolean, FALSE) THEN v_target_json->>'foto_url' ELSE NULL END,
      'carnet', CASE WHEN COALESCE((v_vis->>'carnet_numero')::boolean, FALSE) THEN v_target_json->>'carnet' ELSE NULL END,
      'seccional_id', v_target_seccional_id,
      'seccional_nombre', CASE WHEN COALESCE((v_vis->>'seccional')::boolean, FALSE) THEN v_target_seccional_nombre ELSE NULL END,
      'cargo_institucional', CASE WHEN COALESCE((v_vis->>'cargo_institucional')::boolean, FALSE) THEN v_target_json->>'cargo_institucional' ELSE NULL END,
      'cargo_administrativo', CASE WHEN COALESCE((v_vis->>'cargo_administrativo')::boolean, FALSE) THEN v_target_json->>'cargo_administrativo' ELSE NULL END,
      'segundo_cargo_administrativo', CASE WHEN COALESCE((v_vis->>'cargo_administrativo')::boolean, FALSE) THEN v_target_json->>'segundo_cargo_administrativo' ELSE NULL END,
      'cargo_jdn', CASE WHEN COALESCE((v_vis->>'cargo_administrativo')::boolean, FALSE) THEN v_target_json->>'cargo_jdn' ELSE NULL END,
      'especialidades', CASE WHEN v_show_especialidades THEN public.extract_socorrista_especialidades_jsonb(v_target_json) ELSE '[]'::jsonb END,
      'estado', CASE WHEN COALESCE((v_vis->>'estado')::boolean, FALSE) THEN v_target_json->>'estado' ELSE NULL END,
      'fecha_ingreso', CASE WHEN COALESCE((v_vis->>'fecha_ingreso')::boolean, FALSE) THEN v_target_json->>'fecha_ingreso' ELSE NULL END,
      'dui', CASE WHEN COALESCE((v_vis->>'dui')::boolean, FALSE) THEN v_target_json->>'dui' ELSE NULL END,
      'sexo', CASE WHEN COALESCE((v_vis->>'sexo')::boolean, FALSE) THEN v_target_json->>'sexo' ELSE NULL END,
      'estado_civil', CASE WHEN v_show_ecivil THEN v_target_json->>'estado_civil' ELSE NULL END,
      'fecha_nacimiento', CASE WHEN COALESCE((v_vis->>'fecha_nacimiento')::boolean, FALSE) THEN v_target_json->>'fecha_nacimiento' ELSE NULL END,
      'telefono', CASE WHEN COALESCE((v_vis->>'telefono')::boolean, FALSE) THEN v_target_json->>'telefono' ELSE NULL END,
      'email', CASE WHEN COALESCE((v_vis->>'email')::boolean, FALSE) THEN v_target_json->>'email' ELSE NULL END,
      'tipo_sangre', CASE WHEN COALESCE((v_vis->>'tipo_sangre')::boolean, FALSE) THEN v_target_json->>'tipo_sangre' ELSE NULL END,
      'direccion', CASE WHEN COALESCE((v_vis->>'direccion')::boolean, FALSE) THEN v_target_json->>'direccion' ELSE NULL END,
      'motorista_autorizado', CASE WHEN COALESCE((v_vis->>'motorista_autorizado')::boolean, FALSE) THEN (v_target_json->'motorista_autorizado') ELSE NULL END,
      'licencia_vehiculo_numero', CASE WHEN v_show_lic_veh THEN v_target_json->>'licencia_vehiculo_numero' ELSE NULL END,
      'licencia_vehiculo_clase', CASE WHEN v_show_lic_veh THEN v_target_json->>'licencia_vehiculo_clase' ELSE NULL END,
      'licencia_vehiculo_vencimiento', CASE WHEN v_show_lic_veh THEN v_target_json->>'licencia_vehiculo_vencimiento' ELSE NULL END,
      'licencia_moto_numero', CASE WHEN v_show_lic_moto THEN v_target_json->>'licencia_moto_numero' ELSE NULL END,
      'licencia_moto_vencimiento', CASE WHEN v_show_lic_moto THEN v_target_json->>'licencia_moto_vencimiento' ELSE NULL END,
      'contacto_emergencia_nombre', CASE WHEN COALESCE((v_vis->>'contactos_emergencia')::boolean, FALSE) THEN v_target_json->>'contacto_emergencia_nombre' ELSE NULL END,
      'contacto_emergencia_telefono', CASE WHEN COALESCE((v_vis->>'contactos_emergencia')::boolean, FALSE) THEN v_target_json->>'contacto_emergencia_telefono' ELSE NULL END,
      'contacto_emergencia_nombre_2', CASE WHEN COALESCE((v_vis->>'contactos_emergencia')::boolean, FALSE) THEN v_target_json->>'contacto_emergencia_nombre_2' ELSE NULL END,
      'contacto_emergencia_telefono_2', CASE WHEN COALESCE((v_vis->>'contactos_emergencia')::boolean, FALSE) THEN v_target_json->>'contacto_emergencia_telefono_2' ELSE NULL END,
      'profesion_oficio', CASE WHEN v_show_prof THEN v_target_json->>'profesion_oficio' ELSE NULL END,
      'lugar_trabajo', CASE WHEN v_show_prof THEN v_target_json->>'lugar_trabajo' ELSE NULL END,
      'nivel_academico', CASE WHEN v_show_prof THEN v_target_json->>'nivel_academico' ELSE NULL END,
      'alergias', CASE WHEN v_show_salud THEN v_target_json->>'alergias' ELSE NULL END,
      'enfermedades_cronicas', CASE WHEN v_show_salud THEN v_target_json->>'enfermedades_cronicas' ELSE NULL END,
      'medicamentos_permanentes', CASE WHEN v_show_salud THEN v_target_json->>'medicamentos_permanentes' ELSE NULL END,
      'talla_camisa', CASE WHEN v_show_tallas THEN v_target_json->>'talla_camisa' ELSE NULL END,
      'talla_pantalon', CASE WHEN v_show_tallas THEN v_target_json->>'talla_pantalon' ELSE NULL END,
      'talla_calzado', CASE WHEN v_show_tallas THEN v_target_json->>'talla_calzado' ELSE NULL END,
      'carnet_generado_url', v_carnet_url,
      'fecha_generacion_carnet', CASE WHEN COALESCE((v_vis->>'carnet_digital')::boolean, FALSE) THEN v_target_json->>'fecha_generacion_carnet' ELSE NULL END
    ),
    'cursos', v_cursos,
    'meritos', v_meritos,
    'insignia_ids', v_insignias
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_perfil_compa_socorrista(BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_perfil_compa_socorrista(BIGINT) TO authenticated;

-- 7. Recargar caché de PostgREST
NOTIFY pgrst, 'reload schema';
