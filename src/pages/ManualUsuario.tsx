import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Search,
  Plus,
  Edit3,
  Trash2,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Download,
  ExternalLink,
  Printer,
  Shield,
  Eye,
  EyeOff,
  Menu,
  X,
  Compass,
  User,
  IdCard,
  Megaphone,
  LifeBuoy,
  Users,
  Fuel,
  Wrench,
  ClipboardList,
  Settings,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ZoomIn,
  Database,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { formatFechaSV } from '../utils/dateUtils';
import ManualSectionEditorModal from '../components/manual/ManualSectionEditorModal';
import {
  DEFAULT_MANUAL_ROLES,
  ManualImageItem,
  ManualRoleOption,
  ManualSection,
  canUserViewManualSection,
  deleteManualSection,
  estimateReadingMinutes,
  getPdfEmbedUrl,
  loadManualSections,
  reorderManualSections,
  sanitizeManualHtml,
  saveManualSection,
  seedDefaultManualSectionsToDb,
  stripHtmlToPlainText,
} from '../lib/manualUsuario';

function renderSectionIcon(iconName: string, className = 'w-4 h-4') {
  switch (iconName) {
    case 'compass':
      return <Compass className={className} />;
    case 'user':
      return <User className={className} />;
    case 'id-card':
      return <IdCard className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'megaphone':
      return <Megaphone className={className} />;
    case 'lifebuoy':
      return <LifeBuoy className={className} />;
    case 'users':
      return <Users className={className} />;
    case 'fuel':
      return <Fuel className={className} />;
    case 'wrench':
      return <Wrench className={className} />;
    case 'clipboard':
      return <ClipboardList className={className} />;
    case 'printer':
      return <Printer className={className} />;
    case 'settings':
      return <Settings className={className} />;
    case 'file-text':
      return <FileText className={className} />;
    default:
      return <BookOpen className={className} />;
  }
}

export default function ManualUsuario() {
  const { role, permissions } = useAuth();
  const isAdmin = role === 'admin' || role === 'superadmin';
  const [searchParams, setSearchParams] = useSearchParams();

  const [sections, setSections] = useState<ManualSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [storageMode, setStorageMode] = useState<'table' | 'config' | 'seed'>('seed');
  const [availableRoles, setAvailableRoles] = useState<ManualRoleOption[]>(DEFAULT_MANUAL_ROLES);

  const [searchTerm, setSearchTerm] = useState('');
  const [previewRole, setPreviewRole] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showInlinePdf, setShowInlinePdf] = useState(true);
  const [zoomImage, setZoomImage] = useState<ManualImageItem | null>(null);

  // Admin editor states
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<ManualSection | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ManualSection | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const flashNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await loadManualSections();
        if (!active) return;
        setSections(res.sections);
        setTableMissing(res.tableMissing);
        setStorageMode(res.storageMode);
      } finally {
        if (active) setLoading(false);
      }
    })();

    // Load custom roles from role_permissions for admin access selector
    if (isAdmin) {
      supabase
        .from('role_permissions')
        .select('role')
        .then(({ data }) => {
          if (!active || !Array.isArray(data)) return;
          const known = new Set(DEFAULT_MANUAL_ROLES.map((r) => r.value));
          const extras: ManualRoleOption[] = [];
          data.forEach((row: any) => {
            const rv = String(row?.role || '').trim().toLowerCase();
            if (rv && !known.has(rv)) {
              known.add(rv);
              extras.push({
                value: rv,
                label: rv.charAt(0).toUpperCase() + rv.slice(1).replace(/_/g, ' '),
                description: 'Rol personalizado del sistema',
              });
            }
          });
          if (extras.length > 0) {
            setAvailableRoles([...DEFAULT_MANUAL_ROLES, ...extras]);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [isAdmin]);

  // Sections filtered strictly by user access level (or admin previewRole)
  const accessFilteredSections = useMemo(() => {
    return [...sections]
      .sort((a, b) => a.orden - b.orden)
      .filter((sec) =>
        canUserViewManualSection(sec, {
          role,
          permissions,
          isAdmin,
          previewRole: isAdmin && previewRole ? previewRole : null,
        })
      );
  }, [sections, role, permissions, isAdmin, previewRole]);

  // Apply live search
  const visibleSections = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return accessFilteredSections;
    return accessFilteredSections.filter((sec) => {
      const plain = stripHtmlToPlainText(sec.contenido_html).toLowerCase();
      return (
        sec.titulo.toLowerCase().includes(q) ||
        sec.resumen.toLowerCase().includes(q) ||
        sec.categoria.toLowerCase().includes(q) ||
        plain.includes(q)
      );
    });
  }, [accessFilteredSections, searchTerm]);

  // Group visible sections by category for the sidebar TOC
  const groupedSections = useMemo(() => {
    const map = new Map<string, ManualSection[]>();
    visibleSections.forEach((sec) => {
      const cat = sec.categoria || 'Primeros Pasos';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(sec);
    });
    return Array.from(map.entries());
  }, [visibleSections]);

  // Active section derived from ?seccion=<slug> or first visible
  const requestedSlug = searchParams.get('seccion');
  const activeSection = useMemo(() => {
    if (visibleSections.length === 0) return null;
    if (requestedSlug) {
      const found = visibleSections.find((s) => s.slug === requestedSlug);
      if (found) return found;
    }
    return visibleSections[0];
  }, [visibleSections, requestedSlug]);

  const activeIndex = activeSection
    ? visibleSections.findIndex((s) => s.slug === activeSection.slug)
    : -1;
  const prevSection = activeIndex > 0 ? visibleSections[activeIndex - 1] : null;
  const nextSection =
    activeIndex >= 0 && activeIndex < visibleSections.length - 1
      ? visibleSections[activeIndex + 1]
      : null;

  const selectSection = (slug: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('seccion', slug);
    setSearchParams(next, { replace: true });
    setMobileMenuOpen(false);
    setShowInlinePdf(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveSection = async (
    draft: Omit<ManualSection, 'id'> & { id?: string | number }
  ): Promise<string | null> => {
    setSaving(true);
    try {
      const res = await saveManualSection(draft, sections, tableMissing);
      if (!res.ok) {
        return res.error || 'No se pudo guardar la sección.';
      }
      if (res.sections) {
        setSections(res.sections);
      } else if (res.section) {
        setSections((prev) => {
          const exists = prev.some((s) => String(s.id) === String(res.section!.id));
          const updated = exists
            ? prev.map((s) => (String(s.id) === String(res.section!.id) ? res.section! : s))
            : [...prev, res.section!];
          return updated.sort((a, b) => a.orden - b.orden);
        });
      }
      if (res.usedFallback) {
        setStorageMode('config');
      } else {
        setStorageMode('table');
      }
      setEditorOpen(false);
      setEditingSection(null);
      if (res.section?.slug) {
        selectSection(res.section.slug);
      }
      flashNotice(
        'success',
        draft.id ? 'Sección actualizada correctamente.' : 'Nueva sección agregada al manual.'
      );
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (target: ManualSection) => {
    const res = await saveManualSection(
      { ...target, activo: !target.activo },
      sections,
      tableMissing
    );
    if (!res.ok) {
      flashNotice('error', res.error || 'No se pudo cambiar la visibilidad.');
      return;
    }
    if (res.sections) {
      setSections(res.sections);
    } else if (res.section) {
      setSections((prev) =>
        prev.map((s) => (String(s.id) === String(target.id) ? res.section! : s))
      );
    }
    flashNotice(
      'success',
      !target.activo ? 'Sección publicada y visible.' : 'Sección ocultada como borrador.'
    );
  };

  const handleMoveOrder = async (target: ManualSection, direction: -1 | 1) => {
    const sortedAll = [...sections].sort((a, b) => a.orden - b.orden);
    const idx = sortedAll.findIndex((s) => String(s.id) === String(target.id));
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sortedAll.length) return;
    const copy = [...sortedAll];
    const [moved] = copy.splice(idx, 1);
    copy.splice(swapIdx, 0, moved);
    const reindexed = copy.map((s, i) => ({ ...s, orden: (i + 1) * 10 }));
    setSections(reindexed);
    const res = await reorderManualSections(reindexed, tableMissing);
    if (!res.ok) {
      flashNotice('error', res.error || 'No se pudo guardar el nuevo orden.');
      setSections(sortedAll);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deleteManualSection(deleteTarget, sections, tableMissing);
      if (!res.ok) {
        flashNotice('error', res.error || 'No se pudo eliminar la sección.');
        return;
      }
      setSections(res.sections || sections.filter((s) => String(s.id) !== String(deleteTarget.id)));
      setDeleteTarget(null);
      flashNotice('success', 'Sección eliminada del manual.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSeedToDb = async () => {
    const res = await seedDefaultManualSectionsToDb();
    if (!res.ok) {
      flashNotice('error', res.error || 'No se pudo guardar las secciones iniciales en Supabase.');
      return;
    }
    const reloaded = await loadManualSections();
    setSections(reloaded.sections);
    setTableMissing(reloaded.tableMissing);
    setStorageMode(reloaded.storageMode);
    flashNotice('success', 'Secciones base guardadas en la base de datos.');
  };

  const formatRoleBadge = (r: string) => {
    const match = availableRoles.find((opt) => opt.value.toLowerCase() === r.toLowerCase());
    return match ? match.label : r;
  };

  const nextOrderValue = useMemo(() => {
    if (sections.length === 0) return 10;
    return Math.max(...sections.map((s) => s.orden || 0)) + 10;
  }, [sections]);

  const sanitizedActiveHtml = useMemo(
    () => sanitizeManualHtml(activeSection?.contenido_html || ''),
    [activeSection?.contenido_html]
  );

  const activePdfInfo = useMemo(
    () => getPdfEmbedUrl(activeSection?.pdf_url),
    [activeSection?.pdf_url]
  );

  const effectiveRoleLabel = useMemo(() => {
    const r = (previewRole || role || 'socorrista').toLowerCase();
    return formatRoleBadge(r);
  }, [previewRole, role, availableRoles]);

  const handlePrint = () => {
    window.print();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="p-3.5 border-b border-slate-200 space-y-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar en el manual..."
            className="w-full pl-8 pr-7 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
          <span>
            Índice ({visibleSections.length}{' '}
            {visibleSections.length === 1 ? 'sección' : 'secciones'})
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
            <Shield className="w-3 h-3" />
            {effectiveRoleLabel}
          </span>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-4">
        {groupedSections.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-500">
            No se encontraron secciones para tu búsqueda o nivel de acceso.
          </div>
        ) : (
          groupedSections.map(([category, items]) => (
            <div key={category} className="space-y-1">
              <h3 className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {category}
              </h3>
              <ul className="space-y-0.5">
                {items.map((sec) => {
                  const isSelected = activeSection?.slug === sec.slug;
                  return (
                    <li key={String(sec.id)}>
                      <button
                        type="button"
                        onClick={() => selectSection(sec.slug)}
                        className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-700 text-white font-bold shadow-2xs'
                            : 'text-slate-700 hover:bg-slate-100 font-medium'
                        }`}
                      >
                        <span
                          className={`mt-0.5 shrink-0 ${
                            isSelected ? 'text-emerald-100' : 'text-slate-400'
                          }`}
                        >
                          {renderSectionIcon(sec.icono, 'w-3.5 h-3.5')}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block leading-snug">{sec.titulo}</span>
                          <span className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            {sec.pdf_url && (
                              <span
                                className={`inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.2 rounded ${
                                  isSelected
                                    ? 'bg-white/20 text-white'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}
                              >
                                <FileText className="w-2.5 h-2.5" /> PDF
                              </span>
                            )}
                            {isAdmin && !sec.activo && (
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                                  isSelected
                                    ? 'bg-amber-300 text-amber-950'
                                    : 'bg-amber-100 text-amber-800 border border-amber-200'
                                }`}
                              >
                                Borrador
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </nav>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs print:hidden">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow-xs">
            <BookOpen className="w-5.5 h-5.5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">
              Manual de Usuario
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Guía interactiva por secciones y guías PDF filtradas según tu nivel de acceso ({effectiveRoleLabel}).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
          >
            <Menu className="w-4 h-4" />
            Índice ({visibleSections.length})
          </button>

          {isAdmin && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs">
              <Eye className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-slate-500 font-medium hidden sm:inline">Ver como:</span>
              <select
                value={previewRole}
                onChange={(e) => setPreviewRole(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 outline-none cursor-pointer"
                title="Previsualizar qué secciones ve cada nivel de acceso"
              >
                <option value="">Todo (Admin)</option>
                {availableRoles
                  .filter((r) => r.value !== 'todos')
                  .map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={handlePrint}
            disabled={!activeSection}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            title="Imprimir o guardar esta sección como PDF"
          >
            <Printer className="w-4 h-4 text-slate-500" />
            <span>Imprimir / PDF</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setEditingSection(null);
                setEditorOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva Sección</span>
            </button>
          )}
        </div>
      </div>

      {/* Notices */}
      {notice && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 print:hidden ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {isAdmin && tableMissing && (
        <div className="px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-center justify-between gap-3 flex-wrap print:hidden">
          <div className="flex items-start gap-2">
            <Database className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Modo respaldo activo: los cambios se guardan en configuración. Para usar la tabla dedicada y políticas RLS, ejecuta{' '}
              <strong>83_manual_usuario_secciones.sql</strong> en Supabase.
            </span>
          </div>
        </div>
      )}

      {isAdmin && !tableMissing && storageMode === 'seed' && (
        <div className="px-4 py-2.5 rounded-xl border border-sky-200 bg-sky-50 text-xs text-sky-900 flex items-center justify-between gap-3 flex-wrap print:hidden">
          <span>
            La tabla está lista pero vacía. Puedes inicializar las secciones guía predeterminadas para editarlas libremente.
          </span>
          <button
            type="button"
            onClick={handleSeedToDb}
            className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold text-xs cursor-pointer"
          >
            Guardar secciones base
          </button>
        </div>
      )}

      {/* Main layout: Sidebar TOC + Content Reader */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Desktop Sidebar TOC */}
        <aside className="hidden lg:block lg:col-span-4 xl:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-2xs lg:sticky lg:top-6 max-h-[calc(100vh-5rem)] overflow-hidden print:hidden">
          {sidebarContent}
        </aside>

        {/* Mobile Drawer TOC */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs lg:hidden flex print:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div
              className="w-80 max-w-[85vw] bg-white h-full shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">Índice del Manual</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden">{sidebarContent}</div>
            </div>
          </div>
        )}

        {/* Active Section Reader */}
        <main className="lg:col-span-8 xl:col-span-9 min-w-0">
          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-sm text-slate-500">
              Cargando manual de usuario...
            </div>
          ) : !activeSection ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
              <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                No hay secciones disponibles para mostrar con este filtro o nivel de acceso.
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewRole('');
                    setSearchTerm('');
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Restablecer vista Admin
                </button>
              )}
            </div>
          ) : (
            <article className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
              {/* Section Header */}
              <div className="p-5 sm:p-7 border-b border-slate-100 bg-gradient-to-b from-slate-50/80 to-white space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
                      {renderSectionIcon(activeSection.icono, 'w-3.5 h-3.5')}
                      {activeSection.categoria}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-medium">
                      <Clock className="w-3.5 h-3.5" />
                      {estimateReadingMinutes(activeSection.contenido_html)} min de lectura
                    </span>
                    {!activeSection.activo && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-bold">
                        <EyeOff className="w-3 h-3" /> Borrador
                      </span>
                    )}
                  </div>

                  {/* Admin quick actions */}
                  {isAdmin && (
                    <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                      <button
                        type="button"
                        onClick={() => handleMoveOrder(activeSection, -1)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                        title="Subir en el índice"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveOrder(activeSection, 1)}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                        title="Bajar en el índice"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(activeSection)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                        title={activeSection.activo ? 'Ocultar como borrador' : 'Publicar sección'}
                      >
                        {activeSection.activo ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 text-emerald-700" />
                        )}
                        <span className="hidden sm:inline">
                          {activeSection.activo ? 'Ocultar' : 'Publicar'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSection(activeSection);
                          setEditorOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-bold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(activeSection)}
                        className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                        title="Eliminar sección"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                    {activeSection.titulo}
                  </h2>
                  {activeSection.resumen && (
                    <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                      {activeSection.resumen}
                    </p>
                  )}
                </div>

                {/* Access badges visible to Admin */}
                {isAdmin && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 print:hidden">
                    <span className="text-[11px] font-semibold text-slate-400 mr-1">
                      Visible para:
                    </span>
                    {activeSection.roles_permitidos.map((r) => (
                      <span
                        key={r}
                        className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold"
                      >
                        {formatRoleBadge(r)}
                      </span>
                    ))}
                    {activeSection.permisos_requeridos.length > 0 && (
                      <span className="text-[10px] text-slate-500 ml-1">
                        · Requiere permiso: {activeSection.permisos_requeridos.join(', ')}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Section Body */}
              <div className="p-5 sm:p-7 space-y-6">
                {/* Rich HTML Content */}
                {sanitizedActiveHtml ? (
                  <div
                    className="text-sm sm:text-[15px] text-slate-700 leading-relaxed max-w-none
                      [&_h2]:text-lg sm:[&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-5 [&_h2]:mb-2.5 [&_h2]:first:mt-0
                      [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-slate-800 [&_h3]:mt-4 [&_h3]:mb-2
                      [&_p]:mb-3.5
                      [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-4 [&_ul]:space-y-1.5
                      [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-4 [&_ol]:space-y-1.5
                      [&_li]:leading-relaxed
                      [&_strong]:text-slate-900 [&_strong]:font-bold
                      [&_a]:text-emerald-700 [&_a]:font-semibold [&_a]:underline hover:[&_a]:text-emerald-800
                      [&_blockquote]:border-l-4 [&_blockquote]:border-amber-400 [&_blockquote]:bg-amber-50/80 [&_blockquote]:px-4 [&_blockquote]:py-3 [&_blockquote]:rounded-r-xl [&_blockquote]:my-4 [&_blockquote]:text-slate-800 [&_blockquote]:text-sm
                      [&_table]:w-full [&_table]:border-collapse [&_table]:my-4 [&_table]:text-xs sm:[&_table]:text-sm [&_table]:rounded-xl [&_table]:overflow-hidden
                      [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-bold [&_th]:text-slate-800
                      [&_td]:border [&_td]:border-slate-200 [&_td]:px-3 [&_td]:py-2
                      [&_figure]:my-5
                      [&_img]:rounded-2xl [&_img]:border [&_img]:border-slate-200 [&_img]:shadow-sm [&_img]:max-w-full [&_img]:h-auto [&_img]:mx-auto"
                    dangerouslySetInnerHTML={{ __html: sanitizedActiveHtml }}
                  />
                ) : (
                  <p className="text-sm text-slate-400 italic">
                    Esta sección aún no tiene contenido escrito.
                  </p>
                )}

                {/* Gallery Images */}
                {activeSection.imagenes.length > 0 && (
                  <div className="space-y-3 pt-4 border-t border-slate-100">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Imágenes y capturas de apoyo ({activeSection.imagenes.length})
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {activeSection.imagenes.map((img) => (
                        <figure
                          key={img.id}
                          className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50 group"
                        >
                          <button
                            type="button"
                            onClick={() => setZoomImage(img)}
                            className="w-full aspect-video bg-slate-100 overflow-hidden relative cursor-zoom-in block"
                          >
                            <img
                              src={img.url}
                              alt={img.titulo || 'Captura de apoyo'}
                              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                              referrerPolicy="no-referrer"
                            />
                            <span className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-slate-900/70 text-white opacity-0 group-hover:opacity-100 transition-opacity print:hidden">
                              <ZoomIn className="w-3.5 h-3.5" />
                            </span>
                          </button>
                          {(img.titulo || img.descripcion) && (
                            <figcaption className="p-3 space-y-0.5">
                              {img.titulo && (
                                <p className="text-xs font-bold text-slate-800">{img.titulo}</p>
                              )}
                              {img.descripcion && (
                                <p className="text-[11px] text-slate-500">{img.descripcion}</p>
                              )}
                            </figcaption>
                          )}
                        </figure>
                      ))}
                    </div>
                  </div>
                )}

                {/* Attached PDF Viewer */}
                {activeSection.pdf_url && activePdfInfo.embedUrl && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/40 overflow-hidden print:hidden">
                    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-rose-200/70 bg-rose-50/80">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4.5 h-4.5 text-rose-600 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {activeSection.pdf_nombre || 'Documento PDF adjunto'}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Guía complementaria en formato PDF
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowInlinePdf((v) => !v)}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                        >
                          {showInlinePdf ? 'Ocultar vista previa' : 'Ver PDF aquí'}
                        </button>
                        <a
                          href={activeSection.pdf_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                        >
                          {activePdfInfo.isDrive ? (
                            <>
                              <ExternalLink className="w-3.5 h-3.5" /> Abrir PDF
                            </>
                          ) : (
                            <>
                              <Download className="w-3.5 h-3.5" /> Descargar / Abrir
                            </>
                          )}
                        </a>
                      </div>
                    </div>
                    {showInlinePdf && (
                      <div className="bg-slate-100 h-[520px] w-full">
                        <iframe
                          src={activePdfInfo.embedUrl}
                          title={activeSection.pdf_nombre || 'Visor PDF del manual'}
                          className="w-full h-full border-0"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Meta & Footer Navigation */}
                <div className="pt-4 border-t border-slate-100 space-y-4">
                  {activeSection.updated_at && (
                    <p className="text-[11px] text-slate-400">
                      Última actualización: {formatFechaSV(activeSection.updated_at)}
                      {activeSection.updated_by_nombre ? ` · por ${activeSection.updated_by_nombre}` : ''}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 print:hidden">
                    {prevSection ? (
                      <button
                        type="button"
                        onClick={() => selectSection(prevSection.slug)}
                        className="flex items-center gap-2.5 p-3.5 rounded-xl border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/40 text-left transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-[10px] font-bold uppercase text-slate-400">
                            Anterior
                          </span>
                          <span className="block text-xs font-bold text-slate-800 truncate">
                            {prevSection.titulo}
                          </span>
                        </div>
                      </button>
                    ) : (
                      <div />
                    )}

                    {nextSection && (
                      <button
                        type="button"
                        onClick={() => selectSection(nextSection.slug)}
                        className="flex items-center justify-end gap-2.5 p-3.5 rounded-xl border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/40 text-right transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="block text-[10px] font-bold uppercase text-slate-400">
                            Siguiente
                          </span>
                          <span className="block text-xs font-bold text-slate-800 truncate">
                            {nextSection.titulo}
                          </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          )}
        </main>
      </div>

      {/* Image Zoom Lightbox */}
      {zoomImage && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomImage(null)}
        >
          <div
            className="max-w-5xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {zoomImage.titulo || 'Imagen de apoyo'}
                </p>
                {zoomImage.descripcion && (
                  <p className="text-xs text-slate-500 truncate">{zoomImage.descripcion}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setZoomImage(null)}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-950 p-3 flex items-center justify-center max-h-[82vh] overflow-auto">
              <img
                src={zoomImage.url}
                alt={zoomImage.titulo || 'Imagen ampliada'}
                className="max-w-full max-h-[78vh] object-contain rounded-lg"
                referrerPolicy="no-referrer"
              />
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Eliminar sección del manual</h3>
                <p className="text-xs text-slate-600 mt-1">
                  ¿Seguro que deseas eliminar <strong>{deleteTarget.titulo}</strong>? Esta acción no se puede deshacer.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Editor Modal */}
      {isAdmin && (
        <ManualSectionEditorModal
          open={editorOpen}
          section={editingSection}
          availableRoles={availableRoles}
          nextOrder={nextOrderValue}
          saving={saving}
          onClose={() => {
            setEditorOpen(false);
            setEditingSection(null);
          }}
          onSave={handleSaveSection}
        />
      )}
    </div>
  );
}
