-- =============================================================================
-- Migración 88: Alias de Valores API, Grupos Etarios El Salvador,
--               Mapa en Vivo de Emergencias y Estilos/Textos por Widget
-- Cruz Verde Salvadoreña · Idempotente y segura (sin pérdida de datos)
-- =============================================================================

BEGIN;

-- 1. Asegurar clave `valueAliases` dentro de estadisticas_emergencias_reporte_config.config
--    (sin sobrescribir configuraciones ni alias ya guardados por el usuario).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'estadisticas_emergencias_reporte_config'
  ) THEN
    UPDATE public.estadisticas_emergencias_reporte_config
    SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object(
      'valueAliases',
      COALESCE(config -> 'valueAliases', '{}'::jsonb)
    )
    WHERE NOT (COALESCE(config, '{}'::jsonb) ? 'valueAliases');

    COMMENT ON COLUMN public.estadisticas_emergencias_reporte_config.config IS
      'Configuración JSONB de Reporte PDF, Consolidado Redes, campos dinámicos API y valueAliases (alias de nombres de valores recibidos de la API).';
  END IF;
END $$;

-- 2. Documentar soporte en dashboard_builder_settings.config JSONB para:
--    - emergenciaConfig.metricMode = "mapa_en_vivo"
--    - customStyle (colores individuales por widget)
--    - customStyle.customLabels (textos internos personalizados por widget)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'dashboard_builder_settings'
  ) THEN
    COMMENT ON COLUMN public.dashboard_builder_settings.config IS
      'Configuración JSONB de secciones del Dashboard. Soporta widgets estadisticas_emergencias_widget (incluyendo metricMode=mapa_en_vivo) y estilos/textos individuales por widget en section.customStyle y section.customStyle.customLabels.';
  END IF;
END $$;

-- 3. Reforzar estadísticas del optimizador para ambas tablas si existen
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'estadisticas_emergencias_reporte_config'
  ) THEN
    EXECUTE 'ANALYZE public.estadisticas_emergencias_reporte_config';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'dashboard_builder_settings'
  ) THEN
    EXECUTE 'ANALYZE public.dashboard_builder_settings';
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
