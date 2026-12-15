import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ThumbsUp,
  Eye,
  PartyPopper,
  Heart,
  Users,
  X,
  Search,
  Clock,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  ContenidoInteraccionDetalle,
  ContenidoInteraccionResumen,
  ContenidoItemType,
  EMPTY_RESUMEN,
  fetchContenidoInteraccionesDetalle,
  fetchContenidoInteraccionesResumen,
  PositiveReactionType,
  registrarVistaContenido,
  toggleReaccionContenido,
} from '../../lib/contenidoInteracciones';
import { formatFechaHoraSV } from '../../utils/dateUtils';

interface ReactionMeta {
  type: PositiveReactionType;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  sparkSymbol: string;
  animClass: string;
  activeLight: string;
  activeDark: string;
  badgeClass: string;
}

const POSITIVE_REACTIONS: ReactionMeta[] = [
  {
    type: 'like',
    label: 'Me gusta',
    shortLabel: 'Me gusta',
    icon: ThumbsUp,
    sparkSymbol: '👍',
    animClass: 'animate-cvs-react-like',
    activeLight: 'bg-emerald-50 border-emerald-300 text-emerald-800 shadow-2xs',
    activeDark: 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    type: 'visto',
    label: 'Enterado / Visto',
    shortLabel: 'Visto',
    icon: Eye,
    sparkSymbol: '👀',
    animClass: 'animate-cvs-react-visto',
    activeLight: 'bg-sky-50 border-sky-300 text-sky-800 shadow-2xs',
    activeDark: 'bg-sky-500/25 border-sky-400/60 text-sky-200',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    type: 'celebracion',
    label: 'Celebración',
    shortLabel: 'Celebrar',
    icon: PartyPopper,
    sparkSymbol: '🎉',
    animClass: 'animate-cvs-react-celebracion',
    activeLight: 'bg-amber-50 border-amber-300 text-amber-800 shadow-2xs',
    activeDark: 'bg-amber-500/25 border-amber-400/60 text-amber-200',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    type: 'apoyo',
    label: 'Apoyo',
    shortLabel: 'Apoyo',
    icon: Heart,
    sparkSymbol: '❤️',
    animClass: 'animate-cvs-react-apoyo',
    activeLight: 'bg-rose-50 border-rose-300 text-rose-700 shadow-2xs',
    activeDark: 'bg-rose-500/25 border-rose-400/60 text-rose-200',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
];

interface ContenidoInteraccionesBarProps {
  itemType: ContenidoItemType;
  itemId: string | number;
  itemTitle?: string;
  variant?: 'light' | 'dark';
  autoRecordView?: boolean;
  className?: string;
}

export default function ContenidoInteraccionesBar({
  itemType,
  itemId,
  itemTitle,
  variant = 'light',
  autoRecordView = true,
  className = '',
}: ContenidoInteraccionesBarProps) {
  const { user, role, permissions } = useAuth();
  const cleanId = String(itemId || '').trim();

  const isAdmin = role === 'admin';
  const canSeeDetails = isAdmin || Boolean(permissions.ver_detalle_interacciones_anuncios);
  const canSeeCounts = isAdmin || Boolean(permissions.ver_conteo_interacciones_anuncios ?? true);

  const [resumen, setResumen] = useState<ContenidoInteraccionResumen>(EMPTY_RESUMEN);
  const [busyReaction, setBusyReaction] = useState<PositiveReactionType | null>(null);
  const [animatingReaction, setAnimatingReaction] = useState<PositiveReactionType | null>(null);
  const [sparkKey, setSparkKey] = useState(0);
  const animTimerRef = useRef<number | null>(null);

  // Modal de detalle (solo disponible si canSeeDetails)
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailTab, setDetailTab] = useState<'vistas' | 'reacciones'>('vistas');
  const [reactionFilter, setReactionFilter] = useState<'todas' | PositiveReactionType>('todas');
  const [detailSearch, setDetailSearch] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<ContenidoInteraccionDetalle | null>(null);

  const loadResumen = useCallback(async () => {
    if (!user || !cleanId) return;
    const map = await fetchContenidoInteraccionesResumen(itemType, [cleanId]);
    if (map[cleanId]) {
      setResumen(map[cleanId]);
    } else {
      setResumen(EMPTY_RESUMEN);
    }
  }, [user, itemType, cleanId]);

  useEffect(() => {
    let active = true;
    if (!user || !cleanId) return;

    const init = async () => {
      if (autoRecordView) {
        await registrarVistaContenido(itemType, cleanId);
      }
      if (!active) return;
      await loadResumen();
    };

    init();
    return () => {
      active = false;
    };
  }, [user, itemType, cleanId, autoRecordView, loadResumen]);

  useEffect(() => {
    return () => {
      if (animTimerRef.current) {
        window.clearTimeout(animTimerRef.current);
      }
    };
  }, []);

  const handleToggleReaction = async (
    e: React.MouseEvent,
    reactionType: PositiveReactionType
  ) => {
    e.stopPropagation();
    if (!user || !cleanId || busyReaction) return;

    const wasActive = resumen.user_reactions.includes(reactionType);

    // Disparar micro-animación breve acorde al tipo de reacción al activarla
    if (!wasActive) {
      if (animTimerRef.current) window.clearTimeout(animTimerRef.current);
      setAnimatingReaction(reactionType);
      setSparkKey((k) => k + 1);
      animTimerRef.current = window.setTimeout(() => {
        setAnimatingReaction(null);
      }, 620);
    }

    // Actualización optimista para respuesta instantánea
    const prevResumen = resumen;
    const nextUserReactions = wasActive
      ? prevResumen.user_reactions.filter((r) => r !== reactionType)
      : [...prevResumen.user_reactions, reactionType];
    const currentTypeCount = Number(prevResumen.reaction_counts[reactionType] || 0);
    const nextTypeCount = Math.max(0, currentTypeCount + (wasActive ? -1 : 1));
    const nextCounts = {
      ...prevResumen.reaction_counts,
      [reactionType]: nextTypeCount,
    };
    const nextTotal = Math.max(0, prevResumen.total_reactions + (wasActive ? -1 : 1));

    setResumen({
      ...prevResumen,
      user_viewed: true,
      views_count: prevResumen.user_viewed ? prevResumen.views_count : prevResumen.views_count + 1,
      total_reactions: nextTotal,
      reaction_counts: nextCounts,
      user_reactions: nextUserReactions,
    });

    setBusyReaction(reactionType);
    try {
      const res = await toggleReaccionContenido(itemType, cleanId, reactionType);
      if (res.ok && res.resumen) {
        setResumen(res.resumen);
      } else if (!res.missingMigration) {
        setResumen(prevResumen);
      }
    } finally {
      setBusyReaction(null);
    }
  };

  const openDetailModal = async (
    e: React.MouseEvent,
    initialTab: 'vistas' | 'reacciones'
  ) => {
    e.stopPropagation();
    if (!canSeeDetails || !cleanId) return;
    setDetailTab(initialTab);
    setReactionFilter('todas');
    setDetailSearch('');
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);

    const res = await fetchContenidoInteraccionesDetalle(itemType, cleanId);
    setDetailLoading(false);
    if (res.ok && res.data) {
      setDetailData(res.data);
    } else {
      setDetailError(res.error || 'No se pudo cargar la lista de interacciones.');
    }
  };

  const filteredVistas = useMemo(() => {
    const list = detailData?.vistas || [];
    const q = detailSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (v) =>
        (v.usuario_nombre || '').toLowerCase().includes(q) ||
        (v.usuario_carnet || '').toLowerCase().includes(q) ||
        (v.seccional_nombre || '').toLowerCase().includes(q)
    );
  }, [detailData, detailSearch]);

  const filteredReacciones = useMemo(() => {
    let list = detailData?.reacciones || [];
    if (reactionFilter !== 'todas') {
      list = list.filter((r) => r.reaction_type === reactionFilter);
    }
    const q = detailSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        (r.usuario_nombre || '').toLowerCase().includes(q) ||
        (r.usuario_carnet || '').toLowerCase().includes(q) ||
        (r.seccional_nombre || '').toLowerCase().includes(q)
    );
  }, [detailData, reactionFilter, detailSearch]);

  if (!user || !cleanId) return null;

  const isDark = variant === 'dark';

  return (
    <>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex flex-wrap items-center justify-between gap-2.5 ${className}`}
      >
        {/* Botones de reacciones positivas con animación breve */}
        <div className="flex flex-wrap items-center gap-1.5">
          {POSITIVE_REACTIONS.map((reaction) => {
            const Icon = reaction.icon;
            const isSelected = resumen.user_reactions.includes(reaction.type);
            const isAnimating = animatingReaction === reaction.type;
            const count = Number(resumen.reaction_counts[reaction.type] || 0);

            return (
              <button
                key={reaction.type}
                type="button"
                disabled={busyReaction !== null}
                onClick={(e) => handleToggleReaction(e, reaction.type)}
                title={reaction.label}
                aria-pressed={isSelected}
                className={`relative inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-all duration-150 cursor-pointer select-none whitespace-nowrap ${
                  isSelected
                    ? isDark
                      ? reaction.activeDark
                      : reaction.activeLight
                    : isDark
                    ? 'bg-white/5 hover:bg-white/15 border-white/15 text-slate-200'
                    : 'bg-white/85 hover:bg-slate-50 border-slate-200/90 text-slate-700 hover:border-slate-300'
                }`}
              >
                {/* Partícula flotante breve acorde a la reacción */}
                {isAnimating && (
                  <span
                    key={sparkKey}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 -top-1 text-sm select-none animate-cvs-react-spark"
                  >
                    {reaction.sparkSymbol}
                  </span>
                )}

                <span className={`inline-flex items-center justify-center ${isAnimating ? reaction.animClass : ''}`}>
                  <Icon
                    className={`w-3.5 h-3.5 ${
                      reaction.type === 'apoyo' && isSelected ? 'fill-current' : ''
                    }`}
                  />
                </span>
                <span className="hidden xs:inline sm:inline">{reaction.shortLabel}</span>
                {canSeeCounts && count > 0 && (
                  <span
                    className={`ml-0.5 text-[11px] font-bold tabular-nums ${
                      isSelected
                        ? ''
                        : isDark
                        ? 'text-slate-300'
                        : 'text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Bloque de vistas y acceso al detalle (según permisos en Accesos) */}
        {(canSeeCounts || canSeeDetails) && (
          <div className="flex items-center gap-2 ml-auto">
            {canSeeDetails ? (
              <>
                <button
                  type="button"
                  onClick={(e) => openDetailModal(e, 'vistas')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    isDark
                      ? 'bg-white/10 hover:bg-white/20 border-white/15 text-slate-100'
                      : 'bg-white/90 hover:bg-slate-100 border-slate-200/90 text-slate-700'
                  }`}
                  title="Ver quiénes han visto esta publicación"
                >
                  <Eye className="w-3.5 h-3.5 opacity-80" />
                  <span className="tabular-nums">
                    {canSeeCounts
                      ? `${resumen.views_count} ${resumen.views_count === 1 ? 'vista' : 'vistas'}`
                      : 'Visto por'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={(e) => openDetailModal(e, 'reacciones')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    isDark
                      ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-200'
                      : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800'
                  }`}
                  title="Ver quiénes reaccionaron"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span className="tabular-nums">
                    {canSeeCounts
                      ? `${resumen.total_reactions} ${resumen.total_reactions === 1 ? 'reacción' : 'reacciones'}`
                      : 'Reacciones'}
                  </span>
                </button>
              </>
            ) : (
              canSeeCounts && (
                <div
                  className={`inline-flex items-center gap-3 px-2.5 py-1 rounded-xl text-[11px] font-medium select-none ${
                    isDark
                      ? 'bg-white/5 text-slate-300 border border-white/10'
                      : 'bg-white/70 text-slate-500 border border-slate-200/70'
                  }`}
                >
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Eye className="w-3.5 h-3.5 opacity-75" />
                    <span>
                      {resumen.views_count} {resumen.views_count === 1 ? 'vista' : 'vistas'}
                    </span>
                  </span>
                  <span aria-hidden="true" className="opacity-40">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Sparkles className="w-3 h-3 opacity-75" />
                    <span>
                      {resumen.total_reactions}{' '}
                      {resumen.total_reactions === 1 ? 'reacción' : 'reacciones'}
                    </span>
                  </span>
                </div>
              )
            )}
          </div>
        )}
      </div>

      {/* Modal de detalle de vistas y reacciones (solo para usuarios autorizados en Accesos) */}
      {detailOpen &&
        canSeeDetails &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => setDetailOpen(false)}
          >
            <div
              className="w-full max-w-lg max-h-[85vh] bg-white rounded-3xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Encabezado */}
              <div className="px-5 py-4 border-b border-slate-200/80 flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Interacciones · {itemType === 'anuncio' ? 'Anuncio' : 'Noticia'}
                  </p>
                  {itemTitle && (
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate mt-0.5">
                      {itemTitle}
                    </h3>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDetailOpen(false)}
                  aria-label="Cerrar"
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Pestañas y buscador */}
              <div className="px-5 pt-3.5 pb-3 bg-slate-50/70 border-b border-slate-200/70 space-y-2.5 shrink-0">
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setDetailTab('vistas')}
                    className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer tabular-nums flex items-center justify-center gap-1.5 ${
                      detailTab === 'vistas'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Visto por ({detailData?.vistas.length ?? resumen.views_count})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('reacciones')}
                    className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer tabular-nums flex items-center justify-center gap-1.5 ${
                      detailTab === 'reacciones'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      Reacciones ({detailData?.reacciones.length ?? resumen.total_reactions})
                    </span>
                  </button>
                </div>

                {detailTab === 'reacciones' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setReactionFilter('todas')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                        reactionFilter === 'todas'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Todas
                    </button>
                    {POSITIVE_REACTIONS.map((r) => {
                      const RIcon = r.icon;
                      const cnt = (detailData?.reacciones || []).filter(
                        (item) => item.reaction_type === r.type
                      ).length;
                      return (
                        <button
                          key={r.type}
                          type="button"
                          onClick={() => setReactionFilter(r.type)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors tabular-nums ${
                            reactionFilter === r.type
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <RIcon className="w-3 h-3" />
                          <span>{r.shortLabel}</span>
                          <span className="opacity-80">({cnt})</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={detailSearch}
                    onChange={(e) => setDetailSearch(e.target.value)}
                    placeholder="Buscar por nombre, carnet o seccional..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Lista de registros */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2">
                {detailLoading ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Cargando interacciones...
                  </div>
                ) : detailError ? (
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 text-center">
                    {detailError}
                  </div>
                ) : detailTab === 'vistas' ? (
                  filteredVistas.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      Aún no hay vistas registradas con este filtro.
                    </div>
                  ) : (
                    filteredVistas.map((v) => (
                      <div
                        key={`${v.user_id}-${v.viewed_at}`}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-2xl border border-slate-100 hover:bg-slate-50/80 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {v.foto_url ? (
                            <img
                              src={v.foto_url}
                              alt={v.usuario_nombre}
                              className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center shrink-0">
                              {(v.usuario_nombre || 'U').charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {v.usuario_nombre}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {[v.usuario_carnet, v.seccional_nombre].filter(Boolean).join(' · ') ||
                                'Usuario del sistema'}
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 shrink-0 tabular-nums">
                          <Clock className="w-3 h-3 text-slate-400" />
                          {formatFechaHoraSV(v.viewed_at)}
                        </span>
                      </div>
                    ))
                  )
                ) : filteredReacciones.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    Aún no hay reacciones registradas con este filtro.
                  </div>
                ) : (
                  filteredReacciones.map((r) => {
                    const meta =
                      POSITIVE_REACTIONS.find((m) => m.type === r.reaction_type) ||
                      POSITIVE_REACTIONS[0];
                    const RIcon = meta.icon;
                    return (
                      <div
                        key={`${r.user_id}-${r.reaction_type}-${r.created_at}`}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-2xl border border-slate-100 hover:bg-slate-50/80 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {r.foto_url ? (
                            <img
                              src={r.foto_url}
                              alt={r.usuario_nombre}
                              className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center shrink-0">
                              {(r.usuario_nombre || 'U').charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {r.usuario_nombre}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {[r.usuario_carnet, r.seccional_nombre].filter(Boolean).join(' · ') ||
                                'Usuario del sistema'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border ${meta.badgeClass}`}
                          >
                            <RIcon className="w-3 h-3" />
                            <span>{meta.shortLabel}</span>
                          </span>
                          <span className="text-[10px] text-slate-400 tabular-nums">
                            {formatFechaHoraSV(r.created_at)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer */}
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200/80 text-right shrink-0">
                <button
                  type="button"
                  onClick={() => setDetailOpen(false)}
                  className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
