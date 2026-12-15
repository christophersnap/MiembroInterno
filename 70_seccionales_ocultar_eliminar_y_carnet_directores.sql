-- ============================================================================
-- MIGRACIÓN 70: GESTIÓN AVANZADA DE SECCIONALES Y AUTORIDADES CON CARNET
-- ============================================================================
-- Qué hace esta migración (idempotente y segura):
-- 1. Agrega soporte para ocultar seccionales (`oculta`) sin perder historial.
-- 2. Agrega columnas de carnet y enlace directo para Director y Subdirector en
--    `public.seccionales` (`director_carnet`, `director_socorrista_id`,
--    `subdirector_id`, `subdirector_carnet`, `subdirector_socorrista_id`).
-- 3. Rellena automáticamente el nombre completo y código de carnet de los
--    directores y subdirectores ya enlazados desde `socorristas` / `user_roles`.
-- 4. Agrega columnas opcionales de trazabilidad de autoridades con carnet en
--    `solicitudes_combustible` y `solicitudes_compra`.
-- 5. Actualiza `get_directores_list()` para devolver nombre completo y carnet.
-- 6. Endurece las políticas RLS de `public.seccionales` para ocultar registros
--    con `oculta = true` fuera del panel de gestión y restringir borrado/edición.
-- 7. Crea la RPC segura `admin_delete_seccional(p_seccional_id, p_force_unlink)`
--    para eliminar seccionales creadas por error con verificación de dependencias.
-- 8. Crea trigger de sincronización automática cuando cambia el nombre o carnet
--    de un socorrista vinculado como Director o Subdirector.
-- ============================================================================

-- 1. Columnas nuevas en public.seccionales
ALTER TABLE public.seccionales
  ADD COLUMN IF NOT EXISTS oculta BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS director_carnet TEXT,
  ADD COLUMN IF NOT EXISTS director_socorrista_id INTEGER,
  ADD COLUMN IF NOT EXISTS subdirector_id UUID,
  ADD COLUMN IF NOT EXISTS subdirector_carnet TEXT,
  ADD COLUMN IF NOT EXISTS subdirector_socorrista_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_seccionales_oculta
  ON public.seccionales (oculta);

CREATE INDEX IF NOT EXISTS idx_seccionales_director_socorrista_id
  ON public.seccionales (director_socorrista_id);

CREATE INDEX IF NOT EXISTS idx_seccionales_subdirector_socorrista_id
  ON public.seccionales (subdirector_socorrista_id);

-- 2. Columnas opcionales en solicitudes_combustible y solicitudes_compra
ALTER TABLE IF EXISTS public.solicitudes_combustible
  ADD COLUMN IF NOT EXISTS director_carnet TEXT,
  ADD COLUMN IF NOT EXISTS subdirector_nombre TEXT,
  ADD COLUMN IF NOT EXISTS subdirector_carnet TEXT;

ALTER TABLE IF EXISTS public.solicitudes_compra
  ADD COLUMN IF NOT EXISTS director_nombre TEXT,
  ADD COLUMN IF NOT EXISTS director_carnet TEXT,
  ADD COLUMN IF NOT EXISTS subdirector_nombre TEXT,
  ADD COLUMN IF NOT EXISTS subdirector_carnet TEXT;

-- 3. Backfill idempotente: completar nombre completo y carnet de Directores y Subdirectores ya asignados
-- 3a. Desde user_roles + socorristas cuando director_id está enlazado
UPDATE public.seccionales sec
SET
  director = COALESCE(
    NULLIF(TRIM(CONCAT_WS(' ', s.primer_nombre, s.segundo_nombre, s.primer_apellido, s.segundo_apellido)), ''),
    NULLIF(TRIM(ur.nombre_completo), ''),
    sec.director
  ),
  director_carnet = COALESCE(NULLIF(UPPER(TRIM(s.carnet)), ''), sec.director_carnet),
  director_socorrista_id = COALESCE(s.id, sec.director_socorrista_id)
FROM public.user_roles ur
LEFT JOIN public.socorristas s ON s.id = ur.socorrista_id
WHERE sec.director_id IS NOT NULL
  AND ur.id = sec.director_id
  AND (
    sec.director_carnet IS NULL
    OR TRIM(sec.director_carnet) = ''
    OR sec.director_socorrista_id IS NULL
  );

-- 3b. Desde socorristas con segundo_cargo_administrativo = 'Director de Seccional'
UPDATE public.seccionales sec
SET
  director = COALESCE(
    NULLIF(TRIM(CONCAT_WS(' ', s.primer_nombre, s.segundo_nombre, s.primer_apellido, s.segundo_apellido)), ''),
    sec.director
  ),
  director_carnet = COALESCE(NULLIF(UPPER(TRIM(s.carnet)), ''), sec.director_carnet),
  director_socorrista_id = COALESCE(sec.director_socorrista_id, s.id)
FROM public.socorristas s
WHERE s.seccional_id = sec.id
  AND lower(TRIM(COALESCE(s.segundo_cargo_administrativo, ''))) = 'director de seccional'
  AND (
    sec.director_carnet IS NULL
    OR TRIM(sec.director_carnet) = ''
    OR sec.director_socorrista_id IS NULL
  );

-- 3c. Desde socorristas con segundo_cargo_administrativo = 'Subdirector de Seccional'
UPDATE public.seccionales sec
SET
  subdirector = COALESCE(
    NULLIF(TRIM(CONCAT_WS(' ', s.primer_nombre, s.segundo_nombre, s.primer_apellido, s.segundo_apellido)), ''),
    sec.subdirector
  ),
  subdirector_carnet = COALESCE(NULLIF(UPPER(TRIM(s.carnet)), ''), sec.subdirector_carnet),
  subdirector_socorrista_id = COALESCE(sec.subdirector_socorrista_id, s.id)
FROM public.socorristas s
WHERE s.seccional_id = sec.id
  AND lower(TRIM(COALESCE(s.segundo_cargo_administrativo, ''))) = 'subdirector de seccional'
  AND (
    sec.subdirector_carnet IS NULL
    OR TRIM(sec.subdirector_carnet) = ''
    OR sec.subdirector_socorrista_id IS NULL
  );

-- 4. Función segura para verificar permisos de gestión de seccionales
CREATE OR REPLACE FUNCTION public.can_manage_seccionales()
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

  IF (v_custom ->> 'edit_seccionales') = 'true' THEN
    RETURN TRUE;
  END IF;

  IF v_role IS NOT NULL AND v_role <> '' THEN
    SELECT COALESCE(rp.permissions, '{}'::jsonb)
    INTO v_role_perms
    FROM public.role_permissions rp
    WHERE lower(rp.role) = v_role
    LIMIT 1;

    IF (v_role_perms ->> 'edit_seccionales') = 'true' THEN
      RETURN TRUE;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_manage_seccionales() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_seccionales() TO authenticated;

-- 5. Políticas RLS en public.seccionales (ocultar seccionales con oculta = true y proteger escritura/borrado)
ALTER TABLE public.seccionales ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins have full access to seccionales" ON public.seccionales;
DROP POLICY IF EXISTS "Authenticated users can read seccionales" ON public.seccionales;
DROP POLICY IF EXISTS "Public can read visible seccionales" ON public.seccionales;
DROP POLICY IF EXISTS "Seccionales visible select authenticated" ON public.seccionales;
DROP POLICY IF EXISTS "Seccionales visible select anon" ON public.seccionales;
DROP POLICY IF EXISTS "Seccionales insert managers" ON public.seccionales;
DROP POLICY IF EXISTS "Seccionales update managers" ON public.seccionales;
DROP POLICY IF EXISTS "Seccionales delete managers" ON public.seccionales;

CREATE POLICY "Seccionales visible select authenticated"
  ON public.seccionales
  FOR SELECT
  TO authenticated
  USING (COALESCE(oculta, FALSE) = FALSE OR public.can_manage_seccionales());

CREATE POLICY "Seccionales visible select anon"
  ON public.seccionales
  FOR SELECT
  TO anon
  USING (COALESCE(oculta, FALSE) = FALSE);

CREATE POLICY "Seccionales insert managers"
  ON public.seccionales
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_seccionales());

CREATE POLICY "Seccionales update managers"
  ON public.seccionales
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_seccionales())
  WITH CHECK (public.can_manage_seccionales());

CREATE POLICY "Seccionales delete managers"
  ON public.seccionales
  FOR DELETE
  TO authenticated
  USING (public.can_manage_seccionales());

GRANT SELECT ON TABLE public.seccionales TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.seccionales TO authenticated;

-- 6. Actualizar RPC get_directores_list() para incluir nombre completo, carnet, socorrista_id y rol
DROP FUNCTION IF EXISTS public.get_directores_list();

CREATE OR REPLACE FUNCTION public.get_directores_list()
RETURNS TABLE (
  id UUID,
  email TEXT,
  primer_nombre TEXT,
  primer_apellido TEXT,
  nombre_completo TEXT,
  carnet TEXT,
  socorrista_id INTEGER,
  role TEXT,
  seccional_id INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesión requerida.';
  END IF;

  RETURN QUERY
  SELECT
    u.id::uuid AS id,
    COALESCE(u.email, '')::text AS email,
    COALESCE(
      NULLIF(TRIM(s.primer_nombre), ''),
      NULLIF(TRIM(r.nombre_usuario), ''),
      NULLIF(TRIM(r.nombre_completo), ''),
      split_part(COALESCE(u.email, ''), '@', 1)
    )::text AS primer_nombre,
    COALESCE(s.primer_apellido, '')::text AS primer_apellido,
    COALESCE(
      NULLIF(TRIM(CONCAT_WS(' ', s.primer_nombre, s.segundo_nombre, s.primer_apellido, s.segundo_apellido)), ''),
      NULLIF(TRIM(r.nombre_completo), ''),
      NULLIF(TRIM(r.nombre_usuario), ''),
      split_part(COALESCE(u.email, ''), '@', 1)
    )::text AS nombre_completo,
    COALESCE(UPPER(TRIM(s.carnet)), '')::text AS carnet,
    s.id::integer AS socorrista_id,
    COALESCE(lower(r.role), '')::text AS role,
    s.seccional_id::integer AS seccional_id
  FROM public.user_roles r
  INNER JOIN auth.users u ON u.id = r.id
  LEFT JOIN public.socorristas s ON s.id = r.socorrista_id
  WHERE lower(COALESCE(r.role, '')) IN ('director', 'subdirector', 'admin', 'jdn')
    AND COALESCE(r.activo, TRUE) = TRUE
  ORDER BY nombre_completo ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_directores_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_directores_list() TO authenticated;

-- 7. RPC segura para eliminar seccional (con conteo de dependencias y desvinculación segura opcional)
CREATE OR REPLACE FUNCTION public.admin_delete_seccional(
  p_seccional_id INTEGER,
  p_force_unlink BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_socorristas INTEGER := 0;
  v_vehiculos INTEGER := 0;
  v_sol_compra INTEGER := 0;
  v_sol_combustible INTEGER := 0;
  v_sol_carnet INTEGER := 0;
  v_total_refs INTEGER := 0;
  v_sec_nombre TEXT;
BEGIN
  IF NOT public.can_manage_seccionales() THEN
    RAISE EXCEPTION 'No tienes permisos para eliminar seccionales.';
  END IF;

  SELECT nombre INTO v_sec_nombre
  FROM public.seccionales
  WHERE id = p_seccional_id;

  IF v_sec_nombre IS NULL THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'deleted', FALSE,
      'message', 'La seccional indicada no existe o ya fue eliminada.'
    );
  END IF;

  IF to_regclass('public.socorristas') IS NOT NULL THEN
    SELECT COUNT(*)::INTEGER INTO v_socorristas
    FROM public.socorristas
    WHERE seccional_id = p_seccional_id;
  END IF;

  IF to_regclass('public.vehiculos') IS NOT NULL THEN
    SELECT COUNT(*)::INTEGER INTO v_vehiculos
    FROM public.vehiculos
    WHERE seccional_id = p_seccional_id;
  END IF;

  IF to_regclass('public.solicitudes_compra') IS NOT NULL THEN
    SELECT COUNT(*)::INTEGER INTO v_sol_compra
    FROM public.solicitudes_compra
    WHERE seccional_id = p_seccional_id;
  END IF;

  IF to_regclass('public.solicitudes_combustible') IS NOT NULL THEN
    SELECT COUNT(*)::INTEGER INTO v_sol_combustible
    FROM public.solicitudes_combustible
    WHERE seccional_id = p_seccional_id;
  END IF;

  IF to_regclass('public.solicitudes_carnet') IS NOT NULL THEN
    SELECT COUNT(*)::INTEGER INTO v_sol_carnet
    FROM public.solicitudes_carnet
    WHERE seccional_id = p_seccional_id;
  END IF;

  v_total_refs := v_socorristas + v_vehiculos + v_sol_compra + v_sol_combustible + v_sol_carnet;

  IF v_total_refs > 0 AND NOT COALESCE(p_force_unlink, FALSE) THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'deleted', FALSE,
      'has_dependencies', TRUE,
      'nombre', v_sec_nombre,
      'counts', jsonb_build_object(
        'socorristas', v_socorristas,
        'vehiculos', v_vehiculos,
        'solicitudes_mantenimiento', v_sol_compra,
        'solicitudes_combustible', v_sol_combustible,
        'solicitudes_carnet', v_sol_carnet,
        'total', v_total_refs
      ),
      'message', 'Esta seccional tiene registros vinculados. Puedes ocultarla para no perder el historial o confirmar la eliminación desvinculando dichos registros.'
    );
  END IF;

  -- Desvincular referencias antes de eliminar
  IF v_socorristas > 0 AND to_regclass('public.socorristas') IS NOT NULL THEN
    UPDATE public.socorristas SET seccional_id = NULL WHERE seccional_id = p_seccional_id;
  END IF;

  IF v_vehiculos > 0 AND to_regclass('public.vehiculos') IS NOT NULL THEN
    UPDATE public.vehiculos SET seccional_id = NULL WHERE seccional_id = p_seccional_id;
  END IF;

  IF v_sol_compra > 0 AND to_regclass('public.solicitudes_compra') IS NOT NULL THEN
    UPDATE public.solicitudes_compra SET seccional_id = NULL WHERE seccional_id = p_seccional_id;
  END IF;

  IF v_sol_combustible > 0 AND to_regclass('public.solicitudes_combustible') IS NOT NULL THEN
    UPDATE public.solicitudes_combustible SET seccional_id = NULL WHERE seccional_id = p_seccional_id;
  END IF;

  IF v_sol_carnet > 0 AND to_regclass('public.solicitudes_carnet') IS NOT NULL THEN
    UPDATE public.solicitudes_carnet SET seccional_id = NULL WHERE seccional_id = p_seccional_id;
  END IF;

  DELETE FROM public.seccionales WHERE id = p_seccional_id;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'deleted', TRUE,
    'nombre', v_sec_nombre,
    'message', 'Seccional eliminada correctamente.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_seccional(INTEGER, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_seccional(INTEGER, BOOLEAN) TO authenticated;

-- 8. Trigger: sincronizar automáticamente nombre completo y carnet si cambia el socorrista vinculado
CREATE OR REPLACE FUNCTION public.sync_seccional_autoridad_from_socorrista()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_carnet TEXT;
BEGIN
  v_full_name := NULLIF(TRIM(CONCAT_WS(' ', NEW.primer_nombre, NEW.segundo_nombre, NEW.primer_apellido, NEW.segundo_apellido)), '');
  v_carnet := NULLIF(UPPER(TRIM(COALESCE(NEW.carnet, ''))), '');

  UPDATE public.seccionales
  SET
    director = COALESCE(v_full_name, director),
    director_carnet = COALESCE(v_carnet, director_carnet)
  WHERE director_socorrista_id = NEW.id;

  UPDATE public.seccionales
  SET
    subdirector = COALESCE(v_full_name, subdirector),
    subdirector_carnet = COALESCE(v_carnet, subdirector_carnet)
  WHERE subdirector_socorrista_id = NEW.id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_seccional_autoridad_from_socorrista ON public.socorristas;
CREATE TRIGGER trg_sync_seccional_autoridad_from_socorrista
  AFTER UPDATE OF primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, carnet
  ON public.socorristas
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_seccional_autoridad_from_socorrista();

NOTIFY pgrst, 'reload schema';
