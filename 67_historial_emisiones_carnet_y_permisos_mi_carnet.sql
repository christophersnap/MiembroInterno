-- =============================================================================
-- MIGRACIÓN 67: HISTORIAL CONSECUTIVO DE EMISIONES DE CARNET (1°, 2°, 3°...)
-- + PERMISOS EN ACCESOS PARA VER Y DESCARGAR SU PROPIO CARNET DIGITAL
-- =============================================================================
-- Idempotente y segura: puedes ejecutarla o volver a ejecutarla en Supabase SQL Editor.
-- Qué hace esta migración:
-- 1. Asegura columnas en public.socorristas:
--    - fecha_generacion_carnet (TIMESTAMPTZ): fecha y hora exacta de la última emisión.
--    - carnet_emisiones_count (INTEGER): total de carnets generados para el elemento (1, 2, 3...).
--    - carnet_ultima_emision_por (TEXT): usuario que generó el último carnet.
-- 2. Crea la tabla public.carnet_generaciones_historial con registro inmutable de:
--    - numero_emision (1 = 1er carnet, 2 = 2do carnet, 3 = 3er carnet, etc.)
--    - generado_at (TIMESTAMPTZ con fecha y hora exacta)
--    - generado_por_id, generado_por_nombre, carnet_numero, carnet_url, origen, motivo
-- 3. Rellena (backfill) automáticamente el 1er carnet a los elementos que ya tenían
--    carnet_generado_url antes de esta migración (sin duplicar si se vuelve a ejecutar).
-- 4. Crea RPCs SECURITY DEFINER seguras:
--    - registrar_emision_carnet(...): calcula el número consecutivo de forma atómica
--      (con bloqueo por socorrista para evitar duplicados) y actualiza public.socorristas.
--    - get_historial_emisiones_carnet(p_socorrista_id BIGINT): devuelve el historial
--      ordenado del más reciente al más antiguo respetando permisos del usuario.
-- 5. Agrega los permisos ver_mi_carnet_digital y descargar_mi_carnet_digital en
--    public.role_permissions (sin sobrescribir configuraciones ya guardadas).
-- =============================================================================

-- 1. Columnas de resumen en public.socorristas
ALTER TABLE public.socorristas
  ADD COLUMN IF NOT EXISTS fecha_generacion_carnet TIMESTAMPTZ;

ALTER TABLE public.socorristas
  ADD COLUMN IF NOT EXISTS carnet_emisiones_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.socorristas
  ADD COLUMN IF NOT EXISTS carnet_ultima_emision_por TEXT;

-- 2. Tabla de historial consecutivo de emisiones de carnet
CREATE TABLE IF NOT EXISTS public.carnet_generaciones_historial (
  id BIGSERIAL PRIMARY KEY,
  socorrista_id BIGINT NOT NULL REFERENCES public.socorristas(id) ON DELETE CASCADE,
  numero_emision INTEGER NOT NULL CHECK (numero_emision >= 1),
  carnet_numero TEXT,
  carnet_url TEXT,
  motivo TEXT DEFAULT 'Generación de Carnet Digital',
  origen TEXT DEFAULT 'generar_carnet',
  generado_por_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  generado_por_nombre TEXT,
  generado_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_carnet_gen_socorrista_emision UNIQUE (socorrista_id, numero_emision)
);

CREATE INDEX IF NOT EXISTS idx_carnet_gen_hist_socorrista_fecha
  ON public.carnet_generaciones_historial (socorrista_id, numero_emision DESC, generado_at DESC);

ALTER TABLE public.carnet_generaciones_historial ENABLE ROW LEVEL SECURITY;

-- Función auxiliar segura para validar si el usuario puede emitir/gestionar carnets
CREATE OR REPLACE FUNCTION public.can_emit_carnet_digital()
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

  IF (v_custom ->> 'view_carnet') = 'true'
     OR (v_custom ->> 'edit_solicitudes_carnet') = 'true'
     OR (v_custom ->> 'edit_socorristas') = 'true' THEN
    RETURN TRUE;
  END IF;

  IF v_role <> '' THEN
    SELECT COALESCE(rp.permissions, '{}'::jsonb)
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE lower(rp.role) = v_role
    LIMIT 1;

    IF (v_role_perms ->> 'view_carnet') = 'true'
       OR (v_role_perms ->> 'edit_solicitudes_carnet') = 'true' THEN
      RETURN TRUE;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_emit_carnet_digital() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_emit_carnet_digital() TO authenticated;

-- Políticas RLS sobre carnet_generaciones_historial
DROP POLICY IF EXISTS "carnet_gen_hist_select_authenticated" ON public.carnet_generaciones_historial;
CREATE POLICY "carnet_gen_hist_select_authenticated"
  ON public.carnet_generaciones_historial
  FOR SELECT
  TO authenticated
  USING (
    public.can_emit_carnet_digital()
    OR EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.id = auth.uid()
        AND COALESCE(ur.activo, TRUE) = TRUE
        AND (
          lower(COALESCE(ur.role, '')) IN ('admin', 'superadmin', 'administrador', 'director')
          OR ur.socorrista_id = carnet_generaciones_historial.socorrista_id
          OR (COALESCE(ur.custom_permissions, '{}'::jsonb) ->> 'view_socorristas') = 'true'
        )
    )
  );

DROP POLICY IF EXISTS "carnet_gen_hist_insert_authorized" ON public.carnet_generaciones_historial;
CREATE POLICY "carnet_gen_hist_insert_authorized"
  ON public.carnet_generaciones_historial
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_emit_carnet_digital());

-- 3. Backfill seguro para socorristas que ya tienen carnet generado previamente
INSERT INTO public.carnet_generaciones_historial (
  socorrista_id,
  numero_emision,
  carnet_numero,
  carnet_url,
  motivo,
  origen,
  generado_por_nombre,
  generado_at
)
SELECT
  s.id,
  1,
  s.carnet,
  s.carnet_generado_url,
  'Registro inicial de carnet generado previamente',
  'migracion_inicial',
  'Sistema',
  COALESCE(s.fecha_generacion_carnet, now())
FROM public.socorristas s
WHERE s.carnet_generado_url IS NOT NULL
  AND trim(s.carnet_generado_url) <> ''
  AND NOT EXISTS (
    SELECT 1
    FROM public.carnet_generaciones_historial h
    WHERE h.socorrista_id = s.id
  )
ON CONFLICT (socorrista_id, numero_emision) DO NOTHING;

-- Sincronizar contador carnet_emisiones_count con el historial existente
UPDATE public.socorristas s
SET carnet_emisiones_count = sub.total_emisiones,
    fecha_generacion_carnet = COALESCE(s.fecha_generacion_carnet, sub.ultima_fecha)
FROM (
  SELECT
    socorrista_id,
    MAX(numero_emision) AS total_emisiones,
    MAX(generado_at) AS ultima_fecha
  FROM public.carnet_generaciones_historial
  GROUP BY socorrista_id
) sub
WHERE s.id = sub.socorrista_id
  AND (
    COALESCE(s.carnet_emisiones_count, 0) < sub.total_emisiones
    OR s.fecha_generacion_carnet IS NULL
  );

-- 4. RPC atómica y segura para registrar cada nueva generación de carnet (1°, 2°, 3°...)
CREATE OR REPLACE FUNCTION public.registrar_emision_carnet(
  p_socorrista_id BIGINT,
  p_carnet_url TEXT,
  p_carnet_numero TEXT DEFAULT NULL,
  p_motivo TEXT DEFAULT 'Generación de Carnet Digital',
  p_generado_por_nombre TEXT DEFAULT NULL,
  p_origen TEXT DEFAULT 'generar_carnet'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := now();
  v_next_num INTEGER := 1;
  v_actor_name TEXT;
  v_carnet_num TEXT;
  v_row_id BIGINT;
BEGIN
  IF v_uid IS NULL OR NOT public.can_emit_carnet_digital() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No tienes permisos para registrar emisiones de carnet.');
  END IF;

  IF p_socorrista_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Socorrista inválido.');
  END IF;

  IF p_carnet_url IS NOT NULL AND trim(p_carnet_url) <> '' THEN
    IF NOT (p_carnet_url ~* '^https?://') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'URL de carnet inválida.');
    END IF;
  END IF;

  -- Bloqueo transaccional por socorrista para garantizar numeración consecutiva exacta (1, 2, 3...)
  PERFORM pg_advisory_xact_lock(776700000 + p_socorrista_id);

  SELECT COALESCE(NULLIF(trim(p_carnet_numero), ''), s.carnet)
  INTO v_carnet_num
  FROM public.socorristas s
  WHERE s.id = p_socorrista_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Elemento socorrista no encontrado.');
  END IF;

  SELECT COALESCE(MAX(h.numero_emision), 0) + 1
  INTO v_next_num
  FROM public.carnet_generaciones_historial h
  WHERE h.socorrista_id = p_socorrista_id;

  SELECT COALESCE(
    NULLIF(trim(p_generado_por_nombre), ''),
    NULLIF(trim(ur.nombre_usuario), ''),
    NULLIF(trim(ur.nombre_completo), ''),
    NULLIF(trim(auth.jwt() ->> 'email'), ''),
    'Administración'
  )
  INTO v_actor_name
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;

  v_actor_name := COALESCE(v_actor_name, NULLIF(trim(p_generado_por_nombre), ''), 'Administración');

  INSERT INTO public.carnet_generaciones_historial (
    socorrista_id,
    numero_emision,
    carnet_numero,
    carnet_url,
    motivo,
    origen,
    generado_por_id,
    generado_por_nombre,
    generado_at
  )
  VALUES (
    p_socorrista_id,
    v_next_num,
    v_carnet_num,
    NULLIF(trim(COALESCE(p_carnet_url, '')), ''),
    COALESCE(NULLIF(trim(p_motivo), ''), 'Generación de Carnet Digital'),
    COALESCE(NULLIF(trim(p_origen), ''), 'generar_carnet'),
    v_uid,
    v_actor_name,
    v_now
  )
  RETURNING id INTO v_row_id;

  UPDATE public.socorristas
  SET
    carnet_generado_url = COALESCE(NULLIF(trim(COALESCE(p_carnet_url, '')), ''), carnet_generado_url),
    fecha_generacion_carnet = v_now,
    carnet_emisiones_count = v_next_num,
    carnet_ultima_emision_por = v_actor_name
  WHERE id = p_socorrista_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row_id,
    'numero_emision', v_next_num,
    'generado_at', v_now,
    'generado_por_nombre', v_actor_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_emision_carnet(BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_emision_carnet(BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 5. RPC segura para consultar historial de emisiones de un socorrista
CREATE OR REPLACE FUNCTION public.get_historial_emisiones_carnet(
  p_socorrista_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_my_soc_id BIGINT;
  v_is_allowed BOOLEAN := FALSE;
  v_items JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR p_socorrista_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Acceso no autorizado.', 'items', '[]'::jsonb);
  END IF;

  SELECT ur.socorrista_id
  INTO v_my_soc_id
  FROM public.user_roles ur
  WHERE ur.id = v_uid
    AND COALESCE(ur.activo, TRUE) = TRUE
  LIMIT 1;

  v_is_allowed := (
    public.can_emit_carnet_digital()
    OR (v_my_soc_id IS NOT NULL AND v_my_soc_id = p_socorrista_id)
    OR EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.id = v_uid
        AND COALESCE(ur.activo, TRUE) = TRUE
        AND (
          lower(COALESCE(ur.role, '')) IN ('admin', 'superadmin', 'administrador', 'director')
          OR (COALESCE(ur.custom_permissions, '{}'::jsonb) ->> 'view_socorristas') = 'true'
        )
    )
  );

  IF NOT v_is_allowed THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Sin permisos para ver este historial.', 'items', '[]'::jsonb);
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', h.id,
        'socorrista_id', h.socorrista_id,
        'numero_emision', h.numero_emision,
        'carnet_numero', h.carnet_numero,
        'carnet_url', h.carnet_url,
        'motivo', h.motivo,
        'origen', h.origen,
        'generado_por_nombre', h.generado_por_nombre,
        'generado_at', h.generado_at
      )
      ORDER BY h.numero_emision DESC, h.generado_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.carnet_generaciones_historial h
  WHERE h.socorrista_id = p_socorrista_id;

  RETURN jsonb_build_object('ok', true, 'items', v_items);
END;
$$;

REVOKE ALL ON FUNCTION public.get_historial_emisiones_carnet(BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_historial_emisiones_carnet(BIGINT) TO authenticated;

-- 6. Agregar permisos de "Ver mi carnet digital" y "Descargar mi carnet digital" en role_permissions
--    (solo agrega las llaves si no existen aún, respetando cambios hechos en Accesos)
UPDATE public.role_permissions
SET permissions =
  CASE
    WHEN lower(role) IN ('admin', 'superadmin', 'administrador') THEN
      jsonb_set(
        jsonb_set(
          COALESCE(permissions, '{}'::jsonb),
          '{ver_mi_carnet_digital}',
          COALESCE(permissions -> 'ver_mi_carnet_digital', 'true'::jsonb),
          true
        ),
        '{descargar_mi_carnet_digital}',
        COALESCE(permissions -> 'descargar_mi_carnet_digital', 'true'::jsonb),
        true
      )
    ELSE
      jsonb_set(
        jsonb_set(
          COALESCE(permissions, '{}'::jsonb),
          '{ver_mi_carnet_digital}',
          COALESCE(permissions -> 'ver_mi_carnet_digital', 'true'::jsonb),
          true
        ),
        '{descargar_mi_carnet_digital}',
        COALESCE(permissions -> 'descargar_mi_carnet_digital', 'false'::jsonb),
        true
      )
  END
WHERE role IS NOT NULL;
