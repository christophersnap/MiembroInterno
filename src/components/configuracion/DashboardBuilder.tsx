import React, { useEffect, useState, useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  BarChart3,
  Cake,
  Calendar,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Lock,
  Megaphone,
  Monitor,
  Newspaper,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  Sliders,
  Smartphone,
  Tablet,
  Trash2,
  Type,
  Users,
  Volume2,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { logActivity } from '../../lib/logger';
import {
  AccountTypeKey,
  AudienceContext,
  AudienceMode,
  AudienceRule,
  BUILTIN_ROLE_LABELS,
  createDefaultDashboardBuilderConfig,
  DashboardBuilderConfig,
  DashboardCardColorSet,
  DashboardContentItem,
  DashboardEmergenciaDateRange,
  DashboardEmergenciaMetricMode,
  DashboardEmergenciaWidgetConfig,
  DashboardMapaTileLayer,
  DashboardSectionConfig,
  DEFAULT_AUDIENCE_RULE,
  describeAudienceRule,
  fetchDashboardBuilderConfig,
  formatRoleLabel,
  matchesAudience,
  normalizeEmergenciaWidgetConfig,
  saveDashboardBuilderConfig,
  WIDGET_LIBRARY_TEMPLATES,
} from '../../lib/dashboardBuilder';
import DashboardCustomWidgets from '../dashboard/DashboardCustomWidgets';

interface DashboardBuilderProps {
  onSaved?: (message: string) => void;
}

const DEFAULT_ROLES_LIST = [
  'admin',
  'director',
  'subdirector',
  'coordinador',
  'logistica',
  'secretaria',
  'socorrista',
  'usuario',
];

function AudienceRuleEditor({
  rule,
  availableRoles,
  onChange,
  compact = false,
}: {
  rule: AudienceRule;
  availableRoles: string[];
  onChange: (next: AudienceRule) => void;
  compact?: boolean;
}) {
  const safeRule: AudienceRule = {
    mode: rule?.mode || 'todos',
    accountTypes: Array.isArray(rule?.accountTypes) ? rule.accountTypes : [],
    roles: Array.isArray(rule?.roles) ? rule.roles : [],
  };

  const setMode = (mode: AudienceMode) => {
    onChange({
      ...safeRule,
      mode,
    });
  };

  const toggleAccountType = (type: AccountTypeKey) => {
    const exists = safeRule.accountTypes.includes(type);
    const next = exists
      ? safeRule.accountTypes.filter((t) => t !== type)
      : [...safeRule.accountTypes, type];
    onChange({ ...safeRule, accountTypes: next });
  };

  const toggleRole = (roleKey: string) => {
    const clean = roleKey.toLowerCase();
    const exists = safeRule.roles.includes(clean);
    const next = exists
      ? safeRule.roles.filter((r) => r !== clean)
      : [...safeRule.roles, clean];
    onChange({ ...safeRule, roles: next });
  };

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {/* Selector de modo */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/70">
        {(
          [
            { id: 'todos', label: 'Todos' },
            { id: 'incluir', label: 'Solo a...' },
            { id: 'excluir', label: 'Ocultar a...' },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
              safeRule.mode === m.id
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {safeRule.mode !== 'todos' && (
        <div className="space-y-2.5 pt-1">
          <div>
            <p className="text-[11px] font-semibold text-slate-500 mb-1.5">Por tipo de cuenta</p>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { key: 'sistema', label: 'Usuarios Sistema' },
                  { key: 'socorrista', label: 'Socorristas (Carnet)' },
                ] as const
              ).map((acc) => {
                const active = safeRule.accountTypes.includes(acc.key);
                return (
                  <button
                    key={acc.key}
                    type="button"
                    onClick={() => toggleAccountType(acc.key)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold text-left transition-colors cursor-pointer ${
                      active
                        ? safeRule.mode === 'incluir'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                          : 'bg-rose-50 border-rose-300 text-rose-900'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {acc.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold text-slate-500 mb-1.5">Por rol específico</p>
            <div className="flex flex-wrap gap-1.5">
              {availableRoles.map((r) => {
                const active = safeRule.roles.includes(r);
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => toggleRole(r)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? safeRule.mode === 'incluir'
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-rose-600 border-rose-600 text-white'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {formatRoleLabel(r)}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Regla activa: <strong className="text-slate-700">{describeAudienceRule(safeRule)}</strong>
          </p>
        </div>
      )}
    </div>
  );
}

export default function DashboardBuilder({ onSaved }: DashboardBuilderProps) {
  const [config, setConfig] = useState<DashboardBuilderConfig>(() =>
    createDefaultDashboardBuilderConfig()
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [selectedSectionId, setSelectedSectionId] = useState<string>('sec_hero_header');
  const [leftTab, setLeftTab] = useState<'widgets' | 'layers'>('layers');
  const [inspectorTab, setInspectorTab] = useState<'contenido' | 'audiencia' | 'estilo'>('contenido');
  const [widgetSearch, setWidgetSearch] = useState('');
  const [viewportMode, setViewportMode] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [previewProfile, setPreviewProfile] = useState<string>('todos');
  const [hideExcludedInPreview, setHideExcludedInPreview] = useState(false);
  const [draggedSectionId, setDraggedSectionId] = useState<string | null>(null);
  const [expandedItemAudienceId, setExpandedItemAudienceId] = useState<string | null>(null);
  const [availableRoles, setAvailableRoles] = useState<string[]>(DEFAULT_ROLES_LIST);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [loadedCfg, rolesRes] = await Promise.all([
          fetchDashboardBuilderConfig(),
          supabase.from('role_permissions').select('role'),
        ]);
        if (!active) return;
        setConfig(loadedCfg);
        if (loadedCfg.sections.length > 0) {
          setSelectedSectionId(loadedCfg.sections[0].id);
        }
        if (!rolesRes.error && Array.isArray(rolesRes.data)) {
          const dynamicRoles = rolesRes.data
            .map((r: any) => String(r.role || '').trim().toLowerCase())
            .filter((r) => r && r !== 'pendiente' && r !== 'inactivo');
          const merged = Array.from(new Set([...DEFAULT_ROLES_LIST, ...dynamicRoles]));
          setAvailableRoles(merged);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const selectedSection = useMemo(
    () => config.sections.find((s) => s.id === selectedSectionId) || config.sections[0] || null,
    [config.sections, selectedSectionId]
  );

  const simulatedCtx = useMemo<AudienceContext | null>(() => {
    if (previewProfile === 'todos') return null;
    if (previewProfile === 'acc:socorrista') {
      return { role: 'socorrista', tipoCuenta: 'socorrista', isSuperAdmin: false };
    }
    if (previewProfile === 'acc:sistema') {
      return { role: 'usuario', tipoCuenta: 'sistema', isSuperAdmin: false };
    }
    const isSoc = previewProfile === 'socorrista';
    return {
      role: previewProfile,
      tipoCuenta: isSoc ? 'socorrista' : 'sistema',
      isSuperAdmin: previewProfile === 'admin',
    };
  }, [previewProfile]);

  const effectivePreviewCtx: AudienceContext = simulatedCtx || {
    role: 'admin',
    tipoCuenta: 'sistema',
    isSuperAdmin: true,
  };

  const updateSections = (updater: (prev: DashboardSectionConfig[]) => DashboardSectionConfig[]) => {
    setConfig((prev) => ({
      ...prev,
      sections: updater(prev.sections),
    }));
    setHasChanges(true);
  };

  const updateSelectedSection = (patch: Partial<DashboardSectionConfig>) => {
    if (!selectedSection) return;
    updateSections((prev) =>
      prev.map((s) => (s.id === selectedSection.id ? { ...s, ...patch } : s))
    );
  };

  const handleMoveSection = (sectionId: string, direction: 'up' | 'down') => {
    updateSections((prev) => {
      const idx = prev.findIndex((s) => s.id === sectionId);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
  };

  const handleDropSection = (targetId: string) => {
    if (!draggedSectionId || draggedSectionId === targetId) return;
    updateSections((prev) => {
      const fromIdx = prev.findIndex((s) => s.id === draggedSectionId);
      const toIdx = prev.findIndex((s) => s.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
    setDraggedSectionId(null);
  };

  const handleToggleVisible = (sectionId: string) => {
    updateSections((prev) =>
      prev.map((s) => (s.id === sectionId ? { ...s, visible: !s.visible } : s))
    );
  };

  const handleAddWidget = (templateIdx: number) => {
    const template = WIDGET_LIBRARY_TEMPLATES[templateIdx];
    if (!template) return;
    const newSec = template.createSection();
    updateSections((prev) => {
      const selIdx = prev.findIndex((s) => s.id === selectedSectionId);
      if (selIdx >= 0) {
        const copy = [...prev];
        copy.splice(selIdx + 1, 0, newSec);
        return copy;
      }
      return [...prev, newSec];
    });
    setSelectedSectionId(newSec.id);
    setInspectorTab('contenido');
  };

  const handleDuplicateSection = (sec: DashboardSectionConfig) => {
    if (sec.locked) return;
    const copy: DashboardSectionConfig = {
      ...JSON.parse(JSON.stringify(sec)),
      id: `sec_copy_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      label: `${sec.label} (Copia)`,
      locked: false,
    };
    updateSections((prev) => {
      const idx = prev.findIndex((s) => s.id === sec.id);
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setSelectedSectionId(copy.id);
  };

  const handleDeleteSection = (sectionId: string) => {
    const target = config.sections.find((s) => s.id === sectionId);
    if (!target || target.locked) return;
    updateSections((prev) => prev.filter((s) => s.id !== sectionId));
    if (selectedSectionId === sectionId) {
      const remaining = config.sections.filter((s) => s.id !== sectionId);
      setSelectedSectionId(remaining[0]?.id || '');
    }
  };

  const handleUpdateInnerItem = (itemId: string, patch: Partial<DashboardContentItem>) => {
    if (!selectedSection) return;
    const items = selectedSection.items || [];
    updateSelectedSection({
      items: items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
    });
  };

  const handleMoveInnerItem = (itemId: string, dir: 'up' | 'down') => {
    if (!selectedSection?.items) return;
    const items = [...selectedSection.items];
    const idx = items.findIndex((i) => i.id === itemId);
    const target = dir === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || target < 0 || target >= items.length) return;
    const [moved] = items.splice(idx, 1);
    items.splice(target, 0, moved);
    updateSelectedSection({ items });
  };

  const handleAddInnerItem = () => {
    if (!selectedSection) return;
    const newItem: DashboardContentItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: 'Nuevo elemento',
      description: 'Descripción breve del elemento para la comunidad institucional.',
      badge: 'Nuevo',
      url: selectedSection.type === 'accesos_rapidos' || selectedSection.type === 'reglamento_recursos' ? '/archivos' : undefined,
      valueText: selectedSection.type === 'telefonos_emergencia' ? '2284-5792' : undefined,
      dateText: selectedSection.type === 'proximas_actividades' ? 'Próximamente' : undefined,
      locationText: selectedSection.type === 'proximas_actividades' ? 'Base Central' : undefined,
      visible: true,
      audience: { ...DEFAULT_AUDIENCE_RULE },
    };
    updateSelectedSection({
      items: [...(selectedSection.items || []), newItem],
    });
  };

  const handleDeleteInnerItem = (itemId: string) => {
    if (!selectedSection?.items || selectedSection.locked) return;
    updateSelectedSection({
      items: selectedSection.items.filter((i) => i.id !== itemId),
    });
  };

  const handleResetDefault = () => {
    if (!window.confirm('¿Restaurar el orden, textos y visibilidad predeterminada del Dashboard?')) {
      return;
    }
    const defaults = createDefaultDashboardBuilderConfig();
    setConfig(defaults);
    setSelectedSectionId(defaults.sections[0].id);
    setHasChanges(true);
    setStatusMsg({
      type: 'success',
      text: 'Diseño restaurado al esquema institucional base. Haz clic en "Guardar cambios" para publicarlo.',
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await saveDashboardBuilderConfig(config);
      if (!res.ok) {
        throw new Error(res.error || 'No se pudo guardar el diseño del Dashboard.');
      }
      await logActivity('Actualizó el diseño del Dashboard Builder', 'Configuración', 'dashboard_builder', {
        secciones: config.sections.length,
        visibles: config.sections.filter((s) => s.visible).length,
      });
      setHasChanges(false);
      const okText = 'Diseño y reglas de audiencia del Dashboard guardados y publicados.';
      setStatusMsg({ type: 'success', text: okText });
      onSaved?.(okText);
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err?.message || 'Error al guardar la configuración del Dashboard.',
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredTemplates = useMemo(() => {
    const q = widgetSearch.trim().toLowerCase();
    if (!q) return WIDGET_LIBRARY_TEMPLATES;
    return WIDGET_LIBRARY_TEMPLATES.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.shortDesc.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
    );
  }, [widgetSearch]);

  const canvasWidthClass =
    viewportMode === 'mobile'
      ? 'max-w-[390px] mx-auto'
      : viewportMode === 'tablet'
      ? 'max-w-[768px] mx-auto'
      : 'w-full';

  const renderBuiltInCanvasPreview = (section: DashboardSectionConfig) => {
    const visibleItems = (section.items || []).filter(
      (it) => it.visible && (!simulatedCtx || matchesAudience(it.audience, simulatedCtx))
    );

    switch (section.type) {
      case 'hero_header':
        return (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold text-emerald-700">
                  {section.eyebrow || 'Cruz Verde Salvadoreña'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{section.subtitle || 'Centro de Operaciones y Estadísticas'}</span>
              </div>
              <h3 className="mt-1 text-xl font-black text-slate-900 tracking-tight">
                {section.title || 'Dashboard Institucional'}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              {visibleItems.some((i) => i.key === 'online_counter') && (
                <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                  En línea en vivo
                </span>
              )}
              {visibleItems.some((i) => i.key === 'official_date') && (
                <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-medium">
                  Fecha oficial SV
                </span>
              )}
            </div>
          </div>
        );

      case 'banner_noticias':
        return (
          <div className="rounded-2xl bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 text-white p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center">
                <Newspaper className="w-5 h-5 text-emerald-300" />
              </div>
              <div>
                <p className="text-xs font-semibold text-emerald-300">Módulo dinámico de Noticias</p>
                <p className="text-sm font-bold">
                  {section.title || 'Banner Slide de Noticias Institucionales'}
                </p>
              </div>
            </div>
            <span className="text-[11px] text-slate-300">Gestionado desde Noticias</span>
          </div>
        );

      case 'countdown_eventos':
        return (
          <div className="rounded-2xl bg-white border border-slate-200/80 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {section.title || 'Cuenta Regresiva de Eventos'}
                </p>
                <p className="text-xs text-slate-500">Muestra conteos activos de jornadas o eventos</p>
              </div>
            </div>
          </div>
        );

      case 'anuncios_box':
        return (
          <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/80 p-4 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-emerald-800">
                {section.eyebrow || 'Aviso Oficial'}
              </p>
              <p className="text-sm font-bold text-slate-900">Cuadro de Anuncios Institucionales</p>
              <p className="text-xs text-slate-600">
                Publicaciones vigentes del módulo de Anuncios con adjuntos y enlaces
              </p>
            </div>
          </div>
        );

      case 'ticker_noticias':
        return (
          <div className="rounded-xl bg-slate-950 text-white px-4 py-2.5 flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 text-[11px] font-bold shrink-0">
              <Volume2 className="w-3.5 h-3.5" />
              {section.title || 'NOTICIAS CVS:'}
            </span>
            <span className="text-xs text-slate-300 truncate">
              Cintillo rotativo de comunicados y avisos institucionales...
            </span>
          </div>
        );

      case 'kpi_widgets':
        return (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3">
            {(section.title || section.subtitle) && (
              <div>
                {section.title && <h4 className="text-sm font-bold text-slate-900">{section.title}</h4>}
                {section.subtitle && <p className="text-xs text-slate-500">{section.subtitle}</p>}
              </div>
            )}
            <div
              className={`grid gap-2.5 ${
                section.columns === 2
                  ? 'grid-cols-2'
                  : section.columns === 4
                  ? 'grid-cols-2 lg:grid-cols-4'
                  : 'grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {visibleItems.map((it) => (
                <div
                  key={it.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/70"
                >
                  <p className="text-[11px] font-semibold text-slate-500 truncate">{it.title}</p>
                  <p className="mt-1 text-lg font-black text-slate-900 font-mono tabular-nums">124</p>
                  <p className="text-[10px] text-slate-400 truncate">{it.subtitle}</p>
                </div>
              ))}
              {visibleItems.length === 0 && (
                <p className="col-span-full text-xs text-slate-400 text-center py-4">
                  Ninguna tarjeta KPI visible para este público.
                </p>
              )}
            </div>
          </div>
        );

      case 'junta_directiva':
        return (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">
                {section.title || 'Junta Directiva Nacional (JDN)'}
              </p>
              <p className="text-xs text-slate-500">
                Galería oficial de autoridades nacionales vigentes
              </p>
            </div>
          </div>
        );

      case 'graficas':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleItems.map((it) => (
              <div
                key={it.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-3"
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">{it.title}</p>
                  <p className="text-xs text-slate-500 truncate">{it.subtitle}</p>
                </div>
              </div>
            ))}
            {visibleItems.length === 0 && (
              <div className="col-span-full bg-white rounded-2xl border border-slate-200/80 p-4 text-center text-xs text-slate-400">
                Ninguna gráfica visible para este público.
              </div>
            )}
          </div>
        );

      case 'cumple_aniversarios':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleItems.map((it) => (
              <div
                key={it.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-3"
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    it.key === 'aniversarios'
                      ? 'bg-sky-50 text-sky-600'
                      : 'bg-pink-50 text-pink-600'
                  }`}
                >
                  {it.key === 'aniversarios' ? (
                    <Calendar className="w-4 h-4" />
                  ) : (
                    <Cake className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {it.title.replace('{mes}', 'Mes Actual')}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    {it.subtitle || 'Solo elementos activos'}
                  </p>
                </div>
              </div>
            ))}
          </div>
        );

      case 'meritos':
        return (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <Award className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {section.title || 'Méritos y Condecoraciones Institucionales'}
                </p>
                <p className="text-xs text-slate-500">
                  {section.subtitle || 'Reconocimientos al valor y trayectoria del personal'}
                </p>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold shrink-0">
              {section.ctaLabel || 'Ver todos los méritos'}
            </span>
          </div>
        );

      default:
        return (
          <DashboardCustomWidgets
            section={section}
            audienceCtx={effectivePreviewCtx}
            previewMode
          />
        );
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-xs text-slate-500">
        Cargando constructor visual del Dashboard...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* BARRA SUPERIOR TIPO ELEMENTOR STUDIO */}
      <div className="bg-slate-950 text-white rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 border border-slate-800 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-400 flex items-center justify-center shrink-0">
            <LayoutTemplate className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold tracking-tight truncate">
                Dashboard Builder Institucional
              </h2>
              {hasChanges && (
                <span className="text-[11px] font-semibold text-amber-300 whitespace-nowrap">
                  · Cambios sin guardar
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              Ordena bloques, personaliza textos, agrega módulos comunitarios y controla visibilidad por público
            </p>
          </div>
        </div>

        {/* Controles centrales: Viewport + Simulador de Audiencia */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-xl bg-white/5 border border-white/10">
            {(
              [
                { id: 'desktop', icon: Monitor, title: 'Escritorio' },
                { id: 'tablet', icon: Tablet, title: 'Tablet' },
                { id: 'mobile', icon: Smartphone, title: 'Móvil' },
              ] as const
            ).map((vp) => (
              <button
                key={vp.id}
                type="button"
                onClick={() => setViewportMode(vp.id)}
                title={vp.title}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewportMode === vp.id
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <vp.icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-xl px-2.5 py-1.5">
            <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-[11px] text-slate-400 hidden sm:inline">Ver como:</span>
            <select
              value={previewProfile}
              onChange={(e) => setPreviewProfile(e.target.value)}
              className="bg-transparent text-xs font-semibold text-white outline-none cursor-pointer"
            >
              <option value="todos" className="text-slate-900">
                Editor completo (Todos)
              </option>
              <option value="acc:socorrista" className="text-slate-900">
                Socorristas (Carnet)
              </option>
              <option value="acc:sistema" className="text-slate-900">
                Usuarios del Sistema
              </option>
              {availableRoles.map((r) => (
                <option key={r} value={r} className="text-slate-900">
                  Rol: {formatRoleLabel(r)}
                </option>
              ))}
            </select>
          </div>

          {previewProfile !== 'todos' && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer px-2">
              <input
                type="checkbox"
                checked={hideExcludedInPreview}
                onChange={(e) => setHideExcludedInPreview(e.target.checked)}
                className="rounded border-slate-600 text-emerald-500"
              />
              <span>Ocultar excluidos</span>
            </label>
          )}
        </div>

        {/* Botones de guardado */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefault}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Guardando...' : 'Publicar Dashboard'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            statusMsg.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-xs opacity-60 hover:opacity-100 cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* ESPACIO DE TRABAJO 3 COLUMNAS ESTILO ELEMENTOR PRO */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* PANEL IZQUIERDO: WIDGETS Y NAVEGADOR DE CAPAS */}
        <aside className="xl:col-span-3 bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
          <div className="grid grid-cols-2 border-b border-slate-100 bg-slate-50/70">
            <button
              type="button"
              onClick={() => setLeftTab('layers')}
              className={`py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                leftTab === 'layers'
                  ? 'border-emerald-600 text-emerald-800 bg-white'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Secciones ({config.sections.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('widgets')}
              className={`py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                leftTab === 'widgets'
                  ? 'border-emerald-600 text-emerald-800 bg-white'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>+ Widgets</span>
            </button>
          </div>

          {leftTab === 'layers' ? (
            <div className="p-2.5 space-y-1.5 max-h-[720px] overflow-y-auto custom-scrollbar">
              <div className="flex items-center justify-between px-1.5 pb-1">
                <span className="text-[11px] font-semibold text-slate-400">
                  Arrastra o usa flechas para ordenar
                </span>
                <button
                  type="button"
                  onClick={() => setLeftTab('widgets')}
                  className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  + Agregar
                </button>
              </div>
              {config.sections.map((sec, idx) => {
                const isSelected = sec.id === selectedSection?.id;
                const isRestricted = sec.audience?.mode !== 'todos';
                return (
                  <div
                    key={sec.id}
                    draggable
                    onDragStart={() => setDraggedSectionId(sec.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDropSection(sec.id)}
                    onClick={() => setSelectedSectionId(sec.id)}
                    className={`group flex items-center gap-2 p-2 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50/80 border-emerald-400 text-slate-900'
                        : 'bg-white border-slate-200/70 hover:bg-slate-50 text-slate-700'
                    } ${!sec.visible ? 'opacity-55' : ''}`}
                  >
                    <GripVertical className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-500 shrink-0 cursor-grab" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold truncate">{sec.label}</p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {isRestricted ? describeAudienceRule(sec.audience) : 'Visible a todos'}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveSection(sec.id, 'up');
                        }}
                        className="p-1 rounded hover:bg-slate-200/70 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                        title="Subir sección"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === config.sections.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveSection(sec.id, 'down');
                        }}
                        className="p-1 rounded hover:bg-slate-200/70 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                        title="Bajar sección"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleVisible(sec.id);
                        }}
                        className="p-1 rounded hover:bg-slate-200/70 text-slate-500 hover:text-slate-900 cursor-pointer"
                        title={sec.visible ? 'Ocultar sección' : 'Mostrar sección'}
                      >
                        {sec.visible ? (
                          <Eye className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-3 space-y-3 max-h-[720px] overflow-y-auto custom-scrollbar">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={widgetSearch}
                  onChange={(e) => setWidgetSearch(e.target.value)}
                  placeholder="Buscar bloque comunitario..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-100 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-emerald-500/20 border border-transparent focus:border-slate-300"
                />
              </div>

              <div className="space-y-2">
                {filteredTemplates.map((tpl) => {
                  const tplKey = tpl.id || `${tpl.type}:${tpl.name}`;
                  const originalIdx = WIDGET_LIBRARY_TEMPLATES.findIndex(
                    (w) => (w.id || `${w.type}:${w.name}`) === tplKey
                  );
                  return (
                    <div
                      key={tplKey}
                      className="p-3 rounded-xl border border-slate-200/80 hover:border-emerald-300 bg-slate-50/50 hover:bg-white transition-all space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-slate-900">{tpl.name}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                            {tpl.shortDesc}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddWidget(originalIdx)}
                        className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-emerald-700 text-white text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Insertar en Dashboard</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </aside>

        {/* LIENZO CENTRAL INTERACTIVO (CANVAS VISUAL) */}
        <main className="xl:col-span-6 bg-slate-100/90 rounded-2xl border border-slate-200/80 p-4 min-h-[680px] max-h-[780px] overflow-y-auto custom-scrollbar">
          <div className={`space-y-3 transition-all duration-200 ${canvasWidthClass}`}>
            {config.sections.map((sec, idx) => {
              const isSelected = sec.id === selectedSection?.id;
              const audienceAllowed = !simulatedCtx || matchesAudience(sec.audience, simulatedCtx);
              const effectivelyVisible = sec.visible && audienceAllowed;

              if (hideExcludedInPreview && !effectivelyVisible) {
                return null;
              }

              return (
                <div
                  key={sec.id}
                  draggable
                  onDragStart={() => setDraggedSectionId(sec.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropSection(sec.id)}
                  onClick={() => setSelectedSectionId(sec.id)}
                  className={`relative rounded-2xl transition-all cursor-pointer ${
                    isSelected
                      ? 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-slate-100'
                      : 'hover:ring-1 hover:ring-slate-300'
                  } ${!effectivelyVisible ? 'opacity-45' : ''}`}
                >
                  {/* Barra flotante superior tipo Elementor en bloque seleccionado */}
                  <div
                    className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-t-xl text-[11px] font-semibold ${
                      isSelected
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white/90 border-b border-slate-200/70 text-slate-600'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 opacity-70 shrink-0 cursor-grab" />
                      <span className="truncate">{sec.label}</span>
                      {!sec.visible && (
                        <span className="text-[10px] opacity-85">· Oculto manualmente</span>
                      )}
                      {sec.visible && !audienceAllowed && (
                        <span className="text-[10px] opacity-90">
                          · Restringido para esta vista
                        </span>
                      )}
                      {sec.audience.mode !== 'todos' && audienceAllowed && (
                        <span className="text-[10px] opacity-85 truncate hidden sm:inline">
                          · {describeAudienceRule(sec.audience)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveSection(sec.id, 'up');
                        }}
                        className="p-1 rounded hover:bg-black/15 disabled:opacity-30 cursor-pointer"
                        title="Subir"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === config.sections.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveSection(sec.id, 'down');
                        }}
                        className="p-1 rounded hover:bg-black/15 disabled:opacity-30 cursor-pointer"
                        title="Bajar"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleVisible(sec.id);
                        }}
                        className="p-1 rounded hover:bg-black/15 cursor-pointer"
                        title={sec.visible ? 'Ocultar' : 'Mostrar'}
                      >
                        {sec.visible ? (
                          <Eye className="w-3 h-3" />
                        ) : (
                          <EyeOff className="w-3 h-3" />
                        )}
                      </button>
                      {!sec.locked && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDuplicateSection(sec);
                            }}
                            className="p-1 rounded hover:bg-black/15 cursor-pointer"
                            title="Duplicar bloque"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteSection(sec.id);
                            }}
                            className="p-1 rounded hover:bg-rose-600 hover:text-white cursor-pointer"
                            title="Eliminar bloque"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Vista previa del contenido del bloque */}
                  <div className="p-2.5 bg-slate-50/70 rounded-b-2xl">
                    {renderBuiltInCanvasPreview(sec)}
                  </div>
                </div>
              );
            })}

            {/* Botón rápido de agregar sección al final del lienzo */}
            <button
              type="button"
              onClick={() => setLeftTab('widgets')}
              className="w-full py-5 rounded-2xl border-2 border-dashed border-slate-300 hover:border-emerald-500 hover:bg-emerald-50/40 text-slate-500 hover:text-emerald-800 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Agregar nuevo bloque institucional o comunitario</span>
            </button>
          </div>
        </main>

        {/* PANEL DERECHO: INSPECTOR DE PROPIEDADES ESTILO ELEMENTOR */}
        <aside className="xl:col-span-3 bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
          {!selectedSection ? (
            <div className="p-6 text-center text-xs text-slate-400">
              Selecciona una sección en el lienzo para editar sus textos, visibilidad y audiencia.
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70">
                <p className="text-[11px] font-semibold text-emerald-700">Editando sección</p>
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  {selectedSection.label}
                </h3>
              </div>

              {/* 3 pestañas del Inspector */}
              <div className="grid grid-cols-3 border-b border-slate-100 bg-slate-50/40">
                {(
                  [
                    { id: 'contenido', label: 'Contenido', icon: Type },
                    { id: 'audiencia', label: 'Audiencia', icon: Shield },
                    { id: 'estilo', label: 'Estilo', icon: Palette },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setInspectorTab(tab.id)}
                    className={`py-2.5 px-2 text-[11px] font-bold flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
                      inspectorTab === tab.id
                        ? 'border-emerald-600 text-emerald-800 bg-white'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <tab.icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>

              <div className="p-4 space-y-4 max-h-[660px] overflow-y-auto custom-scrollbar text-xs">
                {/* TAB 1: CONTENIDO */}
                {inspectorTab === 'contenido' && (
                  <>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Nombre en el constructor
                      </label>
                      <input
                        type="text"
                        value={selectedSection.label}
                        onChange={(e) => updateSelectedSection({ label: e.target.value })}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                      />
                    </div>

                    {(selectedSection.eyebrow !== undefined ||
                      ['hero_header', 'anuncios_box', 'meritos', 'mensaje_institucional', 'reconocimiento_mes', 'banner_texto_libre'].includes(
                        selectedSection.type
                      )) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          Antetítulo / Etiqueta superior
                        </label>
                        <input
                          type="text"
                          value={selectedSection.eyebrow || ''}
                          onChange={(e) => updateSelectedSection({ eyebrow: e.target.value })}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Título visible en Dashboard
                      </label>
                      <input
                        type="text"
                        value={selectedSection.title || ''}
                        onChange={(e) => updateSelectedSection({ title: e.target.value })}
                        placeholder="Dejar vacío para título predeterminado"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                      />
                    </div>

                    {(selectedSection.subtitle !== undefined ||
                      ['hero_header', 'kpi_widgets', 'meritos', 'accesos_rapidos', 'mision_vision_valores', 'telefonos_emergencia', 'proximas_actividades', 'reglamento_recursos', 'estadisticas_emergencias_widget'].includes(
                        selectedSection.type
                      )) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          Subtítulo / Descripción corta
                        </label>
                        <input
                          type="text"
                          value={selectedSection.subtitle || ''}
                          onChange={(e) => updateSelectedSection({ subtitle: e.target.value })}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                        />
                      </div>
                    )}

                    {selectedSection.type === 'estadisticas_emergencias_widget' && (() => {
                      const eCfg = normalizeEmergenciaWidgetConfig(selectedSection.emergenciaConfig);
                      const patchEmerg = (patch: Partial<DashboardEmergenciaWidgetConfig>) => {
                        updateSelectedSection({
                          emergenciaConfig: { ...eCfg, ...patch },
                        });
                      };
                      return (
                        <div className="pt-3 border-t border-slate-200/80 space-y-3">
                          <p className="text-[11px] font-bold text-slate-800">
                            Configuración de Estadísticas en Vivo
                          </p>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                              Indicador / Vista del cuadro
                            </label>
                            <select
                              value={eCfg.metricMode}
                              onChange={(e) =>
                                patchEmerg({
                                  metricMode: e.target.value as DashboardEmergenciaMetricMode,
                                })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                            >
                              <option value="resumen_general">Resumen general (KPIs)</option>
                              <option value="accidentes_transito">Accidentes de tránsito</option>
                              <option value="por_seccional">Ranking por seccional</option>
                              <option value="por_tipo">Ranking por tipo de emergencia</option>
                              <option value="por_departamento">Ranking por departamento</option>
                              <option value="fallecidos_rescates">Rescates, incendios y fallecidos</option>
                              <option value="mapa_en_vivo">Mapa en vivo (El Salvador + Nuevos)</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                              Rango de fechas
                            </label>
                            <select
                              value={eCfg.dateRangeMode}
                              onChange={(e) =>
                                patchEmerg({
                                  dateRangeMode: e.target.value as DashboardEmergenciaDateRange,
                                })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                            >
                              <option value="hoy">Hoy</option>
                              <option value="ultimos_7d">Últimos 7 días</option>
                              <option value="ultimos_30d">Últimos 30 días</option>
                              <option value="este_mes">Este mes</option>
                              <option value="mes_anterior">Mes anterior</option>
                              <option value="este_anio">Este año</option>
                              <option value="ultimos_n_dias">Últimos N días (específico)</option>
                              <option value="rango_fechas">Rango exacto de fechas</option>
                              <option value="todo">Todo el histórico</option>
                            </select>
                          </div>

                          {eCfg.dateRangeMode === 'ultimos_n_dias' && (
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                                Cantidad de días (1 a 365)
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={365}
                                value={eCfg.customDays ?? 7}
                                onChange={(e) =>
                                  patchEmerg({
                                    customDays: Math.max(1, Math.min(365, Number(e.target.value) || 7)),
                                  })
                                }
                                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-emerald-600 tabular-nums"
                              />
                            </div>
                          )}

                          {eCfg.dateRangeMode === 'rango_fechas' && (
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                                  Desde
                                </label>
                                <input
                                  type="date"
                                  value={eCfg.fechaInicio || ''}
                                  onChange={(e) => patchEmerg({ fechaInicio: e.target.value })}
                                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                                  Hasta
                                </label>
                                <input
                                  type="date"
                                  value={eCfg.fechaFin || ''}
                                  onChange={(e) => patchEmerg({ fechaFin: e.target.value })}
                                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                                />
                              </div>
                            </div>
                          )}

                          {['por_seccional', 'por_tipo', 'por_departamento'].includes(eCfg.metricMode) && (
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                                Elementos en el ranking (3 a 12)
                              </label>
                              <input
                                type="number"
                                min={3}
                                max={12}
                                value={eCfg.topLimit ?? 5}
                                onChange={(e) =>
                                  patchEmerg({
                                    topLimit: Math.max(3, Math.min(12, Number(e.target.value) || 5)),
                                  })
                                }
                                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-emerald-600 tabular-nums"
                              />
                            </div>
                          )}

                          {eCfg.metricMode === 'mapa_en_vivo' && (
                            <div className="pt-2 border-t border-slate-100 space-y-2.5">
                              <p className="text-[11px] font-semibold text-slate-700">
                                Ajustes del Mapa (sin API key requerida)
                              </p>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                    Recientes (horas)
                                  </label>
                                  <input
                                    type="number"
                                    min={1}
                                    max={720}
                                    placeholder="Global"
                                    value={eCfg.mapRecentHours ?? ''}
                                    onChange={(e) => {
                                      const raw = e.target.value.trim();
                                      patchEmerg({
                                        mapRecentHours:
                                          raw === ''
                                            ? undefined
                                            : Math.max(1, Math.min(720, Number(raw) || 24)),
                                      });
                                    }}
                                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600 tabular-nums"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                    Máx. en lista
                                  </label>
                                  <input
                                    type="number"
                                    min={10}
                                    max={1000}
                                    placeholder="Global"
                                    value={eCfg.mapRecentMaxCount ?? ''}
                                    onChange={(e) => {
                                      const raw = e.target.value.trim();
                                      patchEmerg({
                                        mapRecentMaxCount:
                                          raw === ''
                                            ? undefined
                                            : Math.max(10, Math.min(1000, Number(raw) || 150)),
                                      });
                                    }}
                                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600 tabular-nums"
                                  />
                                </div>
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                  Máx. pines visibles en mapa (50 a 2500)
                                </label>
                                <input
                                  type="number"
                                  min={50}
                                  max={2500}
                                  placeholder="Global"
                                  value={eCfg.mapMaxMarkers ?? ''}
                                  onChange={(e) => {
                                    const raw = e.target.value.trim();
                                    patchEmerg({
                                      mapMaxMarkers:
                                        raw === ''
                                          ? undefined
                                          : Math.max(50, Math.min(2500, Number(raw) || 450)),
                                    });
                                  }}
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600 tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                                  Mapa base gratuito
                                </label>
                                <select
                                  value={eCfg.mapTileLayer || ''}
                                  onChange={(e) =>
                                    patchEmerg({
                                      mapTileLayer: e.target.value
                                        ? (e.target.value as DashboardMapaTileLayer)
                                        : undefined,
                                    })
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                                >
                                  <option value="">Usar predeterminado de Estadísticas</option>
                                  <option value="google">Google Maps (Interactivo)</option>
                                  <option value="osm">OpenStreetMap (Calles — Gratis)</option>
                                  <option value="esri_street">Esri Calles (Gratis)</option>
                                  <option value="esri_sat">Esri Satélite (Gratis)</option>
                                  <option value="topo">OpenTopoMap (Relieve — Gratis)</option>
                                </select>
                              </div>
                              <p className="text-[10px] text-slate-400">
                                Deja los campos numéricos vacíos para heredar los ajustes globales de Estadísticas → Configuración de Reporte.
                              </p>
                            </div>
                          )}

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                              Frecuencia de actualización automática
                            </label>
                            <select
                              value={eCfg.refreshIntervalSec}
                              onChange={(e) =>
                                patchEmerg({ refreshIntervalSec: Number(e.target.value) })
                              }
                              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                            >
                              <option value={0}>Solo manual</option>
                              <option value={60}>Cada 1 minuto</option>
                              <option value={300}>Cada 5 minutos</option>
                              <option value={900}>Cada 15 minutos</option>
                              <option value={1800}>Cada 30 minutos</option>
                              <option value={3600}>Cada 1 hora</option>
                            </select>
                          </div>

                          <div className="pt-2 border-t border-slate-100 space-y-2">
                            <p className="text-[11px] font-semibold text-slate-600">
                              Filtros opcionales del cuadro
                            </p>
                            <input
                              type="text"
                              value={eCfg.filterSeccional || ''}
                              onChange={(e) => patchEmerg({ filterSeccional: e.target.value })}
                              placeholder="Filtrar seccional (ej. Soyapango)"
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                            />
                            <input
                              type="text"
                              value={eCfg.filterDepartamento || ''}
                              onChange={(e) => patchEmerg({ filterDepartamento: e.target.value })}
                              placeholder="Filtrar departamento (ej. San Salvador)"
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                            />
                            <input
                              type="text"
                              value={eCfg.filterCategoria || ''}
                              onChange={(e) => patchEmerg({ filterCategoria: e.target.value })}
                              placeholder="Filtrar categoría (ej. Tránsito)"
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                            />
                            <input
                              type="text"
                              value={eCfg.filterTipo || ''}
                              onChange={(e) => patchEmerg({ filterTipo: e.target.value })}
                              placeholder="Filtrar tipo de caso específico"
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                            />
                          </div>

                          <div className="space-y-1.5 pt-1">
                            <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={eCfg.showLastUpdated !== false}
                                onChange={(e) =>
                                  patchEmerg({ showLastUpdated: e.target.checked })
                                }
                                className="rounded border-slate-300 text-emerald-700"
                              />
                              <span>Mostrar hora de actualización y base analizada</span>
                            </label>
                            <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={eCfg.showLinkToModule !== false}
                                onChange={(e) =>
                                  patchEmerg({ showLinkToModule: e.target.checked })
                                }
                                className="rounded border-slate-300 text-emerald-700"
                              />
                              <span>Mostrar enlace «Ver módulo»</span>
                            </label>
                          </div>
                        </div>
                      );
                    })()}

                    {selectedSection.type === 'reconocimiento_mes' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          Nombre del destacado / Seccional
                        </label>
                        <input
                          type="text"
                          value={selectedSection.secondaryText || ''}
                          onChange={(e) =>
                            updateSelectedSection({ secondaryText: e.target.value })
                          }
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                        />
                      </div>
                    )}

                    {['mensaje_institucional', 'reconocimiento_mes', 'banner_texto_libre'].includes(
                      selectedSection.type
                    ) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                          Texto / Cuerpo del mensaje
                        </label>
                        <textarea
                          rows={4}
                          value={selectedSection.body || ''}
                          onChange={(e) => updateSelectedSection({ body: e.target.value })}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                        />
                      </div>
                    )}

                    {['mensaje_institucional', 'banner_texto_libre', 'meritos'].includes(
                      selectedSection.type
                    ) && (
                      <div className="grid grid-cols-1 gap-2.5 pt-1 border-t border-slate-100">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                            Texto del botón (opcional)
                          </label>
                          <input
                            type="text"
                            value={selectedSection.ctaLabel || ''}
                            onChange={(e) => updateSelectedSection({ ctaLabel: e.target.value })}
                            placeholder="Ej. Ver más"
                            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                            Ruta interna o enlace URL
                          </label>
                          <input
                            type="text"
                            value={selectedSection.ctaUrl || ''}
                            onChange={(e) => updateSelectedSection({ ctaUrl: e.target.value })}
                            placeholder="/mi-perfil o https://..."
                            className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                          />
                        </div>
                      </div>
                    )}

                    {/* Elementos internos de la sección */}
                    {Array.isArray(selectedSection.items) && (
                      <div className="pt-3 border-t border-slate-200/80 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-700">
                            Contenido interno ({selectedSection.items.length})
                          </span>
                          {!selectedSection.locked && (
                            <button
                              type="button"
                              onClick={handleAddInnerItem}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Agregar ítem</span>
                            </button>
                          )}
                        </div>

                        {selectedSection.items.map((item, iIdx) => (
                          <div
                            key={item.id}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[11px] font-bold text-slate-700 truncate">
                                #{iIdx + 1} · {item.title || 'Elemento'}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={iIdx === 0}
                                  onClick={() => handleMoveInnerItem(item.id, 'up')}
                                  className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={iIdx === (selectedSection.items?.length || 1) - 1}
                                  onClick={() => handleMoveInnerItem(item.id, 'down')}
                                  className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateInnerItem(item.id, { visible: !item.visible })
                                  }
                                  className="p-1 rounded hover:bg-slate-200 cursor-pointer"
                                  title={item.visible ? 'Ocultar elemento' : 'Mostrar elemento'}
                                >
                                  {item.visible ? (
                                    <Eye className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                                  )}
                                </button>
                                {!selectedSection.locked && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteInnerItem(item.id)}
                                    className="p-1 rounded hover:bg-rose-100 text-rose-600 cursor-pointer"
                                    title="Eliminar elemento"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <input
                              type="text"
                              value={item.title}
                              onChange={(e) =>
                                handleUpdateInnerItem(item.id, { title: e.target.value })
                              }
                              placeholder="Título"
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                            />

                            {(item.subtitle !== undefined ||
                              ['kpi_widgets', 'graficas', 'cumple_aniversarios'].includes(
                                selectedSection.type
                              )) && (
                              <input
                                type="text"
                                value={item.subtitle || ''}
                                onChange={(e) =>
                                  handleUpdateInnerItem(item.id, { subtitle: e.target.value })
                                }
                                placeholder="Subtítulo"
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                              />
                            )}

                            {['telefonos_emergencia'].includes(selectedSection.type) && (
                              <input
                                type="text"
                                value={item.valueText || ''}
                                onChange={(e) =>
                                  handleUpdateInnerItem(item.id, { valueText: e.target.value })
                                }
                                placeholder="Teléfono o canal (ej. 2284-5792)"
                                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                              />
                            )}

                            {['proximas_actividades'].includes(selectedSection.type) && (
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="text"
                                  value={item.dateText || ''}
                                  onChange={(e) =>
                                    handleUpdateInnerItem(item.id, { dateText: e.target.value })
                                  }
                                  placeholder="Fecha / Hora"
                                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none"
                                />
                                <input
                                  type="text"
                                  value={item.locationText || ''}
                                  onChange={(e) =>
                                    handleUpdateInnerItem(item.id, {
                                      locationText: e.target.value,
                                    })
                                  }
                                  placeholder="Lugar"
                                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none"
                                />
                              </div>
                            )}

                            {!selectedSection.locked && (
                              <>
                                <textarea
                                  rows={2}
                                  value={item.description || ''}
                                  onChange={(e) =>
                                    handleUpdateInnerItem(item.id, {
                                      description: e.target.value,
                                    })
                                  }
                                  placeholder="Descripción"
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                                />
                                <div className="grid grid-cols-2 gap-1.5">
                                  <input
                                    type="text"
                                    value={item.badge || ''}
                                    onChange={(e) =>
                                      handleUpdateInnerItem(item.id, { badge: e.target.value })
                                    }
                                    placeholder="Etiqueta (opcional)"
                                    className="w-full px-2 py-1 text-[11px] bg-white border border-slate-300 rounded-lg outline-none"
                                  />
                                  <input
                                    type="text"
                                    value={item.url || ''}
                                    onChange={(e) =>
                                      handleUpdateInnerItem(item.id, { url: e.target.value })
                                    }
                                    placeholder="URL (/ruta o https://)"
                                    className="w-full px-2 py-1 text-[11px] font-mono bg-white border border-slate-300 rounded-lg outline-none"
                                  />
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {/* TAB 2: AUDIENCIA (SECCIÓN + CADA ELEMENTO INTERNO) */}
                {inspectorTab === 'audiencia' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                      <div>
                        <p className="text-xs font-bold text-slate-900">Visibilidad de la sección</p>
                        <p className="text-[11px] text-slate-500">
                          {selectedSection.visible
                            ? 'Activa en el Dashboard'
                            : 'Oculta para todos los usuarios'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedSection({ visible: !selectedSection.visible })
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          selectedSection.visible
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {selectedSection.visible ? 'Visible' : 'Oculta'}
                      </button>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-bold text-slate-900">
                        ¿Quién puede ver esta sección?
                      </p>
                      <AudienceRuleEditor
                        rule={selectedSection.audience}
                        availableRoles={availableRoles}
                        onChange={(nextRule) => updateSelectedSection({ audience: nextRule })}
                      />
                    </div>

                    {/* Audiencia granular por contenido interno */}
                    {Array.isArray(selectedSection.items) && selectedSection.items.length > 0 && (
                      <div className="pt-4 border-t border-slate-200 space-y-2.5">
                        <div>
                          <p className="text-xs font-bold text-slate-900">
                            Visibilidad por contenido interno
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Configura a qué usuarios mostrar cada tarjeta o bloque dentro de esta sección.
                          </p>
                        </div>

                        {selectedSection.items.map((item) => {
                          const isOpen = expandedItemAudienceId === item.id;
                          return (
                            <div
                              key={item.id}
                              className="rounded-xl border border-slate-200/80 bg-slate-50/70 overflow-hidden"
                            >
                              <div className="px-3 py-2 flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedItemAudienceId(isOpen ? null : item.id)
                                  }
                                  className="flex items-center gap-1.5 min-w-0 text-left flex-1 cursor-pointer"
                                >
                                  {isOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-slate-800 truncate">
                                      {item.title}
                                    </p>
                                    <p className="text-[10px] text-slate-500 truncate">
                                      {!item.visible
                                        ? 'Oculto'
                                        : describeAudienceRule(item.audience)}
                                    </p>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateInnerItem(item.id, { visible: !item.visible })
                                  }
                                  className="p-1 rounded hover:bg-slate-200 cursor-pointer shrink-0"
                                >
                                  {item.visible ? (
                                    <Eye className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                                  )}
                                </button>
                              </div>

                              {isOpen && (
                                <div className="p-3 pt-2 border-t border-slate-200/70 bg-white">
                                  <AudienceRuleEditor
                                    compact
                                    rule={item.audience}
                                    availableRoles={availableRoles}
                                    onChange={(nextRule) =>
                                      handleUpdateInnerItem(item.id, { audience: nextRule })
                                    }
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: ESTILO */}
                {inspectorTab === 'estilo' && (
                  <div className="space-y-4">
                    {['kpi_widgets', 'accesos_rapidos', 'mision_vision_valores', 'telefonos_emergencia', 'proximas_actividades', 'reglamento_recursos'].includes(
                      selectedSection.type
                    ) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1.5">
                          Columnas en escritorio
                        </label>
                        <div className="grid grid-cols-4 gap-1.5">
                          {([1, 2, 3, 4] as const).map((col) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => updateSelectedSection({ columns: col })}
                              className={`py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                                (selectedSection.columns || 3) === col
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {col} col
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {['mensaje_institucional', 'reconocimiento_mes', 'banner_texto_libre'].includes(
                      selectedSection.type
                    ) && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1.5">
                          Paleta visual del bloque
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          {(
                            [
                              { id: 'esmeralda', label: 'Esmeralda CVS', swatch: 'bg-emerald-900' },
                              { id: 'pizarra', label: 'Pizarra Oscuro', swatch: 'bg-slate-900' },
                              { id: 'azul', label: 'Azul Claro', swatch: 'bg-sky-200' },
                              { id: 'ambar', label: 'Ámbar Honor', swatch: 'bg-amber-200' },
                            ] as const
                          ).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => updateSelectedSection({ tone: t.id })}
                              className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                                (selectedSection.tone || 'esmeralda') === t.id
                                  ? 'border-emerald-600 bg-emerald-50/70 text-slate-900'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              <span className={`w-4 h-4 rounded-full ${t.swatch} shrink-0`} />
                              <span className="truncate">{t.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Personalización individual de colores y textos para ESTE widget */}
                    {(() => {
                      const cs = selectedSection.customStyle || {};
                      const patchStyle = (patch: Partial<NonNullable<typeof selectedSection.customStyle>>) => {
                        const merged = {
                          ...(selectedSection.customStyle || {}),
                          ...patch,
                        };
                        updateSelectedSection({ customStyle: merged });
                      };
                      const patchLabel = (key: string, val: string) => {
                        const nextLabels = { ...(cs.customLabels || {}) };
                        if (val === '') {
                          delete nextLabels[key];
                        } else {
                          nextLabels[key] = val;
                        }
                        patchStyle({ customLabels: nextLabels });
                      };

                      const colorFields: Array<{
                        key:
                          | 'bgColor'
                          | 'borderColor'
                          | 'titleColor'
                          | 'subtitleColor'
                          | 'bodyColor'
                          | 'accentColor'
                          | 'accentTextColor'
                          | 'innerCardBg'
                          | 'innerTitleColor'
                          | 'innerValueColor';
                        label: string;
                        fallback: string;
                      }> = [
                        { key: 'bgColor', label: 'Fondo del widget', fallback: '#ffffff' },
                        { key: 'borderColor', label: 'Borde', fallback: '#e2e8f0' },
                        { key: 'titleColor', label: 'Color del título', fallback: '#0f172a' },
                        { key: 'subtitleColor', label: 'Color del subtítulo / pie', fallback: '#64748b' },
                        { key: 'bodyColor', label: 'Color de texto / cuerpo', fallback: '#475569' },
                        { key: 'accentColor', label: 'Acento / botón / barra', fallback: '#047857' },
                        { key: 'accentTextColor', label: 'Texto sobre acento', fallback: '#ffffff' },
                        { key: 'innerCardBg', label: 'Fondo tarjetas internas', fallback: '#f8fafc' },
                        { key: 'innerTitleColor', label: 'Título interno', fallback: '#334155' },
                        { key: 'innerValueColor', label: 'Valor / cifra interna', fallback: '#0f172a' },
                      ];

                      const eMode = selectedSection.emergenciaConfig?.metricMode;
                      const labelDefs: Array<{ key: string; label: string; placeholder: string }> =
                        selectedSection.type === 'estadisticas_emergencias_widget'
                          ? eMode === 'mapa_en_vivo'
                            ? [
                                { key: 'nuevosTitle', label: 'Título panel derecho', placeholder: 'Nuevos y Recientes' },
                                { key: 'emptyText', label: 'Texto sin datos', placeholder: 'Sin emergencias registradas...' },
                              ]
                            : eMode === 'accidentes_transito'
                            ? [
                                { key: 'totalLabel', label: 'Etiqueta total', placeholder: 'Total accidentes' },
                                { key: 'motoLabel', label: 'Etiqueta moto', placeholder: 'Motociclista' },
                                { key: 'vehiculoLabel', label: 'Etiqueta vehículo', placeholder: 'Vehículo' },
                                { key: 'atropelladoLabel', label: 'Etiqueta atropellados', placeholder: 'Atropellados' },
                                { key: 'verModuloLabel', label: 'Texto botón módulo', placeholder: 'Ver módulo' },
                              ]
                            : eMode === 'fallecidos_rescates'
                            ? [
                                { key: 'fallecidosLabel', label: 'Etiqueta fallecidos', placeholder: 'Fallecidos / Recup.' },
                                { key: 'rescatesLabel', label: 'Etiqueta rescates', placeholder: 'Rescates técnicos' },
                                { key: 'incendiosLabel', label: 'Etiqueta incendios', placeholder: 'Incendios / Quemas' },
                                { key: 'trasladosLabel', label: 'Etiqueta traslados', placeholder: 'Traslados registrados' },
                                { key: 'verModuloLabel', label: 'Texto botón módulo', placeholder: 'Ver módulo' },
                              ]
                            : [
                                { key: 'totalLabel', label: 'Etiqueta total', placeholder: 'Total casos' },
                                { key: 'transitoLabel', label: 'Etiqueta tránsito', placeholder: 'Accidentes tránsito' },
                                { key: 'medicasLabel', label: 'Etiqueta médicas', placeholder: 'Emerg. médicas' },
                                { key: 'rescatesLabel', label: 'Etiqueta rescates', placeholder: 'Rescates e incendios' },
                                { key: 'fallecidosLabel', label: 'Etiqueta fallecidos', placeholder: 'Fallecidos' },
                                { key: 'verModuloLabel', label: 'Texto botón módulo', placeholder: 'Ver módulo' },
                                { key: 'emptyText', label: 'Texto sin datos', placeholder: 'Sin emergencias registradas...' },
                              ]
                          : [
                              { key: 'emptyText', label: 'Texto vacío (si aplica)', placeholder: 'Sin elementos visibles' },
                              { key: 'linkLabel', label: 'Texto de enlace', placeholder: 'Abrir enlace' },
                            ];

                      return (
                        <div className="pt-3 border-t border-slate-200 space-y-4">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-slate-900">
                                Colores individuales del widget
                              </p>
                              <p className="text-[10px] text-slate-500">
                                Solo afecta a «{selectedSection.label}».
                              </p>
                            </div>
                            {selectedSection.customStyle && (
                              <button
                                type="button"
                                onClick={() => updateSelectedSection({ customStyle: undefined })}
                                className="text-[10px] font-semibold text-rose-700 hover:underline cursor-pointer shrink-0"
                              >
                                Restablecer
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            {colorFields.map((f) => {
                              const currentVal = cs[f.key] || '';
                              return (
                                <label
                                  key={f.key}
                                  className="flex items-center gap-2 p-1.5 rounded-lg border border-slate-200 bg-white cursor-pointer hover:border-slate-300"
                                >
                                  <input
                                    type="color"
                                    value={currentVal || f.fallback}
                                    onChange={(e) => patchStyle({ [f.key]: e.target.value })}
                                    className="w-6 h-6 rounded border-0 bg-transparent p-0 cursor-pointer shrink-0"
                                  />
                                  <span className="text-[10px] font-medium text-slate-700 leading-tight truncate">
                                    {f.label}
                                  </span>
                                </label>
                              );
                            })}
                          </div>

                          <div className="pt-2 border-t border-slate-100 space-y-2">
                            <p className="text-xs font-bold text-slate-900">
                              Textos internos personalizados
                            </p>
                            <p className="text-[10px] text-slate-500">
                              Cambia las etiquetas visibles solo en este widget (opcional).
                            </p>
                            {labelDefs.map((ld) => (
                              <div key={ld.key}>
                                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                                  {ld.label}
                                </label>
                                <input
                                  type="text"
                                  value={cs.customLabels?.[ld.key] || ''}
                                  onChange={(e) => patchLabel(ld.key, e.target.value)}
                                  placeholder={ld.placeholder}
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:border-emerald-600"
                                />
                              </div>
                            ))}
                          </div>

                          {selectedSection.type === 'estadisticas_emergencias_widget' &&
                            eMode !== 'mapa_en_vivo' &&
                            (() => {
                              const cardDefs: Array<{
                                key: string;
                                label: string;
                                defaults: Required<DashboardCardColorSet>;
                              }> =
                                eMode === 'accidentes_transito'
                                  ? [
                                      {
                                        key: 'total',
                                        label: 'Tarjeta: Total accidentes',
                                        defaults: { bg: '#0f172a', title: '#cbd5e1', value: '#ffffff', sub: '#cbd5e1', border: '#0f172a' },
                                      },
                                      {
                                        key: 'moto',
                                        label: 'Tarjeta: Motociclista',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                      {
                                        key: 'vehiculo',
                                        label: 'Tarjeta: Vehículo',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                      {
                                        key: 'atropellado',
                                        label: 'Tarjeta: Atropellados',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                    ]
                                  : eMode === 'fallecidos_rescates'
                                  ? [
                                      {
                                        key: 'fallecidos',
                                        label: 'Tarjeta: Fallecidos / Recup.',
                                        defaults: { bg: '#0f172a', title: '#cbd5e1', value: '#ffffff', sub: '#cbd5e1', border: '#0f172a' },
                                      },
                                      {
                                        key: 'rescates',
                                        label: 'Tarjeta: Rescates técnicos',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                      {
                                        key: 'incendios',
                                        label: 'Tarjeta: Incendios / Quemas',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                      {
                                        key: 'traslados',
                                        label: 'Tarjeta: Traslados',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                    ]
                                  : ['por_seccional', 'por_tipo', 'por_departamento'].includes(eMode || '')
                                  ? Array.from({ length: Math.min(6, selectedSection.emergenciaConfig?.topLimit || 5) }).map((_, i) => ({
                                      key: `row_${i}`,
                                      label: `Fila #${i + 1} del ranking`,
                                      defaults: { bg: '#f8fafc', title: '#1e293b', value: '#047857', sub: '#64748b', border: '#e2e8f0' },
                                    }))
                                  : [
                                      {
                                        key: 'total',
                                        label: 'Tarjeta: Total casos',
                                        defaults: { bg: '#022c22', title: '#a7f3d0', value: '#ffffff', sub: '#a7f3d0', border: '#022c22' },
                                      },
                                      {
                                        key: 'transito',
                                        label: 'Tarjeta: Accidentes tránsito',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                      {
                                        key: 'medicas',
                                        label: 'Tarjeta: Emergencias médicas',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                      {
                                        key: 'rescates',
                                        label: 'Tarjeta: Rescates e incendios',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                      {
                                        key: 'fallecidos',
                                        label: 'Tarjeta: Fallecidos',
                                        defaults: { bg: '#f8fafc', title: '#64748b', value: '#0f172a', sub: '#64748b', border: '#e2e8f0' },
                                      },
                                    ];

                              const isRanking = ['por_seccional', 'por_tipo', 'por_departamento'].includes(eMode || '');
                              const patchCardColor = (
                                cardKey: string,
                                prop: keyof DashboardCardColorSet,
                                val: string
                              ) => {
                                const prevMap = { ...(cs.cardColors || {}) };
                                prevMap[cardKey] = {
                                  ...(prevMap[cardKey] || {}),
                                  [prop]: val,
                                };
                                patchStyle({ cardColors: prevMap });
                              };
                              const resetCardColor = (cardKey: string) => {
                                const prevMap = { ...(cs.cardColors || {}) };
                                delete prevMap[cardKey];
                                patchStyle({
                                  cardColors: Object.keys(prevMap).length > 0 ? prevMap : undefined,
                                });
                              };

                              return (
                                <div className="pt-3 border-t border-slate-200 space-y-2.5">
                                  <div>
                                    <p className="text-xs font-bold text-slate-900">
                                      Color individual de cada tarjeta
                                    </p>
                                    <p className="text-[10px] text-slate-500">
                                      {isRanking
                                        ? 'Personaliza fondo, texto, barra/cifra, porcentaje y borde de cada fila.'
                                        : 'Personaliza fondo, título, cifra, subtítulo y borde de cada cuadro por separado.'}
                                    </p>
                                  </div>

                                  <div className="space-y-2">
                                    {cardDefs.map((cd) => {
                                      const cc = cs.cardColors?.[cd.key] || {};
                                      const hasOverride = Object.values(cc).some((v) => Boolean(v));
                                      const props: Array<{ key: keyof DashboardCardColorSet; label: string }> = [
                                        { key: 'bg', label: 'Fondo' },
                                        { key: 'title', label: 'Título' },
                                        { key: 'value', label: isRanking ? 'Barra/Cifra' : 'Cifra' },
                                        { key: 'sub', label: isRanking ? '%' : 'Subtítulo' },
                                        { key: 'border', label: 'Borde' },
                                      ];
                                      return (
                                        <div
                                          key={cd.key}
                                          className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                                        >
                                          <div className="flex items-center justify-between gap-2">
                                            <span className="text-[11px] font-semibold text-slate-800 truncate">
                                              {cd.label}
                                            </span>
                                            {hasOverride && (
                                              <button
                                                type="button"
                                                onClick={() => resetCardColor(cd.key)}
                                                className="text-[10px] font-semibold text-rose-700 hover:underline cursor-pointer shrink-0"
                                              >
                                                Limpiar
                                              </button>
                                            )}
                                          </div>
                                          <div className="grid grid-cols-5 gap-1.5">
                                            {props.map((pr) => (
                                              <label
                                                key={pr.key}
                                                className="flex flex-col items-center gap-0.5 cursor-pointer"
                                                title={`${cd.label} — ${pr.label}`}
                                              >
                                                <input
                                                  type="color"
                                                  value={cc[pr.key] || cd.defaults[pr.key]}
                                                  onChange={(e) =>
                                                    patchCardColor(cd.key, pr.key, e.target.value)
                                                  }
                                                  className="w-full h-6 rounded border border-slate-300 bg-white p-0 cursor-pointer"
                                                />
                                                <span className="text-[9px] text-slate-600 font-medium leading-none truncate">
                                                  {pr.label}
                                                </span>
                                              </label>
                                            ))}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })()}
                        </div>
                      );
                    })()}

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                      <div className="flex items-center gap-1.5 text-slate-700 font-semibold">
                        {selectedSection.locked ? (
                          <Lock className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <Sliders className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                        <span>
                          {selectedSection.locked ? 'Módulo base del sistema' : 'Bloque personalizado'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        {selectedSection.locked
                          ? 'Los módulos institucionales base se pueden reordenar, renombrar, ocultar o segmentar por audiencia, sin riesgo de borrado accidental.'
                          : 'Puedes duplicar o eliminar este bloque en cualquier momento desde el lienzo.'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
