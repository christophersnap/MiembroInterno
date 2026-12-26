-- =============================================================================
-- Migración 91: Filtro fijo inicial de Estadísticas (optimización de carga API)
--               y documentación de bloques visibles para campos adicionales
-- Cruz Verde Salvadoreña · Idempotente y segura (sin sobrescribir ajustes)
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'estadisticas_emergencias_reporte_config'
  ) THEN
    -- Inicializar únicamente si las claves aún no existen dentro del JSONB config
    UPDATE public.estadisticas_emergencias_reporte_config
    SET config = COALESCE(config, '{}'::jsonb)
      || CASE
           WHEN NOT (COALESCE(config, '{}'::jsonb) ? 'defaultFilterPreset')
             THEN jsonb_build_object('defaultFilterPreset', 'todo')
           ELSE '{}'::jsonb
         END
      || CASE
           WHEN NOT (COALESCE(config, '{}'::jsonb) ? 'defaultFechaInicio')
             THEN jsonb_build_object('defaultFechaInicio', '')
           ELSE '{}'::jsonb
         END
      || CASE
           WHEN NOT (COALESCE(config, '{}'::jsonb) ? 'defaultFechaFin')
             THEN jsonb_build_object('defaultFechaFin', '')
           ELSE '{}'::jsonb
         END
      || CASE
           WHEN NOT (COALESCE(config, '{}'::jsonb) ? 'defaultSendToApi')
             THEN jsonb_build_object('defaultSendToApi', true)
           ELSE '{}'::jsonb
         END
    WHERE NOT (
      COALESCE(config, '{}'::jsonb) ? 'defaultFilterPreset'
      AND COALESCE(config, '{}'::jsonb) ? 'defaultFechaInicio'
      AND COALESCE(config, '{}'::jsonb) ? 'defaultFechaFin'
      AND COALESCE(config, '{}'::jsonb) ? 'defaultSendToApi'
    );

    COMMENT ON COLUMN public.estadisticas_emergencias_reporte_config.config IS
      'Configuración JSONB de Reporte PDF, Lámina Digital Redes, campos adicionales visibles en bloques (extraFieldsPdf/extraFieldsRedes), valueAliases, mapa en vivo y filtro fijo inicial (defaultFilterPreset, defaultFechaInicio, defaultFechaFin, defaultSendToApi).';
  END IF;
END $$;

COMMIT;
