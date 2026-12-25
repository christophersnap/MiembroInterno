import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Maximize2,
  Minimize2,
  RefreshCw,
  MapPin,
  Clock,
  Navigation,
  Sparkles,
} from 'lucide-react';
import { NormalizedEmergencia } from '../../lib/emergenciasStats';
import { resolveEmergenciaGeoPoint, GeoPoint } from '../../lib/elSalvadorGeo';

export interface MapaCustomStyle {
  bgColor?: string;
  borderColor?: string;
  titleColor?: string;
  subtitleColor?: string;
  accentColor?: string;
  accentTextColor?: string;
  innerCardBg?: string;
  innerTitleColor?: string;
  innerValueColor?: string;
  customLabels?: Record<string, string>;
}

interface EmergenciasMapaPanelProps {
  records: NormalizedEmergencia[];
  newRecordIds?: string[];
  title?: string;
  subtitle?: string;
  compact?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  lastUpdatedLabel?: string;
  customStyle?: MapaCustomStyle;
}

type MapFilterMode =
  | 'todos'
  | 'recientes'
  | 'transito'
  | 'medicas'
  | 'rescates'
  | 'fallecidos';

interface MappedItem {
  rec: NormalizedEmergencia;
  geo: GeoPoint;
  isNew: boolean;
  isRecent: boolean;
  tsMs: number;
  categoryBucket: 'transito' | 'medicas' | 'rescates' | 'fallecidos' | 'otros';
}

const MAX_MARKERS = 450;
const EL_SALVADOR_CENTER: [number, number] = [13.7942, -88.8965];
const EL_SALVADOR_ZOOM = 9;

function normStr(v: string): string {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function classifyBucket(rec: NormalizedEmergencia): MappedItem['categoryBucket'] {
  if (rec.condicionAtencion === 'Fallecido / Recuperación' || rec.fallecidos > 0) {
    return 'fallecidos';
  }
  const hay = normStr(`${rec.categoriaOperativa} ${rec.tipo} ${rec.subtipo}`);
  if (
    hay.includes('transito') ||
    hay.includes('atropell') ||
    hay.includes('vehic') ||
    hay.includes('motocicl') ||
    hay.includes('colis')
  ) {
    return 'transito';
  }
  if (hay.includes('rescate') || hay.includes('incendio') || hay.includes('quema')) {
    return 'rescates';
  }
  if (hay.includes('medic') || hay.includes('gineco') || hay.includes('intoxic')) {
    return 'medicas';
  }
  return 'otros';
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export default function EmergenciasMapaPanel({
  records,
  newRecordIds = [],
  title = 'Mapa Geográfico en Vivo',
  subtitle = 'Distribución territorial de emergencias en El Salvador',
  compact = false,
  onRefresh,
  refreshing = false,
  lastUpdatedLabel,
  customStyle,
}: EmergenciasMapaPanelProps) {
  const [filterMode, setFilterMode] = useState<MapFilterMode>('todos');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const markerByIdRef = useRef<Map<string, L.Marker>>(new Map());

  const labels = customStyle?.customLabels || {};
  const accentColor = customStyle?.accentColor || '#047857';

  const newIdSet = useMemo(() => new Set(newRecordIds), [newRecordIds]);

  // Determinar referencia temporal (timestamp más alto del dataset o ahora)
  const latestDatasetMs = useMemo(() => {
    let max = 0;
    for (const r of records) {
      const t = r.fechaDate ? r.fechaDate.getTime() : 0;
      if (t > max) max = t;
    }
    return max || Date.now();
  }, [records]);

  // Mapear y ordenar: nuevos primero, luego más recientes
  const { allMapped, truncatedCount, counts } = useMemo(() => {
    const recentCutoffMs = latestDatasetMs - 24 * 60 * 60 * 1000;
    const sorted = [...records].sort((a, b) => {
      const aNew = newIdSet.has(a.id) ? 1 : 0;
      const bNew = newIdSet.has(b.id) ? 1 : 0;
      if (aNew !== bNew) return bNew - aNew;
      const ta = a.fechaDate ? a.fechaDate.getTime() : 0;
      const tb = b.fechaDate ? b.fechaDate.getTime() : 0;
      return tb - ta;
    });

    const filteredByMode = sorted.filter((rec) => {
      const isNew = newIdSet.has(rec.id);
      const ts = rec.fechaDate ? rec.fechaDate.getTime() : 0;
      const isRecent = isNew || (ts > 0 && ts >= recentCutoffMs);
      const bucket = classifyBucket(rec);
      switch (filterMode) {
        case 'recientes':
          return isRecent;
        case 'transito':
          return bucket === 'transito';
        case 'medicas':
          return bucket === 'medicas';
        case 'rescates':
          return bucket === 'rescates';
        case 'fallecidos':
          return bucket === 'fallecidos';
        case 'todos':
        default:
          return true;
      }
    });

    // Contadores globales sobre el filtro recibido
    let newCount = 0;
    let recentCount = 0;
    let transitoCount = 0;
    let medicasCount = 0;
    let rescatesCount = 0;
    let fallecidosCount = 0;

    for (const r of sorted) {
      const isNew = newIdSet.has(r.id);
      const ts = r.fechaDate ? r.fechaDate.getTime() : 0;
      if (isNew) newCount++;
      if (isNew || (ts > 0 && ts >= recentCutoffMs)) recentCount++;
      const b = classifyBucket(r);
      if (b === 'transito') transitoCount++;
      else if (b === 'medicas') medicasCount++;
      else if (b === 'rescates') rescatesCount++;
      else if (b === 'fallecidos') fallecidosCount++;
    }

    const capped = filteredByMode.slice(0, MAX_MARKERS);
    const items: MappedItem[] = capped.map((rec) => {
      const tsMs = rec.fechaDate ? rec.fechaDate.getTime() : 0;
      const isNew = newIdSet.has(rec.id);
      const isRecent = !isNew && tsMs > 0 && tsMs >= recentCutoffMs;
      const geo = resolveEmergenciaGeoPoint({
        id: rec.id,
        departamento: rec.departamento,
        distrito: rec.distrito,
        seccional: rec.seccional,
        ubicacion: rec.ubicacion,
        raw: rec.raw,
      });
      return {
        rec,
        geo,
        isNew,
        isRecent,
        tsMs,
        categoryBucket: classifyBucket(rec),
      };
    });

    return {
      allMapped: items,
      truncatedCount: Math.max(0, filteredByMode.length - capped.length),
      counts: {
        total: sorted.length,
        newCount,
        recentCount,
        transitoCount,
        medicasCount,
        rescatesCount,
        fallecidosCount,
      },
    };
  }, [records, newIdSet, latestDatasetMs, filterMode]);

  // Inicializar Leaflet una sola vez
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: EL_SALVADOR_CENTER,
      zoom: EL_SALVADOR_ZOOM,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markersLayerRef.current = layerGroup;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 180);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      markerByIdRef.current.clear();
    };
  }, []);

  // Reajustar tamaño al cambiar a/desde pantalla completa
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const t1 = window.setTimeout(() => map.invalidateSize(), 60);
    const t2 = window.setTimeout(() => map.invalidateSize(), 260);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isFullscreen]);

  // Cerrar pantalla completa con Escape
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  // Renderizar marcadores cuando cambian los datos
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    markerByIdRef.current.clear();

    for (const item of allMapped) {
      const { rec, geo, isNew, isRecent } = item;

      let dotColor = '#475569'; // anteriores: pizarra/gris azulado
      let size = 10;
      let borderColor = '#ffffff';
      let extraClass = '';

      if (isNew) {
        dotColor = '#dc2626'; // nuevos tras actualizar: rojo vivo con anillo pulsante
        size = 14;
        extraClass = 'cvs-map-pin-new-ring';
      } else if (isRecent) {
        dotColor = '#059669'; // recientes (últimas 24h)
        size = 12;
      } else if (item.categoryBucket === 'fallecidos') {
        dotColor = '#991b1b';
        size = 11;
      } else if (item.categoryBucket === 'transito') {
        dotColor = '#d97706';
      }

      const icon = L.divIcon({
        className: 'cvs-leaflet-div-icon',
        html: `<div class="${extraClass}" style="width:${size}px;height:${size}px;border-radius:9999px;background:${dotColor};border:2px solid ${borderColor};box-shadow:0 1px 4px rgba(15,23,42,0.35);"></div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        popupAnchor: [0, -size / 2],
      });

      const statusBadge = isNew
        ? '<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:#fef2f2;color:#b91c1c;font-weight:700;font-size:10px;border:1px solid #fecaca;">NUEVO</span>'
        : isRecent
        ? '<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:#ecfdf5;color:#047857;font-weight:700;font-size:10px;border:1px solid #a7f3d0;">RECIENTE</span>'
        : '<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:#f1f5f9;color:#475569;font-weight:600;font-size:10px;">ANTERIOR</span>';

      const precisionText =
        geo.precision === 'exact'
          ? 'GPS exacto'
          : geo.precision === 'distrito'
          ? 'Aprox. por distrito'
          : geo.precision === 'seccional'
          ? 'Aprox. por seccional'
          : geo.precision === 'departamento'
          ? 'Aprox. por departamento'
          : 'Ubicación general SV';

      const popupHtml = `
        <div style="min-width:210px;font-family:inherit;line-height:1.35;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
            ${statusBadge}
            <span style="font-size:10px;color:#64748b;font-family:monospace;">${escapeHtml(rec.fechaISO)} ${escapeHtml(rec.hora24)}</span>
          </div>
          <div style="font-weight:700;font-size:12px;color:#0f172a;margin-bottom:2px;">${escapeHtml(rec.tipo || 'Emergencia')}</div>
          <div style="font-size:11px;color:#334155;"><b>Seccional:</b> ${escapeHtml(rec.seccional)}</div>
          <div style="font-size:11px;color:#334155;"><b>Lugar:</b> ${escapeHtml(rec.distrito ? `${rec.distrito}, ${rec.departamento}` : rec.departamento)}</div>
          ${rec.equipo ? `<div style="font-size:11px;color:#334155;"><b>Equipo:</b> ${escapeHtml(rec.equipo)}</div>` : ''}
          <div style="margin-top:4px;font-size:10px;color:#64748b;">Ref.: ${escapeHtml(precisionText)}</div>
        </div>
      `;

      const marker = L.marker([geo.lat, geo.lng], { icon })
        .bindPopup(popupHtml, { maxWidth: 280 })
        .on('click', () => setSelectedId(rec.id));

      marker.addTo(layer);
      markerByIdRef.current.set(rec.id, marker);
    }
  }, [allMapped]);

  const handleFocusItem = (item: MappedItem) => {
    setSelectedId(item.rec.id);
    const map = mapInstanceRef.current;
    const marker = markerByIdRef.current.get(item.rec.id);
    if (!map) return;
    const targetZoom = item.geo.precision === 'exact' ? 14 : item.geo.precision === 'distrito' ? 12 : 11;
    map.setView([item.geo.lat, item.geo.lng], Math.max(map.getZoom(), targetZoom), {
      animate: true,
    });
    if (marker) {
      window.setTimeout(() => marker.openPopup(), 220);
    }
  };

  const handleResetView = () => {
    mapInstanceRef.current?.setView(EL_SALVADOR_CENTER, EL_SALVADOR_ZOOM, { animate: true });
    setSelectedId(null);
  };

  const listItems = useMemo(() => allMapped.slice(0, 60), [allMapped]);

  const filterButtons: Array<{ id: MapFilterMode; label: string; count: number }> = [
    { id: 'todos', label: 'Todos', count: counts.total },
    { id: 'recientes', label: 'Nuevos / Recientes', count: counts.recentCount },
    { id: 'transito', label: 'Tránsito', count: counts.transitoCount },
    { id: 'medicas', label: 'Médicas', count: counts.medicasCount },
    { id: 'rescates', label: 'Rescates / Inc.', count: counts.rescatesCount },
    { id: 'fallecidos', label: 'Fallecidos', count: counts.fallecidosCount },
  ];

  const containerStyle: React.CSSProperties = {
    ...(customStyle?.bgColor ? { backgroundColor: customStyle.bgColor } : {}),
    ...(customStyle?.borderColor ? { borderColor: customStyle.borderColor } : {}),
  };

  const innerCardStyle: React.CSSProperties = {
    ...(customStyle?.innerCardBg ? { backgroundColor: customStyle.innerCardBg } : {}),
    ...(customStyle?.borderColor ? { borderColor: customStyle.borderColor } : {}),
  };

  const mapHeightClass = isFullscreen
    ? 'h-[calc(100vh-195px)] min-h-[420px]'
    : compact
    ? 'h-[360px]'
    : 'h-[520px]';

  return (
    <section
      style={containerStyle}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-white flex flex-col p-4 sm:p-5 gap-3 overflow-hidden'
          : 'bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3.5'
      }
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-3 shrink-0">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
            <h2
              className="text-base font-bold text-slate-900 truncate"
              style={customStyle?.titleColor ? { color: customStyle.titleColor } : undefined}
            >
              {title}
            </h2>
            {counts.newCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold tabular-nums">
                <Sparkles className="w-3 h-3" />
                {counts.newCount} nuevo{counts.newCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <p
            className="text-xs text-slate-500"
            style={customStyle?.subtitleColor ? { color: customStyle.subtitleColor } : undefined}
          >
            {subtitle}
            {lastUpdatedLabel ? ` · ${lastUpdatedLabel}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            title="Centrar mapa en El Salvador"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Centrar SV</span>
          </button>

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold rounded-lg transition-colors cursor-pointer text-white"
            style={{
              backgroundColor: accentColor,
              color: customStyle?.accentTextColor || '#ffffff',
            }}
            title={isFullscreen ? 'Salir de pantalla completa (Esc)' : 'Ver mapa en pantalla completa'}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Salir</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Pantalla completa</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Filtros rápidos + Leyenda */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          {filterButtons.map((btn) => {
            const active = filterMode === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilterMode(btn.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
                  active
                    ? 'text-white border-transparent'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: accentColor,
                        color: customStyle?.accentTextColor || '#ffffff',
                      }
                    : undefined
                }
              >
                {btn.label} ({btn.count.toLocaleString('es-SV')})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" />
            Nuevos
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
            Recientes (24h)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
            Tránsito
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-600 inline-block" />
            Anteriores
          </span>
        </div>
      </div>

      {/* Bloque principal: Mapa izquierda (~68%) + Panel de Nuevos/Recientes derecha (~32%) */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 gap-3.5 ${isFullscreen ? 'flex-1 min-h-0' : ''}`}>
        {/* Mapa Leaflet */}
        <div
          className={`lg:col-span-8 relative rounded-xl border border-slate-200 overflow-hidden bg-slate-100 ${mapHeightClass}`}
        >
          <div ref={mapContainerRef} className="w-full h-full" />
          {truncatedCount > 0 && (
            <div className="absolute bottom-2 left-2 z-[400] px-2.5 py-1 rounded-md bg-white/95 border border-slate-200 text-[10px] text-slate-600 shadow-xs">
              Mostrando los {MAX_MARKERS} casos más recientes ({truncatedCount.toLocaleString('es-SV')} anteriores omitidos en pines).
            </div>
          )}
        </div>

        {/* Panel derecho: Nuevos y Recientes */}
        <aside
          style={innerCardStyle}
          className={`lg:col-span-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col overflow-hidden ${mapHeightClass}`}
        >
          <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h3
                className="text-xs font-bold text-slate-900 truncate"
                style={
                  customStyle?.innerTitleColor
                    ? { color: customStyle.innerTitleColor }
                    : undefined
                }
              >
                {labels.nuevosTitle || 'Nuevos y Recientes'}
              </h3>
              <p className="text-[10px] text-slate-500">
                Haz clic en un registro para ubicarlo en el mapa
              </p>
            </div>
            <span
              className="text-[11px] font-mono font-bold tabular-nums shrink-0"
              style={
                customStyle?.innerValueColor
                  ? { color: customStyle.innerValueColor }
                  : { color: accentColor }
              }
            >
              {allMapped.length.toLocaleString('es-SV')}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70">
            {listItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {labels.emptyText || 'Sin emergencias registradas para este filtro.'}
              </div>
            ) : (
              listItems.map((item) => {
                const { rec, isNew, isRecent, geo } = item;
                const isSelected = selectedId === rec.id;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => handleFocusItem(item)}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer space-y-1 ${
                      isSelected
                        ? 'bg-emerald-50'
                        : isNew
                        ? 'bg-rose-50/70 hover:bg-rose-50'
                        : 'hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isNew
                              ? 'bg-red-600'
                              : isRecent
                              ? 'bg-emerald-600'
                              : item.categoryBucket === 'transito'
                              ? 'bg-amber-600'
                              : 'bg-slate-400'
                          }`}
                        />
                        <span className="text-[10px] font-bold uppercase tracking-wide text-slate-700 truncate">
                          {isNew ? 'Nuevo' : isRecent ? 'Reciente' : 'Anterior'}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                        <Clock className="w-2.5 h-2.5" />
                        {rec.fechaISO} {rec.hora24}
                      </span>
                    </div>

                    <p
                      className="text-xs font-semibold text-slate-900 line-clamp-1"
                      style={
                        customStyle?.innerTitleColor
                          ? { color: customStyle.innerTitleColor }
                          : undefined
                      }
                    >
                      {rec.tipo || 'Emergencia'}
                    </p>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="truncate">
                        {rec.seccional}
                        {rec.distrito ? ` · ${rec.distrito}` : rec.departamento ? ` · ${rec.departamento}` : ''}
                      </span>
                      {geo.precision === 'exact' && (
                        <span className="text-[10px] font-semibold text-emerald-700 shrink-0">
                          GPS
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
