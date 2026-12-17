import React, { useEffect, useRef, useState } from 'react';
import {
  Scissors,
  Upload,
  Trash2,
  Save,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  RefreshCw,
  Eye,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { logActivity } from '../../lib/logger';
import {
  CustomPhotoBackgroundConfig,
  DEFAULT_CUSTOM_PHOTO_BG_CONFIG,
  loadCustomPhotoBackground,
  saveCustomPhotoBackground,
  uploadCustomPhotoBackgroundImage,
} from '../../utils/carnetCustomBackground';

interface ConfiguracionFondoFotoProps {
  onSaved?: (msg: string) => void;
}

export default function ConfiguracionFondoFoto({ onSaved }: ConfiguracionFondoFotoProps) {
  const { role, user } = useAuth();
  const isAdminUser = role === 'admin' || role === 'superadmin';

  const [cfg, setCfg] = useState<CustomPhotoBackgroundConfig>(DEFAULT_CUSTOM_PHOTO_BG_CONFIG);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isAdminUser) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    loadCustomPhotoBackground(true)
      .then((loaded) => {
        if (!cancelled) setCfg(loaded);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err?.message || 'No se pudo cargar la configuración de fondo personalizado.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdminUser]);

  if (!isAdminUser) {
    return (
      <div className="max-w-3xl bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
        <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <h3 className="text-sm font-bold text-slate-900">Acceso exclusivo de administradores</h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Solo los usuarios con rol de Administrador pueden configurar el fondo personalizado para el recorte de fotografías.
        </p>
      </div>
    );
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!file.type.startsWith('image/')) {
      setErrorMsg('Selecciona un archivo de imagen válido (JPG, PNG o WebP).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setErrorMsg('La imagen no debe superar los 8 MB.');
      return;
    }

    setUploading(true);
    try {
      const url = await uploadCustomPhotoBackgroundImage(file);
      setCfg((prev) => ({
        ...prev,
        imageUrl: url,
        enabled: true,
      }));
      setSuccessMsg('Imagen cargada. Presiona "Guardar Configuración" para aplicarla en el sistema.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo subir la imagen de fondo.');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setCfg((prev) => ({
      ...prev,
      imageUrl: null,
      enabled: false,
    }));
  };

  const handleSave = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (cfg.enabled && !cfg.imageUrl) {
      setErrorMsg('Debes subir una imagen de fondo antes de activar esta opción.');
      return;
    }

    setSaving(true);
    try {
      const saved = await saveCustomPhotoBackground(cfg, user?.email || 'Administrador');
      setCfg(saved);
      await logActivity(
        saved.enabled
          ? `Activó fondo personalizado para recorte de fotografías ("${saved.label}")`
          : 'Desactivó el fondo personalizado para recorte de fotografías',
        'Configuración',
        'fondo_foto'
      );
      const msg = saved.enabled
        ? `Fondo personalizado "${saved.label}" guardado y disponible en el recorte de fotos.`
        : 'Configuración de fondo personalizado guardada (desactivado).';
      setSuccessMsg(msg);
      onSaved?.(msg);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al guardar la configuración de fondo personalizado.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl bg-white border border-slate-200 rounded-2xl p-10 flex flex-col items-center justify-center gap-2 text-slate-500">
        <RefreshCw className="w-6 h-6 animate-spin text-emerald-600" />
        <p className="text-xs font-medium">Cargando configuración de fondo personalizado...</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-5 animate-in fade-in">
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-2xl text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-600/10 text-emerald-700 flex items-center justify-center shrink-0">
              <Scissors className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-gray-900">
                  Fondo Personalizado para Recorte de Fotografías
                </h2>
                <span className="px-2 py-0.5 rounded-md text-3xs font-bold uppercase tracking-wider bg-slate-900 text-emerald-300">
                  Solo Admin
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Habilita una imagen de fondo institucional como opción adicional al recortar el fondo de fotos de perfil o carnet.
              </p>
            </div>
          </div>

          {/* Toggle maestro */}
          <div className="flex items-center gap-3 self-end sm:self-center bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200/80">
            <span className="text-xs font-bold text-gray-800">
              {cfg.enabled ? 'Activado' : 'Desactivado'}
            </span>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={cfg.enabled}
                disabled={saving || uploading}
                onChange={(e) => {
                  const next = e.target.checked;
                  setErrorMsg(null);
                  setCfg((prev) => ({ ...prev, enabled: next }));
                }}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600" />
            </label>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Controles Izquierda */}
          <div className="lg:col-span-7 space-y-4">
            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 flex items-start gap-2.5 text-xs text-emerald-950">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <p className="font-bold text-emerald-900">Regla automática del analizador de fotografía</p>
                <p className="text-[11px] text-emerald-900/90 mt-0.5">
                  Cuando esta opción esté activa y un usuario o administrador elija este fondo personalizado al recortar su fotografía,{' '}
                  <strong>el analizador de imagen no exigirá fondo liso uniforme</strong> y aprobará el criterio de fondo automáticamente.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Nombre visible de la opción de fondo
              </label>
              <input
                type="text"
                maxLength={36}
                value={cfg.label}
                onChange={(e) => setCfg((prev) => ({ ...prev, label: e.target.value }))}
                placeholder="Ej. Fondo Institucional"
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:border-emerald-500"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Aparecerá junto a las opciones Blanco, Gris claro, Celeste y Sin fondo.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Ajuste de la imagen de fondo
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCfg((prev) => ({ ...prev, fitMode: 'cover' }))}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    cfg.fitMode === 'cover'
                      ? 'border-emerald-500 bg-emerald-50/70 text-emerald-950'
                      : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="block text-xs font-bold">Cubrir encuadre</span>
                  <span className="block text-[10px] opacity-80 mt-0.5">Llena todo el fondo sin bordes blancos (Recomendado)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCfg((prev) => ({ ...prev, fitMode: 'contain' }))}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    cfg.fitMode === 'contain'
                      ? 'border-emerald-500 bg-emerald-50/70 text-emerald-950'
                      : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="block text-xs font-bold">Ajustar completa</span>
                  <span className="block text-[10px] opacity-80 mt-0.5">Muestra toda la imagen centrada</span>
                </button>
              </div>
            </div>

            {/* Subida de archivo */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                Imagen de fondo personalizada
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={uploading || saving}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  {uploading ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Subiendo imagen...
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      {cfg.imageUrl ? 'Cambiar Imagen de Fondo' : 'Subir Imagen de Fondo'}
                    </>
                  )}
                </button>

                {cfg.imageUrl && (
                  <button
                    type="button"
                    disabled={uploading || saving}
                    onClick={handleRemoveImage}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Quitar imagen
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                Formatos recomendados: JPG, PNG o WebP en buena resolución (ej. 1000×1000 px o superior, máx. 8 MB).
              </p>
            </div>
          </div>

          {/* Vista previa Derecha */}
          <div className="lg:col-span-5 flex flex-col items-center justify-center bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Eye className="w-3.5 h-3.5 text-emerald-600" />
              Vista Previa en Retrato
            </div>

            {cfg.imageUrl ? (
              <div className="flex items-center justify-center gap-4 flex-wrap">
                {/* Preview Carnet Circular */}
                <div className="flex flex-col items-center gap-1.5">
                  <div className="relative w-32 h-32 rounded-full overflow-hidden border-4 border-emerald-700 shadow-md bg-white">
                    <img
                      src={cfg.imageUrl}
                      alt={cfg.label}
                      className={`w-full h-full ${cfg.fitMode === 'contain' ? 'object-contain' : 'object-cover'}`}
                    />
                    <svg
                      viewBox="0 0 120 120"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      <circle cx="60" cy="44" r="19" fill="rgba(15, 23, 42, 0.58)" />
                      <path
                        d="M 24 120 C 27 86, 40 73, 60 73 C 80 73, 93 86, 96 120 Z"
                        fill="rgba(255, 255, 255, 0.92)"
                        stroke="rgba(15, 23, 42, 0.25)"
                        strokeWidth="1.5"
                      />
                    </svg>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">Vista Carnet</span>
                </div>

                {/* Preview Cuadrado */}
                <div className="flex flex-col items-center gap-1.5">
                  <div className="relative w-28 h-28 rounded-2xl overflow-hidden border border-slate-300 shadow-xs bg-white">
                    <img
                      src={cfg.imageUrl}
                      alt={cfg.label}
                      className={`w-full h-full ${cfg.fitMode === 'contain' ? 'object-contain' : 'object-cover'}`}
                    />
                    <svg
                      viewBox="0 0 120 120"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      <circle cx="60" cy="44" r="19" fill="rgba(15, 23, 42, 0.58)" />
                      <path
                        d="M 24 120 C 27 86, 40 73, 60 73 C 80 73, 93 86, 96 120 Z"
                        fill="rgba(255, 255, 255, 0.92)"
                        stroke="rgba(15, 23, 42, 0.25)"
                        strokeWidth="1.5"
                      />
                    </svg>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">Perfil Cuadrado</span>
                </div>
              </div>
            ) : (
              <div className="w-full py-10 px-4 rounded-xl border-2 border-dashed border-slate-300 bg-white/70 flex flex-col items-center justify-center text-center gap-2">
                <ImageIcon className="w-8 h-8 text-slate-300" />
                <p className="text-xs font-semibold text-slate-600">Sin imagen de fondo cargada</p>
                <p className="text-[11px] text-slate-400">
                  Sube una imagen institucional para previsualizar cómo se verá detrás de la silueta del socorrista.
                </p>
              </div>
            )}

            <div className="text-center">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                  cfg.enabled && cfg.imageUrl
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {cfg.enabled && cfg.imageUrl
                  ? `Visible en recorte como "${cfg.label || 'Fondo Institucional'}"`
                  : 'Oculto para usuarios hasta activar y guardar'}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50/80 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-2xs text-slate-500">
            Aplica automáticamente en Solicitud de Carnet, Mi Perfil, Registro de Socorristas y Revisión de Fotos.
          </span>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || uploading}
            className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-all disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Save className="w-3.5 h-3.5 mr-1.5" />
            {saving ? 'Guardando...' : 'Guardar Configuración'}
          </button>
        </div>
      </div>
    </div>
  );
}
