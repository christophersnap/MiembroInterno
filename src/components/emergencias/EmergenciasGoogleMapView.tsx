import React, { useEffect, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import { NormalizedEmergencia } from '../../lib/emergenciasStats';
import { GeoPoint } from '../../lib/elSalvadorGeo';
import { supabase } from '../../lib/supabase';

const ENV_MAPS_API_KEY = (
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || ''
).trim();
let cachedDbMapsApiKey: string | null = null;
let pendingDbMapsApiKey: Promise<string> | null = null;

function sanitizeMapsKey(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
}

async function fetchMapsApiKeyFromSupabase(): Promise<string> {
  if (cachedDbMapsApiKey !== null) return cachedDbMapsApiKey;
  if (!pendingDbMapsApiKey) {
    pendingDbMapsApiKey = (async () => {
      try {
        const { data, error } = await supabase
          .from('configuracion')
          .select('valor')
          .eq('clave', 'google_maps_api_key')
          .maybeSingle();
        if (!error && data?.valor) {
          const clean = sanitizeMapsKey(data.valor);
          if (clean) {
            cachedDbMapsApiKey = clean;
            return clean;
          }
        }
      } catch {
        // Silencioso: se mostrará el respaldo a OpenStreetMap
      }
      cachedDbMapsApiKey = '';
      return '';
    })();
  }
  const result = await pendingDbMapsApiKey;
  pendingDbMapsApiKey = null;
  return result;
}

export interface GoogleMapMappedItem {
  rec: NormalizedEmergencia;
  geo: GeoPoint;
  isNew: boolean;
  isRecent: boolean;
  categoryBucket: 'transito' | 'medicas' | 'rescates' | 'fallecidos' | 'otros';
}

interface EmergenciasGoogleMapViewProps {
  items: GoogleMapMappedItem[];
  selectedId: string | null;
  focusSeq: number;
  resetSeq: number;
  accentColor: string;
  recentHours: number;
  onSelectMarker: (id: string | null) => void;
  onOpenDetail: (item: GoogleMapMappedItem) => void;
  onSwitchToOsm: () => void;
  getPrecisionLabel: (p: GeoPoint['precision']) => string;
}

const EL_SALVADOR_CENTER = { lat: 13.7942, lng: -88.8965 };
const EL_SALVADOR_ZOOM = 9;

const CameraController: React.FC<{
  selectedItem: GoogleMapMappedItem | null;
  focusSeq: number;
  resetSeq: number;
}> = ({ selectedItem, focusSeq, resetSeq }) => {
  const map = useMap();

  useEffect(() => {
    if (!map || focusSeq === 0 || !selectedItem) return;
    const targetZoom =
      selectedItem.geo.precision === 'exact'
        ? 14
        : selectedItem.geo.precision === 'distrito'
        ? 12
        : 11;
    map.panTo({ lat: selectedItem.geo.lat, lng: selectedItem.geo.lng });
    const currentZoom = map.getZoom() ?? EL_SALVADOR_ZOOM;
    if (currentZoom < targetZoom) {
      map.setZoom(targetZoom);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focusSeq]);

  useEffect(() => {
    if (!map || resetSeq === 0) return;
    map.panTo(EL_SALVADOR_CENTER);
    map.setZoom(EL_SALVADOR_ZOOM);
  }, [map, resetSeq]);

  return null;
};

interface EmergenciaMarkerItemProps {
  item: GoogleMapMappedItem;
  isOpen: boolean;
  accentColor: string;
  recentHours: number;
  onOpen: (id: string) => void;
  onClose: () => void;
  onOpenDetail: (item: GoogleMapMappedItem) => void;
  getPrecisionLabel: (p: GeoPoint['precision']) => string;
}

const EmergenciaMarkerItem: React.FC<EmergenciaMarkerItemProps> = ({
  item,
  isOpen,
  accentColor,
  recentHours,
  onOpen,
  onClose,
  onOpenDetail,
  getPrecisionLabel,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const { rec, geo, isNew, isRecent, categoryBucket } = item;

  let dotColor = '#475569';
  let size = 12;
  let ringClass = '';

  if (isNew) {
    dotColor = '#dc2626';
    size = 16;
    ringClass = 'cvs-map-pin-new-ring';
  } else if (isRecent) {
    dotColor = '#059669';
    size = 14;
  } else if (categoryBucket === 'fallecidos') {
    dotColor = '#991b1b';
    size = 13;
  } else if (categoryBucket === 'transito') {
    dotColor = '#d97706';
    size = 12;
  }

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: geo.lat, lng: geo.lng }}
        title={`${rec.tipo || 'Emergencia'} — ${rec.seccional}`}
        zIndex={isNew ? 100 : isRecent ? 50 : 10}
        onClick={() => onOpen(rec.id)}
      >
        <div
          className={ringClass}
          style={{
            width: `${size}px`,
            height: `${size}px`,
            borderRadius: '9999px',
            backgroundColor: dotColor,
            border: '2px solid #ffffff',
            boxShadow: '0 1px 4px rgba(15,23,42,0.42)',
            cursor: 'pointer',
          }}
        />
      </AdvancedMarker>

      {isOpen && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={300}
          onCloseClick={onClose}
        >
          <div className="min-w-[220px] leading-snug text-slate-800">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              {isNew ? (
                <span className="inline-block px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px]">
                  NUEVO
                </span>
              ) : isRecent ? (
                <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
                  RECIENTE ({recentHours}h)
                </span>
              ) : (
                <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold text-[10px]">
                  ANTERIOR
                </span>
              )}
              <span className="text-[10px] text-slate-500 font-mono">
                {rec.fechaISO} {rec.hora24}
              </span>
            </div>

            <div className="font-bold text-xs text-slate-900 mb-1">
              {rec.tipo || 'Emergencia'}
            </div>
            <div className="text-[11px] text-slate-700">
              <span className="font-semibold">Seccional:</span> {rec.seccional}
            </div>
            <div className="text-[11px] text-slate-700">
              <span className="font-semibold">Lugar:</span>{' '}
              {rec.distrito ? `${rec.distrito}, ${rec.departamento}` : rec.departamento}
            </div>
            {rec.equipo && (
              <div className="text-[11px] text-slate-700">
                <span className="font-semibold">Equipo:</span> {rec.equipo}
              </div>
            )}
            {rec.nombrePaciente && (
              <div className="text-[11px] text-slate-700">
                <span className="font-semibold">Paciente:</span> {rec.nombrePaciente}
              </div>
            )}

            <div className="mt-2 pt-1.5 border-t border-slate-200 flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-500">{getPrecisionLabel(geo.precision)}</span>
              <button
                type="button"
                onClick={() => onOpenDetail(item)}
                style={{ backgroundColor: accentColor }}
                className="text-white text-[11px] font-semibold px-2.5 py-1 rounded-md cursor-pointer whitespace-nowrap"
              >
                Ver más
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export default function EmergenciasGoogleMapView({
  items,
  selectedId,
  focusSeq,
  resetSeq,
  accentColor,
  recentHours,
  onSelectMarker,
  onOpenDetail,
  onSwitchToOsm,
  getPrecisionLabel,
}: EmergenciasGoogleMapViewProps) {
  const [apiKey, setApiKey] = useState<string>(
    () => cachedDbMapsApiKey || ENV_MAPS_API_KEY || ''
  );
  const [checkingKey, setCheckingKey] = useState<boolean>(
    () => cachedDbMapsApiKey === null
  );
  const [quotaError, setQuotaError] = useState(false);

  useEffect(() => {
    const onQuota = () => setQuotaError(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    if (cachedDbMapsApiKey !== null) {
      setApiKey(cachedDbMapsApiKey || ENV_MAPS_API_KEY || '');
      setCheckingKey(false);
      return;
    }
    let cancelled = false;
    fetchMapsApiKeyFromSupabase().then((dbKey) => {
      if (cancelled) return;
      setApiKey(dbKey || ENV_MAPS_API_KEY || '');
      setCheckingKey(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (checkingKey) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-50 p-6 text-center gap-2">
        <div
          className="w-6 h-6 rounded-full border-2 border-slate-200 animate-spin"
          style={{ borderTopColor: accentColor }}
        />
        <p className="text-xs font-medium text-slate-600">Cargando Google Maps...</p>
      </div>
    );
  }

  if (!apiKey || quotaError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-50 p-6 text-center gap-3">
        <p className="text-sm font-semibold text-slate-800">
          {quotaError
            ? 'Google Maps rechazó la clave o alcanzó el límite de cuota.'
            : 'Google Maps no tiene una clave configurada en este entorno.'}
        </p>
        <p className="text-xs text-slate-500 max-w-md">
          {quotaError
            ? 'Verifica en Google Cloud Console que la restricción de sitio web incluya este dominio y que Maps JavaScript API esté habilitada.'
            : 'Puedes cambiar instantáneamente a OpenStreetMap gratuito para seguir visualizando todas las emergencias en el mapa.'}
        </p>
        <button
          type="button"
          onClick={onSwitchToOsm}
          style={{ backgroundColor: accentColor }}
          className="px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
        >
          Cambiar a OpenStreetMap (Gratis)
        </button>
      </div>
    );
  }

  const selectedItem = selectedId
    ? items.find((it) => it.rec.id === selectedId) || null
    : null;

  return (
    <div className="w-full h-full">
      <APIProvider
        apiKey={apiKey}
        libraries={['marker']}
        language="es"
        region="SV"
      >
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={EL_SALVADOR_CENTER}
          defaultZoom={EL_SALVADOR_ZOOM}
          gestureHandling="greedy"
          mapTypeControl
          streetViewControl={false}
          fullscreenControl={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
        >
          <CameraController
            selectedItem={selectedItem}
            focusSeq={focusSeq}
            resetSeq={resetSeq}
          />
          {items.map((item) => (
            <EmergenciaMarkerItem
              key={item.rec.id}
              item={item}
              isOpen={selectedId === item.rec.id}
              accentColor={accentColor}
              recentHours={recentHours}
              onOpen={(id) => onSelectMarker(id)}
              onClose={() => onSelectMarker(null)}
              onOpenDetail={onOpenDetail}
              getPrecisionLabel={getPrecisionLabel}
            />
          ))}
        </GoogleMap>
      </APIProvider>
    </div>
  );
}
