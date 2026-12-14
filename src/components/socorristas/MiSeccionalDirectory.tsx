import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Users,
  LayoutGrid,
  List,
  ChevronRight,
  Phone,
  Droplets,
  ShieldCheck,
  Lock,
  Car,
  Award,
  MapPin,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import {
  BadgeFieldVisibilityConfig,
  BadgeId,
  DEFAULT_INSIGNIAS_CATALOG,
  DEFAULT_PEER_VISIBILITY,
  PeerProfileVisibilityConfig,
  VerificationBadgeDefinition,
  VisibleBadgedElement,
  fetchAllSocorristasInsigniasMap,
  fetchSocorristaProfileSettings,
  fetchVisibleBadgedElements,
} from '../../lib/perfilSocialConfig';
import VerificationBadgesList, { BadgeGlyph } from './VerificationBadgesList';
import SocialPeerProfileView from './SocialPeerProfileView';

export interface SeccionalPeerItem {
  id: number;
  primer_nombre?: string | null;
  segundo_nombre?: string | null;
  primer_apellido?: string | null;
  segundo_apellido?: string | null;
  foto_url?: string | null;
  carnet?: string | null;
  seccional_id?: number | null;
  seccional_nombre?: string | null;
  cargo_institucional?: string | null;
  cargo_administrativo?: string | null;
  segundo_cargo_administrativo?: string | null;
  cargo_jdn?: string | null;
  estado?: string | null;
  telefono?: string | null;
  tipo_sangre?: string | null;
  motorista_autorizado?: boolean | null;
  insignia_ids?: string[];
  visibilidad_insignia?: Partial<BadgeFieldVisibilityConfig>;
}

interface MiSeccionalDirectoryProps {
  /** Si se embebe dentro de MiPerfilSocorrista, oculta la cabecera grande de página */
  embedded?: boolean;
  /** Permite pasar los compañeros ya cargados desde MiPerfilSocorrista */
  preloadedItems?: SeccionalPeerItem[];
  preloadedLoading?: boolean;
  preloadedVisibility?: PeerProfileVisibilityConfig;
  preloadedCatalog?: VerificationBadgeDefinition[];
  seccionalNombreOverride?: string;
  onSelectPeer?: (peerId: number) => void;
}

type DirectoryView = 'cards' | 'list';
type DirectoryScopeTab = 'mi_seccional' | 'referentes';

export default function MiSeccionalDirectory({
  embedded = false,
  preloadedItems,
  preloadedLoading,
  preloadedVisibility,
  preloadedCatalog,
  seccionalNombreOverride,
  onSelectPeer,
}: MiSeccionalDirectoryProps) {
  const { socorristaId, userSeccionalId, userSeccionalNombre } = useAuth();

  const [viewMode, setViewMode] = useState<DirectoryView>(() => {
    try {
      const saved = localStorage.getItem('cvs_mi_seccional_view_mode');
      return saved === 'list' || saved === 'cards' ? saved : 'cards';
    } catch {
      return 'cards';
    }
  });

  const [scopeTab, setScopeTab] = useState<DirectoryScopeTab>('mi_seccional');
  const [searchTerm, setSearchTerm] = useState('');
  const [cargoFilter, setCargoFilter] = useState('todos');
  const [badgeFilter, setBadgeFilter] = useState<string>('todas');

  const [internalItems, setInternalItems] = useState<SeccionalPeerItem[]>([]);
  const [internalLoading, setInternalLoading] = useState(!preloadedItems);
  const [internalVisibility, setInternalVisibility] = useState<PeerProfileVisibilityConfig>({
    ...DEFAULT_PEER_VISIBILITY,
  });
  const [internalCatalog, setInternalCatalog] = useState<VerificationBadgeDefinition[]>(
    DEFAULT_INSIGNIAS_CATALOG
  );
  const [badgedElements, setBadgedElements] = useState<VisibleBadgedElement[]>([]);
  const [resolvedSeccionalName, setResolvedSeccionalName] = useState<string>(
    seccionalNombreOverride || userSeccionalNombre || 'Mi Seccional'
  );
  const [selectedPeerId, setSelectedPeerId] = useState<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('cvs_mi_seccional_view_mode', viewMode);
    } catch {}
  }, [viewMode]);

  const loadStandaloneData = useCallback(async () => {
    const settingsRes = await fetchSocorristaProfileSettings();
    const vis = preloadedVisibility || settingsRes.settings.peer_visibility;
    const cat = preloadedCatalog || settingsRes.settings.insignias_catalog;
    setInternalVisibility(vis);
    setInternalCatalog(cat);

    // Cargar elementos con insignia visibles en "Mi Seccional" (sin invadir la tabla local)
    fetchVisibleBadgedElements('mi_seccional', cat)
      .then((res) => setBadgedElements(res))
      .catch(() => setBadgedElements([]));

    if (preloadedItems !== undefined) return;

    setInternalLoading(true);
    try {
      if (!vis.directorio_seccional_habilitado) {
        setInternalItems([]);
        return;
      }

      // 1. Intentar RPC segura
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_compas_seccional_socorrista');
      if (!rpcErr && rpcData && rpcData.ok && Array.isArray(rpcData.items)) {
        setInternalItems(rpcData.items);
        const firstSec = rpcData.items.find((x: any) => x.seccional_nombre)?.seccional_nombre;
        if (firstSec) setResolvedSeccionalName(firstSec);
        return;
      }

      // 2. Respaldo filtrado a la misma seccional
      let mySecId = userSeccionalId || null;
      if (!mySecId && socorristaId) {
        const { data: me } = await supabase
          .from('socorristas')
          .select('seccional_id, seccionales(nombre)')
          .eq('id', socorristaId)
          .maybeSingle();
        if (me?.seccional_id) mySecId = Number(me.seccional_id);
        const secRel: any = me?.seccionales;
        const secNm = Array.isArray(secRel) ? secRel[0]?.nombre : secRel?.nombre;
        if (secNm) setResolvedSeccionalName(secNm);
      }

      if (!mySecId) {
        setInternalItems([]);
        return;
      }

      const [rowsRes, badgesMapRes] = await Promise.all([
        supabase
          .from('socorristas')
          .select(
            'id, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, foto_url, carnet, seccional_id, cargo_institucional, cargo_administrativo, segundo_cargo_administrativo, estado, telefono, tipo_sangre, motorista_autorizado, seccionales(nombre)'
          )
          .eq('seccional_id', mySecId)
          .ilike('estado', 'activo')
          .order('primer_nombre', { ascending: true }),
        fetchAllSocorristasInsigniasMap(),
      ]);

      const rawRows = (rowsRes.data || []).filter(
        (r: any) => !socorristaId || Number(r.id) !== Number(socorristaId)
      );

      if (rawRows.length > 0) {
        const secRel: any = rawRows[0].seccionales;
        const secNm = Array.isArray(secRel) ? secRel[0]?.nombre : secRel?.nombre;
        if (secNm) setResolvedSeccionalName(secNm);
      }

      setInternalItems(
        rawRows.map((r: any) => {
          const secRel: any = r.seccionales;
          const secNm = Array.isArray(secRel) ? secRel[0]?.nombre : secRel?.nombre;
          return {
            id: Number(r.id),
            primer_nombre: r.primer_nombre,
            segundo_nombre: r.segundo_nombre,
            primer_apellido: r.primer_apellido,
            segundo_apellido: r.segundo_apellido,
            foto_url: vis.foto_perfil ? r.foto_url : null,
            carnet: vis.carnet_numero ? r.carnet : null,
            seccional_id: r.seccional_id,
            seccional_nombre: vis.seccional ? secNm || null : null,
            cargo_institucional: vis.cargo_institucional ? r.cargo_institucional : null,
            cargo_administrativo: vis.cargo_administrativo ? r.cargo_administrativo : null,
            segundo_cargo_administrativo: vis.cargo_administrativo
              ? r.segundo_cargo_administrativo
              : null,
            estado: vis.estado ? r.estado : null,
            telefono: vis.telefono ? r.telefono : null,
            tipo_sangre: vis.tipo_sangre ? r.tipo_sangre : null,
            motorista_autorizado: vis.motorista_autorizado ? r.motorista_autorizado : null,
            insignia_ids: vis.insignias ? badgesMapRes.map[Number(r.id)] || [] : [],
          };
        })
      );
    } catch (err) {
      console.error('Error cargando Mi Seccional:', err);
    } finally {
      setInternalLoading(false);
    }
  }, [preloadedItems, preloadedVisibility, preloadedCatalog, socorristaId, userSeccionalId]);

  useEffect(() => {
    loadStandaloneData();
  }, [loadStandaloneData]);

  const items = preloadedItems ?? internalItems;
  const loading = preloadedLoading ?? internalLoading;
  const visibility = preloadedVisibility ?? internalVisibility;
  const catalog = preloadedCatalog ?? internalCatalog;
  const seccionalNombre = seccionalNombreOverride || resolvedSeccionalName;

  // Insignias habilitadas específicamente para mostrarse en "Mi Seccional"
  const activePublicBadges = useMemo(
    () =>
      catalog.filter(
        (b) => b.enabled && b.visible_otros_usuarios && b.mostrar_en_mi_seccional
      ),
    [catalog]
  );

  // Lista activa según la pestaña elegida (Mi Seccional local vs Referentes Institucionales)
  const activeSourceList: SeccionalPeerItem[] =
    scopeTab === 'referentes' ? badgedElements : items;

  const uniqueCargos = useMemo(() => {
    const set = new Set<string>();
    activeSourceList.forEach((p) => {
      if (p.cargo_institucional) set.add(String(p.cargo_institucional).trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeSourceList]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeSourceList.filter((p) => {
      if (
        scopeTab === 'referentes' &&
        badgeFilter !== 'todas' &&
        !(p.insignia_ids || []).includes(badgeFilter as BadgeId)
      ) {
        return false;
      }
      if (
        cargoFilter !== 'todos' &&
        String(p.cargo_institucional || '').trim() !== cargoFilter
      ) {
        return false;
      }
      if (!q) return true;
      const fullName = [
        p.primer_nombre,
        p.segundo_nombre,
        p.primer_apellido,
        p.segundo_apellido,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return (
        fullName.includes(q) ||
        String(p.carnet || '').toLowerCase().includes(q) ||
        String(p.seccional_nombre || '').toLowerCase().includes(q) ||
        String(p.cargo_institucional || '').toLowerCase().includes(q) ||
        String(p.cargo_administrativo || '').toLowerCase().includes(q)
      );
    });
  }, [activeSourceList, scopeTab, badgeFilter, searchTerm, cargoFilter]);

  const handleOpenPeer = (peerId: number) => {
    if (onSelectPeer) {
      onSelectPeer(peerId);
    } else {
      setSelectedPeerId(peerId);
    }
  };

  if (!onSelectPeer && selectedPeerId !== null) {
    return (
      <SocialPeerProfileView
        targetSocorristaId={selectedPeerId}
        onBack={() => setSelectedPeerId(null)}
      />
    );
  }

  if (!visibility.directorio_seccional_habilitado && badgedElements.length === 0) {
    return (
      <div className="max-w-2xl mx-auto py-8 px-4">
        <div className="bg-white rounded-3xl border border-slate-200/80 p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900">Directorio no habilitado</h2>
          <p className="mt-1.5 text-sm text-slate-500">
            La administración ha desactivado temporalmente la vista de compañeros de seccional.
          </p>
        </div>
      </div>
    );
  }

  const getItemVisibility = (peer: SeccionalPeerItem) => {
    if (scopeTab === 'referentes' && peer.visibilidad_insignia) {
      return {
        ...visibility,
        ...peer.visibilidad_insignia,
      };
    }
    return visibility;
  };

  return (
    <div className={embedded ? 'space-y-3.5' : 'max-w-5xl mx-auto space-y-5 pb-12'}>
      {/* Cabecera solo en modo página completa (/socorristas -> Mi Seccional) */}
      {!embedded && (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {scopeTab === 'referentes'
                  ? 'Directorio Institucional con Insignia'
                  : 'Directorio de Compañeros'}
              </span>
            </div>
            <h1 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 truncate">
              {scopeTab === 'referentes' ? 'Referentes Institucionales' : seccionalNombre}
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500 tabular-nums">
              {loading && scopeTab === 'mi_seccional'
                ? 'Cargando compañeros activos...'
                : scopeTab === 'referentes'
                ? `${filteredItems.length} ${
                    filteredItems.length === 1 ? 'elemento identificado' : 'elementos identificados'
                  } con insignia institucional`
                : `${filteredItems.length} ${
                    filteredItems.length === 1 ? 'elemento activo' : 'elementos activos'
                  } en tu seccional`}
            </p>
          </div>

          {/* Selector Tarjetas / Lista */}
          <div
            role="group"
            aria-label="Modo de visualización"
            className="inline-flex items-center p-1 bg-slate-100 rounded-xl self-start sm:self-auto shrink-0"
          >
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Tarjetas</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Lista</span>
            </button>
          </div>
        </div>
      )}

      {/* Selector institucional no invasivo: Mi Seccional vs Referentes con Insignia */}
      {badgedElements.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto">
            {visibility.directorio_seccional_habilitado && (
              <button
                type="button"
                onClick={() => {
                  setScopeTab('mi_seccional');
                  setCargoFilter('todos');
                }}
                className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                  scopeTab === 'mi_seccional'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Mi Seccional ({items.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setScopeTab('referentes');
                setCargoFilter('todos');
              }}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                scopeTab === 'referentes'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Award className="w-3.5 h-3.5 text-amber-600" />
              <span>Referentes Institucionales ({badgedElements.length})</span>
            </button>
          </div>

          {scopeTab === 'mi_seccional' && (
            <button
              type="button"
              onClick={() => setScopeTab('referentes')}
              className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1">
                {activePublicBadges.slice(0, 4).map((b) => (
                  <BadgeGlyph
                    key={b.id}
                    icono={b.icono}
                    color={b.color}
                    estilo={b.estilo}
                    className="w-4 h-4"
                  />
                ))}
              </span>
              <span>Identificar miembros con insignia</span>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            </button>
          )}
        </div>
      )}

      {/* Filtro rápido por tipo de insignia cuando está en la pestaña Referentes */}
      {scopeTab === 'referentes' && activePublicBadges.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setBadgeFilter('todas')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              badgeFilter === 'todas'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
            }`}
          >
            Todas las insignias
          </button>
          {activePublicBadges.map((b) => {
            const active = badgeFilter === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => setBadgeFilter(b.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                <BadgeGlyph
                  icono={b.icono}
                  color={b.color}
                  estilo={b.estilo}
                  className="w-4 h-4 shrink-0"
                />
                <span>{b.nombre}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Barra de búsqueda + cambio de vista compacto (cuando está embebido) */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="flex-1 bg-white rounded-2xl border border-slate-200/80 px-3.5 py-2.5 flex items-center gap-2.5 focus-within:border-slate-400 transition-colors">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={
              scopeTab === 'referentes'
                ? 'Buscar referente por nombre, carnet, cargo o seccional...'
                : `Buscar por nombre, carnet o cargo en ${seccionalNombre}...`
            }
            className="w-full text-sm bg-transparent outline-none text-slate-900 placeholder:text-slate-400"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="text-xs font-semibold text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
            >
              Limpiar
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 justify-between sm:justify-end">
          {uniqueCargos.length > 1 && (
            <select
              value={cargoFilter}
              onChange={(e) => setCargoFilter(e.target.value)}
              aria-label="Filtrar por cargo"
              className="flex-1 sm:flex-none px-3 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200/80 rounded-2xl outline-none focus:border-slate-400"
            >
              <option value="todos">Todos los cargos</option>
              {uniqueCargos.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}

          {embedded && (
            <div
              role="group"
              aria-label="Modo de vista"
              className="inline-flex items-center p-1 bg-slate-100 rounded-xl shrink-0"
            >
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                title="Vista en tarjetas"
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                title="Vista en lista"
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Estado de carga */}
      {loading && scopeTab === 'mi_seccional' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-36 bg-white rounded-3xl border border-slate-200/80 animate-pulse"
            />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200/80 py-14 px-6 text-center">
          <Users className="w-9 h-9 text-slate-300 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-700">
            {scopeTab === 'referentes'
              ? 'No se encontraron referentes institucionales con ese criterio'
              : 'No se encontraron compañeros con ese filtro'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {scopeTab === 'referentes'
              ? 'Aquí aparecen únicamente los elementos con insignias habilitadas por administración.'
              : `Aquí aparecen únicamente los elementos activos pertenecientes a ${seccionalNombre}.`}
          </p>
        </div>
      ) : viewMode === 'cards' ? (
        /* =============================================================== */
        /* MODO TARJETAS (Mobile-first, limpio, ordenado y fácil de tocar) */
        /* =============================================================== */
        <div
          className={`grid grid-cols-1 ${
            embedded ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
          } gap-3.5`}
        >
          {filteredItems.map((peer) => {
            const effVis = getItemVisibility(peer);
            const pName = [
              peer.primer_nombre,
              peer.segundo_nombre,
              peer.primer_apellido,
              peer.segundo_apellido,
            ]
              .filter(Boolean)
              .join(' ');
            const pInit =
              [peer.primer_nombre?.[0], peer.primer_apellido?.[0]]
                .filter(Boolean)
                .join('')
                .toUpperCase() || 'CV';
            const cargoAdmin = [
              peer.cargo_jdn,
              peer.segundo_cargo_administrativo,
              peer.cargo_administrativo,
            ]
              .filter(Boolean)
              .join(' · ');

            const showQuickFooter =
              (effVis.tipo_sangre && peer.tipo_sangre) ||
              (effVis.telefono && peer.telefono) ||
              (effVis.motorista_autorizado && peer.motorista_autorizado);

            return (
              <div
                key={peer.id}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenPeer(Number(peer.id))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenPeer(Number(peer.id));
                  }
                }}
                className="group bg-white rounded-3xl border border-slate-200/80 hover:border-slate-300 hover:shadow-md p-4 flex flex-col justify-between gap-3 transition-all cursor-pointer active:scale-[0.99] outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
              >
                <div className="flex items-start gap-3.5">
                  {effVis.foto_perfil && peer.foto_url ? (
                    <img
                      src={peer.foto_url}
                      alt={pName}
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 rounded-2xl object-cover border border-slate-200 shrink-0 bg-slate-100"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-100 text-emerald-800 font-bold text-base flex items-center justify-center shrink-0">
                      {pInit}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-sm font-bold text-slate-900 leading-snug break-words">
                        {pName}
                      </h3>
                      {effVis.insignias &&
                        Array.isArray(peer.insignia_ids) &&
                        peer.insignia_ids.length > 0 && (
                          <VerificationBadgesList
                            assignedIds={peer.insignia_ids}
                            catalog={catalog}
                            size="sm"
                          />
                        )}
                    </div>

                    {effVis.carnet_numero && peer.carnet && (
                      <p className="mt-0.5 text-xs font-mono font-semibold text-slate-400 tabular-nums">
                        @{peer.carnet}
                      </p>
                    )}

                    {effVis.cargo_institucional && peer.cargo_institucional && (
                      <p className="mt-1 text-xs font-medium text-slate-600 truncate">
                        {peer.cargo_institucional}
                      </p>
                    )}

                    {effVis.cargo_administrativo && cargoAdmin && (
                      <p className="text-[11px] text-emerald-700 font-semibold truncate">
                        {cargoAdmin}
                      </p>
                    )}
                  </div>
                </div>

                {/* Pie limpio de tarjeta */}
                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <div className="flex items-center gap-2.5 min-w-0 truncate">
                    {scopeTab === 'referentes' && effVis.seccional && peer.seccional_nombre ? (
                      <span className="inline-flex items-center gap-1 font-medium text-slate-500 truncate">
                        <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{peer.seccional_nombre}</span>
                      </span>
                    ) : showQuickFooter ? (
                      <>
                        {effVis.tipo_sangre && peer.tipo_sangre && (
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-600 shrink-0">
                            <Droplets className="w-3 h-3" />
                            {peer.tipo_sangre}
                          </span>
                        )}
                        {effVis.motorista_autorizado && peer.motorista_autorizado && (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 shrink-0">
                            <Car className="w-3 h-3" />
                            Motorista
                          </span>
                        )}
                        {effVis.telefono && peer.telefono && (
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums truncate">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            {peer.telefono}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="truncate text-slate-400">
                        {effVis.seccional ? peer.seccional_nombre || seccionalNombre : 'Perfil social'}
                      </span>
                    )}
                  </div>

                  <span className="inline-flex items-center gap-0.5 font-semibold text-slate-700 group-hover:text-emerald-700 shrink-0">
                    <span>Ver perfil</span>
                    <ChevronRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* =============================================================== */
        /* MODO LISTA SENCILLA Y ORDENADA (Sin columnas administrativas)   */
        /* =============================================================== */
        <div className="bg-white rounded-3xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
          {filteredItems.map((peer) => {
            const effVis = getItemVisibility(peer);
            const pName = [
              peer.primer_nombre,
              peer.segundo_nombre,
              peer.primer_apellido,
              peer.segundo_apellido,
            ]
              .filter(Boolean)
              .join(' ');
            const pInit =
              [peer.primer_nombre?.[0], peer.primer_apellido?.[0]]
                .filter(Boolean)
                .join('')
                .toUpperCase() || 'CV';
            const cargoAdmin = [
              peer.cargo_jdn,
              peer.segundo_cargo_administrativo,
              peer.cargo_administrativo,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <div
                key={peer.id}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenPeer(Number(peer.id))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenPeer(Number(peer.id));
                  }
                }}
                className="px-4 py-3.5 flex items-center gap-3.5 hover:bg-slate-50/80 transition-colors cursor-pointer outline-none focus-visible:bg-slate-50"
              >
                {effVis.foto_perfil && peer.foto_url ? (
                  <img
                    src={peer.foto_url}
                    alt={pName}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-800 font-bold text-xs flex items-center justify-center shrink-0">
                    {pInit}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-bold text-slate-900 truncate">{pName}</span>
                    {effVis.insignias &&
                      Array.isArray(peer.insignia_ids) &&
                      peer.insignia_ids.length > 0 && (
                        <VerificationBadgesList
                          assignedIds={peer.insignia_ids}
                          catalog={catalog}
                          size="sm"
                        />
                      )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 truncate">
                    {[
                      effVis.carnet_numero && peer.carnet ? `@${peer.carnet}` : null,
                      scopeTab === 'referentes' && effVis.seccional && peer.seccional_nombre
                        ? peer.seccional_nombre
                        : null,
                      effVis.cargo_institucional ? peer.cargo_institucional : null,
                      effVis.cargo_administrativo && cargoAdmin ? cargoAdmin : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || seccionalNombre}
                  </p>
                </div>

                <div className="hidden sm:flex items-center gap-3 text-xs text-slate-500 shrink-0">
                  {effVis.tipo_sangre && peer.tipo_sangre && (
                    <span className="font-semibold text-rose-600">{peer.tipo_sangre}</span>
                  )}
                  {effVis.telefono && peer.telefono && (
                    <span className="font-mono tabular-nums">{peer.telefono}</span>
                  )}
                </div>

                <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
