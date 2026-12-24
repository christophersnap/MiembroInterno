import React, { useState, useEffect } from 'react';
import {
  X,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  EmergenciasApiStatus,
  EmergenciasAuthMode,
  saveEmergenciasConfig,
  testEmergenciasConnection,
  clearEmergenciasConfig,
} from '../../lib/emergenciasStats';

interface EmergenciasConfigModalProps {
  isOpen: boolean;
  status: EmergenciasApiStatus | null;
  onClose: () => void;
  onSaved: () => void;
}

const DEFAULT_URL = 'https://cruzverdesv.org/panel/api/v1/datos/emergencias';

export default function EmergenciasConfigModal({
  isOpen,
  status,
  onClose,
  onSaved,
}: EmergenciasConfigModalProps) {
  const [url, setUrl] = useState(DEFAULT_URL);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authMode, setAuthMode] = useState<EmergenciasAuthMode>('auto');
  const [loginUrl, setLoginUrl] = useState('');

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    details?: string[];
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setUrl(status?.url || DEFAULT_URL);
    setUsername(status?.username || '');
    setPassword('');
    setShowPassword(false);
    setAuthMode(status?.authMode || 'auto');
    setLoginUrl(status?.loginUrl || '');
    setFeedback(null);
    setConfirmClear(false);
  }, [isOpen, status]);

  if (!isOpen) return null;

  const isEnvControlled = status?.source === 'env';

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await testEmergenciasConnection({
        url: url.trim() || DEFAULT_URL,
        username: username.trim() || undefined,
        password: password || undefined,
        authMode,
        loginUrl: loginUrl.trim(),
      });
      const details: string[] = [];
      if (res.usedAuth) details.push(`Método detectado: ${res.usedAuth}`);
      if (typeof res.elapsedMs === 'number') details.push(`Respuesta en ${res.elapsedMs} ms`);
      if (res.rawStructureHint) details.push(`Estructura detectada: ${res.rawStructureHint}`);
      if (res.sampleFields && res.sampleFields.length > 0) {
        details.push(
          `Campos de registro (${res.sampleFields.length}): ${res.sampleFields.slice(0, 14).join(', ')}${res.sampleFields.length > 14 ? '…' : ''}`
        );
      } else if (res.rawTopKeys && res.rawTopKeys.length > 0) {
        details.push(`Claves raíz devueltas por la API: ${res.rawTopKeys.join(', ')}`);
      }
      setFeedback({
        type: 'success',
        message: res.message,
        details,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'No se pudo conectar con la API de emergencias.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setFeedback({ type: 'error', message: 'Ingresa el usuario de la API REST.' });
      return;
    }
    if (!password && !status?.hasPassword) {
      setFeedback({ type: 'error', message: 'Ingresa la contraseña de la API REST.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const res = await saveEmergenciasConfig({
        url: url.trim() || DEFAULT_URL,
        username: username.trim(),
        password,
        authMode,
        loginUrl: loginUrl.trim(),
      });
      setPassword('');
      setFeedback({
        type: 'success',
        message: res.message || 'Credenciales guardadas de forma segura.',
      });
      onSaved();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Error al guardar la configuración.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setClearing(true);
    setFeedback(null);
    try {
      await clearEmergenciasConfig();
      setUsername('');
      setPassword('');
      setConfirmClear(false);
      setFeedback({
        type: 'success',
        message: 'Credenciales eliminadas del servidor.',
      });
      onSaved();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'No se pudieron eliminar las credenciales.',
      });
    } finally {
      setClearing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="emergencias-config-title"
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-xl overflow-hidden">
        {/* Cabecera */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="emergencias-config-title"
              className="text-base font-semibold text-slate-900 truncate"
            >
              Conexión segura a la API de Emergencias
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Consulta de solo lectura hacia cruzverdesv.org a través del servidor
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
            aria-label="Cerrar ventana"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Contenido */}
        <form onSubmit={handleSave} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Aviso de seguridad */}
          <div className="flex items-start gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-medium text-slate-800">
                Resguardo cifrado en el servidor
              </p>
              <p>
                Tu usuario y contraseña se cifran en el servidor y nunca se envían de vuelta al
                navegador ni se guardan en el dispositivo del usuario. Todas las consultas se
                realizan únicamente en modo lectura.
              </p>
            </div>
          </div>

          {isEnvControlled && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <p>
                Actualmente las credenciales provienen de las variables de entorno del servidor
                (<span className="font-mono">EMERGENCIAS_API_USER</span> /{' '}
                <span className="font-mono">EMERGENCIAS_API_PASS</span>), las cuales tienen
                prioridad sobre la bóveda del panel.
              </p>
            </div>
          )}

          {/* Endpoint URL */}
          <div className="space-y-1.5">
            <label htmlFor="em-api-url" className="block text-xs font-medium text-slate-700">
              Enlace de la API REST (solo dominio cruzverdesv.org)
            </label>
            <input
              id="em-api-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={DEFAULT_URL}
              required
              className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            />
          </div>

          {/* Usuario y Contraseña */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="em-api-user" className="block text-xs font-medium text-slate-700">
                Usuario de la API
              </label>
              <input
                id="em-api-user"
                type="text"
                autoComplete="off"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={status?.usernameMasked || 'usuario_api'}
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="em-api-pass" className="block text-xs font-medium text-slate-700">
                Contraseña de la API
              </label>
              <div className="relative">
                <input
                  id="em-api-pass"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    status?.hasPassword
                      ? 'Guardada (deja vacío para conservar)'
                      : 'Ingresa la contraseña'
                  }
                  className="w-full pl-3.5 pr-10 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* Método de Autenticación */}
          <div className="space-y-1.5">
            <label htmlFor="em-auth-mode" className="block text-xs font-medium text-slate-700">
              Método de autenticación de la API REST
            </label>
            <select
              id="em-auth-mode"
              value={authMode}
              onChange={(e) => setAuthMode(e.target.value as EmergenciasAuthMode)}
              className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            >
              <option value="auto">Automático (HTTP Basic Auth con respaldo inteligente)</option>
              <option value="basic">HTTP Basic Auth (Authorization: Basic)</option>
              <option value="bearer_login">Token Bearer vía endpoint de Login</option>
              <option value="post_body">POST con credenciales en el cuerpo JSON</option>
            </select>
          </div>

          {(authMode === 'bearer_login' || authMode === 'auto') && (
            <div className="space-y-1.5">
              <label htmlFor="em-login-url" className="block text-xs font-medium text-slate-700">
                URL de inicio de sesión para Token Bearer (opcional)
              </label>
              <input
                id="em-login-url"
                type="url"
                value={loginUrl}
                onChange={(e) => setLoginUrl(e.target.value)}
                placeholder="https://cruzverdesv.org/panel/api/v1/login"
                className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
              <p className="text-xs text-slate-500">
                Solo complétala si tu API requiere primero pedir un token en una ruta de login.
              </p>
            </div>
          )}

          {/* Feedback */}
          {feedback && (
            <div
              className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1 min-w-0">
                <p className="font-medium">{feedback.message}</p>
                {feedback.details &&
                  feedback.details.map((line, i) => (
                    <p key={i} className="text-emerald-800/80 break-words">
                      {line}
                    </p>
                  ))}
              </div>
            </div>
          )}

          {/* Botones de acción */}
          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              {status?.source === 'vault' && (
                confirmClear ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClear}
                      disabled={clearing}
                      className="px-3 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {clearing ? 'Eliminando...' : 'Confirmar borrado'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Borrar credenciales
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleTest}
                disabled={testing || saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {testing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Probar conexión
              </button>

              <button
                type="submit"
                disabled={saving || testing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                Guardar credenciales
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
