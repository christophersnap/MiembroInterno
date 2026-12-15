import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import {
  Mail,
  Lock,
  UserPlus,
  KeyRound,
  X,
  CheckCircle2,
  AlertCircle,
  IdCard,
  ArrowRight,
  ArrowLeft,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { generarTextoCorreoPasswordTemporal } from '../lib/emailNotification';
import { getApiUrl, sendEmailNotification } from '../lib/api';
import { getOfficialLoginUrl } from '../utils/appUrl';
import { logActivity } from '../lib/logger';
import { getClientDeviceSummary } from '../utils/activityFormatter';
import { formatHoraSV } from '../utils/dateUtils';
import { looksLikeCarnet, normalizeCarnetInput } from '../utils/socorristaPerfilCambios';

type LoginMethod = 'correo' | 'carnet';

export default function Login() {
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('correo');
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [carnetInput, setCarnetInput] = useState('');
  const [resolvedEmailForStep2, setResolvedEmailForStep2] = useState('');
  const [resolvedCarnetLabel, setResolvedCarnetLabel] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [checkingStep1, setCheckingStep1] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);

  // Modal Olvidé Contraseña
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOption, setForgotOption] = useState<'link' | 'temporal'>('temporal');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [tempPasswordResult, setTempPasswordResult] = useState<string | null>(null);

  const passwordInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { logos, loginShowSolicitar, loginShowVerificar } = useSettings();

  useEffect(() => {
    if (step === 2) {
      setTimeout(() => passwordInputRef.current?.focus(), 60);
    }
  }, [step]);

  useEffect(() => {
    const savedMsg = sessionStorage.getItem('auth_error_message');
    if (savedMsg) {
      setError(savedMsg);
      sessionStorage.removeItem('auth_error_message');
    }

    const params = new URLSearchParams(window.location.search);
    const confirmToken = params.get('confirm_token');
    if (confirmToken) {
      (async () => {
        try {
          const { data, error: rpcErr } = await supabase.rpc('confirmar_cuenta_por_token', {
            p_token: confirmToken,
          });
          if (rpcErr || !data?.ok) {
            setError(
              data?.error || 'No se pudo confirmar tu correo electrónico. El enlace puede haber expirado.'
            );
          } else {
            if (data.email) {
              setLoginMethod('correo');
              setEmail(data.email);
            }
            setConfirmMessage(
              data.already_confirmed
                ? `Tu correo (${data.email || ''}) ya estaba confirmado. Ya puedes iniciar sesión.`
                : `¡Correo electrónico confirmado correctamente (${data.email || ''})! Ya puedes iniciar sesión.`
            );
          }
        } catch {
          setError('Ocurrió un error al validar el enlace de confirmación.');
        } finally {
          params.delete('confirm_token');
          const cleanSearch = params.toString();
          const newUrl =
            window.location.pathname + (cleanSearch ? `?${cleanSearch}` : '') + window.location.hash;
          window.history.replaceState({}, '', newUrl);
        }
      })();
    }
  }, []);

  const clientGeoRef = useRef<{
    ip: string | null;
    country: string | null;
    country_code: string | null;
    city: string | null;
    region: string | null;
    isp: string | null;
  } | null>(null);

  const getClientSecurityContext = async () => {
    let geo = clientGeoRef.current;
    if (!geo) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2200);
        try {
          const res = await fetch(getApiUrl('/api/client-geo'), { signal: controller.signal });
          if (res.ok) {
            geo = await res.json();
            clientGeoRef.current = geo;
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        geo = null;
      }
    }

    const deviceInfo = getClientDeviceSummary();
    let timezone: string | null = null;
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
    } catch {
      timezone = null;
    }

    return {
      p_ip: geo?.ip || null,
      p_country: geo?.country || null,
      p_country_code: geo?.country_code || null,
      p_city: geo?.city || null,
      p_region: geo?.region || null,
      p_isp: geo?.isp || null,
      p_timezone: timezone,
      p_device: deviceInfo.dispositivo || null,
      p_browser: deviceInfo.navegador || null,
      p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 280) : null,
    };
  };

  const handleSelectMethod = (method: LoginMethod) => {
    setLoginMethod(method);
    setStep(1);
    setError(null);
    setPassword('');
    setResolvedEmailForStep2('');
    setResolvedCarnetLabel('');
  };

  const formatCarnetMask = (rawValue: string): string => {
    let val = rawValue.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!val || val === 'C' || val === 'CV') return '';
    if (val.startsWith('CVS')) {
      val = val.substring(3);
    }
    // Primeros 4 caracteres: dígitos (0000), siguientes 2: letras/dígitos (AA)
    const numPart = val.substring(0, 4).replace(/[^0-9]/g, '');
    const restAfterNum = val.length > 4 ? val.substring(4) : '';
    const suffixPart = restAfterNum.substring(0, 2).replace(/[^A-Z0-9]/g, '');

    let formatted = 'CVS';
    if (numPart.length > 0) formatted += '-' + numPart;
    if (numPart.length === 4 && suffixPart.length > 0) formatted += '-' + suffixPart;
    return formatted;
  };

  const handleCarnetInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextRaw = e.target.value;
    if (error) setError(null);
    // Permitir borrar por completo sin quedar atrapado en "CVS"
    if (nextRaw.trim() === '' || nextRaw.trim().toUpperCase() === 'CV' || nextRaw.trim().toUpperCase() === 'C') {
      setCarnetInput('');
      return;
    }
    setCarnetInput(formatCarnetMask(nextRaw));
  };

  const handleContinueStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (loginMethod === 'correo') {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
        setError('Ingresa un correo electrónico válido.');
        return;
      }
      setResolvedEmailForStep2(cleanEmail);
      setResolvedCarnetLabel('');
      setStep(2);
      return;
    }

    // Método Carnet con máscara CVS-0000-AA
    const rawCarnet = carnetInput.trim().toUpperCase();
    if (!rawCarnet || !/^CVS-\d{4}-[A-Z0-9]{2}$/.test(rawCarnet)) {
      setError('Ingresa tu número de carnet completo con formato CVS-0000-AA (ej. CVS-1024-SV).');
      return;
    }

    const cleanCarnet = looksLikeCarnet(rawCarnet)
      ? normalizeCarnetInput(rawCarnet)
      : rawCarnet;

    setCheckingStep1(true);
    try {
      const { data: resolvedCarnet, error: carnetRpcErr } = await supabase.rpc(
        'resolver_email_por_carnet',
        { p_carnet: cleanCarnet }
      );

      if (carnetRpcErr) {
        throw new Error(
          'No se pudo verificar el número de carnet. Verifica que la migración SQL 64 esté aplicada o ingresa con tu correo.'
        );
      }

      if (!resolvedCarnet?.ok || !resolvedCarnet?.email) {
        throw new Error(
          resolvedCarnet?.error || 'No se encontró una cuenta activa vinculada a ese número de carnet.'
        );
      }

      setResolvedEmailForStep2(String(resolvedCarnet.email).trim().toLowerCase());
      setResolvedCarnetLabel(String(resolvedCarnet.carnet || cleanCarnet));
      setStep(2);
    } catch (err: any) {
      setError(err?.message || 'No se pudo validar tu número de carnet.');
    } finally {
      setCheckingStep1(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const normalizedEmail = (
        resolvedEmailForStep2 || (loginMethod === 'correo' ? email.trim().toLowerCase() : '')
      ).toLowerCase();
      const usedCarnetLogin = loginMethod === 'carnet';

      if (!normalizedEmail) {
        setStep(1);
        throw new Error('Primero ingresa tu correo o número de carnet.');
      }

      // Check if user is locked out
      const { data: lockStatus, error: lockError } = await supabase.rpc('check_login_status', {
        user_email: normalizedEmail,
      });

      if (!lockError && lockStatus && lockStatus[0]?.is_locked) {
        getClientSecurityContext()
          .then((ctx) =>
            supabase.rpc('record_blocked_login_attempt', { user_email: normalizedEmail, ...ctx })
          )
          .catch(() => {});
        const lockedUntil = new Date(lockStatus[0].locked_until);
        throw new Error(
          `Cuenta bloqueada por múltiples intentos fallidos. Intenta de nuevo después de las ${formatHoraSV(lockedUntil)}`
        );
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (signInError) {
        if (signInError.message.includes('Invalid login credentials')) {
          const ctx = await getClientSecurityContext();
          const { error: failRpcErr } = await supabase.rpc('handle_failed_login', {
            user_email: normalizedEmail,
            ...ctx,
            p_reason: usedCarnetLogin ? 'Credenciales incorrectas (Carnet)' : 'Credenciales incorrectas',
          });
          if (failRpcErr) {
            await supabase.rpc('handle_failed_login', { user_email: normalizedEmail });
          }

          const { data: newLockStatus } = await supabase.rpc('check_login_status', {
            user_email: normalizedEmail,
          });
          if (newLockStatus && newLockStatus[0]?.is_locked) {
            throw new Error(
              'Has superado los 3 intentos fallidos. Tu cuenta ha sido bloqueada por 3 horas.'
            );
          } else {
            throw new Error('Contraseña incorrecta. Verifica tus datos e intenta nuevamente.');
          }
        }
        throw signInError;
      }

      // Reset successful login
      await supabase.rpc('reset_successful_login', { user_email: normalizedEmail });

      // Verificar estado del usuario y tipo de cuenta
      const {
        data: { user: loggedInUser },
      } = await supabase.auth.getUser();
      let resolvedRole = loggedInUser?.email === 'christopher.snap@gmail.com' ? 'admin' : 'usuario';
      let redirectTarget = '/';
      if (loggedInUser && loggedInUser.email !== 'christopher.snap@gmail.com') {
        let roleRow: any = null;
        const primaryRes = await supabase
          .from('user_roles')
          .select('role, tipo_cuenta, socorrista_id, requires_password_reset, activo, estado')
          .eq('id', loggedInUser.id)
          .single();

        if (primaryRes.error) {
          const fallbackRes = await supabase
            .from('user_roles')
            .select('role, socorrista_id, requires_password_reset')
            .eq('id', loggedInUser.id)
            .single();
          roleRow = fallbackRes.data;
        } else {
          roleRow = primaryRes.data;
        }

        if (roleRow?.role) resolvedRole = roleRow.role;
        const isPending = roleRow?.role === 'pendiente' || roleRow?.estado === 'pendiente';
        const isInactive =
          roleRow?.role === 'inactivo' || roleRow?.activo === false || roleRow?.estado === 'inactivo';

        if (isPending) {
          await supabase.auth.signOut();
          throw new Error(
            'Su usuario está pendiente de que sea aceptado en el sistema, mientras tanto no podrá ingresar.'
          );
        }

        if (isInactive) {
          await supabase.auth.signOut();
          throw new Error(
            'Su cuenta ha sido desactivada por el administrador. No tiene acceso para ingresar al sistema.'
          );
        }

        if ((roleRow?.tipo_cuenta === 'socorrista' || roleRow?.role === 'socorrista') && roleRow?.socorrista_id) {
          redirectTarget = '/mi-perfil';
        } else if (roleRow?.socorrista_id && roleRow?.role !== 'admin') {
          try {
            const { data: socState } = await supabase
              .from('socorristas')
              .select('estado')
              .eq('id', roleRow.socorrista_id)
              .maybeSingle();
            if (socState?.estado && String(socState.estado).trim().toLowerCase() !== 'activo') {
              redirectTarget = '/mi-perfil';
            }
          } catch {}
        }
      }

      if (loggedInUser) {
        try {
          sessionStorage.setItem('cvs_last_login_logged_uid', loggedInUser.id);
          const { navegador, dispositivo } = getClientDeviceSummary();
          await logActivity('Inició sesión', 'Sesión', loggedInUser.id, {
            metodo: usedCarnetLogin ? 'Carnet y contraseña' : 'Correo y contraseña',
            rol: resolvedRole,
            navegador,
            dispositivo,
          });
        } catch {}
      }

      navigate(redirectTarget);
    } catch (err: any) {
      setError(err.message || 'Error al iniciar sesión. Verifica tus credenciales.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenForgotModal = () => {
    setForgotEmail(resolvedEmailForStep2 || email);
    setForgotError(null);
    setForgotSuccess(null);
    setTempPasswordResult(null);
    setShowForgotModal(true);
  };

  const handleProcessForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail || !forgotEmail.includes('@')) {
      setForgotError('Por favor ingresa un correo electrónico válido.');
      return;
    }

    setForgotLoading(true);
    setForgotError(null);
    setForgotSuccess(null);

    try {
      if (forgotOption === 'link') {
        const { error } = await supabase.auth.resetPasswordForEmail(forgotEmail.trim(), {
          redirectTo: getOfficialLoginUrl(),
        });
        if (error) {
          if (String(error.message || '').toLowerCase().includes('rate limit')) {
            throw new Error(
              'Se alcanzó el límite temporal de envíos de Supabase. Selecciona "Acceso Temporal" o solicita al administrador una clave temporal.'
            );
          }
          throw error;
        }
        setForgotSuccess(
          `Se ha enviado un enlace de recuperación oficial al correo ${forgotEmail}. Sigue las instrucciones recibidas.`
        );
      } else {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let generatedTemp = 'CVS-';
        for (let i = 0; i < 6; i++) {
          generatedTemp += chars.charAt(Math.floor(Math.random() * chars.length));
        }

        const { data: configRows } = await supabase.from('configuracion').select('clave, valor');
        let remitenteNombre = 'Cruz Verde Salvadoreña - Sistema Interno';
        let remitenteCorreo = 'notificaciones@cruzverdesv.org';

        if (configRows) {
          configRows.forEach((r: any) => {
            if (r.clave === 'email_remitente_nombre' && r.valor) remitenteNombre = r.valor;
            if (r.clave === 'email_remitente_correo' && r.valor) remitenteCorreo = r.valor;
          });
        }

        const emailTexto = generarTextoCorreoPasswordTemporal({
          remitenteNombre,
          remitenteCorreo,
          destinatarioCorreo: forgotEmail,
          destinatarioNombre: forgotEmail.split('@')[0],
          asunto: 'Restablecimiento de Contrasena Temporal - Cruz Verde Salvadorena',
          temporalPassword: generatedTemp,
          loginUrl: getOfficialLoginUrl(),
        });

        try {
          await sendEmailNotification({
            remitente: `${remitenteNombre} <${remitenteCorreo}>`,
            destinatario: forgotEmail,
            asunto: 'Restablecimiento de Contrasena Temporal - Cruz Verde Salvadorena',
            cuerpoTexto: emailTexto,
            soloTextoPlano: true,
            tipo: 'password_reset',
          });
        } catch (apiErr) {
          console.warn('Endpoint de correo en segundo plano:', apiErr);
        }

        setTempPasswordResult(generatedTemp);
        setForgotSuccess(
          `Se ha generado un acceso temporal para ${forgotEmail}. Al iniciar sesión con esta clave temporal, el sistema te solicitará inmediatamente cambiarla.`
        );
      }
    } catch (err: any) {
      setForgotError(err.message || 'Error al procesar la solicitud de recuperación.');
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <div className="h-24 w-24 bg-white rounded-full flex items-center justify-center shadow-lg border-4 border-primary">
            <img
              src={logos?.login || '/logo.png'}
              alt="Cruz Verde Salvadoreña"
              className="h-16 w-16 object-contain"
            />
          </div>
        </div>
        <h2 className="mt-5 text-center text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Iniciar Sesión
        </h2>
        <p className="mt-1.5 text-center text-sm text-slate-500">
          Sistema Institucional de Cruz Verde Salvadoreña
        </p>
      </div>

      <div className="mt-7 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-7 px-5 shadow-sm rounded-2xl sm:px-9 border border-slate-200/80">
          {/* Selector de método de inicio de sesión (Estilo iOS Segmented Control) */}
          <div className="mb-6">
            <p className="text-xs font-semibold text-slate-500 text-center mb-2.5">
              Elige cómo deseas ingresar
            </p>
            <div
              role="tablist"
              aria-label="Método de inicio de sesión"
              className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/70"
            >
              <button
                type="button"
                role="tab"
                aria-selected={loginMethod === 'correo'}
                onClick={() => handleSelectMethod('correo')}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  loginMethod === 'correo'
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Mail
                  className={`w-4 h-4 shrink-0 ${
                    loginMethod === 'correo' ? 'text-primary' : 'text-slate-400'
                  }`}
                />
                <span>Correo electrónico</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMethod === 'carnet'}
                onClick={() => handleSelectMethod('carnet')}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  loginMethod === 'carnet'
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <IdCard
                  className={`w-4 h-4 shrink-0 ${
                    loginMethod === 'carnet' ? 'text-emerald-600' : 'text-slate-400'
                  }`}
                />
                <span>Número de carnet</span>
              </button>
            </div>
          </div>

          {confirmMessage && (
            <div className="mb-4 bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-xs font-medium text-emerald-900 leading-snug">{confirmMessage}</p>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-4 bg-rose-50 border border-rose-200 p-3.5 rounded-xl">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <p className="text-xs font-medium text-rose-800 leading-snug">{error}</p>
              </div>
            </div>
          )}

          {/* PASO 1: IDENTIFICACIÓN (CORREO O CARNET) */}
          {step === 1 ? (
            <form className="space-y-5" onSubmit={handleContinueStep1}>
              {loginMethod === 'correo' ? (
                <div>
                  <label htmlFor="email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Correo electrónico institucional o personal
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <Mail className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      autoFocus
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (error) setError(null);
                      }}
                      className="focus:ring-2 focus:ring-primary/20 focus:border-primary block w-full pl-10 pr-3.5 text-sm border-slate-300 rounded-xl py-2.5 border outline-none transition-all"
                      placeholder="usuario@cruzverdesv.org"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label htmlFor="carnet" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Número de carnet de socorrista
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <IdCard className="h-4 w-4 text-emerald-600" />
                    </div>
                    <input
                      id="carnet"
                      name="carnet"
                      type="text"
                      autoComplete="username"
                      autoFocus
                      required
                      maxLength={11}
                      value={carnetInput}
                      onChange={handleCarnetInputChange}
                      className="focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 block w-full pl-10 pr-3.5 text-sm font-mono uppercase tracking-widest border-slate-300 rounded-xl py-2.5 border outline-none transition-all"
                      placeholder="CVS-0000-AA"
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Formato: <span className="font-mono font-semibold text-slate-700">CVS-0000-AA</span> (se formatea automáticamente al escribir).
                  </p>
                </div>
              )}

              <button
                type="submit"
                disabled={checkingStep1}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl shadow-sm text-sm font-bold text-white bg-primary hover:bg-emerald-800 disabled:opacity-50 transition-all cursor-pointer"
              >
                <span>{checkingStep1 ? 'Verificando carnet...' : 'Continuar'}</span>
                {!checkingStep1 && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          ) : (
            /* PASO 2: CONTRASEÑA */
            <form className="space-y-5" onSubmit={handleLogin}>
              {/* Tarjeta resumen de cuenta seleccionada */}
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      loginMethod === 'carnet'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-blue-100 text-primary'
                    }`}
                  >
                    {loginMethod === 'carnet' ? (
                      <IdCard className="w-4 h-4" />
                    ) : (
                      <Mail className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-500 font-medium">
                      {loginMethod === 'carnet' ? 'Ingresando con carnet' : 'Ingresando con correo'}
                    </p>
                    <p
                      className={`text-xs font-bold text-slate-900 truncate ${
                        loginMethod === 'carnet' ? 'font-mono' : ''
                      }`}
                    >
                      {loginMethod === 'carnet' ? resolvedCarnetLabel : resolvedEmailForStep2}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setPassword('');
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Cambiar</span>
                </button>
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Contraseña
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                    <Lock className="h-4 w-4 text-slate-400" />
                  </div>
                  <input
                    ref={passwordInputRef}
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    className="focus:ring-2 focus:ring-primary/20 focus:border-primary block w-full pl-10 pr-10 text-sm border-slate-300 rounded-xl py-2.5 border outline-none transition-all"
                    placeholder="Ingresa tu contraseña"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                    title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={handleOpenForgotModal}
                  className="text-xs font-semibold text-primary hover:text-emerald-800 hover:underline cursor-pointer"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex justify-center py-2.5 px-4 rounded-xl shadow-sm text-sm font-bold text-white bg-primary hover:bg-emerald-800 disabled:opacity-50 transition-all cursor-pointer"
              >
                {loading ? 'Verificando acceso...' : 'Iniciar Sesión'}
              </button>
            </form>
          )}

          {/* Separador + Registro + Accesos externos */}
          <div className="mt-6 pt-5 border-t border-slate-100 space-y-2.5">
            <Link
              to="/registro"
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 border border-emerald-200 text-emerald-800 bg-emerald-50/70 hover:bg-emerald-100/70 rounded-xl text-xs font-bold transition-colors"
            >
              <UserPlus className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>¿No tienes cuenta? Registrar cuenta con carnet</span>
            </Link>

            {(loginShowSolicitar || loginShowVerificar) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {loginShowSolicitar && (
                  <Link
                    to="/solicitud-carnet"
                    className="flex justify-center py-2 px-3 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 transition-colors text-center"
                  >
                    Solicitar Carnet
                  </Link>
                )}
                {loginShowVerificar && (
                  <Link
                    to="/verificar"
                    className="flex justify-center py-2 px-3 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 transition-colors text-center"
                  >
                    Verificar Carnet
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 text-center text-xs text-slate-400">
          Cruz Verde Salvadoreña &copy; {new Date().getFullYear()} · Todos los derechos reservados.
        </div>
      </div>

      {/* MODAL OLVIDÉ MI CONTRASEÑA */}
      {showForgotModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div className="flex items-center space-x-2">
                <KeyRound className="w-5 h-5 text-primary" />
                <h3 className="text-base font-bold text-slate-900">Restablecer Contraseña</h3>
              </div>
              <button
                onClick={() => setShowForgotModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {forgotSuccess ? (
              <div className="py-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-slate-800 leading-relaxed">{forgotSuccess}</p>

                {tempPasswordResult && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 my-3 text-center">
                    <span className="text-xs text-emerald-800 font-bold block mb-1">
                      Clave de acceso temporal generada:
                    </span>
                    <span className="font-mono text-xl font-extrabold text-emerald-900 tracking-widest">
                      {tempPasswordResult}
                    </span>
                    <p className="text-xs text-emerald-700 mt-2">
                      Úsala para ingresar en la pantalla principal. El sistema te pedirá cambiarla inmediatamente.
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  className="w-full py-2.5 px-4 bg-primary text-white font-bold rounded-xl text-sm hover:bg-emerald-800 transition-colors cursor-pointer"
                >
                  Entendido, volver a Iniciar Sesión
                </button>
              </div>
            ) : (
              <form onSubmit={handleProcessForgotPassword} className="mt-4 space-y-4">
                <p className="text-xs text-slate-600">
                  Ingresa tu correo registrado para restablecer tu acceso institucional:
                </p>

                {forgotError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl">
                    {forgotError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Correo Electrónico
                  </label>
                  <input
                    type="email"
                    required
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="usuario@cruzverdesv.org"
                    className="w-full border border-slate-300 rounded-xl p-2.5 text-sm focus:ring-primary focus:border-primary outline-none"
                  />
                </div>

                <div className="space-y-2 pt-1">
                  <label className="block text-xs font-bold text-slate-700">
                    Método de recuperación:
                  </label>

                  <label className="flex items-start p-3 border rounded-xl cursor-pointer hover:bg-slate-50 transition-colors border-slate-200">
                    <input
                      type="radio"
                      name="forgotOption"
                      value="temporal"
                      checked={forgotOption === 'temporal'}
                      onChange={() => setForgotOption('temporal')}
                      className="mt-0.5 text-primary focus:ring-primary"
                    />
                    <div className="ml-3 text-xs">
                      <span className="font-bold text-slate-900 block">
                        Acceso Temporal (Recomendado)
                      </span>
                      <span className="text-slate-500">
                        Envía una clave temporal al correo y te solicita crear una contraseña nueva al ingresar.
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start p-3 border rounded-xl cursor-pointer hover:bg-slate-50 transition-colors border-slate-200">
                    <input
                      type="radio"
                      name="forgotOption"
                      value="link"
                      checked={forgotOption === 'link'}
                      onChange={() => setForgotOption('link')}
                      className="mt-0.5 text-primary focus:ring-primary"
                    />
                    <div className="ml-3 text-xs">
                      <span className="font-bold text-slate-900 block">
                        Enlace Oficial de Restablecimiento
                      </span>
                      <span className="text-slate-500">
                        Envía un enlace seguro de recuperación a tu bandeja de entrada.
                      </span>
                    </div>
                  </label>
                </div>

                <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={forgotLoading}
                    className="px-5 py-2.5 bg-primary text-white text-xs font-bold rounded-xl hover:bg-emerald-800 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {forgotLoading ? 'Procesando...' : 'Restablecer Acceso'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
