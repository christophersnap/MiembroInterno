import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  IdCard,
  Search,
  Filter,
  Eye,
  Edit3,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Calendar,
  Building2,
  User,
  RefreshCw,
  X,
  Check,
  FileSpreadsheet,
  Camera,
  MessageSquare,
  ZoomIn,
  ImagePlus,
  CheckCheck,
  Crop,
  ScanFace,
  AlertCircle,
  Ban,
  Lock,
  Wrench,
  RotateCcw,
  ArrowUpDown,
  History,
  ArrowRight,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { logActivity } from '../../lib/logger';
import SmartStorageImage from '../common/SmartStorageImage';
import PaginationBar from '../common/PaginationBar';
import { fetchSeccionalesSafe } from '../../utils/seccionales';
import CarnetPhotoCaptureModal, { CarnetPhotoReadyMeta } from '../common/CarnetPhotoCaptureModal';
import CorregirSolicitudCarnetModal from './CorregirSolicitudCarnetModal';
import {
  uploadCarnetPhotoWithFallback,
  validateSocorristaNameForCarnet,
  isCompletedCarnetEstado,
  isCancelledCarnetEstado,
  isClosedCarnetEstado,
  isAcceptedCarnetEstado,
  cancelCarnetSolicitudSafe,
} from '../../utils/solicitudesCarnet';
import {
  formatFechaHoraSV,
  formatFechaSV,
  getElSalvadorIsoTimestamp,
  getElSalvadorMonthString,
} from '../../utils/dateUtils';
import {
  useSolicitudReadTracker,
  publishModuleUnreadCount,
  getCarnetReadTrackingKey,
} from '../../utils/solicitudReadTracker';
import {
  analyzeCarnetPhoto,
  loadImageSafelyAsDataUrl,
  CarnetPhotoAnalysis,
} from '../../utils/carnetPhotoAnalyzer';
import SolicitudReactivacionModal, {
  SolicitudReactivacionTarget,
} from './SolicitudReactivacionModal';
import {
  SolicitudEstadoHistorialEntry,
  appendCarnetHistorialEntry,
  buildCarnetSolicitudTimeline,
  extractCarnetObservacionesHistorial,
  isLikelyAdminIdentity,
  normalizeSolicitudHistorial,
  resolveCarnetActor,
  sanitizeCarnetActorName,
} from '../../utils/solicitudHistorial';

export interface SolicitudCarnetRecord {
  id: number | string;
  socorrista_id: number;
  socorrista_nombre: string;
  primer_nombre?: string | null;
  segundo_nombre?: string | null;
  primer_apellido?: string | null;
  segundo_apellido?: string | null;
  carnet: string;
  cargo_institucional?: string | null;
  especialidades?: string[];
  seccional_id: number | null;
  seccional_nombre: string;
  tipo_solicitud: string;
  motivo: string | null;
  detalles_motivo: string | null;
  foto_url: string | null;
  socorrista_foto_actual?: string | null;
  observaciones: string | null;
  ultima_observacion?: string | null;
  ultima_observacion_at?: string | null;
  ultima_observacion_por?: string | null;
  fue_observada?: boolean;
  total_observaciones?: number;
  total_correcciones?: number;
  historial_estados?: SolicitudEstadoHistorialEntry[];
  nota_correccion?: string | null;
  fecha_correccion?: string | null;
  motivo_cancelacion?: string | null;
  fecha_cancelacion?: string | null;
  cancelado_por?: string | null;
  solicitado_por: string;
  solicitado_por_email: string | null;
  revisado_por: string | null;
  fecha_revision: string | null;
  estado_solicitud: string;
  fecha_solicitud: string;
  fecha_solicitud_original?: string | null;
  lote_id?: string | null;
  es_lote?: boolean;
  reactivacion_solicitada?: boolean | null;
  reactivacion_motivo?: string | null;
  reactivacion_solicitada_por?: string | null;
  reactivacion_solicitada_at?: string | null;
  source: 'db' | 'config';
  config_clave?: string;
  raw_config?: Record<string, any>;
}

function normalizeEspecialidadesList(rawEsp: unknown, fallbackSec?: unknown): string[] {
  const parseAny = (val: unknown): string[] => {
    if (!val) return [];
    if (Array.isArray(val)) {
      return val.map((v) => String(v || '').trim()).filter(Boolean);
    }
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return [];
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) return parsed.map((v) => String(v || '').trim()).filter(Boolean);
        } catch {}
      }
      return trimmed
        .split(/[,;|]/)
        .map((v) => v.trim())
        .filter(Boolean);
    }
    return [];
  };
  const primary = parseAny(rawEsp);
  if (primary.length > 0) return Array.from(new Set(primary));
  return Array.from(new Set(parseAny(fallbackSec)));
}

const ESTADOS_CARNET = [
  'Pendiente',
  'En revisión',
  'Observada',
  'Aprobada',
  'En impresión',
  'Lista para entrega',
  'Completado',
  'Completada',
  'Finalizada',
  'Rechazada',
  'Cancelada',
];

function getWeekDateRange(weekStr: string): { start: Date; end: Date; label: string } | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekStr);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(year, 0, 4);
  const jan4Day = jan4.getDay() || 7;
  const mondayWeek1 = new Date(jan4);
  mondayWeek1.setDate(jan4.getDate() - (jan4Day - 1));
  const start = new Date(mondayWeek1);
  start.setDate(mondayWeek1.getDate() + (week - 1) * 7);
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  end.setHours(23, 59, 59, 999);

  const fmt = (d: Date) =>
    `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  return { start, end, label: `Lun ${fmt(start)} - Dom ${fmt(end)}` };
}

export default function SolicitudesCarnetTab() {
  const {
    user,
    userName,
    role,
    socorristaId,
    socorristaCarnet,
    permissions,
    userSeccionalId,
    userSeccionalNombre,
    directorSeccionalId,
    getModuleScope,
    getModuleSeccionalIds,
  } = useAuth();

  const isAdmin = role === 'admin' || role === 'superadmin';
  const scope = getModuleScope('solicitudes_carnet');
  const allowedSeccionalIds = getModuleSeccionalIds('solicitudes_carnet');
  const canEdit = isAdmin || Boolean(permissions?.edit_solicitudes_carnet);
  const canCorrect = isAdmin || canEdit || Boolean(permissions?.corregir_solicitudes_carnet);
  const canReactivate = isAdmin || Boolean(permissions?.reactivar_solicitudes);
  const effectiveSeccionalId = directorSeccionalId || userSeccionalId;
  const { isCarnetUnread, markCarnetAsRead, markManyAsRead } = useSolicitudReadTracker(user?.id);

  // Identidad pública del actor para solicitudes de carnet: si es admin, SIEMPRE 'Admin' y sin correo
  const currentCarnetActor = useMemo(
    () =>
      resolveCarnetActor({
        role,
        userName,
        userEmail: user?.email,
        fallback: isAdmin ? 'Admin' : 'Solicitante',
      }),
    [role, userName, user?.email, isAdmin]
  );

  const currentCarnetReviewer = useMemo(
    () =>
      resolveCarnetActor({
        role,
        userName,
        userEmail: user?.email,
        fallback: 'Admin',
      }),
    [role, userName, user?.email]
  );

  // Conjunto de identificadores conocidos de usuarios admin para anonimizar registros históricos existentes
  const [remoteAdminTokens, setRemoteAdminTokens] = useState<string[]>([]);
  const adminTokens = useMemo(() => {
    const set = new Set<string>(remoteAdminTokens);
    if (isAdmin) {
      if (user?.id) set.add(user.id.trim().toLowerCase());
      if (user?.email) set.add(user.email.trim().toLowerCase());
      if (userName) set.add(userName.trim().toLowerCase());
      const metaNames = [
        user?.user_metadata?.nombre_usuario,
        user?.user_metadata?.nombre_completo,
        user?.user_metadata?.full_name,
      ];
      metaNames.forEach((m) => {
        if (typeof m === 'string' && m.trim()) set.add(m.trim().toLowerCase());
      });
    }
    return set;
  }, [remoteAdminTokens, isAdmin, user?.id, user?.email, user?.user_metadata, userName]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data } = await supabase
          .from('user_roles')
          .select('id, email, nombre_usuario, nombre_completo, role')
          .in('role', ['admin', 'superadmin']);
        if (!active || !Array.isArray(data)) return;
        const collected: string[] = [];
        data.forEach((row: any) => {
          [row?.id, row?.email, row?.nombre_usuario, row?.nombre_completo].forEach((val) => {
            if (typeof val === 'string' && val.trim()) {
              collected.push(val.trim().toLowerCase());
            }
          });
        });
        setRemoteAdminTokens(collected);
      } catch {
        // Silencioso si RLS restringe user_roles para no-admins; las funciones SQL y sanitizador local cubren igual
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const formatSolicitadoPorDisplay = (rec: Pick<SolicitudCarnetRecord, 'solicitado_por' | 'solicitado_por_email'>) =>
    sanitizeCarnetActorName(rec.solicitado_por, rec.solicitado_por_email, {
      isAdminEvent: false,
      fallback: 'Solicitante',
      adminTokens,
    });

  const [records, setRecords] = useState<SolicitudCarnetRecord[]>([]);
  const [seccionales, setSeccionales] = useState<{ id: number; nombre: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const seccionalesCacheRef = useRef<{ id: number; nombre: string }[]>([]);
  const [exporting, setExporting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkProcessing, setBulkProcessing] = useState(false);
  const [bulkModal, setBulkModal] = useState<{
    action: 'Aprobada' | 'En revisión' | 'Observada' | 'Completado' | 'Cancelada';
    note: string;
    syncPhotos: boolean;
  } | null>(null);
  const [reactivacionModal, setReactivacionModal] = useState<{
    mode: 'request' | 'reactivate';
    target: SolicitudReactivacionTarget;
  } | null>(null);

  const openReactivacionForCarnet = (rec: SolicitudCarnetRecord, mode: 'request' | 'reactivate') => {
    markRecordAsRead(rec);
    setReactivacionModal({
      mode,
      target: {
        tipo: 'carnet',
        id: rec.id,
        folio: `${rec.carnet} · ${rec.socorrista_nombre}`,
        estadoActual: rec.estado_solicitud,
        reactivacionSolicitada: rec.reactivacion_solicitada,
        reactivacionMotivo: rec.reactivacion_motivo,
        reactivacionSolicitadaPor: rec.reactivacion_solicitada_por,
        reactivacionSolicitadaAt: rec.reactivacion_solicitada_at,
        observaciones: rec.observaciones,
        historialEstados: rec.historial_estados,
        isConfigFallbackCarnet: rec.source === 'config',
        configClave: rec.config_clave,
        configRawValue: rec.raw_config,
      },
    });
  };

  // Smart Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [filterEstado, setFilterEstado] = useState('Activas');
  const [filterSeccional, setFilterSeccional] = useState('Todas');
  const [filterUsuario, setFilterUsuario] = useState('Todos');
  const [periodMode, setPeriodMode] = useState<'todos' | 'mes' | 'semana' | 'rango'>('todos');
  const [selectedMonth, setSelectedMonth] = useState(() => getElSalvadorMonthString());
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<
    'ultimos' | 'antiguos' | 'pendientes_primero' | 'estado' | 'nombre_az' | 'seccional_az'
  >('ultimos');
  const [selectedWeek, setSelectedWeek] = useState(() => {
    const now = new Date();
    const jan4 = new Date(now.getFullYear(), 0, 4);
    const days = Math.floor((now.getTime() - jan4.getTime()) / 86400000);
    const weekNum = Math.ceil((days + (jan4.getDay() || 7)) / 7);
    return `${now.getFullYear()}-W${String(Math.max(1, Math.min(53, weekNum))).padStart(2, '0')}`;
  });

  // Detail, Zoom, Crop & Edit Modals
  const [detailRecord, setDetailRecord] = useState<SolicitudCarnetRecord | null>(null);
  const [detailAnalysis, setDetailAnalysis] = useState<CarnetPhotoAnalysis | null>(null);
  const [analyzingDetail, setAnalyzingDetail] = useState(false);
  const [zoomPhotoInfo, setZoomPhotoInfo] = useState<{
    src?: string | null;
    fallbackSrc?: string | null;
    nombre: string;
    carnet: string;
  } | null>(null);
  const [editRecord, setEditRecord] = useState<SolicitudCarnetRecord | null>(null);
  const [editEstado, setEditEstado] = useState('Pendiente');
  const [editObservaciones, setEditObservaciones] = useState('');
  const [editReplacementFile, setEditReplacementFile] = useState<File | null>(null);
  const [editReplacementPreview, setEditReplacementPreview] = useState<string | null>(null);
  const [editPhotoMeta, setEditPhotoMeta] = useState<CarnetPhotoReadyMeta | null>(null);
  const [showReplacePhotoModal, setShowReplacePhotoModal] = useState(false);
  const [photoModalMode, setPhotoModalMode] = useState<'new' | 'crop-edit' | 'crop-direct'>('new');
  const [quickCropRecord, setQuickCropRecord] = useState<SolicitudCarnetRecord | null>(null);
  const [savingQuickActionId, setSavingQuickActionId] = useState<string | number | null>(null);
  const [applyFotoToProfile, setApplyFotoToProfile] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Observed Request Correction & Cancellation Modals (for Solicitantes)
  const [correctRecord, setCorrectRecord] = useState<SolicitudCarnetRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SolicitudCarnetRecord | null>(null);
  const [cancelMotivo, setCancelMotivo] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const notifySolicitudesUpdatedLocal = () => {
    window.dispatchEvent(
      new CustomEvent('solicitudes_updated', { detail: { origin: 'carnet_tab_local' } })
    );
  };

  const allowedSecKey = allowedSeccionalIds.join(',');
  useEffect(() => {
    loadData({ silent: hasLoadedRef.current });
  }, [scope, allowedSecKey, effectiveSeccionalId, userSeccionalNombre]);

  // Refrescar en segundo plano únicamente cuando otra vista (ej. Generar Carnet o Corrección) emite el evento
  useEffect(() => {
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.origin === 'carnet_tab_local') return;
      loadData({ silent: true });
    };
    window.addEventListener('solicitudes_updated', onUpdated);
    return () => window.removeEventListener('solicitudes_updated', onUpdated);
  }, []);

  // Analizar automáticamente la fotografía en el modal de detalle (100% local, sin tokens de IA)
  useEffect(() => {
    let cancelled = false;
    if (!detailRecord || (!detailRecord.foto_url && !detailRecord.socorrista_foto_actual)) {
      setDetailAnalysis(null);
      setAnalyzingDetail(false);
      return;
    }
    setAnalyzingDetail(true);
    setDetailAnalysis(null);
    loadImageSafelyAsDataUrl(detailRecord.foto_url, detailRecord.socorrista_foto_actual)
      .then((safeUrl) => (safeUrl ? analyzeCarnetPhoto(safeUrl) : null))
      .then((res) => {
        if (!cancelled) setDetailAnalysis(res);
      })
      .catch(() => {
        if (!cancelled) setDetailAnalysis(null);
      })
      .finally(() => {
        if (!cancelled) setAnalyzingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detailRecord?.id, detailRecord?.foto_url, detailRecord?.socorrista_foto_actual]);

  const loadData = async (options?: { silent?: boolean }) => {
    const isSilent = Boolean(options?.silent && hasLoadedRef.current);
    if (isSilent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setFeedbackError(null);
    try {
      // Ejecutar en paralelo seccionales (si aún no está en caché), solicitudes_carnet y respaldos en configuracion
      const [secResult, dbResult, cfgResult] = await Promise.all([
        seccionalesCacheRef.current.length > 0
          ? Promise.resolve({ data: seccionalesCacheRef.current })
          : fetchSeccionalesSafe<{ id: number; nombre: string }>({
              columns: 'id, nombre, oculta',
              fallbackColumns: 'id, nombre',
            }),
        (async () => {
          try {
            let { data, error } = await supabase
              .from('solicitudes_carnet')
              .select(`
                *,
                socorristas (
                  id,
                  carnet,
                  primer_nombre,
                  segundo_nombre,
                  primer_apellido,
                  segundo_apellido,
                  cargo_institucional,
                  especialidades,
                  cargos_secundarios,
                  foto_url,
                  seccional_id,
                  seccionales (id, nombre)
                )
              `)
              .order('fecha_solicitud', { ascending: false });

            if (error) {
              const fallbackRes = await supabase
                .from('solicitudes_carnet')
                .select(`
                  *,
                  socorristas (
                    id,
                    carnet,
                    primer_nombre,
                    segundo_nombre,
                    primer_apellido,
                    segundo_apellido,
                    cargo_institucional,
                    foto_url,
                    seccional_id,
                    seccionales (id, nombre)
                  )
                `)
                .order('fecha_solicitud', { ascending: false });
              if (!fallbackRes.error) {
                data = fallbackRes.data as any;
                error = null;
              }
            }
            return { data: error ? null : data, error };
          } catch (err) {
            console.warn('Error cargando solicitudes_carnet de DB:', err);
            return { data: null, error: err };
          }
        })(),
        (async () => {
          try {
            const { data: cfgRows } = await supabase
              .from('configuracion')
              .select('clave, valor')
              .like('clave', 'solicitud_carnet_%');
            return cfgRows || [];
          } catch {
            return [];
          }
        })(),
      ]);

      const secList = secResult?.data || [];
      if (secList.length > 0) {
        seccionalesCacheRef.current = secList;
      }
      setSeccionales(secList);
      const secNameById = new Map<number, string>();
      secList.forEach((s: any) => secNameById.set(s.id, s.nombre));

      // 1. Mapear solicitudes_carnet de DB
      let dbItems: SolicitudCarnetRecord[] = [];
      const socLookup = new Map<number, any>();

      if (dbResult.data) {
        const data = dbResult.data;
          dbItems = data.map((row: any) => {
            const soc = Array.isArray(row.socorristas) ? row.socorristas[0] : row.socorristas;
            if (soc?.id) socLookup.set(Number(soc.id), soc);
            const socSec = Array.isArray(soc?.seccionales) ? soc.seccionales[0] : soc?.seccionales;
            const resolvedSecId = row.seccional_id || soc?.seccional_id || socSec?.id || null;
            const resolvedSecNombre =
              row.seccional_nombre ||
              socSec?.nombre ||
              (resolvedSecId ? secNameById.get(resolvedSecId) : null) ||
              'Sin Seccional';

            const nombreSoc = soc
              ? `${soc.primer_nombre || ''} ${soc.segundo_nombre || ''} ${soc.primer_apellido || ''} ${soc.segundo_apellido || ''}`
                  .replace(/\s+/g, ' ')
                  .trim()
              : `Elemento #${row.socorrista_id}`;

            const fechaOriginal =
              row.fecha_solicitud_original || row.fecha_solicitud || row.created_at || getElSalvadorIsoTimestamp();
            const histNormalized = normalizeSolicitudHistorial(row.historial_estados);

            return {
              id: row.id,
              socorrista_id: Number(row.socorrista_id),
              socorrista_nombre: nombreSoc,
              primer_nombre: soc?.primer_nombre || null,
              segundo_nombre: soc?.segundo_nombre || null,
              primer_apellido: soc?.primer_apellido || null,
              segundo_apellido: soc?.segundo_apellido || null,
              carnet: soc?.carnet || 'S/C',
              cargo_institucional: soc?.cargo_institucional || row.cargo_institucional || null,
              especialidades: normalizeEspecialidadesList(
                soc?.especialidades ?? row.especialidades,
                soc?.cargos_secundarios
              ),
              seccional_id: resolvedSecId,
              seccional_nombre: resolvedSecNombre,
              tipo_solicitud: row.tipo_solicitud || 'Nuevo',
              motivo: row.motivo || null,
              detalles_motivo: row.detalles_motivo || null,
              foto_url: row.foto_url || null,
              socorrista_foto_actual: soc?.foto_url || null,
              observaciones: row.observaciones || null,
              ultima_observacion: row.ultima_observacion || null,
              ultima_observacion_at: row.ultima_observacion_at || null,
              ultima_observacion_por: row.ultima_observacion_por || null,
              fue_observada: Boolean(
                row.fue_observada ||
                  row.estado_solicitud === 'Observada' ||
                  row.ultima_observacion ||
                  row.fecha_correccion ||
                  histNormalized.some(
                    (h) => h.tipo_evento === 'observacion' || h.estado_nuevo === 'Observada'
                  )
              ),
              total_observaciones: Number(row.total_observaciones || 0),
              total_correcciones: Number(row.total_correcciones || 0),
              historial_estados: histNormalized,
              nota_correccion: row.nota_correccion || null,
              fecha_correccion: row.fecha_correccion || null,
              motivo_cancelacion: row.motivo_cancelacion || null,
              fecha_cancelacion: row.fecha_cancelacion || null,
              cancelado_por: row.cancelado_por || null,
              solicitado_por: row.solicitado_por || nombreSoc,
              solicitado_por_email: row.solicitado_por_email || null,
              revisado_por: row.revisado_por || null,
              fecha_revision: row.fecha_revision || null,
              estado_solicitud: row.estado_solicitud || 'Pendiente',
              fecha_solicitud: fechaOriginal,
              fecha_solicitud_original: row.fecha_solicitud_original || fechaOriginal,
              lote_id: row.lote_id || null,
              es_lote: Boolean(row.es_lote || row.lote_id),
              reactivacion_solicitada: Boolean(row.reactivacion_solicitada),
              reactivacion_motivo: row.reactivacion_motivo || null,
              reactivacion_solicitada_por: row.reactivacion_solicitada_por || null,
              reactivacion_solicitada_at: row.reactivacion_solicitada_at || null,
              source: 'db',
            };
          });
      }

      // 2. Fallback configuracion entries (`solicitud_carnet_%`)
      let configItems: SolicitudCarnetRecord[] = [];
      const cfgRows = cfgResult;
      if (cfgRows && cfgRows.length > 0) {
        configItems = cfgRows
            .map((r: any) => {
              try {
                const parsed = JSON.parse(r.valor);
                if (!parsed || !parsed.socorrista_id) return null;
                const resolvedSecId = parsed.seccional_id || null;
                const resolvedSecName =
                  parsed.seccional_nombre ||
                  (resolvedSecId ? secNameById.get(resolvedSecId) : null) ||
                  'Sin Seccional';
                const fechaOriginal =
                  parsed.fecha_solicitud_original || parsed.fecha_solicitud || getElSalvadorIsoTimestamp();
                const histNormalized = normalizeSolicitudHistorial(parsed.historial_estados);
                return {
                  id: r.clave,
                  socorrista_id: Number(parsed.socorrista_id || 0),
                  socorrista_nombre: parsed.nombre_completo || `Elemento #${parsed.socorrista_id}`,
                  primer_nombre: parsed.primer_nombre || null,
                  segundo_nombre: parsed.segundo_nombre || null,
                  primer_apellido: parsed.primer_apellido || null,
                  segundo_apellido: parsed.segundo_apellido || null,
                  carnet: parsed.carnet || 'S/C',
                  seccional_id: resolvedSecId,
                  seccional_nombre: resolvedSecName,
                  tipo_solicitud: parsed.tipo_solicitud || 'Nuevo',
                  motivo: parsed.motivo || null,
                  detalles_motivo: parsed.detalles_motivo || null,
                  foto_url: parsed.foto_url || null,
                  socorrista_foto_actual: null,
                  observaciones: parsed.observaciones || null,
                  ultima_observacion: parsed.ultima_observacion || null,
                  ultima_observacion_at: parsed.ultima_observacion_at || null,
                  ultima_observacion_por: parsed.ultima_observacion_por || null,
                  fue_observada: Boolean(
                    parsed.fue_observada ||
                      parsed.estado_solicitud === 'Observada' ||
                      parsed.ultima_observacion ||
                      parsed.fecha_correccion ||
                      histNormalized.some(
                        (h) => h.tipo_evento === 'observacion' || h.estado_nuevo === 'Observada'
                      )
                  ),
                  total_observaciones: Number(parsed.total_observaciones || 0),
                  total_correcciones: Number(parsed.total_correcciones || 0),
                  historial_estados: histNormalized,
                  nota_correccion: parsed.nota_correccion || null,
                  fecha_correccion: parsed.fecha_correccion || null,
                  motivo_cancelacion: parsed.motivo_cancelacion || null,
                  fecha_cancelacion: parsed.fecha_cancelacion || null,
                  cancelado_por: parsed.cancelado_por || null,
                  solicitado_por: parsed.solicitado_por || parsed.nombre_completo || 'Solicitante',
                  solicitado_por_email: parsed.solicitado_por_email || null,
                  revisado_por: parsed.revisado_por || null,
                  fecha_revision: parsed.fecha_revision || null,
                  estado_solicitud: parsed.estado_solicitud || 'Pendiente',
                  fecha_solicitud: fechaOriginal,
                  fecha_solicitud_original: parsed.fecha_solicitud_original || fechaOriginal,
                  lote_id: parsed.lote_id || null,
                  es_lote: Boolean(parsed.es_lote || parsed.lote_id),
                  reactivacion_solicitada: Boolean(parsed.reactivacion_solicitada),
                  reactivacion_motivo: parsed.reactivacion_motivo || null,
                  reactivacion_solicitada_por: parsed.reactivacion_solicitada_por || null,
                  reactivacion_solicitada_at: parsed.reactivacion_solicitada_at || null,
                  source: 'config' as const,
                  config_clave: r.clave,
                  raw_config: parsed,
                };
              } catch {
                return null;
              }
            })
          .filter(Boolean) as SolicitudCarnetRecord[];
      }

      // Fetch missing socorrista rows (for configItems or rows where join didn't hydrate)
      const allMissingSocIds = Array.from(
        new Set(
          [...dbItems, ...configItems]
            .map((it) => it.socorrista_id)
            .filter((sid) => sid > 0 && !socLookup.has(sid))
        )
      );

      if (allMissingSocIds.length > 0) {
        try {
          let { data: extraSocs, error: extraErr } = await supabase
            .from('socorristas')
            .select(
              'id, carnet, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, cargo_institucional, especialidades, cargos_secundarios, foto_url, seccional_id'
            )
            .in('id', allMissingSocIds.slice(0, 200));
          if (extraErr) {
            const fbExtra = await supabase
              .from('socorristas')
              .select(
                'id, carnet, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, cargo_institucional, foto_url, seccional_id'
              )
              .in('id', allMissingSocIds.slice(0, 200));
            extraSocs = fbExtra.data as any;
          }
          if (extraSocs) {
            extraSocs.forEach((s: any) => socLookup.set(Number(s.id), s));
          }
        } catch {}
      }

      // Enrich items with socLookup so cargo, especialidades, foto & seccional_id are always available
      const enrichItem = (item: SolicitudCarnetRecord): SolicitudCarnetRecord => {
        const soc = socLookup.get(item.socorrista_id);
        if (!soc) return item;
        const fullName = `${soc.primer_nombre || ''} ${soc.segundo_nombre || ''} ${soc.primer_apellido || ''} ${soc.segundo_apellido || ''}`
          .replace(/\s+/g, ' ')
          .trim();
        const secId = item.seccional_id || soc.seccional_id || null;
        const secName =
          item.seccional_nombre && item.seccional_nombre !== 'Sin Seccional'
            ? item.seccional_nombre
            : (secId ? secNameById.get(secId) : null) || 'Sin Seccional';
        const resolvedEsp = normalizeEspecialidadesList(
          item.especialidades?.length ? item.especialidades : soc.especialidades,
          soc.cargos_secundarios
        );
        return {
          ...item,
          socorrista_nombre:
            item.socorrista_nombre.startsWith('Elemento #') && fullName ? fullName : item.socorrista_nombre,
          primer_nombre: item.primer_nombre || soc.primer_nombre || null,
          segundo_nombre: item.segundo_nombre || soc.segundo_nombre || null,
          primer_apellido: item.primer_apellido || soc.primer_apellido || null,
          segundo_apellido: item.segundo_apellido || soc.segundo_apellido || null,
          carnet: item.carnet === 'S/C' && soc.carnet ? soc.carnet : item.carnet,
          cargo_institucional: item.cargo_institucional || soc.cargo_institucional || null,
          especialidades: resolvedEsp,
          seccional_id: secId,
          seccional_nombre: secName,
          socorrista_foto_actual: item.socorrista_foto_actual || soc.foto_url || null,
        };
      };

      dbItems = dbItems.map(enrichItem);
      configItems = configItems.map(enrichItem);

      // Merge avoiding duplicates where DB already holds the same socorrista+foto or close timestamp
      const merged = [...dbItems];
      configItems.forEach((ci) => {
        const dup = dbItems.some(
          (di) =>
            di.socorrista_id === ci.socorrista_id &&
            ((di.foto_url && ci.foto_url && di.foto_url === ci.foto_url) ||
              Math.abs(new Date(di.fecha_solicitud).getTime() - new Date(ci.fecha_solicitud).getTime()) < 60000)
        );
        if (!dup) merged.push(ci);
      });

      merged.sort((a, b) => new Date(b.fecha_solicitud).getTime() - new Date(a.fecha_solicitud).getTime());

      // Apply module scope
      const scoped = merged.filter((item) => {
        if (scope === 'global') return true;
        if (scope === 'seccional') {
          const targetIds = allowedSeccionalIds.length > 0
            ? allowedSeccionalIds
            : (effectiveSeccionalId ? [Number(effectiveSeccionalId)] : []);

          if (targetIds.length > 0) {
            if (item.seccional_id && targetIds.includes(Number(item.seccional_id))) return true;
            const allowedNames = secList
              .filter((s: any) => targetIds.includes(s.id))
              .map((s: any) => String(s.nombre || '').toLowerCase());
            if (item.seccional_nombre && allowedNames.some((n) => item.seccional_nombre.toLowerCase().includes(n))) {
              return true;
            }
            return false;
          }
          if (userSeccionalNombre) {
            return item.seccional_nombre.toLowerCase().includes(userSeccionalNombre.toLowerCase());
          }
          return false;
        }
        // scope === 'usuario' (solo solicitudes del propio usuario o vinculadas a su socorrista/carnet)
        const emailMatch =
          user?.email && item.solicitado_por_email && item.solicitado_por_email.toLowerCase() === user.email.toLowerCase();
        const nameMatch =
          userName && item.solicitado_por && item.solicitado_por.toLowerCase() === userName.toLowerCase();
        const socMatch = Boolean(socorristaId && item.socorrista_id === socorristaId);
        const carnetMatch = Boolean(
          socorristaCarnet &&
            item.carnet &&
            item.carnet.trim().toUpperCase() === socorristaCarnet.trim().toUpperCase()
        );
        return Boolean(emailMatch || nameMatch || socMatch || carnetMatch);
      });

      hasLoadedRef.current = true;
      setRecords(scoped);
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const validIds = new Set(
          scoped
            .filter((it) => !isClosedCarnetEstado(it.estado_solicitud))
            .map((it) => String(it.id))
        );
        const next = new Set<string>();
        prev.forEach((idKey) => {
          if (validIds.has(idKey)) next.add(idKey);
        });
        return next;
      });
    } catch (err) {
      console.error('Error loading solicitudes de carnet:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const uniqueUsuarios = useMemo(() => {
    const names = Array.from(
      new Set(records.map((r) => formatSolicitadoPorDisplay(r)).filter(Boolean))
    );
    return names.sort((a, b) => a.localeCompare(b));
  }, [records, adminTokens]);

  const weekRange = useMemo(() => (periodMode === 'semana' ? getWeekDateRange(selectedWeek) : null), [periodMode, selectedWeek]);

  const filteredRecords = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    const getRecordDateYmd = (raw: string): string => {
      if (!raw) return '';
      const d = new Date(raw);
      if (isNaN(d.getTime())) return String(raw).slice(0, 10);
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/El_Salvador',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(d);
      } catch {
        return d.toISOString().slice(0, 10);
      }
    };

    const getEstadoPriority = (estado: string): number => {
      switch (estado) {
        case 'Pendiente':
          return 1;
        case 'Observada':
          return 2;
        case 'En revisión':
          return 3;
        case 'Aprobada':
        case 'Aceptada':
          return 4;
        case 'En impresión':
          return 5;
        case 'Lista para entrega':
          return 6;
        case 'Completado':
        case 'Completada':
        case 'Finalizada':
          return 7;
        case 'Rechazada':
          return 8;
        case 'Cancelada':
        case 'Cancelado':
          return 9;
        default:
          return 10;
      }
    };

    const filtered = records.filter((r) => {
      const matchesSearch =
        !q ||
        r.socorrista_nombre.toLowerCase().includes(q) ||
        r.carnet.toLowerCase().includes(q) ||
        (r.cargo_institucional || '').toLowerCase().includes(q) ||
        (r.especialidades || []).some((esp) => esp.toLowerCase().includes(q)) ||
        r.seccional_nombre.toLowerCase().includes(q) ||
        (r.motivo || '').toLowerCase().includes(q) ||
        (r.observaciones || '').toLowerCase().includes(q) ||
        (r.ultima_observacion || '').toLowerCase().includes(q) ||
        (r.nota_correccion || '').toLowerCase().includes(q) ||
        formatSolicitadoPorDisplay(r).toLowerCase().includes(q);

      let matchesEstado = true;
      if (filterEstado === 'Activas') {
        matchesEstado = !isClosedCarnetEstado(r.estado_solicitud);
      } else if (filterEstado === 'Finalizadas') {
        matchesEstado = isCompletedCarnetEstado(r.estado_solicitud);
      } else if (filterEstado === 'Cancelada') {
        matchesEstado = isCancelledCarnetEstado(r.estado_solicitud);
      } else if (filterEstado === 'Reactivacion') {
        matchesEstado = isClosedCarnetEstado(r.estado_solicitud) && Boolean(r.reactivacion_solicitada);
      } else {
        matchesEstado = r.estado_solicitud === filterEstado;
      }
      const matchesSeccional = filterSeccional === 'Todas' || r.seccional_nombre === filterSeccional;
      const matchesUsuario = filterUsuario === 'Todos' || formatSolicitadoPorDisplay(r) === filterUsuario;

      let matchesPeriod = true;
      if (periodMode === 'mes' && selectedMonth) {
        const d = new Date(r.fecha_solicitud);
        if (!isNaN(d.getTime())) {
          const ym = getElSalvadorMonthString(d);
          matchesPeriod = ym === selectedMonth;
        }
      } else if (periodMode === 'semana' && weekRange) {
        const d = new Date(r.fecha_solicitud);
        if (!isNaN(d.getTime())) {
          matchesPeriod = d >= weekRange.start && d <= weekRange.end;
        }
      } else if (periodMode === 'rango' && (dateFrom || dateTo)) {
        const ymd = getRecordDateYmd(r.fecha_solicitud);
        if (ymd) {
          if (dateFrom && ymd < dateFrom) matchesPeriod = false;
          if (dateTo && ymd > dateTo) matchesPeriod = false;
        }
      }

      return matchesSearch && matchesEstado && matchesSeccional && matchesUsuario && matchesPeriod;
    });

    const getTimeMs = (iso: string) => {
      const t = new Date(iso).getTime();
      return Number.isFinite(t) ? t : 0;
    };

    return [...filtered].sort((a, b) => {
      if (sortBy === 'antiguos') {
        return getTimeMs(a.fecha_solicitud) - getTimeMs(b.fecha_solicitud);
      }
      if (sortBy === 'pendientes_primero') {
        const pa = getEstadoPriority(a.estado_solicitud);
        const pb = getEstadoPriority(b.estado_solicitud);
        if (pa !== pb) return pa - pb;
        return getTimeMs(b.fecha_solicitud) - getTimeMs(a.fecha_solicitud);
      }
      if (sortBy === 'estado') {
        const cmp = (a.estado_solicitud || '').localeCompare(b.estado_solicitud || '', 'es');
        if (cmp !== 0) return cmp;
        return getTimeMs(b.fecha_solicitud) - getTimeMs(a.fecha_solicitud);
      }
      if (sortBy === 'nombre_az') {
        return (a.socorrista_nombre || '').localeCompare(b.socorrista_nombre || '', 'es');
      }
      if (sortBy === 'seccional_az') {
        const cmp = (a.seccional_nombre || '').localeCompare(b.seccional_nombre || '', 'es');
        if (cmp !== 0) return cmp;
        return getTimeMs(b.fecha_solicitud) - getTimeMs(a.fecha_solicitud);
      }
      // 'ultimos' (más recientes primero)
      return getTimeMs(b.fecha_solicitud) - getTimeMs(a.fecha_solicitud);
    });
  }, [
    records,
    searchTerm,
    filterEstado,
    filterSeccional,
    filterUsuario,
    periodMode,
    selectedMonth,
    weekRange,
    dateFrom,
    dateTo,
    sortBy,
  ]);

  const CARNET_PAGE_SIZE = 10;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    filterEstado,
    filterSeccional,
    filterUsuario,
    periodMode,
    selectedMonth,
    selectedWeek,
    dateFrom,
    dateTo,
    sortBy,
  ]);

  const paginatedRecords = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredRecords.length / CARNET_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * CARNET_PAGE_SIZE;
    return filteredRecords.slice(start, start + CARNET_PAGE_SIZE);
  }, [filteredRecords, currentPage]);

  const stats = useMemo(() => {
    return {
      total: filteredRecords.length,
      pendientes: filteredRecords.filter((r) => r.estado_solicitud === 'Pendiente' || r.estado_solicitud === 'En revisión').length,
      aprobadas: filteredRecords.filter((r) => isAcceptedCarnetEstado(r.estado_solicitud)).length,
      observadas: filteredRecords.filter((r) => r.estado_solicitud === 'Observada').length,
      completadas: filteredRecords.filter((r) => isCompletedCarnetEstado(r.estado_solicitud)).length,
      canceladas: filteredRecords.filter((r) => isCancelledCarnetEstado(r.estado_solicitud)).length,
    };
  }, [filteredRecords]);

  const isRecordUnread = (r: SolicitudCarnetRecord) =>
    isCarnetUnread(r.id, r.estado_solicitud, r.fecha_revision, r.fecha_solicitud, canEdit);

  const markRecordAsRead = (r: SolicitudCarnetRecord) =>
    markCarnetAsRead(r.id, r.estado_solicitud, r.fecha_revision, canEdit);

  const unreadVisibleRecords = useMemo(
    () =>
      filteredRecords.filter((r) =>
        isCarnetUnread(r.id, r.estado_solicitud, r.fecha_revision, r.fecha_solicitud, canEdit)
      ),
    [filteredRecords, isCarnetUnread, canEdit]
  );

  const totalUnreadScope = useMemo(
    () =>
      records.filter((r) =>
        isCarnetUnread(r.id, r.estado_solicitud, r.fecha_revision, r.fecha_solicitud, canEdit)
      ).length,
    [records, isCarnetUnread, canEdit]
  );

  useEffect(() => {
    if (!loading) {
      publishModuleUnreadCount('carnet', totalUnreadScope);
    }
  }, [loading, totalUnreadScope]);

  const handleOpenDetail = (rec: SolicitudCarnetRecord) => {
    markRecordAsRead(rec);
    setDetailRecord(rec);
  };

  const handleOpenEdit = (rec: SolicitudCarnetRecord) => {
    markRecordAsRead(rec);
    if (isClosedCarnetEstado(rec.estado_solicitud)) {
      openReactivacionForCarnet(rec, canReactivate ? 'reactivate' : 'request');
      return;
    }
    setEditRecord(rec);
    setEditEstado(rec.estado_solicitud || 'Pendiente');
    setEditObservaciones(rec.observaciones || '');
    setEditReplacementFile(null);
    setEditReplacementPreview(null);
    setEditPhotoMeta(null);
    setApplyFotoToProfile(Boolean(rec.foto_url && rec.foto_url !== rec.socorrista_foto_actual));
  };

  const handleOpenDirectCrop = (rec: SolicitudCarnetRecord) => {
    markRecordAsRead(rec);
    setQuickCropRecord(rec);
    setPhotoModalMode('crop-direct');
    setShowReplacePhotoModal(true);
  };

  const isDirectRequester = (rec: SolicitudCarnetRecord) => {
    const emailMatch =
      user?.email &&
      rec.solicitado_por_email &&
      rec.solicitado_por_email.toLowerCase() === user.email.toLowerCase();
    const nameMatch =
      userName && rec.solicitado_por && rec.solicitado_por.toLowerCase() === userName.toLowerCase();
    const socMatch = socorristaId && rec.socorrista_id === socorristaId;
    return Boolean(emailMatch || nameMatch || socMatch);
  };

  const canCorrectOrCancelObservedInline = (rec: SolicitudCarnetRecord) =>
    rec.estado_solicitud === 'Observada' && canCorrect && (!canEdit || isDirectRequester(rec));

  const handleOpenCorrect = (rec: SolicitudCarnetRecord) => {
    if (!canCorrect) return;
    markRecordAsRead(rec);
    setDetailRecord(null);
    setCorrectRecord(rec);
  };

  const handleOpenCancelModal = (rec: SolicitudCarnetRecord) => {
    if (!canCorrect) return;
    markRecordAsRead(rec);
    setCancelTarget(rec);
    setCancelMotivo('');
  };

  const handleRecordCorrected = (updated: {
    id: number | string;
    socorrista_nombre: string;
    primer_nombre: string;
    segundo_nombre: string;
    primer_apellido: string;
    segundo_apellido: string;
    foto_url: string | null;
    nota_correccion: string | null;
    fecha_correccion: string;
    fecha_solicitud: string;
    ultima_observacion: string | null;
    historial_estados: SolicitudEstadoHistorialEntry[];
  }) => {
    setRecords((prev) =>
      prev.map((r) =>
        r.id === updated.id
          ? {
              ...r,
              socorrista_nombre: updated.socorrista_nombre,
              primer_nombre: updated.primer_nombre,
              segundo_nombre: updated.segundo_nombre || null,
              primer_apellido: updated.primer_apellido,
              segundo_apellido: updated.segundo_apellido || null,
              foto_url: updated.foto_url || r.foto_url,
              socorrista_foto_actual: updated.foto_url || r.socorrista_foto_actual,
              estado_solicitud: 'Pendiente',
              observaciones: null,
              ultima_observacion: updated.ultima_observacion || r.observaciones || r.ultima_observacion || null,
              ultima_observacion_por: r.revisado_por || r.ultima_observacion_por || null,
              ultima_observacion_at: r.fecha_revision || r.ultima_observacion_at || null,
              fue_observada: true,
              total_correcciones: Number(r.total_correcciones || 0) + 1,
              historial_estados: updated.historial_estados,
              revisado_por: null,
              fecha_revision: null,
              nota_correccion: updated.nota_correccion,
              fecha_correccion: updated.fecha_correccion,
              fecha_solicitud: r.fecha_solicitud_original || updated.fecha_solicitud || r.fecha_solicitud,
              fecha_solicitud_original: r.fecha_solicitud_original || updated.fecha_solicitud || r.fecha_solicitud,
            }
          : r
      )
    );
    setCorrectRecord(null);
    setFeedbackError(null);
    setFeedbackSuccess(
      `Corrección guardada para ${updated.socorrista_nombre}. Se conservó la fecha original de solicitud y se registró el historial.`
    );
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelling(true);
    setFeedbackError(null);
    setFeedbackSuccess(null);
    try {
      const actor = currentCarnetActor.nombre;
      const res = await cancelCarnetSolicitudSafe({
        solicitudId: cancelTarget.id,
        source: cancelTarget.source,
        configClave: cancelTarget.config_clave,
        motivo_cancelacion: cancelMotivo.trim() || null,
        cancelado_por: actor,
      });

      if (!res.ok) {
        setFeedbackError(res.error || 'No se pudo cancelar la solicitud.');
        return;
      }

      markRecordAsRead(cancelTarget);

      const nextHistCancel = appendCarnetHistorialEntry(
        cancelTarget,
        {
          estado_anterior: cancelTarget.estado_solicitud,
          estado_nuevo: 'Cancelada',
          fecha: res.updatedAt,
          usuario_nombre: actor,
          usuario_email: currentCarnetActor.email,
          usuario_id: user?.id || null,
          tipo_evento: 'cancelacion',
          comentario: cancelMotivo.trim() || 'Solicitud cancelada',
        },
        adminTokens
      );

      setRecords((prev) =>
        prev.map((r) =>
          r.id === cancelTarget.id
            ? {
                ...r,
                estado_solicitud: 'Cancelada',
                motivo_cancelacion: cancelMotivo.trim() || null,
                cancelado_por: actor,
                fecha_cancelacion: res.updatedAt,
                historial_estados: nextHistCancel,
              }
            : r
        )
      );

      if (detailRecord?.id === cancelTarget.id) {
        setDetailRecord((prev) =>
          prev
            ? {
                ...prev,
                estado_solicitud: 'Cancelada',
                motivo_cancelacion: cancelMotivo.trim() || null,
                cancelado_por: actor,
                fecha_cancelacion: res.updatedAt,
                historial_estados: nextHistCancel,
              }
            : null
        );
      }

      void logActivity('Canceló solicitud de carnet', 'SolicitudCarnet', String(cancelTarget.id), {
        socorrista: cancelTarget.socorrista_nombre,
        carnet: cancelTarget.carnet,
        motivo_cancelacion: cancelMotivo.trim() || null,
      });

      notifySolicitudesUpdatedLocal();
      setFeedbackSuccess(
        `La solicitud de ${cancelTarget.socorrista_nombre} fue cancelada y cerrada correctamente.`
      );
      setCancelTarget(null);
      setCancelMotivo('');
    } catch (err: any) {
      console.error('Error cancelando solicitud de carnet:', err);
      setFeedbackError('No se pudo cancelar la solicitud: ' + (err?.message || 'Error de red'));
    } finally {
      setCancelling(false);
    }
  };

  const handleQuickAccept = async (rec: SolicitudCarnetRecord) => {
    if (!canEdit) return;
    markRecordAsRead(rec);
    const revisadoPor = currentCarnetReviewer.nombre;
    const fechaRev = getElSalvadorIsoTimestamp();
    const prevSnapshot = { ...rec };
    const nextHistorial = appendCarnetHistorialEntry(
      rec,
      {
        estado_anterior: rec.estado_solicitud,
        estado_nuevo: 'Aprobada',
        fecha: fechaRev,
        usuario_nombre: revisadoPor,
        usuario_email: currentCarnetReviewer.email,
        usuario_id: user?.id || null,
        tipo_evento: 'cambio_estado',
        comentario: 'Solicitud aprobada para generación de carnet',
      },
      adminTokens
    );

    // Actualización optimista instantánea en la tabla (sin recargar la página ni desmontar la tabla)
    setSavingQuickActionId(rec.id);
    setFeedbackError(null);
    setRecords((prev) =>
      prev.map((r) =>
        r.id === rec.id
          ? {
              ...r,
              estado_solicitud: 'Aprobada',
              revisado_por: revisadoPor,
              fecha_revision: fechaRev,
              historial_estados: nextHistorial,
              socorrista_foto_actual: rec.foto_url || r.socorrista_foto_actual,
            }
          : r
      )
    );
    if (detailRecord?.id === rec.id) {
      setDetailRecord((prev) =>
        prev
          ? {
              ...prev,
              estado_solicitud: 'Aprobada',
              revisado_por: revisadoPor,
              fecha_revision: fechaRev,
              historial_estados: nextHistorial,
            }
          : null
      );
    }

    try {
      const updateSolicitudPromise = (async () => {
        if (rec.source === 'db') {
          let { error } = await supabase
            .from('solicitudes_carnet')
            .update({
              estado_solicitud: 'Aprobada',
              revisado_por: revisadoPor,
              fecha_revision: fechaRev,
              historial_estados: nextHistorial,
              updated_at: fechaRev,
            })
            .eq('id', rec.id);

          if (error) {
            const retry1 = await supabase
              .from('solicitudes_carnet')
              .update({
                estado_solicitud: 'Aprobada',
                revisado_por: revisadoPor,
                fecha_revision: fechaRev,
                updated_at: fechaRev,
              })
              .eq('id', rec.id);
            error = retry1.error;
          }

          if (error) {
            const { error: fallbackErr } = await supabase
              .from('solicitudes_carnet')
              .update({ estado_solicitud: 'Aprobada' })
              .eq('id', rec.id);
            if (fallbackErr) throw fallbackErr;
          }
        } else if (rec.config_clave) {
          const { data: existing } = await supabase
            .from('configuracion')
            .select('valor')
            .eq('clave', rec.config_clave)
            .maybeSingle();
          const currentObj = existing?.valor ? JSON.parse(existing.valor) : {};
          await supabase
            .from('configuracion')
            .update({
              valor: JSON.stringify({
                ...currentObj,
                estado_solicitud: 'Aprobada',
                revisado_por: revisadoPor,
                fecha_revision: fechaRev,
                historial_estados: nextHistorial,
              }),
            })
            .eq('clave', rec.config_clave);
        }
      })();

      const syncPhotoPromise =
        rec.foto_url && rec.socorrista_id
          ? supabase
              .from('socorristas')
              .update({ foto_url: rec.foto_url })
              .eq('id', rec.socorrista_id)
          : Promise.resolve();

      await Promise.all([updateSolicitudPromise, syncPhotoPromise]);

      void logActivity('Aceptó solicitud de carnet para emisión', 'SolicitudCarnet', String(rec.id), {
        socorrista: rec.socorrista_nombre,
        carnet: rec.carnet,
        estado: 'Aprobada',
      });

      notifySolicitudesUpdatedLocal();
      setFeedbackSuccess(
        `Solicitud de ${rec.socorrista_nombre} aceptada. Ahora está disponible en Generar Carnet.`
      );
    } catch (err: any) {
      console.error('Error aceptando solicitud de carnet:', err);
      // Revertir solo esta fila si la escritura falló
      setRecords((prev) => prev.map((r) => (r.id === rec.id ? prevSnapshot : r)));
      if (detailRecord?.id === rec.id) {
        setDetailRecord(prevSnapshot);
      }
      setFeedbackError('No se pudo aceptar la solicitud: ' + (err?.message || 'Error de red'));
    } finally {
      setSavingQuickActionId(null);
    }
  };

  const handleReplacementPhotoReady = async (
    file: File,
    previewUrl: string,
    meta?: CarnetPhotoReadyMeta
  ) => {
    if (photoModalMode === 'crop-direct' && quickCropRecord) {
      const target = quickCropRecord;
      setSavingQuickActionId(target.id);
      setFeedbackError(null);
      setFeedbackSuccess(null);
      try {
        const uploadedUrl = await uploadCarnetPhotoWithFallback(
          file,
          `${target.carnet || `SOC_${target.socorrista_id}`}_recorte`
        );
        const nowIso = getElSalvadorIsoTimestamp();
        const revisadoPor = currentCarnetReviewer.nombre;

        if (target.source === 'db') {
          const fullPayload: any = {
            foto_url: uploadedUrl,
            updated_at: nowIso,
            revisado_por: revisadoPor,
            fecha_revision: nowIso,
          };
          if (meta?.analysis) {
            fullPayload.foto_analisis = {
              status: meta.analysis.status,
              score: meta.analysis.score,
              summary: meta.analysis.summary,
              checked_at: nowIso,
            };
          }
          if (typeof meta?.backgroundReplaced === 'boolean') {
            fullPayload.foto_fondo_reemplazado = meta.backgroundReplaced;
          }

          const { error } = await supabase
            .from('solicitudes_carnet')
            .update(fullPayload)
            .eq('id', target.id);

          if (error) {
            const { error: fallbackErr } = await supabase
              .from('solicitudes_carnet')
              .update({ foto_url: uploadedUrl })
              .eq('id', target.id);
            if (fallbackErr) throw fallbackErr;
          }
        } else if (target.config_clave) {
          const { data: existing } = await supabase
            .from('configuracion')
            .select('valor')
            .eq('clave', target.config_clave)
            .maybeSingle();
          const currentObj = existing?.valor ? JSON.parse(existing.valor) : {};
          await supabase
            .from('configuracion')
            .update({
              valor: JSON.stringify({
                ...currentObj,
                foto_url: uploadedUrl,
                revisado_por: revisadoPor,
                fecha_revision: nowIso,
              }),
            })
            .eq('clave', target.config_clave);
        }

        // Si ya estaba aprobada, mantener sincronizada la foto en el perfil del socorrista
        if (isAcceptedCarnetEstado(target.estado_solicitud) && target.socorrista_id) {
          await supabase
            .from('socorristas')
            .update({ foto_url: uploadedUrl })
            .eq('id', target.socorrista_id);
        }

        setRecords((prev) =>
          prev.map((r) =>
            r.id === target.id
              ? {
                  ...r,
                  foto_url: uploadedUrl,
                  socorrista_foto_actual: isAcceptedCarnetEstado(target.estado_solicitud)
                    ? uploadedUrl
                    : r.socorrista_foto_actual,
                }
              : r
          )
        );
        if (detailRecord?.id === target.id) {
          setDetailRecord((prev) => (prev ? { ...prev, foto_url: uploadedUrl } : null));
        }

        void logActivity('Recortó/editó fotografía de solicitud de carnet', 'SolicitudCarnet', String(target.id), {
          socorrista: target.socorrista_nombre,
          carnet: target.carnet,
          fondo_reemplazado: Boolean(meta?.backgroundReplaced),
          evaluacion: meta?.analysis?.status || null,
        });

        notifySolicitudesUpdatedLocal();
        setFeedbackSuccess(
          `Fotografía de ${target.socorrista_nombre} recortada y guardada correctamente.`
        );
      } catch (err: any) {
        console.error('Error guardando recorte directo:', err);
        setFeedbackError('No se pudo guardar el recorte de fotografía: ' + (err?.message || 'Error de red'));
      } finally {
        setSavingQuickActionId(null);
        setQuickCropRecord(null);
      }
      return;
    }

    setEditReplacementFile(file);
    setEditReplacementPreview(previewUrl);
    setEditPhotoMeta(meta || null);
    setApplyFotoToProfile(true);
  };

  const handleSaveStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRecord || !canEdit) return;
    setSavingEdit(true);
    setFeedbackError(null);
    setFeedbackSuccess(null);
    try {
      const revisadoPor = currentCarnetReviewer.nombre;
      const fechaRev = getElSalvadorIsoTimestamp();

      let updatedFotoUrl = editRecord.foto_url;
      if (editReplacementFile) {
        updatedFotoUrl = await uploadCarnetPhotoWithFallback(
          editReplacementFile,
          `${editRecord.carnet || `SOC_${editRecord.socorrista_id}`}_solicitud`
        );
      }

      let savedEstado = editEstado;
      const cleanObs = editObservaciones.trim() || null;
      const estadoChanged = editEstado !== editRecord.estado_solicitud;
      const obsChanged = (cleanObs || '') !== (editRecord.observaciones || '').trim();
      const shouldAppendHistory = estadoChanged || obsChanged;
      const isObservadaTarget = editEstado === 'Observada';

      const nextHistorial = shouldAppendHistory
        ? appendCarnetHistorialEntry(
            editRecord,
            {
              estado_anterior: editRecord.estado_solicitud,
              estado_nuevo: editEstado,
              fecha: fechaRev,
              usuario_nombre: revisadoPor,
              usuario_email: currentCarnetReviewer.email,
              usuario_id: user?.id || null,
              tipo_evento: isObservadaTarget
                ? 'observacion'
                : editEstado === 'Cancelada'
                ? 'cancelacion'
                : 'cambio_estado',
              observacion: isObservadaTarget ? cleanObs : null,
              comentario: cleanObs || (isObservadaTarget ? 'Solicitud marcada como Observada' : null),
            },
            adminTokens
          )
        : buildCarnetSolicitudTimeline(editRecord, adminTokens);

      if (editRecord.source === 'db') {
        const auditPayload: any = {
          estado_solicitud: editEstado,
          observaciones: cleanObs,
          revisado_por: revisadoPor,
          fecha_revision: fechaRev,
          historial_estados: nextHistorial,
          updated_at: fechaRev,
        };
        if (isObservadaTarget) {
          auditPayload.fue_observada = true;
          if (cleanObs) auditPayload.ultima_observacion = cleanObs;
          auditPayload.ultima_observacion_por = revisadoPor;
          auditPayload.ultima_observacion_at = fechaRev;
          auditPayload.total_observaciones = Number(editRecord.total_observaciones || 0) + 1;
        }
        if (updatedFotoUrl !== editRecord.foto_url) {
          auditPayload.foto_url = updatedFotoUrl;
        }
        if (editPhotoMeta?.analysis) {
          auditPayload.foto_analisis = {
            status: editPhotoMeta.analysis.status,
            score: editPhotoMeta.analysis.score,
            summary: editPhotoMeta.analysis.summary,
            checked_at: fechaRev,
          };
        }
        if (typeof editPhotoMeta?.backgroundReplaced === 'boolean') {
          auditPayload.foto_fondo_reemplazado = editPhotoMeta.backgroundReplaced;
        }
        if (editEstado === 'Completado' || editEstado === 'Completada') {
          auditPayload.fecha_completado = fechaRev;
          auditPayload.completado_por = revisadoPor;
        }

        let { error } = await supabase
          .from('solicitudes_carnet')
          .update(auditPayload)
          .eq('id', editRecord.id);

        if (error) {
          // Fallback sin columnas nuevas de migración 81
          const payload53: any = {
            estado_solicitud: editEstado,
            observaciones: cleanObs,
            revisado_por: revisadoPor,
            fecha_revision: fechaRev,
            updated_at: fechaRev,
          };
          if (updatedFotoUrl !== editRecord.foto_url) payload53.foto_url = updatedFotoUrl;
          if (editEstado === 'Completado' || editEstado === 'Completada') {
            payload53.fecha_completado = fechaRev;
            payload53.completado_por = revisadoPor;
          }
          const retry0 = await supabase
            .from('solicitudes_carnet')
            .update(payload53)
            .eq('id', editRecord.id);
          error = retry0.error;
        }

        if (error) {
          // Fallback sin columnas nuevas de migración 53
          const basePayload: any = {
            estado_solicitud: editEstado,
            observaciones: cleanObs,
            revisado_por: revisadoPor,
            fecha_revision: fechaRev,
          };
          if (updatedFotoUrl !== editRecord.foto_url) {
            basePayload.foto_url = updatedFotoUrl;
          }
          const retry1 = await supabase
            .from('solicitudes_carnet')
            .update(basePayload)
            .eq('id', editRecord.id);
          error = retry1.error;

          // Si el CHECK constraint previo aún no acepta 'Completado', usar 'Completada' sin fallar
          if (error && editEstado === 'Completado') {
            savedEstado = 'Completada';
            const retry2 = await supabase
              .from('solicitudes_carnet')
              .update({ ...basePayload, estado_solicitud: 'Completada' })
              .eq('id', editRecord.id);
            error = retry2.error;
          }

          if (error) {
            const minimalPayload: any = { estado_solicitud: savedEstado };
            if (updatedFotoUrl !== editRecord.foto_url) {
              minimalPayload.foto_url = updatedFotoUrl;
            }
            const { error: fallbackErr } = await supabase
              .from('solicitudes_carnet')
              .update(minimalPayload)
              .eq('id', editRecord.id);
            if (fallbackErr) throw fallbackErr;
          }
        }
      } else if (editRecord.config_clave) {
        const { data: existing } = await supabase
          .from('configuracion')
          .select('valor')
          .eq('clave', editRecord.config_clave)
          .maybeSingle();

        const currentObj = existing?.valor ? JSON.parse(existing.valor) : {};
        await supabase
          .from('configuracion')
          .update({
            valor: JSON.stringify({
              ...currentObj,
              foto_url: updatedFotoUrl,
              estado_solicitud: savedEstado,
              observaciones: cleanObs,
              revisado_por: revisadoPor,
              fecha_revision: fechaRev,
              historial_estados: nextHistorial,
              ...(isObservadaTarget
                ? {
                    fue_observada: true,
                    ultima_observacion: cleanObs || currentObj.ultima_observacion || null,
                    ultima_observacion_por: revisadoPor,
                    ultima_observacion_at: fechaRev,
                    total_observaciones: Number(currentObj.total_observaciones || 0) + 1,
                  }
                : {}),
            }),
          })
          .eq('clave', editRecord.config_clave);
      }

      // Sincronizar foto al perfil en segundo plano si se marcó o al aceptar la solicitud
      if ((applyFotoToProfile || isAcceptedCarnetEstado(savedEstado)) && updatedFotoUrl && editRecord.socorrista_id) {
        void supabase
          .from('socorristas')
          .update({ foto_url: updatedFotoUrl })
          .eq('id', editRecord.socorrista_id);
      }

      setRecords((prev) =>
        prev.map((r) =>
          r.id === editRecord.id
            ? {
                ...r,
                foto_url: updatedFotoUrl,
                estado_solicitud: savedEstado,
                observaciones: cleanObs,
                revisado_por: revisadoPor,
                fecha_revision: fechaRev,
                historial_estados: nextHistorial,
                ...(isObservadaTarget
                  ? {
                      fue_observada: true,
                      ultima_observacion: cleanObs || r.ultima_observacion || null,
                      ultima_observacion_por: revisadoPor,
                      ultima_observacion_at: fechaRev,
                      total_observaciones: Number(r.total_observaciones || 0) + 1,
                    }
                  : {}),
                socorrista_foto_actual:
                  (applyFotoToProfile || isAcceptedCarnetEstado(savedEstado)) && updatedFotoUrl
                    ? updatedFotoUrl
                    : r.socorrista_foto_actual,
              }
            : r
        )
      );

      void logActivity(`Actualizó solicitud de carnet a ${savedEstado}`, 'SolicitudCarnet', String(editRecord.id), {
        socorrista: editRecord.socorrista_nombre,
        carnet: editRecord.carnet,
        estado: savedEstado,
        observaciones: editObservaciones,
        foto_actualizada: Boolean(editReplacementFile),
      });

      notifySolicitudesUpdatedLocal();
      if (isAcceptedCarnetEstado(savedEstado)) {
        setFeedbackSuccess(
          `Solicitud de ${editRecord.socorrista_nombre} aceptada. Ya está visible en Generar Carnet.`
        );
      } else {
        setFeedbackSuccess(`Solicitud de ${editRecord.socorrista_nombre} actualizada a ${savedEstado}.`);
      }
      setEditRecord(null);
    } catch (err: any) {
      console.error('Error updating carnet request:', err);
      setFeedbackError('No se pudo actualizar la solicitud de carnet: ' + (err?.message || 'Error de red'));
    } finally {
      setSavingEdit(false);
    }
  };

  const selectableFilteredRecords = useMemo(
    () => filteredRecords.filter((r) => !isClosedCarnetEstado(r.estado_solicitud)),
    [filteredRecords]
  );

  const selectedRecords = useMemo(
    () =>
      records.filter(
        (r) => selectedIds.has(String(r.id)) && !isClosedCarnetEstado(r.estado_solicitud)
      ),
    [records, selectedIds]
  );

  const toggleSelectRecord = (rec: SolicitudCarnetRecord) => {
    if (!canEdit || isClosedCarnetEstado(rec.estado_solicitud)) return;
    const key = String(rec.id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allVisibleSelectableChecked = useMemo(() => {
    const visibleSelectable = paginatedRecords.filter((r) => !isClosedCarnetEstado(r.estado_solicitud));
    if (visibleSelectable.length === 0) return false;
    return visibleSelectable.every((r) => selectedIds.has(String(r.id)));
  }, [paginatedRecords, selectedIds]);

  const toggleSelectVisiblePage = () => {
    const visibleSelectable = paginatedRecords.filter((r) => !isClosedCarnetEstado(r.estado_solicitud));
    if (visibleSelectable.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelectableChecked) {
        visibleSelectable.forEach((r) => next.delete(String(r.id)));
      } else {
        visibleSelectable.forEach((r) => next.add(String(r.id)));
      }
      return next;
    });
  };

  const selectAllFilteredSelectable = () => {
    setSelectedIds(new Set(selectableFilteredRecords.map((r) => String(r.id))));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const executeBulkCarnetAction = async (
    action: 'Aprobada' | 'En revisión' | 'Observada' | 'Completado' | 'Cancelada',
    noteText = '',
    syncPhotos = true
  ) => {
    if (!canEdit || selectedRecords.length === 0) return;
    const cleanNote = noteText.trim();
    if (action === 'Observada' && !cleanNote) {
      setFeedbackError('Escribe una observación para aplicar en lote (por ejemplo sobre cargo, especialidades o fotografía).');
      return;
    }
    if (action === 'Cancelada' && !cleanNote) {
      setFeedbackError('Escribe el motivo de cancelación para cancelar en lote.');
      return;
    }

    setBulkProcessing(true);
    setFeedbackError(null);
    setFeedbackSuccess(null);

    const revisadoPor = currentCarnetReviewer.nombre;
    const fechaRev = getElSalvadorIsoTimestamp();
    const succeededMap = new Map<string, string>();
    let failCount = 0;

    try {
      if (action === 'Cancelada') {
        const cancelResults = await Promise.allSettled(
          selectedRecords.map(async (rec) => {
            const res = await cancelCarnetSolicitudSafe({
              solicitudId: rec.id,
              source: rec.source,
              configClave: rec.config_clave,
              motivo_cancelacion: cleanNote,
              cancelado_por: revisadoPor,
            });
            if (!res.ok) throw new Error(res.error || 'Error al cancelar');
            return String(rec.id);
          })
        );
        cancelResults.forEach((r) => {
          if (r.status === 'fulfilled') succeededMap.set(r.value, 'Cancelada');
          else failCount += 1;
        });
      } else {
        const dbRecs = selectedRecords.filter((r) => r.source === 'db');
        const configRecs = selectedRecords.filter((r) => r.source !== 'db' && r.config_clave);

        // 1. Actualización en un solo lote SQL (.in('id', ...)) para registros en tabla DB
        if (dbRecs.length > 0) {
          const dbIds = dbRecs.map((r) => r.id);
          let savedEstado: string = action;
          const payload: Record<string, any> = {
            estado_solicitud: action,
            revisado_por: revisadoPor,
            fecha_revision: fechaRev,
            updated_at: fechaRev,
          };
          if (cleanNote) payload.observaciones = cleanNote;
          if (action === 'Completado') {
            payload.fecha_completado = fechaRev;
            payload.completado_por = revisadoPor;
          }

          let { error } = await supabase
            .from('solicitudes_carnet')
            .update(payload)
            .in('id', dbIds);

          if (error) {
            const basePayload: Record<string, any> = {
              estado_solicitud: action,
              revisado_por: revisadoPor,
              fecha_revision: fechaRev,
            };
            if (cleanNote) basePayload.observaciones = cleanNote;
            const retry1 = await supabase
              .from('solicitudes_carnet')
              .update(basePayload)
              .in('id', dbIds);
            error = retry1.error;

            if (error && action === 'Completado') {
              savedEstado = 'Completada';
              const retry2 = await supabase
                .from('solicitudes_carnet')
                .update({ ...basePayload, estado_solicitud: 'Completada' })
                .in('id', dbIds);
              error = retry2.error;
            }
            if (error) {
              const retryMin = await supabase
                .from('solicitudes_carnet')
                .update({ estado_solicitud: savedEstado })
                .in('id', dbIds);
              error = retryMin.error;
            }
          }

          if (!error) {
            dbRecs.forEach((r) => succeededMap.set(String(r.id), savedEstado));
          } else {
            console.error('Error en actualización masiva DB solicitudes_carnet:', error);
            failCount += dbRecs.length;
          }
        }

        // 2. Registros de respaldo en configuracion en paralelo
        if (configRecs.length > 0) {
          const cfgResults = await Promise.allSettled(
            configRecs.map(async (rec) => {
              const { data: existing } = await supabase
                .from('configuracion')
                .select('valor')
                .eq('clave', rec.config_clave!)
                .maybeSingle();
              const currentObj = existing?.valor ? JSON.parse(existing.valor) : {};
              const nextHistCfg = appendCarnetHistorialEntry(
                rec,
                {
                  estado_anterior: rec.estado_solicitud,
                  estado_nuevo: action,
                  fecha: fechaRev,
                  usuario_nombre: revisadoPor,
                  usuario_email: currentCarnetReviewer.email,
                  usuario_id: user?.id || null,
                  tipo_evento: action === 'Observada' ? 'observacion' : 'cambio_estado',
                  observacion: action === 'Observada' ? cleanNote || null : null,
                  comentario: cleanNote || `Acción en lote: ${action}`,
                },
                adminTokens
              );
              const { error } = await supabase
                .from('configuracion')
                .update({
                  valor: JSON.stringify({
                    ...currentObj,
                    estado_solicitud: action,
                    observaciones: cleanNote || currentObj.observaciones || null,
                    revisado_por: revisadoPor,
                    fecha_revision: fechaRev,
                    historial_estados: nextHistCfg,
                    ...(action === 'Observada'
                      ? {
                          fue_observada: true,
                          ultima_observacion: cleanNote || currentObj.ultima_observacion || null,
                          ultima_observacion_por: revisadoPor,
                          ultima_observacion_at: fechaRev,
                          total_observaciones: Number(currentObj.total_observaciones || 0) + 1,
                        }
                      : {}),
                  }),
                })
                .eq('clave', rec.config_clave!);
              if (error) throw error;
              return String(rec.id);
            })
          );
          cfgResults.forEach((r) => {
            if (r.status === 'fulfilled') succeededMap.set(r.value, action);
            else failCount += 1;
          });
        }

        // 3. Sincronizar fotos aprobadas en paralelo sin bloquear la actualización visual
        if (syncPhotos && isAcceptedCarnetEstado(action)) {
          const toSync = selectedRecords.filter(
            (r) => succeededMap.has(String(r.id)) && r.foto_url && r.socorrista_id
          );
          if (toSync.length > 0) {
            void Promise.allSettled(
              toSync.map((r) =>
                supabase
                  .from('socorristas')
                  .update({ foto_url: r.foto_url })
                  .eq('id', r.socorrista_id)
              )
            );
          }
        }
      }

      const okCount = succeededMap.size;

      // Actualizar en memoria solo las filas afectadas (sin desmontar ni recargar toda la tabla)
      if (okCount > 0) {
        setRecords((prev) =>
          prev.map((r) => {
            const nextEstado = succeededMap.get(String(r.id));
            if (!nextEstado) return r;
            const appendedHist = appendCarnetHistorialEntry(
              r,
              {
                estado_anterior: r.estado_solicitud,
                estado_nuevo: nextEstado,
                fecha: fechaRev,
                usuario_nombre: revisadoPor,
                usuario_email: currentCarnetReviewer.email,
                usuario_id: user?.id || null,
                tipo_evento:
                  nextEstado === 'Observada'
                    ? 'observacion'
                    : nextEstado === 'Cancelada'
                    ? 'cancelacion'
                    : 'cambio_estado',
                observacion: nextEstado === 'Observada' ? cleanNote || null : null,
                comentario: cleanNote || `Acción en lote: ${nextEstado}`,
              },
              adminTokens
            );
            if (nextEstado === 'Cancelada') {
              return {
                ...r,
                estado_solicitud: 'Cancelada',
                motivo_cancelacion: cleanNote || r.motivo_cancelacion,
                cancelado_por: revisadoPor,
                fecha_cancelacion: fechaRev,
                historial_estados: appendedHist,
              };
            }
            return {
              ...r,
              estado_solicitud: nextEstado,
              observaciones: cleanNote || r.observaciones,
              revisado_por: revisadoPor,
              fecha_revision: fechaRev,
              historial_estados: appendedHist,
              ...(nextEstado === 'Observada'
                ? {
                    fue_observada: true,
                    ultima_observacion: cleanNote || r.ultima_observacion || null,
                    ultima_observacion_por: revisadoPor,
                    ultima_observacion_at: fechaRev,
                    total_observaciones: Number(r.total_observaciones || 0) + 1,
                  }
                : {}),
              socorrista_foto_actual:
                syncPhotos && isAcceptedCarnetEstado(nextEstado) && r.foto_url
                  ? r.foto_url
                  : r.socorrista_foto_actual,
            };
          })
        );
      }

      void logActivity(
        `Aplicó acción en lote (${action}) a ${okCount} solicitudes de carnet`,
        'SolicitudCarnet',
        `LOTE_${okCount}`,
        {
          accion: action,
          exitosas: okCount,
          fallidas: failCount,
          nota: cleanNote || null,
        }
      );

      setBulkModal(null);
      clearSelection();
      notifySolicitudesUpdatedLocal();

      if (okCount > 0) {
        setFeedbackSuccess(
          `Acción en lote aplicada: ${okCount} solicitud${okCount === 1 ? '' : 'es'} marcada${okCount === 1 ? '' : 's'} como ${action}${
            failCount > 0 ? ` (${failCount} con error)` : ''
          }.`
        );
      }
      if (failCount > 0 && okCount === 0) {
        setFeedbackError('No se pudo actualizar ninguna de las solicitudes seleccionadas.');
      }
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleExportExcel = async () => {
    if (filteredRecords.length === 0) return;
    setExporting(true);
    setFeedbackError(null);
    try {
      const XLSX = await import('xlsx');
      const rows = filteredRecords.map((r) => {
        const obsHist = extractCarnetObservacionesHistorial(r, adminTokens);
        const solicitanteLabel = formatSolicitadoPorDisplay(r);
        const solicitanteIsAdmin =
          solicitanteLabel === 'Admin' ||
          isLikelyAdminIdentity(r.solicitado_por, r.solicitado_por_email, { adminTokens });
        return {
          'ID Solicitud': String(r.id),
          'Fecha Solicitud Original': formatFechaSV(r.fecha_solicitud_original || r.fecha_solicitud),
          'Fecha Última Corrección': r.fecha_correccion ? formatFechaSV(r.fecha_correccion) : '',
          Carnet: r.carnet,
          Socorrista: r.socorrista_nombre,
          'Cargo Institucional': r.cargo_institucional || 'Sin cargo',
          Especialidades: (r.especialidades || []).join(', ') || 'Sin especialidades',
          Seccional: r.seccional_nombre,
          'Tipo Solicitud': r.tipo_solicitud,
          Origen: r.es_lote ? `Lote (${r.lote_id || 'LOTE'})` : 'Individual',
          Motivo: r.motivo || (r.tipo_solicitud === 'Nuevo' ? 'Emisión inicial' : 'N/A'),
          'Detalle Motivo': r.detalles_motivo || '',
          Estado: r.estado_solicitud,
          'Fue Observada': r.fue_observada || obsHist.length > 0 ? 'Sí' : 'No',
          Observaciones: r.observaciones || '',
          'Historial Observaciones': obsHist.map((o) => o.texto).join(' | '),
          'Nota Corrección': r.nota_correccion || '',
          'Motivo Cancelación': r.motivo_cancelacion || '',
          'Solicitado Por': solicitanteLabel,
          'Correo Solicitante': solicitanteIsAdmin ? '' : r.solicitado_por_email || '',
          'Fecha Revisión': r.fecha_revision ? formatFechaSV(r.fecha_revision) : '',
          'Fotografía Adjunta': r.foto_url || r.socorrista_foto_actual ? 'Sí' : 'No',
        };
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!cols'] = [
        { wch: 14 },
        { wch: 15 },
        { wch: 14 },
        { wch: 28 },
        { wch: 20 },
        { wch: 16 },
        { wch: 22 },
        { wch: 24 },
        { wch: 18 },
        { wch: 30 },
        { wch: 26 },
        { wch: 26 },
        { wch: 24 },
        { wch: 24 },
        { wch: 15 },
        { wch: 14 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Solicitudes Carnet');

      const periodSuffix =
        periodMode === 'mes'
          ? `_${selectedMonth}`
          : periodMode === 'semana'
          ? `_${selectedWeek}`
          : periodMode === 'rango' && (dateFrom || dateTo)
          ? `_${dateFrom || 'inicio'}_a_${dateTo || 'hoy'}`
          : '_historico';
      XLSX.writeFile(wb, `solicitudes_carnet${periodSuffix}.xlsx`);
    } catch (err) {
      console.error('Error exporting Excel:', err);
      setFeedbackError('No se pudo exportar el archivo Excel.');
    } finally {
      setExporting(false);
    }
  };

  const getEstadoBadge = (estado: string) => {
    switch (estado) {
      case 'Pendiente':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'En revisión':
        return 'bg-blue-50 text-blue-800 border-blue-200';
      case 'Observada':
        return 'bg-orange-50 text-orange-800 border-orange-300';
      case 'Aprobada':
      case 'Aceptada':
        return 'bg-indigo-50 text-indigo-800 border-indigo-200';
      case 'En impresión':
        return 'bg-violet-50 text-violet-800 border-violet-300';
      case 'Lista para entrega':
        return 'bg-teal-50 text-teal-800 border-teal-300';
      case 'Completado':
      case 'Completada':
      case 'Finalizada':
        return 'bg-emerald-800 text-emerald-50 border-emerald-900/50';
      case 'Cancelada':
      case 'Cancelado':
        return 'bg-slate-700 text-slate-100 border-slate-800/70';
      case 'Rechazada':
        return 'bg-rose-50 text-rose-800 border-rose-200';
      default:
        return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  };

  const resetFilters = () => {
    setSearchTerm('');
    setFilterEstado('Activas');
    setFilterSeccional('Todas');
    setFilterUsuario('Todos');
    setPeriodMode('todos');
    setDateFrom('');
    setDateTo('');
    setSortBy('ultimos');
  };

  return (
    <div className="space-y-5">
      {feedbackError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{feedbackError}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackError(null)}
            className="text-rose-500 hover:text-rose-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedbackSuccess && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{feedbackSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackSuccess(null)}
            className="text-emerald-600 hover:text-emerald-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200/70 flex items-center justify-center shrink-0">
            <IdCard className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-slate-900">Solicitudes de Carnet</h2>
              {totalUnreadScope > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black bg-rose-500 text-white shadow-2xs">
                  {totalUnreadScope} sin leer
                </span>
              )}
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                Alcance: {scope === 'global' ? 'Global' : scope === 'seccional' ? `Seccional (${userSeccionalNombre || 'Asignada'})` : 'Solo Usuario'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Seguimiento logístico de emisiones, reposiciones y observaciones fotográficas.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {unreadVisibleRecords.length > 0 && (
            <button
              type="button"
              onClick={() =>
                markManyAsRead(
                  unreadVisibleRecords.map((r) => ({
                    modulo: 'carnet' as const,
                    solicitudKey: getCarnetReadTrackingKey({
                      solicitudKey: r.id,
                      estado: r.estado_solicitud,
                      fechaRevision: r.fecha_revision,
                      canSolveCarnet: canEdit,
                    }),
                  }))
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-xs font-semibold text-sky-900 cursor-pointer transition-colors"
              title="Marcar las solicitudes visibles como leídas"
            >
              <CheckCheck className="w-3.5 h-3.5 text-sky-700" />
              Marcar vistas ({unreadVisibleRecords.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => loadData({ silent: true })}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Actualizando...' : 'Actualizar'}
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting || filteredRecords.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {exporting ? 'Exportando...' : `Exportar Excel (${filteredRecords.length})`}
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Filtradas</p>
            <p className="text-2xl font-black tabular-nums text-slate-900 mt-0.5">{stats.total}</p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <IdCard className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200/70 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-amber-700 uppercase tracking-wider">Pendientes</p>
            <p className="text-2xl font-black tabular-nums text-amber-800 mt-0.5">{stats.pendientes}</p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-indigo-200/70 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-indigo-700 uppercase tracking-wider">Aceptadas</p>
            <p className="text-2xl font-black tabular-nums text-indigo-800 mt-0.5">{stats.aprobadas}</p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Check className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-orange-200/70 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-orange-700 uppercase tracking-wider">Observadas</p>
            <p className="text-2xl font-black tabular-nums text-orange-800 mt-0.5">{stats.observadas}</p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center">
            <AlertTriangle className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-slate-100/90 p-4 rounded-2xl border border-emerald-300/70 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider">Completados</p>
            <p className="text-2xl font-black tabular-nums text-emerald-900 mt-0.5">{stats.completadas}</p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-emerald-800 text-emerald-50 flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-slate-200/80 p-4 rounded-2xl border border-slate-300 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider">Canceladas</p>
            <p className="text-2xl font-black tabular-nums text-slate-800 mt-0.5">{stats.canceladas}</p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-slate-700 text-slate-100 flex items-center justify-center">
            <Ban className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Smart Advanced Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <Filter className="w-4 h-4 text-emerald-600" />
            Filtro Inteligente Avanzado
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            Limpiar filtros
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
            <Filter className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              Alcance activo:{' '}
              <strong className="text-slate-900">
                {scope === 'global'
                  ? 'Global (todas las seccionales)'
                  : scope === 'seccional'
                  ? 'Por Seccional (todos los solicitantes de tu seccional)'
                  : 'Por Usuario (solo tus propias solicitudes)'}
              </strong>
            </span>
          </span>
        </div>

        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            scope === 'usuario' ? 'lg:grid-cols-2' : 'lg:grid-cols-4'
          } gap-3`}
        >
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar carnet, nombre, cargo, especialidad..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
            />
          </div>

          {scope !== 'usuario' && (
            <div>
              <select
                value={filterSeccional}
                onChange={(e) => setFilterSeccional(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
              >
                <option value="Todas">
                  {scope === 'global'
                    ? 'Todas las Seccionales'
                    : scope === 'seccional' && allowedSeccionalIds.length > 1
                    ? `Todas mis Seccionales (${allowedSeccionalIds.length})`
                    : 'Todas las Seccionales'}
                </option>
                {(scope === 'seccional' && allowedSeccionalIds.length > 0
                  ? seccionales.filter((s) => allowedSeccionalIds.includes(s.id))
                  : seccionales
                ).map((s) => (
                  <option key={s.id} value={s.nombre}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>
          )}

          {scope !== 'usuario' && (
            <div>
              <select
                value={filterUsuario}
                onChange={(e) => setFilterUsuario(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
              >
                <option value="Todos">Todos los Usuarios / Solicitantes</option>
                {uniqueUsuarios.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <select
              value={filterEstado}
              onChange={(e) => setFilterEstado(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
            >
              <option value="Activas">Activas / Pendientes</option>
              {ESTADOS_CARNET.filter((est) => !isClosedCarnetEstado(est)).map((est) => (
                <option key={est} value={est}>
                  {est}
                </option>
              ))}
              <option value="Finalizadas">Finalizadas / Completadas</option>
              <option value="Cancelada">Canceladas</option>
              {records.some((r) => isClosedCarnetEstado(r.estado_solicitud) && r.reactivacion_solicitada) && (
                <option value="Reactivacion">Con solicitud de reactivación</option>
              )}
            </select>
          </div>
        </div>

        {/* Period Filter + Sort Controls */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-600 inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              Periodo:
            </span>

            <div className="inline-flex flex-wrap bg-slate-100 p-0.5 rounded-xl border border-slate-200/70 text-xs font-semibold">
              {(['todos', 'mes', 'semana', 'rango'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPeriodMode(m)}
                  className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                    periodMode === m ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {m === 'todos'
                    ? 'Todo el historial'
                    : m === 'mes'
                    ? 'Por Mes'
                    : m === 'semana'
                    ? 'Por Semana'
                    : 'Rango de Fechas'}
                </button>
              ))}
            </div>

            {periodMode === 'mes' && (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white outline-none"
              />
            )}

            {periodMode === 'semana' && (
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  type="week"
                  value={selectedWeek}
                  onChange={(e) => setSelectedWeek(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white outline-none"
                />
                {weekRange && (
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200/70 text-[11px] font-semibold">
                    {weekRange.label}
                  </span>
                )}
              </div>
            )}

            {periodMode === 'rango' && (
              <div className="flex items-center gap-2 flex-wrap">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                  <span>Desde</span>
                  <input
                    type="date"
                    value={dateFrom}
                    max={dateTo || undefined}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white outline-none font-normal text-slate-800"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                  <span>Hasta</span>
                  <input
                    type="date"
                    value={dateTo}
                    min={dateFrom || undefined}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white outline-none font-normal text-slate-800"
                  />
                </label>
                {(dateFrom || dateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDateFrom('');
                      setDateTo('');
                    }}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Limpiar fechas
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 inline-flex items-center gap-1.5 whitespace-nowrap">
              <ArrowUpDown className="w-3.5 h-3.5 text-emerald-600" />
              Ordenar por:
            </span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none text-slate-800 cursor-pointer"
            >
              <option value="ultimos">Últimos solicitados (más recientes)</option>
              <option value="antiguos">Fecha (más antiguos primero)</option>
              <option value="pendientes_primero">Solicitudes pendientes primero</option>
              <option value="estado">Por estado (A–Z)</option>
              <option value="nombre_az">Elemento / Nombre (A–Z)</option>
              <option value="seccional_az">Seccional (A–Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Bulk action bar for managers */}
      {canEdit && selectedRecords.length > 0 && (
        <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-extrabold border border-emerald-400/30 tabular-nums">
              {selectedRecords.length} seleccionada{selectedRecords.length === 1 ? '' : 's'}
            </span>
            {selectableFilteredRecords.length > selectedRecords.length && (
              <button
                type="button"
                onClick={selectAllFilteredSelectable}
                className="text-emerald-300 hover:text-emerald-200 underline underline-offset-2 font-semibold cursor-pointer"
              >
                Seleccionar las {selectableFilteredRecords.length} activas del filtro
              </button>
            )}
            <button
              type="button"
              onClick={clearSelection}
              className="text-slate-300 hover:text-white font-semibold cursor-pointer"
            >
              Limpiar selección
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkProcessing}
              onClick={() =>
                setBulkModal({ action: 'Aprobada', note: '', syncPhotos: true })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Aceptar / Aprobar
            </button>
            <button
              type="button"
              disabled={bulkProcessing}
              onClick={() =>
                executeBulkCarnetAction('En revisión', '', false)
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Clock className="w-3.5 h-3.5" />
              En revisión
            </button>
            <button
              type="button"
              disabled={bulkProcessing}
              onClick={() =>
                setBulkModal({ action: 'Observada', note: '', syncPhotos: false })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Observar
            </button>
            <button
              type="button"
              disabled={bulkProcessing}
              onClick={() =>
                setBulkModal({ action: 'Completado', note: '', syncPhotos: false })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Completar
            </button>
            <button
              type="button"
              disabled={bulkProcessing}
              onClick={() =>
                setBulkModal({ action: 'Cancelada', note: '', syncPhotos: false })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Ban className="w-3.5 h-3.5" />
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-sm">Cargando solicitudes de carnet...</div>
        ) : filteredRecords.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <IdCard className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              {filterEstado === 'Activas'
                ? 'No hay solicitudes de carnet activas o pendientes'
                : 'No hay solicitudes de carnet que coincidan'}
            </p>
            <p className="text-xs text-slate-400">
              {filterEstado === 'Activas'
                ? 'Las solicitudes finalizadas o canceladas se muestran únicamente al seleccionar «Finalizadas / Completadas» o «Canceladas».'
                : 'Ajusta los filtros de seccional, usuario, estado o periodo.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50/80">
                <tr>
                  {canEdit && (
                    <th className="pl-4 pr-2 py-3 text-left w-10">
                      <input
                        type="checkbox"
                        checked={allVisibleSelectableChecked}
                        onChange={toggleSelectVisiblePage}
                        disabled={paginatedRecords.every((r) => isClosedCarnetEstado(r.estado_solicitud))}
                        title="Seleccionar solicitudes activas de esta página"
                        className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:opacity-40"
                      />
                    </th>
                  )}
                  <th className="px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() => setSortBy(sortBy === 'nombre_az' ? 'ultimos' : 'nombre_az')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase"
                      title="Ordenar por nombre del elemento"
                    >
                      Elemento / Carnet
                      <ArrowUpDown className={`w-3 h-3 ${sortBy === 'nombre_az' ? 'text-emerald-600' : 'text-slate-400'}`} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider">Cargo y Especialidades</th>
                  <th className="px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() => setSortBy(sortBy === 'seccional_az' ? 'ultimos' : 'seccional_az')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase"
                      title="Ordenar por seccional"
                    >
                      Seccional / Solicitante
                      <ArrowUpDown className={`w-3 h-3 ${sortBy === 'seccional_az' ? 'text-emerald-600' : 'text-slate-400'}`} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider">Tipo / Motivo</th>
                  <th className="px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() => setSortBy(sortBy === 'ultimos' ? 'antiguos' : 'ultimos')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase"
                      title="Alternar entre más recientes y más antiguos"
                    >
                      Fecha
                      <ArrowUpDown
                        className={`w-3 h-3 ${
                          sortBy === 'ultimos' || sortBy === 'antiguos' ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() =>
                        setSortBy(sortBy === 'pendientes_primero' ? 'estado' : 'pendientes_primero')
                      }
                      className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase"
                      title="Ordenar poniendo solicitudes pendientes primero"
                    >
                      Estado
                      <ArrowUpDown
                        className={`w-3 h-3 ${
                          sortBy === 'pendientes_primero' || sortBy === 'estado' ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right text-[11px] font-bold text-slate-500 uppercase tracking-wider">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {paginatedRecords.map((rec) => {
                  const hasAnyPhoto = Boolean(rec.foto_url || rec.socorrista_foto_actual);
                  const rowUnread = isRecordUnread(rec);
                  const isCompleted = isCompletedCarnetEstado(rec.estado_solicitud);
                  const isCancelled = isCancelledCarnetEstado(rec.estado_solicitud);
                  const isClosed = isCompleted || isCancelled;
                  const isSelected = !isClosed && selectedIds.has(String(rec.id));
                  const showRequesterObservedActions = canCorrectOrCancelObservedInline(rec);

                  const rowClasses = isSelected
                    ? 'bg-emerald-50/70 hover:bg-emerald-50 border-l-4 border-l-emerald-600'
                    : isCancelled
                    ? 'bg-slate-200/85 hover:bg-slate-300/75 border-l-4 border-l-slate-700'
                    : isCompleted
                    ? rowUnread
                      ? 'bg-slate-200/75 hover:bg-slate-200/95 border-l-4 border-l-rose-500 cursor-pointer'
                      : 'bg-slate-200/65 hover:bg-slate-200/90 border-l-4 border-l-emerald-800/80'
                    : rowUnread
                    ? 'bg-sky-50/85 hover:bg-sky-100/75 border-l-4 border-l-rose-500 cursor-pointer'
                    : 'bg-white hover:bg-slate-50/70 border-l-4 border-l-transparent';

                  return (
                    <tr
                      key={String(rec.id)}
                      onClick={() => {
                        if (rowUnread) markRecordAsRead(rec);
                      }}
                      className={`transition-colors ${rowClasses}`}
                    >
                      {canEdit && (
                        <td
                          className="pl-4 pr-2 py-3.5 whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={isClosed}
                            onChange={() => toggleSelectRecord(rec)}
                            title={
                              isClosed
                                ? 'Las solicitudes finalizadas o canceladas no pueden recibir acciones en lote'
                                : 'Seleccionar para acción en lote'
                            }
                            className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                          />
                        </td>
                      )}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div className="relative shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                markRecordAsRead(rec);
                                if (hasAnyPhoto) {
                                  setZoomPhotoInfo({
                                    src: rec.foto_url,
                                    fallbackSrc: rec.socorrista_foto_actual,
                                    nombre: rec.socorrista_nombre,
                                    carnet: rec.carnet,
                                  });
                                } else {
                                  setDetailRecord(rec);
                                }
                              }}
                              title={hasAnyPhoto ? 'Clic para ampliar fotografía del elemento' : 'Sin fotografía registrada'}
                              className={`w-11 h-11 rounded-full bg-slate-200/80 border-2 overflow-hidden flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                isClosed
                                  ? 'border-slate-400 opacity-80 grayscale-[40%] hover:opacity-100'
                                  : 'border-slate-200 hover:border-emerald-400'
                              }`}
                            >
                              <SmartStorageImage
                                src={rec.foto_url}
                                fallbackSrc={rec.socorrista_foto_actual}
                                alt={rec.socorrista_nombre}
                                className="w-full h-full object-cover"
                                fallback={<Camera className="w-4 h-4 text-slate-500" />}
                              />
                            </button>
                            {rowUnread && (
                              <span
                                className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-rose-500 ring-2 ring-white"
                                title="Solicitud no leída"
                              />
                            )}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p
                                className={`text-xs ${
                                  isClosed
                                    ? 'font-bold text-slate-700'
                                    : rowUnread
                                    ? 'font-black text-slate-950'
                                    : 'font-bold text-slate-900'
                                }`}
                              >
                                {rec.socorrista_nombre}
                              </p>
                              {rowUnread && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9px] font-black uppercase tracking-wide">
                                  Sin leer
                                </span>
                              )}
                            </div>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold mt-0.5 ${
                                isClosed
                                  ? 'bg-slate-300/75 text-slate-700'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {rec.carnet}
                            </span>
                            {!isClosed &&
                              (() => {
                                const nameCheck = validateSocorristaNameForCarnet({
                                  nombre_completo: rec.socorrista_nombre,
                                });
                                if (nameCheck.isValid) return null;
                                return (
                                  <p className="text-[10px] font-semibold text-rose-700 flex items-center gap-1 mt-1">
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    <span>
                                      Nombre con símbolos ({nameCheck.invalidSymbols.map((s) => `"${s}"`).join(', ')})
                                    </span>
                                  </p>
                                );
                              })()}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 max-w-[240px]">
                        <div className="space-y-1">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                              rec.cargo_institucional
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {rec.cargo_institucional || 'Sin cargo asignado'}
                          </span>
                          {rec.especialidades && rec.especialidades.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {rec.especialidades.slice(0, 3).map((esp) => (
                                <span
                                  key={esp}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-medium leading-tight"
                                >
                                  {esp}
                                </span>
                              ))}
                              {rec.especialidades.length > 3 && (
                                <span
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold"
                                  title={rec.especialidades.join(', ')}
                                >
                                  +{rec.especialidades.length - 3}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 block">Sin especialidades</span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div
                          className={`text-xs flex items-center gap-1 ${
                            isClosed
                              ? 'font-semibold text-slate-600'
                              : rowUnread
                              ? 'font-bold text-slate-900'
                              : 'font-semibold text-slate-800'
                          }`}
                        >
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {rec.seccional_nombre}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <User className="w-3 h-3 text-slate-400 shrink-0" />
                          {formatSolicitadoPorDisplay(rec)}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 max-w-[260px] xl:max-w-[320px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-xs ${
                              isClosed
                                ? 'font-semibold text-slate-700'
                                : rowUnread
                                ? 'font-bold text-slate-950'
                                : 'font-semibold text-slate-900'
                            }`}
                          >
                            {rec.tipo_solicitud}
                          </span>
                          {rec.es_lote && (
                            <span className="inline-flex px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                              Lote{rec.lote_id ? ` · ${rec.lote_id}` : ''}
                            </span>
                          )}
                        </div>
                        {rec.motivo && (
                          <span
                            className="text-[11px] text-slate-500 block truncate max-w-[230px] xl:max-w-[290px]"
                            title={rec.motivo}
                          >
                            {rec.motivo}
                          </span>
                        )}
                        {rec.observaciones && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              markRecordAsRead(rec);
                              setDetailRecord(rec);
                            }}
                            title={rec.observaciones}
                            className="mt-0.5 flex items-center gap-1 text-[11px] text-orange-700 hover:text-orange-900 max-w-[230px] xl:max-w-[290px] w-full text-left cursor-pointer"
                          >
                            <MessageSquare className="w-3 h-3 shrink-0" />
                            <span className="truncate block min-w-0 flex-1">
                              {rec.observaciones}
                            </span>
                          </button>
                        )}
                        {!rec.observaciones && (rec.ultima_observacion || rec.fue_observada) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              markRecordAsRead(rec);
                              setDetailRecord(rec);
                            }}
                            title={
                              rec.ultima_observacion
                                ? `Observación previa (ya corregida): ${rec.ultima_observacion}`
                                : 'Esta solicitud fue observada anteriormente. Ver historial.'
                            }
                            className="mt-0.5 flex items-center gap-1 text-[11px] text-amber-700 hover:text-amber-900 max-w-[230px] xl:max-w-[290px] w-full text-left cursor-pointer"
                          >
                            <History className="w-3 h-3 shrink-0" />
                            <span className="truncate block min-w-0 flex-1">
                              {rec.ultima_observacion
                                ? `Obs. previa: ${rec.ultima_observacion}`
                                : 'Fue observada · Ver historial'}
                            </span>
                          </button>
                        )}
                        {rec.nota_correccion && !rec.observaciones && !isClosed && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              markRecordAsRead(rec);
                              setDetailRecord(rec);
                            }}
                            title={`Corrección: ${rec.nota_correccion}`}
                            className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-700 hover:text-emerald-900 max-w-[230px] xl:max-w-[290px] w-full text-left cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span className="truncate block min-w-0 flex-1">
                              Corrección: {rec.nota_correccion}
                            </span>
                          </button>
                        )}
                        {isCancelled && rec.motivo_cancelacion && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              markRecordAsRead(rec);
                              setDetailRecord(rec);
                            }}
                            title={rec.motivo_cancelacion}
                            className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600 hover:text-slate-900 max-w-[230px] xl:max-w-[290px] w-full text-left cursor-pointer"
                          >
                            <Ban className="w-3 h-3 shrink-0" />
                            <span className="truncate block min-w-0 flex-1">
                              {rec.motivo_cancelacion}
                            </span>
                          </button>
                        )}
                      </td>

                      <td
                        className={`px-4 py-3.5 whitespace-nowrap text-xs ${
                          isClosed
                            ? 'text-slate-600'
                            : rowUnread
                            ? 'font-semibold text-slate-800'
                            : 'text-slate-600'
                        }`}
                      >
                        <div>
                          {formatFechaSV(rec.fecha_solicitud_original || rec.fecha_solicitud, {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                        {rec.fecha_correccion && (
                          <div
                            className="text-[10px] text-emerald-700 font-medium mt-0.5"
                            title={`Corregida el ${formatFechaHoraSV(rec.fecha_correccion)}`}
                          >
                            Corregida:{' '}
                            {formatFechaSV(rec.fecha_correccion, {
                              day: '2-digit',
                              month: 'short',
                            })}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-0.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${getEstadoBadge(
                              rec.estado_solicitud
                            )}`}
                          >
                            {isCancelled ? (
                              <Ban className="w-3 h-3 shrink-0" />
                            ) : isCompleted ? (
                              <Lock className="w-3 h-3 shrink-0" />
                            ) : null}
                            {rec.estado_solicitud}
                          </span>
                          {(rec.fue_observada || Boolean(rec.fecha_correccion)) &&
                            rec.estado_solicitud !== 'Observada' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenDetail(rec);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 mt-0.5 cursor-pointer"
                                title="Ver observación anterior e historial de cambios"
                              >
                                <History className="w-2.5 h-2.5 shrink-0" />
                                {rec.fecha_correccion ? 'Corregida (ver obs.)' : 'Fue observada'}
                              </button>
                            )}
                          {isClosed && (
                            <span className="text-[10px] font-semibold text-slate-500 pl-1">
                              {isCancelled ? 'Cerrada · Cancelada' : 'Cerrada · Completada'}
                            </span>
                          )}
                          {isClosed && rec.reactivacion_solicitada && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 mt-0.5"
                              title={rec.reactivacion_motivo || 'Reactivación solicitada'}
                            >
                              <RotateCcw className="w-2.5 h-2.5" />
                              Reactivación solicitada
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenDetail(rec);
                            }}
                            className={`p-2 rounded-xl transition-colors cursor-pointer ${
                              isClosed
                                ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/70'
                                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                            }`}
                            title="Ver detalle y evaluación de fotografía"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {showRequesterObservedActions && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenCorrect(rec);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                                title="Corregir nombre del elemento y/o subir nueva fotografía para reenviar"
                              >
                                <Wrench className="w-3.5 h-3.5" />
                                Corregir
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenCancelModal(rec);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-300 hover:border-rose-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                title="Cancelar definitivamente esta solicitud"
                              >
                                <Ban className="w-3.5 h-3.5" />
                                Cancelar
                              </button>
                            </>
                          )}

                          {canEdit && hasAnyPhoto && !isClosed && (
                            <button
                              type="button"
                              disabled={savingQuickActionId === rec.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenDirectCrop(rec);
                              }}
                              className="p-2 rounded-xl text-slate-600 hover:text-emerald-800 hover:bg-emerald-50 border border-transparent hover:border-emerald-200 transition-colors cursor-pointer disabled:opacity-50"
                              title="Recortar fotografía, analizar calidad o reemplazar fondo"
                            >
                              <Crop className="w-4 h-4" />
                            </button>
                          )}

                          {canEdit &&
                            !isAcceptedCarnetEstado(rec.estado_solicitud) &&
                            !isClosed && (
                              <button
                                type="button"
                                disabled={savingQuickActionId === rec.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleQuickAccept(rec);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                title="Aceptar solicitud para habilitarla en Generar Carnet"
                              >
                                <Check className="w-3.5 h-3.5" />
                                {savingQuickActionId === rec.id ? '...' : 'Aceptar'}
                              </button>
                            )}

                          {isClosed ? (
                            canReactivate ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openReactivacionForCarnet(rec, 'reactivate');
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap ${
                                  rec.reactivacion_solicitada
                                    ? 'bg-amber-600 hover:bg-amber-700'
                                    : 'bg-emerald-700 hover:bg-emerald-800'
                                }`}
                                title="Reactivar solicitud cerrada"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Reactivar
                              </button>
                            ) : rec.reactivacion_solicitada ? (
                              <span
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold whitespace-nowrap"
                                title={rec.reactivacion_motivo || 'Solicitud de reactivación en revisión'}
                              >
                                <Clock className="w-3.5 h-3.5" />
                                Reactivación enviada
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openReactivacionForCarnet(rec, 'request');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                                title="Solicitar reactivación de esta solicitud cerrada"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Solicitar reactivación
                              </button>
                            )
                          ) : (
                            canEdit && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenEdit(rec);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200/70"
                                title="Gestionar estado, fotografía u observaciones"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Gestionar
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <PaginationBar
              currentPage={currentPage}
              totalItems={filteredRecords.length}
              pageSize={CARNET_PAGE_SIZE}
              onPageChange={setCurrentPage}
              itemLabel="solicitudes de carnet"
            />
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {detailRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Detalle de Solicitud de Carnet</h3>
                <p className="text-2xs text-slate-500 font-mono">{detailRecord.carnet}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRecord(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Closed Banner for Completed / Cancelled Requests */}
              {isClosedCarnetEstado(detailRecord.estado_solicitud) && (
                <div
                  className={`p-3 rounded-2xl border flex items-start gap-2.5 text-xs ${
                    isCancelledCarnetEstado(detailRecord.estado_solicitud)
                      ? 'bg-slate-800 text-slate-100 border-slate-700'
                      : 'bg-emerald-900 text-emerald-50 border-emerald-800'
                  }`}
                >
                  {isCancelledCarnetEstado(detailRecord.estado_solicitud) ? (
                    <Ban className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                  ) : (
                    <Lock className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <p className="font-bold">
                      {isCancelledCarnetEstado(detailRecord.estado_solicitud)
                        ? 'Solicitud Cerrada — Cancelada'
                        : 'Solicitud Cerrada — Trámite Completado'}
                    </p>
                    {isCancelledCarnetEstado(detailRecord.estado_solicitud) &&
                      detailRecord.motivo_cancelacion && (
                        <p className="text-[11px] text-slate-300">
                          Motivo: {detailRecord.motivo_cancelacion}
                        </p>
                      )}
                    {isCancelledCarnetEstado(detailRecord.estado_solicitud) &&
                      detailRecord.fecha_cancelacion && (
                        <p className="text-[11px] text-slate-400">
                          Cancelada el {formatFechaHoraSV(detailRecord.fecha_cancelacion)}
                        </p>
                      )}
                  </div>
                </div>
              )}

              <div className="flex items-start gap-4">
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (detailRecord.foto_url || detailRecord.socorrista_foto_actual) {
                        setZoomPhotoInfo({
                          src: detailRecord.foto_url,
                          fallbackSrc: detailRecord.socorrista_foto_actual,
                          nombre: detailRecord.socorrista_nombre,
                          carnet: detailRecord.carnet,
                        });
                      }
                    }}
                    className="group relative w-28 h-28 rounded-2xl bg-slate-200/80 border-2 border-slate-300 overflow-hidden flex items-center justify-center shadow-xs cursor-zoom-in"
                    title="Clic para ver fotografía en tamaño completo"
                  >
                    <SmartStorageImage
                      src={detailRecord.foto_url}
                      fallbackSrc={detailRecord.socorrista_foto_actual}
                      alt={detailRecord.socorrista_nombre}
                      className="w-full h-full object-cover"
                      fallback={
                        <div className="flex flex-col items-center justify-center text-slate-500 px-2 text-center">
                          <Camera className="w-7 h-7 mb-1 text-slate-400" />
                          <span className="text-[10px] font-semibold leading-tight">Sin foto legible</span>
                        </div>
                      }
                    />
                    {(detailRecord.foto_url || detailRecord.socorrista_foto_actual) && (
                      <span className="absolute bottom-1.5 right-1.5 p-1 rounded-lg bg-slate-900/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                        <ZoomIn className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </button>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {detailRecord.foto_url ? 'Foto de solicitud' : detailRecord.socorrista_foto_actual ? 'Foto en perfil' : 'Sin fotografía'}
                  </span>
                </div>

                <div className="space-y-1 text-xs min-w-0">
                  <p className="text-sm font-bold text-slate-900">{detailRecord.socorrista_nombre}</p>
                  <p className="text-slate-600">Seccional: <strong>{detailRecord.seccional_nombre}</strong></p>
                  <p className="text-slate-600">
                    Cargo institucional:{' '}
                    <strong className={detailRecord.cargo_institucional ? 'text-emerald-900' : 'text-amber-700'}>
                      {detailRecord.cargo_institucional || 'Sin cargo asignado'}
                    </strong>
                  </p>
                  <div className="text-slate-600">
                    <span>Especialidades: </span>
                    {detailRecord.especialidades && detailRecord.especialidades.length > 0 ? (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {detailRecord.especialidades.map((esp) => (
                          <span
                            key={esp}
                            className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700"
                          >
                            {esp}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <strong className="text-slate-400">Ninguna registrada</strong>
                    )}
                  </div>
                  <p className="text-slate-600">Tipo: <strong>{detailRecord.tipo_solicitud}</strong></p>
                  {detailRecord.motivo && (
                    <p className="text-slate-600">Motivo: <strong>{detailRecord.motivo}</strong></p>
                  )}
                  <div className="pt-1 flex flex-wrap items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getEstadoBadge(detailRecord.estado_solicitud)}`}>
                      {isCancelledCarnetEstado(detailRecord.estado_solicitud) ? (
                        <Ban className="w-3 h-3" />
                      ) : isCompletedCarnetEstado(detailRecord.estado_solicitud) ? (
                        <Lock className="w-3 h-3" />
                      ) : null}
                      {detailRecord.estado_solicitud}
                    </span>
                    {canEdit &&
                      !isClosedCarnetEstado(detailRecord.estado_solicitud) &&
                      (detailRecord.foto_url || detailRecord.socorrista_foto_actual) && (
                        <button
                          type="button"
                          onClick={() => handleOpenDirectCrop(detailRecord)}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-800 border border-slate-200 hover:bg-slate-200 cursor-pointer"
                        >
                          <Crop className="w-3 h-3" />
                          Recortar / Fondo
                        </button>
                      )}
                    {canEdit &&
                      !isAcceptedCarnetEstado(detailRecord.estado_solicitud) &&
                      !isClosedCarnetEstado(detailRecord.estado_solicitud) && (
                        <button
                          type="button"
                          disabled={savingQuickActionId === detailRecord.id}
                          onClick={() => handleQuickAccept(detailRecord)}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          Aceptar
                        </button>
                      )}
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = detailRecord;
                          setDetailRecord(null);
                          handleOpenEdit(target);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        Gestionar
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Evaluación automática local de la fotografía */}
              {(analyzingDetail || detailAnalysis) && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <ScanFace className="w-3.5 h-3.5 text-emerald-700" />
                      Análisis de Fotografía
                    </span>
                    {detailAnalysis && (
                      <span
                        className={`text-xs font-bold tabular-nums ${
                          detailAnalysis.status === 'aceptable'
                            ? 'text-emerald-700'
                            : detailAnalysis.status === 'observaciones'
                            ? 'text-amber-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {detailAnalysis.status === 'aceptable'
                          ? 'Aceptable'
                          : detailAnalysis.status === 'observaciones'
                          ? 'Con observaciones'
                          : 'No recomendable'}{' '}
                        · {detailAnalysis.score}%
                      </span>
                    )}
                  </div>
                  {analyzingDetail ? (
                    <p className="text-[11px] text-slate-500">Evaluando lineamientos de carnet...</p>
                  ) : detailAnalysis ? (
                    <>
                      <p className="text-[11px] text-slate-600">{detailAnalysis.summary}</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {detailAnalysis.checks.map((chk) => (
                          <div key={chk.id} className="flex items-start gap-1.5 text-[11px]">
                            {chk.status === 'pass' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            ) : chk.status === 'warn' ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                            )}
                            <span className="text-slate-700 leading-tight">{chk.label}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : null}
                </div>
              )}

              {detailRecord.detalles_motivo && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                  <span className="font-bold block mb-0.5">Detalle del motivo:</span>
                  {detailRecord.detalles_motivo}
                </div>
              )}

              {detailRecord.observaciones && (
                <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 text-xs text-orange-900">
                  <span className="font-bold block mb-0.5">Observaciones logísticas:</span>
                  {detailRecord.observaciones}
                </div>
              )}

              {detailRecord.estado_solicitud === 'Observada' &&
                (canCorrect ? (
                  <div className="p-3.5 rounded-2xl bg-orange-50/90 border border-orange-300 space-y-2.5">
                    <p className="text-xs font-bold text-orange-950">
                      Acciones disponibles para esta solicitud observada:
                    </p>
                    <p className="text-[11px] text-orange-900/90 leading-snug">
                      Puedes corregir el nombre según DUI y/o cargar una nueva fotografía para reenviar la solicitud, o cancelarla si ya no se requiere.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleOpenCorrect(detailRecord)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        Corregir Nombre / Foto
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenCancelModal(detailRecord)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-300 hover:border-rose-300 text-xs font-bold cursor-pointer transition-colors"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Cancelar Solicitud
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-600">
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      Acceso de solo lectura: puedes ver la solicitud y la observación, pero no tienes permiso para corregirla ni cancelarla.
                    </span>
                  </div>
                ))}

              {detailRecord.nota_correccion && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <span className="font-bold block mb-0.5">
                    Nota de corrección enviada
                    {detailRecord.fecha_correccion ? ` (${formatFechaHoraSV(detailRecord.fecha_correccion)})` : ''}:
                  </span>
                  {detailRecord.nota_correccion}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-xl border border-slate-100">
                <div>
                  <span className="text-slate-400 block">Solicitado por</span>
                  <span className="font-semibold text-slate-800">{formatSolicitadoPorDisplay(detailRecord)}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Fecha solicitud original</span>
                  <span className="font-semibold text-slate-800">
                    {formatFechaHoraSV(detailRecord.fecha_solicitud_original || detailRecord.fecha_solicitud)}
                  </span>
                </div>
                {detailRecord.fecha_correccion && (
                  <div>
                    <span className="text-slate-400 block">Última corrección enviada</span>
                    <span className="font-semibold text-emerald-800">
                      {formatFechaHoraSV(detailRecord.fecha_correccion)}
                    </span>
                  </div>
                )}
                {detailRecord.fecha_revision && (
                  <div className={detailRecord.fecha_correccion ? '' : 'col-span-2'}>
                    <span className="text-slate-400 block">Última actualización de estado</span>
                    <span className="font-semibold text-slate-800">
                      {formatFechaHoraSV(detailRecord.fecha_revision)}
                    </span>
                  </div>
                )}
              </div>

              {/* Resumen de observaciones históricas (permite saber qué observación tuvo aunque ya haya sido corregida) */}
              {(() => {
                const obsHistory = extractCarnetObservacionesHistorial(detailRecord, adminTokens);
                const fullTimeline = buildCarnetSolicitudTimeline(detailRecord, adminTokens);
                return (
                  <div className="space-y-3">
                    {obsHistory.length > 0 && (
                      <div className="rounded-2xl bg-amber-50/75 border border-amber-200 p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-amber-900 inline-flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                            <span>Historial de observaciones registradas</span>
                          </h4>
                          <span className="text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full tabular-nums">
                            {obsHistory.length} {obsHistory.length === 1 ? 'observación' : 'observaciones'}
                          </span>
                        </div>
                        <div className="space-y-2">
                          {obsHistory.map((obs, idx) => (
                            <div
                              key={`${obs.fecha}-${idx}`}
                              className="p-2.5 rounded-xl bg-white/90 border border-amber-200/80 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="font-bold text-slate-800 inline-flex items-center gap-1.5">
                                  <span>{obs.revisadoPor}</span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                      obs.resuelta
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : 'bg-orange-50 text-orange-800 border-orange-200'
                                    }`}
                                  >
                                    {obs.resuelta ? 'Corregida / Atendida' : 'Activa'}
                                  </span>
                                </span>
                                {obs.fecha && (
                                  <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                                    {formatFechaHoraSV(obs.fecha)}
                                  </span>
                                )}
                              </div>
                              <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                                {obs.texto}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Bitácora cronológica completa de todos los estados */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5 text-slate-400" />
                          <span>Historial completo de estados y cambios</span>
                        </h4>
                        <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                          {fullTimeline.length} {fullTimeline.length === 1 ? 'evento' : 'eventos'}
                        </span>
                      </div>
                      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                        {fullTimeline.map((entry, idx) => {
                          const isObs =
                            entry.tipo_evento === 'observacion' || entry.estado_nuevo === 'Observada';
                          const isCorr = entry.tipo_evento === 'correccion';
                          const isCancel =
                            entry.tipo_evento === 'cancelacion' ||
                            entry.estado_nuevo === 'Cancelada' ||
                            entry.estado_nuevo === 'Cancelado';
                          const dotClass = isObs
                            ? 'bg-orange-500'
                            : isCorr
                            ? 'bg-emerald-500'
                            : isCancel
                            ? 'bg-slate-600'
                            : isCompletedCarnetEstado(entry.estado_nuevo)
                            ? 'bg-emerald-600'
                            : isAcceptedCarnetEstado(entry.estado_nuevo)
                            ? 'bg-indigo-600'
                            : 'bg-sky-500';

                          return (
                            <div
                              key={`${entry.fecha}-${entry.estado_nuevo}-${idx}`}
                              className="px-3.5 py-2.5 flex items-start gap-3"
                            >
                              <div className="pt-1.5 shrink-0">
                                <span className={`block w-2.5 h-2.5 rounded-full ${dotClass}`} />
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="inline-flex items-center gap-1.5 flex-wrap">
                                    {entry.estado_anterior && (
                                      <>
                                        <span className="text-[11px] font-medium text-slate-500">
                                          {entry.estado_anterior}
                                        </span>
                                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                      </>
                                    )}
                                    <span
                                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${getEstadoBadge(
                                        entry.estado_nuevo
                                      )}`}
                                    >
                                      {entry.estado_nuevo}
                                    </span>
                                    {isCorr && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                                        Corrección enviada
                                      </span>
                                    )}
                                  </div>
                                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-500 tabular-nums shrink-0">
                                    <Clock className="w-3 h-3 text-slate-400" />
                                    {formatFechaHoraSV(entry.fecha)}
                                  </span>
                                </div>

                                <div className="text-[11px] text-slate-600 inline-flex items-center gap-1.5 flex-wrap">
                                  <User className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span className="font-semibold text-slate-800">{entry.usuario_nombre}</span>
                                </div>

                                {entry.observacion_resuelta && (
                                  <div className="p-2 rounded-lg bg-amber-50 border border-amber-200/80 text-[11px] text-amber-900">
                                    <span className="font-bold">Observación que se corrigió: </span>
                                    <span className="whitespace-pre-wrap">{entry.observacion_resuelta}</span>
                                  </div>
                                )}

                                {(entry.observacion || entry.comentario) && (
                                  <p
                                    className={`text-[11px] leading-snug whitespace-pre-wrap ${
                                      isObs
                                        ? 'p-2 rounded-lg bg-orange-50 border border-orange-200 text-orange-900 font-medium'
                                        : 'text-slate-600'
                                    }`}
                                  >
                                    {entry.observacion || entry.comentario}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {isClosedCarnetEstado(detailRecord.estado_solicitud) && (
                <div className="rounded-2xl bg-slate-100 border border-slate-200 p-3.5 space-y-2.5">
                  {detailRecord.reactivacion_solicitada && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-900 space-y-1">
                      <p className="font-bold">
                        Reactivación solicitada por{' '}
                        {sanitizeCarnetActorName(detailRecord.reactivacion_solicitada_por, null, {
                          isAdminEvent: false,
                          fallback: 'Usuario',
                          adminTokens,
                        })}
                      </p>
                      {detailRecord.reactivacion_motivo && (
                        <p className="italic">“{detailRecord.reactivacion_motivo}”</p>
                      )}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-medium text-slate-600">
                      Acciones bloqueadas por cierre de solicitud.
                    </span>
                    {canReactivate ? (
                      <button
                        type="button"
                        onClick={() => {
                          const targetRec = detailRecord;
                          setDetailRecord(null);
                          openReactivacionForCarnet(targetRec, 'reactivate');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reactivar Solicitud
                      </button>
                    ) : detailRecord.reactivacion_solicitada ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold">
                        <Clock className="w-3.5 h-3.5" />
                        Reactivación enviada
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const targetRec = detailRecord;
                          setDetailRecord(null);
                          openReactivacionForCarnet(targetRec, 'request');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Solicitar Reactivación
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Status, Photo & Observations Modal */}
      {editRecord && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveStatus}
            className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Gestionar Solicitud de Carnet</h3>
                <p className="text-2xs text-slate-500">
                  {editRecord.socorrista_nombre} ({editRecord.carnet})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditRecord(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
              {/* Fotografía del elemento en la solicitud */}
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={() =>
                    setZoomPhotoInfo({
                      src: editReplacementPreview || editRecord.foto_url,
                      fallbackSrc: editRecord.socorrista_foto_actual,
                      nombre: editRecord.socorrista_nombre,
                      carnet: editRecord.carnet,
                    })
                  }
                  className="w-20 h-20 rounded-2xl bg-slate-200/80 border-2 border-slate-300 overflow-hidden flex items-center justify-center shrink-0 cursor-zoom-in"
                  title="Ampliar fotografía"
                >
                  <SmartStorageImage
                    src={editReplacementPreview || editRecord.foto_url}
                    fallbackSrc={editRecord.socorrista_foto_actual}
                    alt={editRecord.socorrista_nombre}
                    className="w-full h-full object-cover"
                    fallback={
                      <div className="flex flex-col items-center justify-center text-slate-500 px-1 text-center">
                        <Camera className="w-5 h-5 mb-0.5 text-slate-400" />
                        <span className="text-[9px] font-semibold leading-tight">Sin foto</span>
                      </div>
                    }
                  />
                </button>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <p className="text-xs font-bold text-slate-800">
                    {editReplacementPreview
                      ? 'Nueva fotografía cargada'
                      : editRecord.foto_url
                      ? 'Fotografía adjunta a la solicitud'
                      : editRecord.socorrista_foto_actual
                      ? 'Fotografía actual en perfil'
                      : 'Sin fotografía válida'}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(editReplacementPreview || editRecord.foto_url || editRecord.socorrista_foto_actual) && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoModalMode('crop-edit');
                          setShowReplacePhotoModal(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold shadow-2xs cursor-pointer transition-colors"
                      >
                        <Crop className="w-3.5 h-3.5" />
                        Recortar / Fondo
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoModalMode('new');
                        setShowReplacePhotoModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-[11px] font-bold shadow-2xs cursor-pointer transition-colors"
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-emerald-700" />
                      {editRecord.foto_url || editReplacementPreview ? 'Subir / Tomar Nueva' : 'Subir Fotografía'}
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Estado de Solicitud</label>
                <select
                  value={editEstado}
                  onChange={(e) => setEditEstado(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                >
                  {ESTADOS_CARNET.map((est) => (
                    <option key={est} value={est}>
                      {est}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {(
                    [
                      { value: 'Pendiente', label: 'Pendiente' },
                      { value: 'Observada', label: 'Observada' },
                      { value: 'Aprobada', label: 'Aceptar (Generar Carnet)' },
                      { value: 'Completado', label: 'Completado' },
                      { value: 'Cancelada', label: 'Cancelada' },
                      { value: 'Rechazada', label: 'Rechazada' },
                    ] as const
                  ).map((quick) => (
                    <button
                      key={quick.value}
                      type="button"
                      onClick={() => setEditEstado(quick.value)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        editEstado === quick.value
                          ? quick.value === 'Aprobada'
                            ? 'bg-indigo-700 text-white border-indigo-700'
                            : 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {quick.label}
                    </button>
                  ))}
                </div>
                {isAcceptedCarnetEstado(editEstado) && (
                  <p className="text-[11px] text-indigo-700 font-medium mt-1.5">
                    Al guardar como Aprobada, esta solicitud quedará habilitada en Generar Carnet.
                  </p>
                )}
              </div>

              {/* Cargo institucional y especialidades del elemento */}
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 font-semibold">Cargo institucional:</span>
                  <span className="font-bold text-slate-900">
                    {editRecord.cargo_institucional || 'Sin cargo asignado'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-semibold block mb-1">Especialidades registradas:</span>
                  {editRecord.especialidades && editRecord.especialidades.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {editRecord.especialidades.map((esp) => (
                        <span
                          key={esp}
                          className="inline-flex px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700"
                        >
                          {esp}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">Sin especialidades registradas</span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Observaciones</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[
                    'Corregir cargo institucional según rango oficial',
                    'Actualizar o corregir especialidades registradas',
                    'Subir nueva fotografía con fondo liso y uniforme',
                    'Corregir nombre completo según DUI',
                  ].map((snippet) => (
                    <button
                      key={snippet}
                      type="button"
                      onClick={() => {
                        setEditEstado('Observada');
                        setEditObservaciones((prev) =>
                          prev.trim() ? `${prev.trim()}\n• ${snippet}` : snippet
                        );
                      }}
                      className="px-2 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 text-[10px] font-semibold cursor-pointer"
                    >
                      + {snippet}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={editObservaciones}
                  onChange={(e) => setEditObservaciones(e.target.value)}
                  placeholder="Ej. Corregir cargo institucional, especialidades o solicitar nueva fotografía..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                />
              </div>

              {(() => {
                const editObsHist = extractCarnetObservacionesHistorial(editRecord, adminTokens);
                if (editObsHist.length === 0 && !editRecord.nota_correccion) return null;
                return (
                  <div className="p-3 rounded-2xl bg-amber-50/75 border border-amber-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-amber-900 inline-flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5 text-amber-600" />
                        Observaciones previas y corrección
                      </span>
                      <span className="text-[10px] font-semibold text-amber-800">
                        Solicitud original: {formatFechaSV(editRecord.fecha_solicitud_original || editRecord.fecha_solicitud)}
                      </span>
                    </div>
                    {editObsHist.map((o, idx) => (
                      <div key={`${o.fecha}-${idx}`} className="p-2 rounded-xl bg-white/90 border border-amber-200/80 text-[11px] space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-800">{o.revisadoPor}</span>
                          {o.fecha && (
                            <span className="text-[10px] font-mono text-slate-400">
                              {formatFechaHoraSV(o.fecha)}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-700 whitespace-pre-wrap">{o.texto}</p>
                      </div>
                    ))}
                    {editRecord.nota_correccion && (
                      <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                        <strong className="block">Nota enviada al corregir:</strong>
                        <span>{editRecord.nota_correccion}</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {(editRecord.foto_url || editReplacementPreview) && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyFotoToProfile}
                    onChange={(e) => setApplyFotoToProfile(e.target.checked)}
                    className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs text-emerald-950 font-medium leading-snug">
                    Aplicar esta fotografía como foto oficial del perfil del socorrista
                  </span>
                </label>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                {savingEdit ? 'Guardando...' : 'Guardar Cambios'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fullscreen Photo Lightbox */}
      {zoomPhotoInfo && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomPhotoInfo(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-slate-900">{zoomPhotoInfo.nombre}</h4>
                <p className="text-[11px] font-mono text-slate-500">{zoomPhotoInfo.carnet}</p>
              </div>
              <button
                type="button"
                onClick={() => setZoomPhotoInfo(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-200/70 flex items-center justify-center min-h-[280px]">
              <SmartStorageImage
                src={zoomPhotoInfo.src}
                fallbackSrc={zoomPhotoInfo.fallbackSrc}
                alt={zoomPhotoInfo.nombre}
                className="max-h-[70vh] w-auto rounded-2xl object-contain shadow-md bg-white"
                fallback={
                  <div className="py-12 text-center text-slate-500 space-y-2">
                    <Camera className="w-10 h-10 mx-auto text-slate-400" />
                    <p className="text-xs font-semibold">La fotografía no está disponible o está dañada.</p>
                  </div>
                }
              />
            </div>
          </div>
        </div>
      )}

      <CarnetPhotoCaptureModal
        isOpen={showReplacePhotoModal}
        onClose={() => {
          setShowReplacePhotoModal(false);
          setQuickCropRecord(null);
        }}
        onPhotoReady={handleReplacementPhotoReady}
        initialImageSrc={
          photoModalMode === 'crop-direct'
            ? quickCropRecord?.foto_url || quickCropRecord?.socorrista_foto_actual || null
            : photoModalMode === 'crop-edit'
            ? editReplacementPreview || editRecord?.foto_url || editRecord?.socorrista_foto_actual || null
            : null
        }
        initialFallbackSrc={
          photoModalMode === 'crop-direct'
            ? quickCropRecord?.socorrista_foto_actual || null
            : photoModalMode === 'crop-edit'
            ? editRecord?.socorrista_foto_actual || null
            : null
        }
        title={
          photoModalMode === 'crop-direct' && quickCropRecord
            ? `Recortar y Editar Fotografía — ${quickCropRecord.socorrista_nombre}`
            : editRecord
            ? `Fotografía de Solicitud — ${editRecord.socorrista_nombre}`
            : 'Actualizar Fotografía de Solicitud'
        }
      />

      {/* Modal de Corrección de Solicitud Observada (Nombre según DUI + Fotografía) */}
      <CorregirSolicitudCarnetModal
        record={canCorrect ? correctRecord : null}
        onClose={() => setCorrectRecord(null)}
        onCorrected={handleRecordCorrected}
      />

      {/* Modal de Confirmación de Cancelación de Solicitud (Sin window.confirm) */}
      {canCorrect && cancelTarget && (
        <div className="fixed inset-0 z-[55] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmCancel}
            className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-800 text-white flex items-center justify-center shrink-0">
                  <Ban className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Cancelar Solicitud de Carnet</h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {cancelTarget.socorrista_nombre} ({cancelTarget.carnet})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={cancelling}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                Esta solicitud quedará marcada como <strong>Cancelada</strong> y se mostrará cerrada en el historial. Si más adelante se requiere emitir el carnet, podrás crear una nueva solicitud sin bloqueo.
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Motivo de cancelación <span className="text-slate-400 font-normal">(Opcional)</span>
                </label>
                <textarea
                  rows={3}
                  value={cancelMotivo}
                  onChange={(e) => setCancelMotivo(e.target.value)}
                  placeholder="Ej. El elemento tramitará su carnet más adelante / Solicitud duplicada..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-slate-500/20 focus:border-slate-500 outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={cancelling}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Volver
              </button>
              <button
                type="submit"
                disabled={cancelling}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Ban className="w-3.5 h-3.5" />
                {cancelling ? 'Cancelando...' : 'Confirmar Cancelación'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk action confirmation / observation modal */}
      {bulkModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executeBulkCarnetAction(bulkModal.action, bulkModal.note, bulkModal.syncPhotos);
            }}
            className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Acción en lote: {bulkModal.action}
                </h3>
                <p className="text-2xs text-slate-500">
                  Se aplicará a {selectedRecords.length} solicitud{selectedRecords.length === 1 ? '' : 'es'} activa{selectedRecords.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                disabled={bulkProcessing}
                onClick={() => setBulkModal(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="max-h-28 overflow-y-auto rounded-xl bg-slate-50 border border-slate-200 p-2.5 space-y-1">
                {selectedRecords.map((rec) => (
                  <div key={String(rec.id)} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-slate-800 truncate">{rec.socorrista_nombre}</span>
                    <span className="font-mono text-slate-500 shrink-0">{rec.carnet}</span>
                  </div>
                ))}
              </div>

              {(bulkModal.action === 'Observada' || bulkModal.action === 'Cancelada') && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    {bulkModal.action === 'Observada'
                      ? 'Observación para los solicitantes *'
                      : 'Motivo de cancelación *'}
                  </label>
                  {bulkModal.action === 'Observada' && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {[
                        'Corregir cargo institucional según rango oficial',
                        'Actualizar especialidades registradas',
                        'Subir fotografía con fondo liso y uniforme',
                      ].map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() =>
                            setBulkModal((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    note: prev.note.trim() ? `${prev.note.trim()}\n• ${chip}` : chip,
                                  }
                                : prev
                            )
                          }
                          className="px-2 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 text-[10px] font-semibold cursor-pointer"
                        >
                          + {chip}
                        </button>
                      ))}
                    </div>
                  )}
                  <textarea
                    rows={3}
                    required
                    value={bulkModal.note}
                    onChange={(e) =>
                      setBulkModal((prev) => (prev ? { ...prev, note: e.target.value } : prev))
                    }
                    placeholder={
                      bulkModal.action === 'Observada'
                        ? 'Indica qué deben corregir en las solicitudes seleccionadas...'
                        : 'Indica el motivo por el cual se cancelan las solicitudes seleccionadas...'
                    }
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-emerald-500 outline-none"
                  />
                </div>
              )}

              {bulkModal.action === 'Aprobada' && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkModal.syncPhotos}
                    onChange={(e) =>
                      setBulkModal((prev) =>
                        prev ? { ...prev, syncPhotos: e.target.checked } : prev
                      )
                    }
                    className="mt-0.5 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs text-emerald-900">
                    Sincronizar las fotografías aprobadas con el perfil oficial de cada socorrista.
                  </span>
                </label>
              )}

              {(bulkModal.action === 'Completado' || bulkModal.action === 'Cancelada') && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  Al marcar como <strong>{bulkModal.action}</strong>, las solicitudes quedarán cerradas y solo podrán reactivarse con permiso de reactivación.
                </p>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkProcessing}
                onClick={() => setBulkModal(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={bulkProcessing}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                {bulkProcessing
                  ? 'Aplicando...'
                  : `Confirmar (${selectedRecords.length})`}
              </button>
            </div>
          </form>
        </div>
      )}

      <SolicitudReactivacionModal
        open={Boolean(reactivacionModal)}
        mode={reactivacionModal?.mode || 'request'}
        target={reactivacionModal?.target || null}
        actor={{
          id: user?.id || null,
          nombre: currentCarnetActor.nombre,
          email: currentCarnetActor.email,
        }}
        onClose={() => setReactivacionModal(null)}
        onSuccess={async (msg) => {
          setFeedbackSuccess(msg);
          setFeedbackError(null);
          await loadData({ silent: true });
          setTimeout(() => setFeedbackSuccess(null), 6000);
        }}
      />
    </div>
  );
}
