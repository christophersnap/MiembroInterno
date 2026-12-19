-- =========================================================================================
-- MIGRACIÓN 81: HISTORIAL COMPLETO DE ESTADOS, OBSERVACIONES Y FECHA ORIGINAL
--               EN SOLICITUDES DE CARNET
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Qué realiza esta migración (100% idempotente, NO borra ni pierde registros existentes):
-- 1. Agrega columnas de trazabilidad histórica a `public.solicitudes_carnet`:
--      - `historial_estados JSONB NOT NULL DEFAULT '[]'::jsonb`: bitácora cronológica de
--        creación, observaciones, correcciones, cambios de estado, impresión, entrega,
--        cancelación y reactivaciones (preservando siempre qué observación existía cuando
--        se realizó una corrección).
--      - `fecha_solicitud_original TIMESTAMPTZ`: conserva inmutable la fecha/hora de la
--        solicitud original. Al corregir/reenviar una solicitud observada o rechazada,
--        `fecha_solicitud` mantiene la fecha original (ya no se sobrescribe).
--      - `ultima_observacion TEXT`, `ultima_observacion_at TIMESTAMPTZ`,
--        `ultima_observacion_por TEXT`, `fue_observada BOOLEAN`,
--        `total_observaciones INTEGER`, `total_correcciones INTEGER`.
-- 2. Realiza backfill seguro de registros existentes sin alterar datos ya guardados.
-- 3. Instala el trigger `trg_solicitudes_carnet_historial` (`BEFORE INSERT OR UPDATE`)
--    que captura automáticamente todo cambio de estado u observación, impide perder la
--    fecha original al corregir y registra cada evento con usuario y hora oficial.
-- 4. Actualiza las funciones RPC:
--      - `public.corregir_solicitud_carnet(...)`: conserva `fecha_solicitud` original,
--        preserva la observación resuelta en `ultima_observacion` y registra en
--        `historial_estados` tanto la observación previa como los cambios realizados.
--      - `public.cancelar_solicitud_carnet(...)`: registra la cancelación en
--        `historial_estados` con motivo y responsable.
--      - `public.solicitar_reactivacion_solicitud(...)` y
--        `public.reactivar_solicitud_cerrada(...)`: también registran los eventos de
--        reactivación en `solicitudes_carnet.historial_estados`.
-- 5. Recarga el esquema de PostgREST.
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. COLUMNAS EN public.solicitudes_carnet
-- -----------------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.solicitudes_carnet') IS NOT NULL THEN
    ALTER TABLE public.solicitudes_carnet
      ADD COLUMN IF NOT EXISTS nota_correccion TEXT,
      ADD COLUMN IF NOT EXISTS fecha_correccion TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS motivo_cancelacion TEXT,
      ADD COLUMN IF NOT EXISTS cancelado_por TEXT,
      ADD COLUMN IF NOT EXISTS fecha_cancelacion TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS fecha_completado TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS completado_por TEXT,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now(),
      ADD COLUMN IF NOT EXISTS historial_estados JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS fecha_solicitud_original TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS ultima_observacion TEXT,
      ADD COLUMN IF NOT EXISTS ultima_observacion_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS ultima_observacion_por TEXT,
      ADD COLUMN IF NOT EXISTS fue_observada BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS total_observaciones INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS total_correcciones INTEGER NOT NULL DEFAULT 0;

    CREATE INDEX IF NOT EXISTS idx_solicitudes_carnet_fecha_original
      ON public.solicitudes_carnet (fecha_solicitud_original DESC);

    CREATE INDEX IF NOT EXISTS idx_solicitudes_carnet_fue_observada
      ON public.solicitudes_carnet (fue_observada)
      WHERE fue_observada = TRUE;
  END IF;
END $$;

-- -----------------------------------------------------------------------------------------
-- 2. BACKFILL SEGURO DE REGISTROS EXISTENTES EN public.solicitudes_carnet
-- -----------------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.solicitudes_carnet') IS NOT NULL THEN
    -- 2.1 Poblar fecha_solicitud_original desde fecha_solicitud
    UPDATE public.solicitudes_carnet
    SET fecha_solicitud_original = COALESCE(fecha_solicitud, updated_at, now())
    WHERE fecha_solicitud_original IS NULL;

    -- 2.2 Marcar solicitudes que están o estuvieron observadas / corregidas
    UPDATE public.solicitudes_carnet
    SET
      fue_observada = TRUE,
      ultima_observacion = COALESCE(ultima_observacion, NULLIF(trim(COALESCE(observaciones, '')), '')),
      ultima_observacion_por = COALESCE(ultima_observacion_por, NULLIF(trim(COALESCE(revisado_por, '')), '')),
      ultima_observacion_at = COALESCE(ultima_observacion_at, fecha_revision, updated_at),
      total_observaciones = GREATEST(COALESCE(total_observaciones, 0), 1)
    WHERE estado_solicitud = 'Observada'
       OR (NULLIF(trim(COALESCE(observaciones, '')), '') IS NOT NULL AND estado_solicitud NOT IN ('Cancelada', 'Cancelado'));

    UPDATE public.solicitudes_carnet
    SET
      fue_observada = TRUE,
      total_correcciones = GREATEST(COALESCE(total_correcciones, 0), 1)
    WHERE fecha_correccion IS NOT NULL
       OR NULLIF(trim(COALESCE(nota_correccion, '')), '') IS NOT NULL;

    -- 2.3 Poblar historial_estados inicial donde esté vacío
    UPDATE public.solicitudes_carnet
    SET historial_estados = (
      jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', NULL,
          'estado_nuevo', 'Pendiente',
          'fecha', COALESCE(fecha_solicitud_original, fecha_solicitud, now()),
          'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(solicitado_por, '')), ''), 'Solicitante'),
          'usuario_email', NULLIF(trim(COALESCE(solicitado_por_email, '')), ''),
          'usuario_id', NULL,
          'tipo_evento', 'creacion',
          'observacion', NULL,
          'observacion_resuelta', NULL,
          'comentario', CASE
            WHEN COALESCE(es_lote, false) = TRUE THEN 'Solicitud de carnet registrada en lote'
            ELSE 'Solicitud de carnet registrada'
          END
        )
      )
      || CASE
        WHEN fecha_correccion IS NOT NULL THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', 'Observada',
            'estado_nuevo', 'Pendiente',
            'fecha', fecha_correccion,
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(solicitado_por, '')), ''), 'Solicitante'),
            'usuario_email', NULLIF(trim(COALESCE(solicitado_por_email, '')), ''),
            'usuario_id', NULL,
            'tipo_evento', 'correccion',
            'observacion', NULL,
            'observacion_resuelta', NULLIF(trim(COALESCE(ultima_observacion, '')), ''),
            'comentario', COALESCE(NULLIF(trim(COALESCE(nota_correccion, '')), ''), 'Corrección enviada por el solicitante')
          )
        )
        ELSE '[]'::jsonb
      END
      || CASE
        WHEN estado_solicitud = 'Observada' THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', 'Pendiente',
            'estado_nuevo', 'Observada',
            'fecha', COALESCE(fecha_revision, updated_at, fecha_solicitud, now()),
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(revisado_por, '')), ''), 'Administración'),
            'usuario_email', NULL,
            'usuario_id', NULL,
            'tipo_evento', 'observacion',
            'observacion', NULLIF(trim(COALESCE(observaciones, '')), ''),
            'observacion_resuelta', NULL,
            'comentario', NULLIF(trim(COALESCE(observaciones, '')), '')
          )
        )
        WHEN estado_solicitud IN ('Cancelada', 'Cancelado') THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', 'Pendiente',
            'estado_nuevo', estado_solicitud,
            'fecha', COALESCE(fecha_cancelacion, updated_at, fecha_solicitud, now()),
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(cancelado_por, revisado_por, '')), ''), 'Solicitante'),
            'usuario_email', NULL,
            'usuario_id', NULL,
            'tipo_evento', 'cancelacion',
            'observacion', NULL,
            'observacion_resuelta', NULL,
            'comentario', NULLIF(trim(COALESCE(motivo_cancelacion, observaciones, '')), '')
          )
        )
        WHEN estado_solicitud <> 'Pendiente' THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', 'Pendiente',
            'estado_nuevo', estado_solicitud,
            'fecha', COALESCE(fecha_completado, fecha_revision, updated_at, fecha_solicitud, now()),
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(completado_por, revisado_por, '')), ''), 'Administración'),
            'usuario_email', NULL,
            'usuario_id', NULL,
            'tipo_evento', 'cambio_estado',
            'observacion', NULLIF(trim(COALESCE(observaciones, '')), ''),
            'observacion_resuelta', NULL,
            'comentario', NULLIF(trim(COALESCE(observaciones, '')), '')
          )
        )
        ELSE '[]'::jsonb
      END
    )
    WHERE historial_estados IS NULL
       OR jsonb_typeof(historial_estados) <> 'array'
       OR jsonb_array_length(historial_estados) = 0;
  END IF;
END $$;

-- -----------------------------------------------------------------------------------------
-- 3. TRIGGER AUTOMÁTICO DE HISTORIAL Y PRESERVACIÓN DE FECHA ORIGINAL
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_registrar_historial_solicitud_carnet()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_uid UUID := auth.uid();
  v_actor_name TEXT;
  v_actor_email TEXT;
  v_ur_json JSONB;
  v_hist JSONB;
  v_old_len INT := 0;
  v_new_len INT := 0;
  v_old_obs TEXT;
  v_new_obs TEXT;
  v_obs_resuelta TEXT;
  v_estado_changed BOOLEAN := FALSE;
  v_obs_changed_while_observed BOOLEAN := FALSE;
  v_correccion_changed BOOLEAN := FALSE;
  v_tipo_evento TEXT := 'cambio_estado';
  v_comentario TEXT;
  v_observacion_entry TEXT;
BEGIN
  -- Resolver identidad del usuario autenticado de forma segura
  IF v_uid IS NOT NULL THEN
    SELECT to_jsonb(ur)
    INTO v_ur_json
    FROM public.user_roles ur
    WHERE ur.id = v_uid
    LIMIT 1;

    IF v_ur_json IS NOT NULL THEN
      v_actor_email := NULLIF(trim(COALESCE(v_ur_json ->> 'email', '')), '');
      v_actor_name := COALESCE(
        NULLIF(trim(COALESCE(v_ur_json ->> 'nombre_completo', '')), ''),
        NULLIF(trim(COALESCE(v_ur_json ->> 'nombre_usuario', '')), ''),
        NULLIF(trim(COALESCE(v_ur_json ->> 'nombre', '')), ''),
        v_actor_email
      );
    END IF;
    v_actor_email := COALESCE(v_actor_email, NULLIF(trim(COALESCE(auth.jwt() ->> 'email', '')), ''));
  END IF;

  v_hist := COALESCE(NEW.historial_estados, '[]'::jsonb);
  IF jsonb_typeof(v_hist) <> 'array' THEN
    v_hist := '[]'::jsonb;
  END IF;

  -- Caso INSERT: fijar fecha_solicitud_original y evento inicial
  IF TG_OP = 'INSERT' THEN
    NEW.fecha_solicitud := COALESCE(NEW.fecha_solicitud, v_now);
    NEW.fecha_solicitud_original := COALESCE(NEW.fecha_solicitud_original, NEW.fecha_solicitud, v_now);

    IF jsonb_array_length(v_hist) = 0 THEN
      NEW.historial_estados := jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', NULL,
          'estado_nuevo', COALESCE(NEW.estado_solicitud, 'Pendiente'),
          'fecha', NEW.fecha_solicitud_original,
          'usuario_nombre', COALESCE(
            NULLIF(trim(COALESCE(NEW.solicitado_por, '')), ''),
            v_actor_name,
            'Solicitante'
          ),
          'usuario_email', COALESCE(
            NULLIF(trim(COALESCE(NEW.solicitado_por_email, '')), ''),
            v_actor_email
          ),
          'usuario_id', v_uid,
          'tipo_evento', 'creacion',
          'observacion', NULL,
          'observacion_resuelta', NULL,
          'comentario', CASE
            WHEN COALESCE(NEW.es_lote, false) = TRUE THEN 'Solicitud de carnet registrada en lote'
            ELSE 'Solicitud de carnet registrada'
          END
        )
      );
    END IF;
    RETURN NEW;
  END IF;

  -- Caso UPDATE: proteger siempre la fecha original de solicitud
  NEW.fecha_solicitud_original := COALESCE(
    OLD.fecha_solicitud_original,
    OLD.fecha_solicitud,
    NEW.fecha_solicitud,
    v_now
  );

  v_old_obs := NULLIF(trim(COALESCE(OLD.observaciones, '')), '');
  v_new_obs := NULLIF(trim(COALESCE(NEW.observaciones, '')), '');
  v_estado_changed := NEW.estado_solicitud IS DISTINCT FROM OLD.estado_solicitud;
  v_obs_changed_while_observed := (
    NEW.estado_solicitud = 'Observada'
    AND COALESCE(v_new_obs, '') IS DISTINCT FROM COALESCE(v_old_obs, '')
  );
  v_correccion_changed := NEW.fecha_correccion IS DISTINCT FROM OLD.fecha_correccion;

  -- Si proviene de Observada/Rechazada hacia Pendiente (corrección/reenvío), NUNCA sobrescribir fecha_solicitud
  IF (OLD.estado_solicitud IN ('Observada', 'Rechazada') AND NEW.estado_solicitud = 'Pendiente')
     OR v_correccion_changed THEN
    NEW.fecha_solicitud := NEW.fecha_solicitud_original;
    v_obs_resuelta := COALESCE(v_old_obs, NULLIF(trim(COALESCE(OLD.ultima_observacion, '')), ''));
    NEW.fue_observada := TRUE;
    NEW.ultima_observacion := COALESCE(v_obs_resuelta, NEW.ultima_observacion, OLD.ultima_observacion);
    NEW.ultima_observacion_por := COALESCE(NEW.ultima_observacion_por, OLD.ultima_observacion_por, OLD.revisado_por);
    NEW.ultima_observacion_at := COALESCE(NEW.ultima_observacion_at, OLD.ultima_observacion_at, OLD.fecha_revision);
    IF COALESCE(NEW.total_correcciones, 0) <= COALESCE(OLD.total_correcciones, 0) THEN
      NEW.total_correcciones := COALESCE(OLD.total_correcciones, 0) + 1;
    END IF;
  END IF;

  -- Si entra en Observada o se actualiza el texto de observación mientras está Observada
  IF NEW.estado_solicitud = 'Observada' AND (v_estado_changed OR v_obs_changed_while_observed) THEN
    NEW.fue_observada := TRUE;
    IF v_new_obs IS NOT NULL THEN
      NEW.ultima_observacion := v_new_obs;
    END IF;
    NEW.ultima_observacion_por := COALESCE(
      v_actor_name,
      NULLIF(trim(COALESCE(NEW.revisado_por, '')), ''),
      'Administración'
    );
    NEW.ultima_observacion_at := v_now;
    IF COALESCE(NEW.total_observaciones, 0) <= COALESCE(OLD.total_observaciones, 0) THEN
      NEW.total_observaciones := COALESCE(OLD.total_observaciones, 0) + 1;
    END IF;
  END IF;

  -- Registrar en historial_estados si hubo transición relevante y el cliente/RPC no la adjuntó ya
  IF v_estado_changed OR v_obs_changed_while_observed OR v_correccion_changed THEN
    v_old_len := CASE
      WHEN OLD.historial_estados IS NOT NULL AND jsonb_typeof(OLD.historial_estados) = 'array'
        THEN jsonb_array_length(OLD.historial_estados)
      ELSE 0
    END;
    v_new_len := jsonb_array_length(v_hist);

    IF v_new_len <= v_old_len THEN
      -- Si por alguna razón el historial venía vacío, sembrar la creación original primero
      IF v_new_len = 0 THEN
        v_hist := jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', NULL,
            'estado_nuevo', COALESCE(OLD.estado_solicitud, 'Pendiente'),
            'fecha', NEW.fecha_solicitud_original,
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(OLD.solicitado_por, '')), ''), 'Solicitante'),
            'usuario_email', NULLIF(trim(COALESCE(OLD.solicitado_por_email, '')), ''),
            'usuario_id', NULL,
            'tipo_evento', 'creacion',
            'observacion', NULL,
            'observacion_resuelta', NULL,
            'comentario', 'Solicitud de carnet registrada'
          )
        );
      END IF;

      IF (OLD.estado_solicitud IN ('Observada', 'Rechazada') AND NEW.estado_solicitud = 'Pendiente')
         OR v_correccion_changed THEN
        v_tipo_evento := 'correccion';
        v_observacion_entry := NULL;
        v_comentario := COALESCE(
          NULLIF(trim(COALESCE(NEW.nota_correccion, '')), ''),
          'Corrección enviada para nueva revisión'
        );
        v_actor_name := COALESCE(
          v_actor_name,
          NULLIF(trim(COALESCE(NEW.solicitado_por, '')), ''),
          'Solicitante'
        );
      ELSIF NEW.estado_solicitud = 'Observada' THEN
        v_tipo_evento := 'observacion';
        v_observacion_entry := v_new_obs;
        v_comentario := COALESCE(v_new_obs, 'Solicitud marcada como Observada');
        v_actor_name := COALESCE(
          v_actor_name,
          NULLIF(trim(COALESCE(NEW.revisado_por, '')), ''),
          'Administración'
        );
      ELSIF NEW.estado_solicitud IN ('Cancelada', 'Cancelado') THEN
        v_tipo_evento := 'cancelacion';
        v_observacion_entry := NULL;
        v_comentario := COALESCE(
          NULLIF(trim(COALESCE(NEW.motivo_cancelacion, '')), ''),
          v_new_obs,
          'Solicitud cancelada'
        );
        v_actor_name := COALESCE(
          v_actor_name,
          NULLIF(trim(COALESCE(NEW.cancelado_por, NEW.revisado_por, '')), ''),
          'Solicitante'
        );
      ELSE
        v_tipo_evento := 'cambio_estado';
        v_observacion_entry := CASE WHEN v_new_obs IS DISTINCT FROM v_old_obs THEN v_new_obs ELSE NULL END;
        v_comentario := CASE
          WHEN v_new_obs IS DISTINCT FROM v_old_obs THEN v_new_obs
          ELSE NULL
        END;
        v_actor_name := COALESCE(
          v_actor_name,
          NULLIF(trim(COALESCE(NEW.completado_por, NEW.revisado_por, '')), ''),
          'Administración'
        );
      END IF;

      v_hist := v_hist || jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', OLD.estado_solicitud,
          'estado_nuevo', NEW.estado_solicitud,
          'fecha', v_now,
          'usuario_nombre', v_actor_name,
          'usuario_email', v_actor_email,
          'usuario_id', v_uid,
          'tipo_evento', v_tipo_evento,
          'observacion', v_observacion_entry,
          'observacion_resuelta', v_obs_resuelta,
          'comentario', v_comentario
        )
      );
      NEW.historial_estados := v_hist;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.solicitudes_carnet') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_solicitudes_carnet_historial ON public.solicitudes_carnet;
    CREATE TRIGGER trg_solicitudes_carnet_historial
      BEFORE INSERT OR UPDATE ON public.solicitudes_carnet
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_registrar_historial_solicitud_carnet();
  END IF;
END $$;

-- -----------------------------------------------------------------------------------------
-- 4. ACTUALIZAR RPC corregir_solicitud_carnet (MANTIENE FECHA ORIGINAL Y GUARDA HISTORIAL)
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.corregir_solicitud_carnet(
  p_solicitud_id BIGINT,
  p_primer_nombre TEXT,
  p_segundo_nombre TEXT DEFAULT NULL,
  p_primer_apellido TEXT DEFAULT NULL,
  p_segundo_apellido TEXT DEFAULT NULL,
  p_foto_url TEXT DEFAULT NULL,
  p_foto_analisis JSONB DEFAULT NULL,
  p_foto_fondo_reemplazado BOOLEAN DEFAULT NULL,
  p_nota_correccion TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_sol RECORD;
  v_soc RECORD;
  v_p1 TEXT;
  v_p2 TEXT;
  v_a1 TEXT;
  v_a2 TEXT;
  v_old_full_name TEXT;
  v_full_name TEXT;
  v_foto_final TEXT;
  v_nota TEXT;
  v_now TIMESTAMPTZ := now();
  v_uid UUID := auth.uid();
  v_actor_name TEXT;
  v_actor_email TEXT;
  v_ur_json JSONB;
  v_obs_previa TEXT;
  v_fecha_original TIMESTAMPTZ;
  v_hist JSONB;
  v_cambios TEXT[] := ARRAY[]::TEXT[];
  v_resumen_correccion TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debe iniciar sesión para corregir una solicitud de carnet.';
  END IF;

  SELECT
    id,
    socorrista_id,
    estado_solicitud,
    foto_url,
    observaciones,
    ultima_observacion,
    revisado_por,
    fecha_revision,
    fecha_solicitud,
    fecha_solicitud_original,
    solicitado_por,
    solicitado_por_email,
    historial_estados,
    total_correcciones
  INTO v_sol
  FROM public.solicitudes_carnet
  WHERE id = p_solicitud_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La solicitud de carnet #% no existe.', p_solicitud_id;
  END IF;

  IF v_sol.estado_solicitud NOT IN ('Observada', 'Rechazada') THEN
    RAISE EXCEPTION 'Solo se pueden corregir solicitudes en estado Observada o Rechazada (estado actual: %).',
      v_sol.estado_solicitud;
  END IF;

  v_p1 := upper(trim(COALESCE(p_primer_nombre, '')));
  v_p2 := NULLIF(upper(trim(COALESCE(p_segundo_nombre, ''))), '');
  v_a1 := upper(trim(COALESCE(p_primer_apellido, '')));
  v_a2 := NULLIF(upper(trim(COALESCE(p_segundo_apellido, ''))), '');

  IF v_p1 = '' OR v_a1 = '' THEN
    RAISE EXCEPTION 'El primer nombre y el primer apellido son obligatorios según DUI.';
  END IF;

  IF v_p1 !~ '^[[:alpha:][:space:]]+$'
     OR (v_p2 IS NOT NULL AND v_p2 !~ '^[[:alpha:][:space:]]+$')
     OR v_a1 !~ '^[[:alpha:][:space:]]+$'
     OR (v_a2 IS NOT NULL AND v_a2 !~ '^[[:alpha:][:space:]]+$') THEN
    RAISE EXCEPTION 'El nombre o apellido contiene símbolos o números no permitidos para emisión de carnet.';
  END IF;

  v_full_name := trim(regexp_replace(
    concat_ws(' ', v_p1, v_p2, v_a1, v_a2),
    '[[:space:]]+',
    ' ',
    'g'
  ));

  v_foto_final := COALESCE(NULLIF(trim(COALESCE(p_foto_url, '')), ''), v_sol.foto_url);
  v_nota := NULLIF(trim(COALESCE(p_nota_correccion, '')), '');
  v_obs_previa := COALESCE(
    NULLIF(trim(COALESCE(v_sol.observaciones, '')), ''),
    NULLIF(trim(COALESCE(v_sol.ultima_observacion, '')), '')
  );
  v_fecha_original := COALESCE(v_sol.fecha_solicitud_original, v_sol.fecha_solicitud, v_now);

  -- Resolver actor autenticado
  SELECT to_jsonb(ur) INTO v_ur_json FROM public.user_roles ur WHERE ur.id = v_uid LIMIT 1;
  IF v_ur_json IS NOT NULL THEN
    v_actor_email := NULLIF(trim(COALESCE(v_ur_json ->> 'email', '')), '');
    v_actor_name := COALESCE(
      NULLIF(trim(COALESCE(v_ur_json ->> 'nombre_completo', '')), ''),
      NULLIF(trim(COALESCE(v_ur_json ->> 'nombre_usuario', '')), ''),
      NULLIF(trim(COALESCE(v_ur_json ->> 'nombre', '')), ''),
      v_actor_email
    );
  END IF;
  v_actor_email := COALESCE(v_actor_email, NULLIF(trim(COALESCE(auth.jwt() ->> 'email', '')), ''));
  v_actor_name := COALESCE(v_actor_name, NULLIF(trim(COALESCE(v_sol.solicitado_por, '')), ''), 'Solicitante');

  -- Detectar cambios realizados en nombre y/o fotografía
  IF v_sol.socorrista_id IS NOT NULL THEN
    SELECT primer_nombre, segundo_nombre, primer_apellido, segundo_apellido
    INTO v_soc
    FROM public.socorristas
    WHERE id = v_sol.socorrista_id;

    IF FOUND THEN
      v_old_full_name := upper(trim(regexp_replace(
        concat_ws(' ', v_soc.primer_nombre, v_soc.segundo_nombre, v_soc.primer_apellido, v_soc.segundo_apellido),
        '[[:space:]]+',
        ' ',
        'g'
      )));
      IF v_old_full_name IS DISTINCT FROM v_full_name THEN
        v_cambios := array_append(v_cambios, 'Nombre actualizado a ' || v_full_name);
      END IF;
    END IF;

    UPDATE public.socorristas
    SET
      primer_nombre = v_p1,
      segundo_nombre = v_p2,
      primer_apellido = v_a1,
      segundo_apellido = v_a2,
      foto_url = COALESCE(v_foto_final, foto_url)
    WHERE id = v_sol.socorrista_id;
  END IF;

  IF NULLIF(trim(COALESCE(p_foto_url, '')), '') IS NOT NULL
     AND trim(p_foto_url) IS DISTINCT FROM COALESCE(v_sol.foto_url, '') THEN
    v_cambios := array_append(v_cambios, 'Fotografía actualizada');
  END IF;

  IF v_nota IS NOT NULL THEN
    v_cambios := array_append(v_cambios, v_nota);
  END IF;

  v_resumen_correccion := CASE
    WHEN array_length(v_cambios, 1) > 0 THEN array_to_string(v_cambios, ' · ')
    ELSE 'Corrección reenviada para nueva revisión'
  END;

  -- Preparar historial preservando los eventos previos y la observación que se corrigió
  v_hist := COALESCE(v_sol.historial_estados, '[]'::jsonb);
  IF jsonb_typeof(v_hist) <> 'array' OR jsonb_array_length(v_hist) = 0 THEN
    v_hist := jsonb_build_array(
      jsonb_build_object(
        'estado_anterior', NULL,
        'estado_nuevo', 'Pendiente',
        'fecha', v_fecha_original,
        'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(v_sol.solicitado_por, '')), ''), 'Solicitante'),
        'usuario_email', NULLIF(trim(COALESCE(v_sol.solicitado_por_email, '')), ''),
        'usuario_id', NULL,
        'tipo_evento', 'creacion',
        'observacion', NULL,
        'observacion_resuelta', NULL,
        'comentario', 'Solicitud de carnet registrada'
      )
    );
    IF v_obs_previa IS NOT NULL THEN
      v_hist := v_hist || jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', 'Pendiente',
          'estado_nuevo', v_sol.estado_solicitud,
          'fecha', COALESCE(v_sol.fecha_revision, v_now),
          'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(v_sol.revisado_por, '')), ''), 'Administración'),
          'usuario_email', NULL,
          'usuario_id', NULL,
          'tipo_evento', 'observacion',
          'observacion', v_obs_previa,
          'observacion_resuelta', NULL,
          'comentario', v_obs_previa
        )
      );
    END IF;
  END IF;

  v_hist := v_hist || jsonb_build_array(
    jsonb_build_object(
      'estado_anterior', v_sol.estado_solicitud,
      'estado_nuevo', 'Pendiente',
      'fecha', v_now,
      'usuario_nombre', v_actor_name,
      'usuario_email', v_actor_email,
      'usuario_id', v_uid,
      'tipo_evento', 'correccion',
      'observacion', NULL,
      'observacion_resuelta', v_obs_previa,
      'comentario', v_resumen_correccion
    )
  );

  -- Actualizar y reenviar la solicitud a Pendiente MANTENIENDO fecha_solicitud original
  UPDATE public.solicitudes_carnet
  SET
    foto_url = v_foto_final,
    foto_analisis = COALESCE(p_foto_analisis, foto_analisis),
    foto_fondo_reemplazado = COALESCE(p_foto_fondo_reemplazado, foto_fondo_reemplazado),
    estado_solicitud = 'Pendiente',
    observaciones = NULL,
    revisado_por = NULL,
    fecha_revision = NULL,
    nota_correccion = v_nota,
    fecha_correccion = v_now,
    fecha_solicitud = v_fecha_original,
    fecha_solicitud_original = v_fecha_original,
    fue_observada = TRUE,
    ultima_observacion = COALESCE(v_obs_previa, ultima_observacion),
    ultima_observacion_por = COALESCE(NULLIF(trim(COALESCE(v_sol.revisado_por, '')), ''), ultima_observacion_por),
    ultima_observacion_at = COALESCE(v_sol.fecha_revision, ultima_observacion_at),
    total_correcciones = COALESCE(v_sol.total_correcciones, 0) + 1,
    historial_estados = v_hist,
    updated_at = v_now
  WHERE id = p_solicitud_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', p_solicitud_id,
    'socorrista_id', v_sol.socorrista_id,
    'nombre_completo', v_full_name,
    'estado_solicitud', 'Pendiente',
    'fecha_solicitud', v_fecha_original,
    'fecha_correccion', v_now,
    'ultima_observacion', v_obs_previa,
    'historial_estados', v_hist,
    'fecha_correccion_sv', to_char(timezone('America/El_Salvador', v_now), 'DD/MM/YYYY HH12:MI AM')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.corregir_solicitud_carnet(BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.corregir_solicitud_carnet(BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, BOOLEAN, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------------------
-- 5. ACTUALIZAR RPC cancelar_solicitud_carnet PARA GUARDAR EN historial_estados
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancelar_solicitud_carnet(
  p_solicitud_id BIGINT,
  p_motivo TEXT DEFAULT NULL,
  p_cancelado_por TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_sol RECORD;
  v_motivo TEXT;
  v_actor TEXT;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debe iniciar sesión para cancelar una solicitud de carnet.';
  END IF;

  SELECT id, estado_solicitud
  INTO v_sol
  FROM public.solicitudes_carnet
  WHERE id = p_solicitud_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La solicitud de carnet #% no existe.', p_solicitud_id;
  END IF;

  IF v_sol.estado_solicitud IN ('Completado', 'Completada', 'Finalizada') THEN
    RAISE EXCEPTION 'No se puede cancelar una solicitud que ya fue completada.';
  END IF;

  IF v_sol.estado_solicitud IN ('Cancelada', 'Cancelado') THEN
    RETURN jsonb_build_object(
      'ok', true,
      'id', p_solicitud_id,
      'estado_solicitud', 'Cancelada',
      'already_cancelled', true
    );
  END IF;

  v_motivo := NULLIF(trim(COALESCE(p_motivo, '')), '');
  v_actor := NULLIF(trim(COALESCE(p_cancelado_por, '')), '');

  -- El trigger trg_solicitudes_carnet_historial añadirá el evento 'cancelacion' automáticamente
  UPDATE public.solicitudes_carnet
  SET
    estado_solicitud = 'Cancelada',
    motivo_cancelacion = v_motivo,
    cancelado_por = v_actor,
    fecha_cancelacion = v_now,
    updated_at = v_now
  WHERE id = p_solicitud_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', p_solicitud_id,
    'estado_solicitud', 'Cancelada',
    'fecha_cancelacion_sv', to_char(timezone('America/El_Salvador', v_now), 'DD/MM/YYYY HH12:MI AM')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancelar_solicitud_carnet(BIGINT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancelar_solicitud_carnet(BIGINT, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------------------
-- 6. ACTUALIZAR RPCs DE REACTIVACIÓN (MIGRACIÓN 79) PARA REGISTRAR EN solicitudes_carnet.historial_estados
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.solicitar_reactivacion_solicitud(
  p_tipo TEXT,
  p_id TEXT,
  p_motivo TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor TEXT;
  v_email TEXT := NULLIF(TRIM(COALESCE(auth.jwt() ->> 'email', '')), '');
  v_motivo TEXT := NULLIF(TRIM(COALESCE(p_motivo, '')), '');
  v_estado_actual TEXT;
  v_estado_norm TEXT;
  v_id_num BIGINT;
  v_has_historial BOOLEAN := false;
  v_hist_entry JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para solicitar una reactivación.';
  END IF;

  IF v_motivo IS NULL THEN
    RAISE EXCEPTION 'Debes indicar el motivo de la solicitud de reactivación.';
  END IF;

  IF p_tipo NOT IN ('compra', 'combustible', 'carnet') THEN
    RAISE EXCEPTION 'Tipo de solicitud no válido: %', p_tipo;
  END IF;

  SELECT COALESCE(
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_completo'), ''),
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_usuario'), ''),
    v_email,
    'Usuario'
  )
  INTO v_actor
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;
  v_actor := COALESCE(v_actor, v_email, 'Usuario');

  v_hist_entry := jsonb_build_object(
    'estado_anterior', NULL,
    'estado_nuevo', 'Reactivación solicitada',
    'fecha', NOW(),
    'usuario_id', v_uid,
    'usuario_nombre', v_actor,
    'usuario_email', v_email,
    'tipo_evento', 'reactivacion_solicitada',
    'comentario', 'Solicitud de reactivación: ' || v_motivo
  );

  IF p_tipo = 'compra' THEN
    v_id_num := p_id::bigint;
    SELECT estado INTO v_estado_actual FROM public.solicitudes_compra WHERE id = v_id_num;
    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de mantenimiento no encontrada.';
    END IF;
    v_estado_norm := lower(trim(v_estado_actual));
    IF v_estado_norm NOT IN ('finalizada', 'finalizado', 'completada', 'completado', 'entregada', 'entregado', 'cancelada', 'cancelado') THEN
      RAISE EXCEPTION 'Solo se puede solicitar reactivación en solicitudes finalizadas o canceladas.';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'solicitudes_compra' AND column_name = 'historial_estados'
    ) INTO v_has_historial;

    IF v_has_historial THEN
      UPDATE public.solicitudes_compra
      SET reactivacion_solicitada = true,
          reactivacion_motivo = v_motivo,
          reactivacion_solicitada_por = v_actor,
          reactivacion_solicitada_at = NOW(),
          historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(
            v_hist_entry || jsonb_build_object('estado_anterior', v_estado_actual)
          ),
          updated_at = NOW()
      WHERE id = v_id_num;
    ELSE
      UPDATE public.solicitudes_compra
      SET reactivacion_solicitada = true,
          reactivacion_motivo = v_motivo,
          reactivacion_solicitada_por = v_actor,
          reactivacion_solicitada_at = NOW(),
          updated_at = NOW()
      WHERE id = v_id_num;
    END IF;

  ELSIF p_tipo = 'combustible' THEN
    v_id_num := p_id::bigint;
    SELECT estado INTO v_estado_actual FROM public.solicitudes_combustible WHERE id = v_id_num;
    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de combustible no encontrada.';
    END IF;
    v_estado_norm := lower(trim(v_estado_actual));
    IF v_estado_norm NOT IN ('finalizada', 'finalizado', 'completada', 'completado', 'entregada', 'entregado', 'cancelada', 'cancelado') THEN
      RAISE EXCEPTION 'Solo se puede solicitar reactivación en solicitudes finalizadas o canceladas.';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'solicitudes_combustible' AND column_name = 'historial_estados'
    ) INTO v_has_historial;

    IF v_has_historial THEN
      UPDATE public.solicitudes_combustible
      SET reactivacion_solicitada = true,
          reactivacion_motivo = v_motivo,
          reactivacion_solicitada_por = v_actor,
          reactivacion_solicitada_at = NOW(),
          historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(
            v_hist_entry || jsonb_build_object('estado_anterior', v_estado_actual)
          ),
          updated_at = NOW()
      WHERE id = v_id_num;
    ELSE
      UPDATE public.solicitudes_combustible
      SET reactivacion_solicitada = true,
          reactivacion_motivo = v_motivo,
          reactivacion_solicitada_por = v_actor,
          reactivacion_solicitada_at = NOW(),
          updated_at = NOW()
      WHERE id = v_id_num;
    END IF;

  ELSE
    SELECT estado_solicitud INTO v_estado_actual
    FROM public.solicitudes_carnet
    WHERE id::text = p_id
    LIMIT 1;

    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de carnet no encontrada.';
    END IF;
    v_estado_norm := lower(trim(v_estado_actual));
    IF v_estado_norm NOT IN ('finalizada', 'finalizado', 'completada', 'completado', 'entregada', 'entregado', 'cancelada', 'cancelado') THEN
      RAISE EXCEPTION 'Solo se puede solicitar reactivación en solicitudes finalizadas o canceladas.';
    END IF;

    UPDATE public.solicitudes_carnet
    SET reactivacion_solicitada = true,
        reactivacion_motivo = v_motivo,
        reactivacion_solicitada_por = v_actor,
        reactivacion_solicitada_at = NOW(),
        historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(
          v_hist_entry || jsonb_build_object('estado_anterior', v_estado_actual)
        ),
        updated_at = NOW()
    WHERE id::text = p_id;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.solicitar_reactivacion_solicitud(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.solicitar_reactivacion_solicitud(TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.reactivar_solicitud_cerrada(
  p_tipo TEXT,
  p_id TEXT,
  p_nuevo_estado TEXT,
  p_motivo TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor TEXT;
  v_email TEXT := NULLIF(TRIM(COALESCE(auth.jwt() ->> 'email', '')), '');
  v_nuevo_estado TEXT := COALESCE(NULLIF(TRIM(p_nuevo_estado), ''), 'Pendiente');
  v_nuevo_norm TEXT := lower(trim(v_nuevo_estado));
  v_motivo TEXT := NULLIF(TRIM(COALESCE(p_motivo, '')), '');
  v_estado_actual TEXT;
  v_id_num BIGINT;
  v_has_historial BOOLEAN := false;
  v_hist_entry JSONB;
BEGIN
  IF NOT public.user_can_reactivar_solicitudes() THEN
    RAISE EXCEPTION 'No tienes permiso para reactivar o cambiar el estado de solicitudes finalizadas o canceladas.';
  END IF;

  IF p_tipo NOT IN ('compra', 'combustible', 'carnet') THEN
    RAISE EXCEPTION 'Tipo de solicitud no válido: %', p_tipo;
  END IF;

  IF v_nuevo_norm IN ('finalizada', 'finalizado', 'completada', 'completado', 'entregada', 'entregado', 'cancelada', 'cancelado') THEN
    RAISE EXCEPTION 'El nuevo estado debe ser un estado activo (no finalizado ni cancelado).';
  END IF;

  SELECT COALESCE(
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_completo'), ''),
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_usuario'), ''),
    v_email,
    'Administrador'
  )
  INTO v_actor
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;
  v_actor := COALESCE(v_actor, v_email, 'Administrador');

  IF p_tipo = 'compra' THEN
    v_id_num := p_id::bigint;
    SELECT estado INTO v_estado_actual FROM public.solicitudes_compra WHERE id = v_id_num;
    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de mantenimiento no encontrada.';
    END IF;

    v_hist_entry := jsonb_build_object(
      'estado_anterior', v_estado_actual,
      'estado_nuevo', v_nuevo_estado,
      'fecha', NOW(),
      'usuario_id', v_uid,
      'usuario_nombre', v_actor,
      'usuario_email', v_email,
      'tipo_evento', 'reactivacion',
      'comentario', CASE
        WHEN v_motivo IS NOT NULL THEN 'Reactivada desde ' || v_estado_actual || ': ' || v_motivo
        ELSE 'Reactivada desde ' || v_estado_actual
      END
    );

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'solicitudes_compra' AND column_name = 'historial_estados'
    ) INTO v_has_historial;

    IF v_has_historial THEN
      UPDATE public.solicitudes_compra
      SET estado = v_nuevo_estado,
          reactivacion_solicitada = false,
          reactivado_por = v_actor,
          reactivado_at = NOW(),
          historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(v_hist_entry),
          updated_at = NOW()
      WHERE id = v_id_num;
    ELSE
      UPDATE public.solicitudes_compra
      SET estado = v_nuevo_estado,
          reactivacion_solicitada = false,
          reactivado_por = v_actor,
          reactivado_at = NOW(),
          updated_at = NOW()
      WHERE id = v_id_num;
    END IF;

  ELSIF p_tipo = 'combustible' THEN
    v_id_num := p_id::bigint;
    SELECT estado INTO v_estado_actual FROM public.solicitudes_combustible WHERE id = v_id_num;
    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de combustible no encontrada.';
    END IF;

    v_hist_entry := jsonb_build_object(
      'estado_anterior', v_estado_actual,
      'estado_nuevo', v_nuevo_estado,
      'fecha', NOW(),
      'usuario_id', v_uid,
      'usuario_nombre', v_actor,
      'usuario_email', v_email,
      'tipo_evento', 'reactivacion',
      'comentario', CASE
        WHEN v_motivo IS NOT NULL THEN 'Reactivada desde ' || v_estado_actual || ': ' || v_motivo
        ELSE 'Reactivada desde ' || v_estado_actual
      END
    );

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'solicitudes_combustible' AND column_name = 'historial_estados'
    ) INTO v_has_historial;

    IF v_has_historial THEN
      UPDATE public.solicitudes_combustible
      SET estado = v_nuevo_estado,
          reactivacion_solicitada = false,
          reactivado_por = v_actor,
          reactivado_at = NOW(),
          historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(v_hist_entry),
          updated_at = NOW()
      WHERE id = v_id_num;
    ELSE
      UPDATE public.solicitudes_combustible
      SET estado = v_nuevo_estado,
          reactivacion_solicitada = false,
          reactivado_por = v_actor,
          reactivado_at = NOW(),
          updated_at = NOW()
      WHERE id = v_id_num;
    END IF;

  ELSE
    SELECT estado_solicitud INTO v_estado_actual
    FROM public.solicitudes_carnet
    WHERE id::text = p_id
    LIMIT 1;

    IF v_estado_actual IS NULL THEN
      RAISE EXCEPTION 'Solicitud de carnet no encontrada.';
    END IF;

    v_hist_entry := jsonb_build_object(
      'estado_anterior', v_estado_actual,
      'estado_nuevo', v_nuevo_estado,
      'fecha', NOW(),
      'usuario_id', v_uid,
      'usuario_nombre', v_actor,
      'usuario_email', v_email,
      'tipo_evento', 'reactivacion',
      'observacion', CASE WHEN v_nuevo_estado = 'Observada' THEN v_motivo ELSE NULL END,
      'observacion_resuelta', NULL,
      'comentario', CASE
        WHEN v_motivo IS NOT NULL THEN 'Reactivada desde ' || v_estado_actual || ': ' || v_motivo
        ELSE 'Reactivada desde ' || v_estado_actual
      END
    );

    UPDATE public.solicitudes_carnet
    SET estado_solicitud = v_nuevo_estado,
        reactivacion_solicitada = false,
        reactivado_por = v_actor,
        reactivado_at = NOW(),
        revisado_por = v_actor,
        fecha_revision = NOW(),
        observaciones = CASE
          WHEN v_motivo IS NOT NULL THEN
            TRIM(BOTH E'\n' FROM COALESCE(observaciones, '') || E'\n[Reactivada por ' || v_actor || ']: ' || v_motivo)
          ELSE observaciones
        END,
        historial_estados = COALESCE(historial_estados, '[]'::jsonb) || jsonb_build_array(v_hist_entry),
        updated_at = NOW()
    WHERE id::text = p_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'estado', v_nuevo_estado);
END;
$$;

REVOKE ALL ON FUNCTION public.reactivar_solicitud_cerrada(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reactivar_solicitud_cerrada(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- -----------------------------------------------------------------------------------------
-- 7. REFRESCAR ESQUEMA DE POSTGREST
-- -----------------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.solicitudes_carnet') IS NOT NULL THEN
    ANALYZE public.solicitudes_carnet;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
