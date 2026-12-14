-- =============================================================================
-- MIGRACIÓN 66: VISIBILIDAD ENTRE PERFILES DE SOCORRISTAS + 5 INSIGNIAS CUSTOM
-- + VISIBILIDAD INSTITUCIONAL POR INSIGNIA (SOCORRISTAS / MI SECCIONAL)
-- =============================================================================
-- Idempotente y segura: puedes volver a ejecutarla en Supabase SQL Editor.
-- Qué resuelve:
-- 1. Crea/actualiza public.socorrista_profile_settings con:
--    - Controles individuales de visibilidad entre compañeros (incluyendo DUI,
--      licencias, salud, tallas, contactos, etc.).
--    - Catálogo de 5 insignias con visibilidad institucional opcional hacia
--      otros usuarios (visible_otros_usuarios, mostrar_en_socorristas,
--      mostrar_en_mi_seccional) y sus propios campos_visibles individuales.
-- 2. Crea public.socorrista_insignias para asignar 1 o más insignias por elemento.
-- 3. Crea/actualiza RPCs SECURITY DEFINER seguras:
--    - save_socorrista_profile_settings(...)
--    - set_socorrista_insignias(...)
--    - get_compas_seccional_socorrista()
--    - get_elementos_insignias_visibles(p_contexto TEXT)
--    - get_perfil_compa_socorrista(p_target_socorrista_id BIGINT)
--      (filtra en el servidor cada campo según peer_visibility o los
--       campos_visibles propios de la insignia del elemento)
-- =============================================================================

-- 1. Función auxiliar segura para validar si el usuario puede administrar perfiles/insignias
CREATE OR REPLACE FUNCTION public.can_manage_perfiles_insignias()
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

  IF (v_custom ->> 'view_accesos') = 'true'
     OR (v_custom ->> 'edit_socorristas') = 'true' THEN
    RETURN TRUE;
  END IF;

  IF v_role IS NOT NULL AND v_role <> '' THEN
    SELECT COALESCE(rp.permissions, '{}'::jsonb)
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE lower(rp.role) = v_role
    LIMIT 1;

    IF (v_role_perms ->> 'view_accesos') = 'true' THEN
      RETURN TRUE;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_manage_perfiles_insignias() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_perfiles_insignias() TO authenticated;

-- 2. Tabla de configuración de visibilidad entre socorristas e insignias
CREATE TABLE IF NOT EXISTS public.socorrista_profile_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  peer_visibility JSONB NOT NULL DEFAULT '{
    "directorio_seccional_habilitado": true,
    "foto_perfil": true,
    "carnet_numero": true,
    "seccional": true,
    "cargo_institucional": true,
    "cargo_administrativo": true,
    "estado": true,
    "fecha_ingreso": true,
    "dui": false,
    "sexo": false,
    "estado_civil": false,
    "fecha_nacimiento": false,
    "telefono": false,
    "email": false,
    "direccion": false,
    "tipo_sangre": true,
    "licencia_vehiculo": false,
    "licencia_moto": false,
    "motorista_autorizado": false,
    "contactos_emergencia": false,
    "profesion_trabajo": false,
    "salud_medica": false,
    "tallas_uniforme": false,
    "cursos": true,
    "meritos": true,
    "carnet_digital": false,
    "insignias": true
  }'::jsonb,
  insignias_catalog JSONB NOT NULL DEFAULT '[
    {
      "id": "badge_1",
      "nombre": "Verificado Institucional",
      "tooltip": "Socorrista activo verificado por Cruz Verde Salvadoreña",
      "color": "#059669",
      "estilo": "solid",
      "icono": "badge_check",
      "enabled": true,
      "visible_otros_usuarios": false,
      "mostrar_en_socorristas": false,
      "mostrar_en_mi_seccional": false,
      "campos_visibles": {
        "foto_perfil": true, "carnet_numero": true, "seccional": true,
        "cargo_institucional": true, "cargo_administrativo": true, "estado": true,
        "fecha_ingreso": true, "dui": false, "sexo": false, "estado_civil": false,
        "fecha_nacimiento": false, "telefono": false, "email": false, "direccion": false,
        "tipo_sangre": false, "licencia_vehiculo": false, "licencia_moto": false,
        "motorista_autorizado": false, "contactos_emergencia": false,
        "profesion_trabajo": false, "salud_medica": false, "tallas_uniforme": false,
        "cursos": true, "meritos": true, "carnet_digital": false, "insignias": true
      }
    },
    {
      "id": "badge_2",
      "nombre": "Mando / Junta Directiva",
      "tooltip": "Miembro de Junta Directiva o jefatura institucional",
      "color": "#d97706",
      "estilo": "gradient",
      "icono": "crown",
      "enabled": true,
      "visible_otros_usuarios": false,
      "mostrar_en_socorristas": true,
      "mostrar_en_mi_seccional": true,
      "campos_visibles": {
        "foto_perfil": true, "carnet_numero": true, "seccional": true,
        "cargo_institucional": true, "cargo_administrativo": true, "estado": true,
        "fecha_ingreso": true, "dui": false, "sexo": false, "estado_civil": false,
        "fecha_nacimiento": false, "telefono": false, "email": false, "direccion": false,
        "tipo_sangre": false, "licencia_vehiculo": false, "licencia_moto": false,
        "motorista_autorizado": false, "contactos_emergencia": false,
        "profesion_trabajo": false, "salud_medica": false, "tallas_uniforme": false,
        "cursos": true, "meritos": true, "carnet_digital": false, "insignias": true
      }
    },
    {
      "id": "badge_3",
      "nombre": "Instructor Certificado",
      "tooltip": "Instructor acreditado de formación institucional",
      "color": "#2563eb",
      "estilo": "solid",
      "icono": "shield_check",
      "enabled": true,
      "visible_otros_usuarios": false,
      "mostrar_en_socorristas": true,
      "mostrar_en_mi_seccional": true,
      "campos_visibles": {
        "foto_perfil": true, "carnet_numero": true, "seccional": true,
        "cargo_institucional": true, "cargo_administrativo": true, "estado": true,
        "fecha_ingreso": true, "dui": false, "sexo": false, "estado_civil": false,
        "fecha_nacimiento": false, "telefono": false, "email": false, "direccion": false,
        "tipo_sangre": false, "licencia_vehiculo": false, "licencia_moto": false,
        "motorista_autorizado": false, "contactos_emergencia": false,
        "profesion_trabajo": false, "salud_medica": false, "tallas_uniforme": false,
        "cursos": true, "meritos": true, "carnet_digital": false, "insignias": true
      }
    },
    {
      "id": "badge_4",
      "nombre": "Mérito Destacado",
      "tooltip": "Reconocimiento especial por servicio y trayectoria",
      "color": "#7c3aed",
      "estilo": "glow",
      "icono": "award",
      "enabled": true,
      "visible_otros_usuarios": false,
      "mostrar_en_socorristas": false,
      "mostrar_en_mi_seccional": false,
      "campos_visibles": {
        "foto_perfil": true, "carnet_numero": true, "seccional": true,
        "cargo_institucional": true, "cargo_administrativo": true, "estado": true,
        "fecha_ingreso": true, "dui": false, "sexo": false, "estado_civil": false,
        "fecha_nacimiento": false, "telefono": false, "email": false, "direccion": false,
        "tipo_sangre": false, "licencia_vehiculo": false, "licencia_moto": false,
        "motorista_autorizado": false, "contactos_emergencia": false,
        "profesion_trabajo": false, "salud_medica": false, "tallas_uniforme": false,
        "cursos": true, "meritos": true, "carnet_digital": false, "insignias": true
      }
    },
    {
      "id": "badge_5",
      "nombre": "Veterano / Fundador",
      "tooltip": "Trayectoria distinguida al servicio de la institución",
      "color": "#e11d48",
      "estilo": "solid",
      "icono": "star",
      "enabled": true,
      "visible_otros_usuarios": false,
      "mostrar_en_socorristas": false,
      "mostrar_en_mi_seccional": false,
      "campos_visibles": {
        "foto_perfil": true, "carnet_numero": true, "seccional": true,
        "cargo_institucional": true, "cargo_administrativo": true, "estado": true,
        "fecha_ingreso": true, "dui": false, "sexo": false, "estado_civil": false,
        "fecha_nacimiento": false, "telefono": false, "email": false, "direccion": false,
        "tipo_sangre": false, "licencia_vehiculo": false, "licencia_moto": false,
        "motorista_autorizado": false, "contactos_emergencia": false,
        "profesion_trabajo": false, "salud_medica": false, "tallas_uniforme": false,
        "cursos": true, "meritos": true, "carnet_digital": false, "insignias": true
      }
    }
  ]'::jsonb,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Insertar fila por defecto si no existe
INSERT INTO public.socorrista_profile_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- Añadir claves nuevas de datos personales sin sobreescribir las ya configuradas
UPDATE public.socorrista_profile_settings
SET peer_visibility = '{
    "directorio_seccional_habilitado": true,
    "foto_perfil": true,
    "carnet_numero": true,
    "seccional": true,
    "cargo_institucional": true,
    "cargo_administrativo": true,
    "estado": true,
    "fecha_ingreso": true,
    "dui": false,
    "sexo": false,
    "estado_civil": false,
    "fecha_nacimiento": false,
    "telefono": false,
    "email": false,
    "direccion": false,
    "tipo_sangre": true,
    "licencia_vehiculo": false,
    "licencia_moto": false,
    "motorista_autorizado": false,
    "contactos_emergencia": false,
    "profesion_trabajo": false,
    "salud_medica": false,
    "tallas_uniforme": false,
    "cursos": true,
    "meritos": true,
    "carnet_digital": false,
    "insignias": true
  }'::jsonb || COALESCE(peer_visibility, '{}'::jsonb)
WHERE id = 'default';

GRANT SELECT, INSERT, UPDATE, DELETE ON public.socorrista_profile_settings TO authenticated;

ALTER TABLE public.socorrista_profile_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "socorrista_profile_settings_select_auth" ON public.socorrista_profile_settings;
CREATE POLICY "socorrista_profile_settings_select_auth"
ON public.socorrista_profile_settings
FOR SELECT
TO authenticated
USING (TRUE);

DROP POLICY IF EXISTS "socorrista_profile_settings_write_admin" ON public.socorrista_profile_settings;
CREATE POLICY "socorrista_profile_settings_write_admin"
ON public.socorrista_profile_settings
FOR ALL
TO authenticated
USING (public.can_manage_perfiles_insignias())
WITH CHECK (public.can_manage_perfiles_insignias());

-- 3. Tabla de insignias asignadas a cada socorrista
CREATE TABLE IF NOT EXISTS public.socorrista_insignias (
  id BIGSERIAL PRIMARY KEY,
  socorrista_id BIGINT NOT NULL REFERENCES public.socorristas(id) ON DELETE CASCADE,
  insignia_id TEXT NOT NULL CHECK (insignia_id IN ('badge_1', 'badge_2', 'badge_3', 'badge_4', 'badge_5')),
  asignado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  asignado_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (socorrista_id, insignia_id)
);

CREATE INDEX IF NOT EXISTS idx_socorrista_insignias_socorrista
  ON public.socorrista_insignias(socorrista_id);

CREATE INDEX IF NOT EXISTS idx_socorrista_insignias_insignia
  ON public.socorrista_insignias(insignia_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.socorrista_insignias TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.socorrista_insignias_id_seq TO authenticated;

ALTER TABLE public.socorrista_insignias ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "socorrista_insignias_select_auth" ON public.socorrista_insignias;
CREATE POLICY "socorrista_insignias_select_auth"
ON public.socorrista_insignias
FOR SELECT
TO authenticated
USING (TRUE);

DROP POLICY IF EXISTS "socorrista_insignias_write_admin" ON public.socorrista_insignias;
CREATE POLICY "socorrista_insignias_write_admin"
ON public.socorrista_insignias
FOR ALL
TO authenticated
USING (public.can_manage_perfiles_insignias())
WITH CHECK (public.can_manage_perfiles_insignias());

-- 4. Función auxiliar interna: combina campos_visibles (OR) de las insignias públicas
--    que posee un socorrista (devuelve NULL si no tiene ninguna insignia con visible_otros_usuarios = true)
CREATE OR REPLACE FUNCTION public.resolve_badge_visibility_for_socorrista(
  p_socorrista_id BIGINT,
  p_catalog JSONB,
  p_contexto TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_assigned TEXT[];
  v_badge JSONB;
  v_campos JSONB;
  v_has_match BOOLEAN := FALSE;
  v_res JSONB := '{
    "foto_perfil": false, "carnet_numero": false, "seccional": false,
    "cargo_institucional": false, "cargo_administrativo": false, "estado": false,
    "fecha_ingreso": false, "dui": false, "sexo": false, "estado_civil": false,
    "fecha_nacimiento": false, "telefono": false, "email": false, "direccion": false,
    "tipo_sangre": false, "licencia_vehiculo": false, "licencia_moto": false,
    "motorista_autorizado": false, "contactos_emergencia": false,
    "profesion_trabajo": false, "salud_medica": false, "tallas_uniforme": false,
    "cursos": false, "meritos": false, "carnet_digital": false, "insignias": true
  }'::jsonb;
  v_default_campos JSONB := '{
    "foto_perfil": true, "carnet_numero": true, "seccional": true,
    "cargo_institucional": true, "cargo_administrativo": true, "estado": true,
    "fecha_ingreso": true, "dui": false, "sexo": false, "estado_civil": false,
    "fecha_nacimiento": false, "telefono": false, "email": false, "direccion": false,
    "tipo_sangre": false, "licencia_vehiculo": false, "licencia_moto": false,
    "motorista_autorizado": false, "contactos_emergencia": false,
    "profesion_trabajo": false, "salud_medica": false, "tallas_uniforme": false,
    "cursos": true, "meritos": true, "carnet_digital": false, "insignias": true
  }'::jsonb;
  v_key TEXT;
  v_keys TEXT[] := ARRAY[
    'foto_perfil', 'carnet_numero', 'seccional', 'cargo_institucional',
    'cargo_administrativo', 'estado', 'fecha_ingreso', 'dui', 'sexo',
    'estado_civil', 'fecha_nacimiento', 'telefono', 'email', 'direccion',
    'tipo_sangre', 'licencia_vehiculo', 'licencia_moto', 'motorista_autorizado',
    'contactos_emergencia', 'profesion_trabajo', 'salud_medica', 'tallas_uniforme',
    'cursos', 'meritos', 'carnet_digital', 'insignias'
  ];
BEGIN
  SELECT COALESCE(array_agg(si.insignia_id), ARRAY[]::TEXT[])
  INTO v_assigned
  FROM public.socorrista_insignias si
  WHERE si.socorrista_id = p_socorrista_id;

  IF array_length(v_assigned, 1) IS NULL OR jsonb_typeof(p_catalog) <> 'array' THEN
    RETURN NULL;
  END IF;

  FOR v_badge IN SELECT jsonb_array_elements(p_catalog)
  LOOP
    IF (v_badge->>'id') = ANY(v_assigned)
       AND COALESCE((v_badge->>'enabled')::boolean, TRUE) = TRUE
       AND COALESCE((v_badge->>'visible_otros_usuarios')::boolean, FALSE) = TRUE THEN

      IF p_contexto = 'mi_seccional'
         AND COALESCE((v_badge->>'mostrar_en_mi_seccional')::boolean, FALSE) = FALSE THEN
        CONTINUE;
      END IF;

      IF p_contexto = 'socorristas'
         AND COALESCE((v_badge->>'mostrar_en_socorristas')::boolean, FALSE) = FALSE THEN
        CONTINUE;
      END IF;

      v_has_match := TRUE;
      v_campos := v_default_campos || COALESCE(v_badge->'campos_visibles', '{}'::jsonb);

      FOREACH v_key IN ARRAY v_keys
      LOOP
        IF COALESCE((v_campos->>v_key)::boolean, FALSE) = TRUE THEN
          v_res := jsonb_set(v_res, ARRAY[v_key], 'true'::jsonb, TRUE);
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  IF NOT v_has_match THEN
    RETURN NULL;
  END IF;

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_badge_visibility_for_socorrista(BIGINT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_badge_visibility_for_socorrista(BIGINT, JSONB, TEXT) TO authenticated;

-- 5. RPC segura para guardar configuración de visibilidad e insignias
CREATE OR REPLACE FUNCTION public.save_socorrista_profile_settings(
  p_peer_visibility JSONB,
  p_insignias_catalog JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF NOT public.can_manage_perfiles_insignias() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No tienes permisos para modificar esta configuración.');
  END IF;

  INSERT INTO public.socorrista_profile_settings (id, peer_visibility, insignias_catalog, updated_by, updated_at)
  VALUES ('default', COALESCE(p_peer_visibility, '{}'::jsonb), COALESCE(p_insignias_catalog, '[]'::jsonb), v_uid, now())
  ON CONFLICT (id) DO UPDATE
  SET peer_visibility = EXCLUDED.peer_visibility,
      insignias_catalog = EXCLUDED.insignias_catalog,
      updated_by = v_uid,
      updated_at = now();

  -- Respaldo en public.configuracion si existe
  BEGIN
    INSERT INTO public.configuracion (clave, valor)
    VALUES ('socorrista_peer_visibility', COALESCE(p_peer_visibility, '{}'::jsonb)::text)
    ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor;

    INSERT INTO public.configuracion (clave, valor)
    VALUES ('socorrista_insignias_catalog', COALESCE(p_insignias_catalog, '[]'::jsonb)::text)
    ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.save_socorrista_profile_settings(JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_socorrista_profile_settings(JSONB, JSONB) TO authenticated;

-- 6. RPC segura para asignar/actualizar insignias de un socorrista
CREATE OR REPLACE FUNCTION public.set_socorrista_insignias(
  p_socorrista_id BIGINT,
  p_insignia_ids TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_valid_ids TEXT[];
BEGIN
  IF NOT public.can_manage_perfiles_insignias() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No tienes permisos para asignar insignias.');
  END IF;

  IF p_socorrista_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Socorrista inválido.');
  END IF;

  SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::TEXT[])
  INTO v_valid_ids
  FROM unnest(COALESCE(p_insignia_ids, ARRAY[]::TEXT[])) AS x
  WHERE x IN ('badge_1', 'badge_2', 'badge_3', 'badge_4', 'badge_5');

  DELETE FROM public.socorrista_insignias
  WHERE socorrista_id = p_socorrista_id;

  IF array_length(v_valid_ids, 1) IS NOT NULL THEN
    INSERT INTO public.socorrista_insignias (socorrista_id, insignia_id, asignado_por)
    SELECT p_socorrista_id, unnest(v_valid_ids), v_uid
    ON CONFLICT (socorrista_id, insignia_id) DO NOTHING;
  END IF;

  RETURN jsonb_build_object('ok', true, 'insignia_ids', to_jsonb(v_valid_ids));
END;
$$;

REVOKE ALL ON FUNCTION public.set_socorrista_insignias(BIGINT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_socorrista_insignias(BIGINT, TEXT[]) TO authenticated;

-- 7. RPC segura: lista de compañeros de la misma seccional del socorrista logueado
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

-- 8. RPC segura: lista de elementos con insignias habilitadas para otros usuarios
--    p_contexto: 'mi_seccional' o 'socorristas'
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

-- 9. RPC segura: detalle limitado de un compañero o referente con insignia
--    - Si es de otra seccional: solo accesible si tiene una insignia con visible_otros_usuarios = true,
--      y aplica ESTRICTAMENTE los campos_visibles configurados para esa insignia.
--    - Si es de la misma seccional: aplica peer_visibility (y si porta insignia con campos_visibles
--      adicionales, combina ambos con OR para no ocultar información institucional autorizada).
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
  v_key TEXT;
  v_keys TEXT[] := ARRAY[
    'foto_perfil', 'carnet_numero', 'seccional', 'cargo_institucional',
    'cargo_administrativo', 'estado', 'fecha_ingreso', 'dui', 'sexo',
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

  -- Autorización: misma seccional, admin, o elemento con insignia visible a otros usuarios
  IF NOT v_is_admin AND NOT v_is_same_seccional AND v_badge_vis IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Solo puedes consultar perfiles de elementos de tu misma seccional o referentes institucionales habilitados.');
  END IF;

  -- Determinar visibilidad efectiva:
  -- 1) Si es de otra seccional (acceso vía insignia) => usar ESTRICTAMENTE los campos_visibles de la insignia
  -- 2) Si es misma seccional y además tiene insignia pública => combinar peer_visibility OR badge_vis
  -- 3) Caso normal misma seccional => peer_visibility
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

  -- Compatibilidad con claves granulares y legadas
  v_show_lic_veh := COALESCE((v_vis->>'licencia_vehiculo')::boolean, (v_vis->>'licencias')::boolean, FALSE);
  v_show_lic_moto := COALESCE((v_vis->>'licencia_moto')::boolean, (v_vis->>'licencias')::boolean, FALSE);
  v_show_prof := COALESCE((v_vis->>'profesion_trabajo')::boolean, (v_vis->>'salud_profesion')::boolean, FALSE);
  v_show_salud := COALESCE((v_vis->>'salud_medica')::boolean, (v_vis->>'salud_profesion')::boolean, FALSE);
  v_show_tallas := COALESCE((v_vis->>'tallas_uniforme')::boolean, (v_vis->>'salud_profesion')::boolean, FALSE);
  v_show_ecivil := COALESCE((v_vis->>'estado_civil')::boolean, (v_vis->>'salud_profesion')::boolean, FALSE);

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
    'visibility', v_vis,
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

-- 10. Recargar caché de PostgREST
NOTIFY pgrst, 'reload schema';
