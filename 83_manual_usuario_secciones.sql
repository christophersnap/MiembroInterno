-- =========================================================================================
-- MIGRACIÓN 83: MANUAL DE USUARIO INTERACTIVO POR NIVEL DE ACCESO
--               (Secciones editables, texto enriquecido, imágenes y PDF adjunto)
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Qué realiza esta migración (100% idempotente, NO borra datos existentes):
-- 1. Crea la tabla `public.manual_usuario_secciones` con:
--      - `slug` único, `titulo`, `resumen`, `categoria`, `icono`, `orden`, `activo`
--      - `contenido_html`: contenido enriquecido (encabezados, listas, tablas, citas, imágenes)
--      - `imagenes`: JSONB array de imágenes de apoyo `[{ id, url, titulo, descripcion }]`
--      - `pdf_url`, `pdf_nombre`: PDF opcional adjunto para ver dentro del sitio o descargar
--      - `roles_permitidos`: TEXT[] (ej. ['todos'], ['director','admin'], ['socorrista'])
--      - `permisos_requeridos`: TEXT[] opcional (ej. ['view_solicitudes_carnet'])
--      - `updated_by_nombre`, `created_at`, `updated_at`
-- 2. Configura índices y trigger automático de `updated_at`.
-- 3. Habilita Row Level Security (RLS):
--      - Lectura: usuarios autenticados leen secciones activas; admin/superadmin leen todas.
--      - Escritura (INSERT/UPDATE/DELETE): exclusivamente usuarios con rol admin/superadmin.
-- 4. Inserta secciones base iniciales con `ON CONFLICT (slug) DO NOTHING`.
-- 5. Recarga el esquema de PostgREST.
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. TABLA public.manual_usuario_secciones
-- -----------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manual_usuario_secciones (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  titulo TEXT NOT NULL,
  resumen TEXT,
  categoria TEXT NOT NULL DEFAULT 'Primeros Pasos',
  icono TEXT NOT NULL DEFAULT 'book',
  contenido_html TEXT NOT NULL DEFAULT '',
  imagenes JSONB NOT NULL DEFAULT '[]'::jsonb,
  pdf_url TEXT,
  pdf_nombre TEXT,
  roles_permitidos TEXT[] NOT NULL DEFAULT ARRAY['todos']::TEXT[],
  permisos_requeridos TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  orden INTEGER NOT NULL DEFAULT 10,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by_nombre TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_manual_usuario_orden
  ON public.manual_usuario_secciones (activo, orden ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_manual_usuario_categoria
  ON public.manual_usuario_secciones (categoria);

-- Asegurar columnas si la tabla hubiera sido creada previamente con un esquema parcial
ALTER TABLE public.manual_usuario_secciones
  ADD COLUMN IF NOT EXISTS resumen TEXT,
  ADD COLUMN IF NOT EXISTS categoria TEXT NOT NULL DEFAULT 'Primeros Pasos',
  ADD COLUMN IF NOT EXISTS icono TEXT NOT NULL DEFAULT 'book',
  ADD COLUMN IF NOT EXISTS contenido_html TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS imagenes JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS pdf_url TEXT,
  ADD COLUMN IF NOT EXISTS pdf_nombre TEXT,
  ADD COLUMN IF NOT EXISTS roles_permitidos TEXT[] NOT NULL DEFAULT ARRAY['todos']::TEXT[],
  ADD COLUMN IF NOT EXISTS permisos_requeridos TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS orden INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS updated_by_nombre TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- -----------------------------------------------------------------------------------------
-- 2. TRIGGER DE updated_at
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_touch_manual_usuario_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_manual_usuario_updated_at ON public.manual_usuario_secciones;
CREATE TRIGGER trg_manual_usuario_updated_at
  BEFORE UPDATE ON public.manual_usuario_secciones
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_touch_manual_usuario_updated_at();

-- -----------------------------------------------------------------------------------------
-- 3. FUNCIÓN AUXILIAR Y POLÍTICAS RLS
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_is_manual_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT lower(trim(COALESCE(ur.role, '')))
  INTO v_role
  FROM public.user_roles ur
  WHERE ur.id = auth.uid()
  LIMIT 1;

  RETURN v_role IN ('admin', 'superadmin', 'super_admin');
END;
$$;

ALTER TABLE public.manual_usuario_secciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "manual_select_authenticated" ON public.manual_usuario_secciones;
CREATE POLICY "manual_select_authenticated"
  ON public.manual_usuario_secciones
  FOR SELECT
  TO authenticated
  USING (activo = TRUE OR public.fn_is_manual_admin());

DROP POLICY IF EXISTS "manual_insert_admin" ON public.manual_usuario_secciones;
CREATE POLICY "manual_insert_admin"
  ON public.manual_usuario_secciones
  FOR INSERT
  TO authenticated
  WITH CHECK (public.fn_is_manual_admin());

DROP POLICY IF EXISTS "manual_update_admin" ON public.manual_usuario_secciones;
CREATE POLICY "manual_update_admin"
  ON public.manual_usuario_secciones
  FOR UPDATE
  TO authenticated
  USING (public.fn_is_manual_admin())
  WITH CHECK (public.fn_is_manual_admin());

DROP POLICY IF EXISTS "manual_delete_admin" ON public.manual_usuario_secciones;
CREATE POLICY "manual_delete_admin"
  ON public.manual_usuario_secciones
  FOR DELETE
  TO authenticated
  USING (public.fn_is_manual_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.manual_usuario_secciones TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.manual_usuario_secciones_id_seq TO authenticated;

-- -----------------------------------------------------------------------------------------
-- 4. CONTENIDO INICIAL (SEGURO CON ON CONFLICT DO NOTHING)
-- -----------------------------------------------------------------------------------------
INSERT INTO public.manual_usuario_secciones
  (slug, titulo, resumen, categoria, icono, contenido_html, roles_permitidos, permisos_requeridos, orden, activo, updated_by_nombre)
VALUES
  (
    'bienvenida-acceso',
    'Bienvenida y Acceso al Sistema',
    'Cómo iniciar sesión, navegar por el menú lateral y consultar tus permisos activos.',
    'Primeros Pasos',
    'compass',
    '<h2>Bienvenido al Sistema Institucional</h2><p>Esta guía reúne paso a paso el funcionamiento de cada módulo disponible según tu <strong>nivel de acceso</strong>. Utiliza el índice lateral o el buscador para encontrar rápidamente la sección que necesitas.</p><h3>Cómo iniciar sesión</h3><ol><li>Ingresa con tu correo electrónico o tu número de carnet y contraseña registrada.</li><li>Si el sistema solicita un cambio obligatorio de contraseña en tu primer acceso, define una clave segura de al menos 8 caracteres.</li><li>Para miembros extranjeros con residencia en El Salvador, el registro valida el documento registrado (pasaporte o número de residencia).</li></ol><h3>Navegación principal</h3><ul><li>El menú lateral organiza tus módulos por categoría: <strong>Principal</strong>, <strong>Operaciones</strong>, <strong>Gestión &amp; Logística</strong>, <strong>Credenciales</strong> y <strong>Sistema</strong>.</li><li>Solo verás las opciones habilitadas para tu rol o permisos asignados.</li><li>Desde tu nombre de usuario en la barra inferior puedes revisar <em>Mis Accesos</em> o cerrar sesión de forma segura.</li></ul><blockquote>Consejo: Si necesitas un permiso adicional para una gestión específica, comunícate con la administración o envía una solicitud desde el módulo de <strong>Soporte</strong>.</blockquote>',
    ARRAY['todos']::TEXT[],
    ARRAY[]::TEXT[],
    10,
    TRUE,
    'Admin'
  ),
  (
    'mi-perfil-carnet-digital',
    'Mi Perfil y Carnet Digital',
    'Actualiza tu fotografía, datos personales, ficha institucional y visualiza tu carnet.',
    'Primeros Pasos',
    'user',
    '<h2>Gestión de tu Perfil Personal</h2><p>En la pestaña <strong>Mi Perfil</strong> puedes consultar tu información registrada como socorrista, cursos, méritos, contacto de emergencia y tu historial de carnets.</p><h3>Actualizar información</h3><ol><li>Revisa que tus nombres y apellidos coincidan exactamente con tu DUI o documento de residencia.</li><li>Si solicitas un cambio de datos o fotografía, este quedará pendiente de aprobación antes de reflejarse en tu expediente oficial.</li><li>Si tu estado institucional aparece como <em>Inactivo</em>, únicamente tendrás acceso a tu perfil hasta regularizar tu situación.</li></ol><h3>Recomendaciones para tu fotografía</h3><ul><li>Rostro centrado, iluminación uniforme y sin gorra, lentes oscuros ni filtros.</li><li>Portar el uniforme oficial limpio y en posición frontal.</li><li>Cuando la herramienta lo solicite, puedes recortar y ajustar brillo o contraste antes de enviar.</li></ul>',
    ARRAY['todos']::TEXT[],
    ARRAY[]::TEXT[],
    20,
    TRUE,
    'Admin'
  ),
  (
    'solicitar-carnet-oficial',
    'Cómo Solicitar tu Carnet Oficial',
    'Pasos para enviar una solicitud individual o corregir una solicitud observada.',
    'Credenciales y Carnet',
    'id-card',
    '<h2>Solicitud de Carnet Oficial</h2><p>Desde la opción <strong>Solicitar Carnet</strong> puedes tramitar tu emisión inicial, renovación o reposición (sujeto a los permisos habilitados por la administración).</p><h3>Enviar una nueva solicitud</h3><ol><li>Verifica tu número de carnet y tus nombres completos según documento oficial.</li><li>Selecciona el tipo de solicitud (<em>Nuevo</em>, <em>Cambio</em> o <em>Reposición</em>) e indica el motivo si aplica.</li><li>Sube o toma tu fotografía oficial y revisa el análisis automático de calidad.</li><li>Confirma el envío para que quede registrada en estado <strong>Pendiente</strong>.</li></ol><h3>Seguimiento y correcciones</h3><ul><li>El sistema conserva siempre la <strong>fecha original de solicitud</strong>, incluso si la solicitud es observada y luego corregida.</li><li>Si tu solicitud aparece como <strong>Observada</strong>, abre el detalle para leer la observación exacta, realiza el ajuste solicitado y reenvía la corrección.</li><li>Todo el historial de estados y observaciones queda guardado cronológicamente para consulta.</li><li>Por privacidad, las acciones realizadas por el administrador se muestran únicamente bajo el nombre <strong>Admin</strong>.</li></ul>',
    ARRAY['todos']::TEXT[],
    ARRAY['view_solicitar_carnet']::TEXT[],
    30,
    TRUE,
    'Admin'
  ),
  (
    'verificar-carnet-qr',
    'Verificar Autenticidad de Carnets (QR)',
    'Cómo validar un carnet oficial escaneando el código QR o ingresando su código.',
    'Credenciales y Carnet',
    'shield',
    '<h2>Verificación de Credenciales</h2><p>El módulo <strong>Verificar Carnet</strong> permite confirmar en segundos si una credencial física o digital pertenece a un elemento activo y autorizado.</p><ol><li>Abre la pestaña <strong>Verificar Carnet</strong> o escanea el código QR del carnet con la cámara del dispositivo.</li><li>Compara el nombre, fotografía, número de carnet, seccional y estado de membresía.</li><li>Si el documento aparece como <em>Inactivo</em> o no coincide con el portador, repórtalo inmediatamente a la dirección correspondiente.</li></ol>',
    ARRAY['todos']::TEXT[],
    ARRAY['view_verificar_carnet']::TEXT[],
    40,
    TRUE,
    'Admin'
  ),
  (
    'noticias-anuncios-archivos',
    'Noticias, Anuncios y Archivos',
    'Consulta comunicados institucionales, reglamentos y documentos descargables.',
    'Primeros Pasos',
    'megaphone',
    '<h2>Comunicación y Documentos Oficiales</h2><p>Mantente al día con los avisos oficiales publicados para tu seccional o para toda la institución.</p><ul><li><strong>Noticias:</strong> Artículos destacados, campañas y coberturas institucionales visibles desde el inicio y el banner principal.</li><li><strong>Anuncios:</strong> Comunicados internos dirigidos según tu rol, seccional o usuario.</li><li><strong>Archivos:</strong> Repositorio central de reglamentos, formatos, guías y documentos oficiales disponibles para consulta y descarga.</li></ul>',
    ARRAY['todos']::TEXT[],
    ARRAY[]::TEXT[],
    50,
    TRUE,
    'Admin'
  ),
  (
    'soporte-incidencias',
    'Soporte Técnico y Reporte de Incidencias',
    'Cómo reportar errores del sistema, adjuntar capturas y dar seguimiento al ticket.',
    'Primeros Pasos',
    'lifebuoy',
    '<h2>Mesa de Soporte</h2><p>Si detectas algún error, necesitas ayuda con un trámite o requieres ajustes en tu cuenta, utiliza la pestaña <strong>Soporte</strong> o el botón flotante de acceso rápido.</p><ol><li>Selecciona el tipo de caso (<em>Sistema</em>, <em>Usuario</em>, <em>Carnet</em>, etc.).</li><li>Describe brevemente el problema indicando en qué pantalla ocurrió.</li><li>Adjunta una o más capturas de pantalla para agilizar la solución.</li><li>Podrás consultar el estado de tu reporte (<em>Pendiente</em>, <em>En revisión</em> o <em>Finalizado</em>) y la respuesta agregada.</li></ol>',
    ARRAY['todos']::TEXT[],
    ARRAY['view_soporte']::TEXT[],
    60,
    TRUE,
    'Admin'
  ),
  (
    'gestion-socorristas-directorio',
    'Gestión de Socorristas, Cursos y Directorio',
    'Consulta y administra el padrón de elementos de tu seccional, cargos y especialidades.',
    'Operaciones',
    'users',
    '<h2>Socorristas y Estructura Operativa</h2><p>Los usuarios con alcance seccional o global pueden consultar y actualizar el personal autorizado, filtrar por departamento o seccional y revisar su expediente.</p><ul><li><strong>Socorristas / Mi Seccional:</strong> Lista de elementos con búsqueda por nombre, carnet, cargo y estado.</li><li><strong>Nuevo Socorrista:</strong> Permite seleccionar nacionalidad (El Salvador con DUI/carnet de minoridad, o extranjero con pasaporte/residencia).</li><li><strong>Méritos y Premios:</strong> Los registros en el panel principal se ordenan por la fecha real del acontecimiento o misión.</li><li><strong>Directorio y Seccionales:</strong> Permite filtrar automáticamente seccionales por departamento.</li></ul>',
    ARRAY['director', 'operador', 'admin']::TEXT[],
    ARRAY['view_socorristas', 'view_directorio']::TEXT[],
    70,
    TRUE,
    'Admin'
  ),
  (
    'solicitudes-combustible',
    'Solicitudes de Combustible',
    'Creación, seguimiento, impresión de comprobantes y reglas de cierre de solicitudes.',
    'Logística y Solicitudes',
    'fuel',
    '<h2>Trámite de Combustible</h2><p>Desde <strong>Combustible</strong> o el centro unificado de <strong>Solicitudes</strong> puedes registrar y supervisar pedidos de combustible para las unidades asignadas.</p><h3>Estados y cierre</h3><ul><li>Por defecto, los filtros activos muestran las solicitudes en proceso (ocultando las finalizadas o canceladas).</li><li>Para consultar registros cerrados, cambia explícitamente el filtro a <strong>Finalizadas</strong> o <strong>Canceladas</strong>.</li><li>Una vez finalizada o cancelada, la solicitud queda bloqueada: solo se puede <strong>Solicitar reactivación</strong> para que el usuario autorizado (por defecto Admin) la reabra.</li></ul>',
    ARRAY['director', 'operador', 'admin']::TEXT[],
    ARRAY['view_solicitudes_combustible']::TEXT[],
    80,
    TRUE,
    'Admin'
  ),
  (
    'solicitudes-mantenimiento',
    'Solicitudes de Mantenimiento y Compras',
    'Registro de requerimientos para vehículos o equipo, cotizaciones e historial.',
    'Logística y Solicitudes',
    'wrench',
    '<h2>Mantenimiento y Compras</h2><p>Gestiona solicitudes de reparación, repuestos, insumos o mantenimiento de unidades y equipos institucionales.</p><ol><li>Completa los datos de la unidad o equipo, tipo de servicio y justificación.</li><li>Adjunta cotizaciones o fotografías de respaldo cuando sea necesario.</li><li>Consulta el historial de estados y descarga el documento PDF oficial cuando la solicitud avance.</li><li>Las solicitudes finalizadas o canceladas requieren autorización para reactivarse.</li></ol>',
    ARRAY['director', 'operador', 'admin']::TEXT[],
    ARRAY['view_solicitudes_compra']::TEXT[],
    90,
    TRUE,
    'Admin'
  ),
  (
    'gestion-solicitudes-carnet',
    'Revisión de Solicitudes de Carnet',
    'Acciones individuales y en lote, observaciones, historial y filtros avanzados.',
    'Logística y Solicitudes',
    'clipboard',
    '<h2>Gestión de Solicitudes de Carnet</h2><p>Según el alcance configurado (<em>por usuario</em>, <em>por seccional</em> o <em>global</em>), podrás revisar las solicitudes entrantes y validar cargo institucional, especialidades y fotografía.</p><h3>Funciones clave</h3><ul><li><strong>Acciones en lote:</strong> Selecciona varias solicitudes activas para aprobar, poner en revisión, observar o cerrar simultáneamente.</li><li><strong>Orden y rango de fechas:</strong> Ordena por pendientes, últimos solicitados o filtra por mes, semana o rango personalizado.</li><li><strong>Observaciones e historial:</strong> Todas las observaciones previas y correcciones se guardan en la línea de tiempo y mantienen siempre la fecha de solicitud original.</li><li><strong>Privacidad del administrador:</strong> Las acciones ejecutadas por cuentas de administrador se muestran como <strong>Admin</strong> sin revelar correo ni nombre personal.</li></ul>',
    ARRAY['director', 'operador', 'admin']::TEXT[],
    ARRAY['view_solicitudes_carnet']::TEXT[],
    100,
    TRUE,
    'Admin'
  ),
  (
    'generar-carnet-oficial',
    'Generador de Carnet Oficial y Guidelines',
    'Uso de plantillas, ajuste de textos y fotos, guías de alineación y cambio de estado.',
    'Credenciales y Carnet',
    'printer',
    '<h2>Generación Oficial de Credenciales</h2><p>En <strong>Carnet Oficial</strong> se preparan las credenciales listas para impresión a partir de las solicitudes aprobadas.</p><h3>Herramienta Guidelines</h3><ul><li>Haz clic en el botón <strong>Guidelines</strong> en la parte superior de la vista previa para activar o desactivar líneas de referencia horizontales y verticales.</li><li>Arrastra cada línea sobre el carnet para alinear elementos con precisión usando porcentajes (X / Y).</li><li>Puedes agregar más guías, usar presets de centro o márgenes, cambiar su color o bloquearlas; nunca se imprimen en el archivo final.</li></ul><h3>Cambio de estado al generar</h3><p>Al presionar <strong>Generar Carnet</strong>, un modal te preguntará a qué estado deseas mover la solicitud asociada (por ejemplo <em>En impresión</em>, <em>Lista para entrega</em>, <em>Completado</em> o mantener el estado actual).</p>',
    ARRAY['operador', 'admin']::TEXT[],
    ARRAY['view_carnet']::TEXT[],
    110,
    TRUE,
    'Admin'
  ),
  (
    'accesos-roles-configuracion',
    'Control de Accesos, Roles y Configuración',
    'Administración de permisos, fondos de fotografía, manual de usuario y ajustes globales.',
    'Administración del Sistema',
    'settings',
    '<h2>Administración Global (Solo Admin)</h2><p>Desde <strong>Accesos</strong> y <strong>Configuración</strong> se administran las políticas de seguridad y el comportamiento de todo el sistema.</p><ul><li><strong>Roles y permisos:</strong> Define qué módulos y alcance (<em>usuario</em>, <em>seccional</em> o <em>global</em>) tiene cada rol o usuario individual.</li><li><strong>Solicitud de carnet:</strong> Configura qué tipos de usuario pueden solicitar carnet, si se permite sin iniciar sesión y el mensaje personalizado cuando esté restringido.</li><li><strong>Reactivación de solicitudes cerradas:</strong> Por defecto, únicamente Admin puede reactivar solicitudes finalizadas o canceladas.</li><li><strong>Fondo personalizado de fotos:</strong> Configura el fondo institucional opcional para el recorte automático de fotografías de carnet.</li><li><strong>Manual de Usuario:</strong> Edita secciones, texto enriquecido, imágenes de apoyo, PDF adjuntos y niveles de acceso directamente desde la pestaña <strong>Manual de Usuario</strong>.</li></ul>',
    ARRAY['admin']::TEXT[],
    ARRAY['view_accesos', 'view_config']::TEXT[],
    120,
    TRUE,
    'Admin'
  )
ON CONFLICT (slug) DO NOTHING;

-- -----------------------------------------------------------------------------------------
-- 5. REFRESCAR ESQUEMA DE POSTGREST
-- -----------------------------------------------------------------------------------------
ANALYZE public.manual_usuario_secciones;
NOTIFY pgrst, 'reload schema';
