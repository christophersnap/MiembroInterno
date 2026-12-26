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
  Eye,
  MapPin,
  Filter,
} from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { formatFechaHoraSV } from '../../utils/dateUtils';
import {
  DEFAULT_REPORT_CONFIG,
  DefaultFilterPreset,
  EmergenciasReportConfig,
  MapaTileLayer,
  PdfOrientation,
  REDES_COLOR_PRESETS,
  RedesImageFormat,
  RedesOrientation,
  compressLogoFileToDataUrl,
} from '../../lib/emergenciasReportConfig';

interface EmergenciasReportConfigTabProps {
  config: EmergenciasReportConfig;
  canSaveGlobal: boolean;
  canExportPdf?: boolean;
  canExportRedes?: boolean;
  configSource: 'supabase' | 'local';
  updatedAt?: string | null;
  updatedByNombre?: string | null;
  onChangeConfig: (next: EmergenciasReportConfig) => void;
  onSaveConfig: (next: EmergenciasReportConfig) => Promise<{ savedToDb: boolean; errorMessage?: string }>;
  onOpenPdfModal: () => void;
  onOpenRedesModal: () => void;
}

type ColorEditorGroup = 'general' | 'principales' | 'operativas' | 'rankings_pie';

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <div className="space-y-1 min-w-0">
      <label className="block text-[11px] font-medium text-slate-600 truncate" title={label}>
        {label}
      </label>
      <div className="flex items-center gap-2 px-2 py-1.5 border border-slate-300 rounded-lg bg-white">
        <input
          type="color"
          value={value || '#ffffff'}
          onChange={(e) => onChange(e.target.value)}
          className="w-6 h-5 rounded border-0 cursor-pointer bg-transparent shrink-0"
        />
        <span className="text-[10.5px] font-mono text-slate-700 uppercase truncate">{value}</span>
      </div>
    </div>
  );
}

export default function EmergenciasReportConfigTab({
  config,
  canSaveGlobal,
  canExportPdf = true,
  canExportRedes = true,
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
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [colorGroup, setColorGroup] = useState<ColorEditorGroup>('principales');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const leftFileInputRef = useRef<HTMLInputElement | null>(null);
  const rightFileInputRef = useRef<HTMLInputElement | null>(null);
  const twitterFileRef = useRef<HTMLInputElement | null>(null);
  const facebookFileRef = useRef<HTMLInputElement | null>(null);
  const instagramFileRef = useRef<HTMLInputElement | null>(null);

  const updateField = <K extends keyof EmergenciasReportConfig>(
    key: K,
    value: EmergenciasReportConfig[K]
  ) => {
    onChangeConfig({ ...config, [key]: value });
  };

  const updateColorField = (key: keyof EmergenciasReportConfig, hex: string) => {
    const next: EmergenciasReportConfig = {
      ...config,
      redesTemaPreset: 'personalizado',
      [key]: hex,
    };
    if (key === 'redesHeroBg') next.redesColorAcentoHero = hex;
    if (key === 'redesColorAcentoHero') next.redesHeroBg = hex;
    onChangeConfig(next);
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

  const handleUploadImage = async (
    targetKey:
      | 'logoIzquierdoUrl'
      | 'logoDerechoUrl'
      | 'redesTwitterLogoUrl'
      | 'redesFacebookLogoUrl'
      | 'redesInstagramLogoUrl',
    file: File | null,
    maxSize: number,
    label: string
  ) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'err', text: 'Selecciona un archivo de imagen válido (PNG, JPG, WebP o SVG).' });
      return;
    }
    setUploadingKey(targetKey);
    setFeedback(null);
    try {
      const dataUrl = await compressLogoFileToDataUrl(file, maxSize);
      const patch: Partial<EmergenciasReportConfig> = { [targetKey]: dataUrl };
      if (targetKey === 'logoIzquierdoUrl') patch.mostrarLogoIzquierdo = true;
      if (targetKey === 'logoDerechoUrl') patch.mostrarLogoDerecho = true;
      onChangeConfig({ ...config, ...patch });
      setFeedback({
        type: 'ok',
        text: `${label} cargado y optimizado. Pulsa "Guardar configuración" para conservarlo.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'No se pudo procesar la imagen.' });
    } finally {
      setUploadingKey(null);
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
            ? 'Guardado localmente en este navegador. Ejecuta las migraciones 85 y 86 en Supabase para compartirlo con todo el equipo.'
            : 'Ajustes aplicados en tu navegador para tus reportes actuales (solo roles autorizados guardan la plantilla global).',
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
            Personaliza encabezados, doble logo, colores individuales por cuadro y subcuadro, visibilidad de subtextos y logos de redes sociales.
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
          {canExportPdf && (
            <button
              type="button"
              onClick={onOpenPdfModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 text-emerald-700" />
              Probar PDF
            </button>
          )}
          {canExportRedes && (
            <button
              type="button"
              onClick={onOpenRedesModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5 text-emerald-700" />
              Probar Consolidado Redes
            </button>
          )}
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
                  <img src={effectiveLeftLogo} alt="Logo izquierdo" className="max-w-full max-h-full object-contain" />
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
                      void handleUploadImage('logoIzquierdoUrl', f, 420, 'Logo izquierdo');
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => leftFileInputRef.current?.click()}
                    disabled={uploadingKey === 'logoIzquierdoUrl'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingKey === 'logoIzquierdoUrl' ? 'Procesando...' : 'Subir logo'}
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
                  <img src={config.logoDerechoUrl} alt="Logo derecho" className="max-w-full max-h-full object-contain" />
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
                      void handleUploadImage('logoDerechoUrl', f, 420, 'Logo derecho');
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => rightFileInputRef.current?.click()}
                    disabled={uploadingKey === 'logoDerechoUrl'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingKey === 'logoDerechoUrl' ? 'Procesando...' : 'Subir logo derecho'}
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
            <ColorField
              label="Color principal PDF"
              value={config.pdfColorPrimario}
              onChange={(hex) => updateField('pdfColorPrimario', hex)}
            />
            <ColorField
              label="Color secundario PDF"
              value={config.pdfColorSecundario}
              onChange={(hex) => updateField('pdfColorSecundario', hex)}
            />
          </div>
          <label className="md:col-span-2 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={config.pdfIncluirPunteoMediosDefault}
              onChange={(e) => updateField('pdfIncluirPunteoMediosDefault', e.target.checked)}
              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
            <span>
              Incluir por defecto el <strong>Punteo y Guía para Medios de Comunicación</strong> (sin IA / sin tokens) al abrir «Emitir Reporte PDF»
            </span>
          </label>
        </div>
      </section>

      {/* 3. CONSOLIDADO DIGITAL PARA REDES (ESTILO iOS + COLORES INDIVIDUALES + SUBTEXTOS + LOGOS REDES) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Palette className="w-4 h-4 text-emerald-700" />
          <h3 className="text-sm font-semibold text-slate-900">
            3. Consolidado Digital para Redes Sociales (Diseño Estilo iOS)
          </h3>
        </div>

        {/* Textos y defaults */}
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
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Escala de exportación HD por defecto
            </label>
            <select
              value={config.redesEscalaDefault}
              onChange={(e) => updateField('redesEscalaDefault', Number(e.target.value) as 1 | 2 | 3)}
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              <option value={1}>100% — Full HD estándar</option>
              <option value={2}>200% — Ultra HD (recomendado WhatsApp HD)</option>
              <option value={3}>300% — Máx. HD (impresión / pantallas)</option>
            </select>
          </div>
          <div>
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

        {/* Presets rápidos iOS */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-800">
            Paletas base estilo iOS (aplican colores coherentes a todos los cuadros; luego puedes ajustar cada cuadro abajo)
          </p>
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
                        style={{ backgroundColor: preset.colors.redesTransitoBg }}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-slate-300"
                        style={{ backgroundColor: preset.colors.redesHeroBg }}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">{preset.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Personalización INDIVIDUAL de colores por cuadro, cuadros internos, títulos y textos */}
        <div className="space-y-4 border border-slate-200 rounded-xl p-4 bg-slate-50/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-900">
                Colores individuales por cuadro, subcuadros internos, títulos y textos
              </p>
              <p className="text-[11px] text-slate-500">
                Ajusta cada bloque de forma independiente: fondo exterior, cuadros de adentro, títulos y cifras.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
              {(
                [
                  { id: 'principales', label: 'Cuadros Principales' },
                  { id: 'operativas', label: 'Tarjetas Operativas' },
                  { id: 'rankings_pie', label: 'Género, Tablas y Pie' },
                  { id: 'general', label: 'Lienzo y Encabezado' },
                ] as Array<{ id: ColorEditorGroup; label: string }>
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setColorGroup(g.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    colorGroup === g.id
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          {colorGroup === 'general' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
                <p className="text-xs font-semibold text-slate-800">Lienzo, Encabezado y Títulos Globales</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <ColorField
                    label="Fondo del lienzo"
                    value={config.redesColorFondo}
                    onChange={(hex) => updateColorField('redesColorFondo', hex)}
                  />
                  <ColorField
                    label="Título principal"
                    value={config.redesColorTitulos}
                    onChange={(hex) => updateColorField('redesColorTitulos', hex)}
                  />
                  <ColorField
                    label="Acento encabezado"
                    value={config.redesColorPrimario}
                    onChange={(hex) => updateColorField('redesColorPrimario', hex)}
                  />
                  <ColorField
                    label="Textos principales"
                    value={config.redesColorTexto}
                    onChange={(hex) => updateColorField('redesColorTexto', hex)}
                  />
                  <ColorField
                    label="Textos secundarios"
                    value={config.redesColorTextoSecundario}
                    onChange={(hex) => updateColorField('redesColorTextoSecundario', hex)}
                  />
                  <ColorField
                    label="Base tarjetas"
                    value={config.redesColorTarjeta}
                    onChange={(hex) => updateColorField('redesColorTarjeta', hex)}
                  />
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
                <p className="text-xs font-semibold text-slate-800">Tarjeta Hero «Casos Atendidos»</p>
                <div className="grid grid-cols-2 gap-2.5">
                  <ColorField
                    label="Fondo tarjeta Casos"
                    value={config.redesHeroBg}
                    onChange={(hex) => updateColorField('redesHeroBg', hex)}
                  />
                  <ColorField
                    label="Texto y cifra Casos"
                    value={config.redesHeroText}
                    onChange={(hex) => updateColorField('redesHeroText', hex)}
                  />
                </div>
              </div>
            </div>
          )}

          {colorGroup === 'principales' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Accidentes de Tránsito */}
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-slate-800">Accidentes de Tránsito</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <ColorField
                    label="Fondo cuadro"
                    value={config.redesTransitoBg}
                    onChange={(hex) => updateColorField('redesTransitoBg', hex)}
                  />
                  <ColorField
                    label="Cuadros internos"
                    value={config.redesTransitoInnerBg}
                    onChange={(hex) => updateColorField('redesTransitoInnerBg', hex)}
                  />
                  <ColorField
                    label="Título"
                    value={config.redesTransitoTitleColor}
                    onChange={(hex) => updateColorField('redesTransitoTitleColor', hex)}
                  />
                  <ColorField
                    label="Cifra / Acento"
                    value={config.redesTransitoAccent}
                    onChange={(hex) => updateColorField('redesTransitoAccent', hex)}
                  />
                  <ColorField
                    label="Texto interno"
                    value={config.redesTransitoText}
                    onChange={(hex) => updateColorField('redesTransitoText', hex)}
                  />
                </div>
              </div>

              {/* Emergencias Médicas */}
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-slate-800">Emergencias Médicas</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <ColorField
                    label="Fondo cuadro"
                    value={config.redesMedicasBg}
                    onChange={(hex) => updateColorField('redesMedicasBg', hex)}
                  />
                  <ColorField
                    label="Cuadros internos"
                    value={config.redesMedicasInnerBg}
                    onChange={(hex) => updateColorField('redesMedicasInnerBg', hex)}
                  />
                  <ColorField
                    label="Título"
                    value={config.redesMedicasTitleColor}
                    onChange={(hex) => updateColorField('redesMedicasTitleColor', hex)}
                  />
                  <ColorField
                    label="Cifra / Acento"
                    value={config.redesMedicasAccent}
                    onChange={(hex) => updateColorField('redesMedicasAccent', hex)}
                  />
                  <ColorField
                    label="Texto interno"
                    value={config.redesMedicasText}
                    onChange={(hex) => updateColorField('redesMedicasText', hex)}
                  />
                </div>
              </div>

              {/* Rescates */}
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-slate-800">Rescates</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <ColorField
                    label="Fondo cuadro"
                    value={config.redesRescatesBg}
                    onChange={(hex) => updateColorField('redesRescatesBg', hex)}
                  />
                  <ColorField
                    label="Cuadros internos"
                    value={config.redesRescatesInnerBg}
                    onChange={(hex) => updateColorField('redesRescatesInnerBg', hex)}
                  />
                  <ColorField
                    label="Título"
                    value={config.redesRescatesTitleColor}
                    onChange={(hex) => updateColorField('redesRescatesTitleColor', hex)}
                  />
                  <ColorField
                    label="Cifra / Acento"
                    value={config.redesRescatesAccent}
                    onChange={(hex) => updateColorField('redesRescatesAccent', hex)}
                  />
                  <ColorField
                    label="Texto interno"
                    value={config.redesRescatesText}
                    onChange={(hex) => updateColorField('redesRescatesText', hex)}
                  />
                </div>
              </div>

              {/* Barra Fallecidos Total */}
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-slate-800">Bloque Fallecidos Total</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <ColorField
                    label="Fondo bloque"
                    value={config.redesColorFallecidosBg}
                    onChange={(hex) => updateColorField('redesColorFallecidosBg', hex)}
                  />
                  <ColorField
                    label="Cuadros internos"
                    value={config.redesFallecidosInnerBg}
                    onChange={(hex) => updateColorField('redesFallecidosInnerBg', hex)}
                  />
                  <ColorField
                    label="Títulos"
                    value={config.redesFallecidosTitleColor}
                    onChange={(hex) => updateColorField('redesFallecidosTitleColor', hex)}
                  />
                  <ColorField
                    label="Barra acento"
                    value={config.redesFallecidosAccent}
                    onChange={(hex) => updateColorField('redesFallecidosAccent', hex)}
                  />
                  <ColorField
                    label="Texto / Cifras"
                    value={config.redesFallecidosText}
                    onChange={(hex) => updateColorField('redesFallecidosText', hex)}
                  />
                </div>
              </div>
            </div>
          )}

          {colorGroup === 'operativas' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {(
                [
                  {
                    title: 'Ginecoobstétrico',
                    bg: 'redesGinecoBg',
                    titleCol: 'redesGinecoTitleColor',
                    accent: 'redesGinecoAccent',
                    text: 'redesGinecoText',
                  },
                  {
                    title: 'Servicio Social / Ambulancia',
                    bg: 'redesServicioBg',
                    titleCol: 'redesServicioTitleColor',
                    accent: 'redesServicioAccent',
                    text: 'redesServicioText',
                  },
                  {
                    title: 'Incendios',
                    bg: 'redesIncendiosBg',
                    titleCol: 'redesIncendiosTitleColor',
                    accent: 'redesIncendiosAccent',
                    text: 'redesIncendiosText',
                  },
                  {
                    title: 'Monitoreo / Riesgos',
                    bg: 'redesMonitoreoBg',
                    titleCol: 'redesMonitoreoTitleColor',
                    accent: 'redesMonitoreoAccent',
                    text: 'redesMonitoreoText',
                  },
                  {
                    title: 'Falsa Alarma',
                    bg: 'redesFalsaBg',
                    titleCol: 'redesFalsaTitleColor',
                    accent: 'redesFalsaAccent',
                    text: 'redesFalsaText',
                  },
                ] as Array<{
                  title: string;
                  bg: keyof EmergenciasReportConfig;
                  titleCol: keyof EmergenciasReportConfig;
                  accent: keyof EmergenciasReportConfig;
                  text: keyof EmergenciasReportConfig;
                }>
              ).map((card) => (
                <div key={card.title} className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-800">{card.title}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <ColorField
                      label="Fondo cuadro"
                      value={String(config[card.bg])}
                      onChange={(hex) => updateColorField(card.bg, hex)}
                    />
                    <ColorField
                      label="Título"
                      value={String(config[card.titleCol])}
                      onChange={(hex) => updateColorField(card.titleCol, hex)}
                    />
                    <ColorField
                      label="Acento / Barra"
                      value={String(config[card.accent])}
                      onChange={(hex) => updateColorField(card.accent, hex)}
                    />
                    <ColorField
                      label="Cifra / Texto"
                      value={String(config[card.text])}
                      onChange={(hex) => updateColorField(card.text, hex)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {colorGroup === 'rankings_pie' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-slate-800">Casos por Género</p>
                <div className="grid grid-cols-2 gap-2">
                  <ColorField
                    label="Fondo tarjeta"
                    value={config.redesGeneroBg}
                    onChange={(hex) => updateColorField('redesGeneroBg', hex)}
                  />
                  <ColorField
                    label="Texto / Cifras"
                    value={config.redesGeneroText}
                    onChange={(hex) => updateColorField('redesGeneroText', hex)}
                  />
                  <ColorField
                    label="Arco Mujeres"
                    value={config.redesMujeresAccent}
                    onChange={(hex) => updateColorField('redesMujeresAccent', hex)}
                  />
                  <ColorField
                    label="Arco Hombres"
                    value={config.redesHombresAccent}
                    onChange={(hex) => updateColorField('redesHombresAccent', hex)}
                  />
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-slate-800">Tablas (Seccionales, Deptos, Equipos, Tipos)</p>
                <div className="grid grid-cols-2 gap-2">
                  <ColorField
                    label="Fondo tablas"
                    value={config.redesRankingsBg}
                    onChange={(hex) => updateColorField('redesRankingsBg', hex)}
                  />
                  <ColorField
                    label="Barra / Acento"
                    value={config.redesRankingsBarColor}
                    onChange={(hex) => updateColorField('redesRankingsBarColor', hex)}
                  />
                  <ColorField
                    label="Títulos tabla"
                    value={config.redesRankingsTitleColor}
                    onChange={(hex) => updateColorField('redesRankingsTitleColor', hex)}
                  />
                  <ColorField
                    label="Textos / Cifras"
                    value={config.redesRankingsText}
                    onChange={(hex) => updateColorField('redesRankingsText', hex)}
                  />
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-slate-800">Pie Institucional</p>
                <div className="grid grid-cols-2 gap-2">
                  <ColorField
                    label="Fondo pie"
                    value={config.redesFooterBg}
                    onChange={(hex) => updateColorField('redesFooterBg', hex)}
                  />
                  <ColorField
                    label="Fondo nota período"
                    value={config.redesFooterNoteBg}
                    onChange={(hex) => updateColorField('redesFooterNoteBg', hex)}
                  />
                  <ColorField
                    label="Fondo teléfono"
                    value={config.redesFooterPhoneBg}
                    onChange={(hex) => updateColorField('redesFooterPhoneBg', hex)}
                  />
                  <ColorField
                    label="Texto teléfono"
                    value={config.redesFooterPhoneText}
                    onChange={(hex) => updateColorField('redesFooterPhoneText', hex)}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Visibilidad de bloques y textos debajo de las cifras */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
            <p className="text-xs font-semibold text-slate-800">Bloques visibles en la lámina digital</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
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
                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-800"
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

          {/* Control de subtextos debajo de los datos */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-emerald-700" />
                <p className="text-xs font-semibold text-slate-800">
                  Textos debajo de los datos (subtextos)
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.redesMostrarSubtextos}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    onChangeConfig({
                      ...config,
                      redesMostrarSubtextos: checked,
                      redesMostrarSubtextoHero: checked,
                      redesMostrarSubtextoRescates: checked,
                      redesMostrarSubtextoMicro: checked,
                      redesMostrarSubtextoFallecidos: checked,
                    });
                  }}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                Mostrar todos
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  ['redesMostrarSubtextoHero', 'Casos Atendidos (% atención efectiva)'],
                  ['redesMostrarSubtextoRescates', 'Rescates («Operaciones técnicas»)'],
                  ['redesMostrarSubtextoMicro', 'Micro-tarjetas (Gineco, Serv., Inc., Mon., Falsa)'],
                  ['redesMostrarSubtextoFallecidos', 'Fallecidos («Incluye recuperaciones»)'],
                ] as Array<[keyof EmergenciasReportConfig, string]>
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-800"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(config[key])}
                    onChange={(e) => {
                      const next = { ...config, [key]: e.target.checked };
                      next.redesMostrarSubtextos = Boolean(
                        next.redesMostrarSubtextoHero ||
                          next.redesMostrarSubtextoRescates ||
                          next.redesMostrarSubtextoMicro ||
                          next.redesMostrarSubtextoFallecidos
                      );
                      onChangeConfig(next);
                    }}
                    className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  <span className="truncate" title={label}>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Contacto y Redes Sociales con subida de logos por red */}
        <div className="space-y-4 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1.5">
            <Share2 className="w-3.5 h-3.5 text-emerald-700" />
            <p className="text-xs font-semibold text-slate-800">
              Línea de emergencias y Redes Sociales (puedes subir el logo/icono de cada red social)
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Teléfono Emergencias</label>
              <input
                type="text"
                value={config.redesTelefonoEmergencia}
                onChange={(e) => updateField('redesTelefonoEmergencia', e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Sitio web</label>
              <input
                type="text"
                value={config.redesSitioWeb}
                onChange={(e) => updateField('redesSitioWeb', e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          {/* Tarjetas de las 3 redes sociales con handle + subida de logo */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  name: 'X / Twitter',
                  textKey: 'redesTwitter' as const,
                  logoKey: 'redesTwitterLogoUrl' as const,
                  inputRef: twitterFileRef,
                  badge: 'X',
                },
                {
                  name: 'Facebook',
                  textKey: 'redesFacebook' as const,
                  logoKey: 'redesFacebookLogoUrl' as const,
                  inputRef: facebookFileRef,
                  badge: 'FB',
                },
                {
                  name: 'Instagram',
                  textKey: 'redesInstagram' as const,
                  logoKey: 'redesInstagramLogoUrl' as const,
                  inputRef: instagramFileRef,
                  badge: 'IG',
                },
              ]
            ).map((soc) => {
              const logoVal = config[soc.logoKey];
              return (
                <div
                  key={soc.name}
                  className="border border-slate-200 rounded-xl p-3 bg-slate-50/60 space-y-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                      {logoVal ? (
                        <img
                          src={logoVal}
                          alt={`Logo ${soc.name}`}
                          className="max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <span className="text-[11px] font-bold text-slate-500">{soc.badge}</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                        {soc.name}
                      </label>
                      <input
                        type="text"
                        value={config[soc.textKey]}
                        onChange={(e) => updateField(soc.textKey, e.target.value)}
                        placeholder={`Usuario o página en ${soc.name}`}
                        className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      ref={soc.inputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        void handleUploadImage(soc.logoKey, f, 160, `Logo de ${soc.name}`);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => soc.inputRef.current?.click()}
                      disabled={uploadingKey === soc.logoKey}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      {uploadingKey === soc.logoKey ? 'Subiendo...' : logoVal ? 'Cambiar logo' : 'Subir logo'}
                    </button>
                    {logoVal && (
                      <button
                        type="button"
                        onClick={() => updateField(soc.logoKey, '')}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50 rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Filtro fijo inicial de Estadísticas (optimización de carga API) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0 mt-0.5">
            <Filter className="w-4 h-4 text-emerald-700" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Filtro fijo inicial de Estadísticas
            </h3>
            <p className="text-xs text-slate-500">
              Define qué período cargar por defecto al entrar a Estadísticas (por ejemplo año actual o últimos 30 días) para evitar consultas lentas a toda la base.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Período predeterminado
            </label>
            <select
              value={config.defaultFilterPreset || 'todo'}
              onChange={(e) =>
                updateField('defaultFilterPreset', e.target.value as DefaultFilterPreset)
              }
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              <option value="todo">Toda la base (sin filtro)</option>
              <option value="hoy">Último día / Hoy</option>
              <option value="ultimas_24h">Últimas 24 horas</option>
              <option value="ultimos_7d">Últimos 7 días</option>
              <option value="ultimos_30d">Últimos 30 días</option>
              <option value="este_mes">Mes actual</option>
              <option value="mes_anterior">Mes anterior</option>
              <option value="este_anio">Año actual</option>
              <option value="anio_anterior">Año anterior</option>
              <option value="rango_fijo">Rango de fechas fijo</option>
            </select>
          </div>

          {config.defaultFilterPreset === 'rango_fijo' && (
            <>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Fecha inicio fija
                </label>
                <input
                  type="date"
                  value={config.defaultFechaInicio || ''}
                  onChange={(e) => updateField('defaultFechaInicio', e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Fecha fin fija
                </label>
                <input
                  type="date"
                  value={config.defaultFechaFin || ''}
                  onChange={(e) => updateField('defaultFechaFin', e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                />
              </div>
            </>
          )}
        </div>

        <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
          <input
            type="checkbox"
            checked={config.defaultSendToApi !== false}
            onChange={(e) => updateField('defaultSendToApi', e.target.checked)}
            disabled={config.defaultFilterPreset === 'todo'}
            className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
          />
          <span className="text-xs text-slate-700 leading-relaxed">
            Enviar el rango de fechas directamente a la API al abrir (si la API soporta filtrado remoto, reduce el tiempo de carga).
            <span className="block text-[11px] text-slate-500">
              Cualquier usuario puede cambiar el filtro temporalmente en la vista principal o volver a este ajuste con «Restablecer».
            </span>
          </span>
        </label>
      </section>

      {/* Ajustes del Mapa Geográfico en Vivo */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0 mt-0.5">
            <MapPin className="w-4 h-4 text-emerald-700" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Mapa Geográfico en Vivo (Google Maps / OpenStreetMap)
            </h3>
            <p className="text-xs text-slate-500">
              Define cuántos registros y qué rango de horas se consideran «Recientes», el límite de pines en el mapa y el estilo visual base.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Ventana para «Recientes» (horas)
            </label>
            <div className="flex items-center gap-1.5">
              <select
                value={
                  [1, 3, 6, 12, 24, 48, 72].includes(config.mapaRecentHours)
                    ? String(config.mapaRecentHours)
                    : 'custom'
                }
                onChange={(e) => {
                  if (e.target.value !== 'custom') {
                    updateField('mapaRecentHours', Number(e.target.value));
                  }
                }}
                className="flex-1 px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              >
                <option value="1">Última 1 hora</option>
                <option value="3">Últimas 3 horas</option>
                <option value="6">Últimas 6 horas</option>
                <option value="12">Últimas 12 horas</option>
                <option value="24">Últimas 24 horas</option>
                <option value="48">Últimas 48 horas</option>
                <option value="72">Últimas 72 horas</option>
                <option value="custom">Personalizado</option>
              </select>
              <input
                type="number"
                min={1}
                max={720}
                value={config.mapaRecentHours}
                onChange={(e) =>
                  updateField(
                    'mapaRecentHours',
                    Math.max(1, Math.min(720, Number(e.target.value) || 24))
                  )
                }
                aria-label="Horas exactas para recientes"
                className="w-20 px-2 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Máximo de registros recientes en lista
            </label>
            <input
              type="number"
              min={5}
              max={1000}
              step={5}
              value={config.mapaRecentMaxCount}
              onChange={(e) =>
                updateField(
                  'mapaRecentMaxCount',
                  Math.max(5, Math.min(1000, Number(e.target.value) || 150))
                )
              }
              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
            <p className="text-[10px] text-slate-400">De 5 a 1,000 registros</p>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Límite de pines dibujados en mapa
            </label>
            <input
              type="number"
              min={50}
              max={2000}
              step={50}
              value={config.mapaMaxMarkers}
              onChange={(e) =>
                updateField(
                  'mapaMaxMarkers',
                  Math.max(50, Math.min(2000, Number(e.target.value) || 450))
                )
              }
              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            />
            <p className="text-[10px] text-slate-400">Más pines = más detalle visual</p>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Mapa base predeterminado
            </label>
            <select
              value={config.mapaTileLayer}
              onChange={(e) => updateField('mapaTileLayer', e.target.value as MapaTileLayer)}
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
            >
              <option value="google">Google Maps (Interactivo)</option>
              <option value="osm">OpenStreetMap (Estándar gratuito)</option>
              <option value="esri_street">Esri World Street Map (Calles)</option>
              <option value="esri_sat">Esri World Imagery (Satélite)</option>
              <option value="topo">OpenTopoMap (Topográfico)</option>
            </select>
            <p className="text-[10px] text-slate-400">Puedes alternar en vivo entre Google Maps y capas gratuitas</p>
          </div>
        </div>
      </section>
    </div>
  );
}
