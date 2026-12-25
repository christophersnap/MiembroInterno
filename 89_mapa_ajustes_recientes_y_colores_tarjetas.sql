-- =============================================================================
-- Migración 89: Ajustes de Mapa en Vivo (ventana de recientes, límites y capa
--               base gratuita sin API key) y Colores Individuales por Tarjeta
--               en Widgets de Emergencias del Dashboard
-- Cruz Verde Salvadoreña · Idempotente y segura (sin pérdida de datos)
-- =============================================================================

BEGIN;

-- 1. Inicializar claves del mapa dentro de estadisticas_emergencias_reporte_config.config
--    ÚNICAMENTE si aún no existen (nunca sobrescribe valores elegidos por el usuario).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'estadisticas_emergencias_reporte_config'
  ) THEN
    UPDATE public.estadisticas_emergencias_reporte_config
    SET config = COALESCE(config, '{}'::jsonb)
      || CASE
           WHEN NOT (COALESCE(config, '{}'::jsonb) ? 'mapaRecentHours')
             THEN jsonb_build_object('mapaRecentHours', 24)
           ELSE '{}'::jsonb
         END
      || CASE
           WHEN NOT (COALESCE(config, '{}'::jsonb) ? 'mapaRecentMaxCount')
             THEN jsonb_build_object('mapaRecentMaxCount', 150)
           ELSE '{}'::jsonb
         END
      || CASE
           WHEN NOT (COALESCE(config, '{}'::jsonb) ? 'mapaMaxMarkers')
             THEN jsonb_build_object('mapaMaxMarkers', 450)
           ELSE '{}'::jsonb
         END
      || CASE
           WHEN NOT (COALESCE(config, '{}'::jsonb) ? 'mapaTileLayer')
             THEN jsonb_build_object('mapaTileLayer', 'osm')
           ELSE '{}'::jsonb
         END
    WHERE NOT (
      COALESCE(config, '{}'::jsonb) ? 'mapaRecentHours'
      AND COALESCE(config, '{}'::jsonb) ? 'mapaRecentMaxCount'
      AND COALESCE(config, '{}'::jsonb) ? 'mapaMaxMarkers'
      AND COALESCE(config, '{}'::jsonb) ? 'mapaTileLayer'
    );

    COMMENT ON COLUMN public.estadisticas_emergencias_reporte_config.config IS
      'Configuración JSONB de Reporte PDF, Consolidado Redes, campos dinámicos API, valueAliases y ajustes de mapa en vivo (mapaRecentHours, mapaRecentMaxCount, mapaMaxMarkers, mapaTileLayer).';
  END IF;
END $$;

-- 2. Documentar soporte en dashboard_builder_settings.config JSONB para:
--    - emergenciaConfig: mapRecentHours, mapRecentMaxCount, mapMaxMarkers, mapTileLayer
--    - customStyle.cardColors: { [cardKey]: { bg, title, value, sub, border } }
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'dashboard_builder_settings'
  ) THEN
    COMMENT ON COLUMN public.dashboard_builder_settings.config IS
      'Configuración JSONB de secciones del Dashboard. Soporta estadisticas_emergencias_widget con overrides de mapa (mapRecentHours, mapRecentMaxCount, mapMaxMarkers, mapTileLayer), estilos globales (customStyle), etiquetas (customStyle.customLabels) y colores individuales por tarjeta/fila (customStyle.cardColors).';
  END IF;
END $$;

-- 3. Actualizar estadísticas del optimizador para ambas tablas si existen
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
