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
  X,
  Copy,
  Check,
  Search,
  Layers,
  Eye,
} from 'lucide-react';
import { NormalizedEmergencia, formatGeneroLabel } from '../../lib/emergenciasStats';
import { resolveEmergenciaGeoPoint, GeoPoint } from '../../lib/elSalvadorGeo';
import { MapaTileLayer } from '../../lib/emergenciasReportConfig';
import EmergenciasGoogleMapView from './EmergenciasGoogleMapView';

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
  recentHours?: number;
  recentMaxCount?: number;
  maxMarkers?: number;
  defaultTileLayer?: MapaTileLayer;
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

const EL_SALVADOR_CENTER: [number, number] = [13.7942, -88.8965];
const EL_SALVADOR_ZOOM = 9;

// Capas gratuitas de Leaflet (sin API key). Google Maps se renderiza de forma separada en EmergenciasGoogleMapView.
const LEAFLET_TILE_LAYERS: Record<
  Exclude<MapaTileLayer, 'google'>,
  { label: string; url: string; attribution: string; maxZoom: number; subdomains?: string }
> = {
  osm: {
    label: 'Estándar OSM (Gratis)',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  esri_street: {
    label: 'Calles Esri (Gratis)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 19,
  },
  esri_sat: {
    label: 'Satélite Esri (Gratis)',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
  topo: {
    label: 'Topográfico (Gratis)',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap &copy; OpenTopoMap',
    subdomains: 'abc',
    maxZoom: 17,
  },
};

const HAS_GOOGLE_MAPS_KEY = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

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

function getPrecisionLabel(p: GeoPoint['precision']): string {
  switch (p) {
    case 'exact':
      return 'Coordenada GPS exacta';
    case 'distrito':
      return 'Aproximada por distrito / municipio';
    case 'seccional':
      return 'Aproximada por seccional';
    case 'departamento':
      return 'Aproximada por departamento';
    default:
      return 'Ubicación general El Salvador';
  }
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
  recentHours = 24,
  recentMaxCount = 150,
  maxMarkers = 450,
  defaultTileLayer = 'osm',
}: EmergenciasMapaPanelProps) {
  const [filterMode, setFilterMode] = useState<MapFilterMode>('todos');
  const [tileLayerKey, setTileLayerKey] = useState<MapaTileLayer>(
    defaultTileLayer === 'google' && !HAS_GOOGLE_MAPS_KEY ? 'osm' : defaultTileLayer
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusSeq, setFocusSeq] = useState(0);
  const [resetSeq, setResetSeq] = useState(0);
  const [detailItem, setDetailItem] = useState<MappedItem | null>(null);
  const [rawSearch, setRawSearch] = useState('');
  const [copiedCoords, setCopiedCoords] = useState(false);

  const isGoogleActive = tileLayerKey === 'google' && HAS_GOOGLE_MAPS_KEY;

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const markerByIdRef = useRef<Map<string, L.Marker>>(new Map());
  const itemByIdRef = useRef<Map<string, MappedItem>>(new Map());

  useEffect(() => {
    setTileLayerKey(
      defaultTileLayer === 'google' && !HAS_GOOGLE_MAPS_KEY ? 'osm' : defaultTileLayer
    );
  }, [defaultTileLayer]);

  const safeRecentHours = Math.max(1, Math.min(720, Math.round(recentHours || 24)));
  const safeRecentMax = Math.max(5, Math.min(1000, Math.round(recentMaxCount || 150)));
  const safeMaxMarkers = Math.max(50, Math.min(2000, Math.round(maxMarkers || 450)));

  const labels = customStyle?.customLabels || {};
  const accentColor = customStyle?.accentColor || '#047857';

  const newIdSet = useMemo(() => new Set(newRecordIds), [newRecordIds]);

  const latestDatasetMs = useMemo(() => {
    let max = 0;
    for (const r of records) {
      const t = r.fechaDate ? r.fechaDate.getTime() : 0;
      if (t > max) max = t;
    }
    return max || Date.now();
  }, [records]);

  // Clasificar registros usando la ventana de horas y límite configurados
  const { allMapped, recentPanelItems, truncatedCount, counts } = useMemo(() => {
    const recentCutoffMs = latestDatasetMs - safeRecentHours * 60 * 60 * 1000;
    const sorted = [...records].sort((a, b) => {
      const aNew = newIdSet.has(a.id) ? 1 : 0;
      const bNew = newIdSet.has(b.id) ? 1 : 0;
      if (aNew !== bNew) return bNew - aNew;
      const ta = a.fechaDate ? a.fechaDate.getTime() : 0;
      const tb = b.fechaDate ? b.fechaDate.getTime() : 0;
      return tb - ta;
    });

    // Determinar cuáles entran como "recientes" respetando safeRecentHours y safeRecentMax
    const recentIdSet = new Set<string>();
    let recentAssigned = 0;
    for (const r of sorted) {
      const isNew = newIdSet.has(r.id);
      const ts = r.fechaDate ? r.fechaDate.getTime() : 0;
      const withinHours = ts > 0 && ts >= recentCutoffMs;
      if (isNew || (withinHours && recentAssigned < safeRecentMax)) {
        if (!isNew) recentAssigned++;
        recentIdSet.add(r.id);
      }
    }

    let newCount = 0;
    let transitoCount = 0;
    let medicasCount = 0;
    let rescatesCount = 0;
    let fallecidosCount = 0;

    for (const r of sorted) {
      if (newIdSet.has(r.id)) newCount++;
      const b = classifyBucket(r);
      if (b === 'transito') transitoCount++;
      else if (b === 'medicas') medicasCount++;
      else if (b === 'rescates') rescatesCount++;
      else if (b === 'fallecidos') fallecidosCount++;
    }

    const filteredByMode = sorted.filter((rec) => {
      const isRecentOrNew = recentIdSet.has(rec.id);
      const bucket = classifyBucket(rec);
      switch (filterMode) {
        case 'recientes':
          return isRecentOrNew;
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

    const capped = filteredByMode.slice(0, safeMaxMarkers);
    const items: MappedItem[] = capped.map((rec) => {
      const tsMs = rec.fechaDate ? rec.fechaDate.getTime() : 0;
      const isNew = newIdSet.has(rec.id);
      const isRecent = !isNew && recentIdSet.has(rec.id);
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

    // Panel derecho: mostrar hasta safeRecentMax elementos (priorizando nuevos y recientes)
    const panelItems = items.slice(0, safeRecentMax);

    return {
      allMapped: items,
      recentPanelItems: panelItems,
      truncatedCount: Math.max(0, filteredByMode.length - capped.length),
      counts: {
        total: sorted.length,
        newCount,
        recentCount: recentIdSet.size,
        transitoCount,
        medicasCount,
        rescatesCount,
        fallecidosCount,
      },
    };
  }, [records, newIdSet, latestDatasetMs, filterMode, safeRecentHours, safeRecentMax, safeMaxMarkers]);

  useEffect(() => {
    const map = new Map<string, MappedItem>();
    for (const item of allMapped) map.set(item.rec.id, item);
    itemByIdRef.current = map;
  }, [allMapped]);

  // Inicializar Leaflet solo cuando NO está activo Google Maps
  useEffect(() => {
    if (isGoogleActive) {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        tileLayerRef.current = null;
        markersLayerRef.current = null;
        markerByIdRef.current.clear();
      }
      return;
    }
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: EL_SALVADOR_CENTER,
      zoom: EL_SALVADOR_ZOOM,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    const layerGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markersLayerRef.current = layerGroup;

    // Delegar clic en el botón "Ver más" dentro de cualquier popup de Leaflet
    map.on('popupopen', (e) => {
      const el = e.popup.getElement();
      if (!el) return;
      const btn = el.querySelector('[data-cvs-ver-mas]') as HTMLButtonElement | null;
      if (!btn) return;
      btn.onclick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const recId = btn.getAttribute('data-cvs-ver-mas');
        if (!recId) return;
        const found = itemByIdRef.current.get(recId);
        if (found) {
          setRawSearch('');
          setDetailItem(found);
        }
      };
    });

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 180);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      markerByIdRef.current.clear();
    };
  }, [isGoogleActive]);

  // Actualizar capa base gratuita (Leaflet) cuando cambia tileLayerKey
  useEffect(() => {
    if (isGoogleActive) return;
    const map = mapInstanceRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    const leafletKey = tileLayerKey === 'google' ? 'osm' : tileLayerKey;
    const cfg = LEAFLET_TILE_LAYERS[leafletKey] || LEAFLET_TILE_LAYERS.osm;
    const tl = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
    }).addTo(map);
    tileLayerRef.current = tl;
  }, [tileLayerKey, isGoogleActive]);

  // Reajustar tamaño al cambiar pantalla completa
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

  // Cerrar modal o pantalla completa con Escape
  useEffect(() => {
    if (!isFullscreen && !detailItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (detailItem) {
          setDetailItem(null);
        } else {
          setIsFullscreen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, detailItem]);

  // Renderizar pines en Leaflet
  useEffect(() => {
    if (isGoogleActive) return;
    const layer = markersLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    markerByIdRef.current.clear();

    for (const item of allMapped) {
      const { rec, geo, isNew, isRecent } = item;

      let dotColor = '#475569';
      let size = 10;
      let extraClass = '';

      if (isNew) {
        dotColor = '#dc2626';
        size = 14;
        extraClass = 'cvs-map-pin-new-ring';
      } else if (isRecent) {
        dotColor = '#059669';
        size = 12;
      } else if (item.categoryBucket === 'fallecidos') {
        dotColor = '#991b1b';
        size = 11;
      } else if (item.categoryBucket === 'transito') {
        dotColor = '#d97706';
      }

      const icon = L.divIcon({
        className: 'cvs-leaflet-div-icon',
        html: `<div class="${extraClass}" style="width:${size}px;height:${size}px;border-radius:9999px;background:${dotColor};border:2px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.38);"></div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        popupAnchor: [0, -size / 2],
      });

      const statusBadge = isNew
        ? '<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:#fef2f2;color:#b91c1c;font-weight:700;font-size:10px;border:1px solid #fecaca;">NUEVO</span>'
        : isRecent
        ? `<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:#ecfdf5;color:#047857;font-weight:700;font-size:10px;border:1px solid #a7f3d0;">RECIENTE (${safeRecentHours}h)</span>`
        : '<span style="display:inline-block;padding:1px 6px;border-radius:4px;background:#f1f5f9;color:#475569;font-weight:600;font-size:10px;">ANTERIOR</span>';

      const popupHtml = `
        <div style="min-width:225px;font-family:inherit;line-height:1.4;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;">
            ${statusBadge}
            <span style="font-size:10px;color:#64748b;font-family:monospace;">${escapeHtml(rec.fechaISO)} ${escapeHtml(rec.hora24)}</span>
          </div>
          <div style="font-weight:700;font-size:12.5px;color:#0f172a;margin-bottom:3px;">${escapeHtml(rec.tipo || 'Emergencia')}</div>
          <div style="font-size:11px;color:#334155;"><b>Seccional:</b> ${escapeHtml(rec.seccional)}</div>
          <div style="font-size:11px;color:#334155;"><b>Lugar:</b> ${escapeHtml(rec.distrito ? `${rec.distrito}, ${rec.departamento}` : rec.departamento)}</div>
          ${rec.equipo ? `<div style="font-size:11px;color:#334155;"><b>Equipo:</b> ${escapeHtml(rec.equipo)}</div>` : ''}
          ${rec.nombrePaciente ? `<div style="font-size:11px;color:#334155;"><b>Paciente:</b> ${escapeHtml(rec.nombrePaciente)}</div>` : ''}
          <div style="margin-top:6px;padding-top:6px;border-top:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span style="font-size:10px;color:#64748b;">${escapeHtml(getPrecisionLabel(geo.precision))}</span>
            <button type="button" data-cvs-ver-mas="${escapeHtml(rec.id)}" style="background:${escapeHtml(accentColor)};color:#fff;border:none;border-radius:6px;padding:4px 9px;font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;">
              Ver más
            </button>
          </div>
        </div>
      `;

      const marker = L.marker([geo.lat, geo.lng], { icon })
        .bindPopup(popupHtml, { maxWidth: 300 })
        .on('click', () => setSelectedId(rec.id));

      marker.addTo(layer);
      markerByIdRef.current.set(rec.id, marker);
    }
  }, [allMapped, accentColor, safeRecentHours, isGoogleActive]);

  const handleFocusItem = (item: MappedItem) => {
    setSelectedId(item.rec.id);
    if (isGoogleActive) {
      setFocusSeq((n) => n + 1);
      return;
    }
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
    setSelectedId(null);
    if (isGoogleActive) {
      setResetSeq((n) => n + 1);
      return;
    }
    mapInstanceRef.current?.setView(EL_SALVADOR_CENTER, EL_SALVADOR_ZOOM, { animate: true });
  };

  const handleCopyCoords = async (geo: GeoPoint) => {
    const txt = `${geo.lat.toFixed(6)}, ${geo.lng.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedCoords(true);
      window.setTimeout(() => setCopiedCoords(false), 1800);
    } catch {}
  };

  const detailRawEntries = useMemo(() => {
    if (!detailItem) return [];
    const entries = Object.entries(detailItem.rec.raw || {});
    const q = rawSearch.trim().toLowerCase();
    return entries
      .filter(([k, v]) => {
        if (!q) return true;
        const valStr = typeof v === 'object' ? JSON.stringify(v) : String(v ?? '');
        return k.toLowerCase().includes(q) || valStr.toLowerCase().includes(q);
      })
      .sort((a, b) => a[0].localeCompare(b[0], 'es'));
  }, [detailItem, rawSearch]);

  const filterButtons: Array<{ id: MapFilterMode; label: string; count: number }> = [
    { id: 'todos', label: 'Todos', count: counts.total },
    { id: 'recientes', label: `Recientes (${safeRecentHours}h)`, count: counts.recentCount },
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
    ? 'h-[calc(100vh-205px)] min-h-[420px]'
    : compact
    ? 'h-[370px]'
    : 'h-[540px]';

  return (
    <>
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
              {subtitle} · Ventana recientes: {safeRecentHours}h (máx. {safeRecentMax})
              {lastUpdatedLabel ? ` · ${lastUpdatedLabel}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {/* Selector de proveedor / capa visual */}
            <div className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px]">
              <Layers className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <select
                aria-label="Estilo de mapa"
                value={tileLayerKey}
                onChange={(e) => setTileLayerKey(e.target.value as MapaTileLayer)}
                className="bg-transparent text-slate-700 font-medium focus:outline-none cursor-pointer"
              >
                {HAS_GOOGLE_MAPS_KEY && (
                  <option value="google">Google Maps</option>
                )}
                {(Object.keys(LEAFLET_TILE_LAYERS) as Array<Exclude<MapaTileLayer, 'google'>>).map((k) => (
                  <option key={k} value={k}>
                    {LEAFLET_TILE_LAYERS[k].label}
                  </option>
                ))}
              </select>
            </div>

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
              Recientes ({safeRecentHours}h)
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

        {/* Mapa izquierda (~68%) + Panel de Nuevos/Recientes derecha (~32%) */}
        <div className={`grid grid-cols-1 lg:grid-cols-12 gap-3.5 ${isFullscreen ? 'flex-1 min-h-0' : ''}`}>
          <div
            className={`lg:col-span-8 relative rounded-xl border border-slate-200 overflow-hidden bg-slate-100 ${mapHeightClass}`}
          >
            {isGoogleActive ? (
              <EmergenciasGoogleMapView
                items={allMapped}
                selectedId={selectedId}
                focusSeq={focusSeq}
                resetSeq={resetSeq}
                accentColor={accentColor}
                recentHours={safeRecentHours}
                onSelectMarker={(id) => setSelectedId(id)}
                onOpenDetail={(gmItem) => {
                  const found = itemByIdRef.current.get(gmItem.rec.id);
                  if (found) {
                    setRawSearch('');
                    setDetailItem(found);
                  }
                }}
                onSwitchToOsm={() => setTileLayerKey('osm')}
                getPrecisionLabel={getPrecisionLabel}
              />
            ) : (
              <div ref={mapContainerRef} className="w-full h-full" />
            )}
            {truncatedCount > 0 && (
              <div className="absolute bottom-2 left-2 z-[400] px-2.5 py-1 rounded-md bg-white/95 border border-slate-200 text-[10px] text-slate-600 shadow-xs">
                Mostrando los {safeMaxMarkers.toLocaleString('es-SV')} pines más recientes ({truncatedCount.toLocaleString('es-SV')} anteriores omitidos).
              </div>
            )}
          </div>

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
                  Mostrando hasta {safeRecentMax} · Clic para ubicar o Ver más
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
                {recentPanelItems.length.toLocaleString('es-SV')}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70">
              {recentPanelItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  {labels.emptyText || 'Sin emergencias registradas para este filtro.'}
                </div>
              ) : (
                recentPanelItems.map((item) => {
                  const { rec, isNew, isRecent, geo } = item;
                  const isSelected = selectedId === rec.id;
                  return (
                    <div
                      key={rec.id}
                      onClick={() => handleFocusItem(item)}
                      className={`px-3.5 py-2.5 transition-colors cursor-pointer space-y-1 ${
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
                            {isNew ? 'Nuevo' : isRecent ? `Reciente (${safeRecentHours}h)` : 'Anterior'}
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
                        <div className="flex items-center gap-1.5 shrink-0">
                          {geo.precision === 'exact' && (
                            <span className="text-[10px] font-semibold text-emerald-700">GPS</span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRawSearch('');
                              setDetailItem(item);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                          >
                            <Eye className="w-2.5 h-2.5" />
                            Ver más
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      </section>

      {/* Modal de reporte completo (todos los campos recibidos de la base/API) */}
      {detailItem && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header del modal */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70 shrink-0">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                      detailItem.isNew
                        ? 'bg-rose-100 text-rose-800'
                        : detailItem.isRecent
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {detailItem.isNew
                      ? 'Nuevo ingreso'
                      : detailItem.isRecent
                      ? `Reciente (${safeRecentHours}h)`
                      : 'Registro anterior'}
                  </span>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    ID: {detailItem.rec.id}
                  </span>
                  <span className="text-xs font-mono text-slate-600 tabular-nums">
                    {detailItem.rec.fechaISO} {detailItem.rec.hora24}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  {detailItem.rec.tipo || 'Emergencia atendida'}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer shrink-0"
                aria-label="Cerrar reporte detallado"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Contenido */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Resumen estructurado */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-0.5">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Categoría operativa</p>
                  <p className="font-semibold text-slate-900">{detailItem.rec.categoriaOperativa || '—'}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-0.5">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Condición de atención</p>
                  <p className="font-semibold text-slate-900">{detailItem.rec.condicionAtencion || '—'}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-0.5">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Seccional</p>
                  <p className="font-semibold text-slate-900">{detailItem.rec.seccional || '—'}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-0.5">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Departamento / Distrito</p>
                  <p className="font-semibold text-slate-900">
                    {detailItem.rec.departamento || '—'}
                    {detailItem.rec.distrito ? ` — ${detailItem.rec.distrito}` : ''}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-0.5">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Equipo / Unidad</p>
                  <p className="font-semibold text-slate-900">{detailItem.rec.equipo || '—'}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-0.5">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Paciente</p>
                  <p className="font-semibold text-slate-900">{detailItem.rec.nombrePaciente || 'No registrado'}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-0.5">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Edad y grupo etario</p>
                  <p className="font-semibold text-slate-900">
                    {detailItem.rec.edadNum !== null ? `${detailItem.rec.edadNum} años` : detailItem.rec.edadRaw || '—'} ·{' '}
                    <span className="font-normal text-slate-600">{detailItem.rec.grupoEtario}</span>
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-0.5">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Género</p>
                  <p className="font-semibold text-slate-900">{formatGeneroLabel(detailItem.rec.genero)}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-0.5">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Ubicación geográfica</p>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-slate-800 truncate">
                      {detailItem.geo.lat.toFixed(5)}, {detailItem.geo.lng.toFixed(5)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCoords(detailItem.geo)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer shrink-0"
                    >
                      {copiedCoords ? <Check className="w-2.5 h-2.5 text-emerald-700" /> : <Copy className="w-2.5 h-2.5" />}
                      {copiedCoords ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500">{getPrecisionLabel(detailItem.geo.precision)}</p>
                </div>
              </div>

              {detailItem.rec.descripcion && (
                <div className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200/70 space-y-1">
                  <p className="text-[10px] font-semibold text-emerald-800 uppercase">Observaciones / Descripción</p>
                  <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                    {detailItem.rec.descripcion}
                  </p>
                </div>
              )}

              {/* Todos los campos recibidos de la consulta a la base/API */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">
                      Todos los campos recibidos de la base / API ({Object.keys(detailItem.rec.raw || {}).length})
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Registro íntegro tal como lo devuelve la consulta sin omitir columnas.
                    </p>
                  </div>
                  <div className="relative min-w-[190px]">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={rawSearch}
                      onChange={(e) => setRawSearch(e.target.value)}
                      placeholder="Filtrar campo..."
                      className="w-full pl-7 pr-2.5 py-1 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="px-3.5 py-2 text-[10px] font-semibold text-slate-600 uppercase w-2/5">
                          Campo (columna API)
                        </th>
                        <th className="px-3.5 py-2 text-[10px] font-semibold text-slate-600 uppercase">
                          Valor recibido
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailRawEntries.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="px-3.5 py-6 text-center text-slate-500">
                            No hay campos que coincidan con el filtro.
                          </td>
                        </tr>
                      ) : (
                        detailRawEntries.map(([k, v]) => {
                          const display =
                            v === null || v === undefined || String(v).trim() === ''
                              ? '—'
                              : typeof v === 'object'
                              ? JSON.stringify(v, null, 2)
                              : String(v);
                          return (
                            <tr key={k} className="hover:bg-slate-50/70">
                              <td className="px-3.5 py-2 font-mono text-[11px] font-medium text-slate-700 align-top break-words">
                                {k}
                              </td>
                              <td className="px-3.5 py-2 text-[11px] text-slate-900 align-top break-words whitespace-pre-wrap">
                                {display}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cerrar reporte
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
