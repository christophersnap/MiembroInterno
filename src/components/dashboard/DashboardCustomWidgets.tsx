import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Award,
  BookOpen,
  Calendar,
  ClipboardList,
  Compass,
  ExternalLink,
  FileText,
  FolderDown,
  HeartHandshake,
  MapPin,
  PhoneCall,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  AudienceContext,
  DashboardContentItem,
  DashboardSectionConfig,
  isSafeActionUrl,
  matchesAudience,
} from '../../lib/dashboardBuilder';
import DashboardEmergenciasWidget from './DashboardEmergenciasWidget';

interface CustomWidgetProps {
  section: DashboardSectionConfig;
  audienceCtx: AudienceContext;
  previewMode?: boolean;
}

function getGridClass(columns?: 1 | 2 | 3 | 4): string {
  switch (columns) {
    case 1:
      return 'grid-cols-1';
    case 2:
      return 'grid-cols-1 md:grid-cols-2';
    case 4:
      return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
    case 3:
    default:
      return 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3';
  }
}

function getToneClasses(tone?: DashboardSectionConfig['tone']): {
  wrap: string;
  eyebrow: string;
  title: string;
  body: string;
  cta: string;
} {
  switch (tone) {
    case 'pizarra':
      return {
        wrap: 'bg-slate-900 text-white border-slate-800',
        eyebrow: 'text-emerald-400',
        title: 'text-white',
        body: 'text-slate-300',
        cta: 'bg-white text-slate-900 hover:bg-slate-100',
      };
    case 'azul':
      return {
        wrap: 'bg-gradient-to-br from-sky-50 via-white to-blue-50/70 text-slate-900 border-sky-200/80',
        eyebrow: 'text-sky-700',
        title: 'text-slate-900',
        body: 'text-slate-600',
        cta: 'bg-sky-700 text-white hover:bg-sky-800',
      };
    case 'ambar':
      return {
        wrap: 'bg-gradient-to-br from-amber-50/90 via-white to-orange-50/50 text-slate-900 border-amber-200/80',
        eyebrow: 'text-amber-700',
        title: 'text-slate-900',
        body: 'text-slate-600',
        cta: 'bg-amber-600 text-white hover:bg-amber-700',
      };
    case 'esmeralda':
    default:
      return {
        wrap: 'bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-950 text-white border-emerald-800',
        eyebrow: 'text-emerald-300',
        title: 'text-white',
        body: 'text-emerald-100/90',
        cta: 'bg-white text-emerald-950 hover:bg-emerald-50',
      };
  }
}

function renderShortcutIcon(iconName?: string) {
  switch (iconName) {
    case 'user':
      return <User className="w-5 h-5" />;
    case 'phone':
      return <PhoneCall className="w-5 h-5" />;
    case 'folder':
      return <FolderDown className="w-5 h-5" />;
    case 'clipboard':
      return <ClipboardList className="w-5 h-5" />;
    case 'book':
      return <BookOpen className="w-5 h-5" />;
    case 'shield':
      return <ShieldCheck className="w-5 h-5" />;
    case 'calendar':
      return <Calendar className="w-5 h-5" />;
    default:
      return <Compass className="w-5 h-5" />;
  }
}

function ActionLinkWrapper({
  url,
  className,
  style,
  children,
  previewMode,
}: {
  url?: string;
  className: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
  previewMode?: boolean;
}) {
  if (previewMode || !isSafeActionUrl(url)) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }
  const cleanUrl = url!.trim();
  if (cleanUrl.startsWith('/')) {
    return (
      <Link to={cleanUrl} className={className} style={style}>
        {children}
      </Link>
    );
  }
  return (
    <a href={cleanUrl} target="_blank" rel="noopener noreferrer" className={className} style={style}>
      {children}
    </a>
  );
}

export default function DashboardCustomWidgets({
  section,
  audienceCtx,
  previewMode = false,
}: CustomWidgetProps) {
  const visibleItems: DashboardContentItem[] = (section.items || []).filter(
    (item) => item.visible && matchesAudience(item.audience, audienceCtx)
  );

  const tone = getToneClasses(section.tone);
  const cs = section.customStyle;

  const boxStyle: React.CSSProperties = {
    ...(cs?.bgColor ? { backgroundColor: cs.bgColor, backgroundImage: 'none' } : {}),
    ...(cs?.borderColor ? { borderColor: cs.borderColor } : {}),
  };
  const titleStyle: React.CSSProperties | undefined = cs?.titleColor
    ? { color: cs.titleColor }
    : undefined;
  const subtitleStyle: React.CSSProperties | undefined = cs?.subtitleColor
    ? { color: cs.subtitleColor }
    : undefined;
  const bodyStyle: React.CSSProperties | undefined = cs?.bodyColor
    ? { color: cs.bodyColor }
    : undefined;
  const accentBtnStyle: React.CSSProperties | undefined = cs?.accentColor
    ? { backgroundColor: cs.accentColor, color: cs.accentTextColor || '#ffffff' }
    : undefined;
  const accentTextStyle: React.CSSProperties | undefined = cs?.accentColor
    ? { color: cs.accentColor }
    : undefined;
  const innerCardStyle: React.CSSProperties = {
    ...(cs?.innerCardBg ? { backgroundColor: cs.innerCardBg } : {}),
    ...(cs?.borderColor ? { borderColor: cs.borderColor } : {}),
  };
  const innerTitleStyle: React.CSSProperties | undefined = cs?.innerTitleColor
    ? { color: cs.innerTitleColor }
    : undefined;
  const innerValueStyle: React.CSSProperties | undefined = cs?.innerValueColor
    ? { color: cs.innerValueColor }
    : undefined;

  if (section.type === 'estadisticas_emergencias_widget') {
    return <DashboardEmergenciasWidget section={section} previewMode={previewMode} />;
  }

  if (section.type === 'mensaje_institucional') {
    return (
      <section style={boxStyle} className={`rounded-3xl border p-6 sm:p-8 shadow-xs ${tone.wrap}`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            {section.eyebrow && (
              <p style={subtitleStyle || accentTextStyle} className={`text-xs font-semibold tracking-wide ${tone.eyebrow}`}>
                {section.eyebrow}
              </p>
            )}
            <h2 style={titleStyle} className={`text-xl sm:text-2xl font-bold tracking-tight ${tone.title}`}>
              {section.title || 'Mensaje Institucional'}
            </h2>
            {section.body && (
              <p style={bodyStyle} className={`text-sm leading-relaxed whitespace-pre-line ${tone.body}`}>
                {section.body}
              </p>
            )}
          </div>
          {section.ctaLabel && (
            <div className="shrink-0">
              <ActionLinkWrapper
                url={section.ctaUrl}
                previewMode={previewMode}
                style={accentBtnStyle}
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${tone.cta}`}
              >
                <span>{section.ctaLabel}</span>
                <ArrowUpRight className="w-4 h-4" />
              </ActionLinkWrapper>
            </div>
          )}
        </div>
      </section>
    );
  }

  if (section.type === 'accesos_rapidos') {
    if (visibleItems.length === 0 && !previewMode) return null;
    return (
      <section style={boxStyle} className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-7 shadow-xs">
        <div className="mb-5">
          <h2 style={titleStyle} className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
            {section.title || 'Accesos Rápidos'}
          </h2>
          {section.subtitle && (
            <p style={subtitleStyle} className="text-xs text-slate-500 mt-0.5">{section.subtitle}</p>
          )}
        </div>
        {visibleItems.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">
            {cs?.customLabels?.emptyText || 'Sin accesos visibles para el público seleccionado.'}
          </p>
        ) : (
          <div className={`grid gap-3.5 ${getGridClass(section.columns || 4)}`}>
            {visibleItems.map((item) => (
              <ActionLinkWrapper
                key={item.id}
                url={item.url}
                previewMode={previewMode}
                className="group p-4 rounded-2xl border border-slate-200/80 hover:border-emerald-300 bg-slate-50/60 hover:bg-white transition-all flex flex-col justify-between gap-3"
              >
                <div style={innerCardStyle} className="flex flex-col justify-between gap-3 h-full rounded-xl">
                  <div className="flex items-start justify-between gap-2">
                    <div
                      style={accentTextStyle}
                      className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100 flex items-center justify-center shrink-0"
                    >
                      {renderShortcutIcon(item.icon)}
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 transition-colors shrink-0" />
                  </div>
                  <div>
                    <h3 style={innerTitleStyle} className="text-sm font-bold text-slate-900 group-hover:text-emerald-800 transition-colors">
                      {item.title}
                    </h3>
                    {item.description && (
                      <p style={bodyStyle} className="mt-1 text-xs text-slate-500 leading-relaxed line-clamp-2">
                        {item.description}
                      </p>
                    )}
                  </div>
                </div>
              </ActionLinkWrapper>
            ))}
          </div>
        )}
      </section>
    );
  }

  if (section.type === 'mision_vision_valores') {
    if (visibleItems.length === 0 && !previewMode) return null;
    return (
      <section style={boxStyle} className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-7 shadow-xs">
        <div className="flex items-center gap-3 mb-5">
          <div style={accentTextStyle} className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-100 flex items-center justify-center shrink-0">
            <HeartHandshake className="w-5 h-5" />
          </div>
          <div>
            <h2 style={titleStyle} className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              {section.title || 'Nuestra Identidad Institucional'}
            </h2>
            {section.subtitle && (
              <p style={subtitleStyle} className="text-xs text-slate-500">{section.subtitle}</p>
            )}
          </div>
        </div>
        <div className={`grid gap-4 ${getGridClass(section.columns || 3)}`}>
          {visibleItems.map((item) => (
            <div
              key={item.id}
              style={innerCardStyle}
              className="p-5 rounded-2xl bg-slate-50/70 border border-slate-200/70 space-y-2"
            >
              {item.badge && (
                <p style={accentTextStyle} className="text-[11px] font-semibold text-emerald-700">{item.badge}</p>
              )}
              <h3 style={innerTitleStyle} className="text-sm font-bold text-slate-900">{item.title}</h3>
              {item.description && (
                <p style={bodyStyle} className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                  {item.description}
                </p>
              )}
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (section.type === 'telefonos_emergencia') {
    if (visibleItems.length === 0 && !previewMode) return null;
    return (
      <section style={boxStyle} className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-7 shadow-xs">
        <div className="flex items-center gap-3 mb-5">
          <div style={accentTextStyle} className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0">
            <PhoneCall className="w-5 h-5" />
          </div>
          <div>
            <h2 style={titleStyle} className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              {section.title || 'Líneas de Emergencia y Despacho'}
            </h2>
            {section.subtitle && <p style={subtitleStyle} className="text-xs text-slate-500">{section.subtitle}</p>}
          </div>
        </div>
        <div className={`grid gap-4 ${getGridClass(section.columns || 3)}`}>
          {visibleItems.map((item) => (
            <div
              key={item.id}
              style={innerCardStyle}
              className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200/70 flex flex-col justify-between gap-2.5"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span style={innerTitleStyle} className="font-semibold text-slate-700">{item.title}</span>
                  {item.badge && <span style={accentTextStyle} className="text-emerald-700 font-semibold">{item.badge}</span>}
                </div>
                {item.valueText && (
                  <p style={innerValueStyle} className="mt-1.5 text-lg font-bold font-mono text-slate-900 tabular-nums">
                    {item.valueText}
                  </p>
                )}
                {item.description && (
                  <p style={bodyStyle} className="mt-1 text-xs text-slate-500 leading-relaxed">{item.description}</p>
                )}
              </div>
              {item.url && isSafeActionUrl(item.url) && !previewMode && (
                <ActionLinkWrapper
                  url={item.url}
                  previewMode={previewMode}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline pt-1"
                >
                  <span style={accentTextStyle}>{cs?.customLabels?.linkLabel || 'Abrir enlace'}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </ActionLinkWrapper>
              )}
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (section.type === 'proximas_actividades') {
    if (visibleItems.length === 0 && !previewMode) return null;
    return (
      <section style={boxStyle} className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-7 shadow-xs">
        <div className="flex items-center gap-3 mb-5">
          <div style={accentTextStyle} className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <h2 style={titleStyle} className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              {section.title || 'Próximas Actividades de la Comunidad'}
            </h2>
            {section.subtitle && <p style={subtitleStyle} className="text-xs text-slate-500">{section.subtitle}</p>}
          </div>
        </div>
        <div className={`grid gap-4 ${getGridClass(section.columns || 3)}`}>
          {visibleItems.map((item) => (
            <div
              key={item.id}
              style={innerCardStyle}
              className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200/70 space-y-2"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                {item.badge && <span style={accentTextStyle} className="font-semibold text-indigo-700">{item.badge}</span>}
                {item.badge && item.dateText && <span aria-hidden="true">·</span>}
                {item.dateText && <span style={subtitleStyle} className="font-mono tabular-nums">{item.dateText}</span>}
              </div>
              <h3 style={innerTitleStyle} className="text-sm font-bold text-slate-900">{item.title}</h3>
              {item.description && (
                <p style={bodyStyle} className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
              )}
              {item.locationText && (
                <p style={subtitleStyle} className="text-[11px] text-slate-500 flex items-center gap-1 pt-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{item.locationText}</span>
                </p>
              )}
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (section.type === 'reconocimiento_mes') {
    return (
      <section style={boxStyle} className={`rounded-3xl border p-6 sm:p-7 shadow-xs ${tone.wrap}`}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div style={accentTextStyle} className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-600 flex items-center justify-center shrink-0">
            <Award className="w-6 h-6" />
          </div>
          <div className="space-y-1 flex-1">
            {section.eyebrow && (
              <p style={subtitleStyle || accentTextStyle} className={`text-xs font-semibold ${tone.eyebrow}`}>{section.eyebrow}</p>
            )}
            <h2 style={titleStyle} className={`text-lg sm:text-xl font-bold tracking-tight ${tone.title}`}>
              {section.title || 'Reconocimiento Comunitario del Mes'}
            </h2>
            {section.secondaryText && (
              <p style={innerTitleStyle} className="text-xs font-semibold opacity-85">{section.secondaryText}</p>
            )}
            {section.body && (
              <p style={bodyStyle} className={`text-sm leading-relaxed pt-1 whitespace-pre-line ${tone.body}`}>
                {section.body}
              </p>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (section.type === 'reglamento_recursos') {
    if (visibleItems.length === 0 && !previewMode) return null;
    return (
      <section style={boxStyle} className="bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-7 shadow-xs">
        <div className="flex items-center gap-3 mb-5">
          <div style={accentTextStyle} className="w-10 h-10 rounded-2xl bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h2 style={titleStyle} className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              {section.title || 'Recursos y Protocolos Institucionales'}
            </h2>
            {section.subtitle && <p style={subtitleStyle} className="text-xs text-slate-500">{section.subtitle}</p>}
          </div>
        </div>
        <div className={`grid gap-3.5 ${getGridClass(section.columns || 2)}`}>
          {visibleItems.map((item) => (
            <ActionLinkWrapper
              key={item.id}
              url={item.url}
              previewMode={previewMode}
              className="group p-4 rounded-2xl border border-slate-200/80 hover:border-slate-300 bg-slate-50/50 hover:bg-white transition-all flex items-start justify-between gap-3"
            >
              <div style={innerCardStyle} className="space-y-1 flex-1 rounded-xl">
                {item.badge && (
                  <p style={accentTextStyle} className="text-[11px] font-semibold text-emerald-700">{item.badge}</p>
                )}
                <h3 style={innerTitleStyle} className="text-sm font-bold text-slate-900">{item.title}</h3>
                {item.description && (
                  <p style={bodyStyle} className="text-xs text-slate-500 leading-relaxed">{item.description}</p>
                )}
              </div>
              <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-slate-900 shrink-0 mt-1" />
            </ActionLinkWrapper>
          ))}
        </div>
      </section>
    );
  }

  // banner_texto_libre
  return (
    <section style={boxStyle} className={`rounded-3xl border p-6 sm:p-7 shadow-xs ${tone.wrap}`}>
      <div className="space-y-2 max-w-4xl">
        {section.eyebrow && (
          <p style={subtitleStyle || accentTextStyle} className={`text-xs font-semibold ${tone.eyebrow}`}>{section.eyebrow}</p>
        )}
        <h2 style={titleStyle} className={`text-lg sm:text-xl font-bold tracking-tight ${tone.title}`}>
          {section.title || 'Bloque Editorial'}
        </h2>
        {section.body && (
          <p style={bodyStyle} className={`text-sm leading-relaxed whitespace-pre-line ${tone.body}`}>
            {section.body}
          </p>
        )}
        {section.ctaLabel && (
          <div className="pt-2">
            <ActionLinkWrapper
              url={section.ctaUrl}
              previewMode={previewMode}
              style={accentBtnStyle}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${tone.cta}`}
            >
              <span>{section.ctaLabel}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </ActionLinkWrapper>
          </div>
        )}
      </div>
    </section>
  );
}
