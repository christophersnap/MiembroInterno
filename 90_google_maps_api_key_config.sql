-- =============================================================================
-- Migración 90: Registro para clave pública de Google Maps (Maps JavaScript API)
-- Cruz Verde Salvadoreña · Idempotente y segura (sin sobrescribir valores)
-- =============================================================================
-- Permite que las compilaciones estáticas desplegadas por GitHub -> Hostinger
-- (sin acceso a .env en el servidor) lean la clave pública restringida por
-- dominio (HTTP referrer) desde public.configuracion cuando no exista
-- VITE_GOOGLE_MAPS_API_KEY en tiempo de compilación.
--
-- IMPORTANTE: Usa únicamente una clave de navegador restringida en Google Cloud
-- Console a "Sitios web" (ej. https://cruzverdesv.org/*) y a "Maps JavaScript API".
-- NUNCA guardes claves privadas de servidor aquí.

INSERT INTO public.configuracion (clave, valor)
VALUES ('google_maps_api_key', '')
ON CONFLICT (clave) DO NOTHING;

-- Para guardar o actualizar tu clave desde Supabase -> SQL Editor, ejecuta:
-- INSERT INTO public.configuracion (clave, valor)
-- VALUES ('google_maps_api_key', 'TU_CLAVE_PUBLICA_DE_GOOGLE_MAPS')
-- ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, updated_at = NOW();
