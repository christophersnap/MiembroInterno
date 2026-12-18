import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Shield,
  Mail,
  Lock,
  User,
  Phone,
  CheckCircle2,
  Clock,
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  IdCard,
  Calendar,
  KeyRound,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { useSettings } from '../contexts/SettingsContext';
import { getApiUrl } from '../lib/api';
import { getElSalvadorIsoTimestamp } from '../utils/dateUtils';
import { normalizeCarnetInput } from '../utils/socorristaPerfilCambios';

interface VerifiedCarnetInfo {
  socorrista_id: number;
  carnet: string;
  iniciales: string;
  seccional_id: number | null;
  seccional_nombre: string;
  tiene_dui: boolean;
  tipo_documento?: string;
  es_extranjero?: boolean;
  estado_socorrista: string;
}

interface DetectedDocInfo {
  encontrado: boolean;
  tiene_documento: boolean;
  tipo_documento: string;
  etiqueta_documento: string;
  es_extranjero: boolean;
}

export default function Registro() {
  const { logos } = useSettings();

  // Paso 1: Verificación por carnet + fecha de nacimiento + últimos 4 caracteres del documento (DUI / Residencia / Pasaporte)
  const [step, setStep] = useState<1 | 2>(1);
  const [carnet, setCarnet] = useState('');
  const [fechaNacimiento, setFechaNacimiento] = useState('');
  const [duiUltimos4, setDuiUltimos4] = useState('');
  const [duiRequiredHint, setDuiRequiredHint] = useState(false);
  const [detectedDoc, setDetectedDoc] = useState<DetectedDocInfo | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifiedInfo, setVerifiedInfo] = useState<VerifiedCarnetInfo | null>(null);

  // Paso 2: Datos de la cuenta
  const [primerNombre, setPrimerNombre] = useState('');
  const [segundoNombre, setSegundoNombre] = useState('');
  const [primerApellido, setPrimerApellido] = useState('');
  const [segundoApellido, setSegundoApellido] = useState('');
  const [nombreCompletoRegistrado, setNombreCompletoRegistrado] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [telefono, setTelefono] = useState('');
  const [motivo, setMotivo] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inactiveNotice, setInactiveNotice] = useState<{
    estado: string;
    seccional?: string;
    message: string;
  } | null>(null);
  const [registroExitoso, setRegistroExitoso] = useState(false);

  const soloTexto = (val: string) =>
    val.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s]/g, '').toUpperCase();

  // Auto-detectar tipo de documento del carnet (DUI, Carnet de Minoridad, Carnet de Residencia o Pasaporte)
  useEffect(() => {
    const cleanCarnet = normalizeCarnetInput(carnet);
    if (!/^CVS-\d{4}-[A-Z0-9]{2}$/.test(cleanCarnet)) {
      setDetectedDoc(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { data, error: rpcErr } = await supabase.rpc('consultar_tipo_documento_por_carnet', {
          p_carnet: cleanCarnet,
        });
        if (cancelled || rpcErr || !data?.ok || !data?.encontrado) return;
        setDetectedDoc({
          encontrado: true,
          tiene_documento: Boolean(data.tiene_documento),
          tipo_documento: String(data.tipo_documento || 'DUI'),
          etiqueta_documento: String(data.etiqueta_documento || data.tipo_documento || 'DUI'),
          es_extranjero: Boolean(data.es_extranjero),
        });
      } catch {
        // Silencioso si aún no se ejecuta la migración 80
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [carnet]);

  const isForeignOrAlphaDoc = Boolean(
    detectedDoc?.es_extranjero ||
      detectedDoc?.tipo_documento === 'Carnet de Residencia' ||
      detectedDoc?.tipo_documento === 'Pasaporte' ||
      detectedDoc?.tipo_documento === 'Carnet de Minoridad'
  );
  const activeDocLabel = detectedDoc?.etiqueta_documento || 'DUI';

  const handleCarnetChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCarnet(normalizeCarnetInput(e.target.value));
    setError(null);
    setInactiveNotice(null);
    setDuiRequiredHint(false);
  };

  const handleDui4Change = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = isForeignOrAlphaDoc
      ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
      : e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    setDuiUltimos4(raw);
    setError(null);
  };

  const handleTelefonoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/\D/g, '').slice(0, 8);
    if (raw.length <= 4) {
      setTelefono(raw);
    } else {
      setTelefono(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
    }
  };

  const handleVerifyCarnet = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInactiveNotice(null);
    setDuiRequiredHint(false);

    const cleanCarnet = normalizeCarnetInput(carnet);
    if (!cleanCarnet || cleanCarnet === 'CVS') {
      setError('Ingresa tu número de carnet institucional (ej. CVS-0001-24).');
      return;
    }
    if (!fechaNacimiento) {
      setError('Ingresa tu fecha de nacimiento para verificar tu identidad.');
      return;
    }
    if (duiUltimos4.trim() !== '' && duiUltimos4.trim().length !== 4) {
      setError(
        `Si ingresas los últimos caracteres de tu ${activeDocLabel}, deben ser exactamente 4 caracteres.`
      );
      return;
    }

    setVerifying(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('validar_carnet_para_registro', {
        p_carnet: cleanCarnet,
        p_fecha_nacimiento: fechaNacimiento,
        p_dui_ultimos4: duiUltimos4.trim() || null,
      });

      if (rpcErr) {
        const msg = String(rpcErr.message || '').toLowerCase();
        if (msg.includes('could not find the function') || msg.includes('does not exist') || rpcErr.code === 'PGRST202') {
          throw new Error(
            'El servicio de verificación por carnet aún no está activado en la base de datos. Solicita al administrador ejecutar la Migración SQL 80.'
          );
        }
        throw rpcErr;
      }

      if (!data?.ok) {
        if (data?.tipo_documento || data?.es_extranjero) {
          setDetectedDoc({
            encontrado: true,
            tiene_documento: true,
            tipo_documento: String(data.tipo_documento || 'DUI'),
            etiqueta_documento: String(data.etiqueta_documento || data.tipo_documento || 'DUI'),
            es_extranjero: Boolean(data.es_extranjero),
          });
        }
        if (data?.code === 'ELEMENTO_INACTIVO') {
          const estadoActual = String(data?.estado_socorrista || 'Inactivo').trim();
          setInactiveNotice({
            estado: estadoActual,
            seccional: data?.seccional_nombre ? String(data.seccional_nombre) : undefined,
            message:
              data?.error ||
              'Tu expediente se encuentra en estado Inactivo. Solicita a tu Director cambiar el estado del elemento a miembro Activo para poder registrar tu cuenta y acceder al sistema.',
          });
          return;
        }
        if (data?.code === 'DUI_REQUERIDO' || data?.code === 'DOCUMENTO_REQUERIDO') {
          setDuiRequiredHint(true);
        }
        setError(data?.error || 'No se pudo validar tu número de carnet.');
        return;
      }

      // Validación defensiva adicional en cliente si el expediente no está en estado Activo
      const estadoSocorrista = String(data.estado_socorrista || 'Activo').trim();
      if (estadoSocorrista.toLowerCase() !== 'activo') {
        setInactiveNotice({
          estado: estadoSocorrista || 'Inactivo',
          seccional: data.seccional_nombre ? String(data.seccional_nombre) : undefined,
          message: `Tu expediente se encuentra en estado ${estadoSocorrista || 'Inactivo'}. Solicita a tu Director cambiar el estado del elemento a miembro Activo para poder registrar tu cuenta y acceder al sistema.`,
        });
        return;
      }

      setVerifiedInfo({
        socorrista_id: Number(data.socorrista_id),
        carnet: String(data.carnet || cleanCarnet),
        iniciales: String(data.iniciales || ''),
        seccional_id: data.seccional_id ? Number(data.seccional_id) : null,
        seccional_nombre: String(data.seccional_nombre || 'Cruz Verde Salvadoreña'),
        tiene_dui: Boolean(data.tiene_dui),
        tipo_documento: data.tipo_documento ? String(data.tipo_documento) : undefined,
        es_extranjero: Boolean(data.es_extranjero),
        estado_socorrista: estadoSocorrista,
      });
      setCarnet(String(data.carnet || cleanCarnet));
      setStep(2);
    } catch (err: any) {
      setError(err?.message || 'Ocurrió un error verificando tu carnet. Intenta nuevamente.');
    } finally {
      setVerifying(false);
    }
  };

  const guardarEnRespaldo = async (solicitud: any) => {
    try {
      const { data: configRows } = await supabase
        .from('configuracion')
        .select('*')
        .eq('clave', 'solicitudes_registro_store')
        .maybeSingle();

      let listaExistente: any[] = [];
      if (configRows?.valor) {
        try {
          listaExistente = JSON.parse(configRows.valor);
        } catch {
          listaExistente = [];
        }
      }

      listaExistente = listaExistente.filter(
        (s) => s.email !== solicitud.email && s.carnet !== solicitud.carnet
      );
      listaExistente.unshift(solicitud);

      await supabase.from('configuracion').upsert({
        clave: 'solicitudes_registro_store',
        valor: JSON.stringify(listaExistente),
      });
    } catch (fallbackError) {
      console.error('Error guardando en respaldo de configuracion:', fallbackError);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!verifiedInfo) {
      setStep(1);
      setError('Primero debes verificar tu número de carnet.');
      return;
    }
    if (String(verifiedInfo.estado_socorrista || 'Activo').trim().toLowerCase() !== 'activo') {
      setStep(1);
      setInactiveNotice({
        estado: verifiedInfo.estado_socorrista || 'Inactivo',
        seccional: verifiedInfo.seccional_nombre,
        message:
          'Solicita a tu Director cambiar el estado del elemento a miembro Activo para poder registrar tu cuenta y acceder al sistema.',
      });
      return;
    }

    if (!primerNombre.trim()) {
      setError('Por favor, ingresa tu primer nombre.');
      return;
    }
    if (!primerApellido.trim()) {
      setError('Por favor, ingresa tu primer apellido.');
      return;
    }

    const nombreCompleto = [
      primerNombre.trim(),
      segundoNombre.trim(),
      primerApellido.trim(),
      segundoApellido.trim(),
    ]
      .filter(Boolean)
      .join(' ');

    if (!email.trim() || !email.includes('@')) {
      setError('Por favor, ingresa un correo electrónico válido.');
      return;
    }
    if (password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden. Por favor verifícalas.');
      return;
    }
    const telefonoDigitos = telefono.replace(/\D/g, '');
    if (telefonoDigitos.length !== 8) {
      setError('Ingresa un número de teléfono de 8 dígitos con formato 0000-0000.');
      return;
    }

    setSubmitting(true);

    try {
      // 1. Crear el usuario en Supabase Auth mediante cliente secundario aislado
      const secondarySupabase = createClient(
        import.meta.env.VITE_SUPABASE_URL || '',
        import.meta.env.VITE_SUPABASE_ANON_KEY || '',
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        }
      );

      const { data: authData, error: authError } = await secondarySupabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            nombre_completo: nombreCompleto,
            primer_nombre: primerNombre.trim(),
            segundo_nombre: segundoNombre.trim() || null,
            primer_apellido: primerApellido.trim(),
            segundo_apellido: segundoApellido.trim() || null,
            telefono: telefono.trim(),
            seccional_id: verifiedInfo.seccional_id,
            socorrista_id: verifiedInfo.socorrista_id,
            carnet: verifiedInfo.carnet,
            tipo_usuario: 'socorrista',
            tipo_cuenta: 'socorrista',
          },
        },
      });

      let newUserId: string | undefined = authData.user?.id;
      if (authError) {
        const msg = String(authError.message || '');
        if (msg.includes('already registered') || msg.includes('User already registered')) {
          throw new Error(
            'Este correo electrónico ya se encuentra registrado en el sistema. Puedes iniciar sesión o recuperar tu contraseña.'
          );
        }
        if (msg.toLowerCase().includes('rate limit')) {
          newUserId = undefined;
        } else {
          throw authError;
        }
      }

      // 2. Insertar rol inicial PENDIENTE vinculado al socorrista y marcado como cuenta socorrista
      if (newUserId) {
        try {
          const { error: roleErr } = await supabase.from('user_roles').upsert({
            id: newUserId,
            role: 'pendiente',
            tipo_cuenta: 'socorrista',
            socorrista_id: verifiedInfo.socorrista_id,
            nombre_completo: nombreCompleto,
            nombre_usuario: nombreCompleto,
            telefono: telefono.trim(),
            seccional_id: verifiedInfo.seccional_id,
            activo: false,
            estado: 'pendiente',
            requires_password_reset: false,
          });
          if (roleErr) {
            await supabase.from('user_roles').upsert({
              id: newUserId,
              role: 'pendiente',
              socorrista_id: verifiedInfo.socorrista_id,
              requires_password_reset: false,
            });
          }
        } catch (rErr) {
          console.warn('Error no crítico asignando rol inicial:', rErr);
        }
      }

      // 3. Registrar la solicitud de cuenta con el vínculo verificado del socorrista
      const validacionPayload = {
        verificado_en_registro: true,
        fecha_verificacion: getElSalvadorIsoTimestamp(),
        socorrista_id: verifiedInfo.socorrista_id,
        carnet: verifiedInfo.carnet,
        tiene_dui: verifiedInfo.tiene_dui,
        dui_validado: verifiedInfo.tiene_dui,
        fecha_nacimiento_validada: true,
        seccional_oficial: verifiedInfo.seccional_nombre,
        estado_socorrista: verifiedInfo.estado_socorrista,
      };

      const nuevaSolicitud: Record<string, any> = {
        id: crypto.randomUUID ? crypto.randomUUID() : `sol-${Date.now()}`,
        auth_user_id: newUserId || null,
        socorrista_id: verifiedInfo.socorrista_id,
        nombre_completo: nombreCompleto,
        email: email.trim().toLowerCase(),
        telefono: telefono.trim(),
        seccional_id: verifiedInfo.seccional_id,
        seccional_nombre: verifiedInfo.seccional_nombre,
        carnet: verifiedInfo.carnet,
        tipo_usuario: 'socorrista',
        motivo: motivo.trim() || 'Registro de portal personal de socorrista',
        estado: 'pendiente',
        fecha_solicitud: getElSalvadorIsoTimestamp(),
        fecha_nacimiento_verificada: fechaNacimiento,
        dui_ultimos4_verificado: verifiedInfo.tiene_dui ? duiUltimos4.trim() : null,
        validacion_carnet: validacionPayload,
      };

      try {
        await fetch(getApiUrl('/api/solicitudes-registro'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nuevaSolicitud),
        });
      } catch (apiErr) {
        console.warn('Aviso guardando solicitud en backend:', apiErr);
      }

      try {
        const { error: tableError } = await supabase
          .from('solicitudes_registro')
          .insert([nuevaSolicitud]);

        if (tableError) {
          // Fallback si aún no existen las columnas nuevas de migración 64 en solicitudes_registro
          const {
            socorrista_id: _s,
            fecha_nacimiento_verificada: _f,
            dui_ultimos4_verificado: _d,
            validacion_carnet: _v,
            ...legacySolicitud
          } = nuevaSolicitud;
          const { error: legacyErr } = await supabase
            .from('solicitudes_registro')
            .insert([legacySolicitud]);
          if (legacyErr) {
            await guardarEnRespaldo(nuevaSolicitud);
          }
        }
      } catch {
        await guardarEnRespaldo(nuevaSolicitud);
      }

      setNombreCompletoRegistrado(nombreCompleto);
      setRegistroExitoso(true);
    } catch (err: any) {
      console.error('Error registrando cuenta:', err);
      setError(
        err?.message || 'Ocurrió un error al procesar tu solicitud. Por favor intenta de nuevo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (registroExitoso) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="sm:mx-auto sm:w-full sm:max-w-lg">
          <div className="bg-white py-9 px-6 sm:px-9 rounded-2xl border border-slate-200/90 shadow-xs text-center">
            <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-2xl bg-amber-50 border border-amber-200 mb-5">
              <Clock className="h-8 w-8 text-amber-600" />
            </div>

            <p className="text-xs font-semibold text-amber-700 mb-1.5">
              Estado · Pendiente de aprobación administrativa
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">
              Solicitud de Registro Enviada
            </h2>

            <div className="mt-5 rounded-xl bg-amber-50/70 border border-amber-200/90 p-4 text-left">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-sm font-medium text-amber-950 leading-snug">
                  Su usuario está pendiente de que sea aceptado en el sistema, mientras tanto no podrá ingresar.
                </p>
              </div>
            </div>

            <div className="mt-5 divide-y divide-slate-100 text-sm text-left bg-slate-50/80 rounded-xl border border-slate-200/80 px-4">
              <div className="flex justify-between py-2.5 gap-3">
                <span className="text-slate-500">Carnet verificado</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {verifiedInfo?.carnet || carnet}
                </span>
              </div>
              <div className="flex justify-between py-2.5 gap-3">
                <span className="text-slate-500">Solicitante</span>
                <span className="font-semibold text-slate-900 text-right">
                  {nombreCompletoRegistrado}
                </span>
              </div>
              <div className="flex justify-between py-2.5 gap-3">
                <span className="text-slate-500">Seccional</span>
                <span className="font-semibold text-slate-900 text-right">
                  {verifiedInfo?.seccional_nombre || 'Cruz Verde Salvadoreña'}
                </span>
              </div>
              <div className="flex justify-between py-2.5 gap-3">
                <span className="text-slate-500">Correo electrónico</span>
                <span className="font-medium text-slate-900 text-right break-all">{email}</span>
              </div>
              <div className="flex justify-between py-2.5 gap-3">
                <span className="text-slate-500">Teléfono</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">{telefono}</span>
              </div>
            </div>

            <p className="mt-5 text-xs text-slate-500 leading-relaxed">
              Un administrador de <strong>Cruz Verde Salvadoreña</strong> comprobará tu carnet y habilitará tu cuenta. Una vez aprobada, podrás ingresar al sistema usando tu número de carnet <span className="font-mono font-semibold text-slate-700">{verifiedInfo?.carnet}</span> y tu contraseña.
            </p>

            <Link
              to="/login"
              className="mt-6 w-full inline-flex justify-center items-center gap-2 py-2.5 px-5 rounded-xl text-sm font-semibold text-white bg-primary hover:bg-emerald-800 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver a Iniciar Sesión</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-xl">
        <div className="flex justify-center">
          <div className="h-20 w-20 bg-white rounded-full flex items-center justify-center shadow-sm border-2 border-primary">
            <img
              src={logos?.login || '/logo.png'}
              alt="Cruz Verde Salvadoreña"
              className="h-14 w-14 object-contain"
            />
          </div>
        </div>

        <h1 className="mt-4 text-center text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Registro de Socorristas
        </h1>
        <p className="mt-1.5 text-center text-sm text-slate-500">
          Cruz Verde Salvadoreña · Verificación por carnet institucional
        </p>

        {/* Indicador limpio de pasos */}
        <div className="mt-5 flex items-center justify-center gap-3 text-xs font-medium">
          <div className={`flex items-center gap-1.5 ${step === 1 ? 'text-slate-900 font-semibold' : 'text-emerald-700'}`}>
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold tabular-nums ${
                step === 1
                  ? 'bg-slate-900 text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {step === 2 ? <CheckCircle2 className="w-3.5 h-3.5" /> : '1'}
            </span>
            <span>Verificar carnet</span>
          </div>
          <span className="w-8 h-px bg-slate-300" aria-hidden="true" />
          <div className={`flex items-center gap-1.5 ${step === 2 ? 'text-slate-900 font-semibold' : 'text-slate-400'}`}>
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold tabular-nums ${
                step === 2
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-200 text-slate-600'
              }`}
            >
              2
            </span>
            <span>Crear credenciales</span>
          </div>
        </div>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-xl">
        <div className="bg-white py-7 px-6 sm:px-9 rounded-2xl border border-slate-200/90 shadow-xs">
          {inactiveNotice && (
            <div className="mb-5 rounded-2xl bg-amber-50 border border-amber-300/90 p-4 space-y-2 shadow-2xs">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-amber-950">
                      Registro bloqueado por estado del elemento
                    </p>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-200/80 text-amber-950">
                      Estado: {inactiveNotice.estado}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs sm:text-sm font-medium text-amber-900 leading-relaxed">
                    {inactiveNotice.message}
                  </p>
                  {inactiveNotice.seccional && (
                    <p className="mt-1.5 text-xs text-amber-800/90">
                      Seccional registrada: <strong>{inactiveNotice.seccional}</strong>
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-5 rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm font-medium text-rose-800 leading-snug">{error}</p>
            </div>
          )}

          {step === 1 ? (
            <form className="space-y-5" onSubmit={handleVerifyCarnet}>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs text-slate-600 flex items-start gap-2.5">
                <Shield className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-slate-800">Comprobación de identidad institucional</p>
                  <p className="mt-0.5 leading-relaxed">
                    Ingresa tu número de carnet, fecha de nacimiento y los últimos 4 caracteres de tu documento registrado (DUI, Carnet de Residencia o Pasaporte) para validar que perteneces a la institución.
                  </p>
                </div>
              </div>

              <div>
                <label htmlFor="carnet" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Número de Carnet <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <IdCard className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    id="carnet"
                    type="text"
                    required
                    value={carnet}
                    onChange={handleCarnetChange}
                    placeholder="CVS-0001-24"
                    className="w-full pl-9 pr-3 py-2.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                  />
                </div>
                {detectedDoc?.encontrado && detectedDoc.tiene_documento && (
                  <p
                    className={`mt-1.5 text-[11px] font-semibold inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
                      detectedDoc.es_extranjero
                        ? 'bg-sky-50 text-sky-900 border-sky-200'
                        : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Documento detectado para este carnet: <strong>{detectedDoc.etiqueta_documento}</strong>
                      {detectedDoc.es_extranjero ? ' (Extranjero residente)' : ''}
                    </span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="fechaNacimiento" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Fecha de Nacimiento <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                    <input
                      id="fechaNacimiento"
                      type="date"
                      required
                      value={fechaNacimiento}
                      onChange={(e) => {
                        setFechaNacimiento(e.target.value);
                        setError(null);
                      }}
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="duiUltimos4" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isForeignOrAlphaDoc
                      ? `Últimos 4 caracteres (${activeDocLabel})`
                      : 'Últimos 4 dígitos del DUI'}{' '}
                    <span className="text-slate-400 font-normal">
                      {duiRequiredHint || detectedDoc?.tiene_documento
                        ? '(Requerido)'
                        : '(Si tienes documento)'}
                    </span>
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      id="duiUltimos4"
                      type="text"
                      inputMode={isForeignOrAlphaDoc ? 'text' : 'numeric'}
                      maxLength={4}
                      value={duiUltimos4}
                      onChange={handleDui4Change}
                      placeholder={isForeignOrAlphaDoc ? 'Ej. 7K42' : 'Ej. 4821'}
                      className={`w-full pl-9 pr-3 py-2.5 text-sm font-mono uppercase bg-white border rounded-xl focus:ring-2 outline-none tabular-nums ${
                        duiRequiredHint
                          ? 'border-amber-500 focus:border-amber-600 focus:ring-amber-500/20'
                          : 'border-slate-300 focus:border-primary focus:ring-primary/15'
                      }`}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {isForeignOrAlphaDoc
                      ? `Ingresa los últimos 4 caracteres de tu ${activeDocLabel} (sin guiones ni espacios).`
                      : 'Si eres menor sin documento registrado, puedes dejar este campo vacío.'}
                  </p>
                </div>
              </div>

              <button
                type="submit"
                disabled={verifying}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-primary hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                {verifying ? (
                  <span>Verificando carnet...</span>
                ) : (
                  <>
                    <span>Verificar Carnet y Continuar</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            <form className="space-y-5" onSubmit={handleSubmit}>
              {/* Resumen del carnet verificado */}
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Carnet verificado</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{verifiedInfo?.carnet}</span>
                  </div>
                  <p className="mt-1 text-xs text-emerald-800 truncate">
                    Iniciales: <strong>{verifiedInfo?.iniciales || 'Confirmado'}</strong> · Seccional:{' '}
                    <strong>{verifiedInfo?.seccional_nombre}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Cambiar</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="primerNombre" className="block text-xs font-semibold text-slate-700 mb-1">
                    Primer Nombre <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      id="primerNombre"
                      type="text"
                      required
                      value={primerNombre}
                      onChange={(e) => setPrimerNombre(soloTexto(e.target.value))}
                      placeholder="EJ. JUAN"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl uppercase focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="segundoNombre" className="block text-xs font-semibold text-slate-700 mb-1">
                    Segundo Nombre <span className="text-slate-400 font-normal">(Opcional)</span>
                  </label>
                  <input
                    id="segundoNombre"
                    type="text"
                    value={segundoNombre}
                    onChange={(e) => setSegundoNombre(soloTexto(e.target.value))}
                    placeholder="EJ. CARLOS"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl uppercase focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="primerApellido" className="block text-xs font-semibold text-slate-700 mb-1">
                    Primer Apellido <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="primerApellido"
                    type="text"
                    required
                    value={primerApellido}
                    onChange={(e) => setPrimerApellido(soloTexto(e.target.value))}
                    placeholder="EJ. RAMÍREZ"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl uppercase focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="segundoApellido" className="block text-xs font-semibold text-slate-700 mb-1">
                    Segundo Apellido <span className="text-slate-400 font-normal">(Opcional)</span>
                  </label>
                  <input
                    id="segundoApellido"
                    type="text"
                    value={segundoApellido}
                    onChange={(e) => setSegundoApellido(soloTexto(e.target.value))}
                    placeholder="EJ. LÓPEZ"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl uppercase focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Correo Electrónico <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      id="email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="correo@ejemplo.com"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="telefono" className="block text-xs font-semibold text-slate-700 mb-1">
                    Teléfono <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      id="telefono"
                      type="tel"
                      required
                      value={telefono}
                      onChange={handleTelefonoChange}
                      placeholder="0000-0000"
                      maxLength={9}
                      className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="password" className="block text-xs font-semibold text-slate-700 mb-1">
                    Contraseña <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full pl-9 pr-9 py-2 text-sm border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Mostrar u ocultar contraseña"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="confirmPassword" className="block text-xs font-semibold text-slate-700 mb-1">
                    Confirmar Contraseña <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      id="confirmPassword"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repite tu contraseña"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="motivo" className="block text-xs font-semibold text-slate-700 mb-1">
                  Observación o comentario <span className="text-slate-400 font-normal">(Opcional)</span>
                </label>
                <input
                  id="motivo"
                  type="text"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Ej. Acceso para consulta y actualización de mi perfil"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-primary hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Enviando solicitud...' : 'Enviar Solicitud de Registro'}
              </button>
            </form>
          )}

          <div className="mt-6 pt-5 border-t border-slate-100 text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>¿Ya tienes cuenta? Iniciar sesión con correo o carnet</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
