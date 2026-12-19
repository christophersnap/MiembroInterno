-- =========================================================================================
-- MIGRACIÓN 82: OCULTAR CORREO Y NOMBRE PERSONAL DEL USUARIO ADMIN EN SOLICITUDES DE CARNET
--               (MOSTRAR ÚNICAMENTE "Admin" EN HISTORIAL, OBSERVACIONES Y REGISTROS)
-- Cruz Verde Salvadoreña - Sistema Institucional
-- =========================================================================================
-- Qué realiza esta migración (100% idempotente, NO borra registros):
-- 1. Crea la función auxiliar `public.fn_is_carnet_admin_uid(UUID)` para detectar si el
--    usuario autenticado tiene rol `admin` o `superadmin`.
-- 2. Actualiza el trigger `public.fn_registrar_historial_solicitud_carnet()` para que,
--    cuando un usuario `admin`/`superadmin` cree, revise, observe, apruebe, cancele,
--    corrija o reactive una solicitud de carnet, SIEMPRE se guarde `Admin` y `usuario_email = NULL`
--    (nunca su correo ni su nombre personal).
-- 3. Actualiza las RPC `corregir_solicitud_carnet`, `cancelar_solicitud_carnet`,
--    `solicitar_reactivacion_solicitud` y `reactivar_solicitud_cerrada` para aplicar la misma
--    regla en solicitudes de carnet.
-- 4. Limpia y anonimiza los registros ya existentes en `public.solicitudes_carnet` (y respaldos
--    en `public.configuracion`) reemplazando correos y nombres personales de usuarios admin
--    por `Admin` y limpiando `usuario_email` en `historial_estados`.
-- 5. Recarga el esquema de PostgREST.
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. FUNCIÓN AUXILIAR: DETECTAR SI UN UUID ES ADMIN / SUPERADMIN
-- -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_is_carnet_admin_uid(p_uid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF p_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT lower(trim(COALESCE(ur.role, '')))
  INTO v_role
  FROM public.user_roles ur
  WHERE ur.id = p_uid
  LIMIT 1;

  RETURN v_role IN ('admin', 'superadmin', 'super_admin');
END;
$$;

-- -----------------------------------------------------------------------------------------
-- 2. ACTUALIZAR TRIGGER DE HISTORIAL EN public.solicitudes_carnet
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
  v_is_admin BOOLEAN := FALSE;
  v_actor_name TEXT;
  v_actor_email TEXT;
  v_ur_json JSONB;
  v_hist JSONB;
  v_old_len INT := 0;
  v_new_len INT := 0;
  v_last_entry JSONB;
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
  -- Resolver identidad del usuario autenticado (si es admin, SIEMPRE 'Admin' y sin correo)
  IF v_uid IS NOT NULL THEN
    v_is_admin := public.fn_is_carnet_admin_uid(v_uid);

    IF v_is_admin THEN
      v_actor_name := 'Admin';
      v_actor_email := NULL;
    ELSE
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
          NULLIF(trim(COALESCE(v_ur_json ->> 'nombre', '')), '')
        );
      END IF;
      v_actor_email := COALESCE(v_actor_email, NULLIF(trim(COALESCE(auth.jwt() ->> 'email', '')), ''));
    END IF;
  END IF;

  v_hist := COALESCE(NEW.historial_estados, '[]'::jsonb);
  IF jsonb_typeof(v_hist) <> 'array' THEN
    v_hist := '[]'::jsonb;
  END IF;

  -- Caso INSERT: fijar fecha_solicitud_original y evento inicial
  IF TG_OP = 'INSERT' THEN
    NEW.fecha_solicitud := COALESCE(NEW.fecha_solicitud, v_now);
    NEW.fecha_solicitud_original := COALESCE(NEW.fecha_solicitud_original, NEW.fecha_solicitud, v_now);

    IF v_is_admin THEN
      NEW.solicitado_por := 'Admin';
      NEW.solicitado_por_email := NULL;
    END IF;

    IF jsonb_array_length(v_hist) = 0 THEN
      NEW.historial_estados := jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', NULL,
          'estado_nuevo', COALESCE(NEW.estado_solicitud, 'Pendiente'),
          'fecha', NEW.fecha_solicitud_original,
          'usuario_nombre', CASE
            WHEN v_is_admin THEN 'Admin'
            ELSE COALESCE(
              NULLIF(trim(COALESCE(NEW.solicitado_por, '')), ''),
              v_actor_name,
              'Solicitante'
            )
          END,
          'usuario_email', CASE
            WHEN v_is_admin THEN NULL
            ELSE COALESCE(
              NULLIF(trim(COALESCE(NEW.solicitado_por_email, '')), ''),
              v_actor_email
            )
          END,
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
    ELSIF v_is_admin THEN
      -- Asegurar que entradas recién insertadas por admin no expongan correo ni nombre personal
      NEW.historial_estados := (
        SELECT jsonb_agg(
          elem || jsonb_build_object('usuario_nombre', 'Admin', 'usuario_email', NULL)
        )
        FROM jsonb_array_elements(v_hist) elem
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

  -- Si un admin actualiza campos de autoría, forzar siempre 'Admin'
  IF v_is_admin THEN
    IF NEW.revisado_por IS DISTINCT FROM OLD.revisado_por AND NEW.revisado_por IS NOT NULL THEN
      NEW.revisado_por := 'Admin';
    END IF;
    IF NEW.ultima_observacion_por IS DISTINCT FROM OLD.ultima_observacion_por AND NEW.ultima_observacion_por IS NOT NULL THEN
      NEW.ultima_observacion_por := 'Admin';
    END IF;
    IF NEW.cancelado_por IS DISTINCT FROM OLD.cancelado_por AND NEW.cancelado_por IS NOT NULL THEN
      NEW.cancelado_por := 'Admin';
    END IF;
    IF NEW.completado_por IS DISTINCT FROM OLD.completado_por AND NEW.completado_por IS NOT NULL THEN
      NEW.completado_por := 'Admin';
    END IF;
  END IF;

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
    NEW.ultima_observacion_por := CASE
      WHEN v_is_admin THEN 'Admin'
      ELSE COALESCE(
        v_actor_name,
        NULLIF(trim(COALESCE(NEW.revisado_por, '')), ''),
        'Admin'
      )
    END;
    NEW.ultima_observacion_at := v_now;
    IF COALESCE(NEW.total_observaciones, 0) <= COALESCE(OLD.total_observaciones, 0) THEN
      NEW.total_observaciones := COALESCE(OLD.total_observaciones, 0) + 1;
    END IF;
  END IF;

  v_old_len := CASE
    WHEN OLD.historial_estados IS NOT NULL AND jsonb_typeof(OLD.historial_estados) = 'array'
      THEN jsonb_array_length(OLD.historial_estados)
    ELSE 0
  END;
  v_new_len := jsonb_array_length(v_hist);

  -- Si el cliente/RPC ya adjuntó una entrada nueva y el actor es admin, asegurar que quede como 'Admin' y sin correo
  IF v_is_admin AND v_new_len > v_old_len AND v_new_len > 0 THEN
    v_last_entry := v_hist -> (v_new_len - 1);
    v_last_entry := v_last_entry || jsonb_build_object('usuario_nombre', 'Admin', 'usuario_email', NULL);
    v_hist := jsonb_set(v_hist, ARRAY[(v_new_len - 1)::text], v_last_entry, false);
    NEW.historial_estados := v_hist;
  END IF;

  -- Registrar en historial_estados si hubo transición relevante y el cliente/RPC no la adjuntó ya
  IF v_estado_changed OR v_obs_changed_while_observed OR v_correccion_changed THEN
    IF v_new_len <= v_old_len THEN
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
        v_actor_name := CASE
          WHEN v_is_admin THEN 'Admin'
          ELSE COALESCE(
            v_actor_name,
            NULLIF(trim(COALESCE(NEW.solicitado_por, '')), ''),
            'Solicitante'
          )
        END;
      ELSIF NEW.estado_solicitud = 'Observada' THEN
        v_tipo_evento := 'observacion';
        v_observacion_entry := v_new_obs;
        v_comentario := COALESCE(v_new_obs, 'Solicitud marcada como Observada');
        v_actor_name := CASE
          WHEN v_is_admin THEN 'Admin'
          ELSE COALESCE(
            v_actor_name,
            NULLIF(trim(COALESCE(NEW.revisado_por, '')), ''),
            'Admin'
          )
        END;
      ELSIF NEW.estado_solicitud IN ('Cancelada', 'Cancelado') THEN
        v_tipo_evento := 'cancelacion';
        v_observacion_entry := NULL;
        v_comentario := COALESCE(
          NULLIF(trim(COALESCE(NEW.motivo_cancelacion, '')), ''),
          v_new_obs,
          'Solicitud cancelada'
        );
        v_actor_name := CASE
          WHEN v_is_admin THEN 'Admin'
          ELSE COALESCE(
            v_actor_name,
            NULLIF(trim(COALESCE(NEW.cancelado_por, NEW.revisado_por, '')), ''),
            'Solicitante'
          )
        END;
      ELSE
        v_tipo_evento := 'cambio_estado';
        v_observacion_entry := CASE WHEN v_new_obs IS DISTINCT FROM v_old_obs THEN v_new_obs ELSE NULL END;
        v_comentario := CASE
          WHEN v_new_obs IS DISTINCT FROM v_old_obs THEN v_new_obs
          ELSE NULL
        END;
        v_actor_name := CASE
          WHEN v_is_admin THEN 'Admin'
          ELSE COALESCE(
            v_actor_name,
            NULLIF(trim(COALESCE(NEW.completado_por, NEW.revisado_por, '')), ''),
            'Admin'
          )
        END;
      END IF;

      v_hist := v_hist || jsonb_build_array(
        jsonb_build_object(
          'estado_anterior', OLD.estado_solicitud,
          'estado_nuevo', NEW.estado_solicitud,
          'fecha', v_now,
          'usuario_nombre', v_actor_name,
          'usuario_email', CASE WHEN v_is_admin THEN NULL ELSE v_actor_email END,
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

-- -----------------------------------------------------------------------------------------
-- 3. ACTUALIZAR RPCs PARA QUE ADMIN SIEMPRE SE GUARDE COMO 'Admin' SIN CORREO EN CARNET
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
  v_is_admin BOOLEAN := FALSE;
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

  -- Resolver actor autenticado (si es admin, SIEMPRE 'Admin' y sin correo)
  v_is_admin := public.fn_is_carnet_admin_uid(v_uid);
  IF v_is_admin THEN
    v_actor_name := 'Admin';
    v_actor_email := NULL;
  ELSE
    SELECT to_jsonb(ur) INTO v_ur_json FROM public.user_roles ur WHERE ur.id = v_uid LIMIT 1;
    IF v_ur_json IS NOT NULL THEN
      v_actor_email := NULLIF(trim(COALESCE(v_ur_json ->> 'email', '')), '');
      v_actor_name := COALESCE(
        NULLIF(trim(COALESCE(v_ur_json ->> 'nombre_completo', '')), ''),
        NULLIF(trim(COALESCE(v_ur_json ->> 'nombre_usuario', '')), ''),
        NULLIF(trim(COALESCE(v_ur_json ->> 'nombre', '')), '')
      );
    END IF;
    v_actor_email := COALESCE(v_actor_email, NULLIF(trim(COALESCE(auth.jwt() ->> 'email', '')), ''));
    v_actor_name := COALESCE(v_actor_name, NULLIF(trim(COALESCE(v_sol.solicitado_por, '')), ''), 'Solicitante');
  END IF;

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
          'usuario_nombre', COALESCE(NULLIF(trim(COALESCE(v_sol.revisado_por, '')), ''), 'Admin'),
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
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := now();
BEGIN
  IF v_uid IS NULL THEN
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
  v_actor := CASE
    WHEN public.fn_is_carnet_admin_uid(v_uid) THEN 'Admin'
    ELSE NULLIF(trim(COALESCE(p_cancelado_por, '')), '')
  END;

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
  v_is_admin BOOLEAN := FALSE;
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

  v_is_admin := public.fn_is_carnet_admin_uid(v_uid);

  IF p_tipo = 'carnet' AND v_is_admin THEN
    v_actor := 'Admin';
    v_email := NULL;
  ELSE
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
  END IF;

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
  v_is_admin BOOLEAN := FALSE;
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

  v_is_admin := public.fn_is_carnet_admin_uid(v_uid);

  IF p_tipo = 'carnet' AND v_is_admin THEN
    v_actor := 'Admin';
    v_email := NULL;
  ELSE
    SELECT COALESCE(
      NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_completo'), ''),
      NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_usuario'), ''),
      v_email,
      'Admin'
    )
    INTO v_actor
    FROM public.user_roles ur
    WHERE ur.id = v_uid
    LIMIT 1;
    v_actor := COALESCE(v_actor, v_email, 'Admin');
  END IF;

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

-- -----------------------------------------------------------------------------------------
-- 4. LIMPIEZA Y ANONIMIZACIÓN DE REGISTROS EXISTENTES EN public.solicitudes_carnet
-- -----------------------------------------------------------------------------------------
DO $$
DECLARE
  v_admin_ids TEXT[] := ARRAY[]::TEXT[];
  v_admin_tokens TEXT[] := ARRAY[]::TEXT[];
  v_token TEXT;
  v_row RECORD;
  v_new_hist JSONB;
  v_elem JSONB;
  v_elem_uid TEXT;
  v_elem_email TEXT;
  v_elem_name TEXT;
  v_is_admin_elem BOOLEAN;
  v_new_obs TEXT;
BEGIN
  IF to_regclass('public.solicitudes_carnet') IS NULL THEN
    RETURN;
  END IF;

  -- Recolectar IDs, correos y nombres personales de todos los usuarios con rol admin / superadmin
  SELECT
    COALESCE(array_agg(DISTINCT lower(ur.id::text)), ARRAY[]::TEXT[]),
    COALESCE(
      array_agg(DISTINCT tok) FILTER (WHERE tok IS NOT NULL AND tok <> ''),
      ARRAY[]::TEXT[]
    )
  INTO v_admin_ids, v_admin_tokens
  FROM public.user_roles ur
  LEFT JOIN auth.users au ON au.id = ur.id
  CROSS JOIN LATERAL unnest(ARRAY[
    lower(trim(COALESCE(au.email, ''))),
    lower(trim(COALESCE(to_jsonb(ur) ->> 'email', ''))),
    lower(trim(COALESCE(to_jsonb(ur) ->> 'nombre_completo', ''))),
    lower(trim(COALESCE(to_jsonb(ur) ->> 'nombre_usuario', ''))),
    lower(trim(COALESCE(to_jsonb(ur) ->> 'nombre', ''))),
    lower(trim(COALESCE(au.raw_user_meta_data ->> 'full_name', ''))),
    lower(trim(COALESCE(au.raw_user_meta_data ->> 'nombre_completo', ''))),
    lower(trim(COALESCE(au.raw_user_meta_data ->> 'nombre_usuario', '')))
  ]) AS tok
  WHERE lower(trim(COALESCE(ur.role, ''))) IN ('admin', 'superadmin', 'super_admin');

  -- Añadir alias administrativos genéricos para homogeneizarlos a 'Admin'
  v_admin_tokens := v_admin_tokens || ARRAY['administrador', 'administracion', 'administración', 'superadmin', 'super admin'];

  -- 4.1 Limpiar columnas escalares en public.solicitudes_carnet
  UPDATE public.solicitudes_carnet
  SET
    revisado_por = CASE
      WHEN lower(trim(COALESCE(revisado_por, ''))) = ANY(v_admin_tokens)
        OR COALESCE(revisado_por, '') LIKE '%@%'
        THEN 'Admin'
      ELSE revisado_por
    END,
    ultima_observacion_por = CASE
      WHEN lower(trim(COALESCE(ultima_observacion_por, ''))) = ANY(v_admin_tokens)
        OR COALESCE(ultima_observacion_por, '') LIKE '%@%'
        THEN 'Admin'
      ELSE ultima_observacion_por
    END,
    cancelado_por = CASE
      WHEN lower(trim(COALESCE(cancelado_por, ''))) = ANY(v_admin_tokens)
        THEN 'Admin'
      ELSE cancelado_por
    END,
    completado_por = CASE
      WHEN lower(trim(COALESCE(completado_por, ''))) = ANY(v_admin_tokens)
        OR COALESCE(completado_por, '') LIKE '%@%'
        THEN 'Admin'
      ELSE completado_por
    END,
    reactivacion_solicitada_por = CASE
      WHEN lower(trim(COALESCE(reactivacion_solicitada_por, ''))) = ANY(v_admin_tokens)
        THEN 'Admin'
      ELSE reactivacion_solicitada_por
    END,
    reactivado_por = CASE
      WHEN lower(trim(COALESCE(reactivado_por, ''))) = ANY(v_admin_tokens)
        OR COALESCE(reactivado_por, '') LIKE '%@%'
        THEN 'Admin'
      ELSE reactivado_por
    END,
    solicitado_por = CASE
      WHEN lower(trim(COALESCE(solicitado_por, ''))) = ANY(v_admin_tokens)
        OR lower(trim(COALESCE(solicitado_por_email, ''))) = ANY(v_admin_tokens)
        THEN 'Admin'
      ELSE solicitado_por
    END,
    solicitado_por_email = CASE
      WHEN lower(trim(COALESCE(solicitado_por_email, ''))) = ANY(v_admin_tokens)
        OR lower(trim(COALESCE(solicitado_por, ''))) = ANY(v_admin_tokens)
        THEN NULL
      ELSE solicitado_por_email
    END
  WHERE
    lower(trim(COALESCE(revisado_por, ''))) = ANY(v_admin_tokens)
    OR COALESCE(revisado_por, '') LIKE '%@%'
    OR lower(trim(COALESCE(ultima_observacion_por, ''))) = ANY(v_admin_tokens)
    OR COALESCE(ultima_observacion_por, '') LIKE '%@%'
    OR lower(trim(COALESCE(cancelado_por, ''))) = ANY(v_admin_tokens)
    OR lower(trim(COALESCE(completado_por, ''))) = ANY(v_admin_tokens)
    OR COALESCE(completado_por, '') LIKE '%@%'
    OR lower(trim(COALESCE(reactivacion_solicitada_por, ''))) = ANY(v_admin_tokens)
    OR lower(trim(COALESCE(reactivado_por, ''))) = ANY(v_admin_tokens)
    OR COALESCE(reactivado_por, '') LIKE '%@%'
    OR lower(trim(COALESCE(solicitado_por, ''))) = ANY(v_admin_tokens)
    OR lower(trim(COALESCE(solicitado_por_email, ''))) = ANY(v_admin_tokens);

  -- 4.2 Limpiar entradas dentro de historial_estados JSONB y textos "[Reactivada por ...]"
  FOR v_row IN
    SELECT id, historial_estados, observaciones
    FROM public.solicitudes_carnet
    WHERE (historial_estados IS NOT NULL AND jsonb_typeof(historial_estados) = 'array' AND jsonb_array_length(historial_estados) > 0)
       OR (observaciones IS NOT NULL AND observaciones ILIKE '%[Reactivada por %')
  LOOP
    v_new_hist := '[]'::jsonb;
    IF v_row.historial_estados IS NOT NULL AND jsonb_typeof(v_row.historial_estados) = 'array' THEN
      FOR v_elem IN SELECT * FROM jsonb_array_elements(v_row.historial_estados)
      LOOP
        v_elem_uid := lower(trim(COALESCE(v_elem ->> 'usuario_id', '')));
        v_elem_email := lower(trim(COALESCE(v_elem ->> 'usuario_email', '')));
        v_elem_name := lower(trim(COALESCE(v_elem ->> 'usuario_nombre', '')));

        v_is_admin_elem := (
          (v_elem_uid <> '' AND v_elem_uid = ANY(v_admin_ids))
          OR (v_elem_email <> '' AND v_elem_email = ANY(v_admin_tokens))
          OR (v_elem_name <> '' AND v_elem_name = ANY(v_admin_tokens))
          OR (
            COALESCE(v_elem ->> 'tipo_evento', '') IN ('observacion', 'cambio_estado', 'reactivacion')
            AND v_elem_name LIKE '%@%'
          )
        );

        IF v_is_admin_elem THEN
          v_elem := v_elem || jsonb_build_object('usuario_nombre', 'Admin', 'usuario_email', NULL);
        END IF;

        v_new_hist := v_new_hist || jsonb_build_array(v_elem);
      END LOOP;
    END IF;

    v_new_obs := v_row.observaciones;
    IF v_new_obs IS NOT NULL AND v_new_obs ILIKE '%[Reactivada por %' THEN
      FOREACH v_token IN ARRAY v_admin_tokens
      LOOP
        IF v_token <> '' THEN
          v_new_obs := regexp_replace(
            v_new_obs,
            '\[Reactivada por ' || regexp_replace(v_token, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') || '\]:',
            '[Reactivada por Admin]:',
            'gi'
          );
        END IF;
      END LOOP;
    END IF;

    IF v_new_hist IS DISTINCT FROM COALESCE(v_row.historial_estados, '[]'::jsonb)
       OR v_new_obs IS DISTINCT FROM v_row.observaciones THEN
      UPDATE public.solicitudes_carnet
      SET
        historial_estados = CASE
          WHEN v_row.historial_estados IS NOT NULL AND jsonb_typeof(v_row.historial_estados) = 'array'
            THEN v_new_hist
          ELSE historial_estados
        END,
        observaciones = v_new_obs
      WHERE id = v_row.id;
    END IF;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------------------
-- 5. REFRESCAR ESQUEMA DE POSTGREST
-- -----------------------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
