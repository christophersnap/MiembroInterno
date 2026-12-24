import React, { useRef, useState } from 'react';
import {
  Save,
  RotateCcw,
  Upload,
  Trash2,
  FileText,
  Image as ImageIcon,
  Palette,
  Building2,
  Share2,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { formatFechaHoraSV } from '../../utils/dateUtils';
import {
  DEFAULT_REPORT_CONFIG,
  EmergenciasReportConfig,
  PdfOrientation,
  REDES_COLOR_PRESETS,
  RedesImageFormat,
  RedesOrientation,
  compressLogoFileToDataUrl,
} from '../../lib/emergenciasReportConfig';

interface EmergenciasReportConfigTabProps {
  config: EmergenciasReportConfig;
  canSaveGlobal: boolean;
  configSource: 'supabase' | 'local';
  updatedAt?: string | null;
  updatedByNombre?: string | null;
  onChangeConfig: (next: EmergenciasReportConfig) => void;
  onSaveConfig: (next: EmergenciasReportConfig) => Promise<{ savedToDb: boolean; errorMessage?: string }>;
  onOpenPdfModal: () => void;
  onOpenRedesModal: () => void;
}

export default function EmergenciasReportConfigTab({
  config,
  canSaveGlobal,
  configSource,
  updatedAt,
  updatedByNombre,
  onChangeConfig,
  onSaveConfig,
  onOpenPdfModal,
  onOpenRedesModal,
}: EmergenciasReportConfigTabProps) {
  const { logos } = useSettings();
  const [saving, setSaving] = useState(false);
  const [uploadingSide, setUploadingSide] = useState<'left' | 'right' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const leftFileInputRef = useRef<HTMLInputElement | null>(null);
  const rightFileInputRef = useRef<HTMLInputElement | null>(null);

  const updateField = <K extends keyof EmergenciasReportConfig>(
    key: K,
    value: EmergenciasReportConfig[K]
  ) => {
    onChangeConfig({ ...config, [key]: value });
  };

  const applyPreset = (presetId: string) => {
    const preset = REDES_COLOR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChangeConfig({
      ...config,
      redesTemaPreset: preset.id,
      ...preset.colors,
    });
  };

  const handleUploadLogo = async (side: 'left' | 'right', file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'err', text: 'Selecciona un archivo de imagen válido (PNG, JPG, WebP o SVG).' });
      return;
    }
    setUploadingSide(side);
    setFeedback(null);
    try {
      const dataUrl = await compressLogoFileToDataUrl(file, 420);
      if (side === 'left') {
        onChangeConfig({ ...config, logoIzquierdoUrl: dataUrl, mostrarLogoIzquierdo: true });
      } else {
        onChangeConfig({ ...config, logoDerechoUrl: dataUrl, mostrarLogoDerecho: true });
      }
      setFeedback({
        type: 'ok',
        text:
          side === 'left'
            ? 'Logo izquierdo cargado y optimizado. Recuerda guardar los cambios.'
            : 'Logo derecho cargado y optimizado. Recuerda guardar los cambios.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'No se pudo procesar la imagen.' });
    } finally {
      setUploadingSide(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await onSaveConfig(config);
      if (res.savedToDb) {
        setFeedback({
          type: 'ok',
          text: 'Configuración institucional guardada en Supabase y aplicada a reportes PDF y Consolidado Digital.',
        });
      } else {
        setFeedback({
          type: 'warn',
          text: canSaveGlobal
            ? 'Guardado localmente en este navegador. Ejecuta la migración 85_estadisticas_emergencias_reportes_config.sql en Supabase para compartirlo con todo el equipo.'
            : 'Ajustes aplicados en tu navegador para tus reportes actuales (solo administradores guardan la plantilla global).',
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Error al guardar la configuración.' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    onChangeConfig({ ...DEFAULT_REPORT_CONFIG });
    setFeedback({
      type: 'ok',
      text: 'Valores predeterminados restaurados. Pulsa "Guardar configuración" para confirmar.',
    });
  };

  const effectiveLeftLogo = config.logoIzquierdoUrl || logos?.dashboard || '/logo.png';

  return (
    <div className="space-y-6">
      {/* Encabezado de pestaña + acciones rápidas */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-base font-semibold text-slate-900">
            Configuración de Reporte PDF y Consolidado Digital para Redes
          </h2>
          <p className="text-xs text-slate-500">
            Personaliza encabezados, títulos, doble logo (izquierdo y derecho), orientación, paleta de colores tipo iOS y pie institucional.
          </p>
          <p className="text-[11px] text-slate-400 tabular-nums">
            Origen actual:{' '}
            <span className="font-medium text-slate-600">
              {configSource === 'supabase' ? 'Plantilla compartida (Supabase)' : 'Preferencias locales'}
            </span>
            {updatedAt ? ` · Última actualización: ${formatFechaHoraSV(updatedAt)}` : ''}
            {updatedByNombre ? ` · Por: ${updatedByNombre}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenPdfModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-emerald-700" />
            Probar PDF
          </button>
          <button
            type="button"
            onClick={onOpenRedesModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <ImageIcon className="w-3.5 h-3.5 text-emerald-700" />
            Probar Consolidado Redes
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restablecer
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            {saving ? 'Guardando...' : 'Guardar configuración'}
          </button>
        </div>
      </section>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 px-4 py-3 rounded-xl border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : feedback.type === 'warn'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. IDENTIDAD INSTITUCIONAL Y DOBLE LOGO */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Building2 className="w-4 h-4 text-emerald-700" />
          <h3 className="text-sm font-semibold text-slate-900">
            1. Encabezado Institucional y Doble Logo (Izquierdo + Derecho)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nombre de la institución (encabezado superior)
            </label>
            <input
              type="text"
              value={config.institucionNombre}
              onChange={(e) => updateField('institucionNombre', e.target.value)}
              maxLength={80}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Subtítulo de unidad o departamento
            </label>
            <input
              type="text"
              value={config.subtituloInstitucional}
              onChange={(e) => updateField('subtituloInstitucional', e.target.value)}
              maxLength={90}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
          </div>
        </div>

        {/* Tarjetas de Logo Izquierdo y Logo Derecho */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Logo Izquierdo */}
          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-900">Logo Izquierdo (Emblema Principal)</p>
                <p className="text-[11px] text-slate-500">Por defecto utiliza el emblema de Cruz Verde del sistema.</p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={config.mostrarLogoIzquierdo}
                  onChange={(e) => updateField('mostrarLogoIzquierdo', e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                Mostrar
              </label>
            </div>

            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                {effectiveLeftLogo ? (
                  <img
                    src={effectiveLeftLogo}
                    alt="Logo izquierdo"
                    className="max-w-full max-h-full object-contain"
                  />
                ) : (
                  <span className="text-[10px] text-slate-400">Sin logo</span>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={leftFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      void handleUploadLogo('left', f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => leftFileInputRef.current?.click()}
                    disabled={uploadingSide === 'left'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingSide === 'left' ? 'Procesando...' : 'Subir logo'}
                  </button>
                  {config.logoIzquierdoUrl && (
                    <button
                      type="button"
                      onClick={() => updateField('logoIzquierdoUrl', '')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Usar predeterminado
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={config.logoIzquierdoUrl.startsWith('data:') ? '' : config.logoIzquierdoUrl}
                  onChange={(e) => updateField('logoIzquierdoUrl', e.target.value)}
                  placeholder="O pega URL directa del logo izquierdo (opcional)..."
                  className="w-full px-2.5 py-1.5 text-[11px] bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          </div>

          {/* Logo Derecho */}
          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-900">Logo Derecho (Escudo / Operativo / Campaña)</p>
                <p className="text-[11px] text-slate-500">Se muestra a la derecha del encabezado en PDF y Consolidado Redes.</p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={config.mostrarLogoDerecho}
                  onChange={(e) => updateField('mostrarLogoDerecho', e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                Mostrar
              </label>
            </div>

            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl bg-white border border-dashed border-slate-300 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                {config.logoDerechoUrl ? (
                  <img
                    src={config.logoDerechoUrl}
                    alt="Logo derecho"
                    className="max-w-full max-h-full object-contain"
                  />
                ) : (
                  <span className="text-[10px] text-slate-400 text-center leading-tight">Sin logo derecho</span>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={rightFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      void handleUploadLogo('right', f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => rightFileInputRef.current?.click()}
                    disabled={uploadingSide === 'right'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingSide === 'right' ? 'Procesando...' : 'Subir logo derecho'}
                  </button>
                  {config.logoDerechoUrl && (
                    <button
                      type="button"
                      onClick={() => updateField('logoDerechoUrl', '')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Quitar
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={config.logoDerechoUrl.startsWith('data:') ? '' : config.logoDerechoUrl}
                  onChange={(e) => updateField('logoDerechoUrl', e.target.value)}
                  placeholder="O pega URL de imagen PNG/JPG para el logo derecho..."
                  className="w-full px-2.5 py-1.5 text-[11px] bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. AJUSTES DEL REPORTE PDF */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <FileText className="w-4 h-4 text-emerald-700" />
          <h3 className="text-sm font-semibold text-slate-900">
            2. Personalización del Reporte Ejecutivo PDF
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Título predeterminado del reporte PDF
            </label>
            <input
              type="text"
              value={config.pdfTitulo}
              onChange={(e) => updateField('pdfTitulo', e.target.value)}
              maxLength={95}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Subtítulo o Plan Operativo (opcional)
            </label>
            <input
              type="text"
              value={config.pdfSubtitulo}
              onChange={(e) => updateField('pdfSubtitulo', e.target.value)}
              placeholder="Ej. PLAN OPERATIVO SEMANA SANTA / RESUMEN MENSUAL"
              maxLength={95}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Pie de página institucional
            </label>
            <input
              type="text"
              value={config.pdfPiePagina}
              onChange={(e) => updateField('pdfPiePagina', e.target.value)}
              maxLength={100}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Orientación por defecto
              </label>
              <select
                value={config.pdfOrientacionDefault}
                onChange={(e) => updateField('pdfOrientacionDefault', e.target.value as PdfOrientation)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              >
                <option value="portrait">Vertical</option>
                <option value="landscape">Horizontal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Color principal</label>
              <div className="flex items-center gap-2 px-2 py-1.5 border border-slate-300 rounded-lg bg-white">
                <input
                  type="color"
                  value={config.pdfColorPrimario}
                  onChange={(e) => updateField('pdfColorPrimario', e.target.value)}
                  className="w-6 h-5 rounded border-0 cursor-pointer bg-transparent"
                />
                <span className="text-[11px] font-mono text-slate-700 uppercase">{config.pdfColorPrimario}</span>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Color secundario</label>
              <div className="flex items-center gap-2 px-2 py-1.5 border border-slate-300 rounded-lg bg-white">
                <input
                  type="color"
                  value={config.pdfColorSecundario}
                  onChange={(e) => updateField('pdfColorSecundario', e.target.value)}
                  className="w-6 h-5 rounded border-0 cursor-pointer bg-transparent"
                />
                <span className="text-[11px] font-mono text-slate-700 uppercase">{config.pdfColorSecundario}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Mini vista previa del encabezado PDF */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-slate-500">Vista previa del encabezado del PDF</p>
          <div
            className="rounded-xl p-4 text-white flex items-center justify-between gap-4"
            style={{ backgroundColor: config.pdfColorPrimario }}
          >
            {config.mostrarLogoIzquierdo && (
              <div className="w-12 h-12 rounded-lg bg-white p-1.5 flex items-center justify-center shrink-0">
                <img
                  src={effectiveLeftLogo}
                  alt="Logo izq"
                  className="max-w-full max-h-full object-contain"
                />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-semibold tracking-wider uppercase text-white/85 truncate">
                {config.institucionNombre || 'CRUZ VERDE SALVADOREÑA'} ·{' '}
                {config.subtituloInstitucional || 'CENTRO ESTADÍSTICO DE EMERGENCIAS'}
              </p>
              <p className="text-sm font-bold leading-snug truncate">
                {config.pdfTitulo || 'Informe Estadístico de Emergencias Atendidas'}
              </p>
              {config.pdfSubtitulo && (
                <p className="text-[11px] text-white/90 truncate">{config.pdfSubtitulo}</p>
              )}
              <p className="text-[10px] text-white/80 tabular-nums mt-0.5">
                Rango automático con fecha y horas exactas según el filtro activo
              </p>
            </div>
            {config.mostrarLogoDerecho && config.logoDerechoUrl && (
              <div className="w-12 h-12 rounded-lg bg-white p-1.5 flex items-center justify-center shrink-0">
                <img
                  src={config.logoDerechoUrl}
                  alt="Logo der"
                  className="max-w-full max-h-full object-contain"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. CONSOLIDADO DIGITAL PARA REDES (ESTILO iOS) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Palette className="w-4 h-4 text-emerald-700" />
          <h3 className="text-sm font-semibold text-slate-900">
            3. Consolidado Digital para Redes Sociales (Diseño Estilo iOS)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Título principal del consolidado
            </label>
            <input
              type="text"
              value={config.redesTitulo}
              onChange={(e) => updateField('redesTitulo', e.target.value)}
              maxLength={80}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Subtítulo / Plan Operativo
            </label>
            <input
              type="text"
              value={config.redesSubtitulo}
              onChange={(e) => updateField('redesSubtitulo', e.target.value)}
              placeholder="Ej. PLAN OPERATIVO AGOSTO 2026"
              maxLength={80}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Dimensiones por defecto
            </label>
            <select
              value={config.redesOrientacionDefault}
              onChange={(e) => updateField('redesOrientacionDefault', e.target.value as RedesOrientation)}
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              <option value="horizontal">Horizontal 1920 × 1080 (16:9)</option>
              <option value="vertical">Vertical 1080 × 1920 (9:16)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Formato de imagen por defecto
            </label>
            <select
              value={config.redesFormatoDefault}
              onChange={(e) => updateField('redesFormatoDefault', e.target.value as RedesImageFormat)}
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              <option value="png">PNG (Máxima nitidez)</option>
              <option value="jpg">JPG (Liviano para redes)</option>
            </select>
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Etiqueta de fuente al pie
            </label>
            <input
              type="text"
              value={config.redesFuente}
              onChange={(e) => updateField('redesFuente', e.target.value)}
              maxLength={80}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
          </div>
        </div>

        {/* Presets de paleta iOS */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-800">Paletas limpias estilo iOS (aplicación rápida)</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {REDES_COLOR_PRESETS.map((preset) => {
              const active = config.redesTemaPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={`text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                    active
                      ? 'border-emerald-600 bg-emerald-50/40 ring-1 ring-emerald-600'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{preset.name}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-slate-300"
                        style={{ backgroundColor: preset.colors.redesColorFondo }}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-slate-300"
                        style={{ backgroundColor: preset.colors.redesColorPrimario }}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-slate-300"
                        style={{ backgroundColor: preset.colors.redesColorAcentoHero }}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">{preset.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selectores finos de color */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-800">Ajuste fino de colores del Consolidado Digital</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {(
              [
                ['redesColorPrimario', 'Primario (Emergencias)'],
                ['redesColorSecundario', 'Secundario (Rescates)'],
                ['redesColorAcentoHero', 'Hero (Casos Atendidos)'],
                ['redesColorAlerta', 'Alerta (Falsa Alarma)'],
                ['redesColorFallecidosBg', 'Bloque Fallecidos'],
                ['redesColorFondo', 'Fondo del lienzo'],
                ['redesColorTarjeta', 'Fondo de tarjetas'],
                ['redesColorTexto', 'Texto principal'],
                ['redesColorTextoSecundario', 'Texto secundario'],
              ] as Array<[keyof EmergenciasReportConfig, string]>
            ).map(([key, label]) => (
              <div key={key} className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-600">{label}</label>
                <div className="flex items-center gap-2 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white">
                  <input
                    type="color"
                    value={String(config[key])}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        redesTemaPreset: 'personalizado',
                        [key]: e.target.value,
                      })
                    }
                    className="w-6 h-5 rounded border-0 cursor-pointer bg-transparent"
                  />
                  <span className="text-[11px] font-mono text-slate-700 uppercase">
                    {String(config[key])}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bloques visibles */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-800">Bloques visibles en la lámina digital</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {(
              [
                ['redesMostrarGenero', 'Casos por Género'],
                ['redesMostrarSeccionales', 'Top Seccionales'],
                ['redesMostrarDepartamentos', 'Departamentos'],
                ['redesMostrarEquipos', 'Top Equipos / Amb.'],
                ['redesMostrarTipos', 'Top Tipos'],
                ['redesMostrarFallecidos', 'Barra Fallecidos'],
              ] as Array<[keyof EmergenciasReportConfig, string]>
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-800"
              >
                <input
                  type="checkbox"
                  checked={Boolean(config[key])}
                  onChange={(e) => updateField(key, e.target.checked as any)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span className="truncate">{label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Contacto y Redes Sociales */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1.5">
            <Share2 className="w-3.5 h-3.5 text-emerald-700" />
            <p className="text-xs font-semibold text-slate-800">
              Línea de emergencias y redes sociales en el pie del consolidado
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Teléfono Emergencias</label>
              <input
                type="text"
                value={config.redesTelefonoEmergencia}
                onChange={(e) => updateField('redesTelefonoEmergencia', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Sitio web</label>
              <input
                type="text"
                value={config.redesSitioWeb}
                onChange={(e) => updateField('redesSitioWeb', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">X / Twitter</label>
              <input
                type="text"
                value={config.redesTwitter}
                onChange={(e) => updateField('redesTwitter', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Facebook</label>
              <input
                type="text"
                value={config.redesFacebook}
                onChange={(e) => updateField('redesFacebook', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Instagram</label>
              <input
                type="text"
                value={config.redesInstagram}
                onChange={(e) => updateField('redesInstagram', e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
