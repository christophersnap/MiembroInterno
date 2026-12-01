-- =========================================================================================
-- MIGRACIÓN 63: HISTORIAL DE PROCESOS Y FECHAS OFICIALES EN SOLICITUDES DE COMBUSTIBLE Y COMPRA
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Qué realiza esta migración (100% idempotente, NO borra ni pierde registros existentes):
-- 1. Agrega a `public.solicitudes_combustible` y `public.solicitudes_compra`:
--      - `fecha_aprobacion TIMESTAMPTZ`
--      - `aprobado_por TEXT`
--      - `fecha_finalizacion TIMESTAMPTZ`
--      - `finalizado_por TEXT`
--      - `historial_estados JSONB NOT NULL DEFAULT '[]'::jsonb`
-- 2. Realiza backfill seguro de registros existentes para poblar fechas de aprobación,
--    finalización y el historial inicial sin alterar datos ya guardados.
-- 3. Instala un trigger automático `BEFORE INSERT OR UPDATE` en ambas tablas que:
--      - Registra automáticamente el evento inicial al crear la solicitud.
--      - Captura fecha/hora exacta, estado anterior, estado nuevo y usuario autenticado
--        en `historial_estados` ante cualquier cambio de estado.
--      - Preserva `fecha_aprobacion` al pasar de Aprobada a Finalizada y registra
--        `fecha_finalizacion` al finalizar/entregar.
-- 4. Siembra el permiso `ver_historial_procesos_solicitudes` en `public.role_permissions`
--    para restringir la vista detallada de cambios de estado a gestionadores o usuarios
--    autorizados.
-- 5. Recarga el esquema de PostgREST.
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. COLUMNAS EN public.solicitudes_combustible Y public.solicitudes_compra
-- -----------------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.solicitudes_combustible') IS NOT NULL THEN
    ALTER TABLE public.solicitudes_combustible
      ADD COLUMN IF NOT EXISTS fecha_aprobacion TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS aprobado_por TEXT,
      ADD COLUMN IF NOT EXISTS fecha_finalizacion TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS finalizado_por TEXT,
      ADD COLUMN IF NOT EXISTS historial_estados JSONB NOT NULL DEFAULT '[]'::jsonb;
  END IF;

  IF to_regclass('public.solicitudes_compra') IS NOT NULL THEN
    ALTER TABLE public.solicitudes_compra
      ADD COLUMN IF NOT EXISTS fecha_aprobacion TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS aprobado_por TEXT,
      ADD COLUMN IF NOT EXISTS fecha_finalizacion TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS finalizado_por TEXT,
      ADD COLUMN IF NOT EXISTS historial_estados JSONB NOT NULL DEFAULT '[]'::jsonb;
  END IF;
END $$;

-- -----------------------------------------------------------------------------------------
-- 2. BACKFILL SEGURO DE REGISTROS EXISTENTES (COMBUSTIBLE Y COMPRA)
-- -----------------------------------------------------------------------------------------
DO $$
BEGIN
  -- Backfill Combustible
  IF to_regclass('public.solicitudes_combustible') IS NOT NULL THEN
    UPDATE public.solicitudes_combustible
    SET
      fecha_aprobacion = COALESCE(fecha_aprobacion, fecha_autorizacion, updated_at),
      aprobado_por = COALESCE(aprobado_por, autorizado_por)
    WHERE lower(COALESCE(estado, '')) IN ('aprobada', 'aprobado')
      AND fecha_aprobacion IS NULL;

    UPDATE public.solicitudes_combustible
    SET
      fecha_finalizacion = COALESCE(fecha_finalizacion, fecha_autorizacion, updated_at),
      finalizado_por = COALESCE(finalizado_por, autorizado_por)
    WHERE lower(COALESCE(estado, '')) IN ('finalizada', 'finalizado', 'entregada', 'entregado', 'completada', 'completado')
      AND fecha_finalizacion IS NULL;

    UPDATE public.solicitudes_combustible
    SET historial_estados = (
      jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', NULL,
          'estado_nuevo', 'Pendiente',
          'fecha', COALESCE(created_at, now()),
          'usuario_nombre', COALESCE(NULLIF(trim(nombre_solicitante), ''), 'Solicitante'),
          'usuario_email', NULLIF(trim(COALESCE(correo_electronico, '')), ''),
          'usuario_id', NULL,
          'comentario', 'Solicitud registrada'
        )
      )
      || CASE
        WHEN fecha_aprobacion IS NOT NULL THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', 'Pendiente',
            'estado_nuevo', 'Aprobada',
            'fecha', fecha_aprobacion,
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(aprobado_por, autorizado_por, '')), ''), 'Administración'),
            'usuario_email', NULL,
            'usuario_id', NULL,
            'comentario', NULL
          )
        )
        ELSE '[]'::jsonb
      END
      || CASE
        WHEN fecha_finalizacion IS NOT NULL THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', CASE WHEN fecha_aprobacion IS NOT NULL THEN 'Aprobada' ELSE 'Pendiente' END,
            'estado_nuevo', COALESCE(estado, 'Finalizada'),
            'fecha', fecha_finalizacion,
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(finalizado_por, autorizado_por, '')), ''), 'Administración'),
            'usuario_email', NULL,
            'usuario_id', NULL,
            'comentario', NULL
          )
        )
        WHEN lower(COALESCE(estado, '')) NOT IN ('pendiente', 'aprobada', 'aprobado') THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', 'Pendiente',
            'estado_nuevo', estado,
            'fecha', COALESCE(updated_at, fecha_autorizacion, created_at, now()),
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(autorizado_por, '')), ''), 'Administración'),
            'usuario_email', NULL,
            'usuario_id', NULL,
            'comentario', NULLIF(trim(COALESCE(motivo_rechazo, '')), '')
          )
        )
        ELSE '[]'::jsonb
      END
    )
    WHERE historial_estados IS NULL OR jsonb_array_length(historial_estados) = 0;
  END IF;

  -- Backfill Compra
  IF to_regclass('public.solicitudes_compra') IS NOT NULL THEN
    UPDATE public.solicitudes_compra
    SET
      fecha_aprobacion = COALESCE(fecha_aprobacion, fecha_autorizacion, updated_at),
      aprobado_por = COALESCE(aprobado_por, autorizado_por)
    WHERE lower(COALESCE(estado, '')) IN ('aprobada', 'aprobado')
      AND fecha_aprobacion IS NULL;

    UPDATE public.solicitudes_compra
    SET
      fecha_finalizacion = COALESCE(fecha_finalizacion, fecha_autorizacion, updated_at),
      finalizado_por = COALESCE(finalizado_por, autorizado_por)
    WHERE lower(COALESCE(estado, '')) IN ('finalizada', 'finalizado', 'entregada', 'entregado', 'completada', 'completado')
      AND fecha_finalizacion IS NULL;

    UPDATE public.solicitudes_compra
    SET historial_estados = (
      jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', NULL,
          'estado_nuevo', 'Pendiente',
          'fecha', COALESCE(created_at, now()),
          'usuario_nombre', COALESCE(NULLIF(trim(solicitado_por), ''), 'Solicitante'),
          'usuario_email', NULLIF(trim(COALESCE(user_email, '')), ''),
          'usuario_id', user_id,
          'comentario', 'Solicitud registrada'
        )
      )
      || CASE
        WHEN fecha_aprobacion IS NOT NULL THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', 'Pendiente',
            'estado_nuevo', 'Aprobada',
            'fecha', fecha_aprobacion,
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(aprobado_por, autorizado_por, '')), ''), 'Administración'),
            'usuario_email', NULL,
            'usuario_id', NULL,
            'comentario', NULL
          )
        )
        ELSE '[]'::jsonb
      END
      || CASE
        WHEN fecha_finalizacion IS NOT NULL THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', CASE WHEN fecha_aprobacion IS NOT NULL THEN 'Aprobada' ELSE 'Pendiente' END,
            'estado_nuevo', COALESCE(estado, 'Finalizada'),
            'fecha', fecha_finalizacion,
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(finalizado_por, autorizado_por, '')), ''), 'Administración'),
            'usuario_email', NULL,
            'usuario_id', NULL,
            'comentario', NULL
          )
        )
        WHEN lower(COALESCE(estado, '')) NOT IN ('pendiente', 'aprobada', 'aprobado') THEN jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', 'Pendiente',
            'estado_nuevo', estado,
            'fecha', COALESCE(updated_at, fecha_autorizacion, created_at, now()),
            'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(autorizado_por, '')), ''), 'Administración'),
            'usuario_email', NULL,
            'usuario_id', NULL,
            'comentario', NULLIF(trim(COALESCE(motivo_rechazo, '')), '')
          )
        )
        ELSE '[]'::jsonb
      END
    )
    WHERE historial_estados IS NULL OR jsonb_array_length(historial_estados) = 0;
  END IF;
END $$;

-- -----------------------------------------------------------------------------------------
-- 3. TRIGGER AUTOMÁTICO DE AUDITORÍA DE ESTADOS Y FECHAS (COMBUSTIBLE Y COMPRA)
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_registrar_historial_estado_solicitud()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_uid UUID := auth.uid();
  v_actor_name TEXT;
  v_actor_email TEXT;
  v_estado_norm TEXT;
  v_hist JSONB;
  v_old_len INT := 0;
  v_new_len INT := 0;
  v_last_entry JSONB;
  v_row_json JSONB;
  v_solicitante TEXT;
  v_solicitante_email TEXT;
  v_motivo TEXT;
  v_ur_json JSONB;
BEGIN
  -- Resolver identidad del usuario autenticado de forma segura (sin depender de nombres exactos de columnas)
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
  END IF;

  v_row_json := to_jsonb(NEW);
  v_solicitante := COALESCE(
    NULLIF(trim(COALESCE(v_row_json ->> 'nombre_solicitante', '')), ''),
    NULLIF(trim(COALESCE(v_row_json ->> 'solicitado_por', '')), ''),
    'Solicitante'
  );
  v_solicitante_email := COALESCE(
    NULLIF(trim(COALESCE(v_row_json ->> 'correo_electronico', '')), ''),
    NULLIF(trim(COALESCE(v_row_json ->> 'user_email', '')), '')
  );
  v_motivo := NULLIF(trim(COALESCE(v_row_json ->> 'motivo_rechazo', '')), '');

  v_hist := COALESCE(NEW.historial_estados, '[]'::jsonb);
  IF jsonb_typeof(v_hist) <> 'array' THEN
    v_hist := '[]'::jsonb;
  END IF;

  -- Caso INSERT: asegurar entrada inicial de registro
  IF TG_OP = 'INSERT' THEN
    IF jsonb_array_length(v_hist) = 0 THEN
      NEW.historial_estados := jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', NULL,
          'estado_nuevo', COALESCE(NEW.estado, 'Pendiente'),
          'fecha', COALESCE(NEW.created_at, v_now),
          'usuario_nombre', COALESCE(v_actor_name, v_solicitante),
          'usuario_email', COALESCE(v_actor_email, v_solicitante_email),
          'usuario_id', v_uid,
          'comentario', 'Solicitud registrada'
        )
      );
    END IF;
    RETURN NEW;
  END IF;

  -- Caso UPDATE: auditar cambios de estado
  IF TG_OP = 'UPDATE' AND NEW.estado IS DISTINCT FROM OLD.estado THEN
    v_estado_norm := lower(trim(COALESCE(NEW.estado, '')));
    v_actor_name := COALESCE(
      v_actor_name,
      NULLIF(trim(COALESCE(NEW.autorizado_por, '')), ''),
      'Administración Central'
    );

    -- Capturar hitos oficiales según el estado destino
    IF v_estado_norm IN ('aprobada', 'aprobado') THEN
      NEW.fecha_aprobacion := COALESCE(NEW.fecha_aprobacion, v_now);
      NEW.aprobado_por := COALESCE(NULLIF(trim(COALESCE(NEW.aprobado_por, '')), ''), v_actor_name);
    ELSIF v_estado_norm IN ('finalizada', 'finalizado', 'entregada', 'entregado', 'completada', 'completado') THEN
      -- Preservar fecha_aprobacion previa si existía
      IF NEW.fecha_aprobacion IS NULL AND OLD.fecha_aprobacion IS NOT NULL THEN
        NEW.fecha_aprobacion := OLD.fecha_aprobacion;
        NEW.aprobado_por := COALESCE(NEW.aprobado_por, OLD.aprobado_por);
      END IF;
      NEW.fecha_finalizacion := COALESCE(NEW.fecha_finalizacion, v_now);
      NEW.finalizado_por := COALESCE(NULLIF(trim(COALESCE(NEW.finalizado_por, '')), ''), v_actor_name);
    ELSIF v_estado_norm = 'pendiente' THEN
      NEW.fecha_aprobacion := NULL;
      NEW.aprobado_por := NULL;
      NEW.fecha_finalizacion := NULL;
      NEW.finalizado_por := NULL;
    END IF;

    -- Evitar duplicar si el cliente ya adjuntó el nuevo evento en historial_estados
    v_old_len := CASE
      WHEN OLD.historial_estados IS NOT NULL AND jsonb_typeof(OLD.historial_estados) = 'array'
        THEN jsonb_array_length(OLD.historial_estados)
      ELSE 0
    END;
    v_new_len := jsonb_array_length(v_hist);

    IF v_new_len <= v_old_len THEN
      -- Si aún no había historial base, sembrar creación
      IF v_new_len = 0 THEN
        v_hist := jsonb_build_array(
          jsonb_build_object(
            'estado_anterior', NULL,
            'estado_nuevo', COALESCE(OLD.estado, 'Pendiente'),
            'fecha', COALESCE(OLD.created_at, v_now),
            'usuario_nombre', v_solicitante,
            'usuario_email', v_solicitante_email,
            'usuario_id', NULL,
            'comentario', 'Solicitud registrada'
          )
        );
      END IF;

      v_hist := v_hist || jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', OLD.estado,
          'estado_nuevo', NEW.estado,
          'fecha', v_now,
          'usuario_nombre', v_actor_name,
          'usuario_email', v_actor_email,
          'usuario_id', v_uid,
          'comentario', CASE WHEN v_estado_norm IN ('rechazada', 'rechazado') THEN v_motivo ELSE NULL END
        )
      );
      NEW.historial_estados := v_hist;
    ELSE
      -- Verificar que el último registro tenga fecha y usuario válidos
      v_last_entry := v_hist -> (v_new_len - 1);
      IF v_last_entry IS NOT NULL AND (v_last_entry ->> 'usuario_nombre') IS NULL THEN
        v_hist := jsonb_set(
          v_hist,
          ARRAY[(v_new_len - 1)::text, 'usuario_nombre'],
          to_jsonb(v_actor_name)
        );
        NEW.historial_estados := v_hist;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.solicitudes_combustible') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_solicitudes_combustible_historial ON public.solicitudes_combustible;
    CREATE TRIGGER trg_solicitudes_combustible_historial
      BEFORE INSERT OR UPDATE ON public.solicitudes_combustible
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_registrar_historial_estado_solicitud();
  END IF;

  IF to_regclass('public.solicitudes_compra') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_solicitudes_compra_historial ON public.solicitudes_compra;
    CREATE TRIGGER trg_solicitudes_compra_historial
      BEFORE INSERT OR UPDATE ON public.solicitudes_compra
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_registrar_historial_estado_solicitud();
  END IF;
END $$;

-- -----------------------------------------------------------------------------------------
-- 4. SEMBRAR PERMISO `ver_historial_procesos_solicitudes` EN public.role_permissions
-- -----------------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.role_permissions') IS NOT NULL THEN
    UPDATE public.role_permissions
    SET permissions = COALESCE(permissions, '{}'::jsonb) || jsonb_build_object('ver_historial_procesos_solicitudes', true)
    WHERE lower(role) IN ('admin', 'superadmin')
      AND NOT (COALESCE(permissions, '{}'::jsonb) ? 'ver_historial_procesos_solicitudes');

    UPDATE public.role_permissions
    SET permissions = COALESCE(permissions, '{}'::jsonb) || jsonb_build_object(
      'ver_historial_procesos_solicitudes',
      (
        COALESCE((permissions ->> 'edit_solicitudes_combustible')::boolean, false)
        OR COALESCE((permissions ->> 'aprobar_solicitudes_combustible')::boolean, false)
        OR COALESCE((permissions ->> 'edit_solicitudes_compra')::boolean, false)
        OR COALESCE((permissions ->> 'aprobar_solicitudes_compra')::boolean, false)
      )
    )
    WHERE lower(role) NOT IN ('admin', 'superadmin')
      AND NOT (COALESCE(permissions, '{}'::jsonb) ? 'ver_historial_procesos_solicitudes');
  END IF;
END $$;

-- -----------------------------------------------------------------------------------------
-- 5. REFRESCAR ESQUEMA DE POSTGREST
-- -----------------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.solicitudes_combustible') IS NOT NULL THEN
    ANALYZE public.solicitudes_combustible;
  END IF;
  IF to_regclass('public.solicitudes_compra') IS NOT NULL THEN
    ANALYZE public.solicitudes_compra;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
