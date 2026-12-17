-- ============================================================================
-- MIGRACIÓN 78: Fondo Personalizado para Recorte de Fotografías (Solo Admin)
-- Fecha: 2026-12-16
-- 100% Idempotente y segura para re-ejecución
-- ============================================================================
-- Qué hace esta migración:
--   1. Crea la función public.is_admin_for_photo_background() para validar
--      estrictamente que solo usuarios con rol Admin / Superadmin puedan
--      modificar la imagen y configuración de fondo personalizado.
--   2. Inicializa la clave 'carnet_foto_fondo_personalizado' en
--      public.configuracion (sin sobrescribir valores ya guardados).
--   3. Crea la RPC segura public.save_carnet_custom_photo_background(JSONB)
--      que valida permisos de administrador en el servidor y guarda la
--      configuración en public.configuracion.
--   4. Asegura lectura pública/autenticada de la configuración (para que
--      también aparezca en la página pública de Solicitud de Carnet) y
--      políticas de Storage (lectura pública, escritura exclusiva de admins)
--      para las carpetas logos/fondos-carnet/* y fondos-carnet/*.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. FUNCIÓN DE VERIFICACIÓN ESTRICTA DE ADMINISTRADOR
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin_for_photo_background()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_role TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_email = 'christopher.snap@gmail.com' THEN
    RETURN TRUE;
  END IF;

  SELECT lower(COALESCE(ur.role, ''))
  INTO v_role
  FROM public.user_roles ur
  WHERE ur.id = v_uid
    AND COALESCE(ur.activo, true) = true
    AND lower(COALESCE(ur.role, '')) NOT IN ('inactivo', 'pendiente')
  LIMIT 1;

  RETURN v_role IN ('admin', 'superadmin', 'administrador');
END;
$$;

REVOKE ALL ON FUNCTION public.is_admin_for_photo_background() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_for_photo_background() TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. CLAVE INICIAL EN public.configuracion (NO SOBRESCRIBE SI YA EXISTE)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.configuracion') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.configuracion
      WHERE clave = 'carnet_foto_fondo_personalizado'
    ) THEN
      INSERT INTO public.configuracion (clave, valor)
      VALUES (
        'carnet_foto_fondo_personalizado',
        '{"enabled":false,"label":"Fondo Institucional","imageUrl":null,"fitMode":"cover","updatedAt":null,"updatedBy":null}'
      );
    END IF;
  END IF;
END $$;

-- Garantizar política de lectura pública para que el formulario público de
-- Solicitud de Carnet y los usuarios socorristas puedan cargar el fondo activo.
DO $$
BEGIN
  IF to_regclass('public.configuracion') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'configuracion'
        AND policyname = 'Lectura publica fondo personalizado carnet'
    ) THEN
      CREATE POLICY "Lectura publica fondo personalizado carnet"
        ON public.configuracion
        FOR SELECT
        TO anon, authenticated
        USING (clave = 'carnet_foto_fondo_personalizado');
    END IF;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. RPC SEGURA SOLO PARA ADMINISTRADORES: GUARDAR FONDO PERSONALIZADO
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_carnet_custom_photo_background(p_config JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_actor TEXT;
  v_enabled BOOLEAN;
  v_label TEXT;
  v_image_url TEXT;
  v_fit_mode TEXT;
  v_payload JSONB;
BEGIN
  IF NOT public.is_admin_for_photo_background() THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Solo los usuarios administradores pueden configurar el fondo personalizado de fotografías.'
    );
  END IF;

  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'La configuración proporcionada no es válida.'
    );
  END IF;

  v_enabled := COALESCE((p_config ->> 'enabled')::boolean, false);
  v_label := left(
    COALESCE(NULLIF(trim(p_config ->> 'label'), ''), 'Fondo Institucional'),
    36
  );
  v_image_url := NULLIF(trim(COALESCE(p_config ->> 'imageUrl', '')), '');
  v_fit_mode := CASE
    WHEN COALESCE(p_config ->> 'fitMode', 'cover') = 'contain' THEN 'contain'
    ELSE 'cover'
  END;

  IF v_enabled AND v_image_url IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Debes subir una imagen antes de activar el fondo personalizado.'
    );
  END IF;

  SELECT COALESCE(
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_completo'), ''),
    NULLIF(TRIM(to_jsonb(ur) ->> 'nombre_usuario'), ''),
    NULLIF(TRIM(auth.jwt() ->> 'email'), ''),
    'Administrador'
  )
  INTO v_actor
  FROM public.user_roles ur
  WHERE ur.id = v_uid
  LIMIT 1;

  v_payload := jsonb_build_object(
    'enabled', v_enabled,
    'label', v_label,
    'imageUrl', v_image_url,
    'fitMode', v_fit_mode,
    'updatedAt', NOW(),
    'updatedBy', COALESCE(v_actor, 'Administrador')
  );

  IF EXISTS (
    SELECT 1 FROM public.configuracion WHERE clave = 'carnet_foto_fondo_personalizado'
  ) THEN
    UPDATE public.configuracion
    SET valor = v_payload::text
    WHERE clave = 'carnet_foto_fondo_personalizado';
  ELSE
    INSERT INTO public.configuracion (clave, valor)
    VALUES ('carnet_foto_fondo_personalizado', v_payload::text);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'config', v_payload
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_carnet_custom_photo_background(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_carnet_custom_photo_background(JSONB) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. STORAGE BUCKETS Y POLÍTICAS PARA IMÁGENES DE FONDO PERSONALIZADO
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('socorristas', 'socorristas', true, 10485760, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
      ('logos', 'logos', true, 10485760, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL THEN
    -- Lectura pública para que todos puedan descargar y aplicar el fondo en Canvas
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname = 'fondos_carnet_public_read'
    ) THEN
      CREATE POLICY "fondos_carnet_public_read"
        ON storage.objects
        FOR SELECT
        TO anon, authenticated
        USING (
          (bucket_id = 'socorristas' AND name LIKE 'logos/fondos-carnet/%')
          OR (bucket_id = 'logos' AND name LIKE 'fondos-carnet/%')
        );
    END IF;

    -- Escritura (INSERT) exclusiva de administradores
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname = 'fondos_carnet_admin_insert'
    ) THEN
      CREATE POLICY "fondos_carnet_admin_insert"
        ON storage.objects
        FOR INSERT
        TO authenticated
        WITH CHECK (
          public.is_admin_for_photo_background()
          AND (
            (bucket_id = 'socorristas' AND name LIKE 'logos/fondos-carnet/%')
            OR (bucket_id = 'logos' AND name LIKE 'fondos-carnet/%')
          )
        );
    END IF;

    -- Actualización (UPDATE) exclusiva de administradores
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname = 'fondos_carnet_admin_update'
    ) THEN
      CREATE POLICY "fondos_carnet_admin_update"
        ON storage.objects
        FOR UPDATE
        TO authenticated
        USING (
          public.is_admin_for_photo_background()
          AND (
            (bucket_id = 'socorristas' AND name LIKE 'logos/fondos-carnet/%')
            OR (bucket_id = 'logos' AND name LIKE 'fondos-carnet/%')
          )
        )
        WITH CHECK (
          public.is_admin_for_photo_background()
          AND (
            (bucket_id = 'socorristas' AND name LIKE 'logos/fondos-carnet/%')
            OR (bucket_id = 'logos' AND name LIKE 'fondos-carnet/%')
          )
        );
    END IF;

    -- Eliminación (DELETE) exclusiva de administradores
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname = 'fondos_carnet_admin_delete'
    ) THEN
      CREATE POLICY "fondos_carnet_admin_delete"
        ON storage.objects
        FOR DELETE
        TO authenticated
        USING (
          public.is_admin_for_photo_background()
          AND (
            (bucket_id = 'socorristas' AND name LIKE 'logos/fondos-carnet/%')
            OR (bucket_id = 'logos' AND name LIKE 'fondos-carnet/%')
          )
        );
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
