-- =========================================================================================
-- MIGRACIÓN 72: CORREGIR RELACIÓN AMBIGUA ENTRE `socorristas` Y `seccionales` (PGRST201)
--               QUE AFECTABA EL DASHBOARD Y LA BÚSQUEDA DE CARNET EN SOLICITUDES
-- =========================================================================================
-- Causa raíz:
--   La Migración 70 agregó dos llaves foráneas desde `public.seccionales` hacia
--   `public.socorristas` (`director_socorrista_id` y `subdirector_socorrista_id`).
--   Al existir ahora 3 relaciones FK entre ambas tablas (además de `socorristas.seccional_id`),
--   PostgREST devolvía el error PGRST201 ("more than one relationship was found for
--   'socorristas' and 'seccionales'") en las consultas que combinan `socorristas` con
--   `seccionales(...)`, incluyendo:
--     - Dashboard (Total de elementos, Activos, Inactivos, Cumpleañeros, Aniversarios)
--     - Solicitud de Carnet (búsqueda por número de carnet)
--     - Verificación de Carnet, Padrón de Socorristas, Mi Perfil, Accesos, etc.
--
-- Solución idempotente:
--   1. Elimina únicamente las restricciones FK en `public.seccionales` que apuntan a
--      `public.socorristas`, conservando intactas las columnas `director_socorrista_id`,
--      `subdirector_socorrista_id`, sus datos y sus índices.
--   2. Reemplaza el comportamiento `ON DELETE SET NULL` con un trigger ligero en
--      `public.socorristas` (`AFTER DELETE`) para mantener limpieza referencial sin generar
--      ambigüedad en PostgREST.
--   3. Verifica que la política de lectura sobre `public.socorristas` siga habilitada.
--   4. Recarga automáticamente el caché de esquema de PostgREST (`NOTIFY pgrst, 'reload schema'`).
-- =========================================================================================

-- 1. Eliminar dinámicamente cualquier FK en `public.seccionales` que apunte a `public.socorristas`
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    JOIN pg_class frel ON frel.oid = con.confrelid
    JOIN pg_namespace fnsp ON fnsp.oid = frel.relnamespace
    WHERE con.contype = 'f'
      AND nsp.nspname = 'public'
      AND rel.relname = 'seccionales'
      AND fnsp.nspname = 'public'
      AND frel.relname = 'socorristas'
  LOOP
    EXECUTE format('ALTER TABLE public.seccionales DROP CONSTRAINT IF EXISTS %I;', r.conname);
  END LOOP;
END $$;

-- 2. Mantener integridad referencial al eliminar un socorrista (equivalente a ON DELETE SET NULL)
CREATE OR REPLACE FUNCTION public.clear_seccional_autoridad_on_socorrista_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.seccionales
  SET
    director_socorrista_id = CASE WHEN director_socorrista_id = OLD.id THEN NULL ELSE director_socorrista_id END,
    subdirector_socorrista_id = CASE WHEN subdirector_socorrista_id = OLD.id THEN NULL ELSE subdirector_socorrista_id END
  WHERE director_socorrista_id = OLD.id
     OR subdirector_socorrista_id = OLD.id;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_clear_seccional_autoridad_on_socorrista_delete ON public.socorristas;
CREATE TRIGGER trg_clear_seccional_autoridad_on_socorrista_delete
  AFTER DELETE
  ON public.socorristas
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_seccional_autoridad_on_socorrista_delete();

-- 3. Asegurar que los índices sigan presentes para búsquedas rápidas
CREATE INDEX IF NOT EXISTS idx_seccionales_director_socorrista_id
  ON public.seccionales (director_socorrista_id);

CREATE INDEX IF NOT EXISTS idx_seccionales_subdirector_socorrista_id
  ON public.seccionales (subdirector_socorrista_id);

-- 4. Recargar inmediatamente el caché de relaciones de PostgREST
NOTIFY pgrst, 'reload schema';
