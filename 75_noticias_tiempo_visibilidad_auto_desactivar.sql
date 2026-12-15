-- ============================================================================
-- MIGRACIÓN 75: Tiempo de visibilidad y auto-desactivación de Noticias Banner
-- Cruz Verde Salvadoreña - Sistema Institucional
-- Fecha: 2026-12-14
-- 100% Idempotente y segura para re-ejecución en Supabase SQL Editor
-- ============================================================================

-- 1. Agregar columnas de duración y fecha/hora de expiración a noticias_banner
ALTER TABLE IF EXISTS public.noticias_banner
  ADD COLUMN IF NOT EXISTS duracion_horas INTEGER NULL,
  ADD COLUMN IF NOT EXISTS expira_en TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_noticias_banner_expira_en
  ON public.noticias_banner (expira_en)
  WHERE expira_en IS NOT NULL;

-- 2. Actualizar política SELECT para que usuarios regulares solo vean noticias activas y vigentes
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'noticias_banner'
  ) THEN
    DROP POLICY IF EXISTS "Usuarios autenticados pueden ver noticias activas" ON public.noticias_banner;
    CREATE POLICY "Usuarios autenticados pueden ver noticias activas"
      ON public.noticias_banner
      FOR SELECT
      TO authenticated
      USING (
        (activo = true AND (expira_en IS NULL OR expira_en > timezone('utc'::text, now())))
        OR (auth.jwt() ->> 'email') = 'christopher.snap@gmail.com'
        OR EXISTS (
          SELECT 1
          FROM public.user_roles ur
          LEFT JOIN public.role_permissions rp ON rp.role = ur.role
          WHERE ur.id = auth.uid()
            AND (
              ur.role IN ('admin', 'superadmin')
              OR COALESCE((ur.custom_permissions->>'view_noticias_ajustes')::boolean, false) = true
              OR COALESCE((ur.custom_permissions->>'edit_noticias_banner')::boolean, false) = true
              OR COALESCE((rp.permissions->>'view_noticias_ajustes')::boolean, false) = true
              OR COALESCE((rp.permissions->>'edit_noticias_banner')::boolean, false) = true
            )
        )
      );
  END IF;
END $$;

-- 3. RPC SECURITY DEFINER para desactivar automáticamente noticias cuya vigencia ya expiró
CREATE OR REPLACE FUNCTION public.desactivar_noticias_expiradas()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'noticias_banner'
  ) THEN
    RETURN 0;
  END IF;

  UPDATE public.noticias_banner
  SET activo = false,
      updated_at = timezone('utc'::text, now())
  WHERE activo = true
    AND expira_en IS NOT NULL
    AND expira_en <= timezone('utc'::text, now());

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.desactivar_noticias_expiradas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.desactivar_noticias_expiradas() TO authenticated;

-- 4. Recargar esquema de PostgREST
NOTIFY pgrst, 'reload schema';
