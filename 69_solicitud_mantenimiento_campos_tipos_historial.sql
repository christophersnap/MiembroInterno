-- ============================================================================
-- MIGRACIÓN 69: SOLICITUD DE MANTENIMIENTO
-- - Renombrado institucional por defecto: Solicitud de Compra -> Solicitud de Mantenimiento
-- - Catálogo editable de Tipos de Solicitud (public.tipos_solicitud_mantenimiento)
-- - Control de visibilidad de campos en Formulario, Correo y PDF (costo, proveedor, etc.)
-- - Verificación y refuerzo de trazabilidad (hora de solicitud, historial de estados,
--   aprobación y finalización) en public.solicitudes_compra
-- ============================================================================

-- 1. Asegurar columnas necesarias en public.solicitudes_compra
ALTER TABLE public.solicitudes_compra
  ADD COLUMN IF NOT EXISTS hora_solicitud TEXT,
  ADD COLUMN IF NOT EXISTS cotizaciones_archivos JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS fecha_aprobacion TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS aprobado_por TEXT,
  ADD COLUMN IF NOT EXISTS fecha_finalizacion TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS finalizado_por TEXT,
  ADD COLUMN IF NOT EXISTS historial_estados JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Asegurar que monto_estimado y proveedor_sugerido permitan NULL (cuando están desactivados en el formulario)
ALTER TABLE public.solicitudes_compra
  ALTER COLUMN monto_estimado DROP NOT NULL,
  ALTER COLUMN proveedor_sugerido DROP NOT NULL;

-- Asegurar que cargo permita valor por defecto si se oculta en el formulario
ALTER TABLE public.solicitudes_compra
  ALTER COLUMN cargo SET DEFAULT 'Solicitante';

-- Asegurar fecha por defecto en zona horaria de El Salvador (UTC-6)
ALTER TABLE public.solicitudes_compra
  ALTER COLUMN fecha_solicitud SET DEFAULT (timezone('America/El_Salvador', NOW()))::DATE;

-- Índices para trazabilidad y consultas de historial
CREATE INDEX IF NOT EXISTS idx_solicitudes_compra_fecha_aprobacion
  ON public.solicitudes_compra (fecha_aprobacion DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_compra_fecha_finalizacion
  ON public.solicitudes_compra (fecha_finalizacion DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_compra_tipo_solicitud
  ON public.solicitudes_compra (tipo_solicitud);

-- 2. Tabla administrable de Tipos de Solicitud de Mantenimiento
CREATE TABLE IF NOT EXISTS public.tipos_solicitud_mantenimiento (
  id BIGSERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  descripcion TEXT,
  requiere_vehiculo BOOLEAN NOT NULL DEFAULT FALSE,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  orden INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tipos_solicitud_mantenimiento_orden
  ON public.tipos_solicitud_mantenimiento (orden ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_tipos_solicitud_mantenimiento_activo
  ON public.tipos_solicitud_mantenimiento (activo);

-- Semilla inicial idempotente con los tipos institucionales actuales
INSERT INTO public.tipos_solicitud_mantenimiento (nombre, descripcion, requiere_vehiculo, activo, orden)
VALUES
  ('Repuestos para Vehículo', 'Repuestos mecánicos, eléctricos o carrocería para ambulancias y unidades', TRUE, TRUE, 1),
  ('Mantenimiento Preventivo de Vehículo', 'Cambio de aceite, filtros, afinado, frenos y revisión programada', TRUE, TRUE, 2),
  ('Reparación Mecánica / Eléctrica Urgente', 'Atención correctiva inmediata para unidad operativa', TRUE, TRUE, 3),
  ('Equipo Médico / Material de Socorro', 'Camillas, botiquines, oxígeno, inmovilizadores y equipo prehospitalario', FALSE, TRUE, 4),
  ('Insumos y Suministros de Oficina', 'Papelería, tóner, artículos administrativos y de coordinación', FALSE, TRUE, 5),
  ('Mantenimiento de Instalaciones', 'Reparaciones eléctricas, fontanería, infraestructura y limpieza de base', FALSE, TRUE, 6),
  ('Uniforme y Equipo de Protección Personal (EPP)', 'Uniformes institucionales, botas, cascos, guantes y chalecos', FALSE, TRUE, 7),
  ('Otro Servicio o Requerimiento', 'Cualquier otro servicio o mantenimiento institucional autorizado', FALSE, TRUE, 8)
ON CONFLICT (nombre) DO NOTHING;

-- 3. Función auxiliar segura para validar permisos de configuración de mantenimiento
CREATE OR REPLACE FUNCTION public.can_manage_mantenimiento_config()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_role TEXT;
  v_perms JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_email = 'christopher.snap@gmail.com' THEN
    RETURN TRUE;
  END IF;

  SELECT lower(COALESCE(role, '')), COALESCE(permisos, '{}'::jsonb)
    INTO v_role, v_perms
  FROM public.usuarios
  WHERE id = v_uid OR lower(COALESCE(email, '')) = v_email
  LIMIT 1;

  IF v_role IN ('admin', 'superadmin', 'administrador') THEN
    RETURN TRUE;
  END IF;

  IF COALESCE((v_perms ->> 'view_compra_plantillas')::BOOLEAN, FALSE)
     OR COALESCE((v_perms ->> 'view_config')::BOOLEAN, FALSE)
     OR COALESCE((v_perms ->> 'edit_solicitudes_compra')::BOOLEAN, FALSE) THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_manage_mantenimiento_config() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_mantenimiento_config() TO authenticated;

-- RLS en public.tipos_solicitud_mantenimiento
ALTER TABLE public.tipos_solicitud_mantenimiento ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tipos_solicitud_mantenimiento_select_auth" ON public.tipos_solicitud_mantenimiento;
CREATE POLICY "tipos_solicitud_mantenimiento_select_auth"
  ON public.tipos_solicitud_mantenimiento
  FOR SELECT
  TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "tipos_solicitud_mantenimiento_insert_mgr" ON public.tipos_solicitud_mantenimiento;
CREATE POLICY "tipos_solicitud_mantenimiento_insert_mgr"
  ON public.tipos_solicitud_mantenimiento
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_mantenimiento_config());

DROP POLICY IF EXISTS "tipos_solicitud_mantenimiento_update_mgr" ON public.tipos_solicitud_mantenimiento;
CREATE POLICY "tipos_solicitud_mantenimiento_update_mgr"
  ON public.tipos_solicitud_mantenimiento
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_mantenimiento_config())
  WITH CHECK (public.can_manage_mantenimiento_config());

DROP POLICY IF EXISTS "tipos_solicitud_mantenimiento_delete_mgr" ON public.tipos_solicitud_mantenimiento;
CREATE POLICY "tipos_solicitud_mantenimiento_delete_mgr"
  ON public.tipos_solicitud_mantenimiento
  FOR DELETE
  TO authenticated
  USING (public.can_manage_mantenimiento_config());

-- 4. Asegurar trigger de trazabilidad de estados en public.solicitudes_compra
CREATE OR REPLACE FUNCTION public.fn_registrar_historial_estado_solicitud()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_actor TEXT;
  v_estado_nuevo TEXT;
  v_estado_anterior TEXT;
  v_comentario TEXT;
  v_entry JSONB;
  v_hist JSONB;
BEGIN
  v_estado_nuevo := COALESCE(NULLIF(TRIM(NEW.estado), ''), 'Pendiente');
  v_hist := COALESCE(NEW.historial_estados, '[]'::jsonb);

  IF TG_OP = 'INSERT' THEN
    IF NEW.hora_solicitud IS NULL OR TRIM(NEW.hora_solicitud) = '' THEN
      NEW.hora_solicitud := TO_CHAR(timezone('America/El_Salvador', v_now), 'HH12:MI AM');
    END IF;

    IF jsonb_typeof(v_hist) <> 'array' OR jsonb_array_length(v_hist) = 0 THEN
      v_actor := COALESCE(
        NULLIF(TRIM(to_jsonb(NEW) ->> 'nombre_solicitante'), ''),
        NULLIF(TRIM(to_jsonb(NEW) ->> 'solicitado_por'), ''),
        'Solicitante'
      );
      v_entry := jsonb_build_object(
        'estado_anterior', NULL,
        'estado_nuevo', v_estado_nuevo,
        'fecha', v_now,
        'usuario_nombre', v_actor,
        'comentario', 'Solicitud registrada'
      );
      NEW.historial_estados := jsonb_build_array(v_entry);
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE: sincronizar fechas de aprobación/finalización y anexar historial si cambió el estado
  v_estado_anterior := COALESCE(NULLIF(TRIM(OLD.estado), ''), 'Pendiente');

  IF lower(v_estado_nuevo) IN ('aprobada', 'aprobado') THEN
    IF NEW.fecha_aprobacion IS NULL THEN
      NEW.fecha_aprobacion := COALESCE(NEW.fecha_autorizacion, v_now);
    END IF;
    IF NEW.aprobado_por IS NULL OR TRIM(NEW.aprobado_por) = '' THEN
      NEW.aprobado_por := COALESCE(NULLIF(TRIM(NEW.autorizado_por), ''), 'Administración');
    END IF;
  END IF;

  IF lower(v_estado_nuevo) IN ('finalizada', 'finalizado', 'entregada', 'entregado') THEN
    IF NEW.fecha_finalizacion IS NULL THEN
      NEW.fecha_finalizacion := v_now;
    END IF;
    IF NEW.finalizado_por IS NULL OR TRIM(NEW.finalizado_por) = '' THEN
      NEW.finalizado_por := COALESCE(NULLIF(TRIM(NEW.autorizado_por), ''), 'Administración');
    END IF;
    IF NEW.fecha_aprobacion IS NULL AND OLD.fecha_aprobacion IS NOT NULL THEN
      NEW.fecha_aprobacion := OLD.fecha_aprobacion;
    END IF;
    IF (NEW.aprobado_por IS NULL OR TRIM(NEW.aprobado_por) = '') AND OLD.aprobado_por IS NOT NULL THEN
      NEW.aprobado_por := OLD.aprobado_por;
    END IF;
  END IF;

  IF v_estado_nuevo IS DISTINCT FROM v_estado_anterior THEN
    IF jsonb_typeof(v_hist) <> 'array' THEN
      v_hist := COALESCE(OLD.historial_estados, '[]'::jsonb);
    END IF;

    IF jsonb_array_length(v_hist) = COALESCE(jsonb_array_length(OLD.historial_estados), 0) THEN
      v_actor := COALESCE(
        NULLIF(TRIM(NEW.finalizado_por), ''),
        NULLIF(TRIM(NEW.aprobado_por), ''),
        NULLIF(TRIM(NEW.autorizado_por), ''),
        'Administración'
      );
      v_comentario := CASE
        WHEN lower(v_estado_nuevo) IN ('rechazada', 'rechazado') THEN NULLIF(TRIM(NEW.motivo_rechazo), '')
        ELSE NULL
      END;

      v_entry := jsonb_build_object(
        'estado_anterior', v_estado_anterior,
        'estado_nuevo', v_estado_nuevo,
        'fecha', v_now,
        'usuario_nombre', v_actor,
        'comentario', v_comentario
      );
      NEW.historial_estados := v_hist || jsonb_build_array(v_entry);
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_solicitudes_compra_historial ON public.solicitudes_compra;
CREATE TRIGGER trg_solicitudes_compra_historial
BEFORE INSERT OR UPDATE ON public.solicitudes_compra
FOR EACH ROW
EXECUTE FUNCTION public.fn_registrar_historial_estado_solicitud();

-- Rellenar hora_solicitud e historial_estados si algún registro antiguo quedó incompleto
UPDATE public.solicitudes_compra
SET hora_solicitud = TO_CHAR(timezone('America/El_Salvador', COALESCE(created_at, NOW())), 'HH12:MI AM')
WHERE hora_solicitud IS NULL OR TRIM(hora_solicitud) = '';

UPDATE public.solicitudes_compra
SET historial_estados = jsonb_build_array(
  jsonb_build_object(
    'estado_anterior', NULL,
    'estado_nuevo', 'Pendiente',
    'fecha', COALESCE(created_at, NOW()),
    'usuario_nombre', COALESCE(NULLIF(TRIM(solicitado_por), ''), 'Solicitante'),
    'comentario', 'Solicitud registrada'
  )
)
WHERE historial_estados IS NULL
   OR jsonb_typeof(historial_estados) <> 'array'
   OR jsonb_array_length(historial_estados) = 0;

-- 5. Claves de configuración en public.configuracion para control de campos en Formulario, Correo y PDF
INSERT INTO public.configuracion (clave, valor)
VALUES
  ('solicitudes_solicitar_costo', 'true'),
  ('solicitudes_solicitar_proveedor', 'true'),
  ('solicitudes_solicitar_vehiculo', 'true'),
  ('solicitudes_solicitar_urgencia', 'true'),
  ('solicitudes_solicitar_cotizaciones', 'true'),
  ('solicitudes_solicitar_cargo', 'true'),
  ('solicitudes_pdf_mostrar_costos', 'true'),
  ('solicitudes_pdf_mostrar_proveedor', 'true'),
  ('solicitudes_pdf_mostrar_vehiculo', 'true'),
  ('solicitudes_pdf_mostrar_urgencia', 'true'),
  ('solicitudes_pdf_mostrar_cotizacion', 'true'),
  ('solicitudes_pdf_mostrar_cargo', 'true'),
  ('solicitudes_pdf_mostrar_fechahora', 'true'),
  ('solicitudes_pdf_mostrar_historial_estados', 'true')
ON CONFLICT (clave) DO NOTHING;

-- Actualizar textos predeterminados solo si continúan con el valor heredado de "Compra"
UPDATE public.configuracion
SET valor = 'HOJA DE SOLICITUD DE MANTENIMIENTO.'
WHERE clave = 'solicitudes_pdf_subtitulo'
  AND upper(TRIM(valor)) IN ('HOJA DE SOLICITUD DE COMPRA.', 'HOJA DE SOLICITUD DE COMPRA', 'HOJA DE SOLICITUD DE COMPRA Y MANTENIMIENTO');

UPDATE public.configuracion
SET valor = 'Solicitud de Mantenimiento: {folio} - {seccional}'
WHERE clave = 'solicitudes_asunto_plantilla'
  AND TRIM(valor) IN (
    'Solicitud de Compra: {folio} - {seccional}',
    'Solicitud de Compra/Mantenimiento - [DIRECTOR] - Seccional [SECCIONAL] - [FECHA]'
  );

UPDATE public.configuracion
SET valor = '¡Confirmamos de recibido tu solicitud de mantenimiento!'
WHERE clave = 'solicitudes_correo_titulo'
  AND TRIM(valor) IN (
    '¡Confirmamos de recibido tu solicitud de compra!',
    '¡Confirmamos de recibido tu solicitud de Compra y Mantenimiento!'
  );

NOTIFY pgrst, 'reload schema';
