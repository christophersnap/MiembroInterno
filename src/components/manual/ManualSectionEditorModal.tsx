import React, { useEffect, useState } from 'react';
import {
  X,
  Save,
  Loader2,
  ImagePlus,
  Trash2,
  FileText,
  Upload,
  Shield,
  BookOpen,
  ArrowUp,
  ArrowDown,
  AlertCircle,
  ExternalLink,
  Check,
} from 'lucide-react';
import ManualRichEditor from './ManualRichEditor';
import {
  MANUAL_CATEGORIES,
  MANUAL_ICONS,
  MANUAL_PERMISSION_OPTIONS,
  ManualImageItem,
  ManualRoleOption,
  ManualSection,
  slugifyManualTitle,
  uploadManualImage,
  uploadManualPdf,
} from '../../lib/manualUsuario';

interface ManualSectionEditorModalProps {
  open: boolean;
  section: ManualSection | null;
  availableRoles: ManualRoleOption[];
  nextOrder: number;
  saving: boolean;
  onClose: () => void;
  onSave: (draft: Omit<ManualSection, 'id'> & { id?: string | number }) => Promise<string | null>;
}

type EditorTab = 'contenido' | 'media' | 'acceso';

export default function ManualSectionEditorModal({
  open,
  section,
  availableRoles,
  nextOrder,
  saving,
  onClose,
  onSave,
}: ManualSectionEditorModalProps) {
  const [activeTab, setActiveTab] = useState<EditorTab>('contenido');
  const [titulo, setTitulo] = useState('');
  const [slug, setSlug] = useState('');
  const [resumen, setResumen] = useState('');
  const [categoria, setCategoria] = useState<string>(MANUAL_CATEGORIES[0]);
  const [icono, setIcono] = useState('book');
  const [orden, setOrden] = useState(10);
  const [activo, setActivo] = useState(true);
  const [contenidoHtml, setContenidoHtml] = useState('');
  const [imagenes, setImagenes] = useState<ManualImageItem[]>([]);
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfNombre, setPdfNombre] = useState('');
  const [rolesPermitidos, setRolesPermitidos] = useState<string[]>(['todos']);
  const [permisosRequeridos, setPermisosRequeridos] = useState<string[]>([]);
  const [uploadingGalleryImg, setUploadingGalleryImg] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [editorKey, setEditorKey] = useState('new');

  useEffect(() => {
    if (!open) return;
    setActiveTab('contenido');
    setErrorMsg(null);
    if (section) {
      setTitulo(section.titulo);
      setSlug(section.slug);
      setSlugTouched(true);
      setResumen(section.resumen || '');
      setCategoria(section.categoria || MANUAL_CATEGORIES[0]);
      setIcono(section.icono || 'book');
      setOrden(section.orden ?? nextOrder);
      setActivo(section.activo !== false);
      setContenidoHtml(section.contenido_html || '');
      setImagenes(section.imagenes || []);
      setPdfUrl(section.pdf_url || '');
      setPdfNombre(section.pdf_nombre || '');
      setRolesPermitidos(section.roles_permitidos?.length ? [...section.roles_permitidos] : ['todos']);
      setPermisosRequeridos(section.permisos_requeridos?.length ? [...section.permisos_requeridos] : []);
      setEditorKey(`edit-${section.id}-${Date.now()}`);
    } else {
      setTitulo('');
      setSlug('');
      setSlugTouched(false);
      setResumen('');
      setCategoria(MANUAL_CATEGORIES[0]);
      setIcono('book');
      setOrden(nextOrder);
      setActivo(true);
      setContenidoHtml('<h2>Título del paso</h2><p>Describe aquí de forma clara cómo usar esta función.</p><ol><li>Primer paso</li><li>Segundo paso</li></ol>');
      setImagenes([]);
      setPdfUrl('');
      setPdfNombre('');
      setRolesPermitidos(['todos']);
      setPermisosRequeridos([]);
      setEditorKey(`new-${Date.now()}`);
    }
  }, [open, section, nextOrder]);

  if (!open) return null;

  const handleTituloChange = (val: string) => {
    setTitulo(val);
    if (!slugTouched) {
      setSlug(slugifyManualTitle(val));
    }
  };

  const toggleRole = (roleValue: string) => {
    const clean = roleValue.toLowerCase();
    if (clean === 'todos') {
      setRolesPermitidos(['todos']);
      return;
    }
    setRolesPermitidos((prev) => {
      const withoutTodos = prev.filter((r) => r !== 'todos');
      if (withoutTodos.includes(clean)) {
        const next = withoutTodos.filter((r) => r !== clean);
        return next.length > 0 ? next : ['todos'];
      }
      return [...withoutTodos, clean];
    });
  };

  const togglePermission = (permKey: string) => {
    setPermisosRequeridos((prev) =>
      prev.includes(permKey) ? prev.filter((p) => p !== permKey) : [...prev, permKey]
    );
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    if (files.length === 0) return;
    setErrorMsg(null);
    setUploadingGalleryImg(true);
    try {
      const uploaded: ManualImageItem[] = [];
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const url = await uploadManualImage(file, 1500);
        uploaded.push({
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          url,
          titulo: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
          descripcion: '',
        });
      }
      setImagenes((prev) => [...prev, ...uploaded]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al subir las imágenes.');
    } finally {
      setUploadingGalleryImg(false);
      e.target.value = '';
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Selecciona un archivo en formato PDF.');
      e.target.value = '';
      return;
    }
    setErrorMsg(null);
    setUploadingPdf(true);
    try {
      const res = await uploadManualPdf(file);
      setPdfUrl(res.url);
      setPdfNombre(res.nombre);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo subir el PDF.');
    } finally {
      setUploadingPdf(false);
      e.target.value = '';
    }
  };

  const moveImage = (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= imagenes.length) return;
    setImagenes((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      return copy;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titulo.trim()) {
      setErrorMsg('El título de la sección es obligatorio.');
      setActiveTab('contenido');
      return;
    }
    setErrorMsg(null);
    const err = await onSave({
      ...(section ? { id: section.id } : {}),
      slug: slugifyManualTitle(slug || titulo),
      titulo: titulo.trim(),
      resumen: resumen.trim(),
      categoria: categoria.trim() || 'Primeros Pasos',
      icono,
      contenido_html: contenidoHtml,
      imagenes,
      pdf_url: pdfUrl.trim() || null,
      pdf_nombre: pdfNombre.trim() || null,
      roles_permitidos: rolesPermitidos.length > 0 ? rolesPermitidos : ['todos'],
      permisos_requeridos: permisosRequeridos,
      orden: Number.isFinite(Number(orden)) ? Number(orden) : nextOrder,
      activo,
      updated_by_nombre: 'Admin',
    });
    if (err) {
      setErrorMsg(err);
    }
  };

  const groupedPermissions = MANUAL_PERMISSION_OPTIONS.reduce<Record<string, typeof MANUAL_PERMISSION_OPTIONS>>(
    (acc, item) => {
      if (!acc[item.group]) acc[item.group] = [];
      acc[item.group].push(item);
      return acc;
    },
    {}
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={() => !saving && onClose()}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {section ? 'Editar Sección del Manual' : 'Nueva Sección del Manual'}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Editor enriquecido, galería de imágenes, PDF adjunto y nivel de acceso
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 bg-white border-b border-slate-200 flex items-center gap-2 overflow-x-auto shrink-0">
          {(
            [
              { id: 'contenido', label: 'Contenido y Texto', icon: BookOpen },
              {
                id: 'media',
                label: `Imágenes y PDF (${imagenes.length + (pdfUrl.trim() ? 1 : 0)})`,
                icon: ImagePlus,
              },
              { id: 'acceso', label: 'Nivel de Acceso', icon: Shield },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-emerald-700 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {activeTab === 'contenido' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Título de la sección *
                  </label>
                  <input
                    type="text"
                    required
                    value={titulo}
                    onChange={(e) => handleTituloChange(e.target.value)}
                    placeholder="Ej. Cómo solicitar tu carnet oficial"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Categoría en el índice
                  </label>
                  <input
                    list="manual-categories-list"
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    placeholder="Primeros Pasos"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                  />
                  <datalist id="manual-categories-list">
                    {MANUAL_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Resumen corto (aparece debajo del título y en búsquedas)
                </label>
                <input
                  type="text"
                  value={resumen}
                  onChange={(e) => setResumen(e.target.value)}
                  placeholder="Breve explicación de qué aprenderá el usuario en esta sección..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Ícono</label>
                  <select
                    value={icono}
                    onChange={(e) => setIcono(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-500 outline-none"
                  >
                    {MANUAL_ICONS.map((ic) => (
                      <option key={ic.value} value={ic.value}>
                        {ic.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Orden en índice</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={orden}
                    onChange={(e) => setOrden(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-500 outline-none"
                  />
                </div>
                <div className="flex items-end">
                  <label className="w-full flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                    <span className="text-xs font-bold text-slate-700">
                      {activo ? 'Publicada (visible)' : 'Borrador (oculta)'}
                    </span>
                    <input
                      type="checkbox"
                      checked={activo}
                      onChange={(e) => setActivo(e.target.checked)}
                      className="w-4 h-4 accent-emerald-700"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Contenido de la guía (editor de texto enriquecido + imágenes integradas)
                </label>
                <ManualRichEditor
                  value={contenidoHtml}
                  onChange={setContenidoHtml}
                  editorKey={editorKey}
                />
              </div>
            </div>
          )}

          {activeTab === 'media' && (
            <div className="space-y-6">
              {/* PDF Adjunto */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-rose-600" />
                      Documento PDF Adjunto (opcional)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Se mostrará integrado dentro de esta sección para lectura directa y descarga.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:border-emerald-500 text-xs font-bold text-slate-800 cursor-pointer shadow-2xs">
                    {uploadingPdf ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-emerald-700" />
                    )}
                    <span>{uploadingPdf ? 'Subiendo PDF...' : 'Subir archivo PDF'}</span>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={handlePdfUpload}
                      disabled={uploadingPdf}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      URL del PDF (o enlace de Google Drive)
                    </label>
                    <input
                      type="url"
                      value={pdfUrl}
                      onChange={(e) => setPdfUrl(e.target.value)}
                      placeholder="https://.../manual.pdf"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Nombre visible del documento
                    </label>
                    <input
                      type="text"
                      value={pdfNombre}
                      onChange={(e) => setPdfNombre(e.target.value)}
                      placeholder="Ej. Guía Rápida de Solicitudes.pdf"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {pdfUrl.trim() && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs">
                    <a
                      href={pdfUrl.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold hover:underline truncate"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{pdfNombre.trim() || pdfUrl.trim()}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setPdfUrl('');
                        setPdfNombre('');
                      }}
                      className="text-rose-600 hover:text-rose-800 font-semibold text-[11px] cursor-pointer shrink-0"
                    >
                      Quitar PDF
                    </button>
                  </div>
                )}
              </div>

              {/* Galería de imágenes */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <ImagePlus className="w-4 h-4 text-emerald-700" />
                      Galería de Imágenes y Capturas de Apoyo
                    </h3>
                    <p className="text-xs text-slate-500">
                      Se muestran debajo del texto con vista ampliable al hacer clic.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer shadow-xs">
                    {uploadingGalleryImg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5" />
                    )}
                    <span>{uploadingGalleryImg ? 'Subiendo...' : 'Agregar Imágenes'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleGalleryUpload}
                      disabled={uploadingGalleryImg}
                      className="hidden"
                    />
                  </label>
                </div>

                {imagenes.length === 0 ? (
                  <div className="p-6 rounded-2xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                    No has agregado imágenes de apoyo todavía. También puedes insertar imágenes directamente dentro del editor de texto.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {imagenes.map((img, idx) => (
                      <div
                        key={img.id}
                        className="rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col"
                      >
                        <div className="aspect-video bg-slate-100 overflow-hidden relative">
                          <img
                            src={img.url}
                            alt={img.titulo || `Imagen ${idx + 1}`}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute top-2 right-2 flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveImage(idx, -1)}
                              className="p-1.5 rounded-lg bg-white/90 text-slate-700 hover:bg-white disabled:opacity-40 cursor-pointer shadow-xs"
                              title="Subir orden"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === imagenes.length - 1}
                              onClick={() => moveImage(idx, 1)}
                              className="p-1.5 rounded-lg bg-white/90 text-slate-700 hover:bg-white disabled:opacity-40 cursor-pointer shadow-xs"
                              title="Bajar orden"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setImagenes((prev) => prev.filter((item) => item.id !== img.id))
                              }
                              className="p-1.5 rounded-lg bg-rose-600/90 text-white hover:bg-rose-700 cursor-pointer shadow-xs"
                              title="Eliminar imagen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="p-3 space-y-2">
                          <input
                            type="text"
                            value={img.titulo}
                            onChange={(e) =>
                              setImagenes((prev) =>
                                prev.map((it) =>
                                  it.id === img.id ? { ...it, titulo: e.target.value } : it
                                )
                              )
                            }
                            placeholder="Título o pie de foto"
                            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg outline-none focus:border-emerald-500"
                          />
                          <input
                            type="text"
                            value={img.descripcion || ''}
                            onChange={(e) =>
                              setImagenes((prev) =>
                                prev.map((it) =>
                                  it.id === img.id ? { ...it, descripcion: e.target.value } : it
                                )
                              )
                            }
                            placeholder="Descripción breve (opcional)"
                            className="w-full px-2.5 py-1.5 text-[11px] bg-slate-50 border border-slate-200 rounded-lg outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'acceso' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-1">
                  ¿Qué roles pueden ver esta sección?
                </h3>
                <p className="text-xs text-slate-500 mb-3">
                  Los administradores siempre tienen acceso a todas las secciones y pueden simular la vista de cualquier rol.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {availableRoles.map((r) => {
                    const checked = rolesPermitidos.includes(r.value.toLowerCase());
                    return (
                      <button
                        key={r.value}
                        type="button"
                        onClick={() => toggleRole(r.value)}
                        className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          checked
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            checked
                              ? 'bg-emerald-700 border-emerald-700 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </div>
                        <div className="min-w-0">
                          <span className="block text-xs font-bold">{r.label}</span>
                          <span className="block text-[11px] text-slate-500">{r.description}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    Filtrar también por permiso de módulo (opcional)
                  </h3>
                  {permisosRequeridos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPermisosRequeridos([])}
                      className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Limpiar permisos ({permisosRequeridos.length})
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-500 mb-3">
                  Si seleccionas uno o más permisos, el usuario deberá tener al menos uno de ellos para ver esta sección (además de coincidir con su rol).
                </p>

                <div className="space-y-3">
                  {Object.entries(groupedPermissions).map(([group, perms]) => (
                    <div key={group} className="space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        {group}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {perms.map((p) => {
                          const selected = permisosRequeridos.includes(p.key);
                          return (
                            <button
                              key={p.key}
                              type="button"
                              onClick={() => togglePermission(p.key)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {selected && <Check className="w-3 h-3" />}
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving || uploadingGalleryImg || uploadingPdf}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{saving ? 'Guardando...' : section ? 'Guardar Cambios' : 'Crear Sección'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
