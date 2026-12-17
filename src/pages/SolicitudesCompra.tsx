import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  FileText, Plus, Search, Filter, Printer, Download, Mail, 
  CheckCircle2, Clock, AlertTriangle, XCircle, Truck, Building2, 
  User, Copy, Send, Check, Settings, AlertCircle, Eye, ChevronRight,
  DollarSign, Wrench, Shield, RefreshCw, X, MessageSquare, Info, Lock, Sliders,
  ChevronLeft, ShieldAlert, Paperclip, ExternalLink, Image as ImageIcon, CheckCheck, RotateCcw
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { logActivity } from '../lib/logger';
import { useAuth } from '../contexts/AuthContext';
import {
  CompraConfig,
  DEFAULT_COMPRA_CONFIG,
  DEFAULT_TIPOS_SOLICITUD_MANTENIMIENTO,
  TipoSolicitudMantenimiento,
  formatSolicitudMantenimientoFechaHoraSV,
  normalizeTiposSolicitudList,
  parseCompraConfigFromMap,
  resolveCompraVisibleFields,
  serializeCompraConfigToEntries,
} from '../types/compra';
import { isSolicitudRealizadaPorUsuario } from '../utils/solicitudFilter';
import { useSolicitudReadTracker } from '../utils/solicitudReadTracker';
import CompraTemplateConfig from '../components/compra/CompraTemplateConfig';
import CompraPdfPreviewModal from '../components/compra/CompraPdfPreviewModal';
import CompraForm, { ArchivoCotizacion } from '../components/compra/CompraForm';
import PaginationBar from '../components/common/PaginationBar';
import { generarHtmlCorreoCompra } from '../lib/emailNotification';
import { sendEmailNotification, getApiUrl } from '../lib/api';
import { getOfficialSolicitudPdfUrl } from '../utils/appUrl';
import {
  formatFechaSV,
  getElSalvadorDateString,
  getElSalvadorDateTime,
  getElSalvadorIsoTimestamp,
} from '../utils/dateUtils';
import SolicitudEnProcesoModal from '../components/solicitudes/SolicitudEnProcesoModal';
import {
  SolicitudQuotaResult,
  evaluateSolicitudQuota,
  fetchActiveSolicitudesForSeccional,
  isSolicitudFinalizada,
} from '../utils/solicitudLimite';
import {
  SolicitudEstadoHistorialEntry,
  buildSolicitudTimeline,
  buildStatusTransitionPayloads,
  createInitialHistorialEntry,
  extractSolicitudMilestoneDates,
  isMissingAuditColumnError,
} from '../utils/solicitudHistorial';
import SolicitudHistorialProcesos from '../components/solicitudes/SolicitudHistorialProcesos';
import {
  fetchSeccionalesSafe,
  formatDirectorSeccional,
  formatSubdirectorSeccional,
} from '../utils/seccionales';
import {
  isSolicitudCanceladaEstado,
  isSolicitudFinalizadaEstado,
  isSolicitudFinalizadaOCancelada,
} from '../utils/solicitudReactivacion';
import SolicitudReactivacionModal, {
  SolicitudReactivacionTarget,
} from '../components/solicitudes/SolicitudReactivacionModal';

export interface SolicitudCompra {
  id: number;
  folio: string;
  seccional_id?: number;
  seccional_nombre: string;
  solicitado_por: string;
  director_nombre?: string | null;
  director_carnet?: string | null;
  subdirector_nombre?: string | null;
  subdirector_carnet?: string | null;
  cargo: string;
  user_id?: string;
  user_email?: string;
  tipo_solicitud: string;
  es_para_vehiculo: boolean;
  vehiculo_id?: number;
  vehiculo_placa?: string;
  vehiculo_descripcion?: string;
  equipo_nombre?: string | null;
  descripcion: string;
  monto_estimado?: number;
  proveedor_sugerido?: string;
  prioridad: 'Normal' | 'Urgente' | 'Emergencia';
  lugar_fecha: string;
  fecha_solicitud: string;
  hora_solicitud?: string;
  estado: 'Pendiente' | 'Aprobada' | 'En Proceso de Compra' | 'Rechazada' | 'Finalizada' | 'Cancelada';
  autorizado_por?: string;
  fecha_autorizacion?: string;
  fecha_aprobacion?: string;
  aprobado_por?: string;
  fecha_finalizacion?: string;
  finalizado_por?: string;
  historial_estados?: SolicitudEstadoHistorialEntry[];
  motivo_rechazo?: string;
  reactivacion_solicitada?: boolean | null;
  reactivacion_motivo?: string | null;
  reactivacion_solicitada_por?: string | null;
  reactivacion_solicitada_at?: string | null;
  reactivado_por?: string | null;
  reactivado_at?: string | null;
  correo_enviado?: boolean;
  correos_notificados?: string;
  cotizaciones_archivos?: ArchivoCotizacion[];
  created_at?: string;
  updated_at?: string;
}

export interface VehiculoSimple {
  id: number;
  placa: string;
  marca: string;
  modelo: string;
  carroceria: string;
  anio?: number;
  estado?: string;
  seccional_id?: number;
  seccional_nombre?: string;
  millaje_actual?: number;
  unidad_distancia?: string;
}

const TIPOS_SOLICITUD = [
  'Repuestos para Vehículo',
  'Mantenimiento Preventivo de Vehículo',
  'Reparación Mecánica / Eléctrica Urgente',
  'Compra de Equipo y Material de Socorro / Médico',
  'Insumos y Suministros de Oficina',
  'Mantenimiento de Instalaciones de Seccional',
  'Combustible y Lubricantes',
  'Uniforme y Equipo de Protección Personal (EPP)',
  'Otro Servicio o Producto'
];

export default function SolicitudesCompra() {
  const navigate = useNavigate();
  const { user, userName, role, directorSeccionalId, userSeccionalId, userSeccionalNombre, permissions, loading: authLoading, getModuleScope, getModuleSeccionalIds, getCreateSolicitudScope, getCreateSolicitudSeccionalId, getExtraSolicitudesEnProceso } = useAuth();
  const { isUnread, markAsRead, markManyAsRead } = useSolicitudReadTracker(user?.id);
  const isAdmin = role === 'admin';
  const effectiveSeccionalId = directorSeccionalId || userSeccionalId;
  const compraScope = getModuleScope('solicitudes_compra');
  const allowedSeccionalIds = getModuleSeccionalIds('solicitudes_compra');
  const compraCreateScope = getCreateSolicitudScope('solicitudes_compra');
  const compraCreateSeccionalId = getCreateSolicitudSeccionalId('solicitudes_compra');
  const extraCompraAllowed = getExtraSolicitudesEnProceso('solicitudes_compra');
  const canSelectAnySeccionalOnCreate = isAdmin || compraCreateScope === 'global';
  const canCreateCompra = isAdmin || (permissions.crear_solicitudes_compra ?? true);
  const hasNivelNacional = isAdmin || compraScope === 'global';
  const isSeccionalOnly = compraScope === 'seccional';
  const canApprove = isAdmin || permissions.edit_solicitudes_compra === true || permissions.aprobar_solicitudes_compra === true;
  const canReactivate = isAdmin || role === 'superadmin' || Boolean(permissions.reactivar_solicitudes);
  const canViewProcessHistory = canApprove || Boolean(permissions.ver_historial_procesos_solicitudes);
  const canViewHistorial = isAdmin || Boolean(permissions.view_compra_historial);
  const canViewPlantillas = isAdmin || Boolean(permissions.view_compra_plantillas);
  const canPreviewPdf = isAdmin || (permissions.ver_previsualizacion_pdf ?? true);
  const [reactivacionModal, setReactivacionModal] = useState<{
    mode: 'request' | 'reactivate';
    target: SolicitudReactivacionTarget;
  } | null>(null);

  const openReactivacionForCompra = (sol: SolicitudCompra, mode: 'request' | 'reactivate') => {
    markAsRead('compra', sol.id);
    setReactivacionModal({
      mode,
      target: {
        tipo: 'compra',
        id: sol.id,
        folio: sol.folio,
        estadoActual: sol.estado,
        reactivacionSolicitada: sol.reactivacion_solicitada,
        reactivacionMotivo: sol.reactivacion_motivo,
        reactivacionSolicitadaPor: sol.reactivacion_solicitada_por,
        reactivacionSolicitadaAt: sol.reactivacion_solicitada_at,
        historialEstados: sol.historial_estados,
      },
    });
  };

  // Estados principales
  const [solicitudes, setSolicitudes] = useState<SolicitudCompra[]>([]);
  const [seccionales, setSeccionales] = useState<{
    id: number;
    nombre: string;
    director?: string;
    director_carnet?: string;
    subdirector?: string;
    subdirector_carnet?: string;
    correo?: string;
  }[]>([]);

  const matchesCompraScope = (s: SolicitudCompra, seccsList: { id: number; nombre: string }[] = seccionales) => {
    if (compraScope === 'global') return true;
    if (compraScope === 'seccional') {
      const targetIds = allowedSeccionalIds.length > 0
        ? allowedSeccionalIds
        : (effectiveSeccionalId ? [Number(effectiveSeccionalId)] : []);

      if (targetIds.length > 0) {
        if (s.seccional_id && targetIds.includes(Number(s.seccional_id))) return true;
        const allowedNames = seccsList
          .filter(sec => targetIds.includes(sec.id))
          .map(sec => sec.nombre.toLowerCase());
        if (s.seccional_nombre && allowedNames.some(n => s.seccional_nombre.toLowerCase().includes(n))) {
          return true;
        }
        return false;
      }
      if (userSeccionalNombre) {
        return (s.seccional_nombre || '').toLowerCase().includes(userSeccionalNombre.toLowerCase());
      }
      return isSolicitudRealizadaPorUsuario(s, user, userName);
    }
    return isSolicitudRealizadaPorUsuario(s, user, userName);
  };
  const [vehiculos, setVehiculos] = useState<VehiculoSimple[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbTableMissing, setDbTableMissing] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showBanner = (type: 'success' | 'error', text: string) => {
    setFeedbackBanner({ type, text });
    setTimeout(() => setFeedbackBanner((prev) => (prev?.text === text ? null : prev)), 6000);
  };

  // Navegación de vistas
  const [activeTab, setActiveTab] = useState<'lista' | 'nueva' | 'plantillas'>(
    canViewHistorial && (!canCreateCompra || isAdmin || hasNivelNacional) ? 'lista' : 'nueva'
  );

  // Control de solicitudes activas en proceso por seccional
  const [selectedFormSeccional, setSelectedFormSeccional] = useState<{ id: number | null; nombre: string } | null>(null);
  const [activeQuota, setActiveQuota] = useState<SolicitudQuotaResult | null>(null);
  const [showActiveLockModal, setShowActiveLockModal] = useState(false);

  const handleFormSeccionalChange = React.useCallback((sec: { id: number | null; nombre: string }) => {
    setSelectedFormSeccional((prev) =>
      prev && prev.id === sec.id && prev.nombre === sec.nombre ? prev : sec
    );
  }, []);

  // Sincronizar pestaña inicial una vez que el contexto de autenticación termina de cargar
  const initialResolvedRef = useRef(false);
  useEffect(() => {
    if (!authLoading && !initialResolvedRef.current) {
      initialResolvedRef.current = true;
      if (canViewHistorial && (!canCreateCompra || isAdmin || hasNivelNacional)) {
        setActiveTab('lista');
      } else {
        setActiveTab('nueva');
      }
    }
  }, [authLoading, isAdmin, hasNivelNacional, canViewHistorial, canCreateCompra]);

  useEffect(() => {
    if (activeTab === 'nueva' && !canCreateCompra && canViewHistorial) {
      setActiveTab('lista');
    } else if (activeTab === 'lista' && !canViewHistorial) {
      setActiveTab('nueva');
    } else if (activeTab === 'plantillas' && !canViewPlantillas) {
      setActiveTab(canCreateCompra ? 'nueva' : 'lista');
    }
  }, [activeTab, canViewHistorial, canViewPlantillas, canCreateCompra]);

  // Configuración completa de plantillas, campos y PDF
  const [compraConfig, setCompraConfig] = useState<CompraConfig>(() => {
    const cached = localStorage.getItem('cruz_verde_compra_config');
    if (cached) {
      try {
        return parseCompraConfigFromMap({}, JSON.parse(cached), DEFAULT_COMPRA_CONFIG);
      } catch (e) {
        console.warn('Error parsing cached compra config:', e);
      }
    }
    return DEFAULT_COMPRA_CONFIG;
  });
  const [tiposSolicitud, setTiposSolicitud] = useState<TipoSolicitudMantenimiento[]>(() =>
    compraConfig.tiposSolicitud?.length ? compraConfig.tiposSolicitud : DEFAULT_TIPOS_SOLICITUD_MANTENIMIENTO
  );
  const visibleFields = useMemo(() => resolveCompraVisibleFields(compraConfig), [compraConfig]);
  const [savingCompraConfig, setSavingCompraConfig] = useState(false);
  const [showPreviewPdfModal, setShowPreviewPdfModal] = useState(false);
  const [previewPdfSolicitud, setPreviewPdfSolicitud] = useState<SolicitudCompra | null>(null);

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [filterEstado, setFilterEstado] = useState('Activas');
  const [filterSeccional, setFilterSeccional] = useState('Todas');
  const [filterTipo, setFilterTipo] = useState('Todos');

  // Formulario de Nueva Solicitud
  const [formData, setFormData] = useState({
    seccional_id: '',
    seccional_nombre: '',
    solicitado_por: '',
    cargo: 'Director',
    tipo_solicitud: 'Repuestos para Vehículo',
    es_para_vehiculo: true,
    vehiculo_id: '',
    vehiculo_placa: '',
    vehiculo_descripcion: '',
    descripcion: '',
    monto_estimado: '',
    proveedor_sugerido: '',
    prioridad: 'Normal' as 'Normal' | 'Urgente' | 'Emergencia',
    lugar: 'San Salvador',
    enviar_correo_ahora: true,
    correo_cc_extra: ''
  });

  const [submitting, setSubmitting] = useState(false);

  // Modales
  const [selectedSolicitud, setSelectedSolicitud] = useState<SolicitudCompra | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);

  // Estado del modal de cambio de estado
  const [newStatus, setNewStatus] = useState<SolicitudCompra['estado']>('Aprobada');
  const [motivoRechazo, setMotivoRechazo] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Configuración de correo y PDF (desde tabla configuracion o defaults)
  const [configParams, setConfigParams] = useState({
    correoDestino: 'administracion@cruzverdesv.org',
    correoRemitente: 'sistema@cruzverdesv.org',
    correoCcDefault: 'presidencia@cruzverdesv.org',
    asuntoPlantilla: 'Solicitud de Mantenimiento - [DIRECTOR] - Seccional [SECCIONAL] - [FECHA]',
    enviarCopiaSolicitante: true,
    pdfTitulo: 'CRUZ VERDE SALVADOREÑA',
    pdfDepartamento: 'DEPARTAMENTO ADMINISTRATIVO.',
    pdfSubtitulo: 'HOJA DE SOLICITUD DE MANTENIMIENTO.',
    pdfWatermark: true,
    pdfWatermarkText: 'CRUZ VERDE SALVADOREÑA - DOCUMENTO OFICIAL',
    pdfWatermarkOpacity: '0.08',
    pdfMostrarUrgencia: true,
    pdfMostrarVehiculo: true,
    pdfMostrarCostos: true,
    pdfMostrarProveedor: true,
    pdfMostrarFechaHora: true,
    pdfFirma1Titulo: 'Firma: SOLICITANTE',
    pdfFirma1Subtitulo: 'Director de Seccional',
    pdfFirma2Titulo: 'Vo.Bo. Jefatura Administrativa',
    pdfFirma2Subtitulo: 'Administración Central',
    pdfFirma3Titulo: 'Autorizado Presidencia',
    pdfFirma3Subtitulo: 'Dirección General',
    pdfPiePagina: 'Este documento es de carácter oficial e institucional de Cruz Verde Salvadoreña.'
  });

  // Envío de correo en modal
  const [emailForm, setEmailForm] = useState({
    destinatario: '',
    remitente: '',
    cc: '',
    asunto: '',
    mensaje: '',
    enviando: false,
    enviadoExitoso: false
  });

  // Imprimir ref
  const printAreaRef = useRef<HTMLDivElement>(null);

  // Fecha y hora formateada oficial de El Salvador (UTC-6)
  const getFechaHoraElSalvador = () => {
    const sv = getElSalvadorDateTime();
    return {
      completo: `San Salvador, ${sv.fechaTexto} (${sv.hora12})`,
      fechaTexto: sv.fechaTexto,
      horaTexto: sv.hora12,
      fechaIso: sv.fechaISO
    };
  };

  // Carga inicial de datos
  const fetchData = async () => {
    setLoading(true);
    try {
      // 1. Cargar Seccionales visibles con sus directores, subdirectores, carnets y correos
      const { data: secData, error: secErr } = await fetchSeccionalesSafe<any>({
        columns: 'id, nombre, director, director_carnet, subdirector, subdirector_carnet, correo, oculta',
        fallbackColumns: 'id, nombre, director, subdirector, correo',
      });

      const loadedSeccs = (!secErr && secData && secData.length > 0) ? secData : [
        { id: 1, nombre: 'Santa Ana', director: 'Daniel Martinez', correo: 'santaana@cruzverdesv.org' },
        { id: 2, nombre: 'Santa Anita', director: 'Lic. Roberto Gómez', correo: 'santaanita@cruzverdesv.org' },
        { id: 3, nombre: 'San Salvador', director: 'Carlos Alvarado', correo: 'sansalvador@cruzverdesv.org' },
        { id: 4, nombre: 'Chalchuapa', director: 'Eduardo Ramos', correo: 'chalchuapa@cruzverdesv.org' },
        { id: 5, nombre: 'Soyapango', director: 'Roberto Gómez', correo: 'soyapango@cruzverdesv.org' },
        { id: 6, nombre: 'Apopa', director: 'Marcos Rivera', correo: 'apopa@cruzverdesv.org' }
      ];
      setSeccionales(loadedSeccs);

      // 2. Cargar Vehículos asignados a seccionales (desde módulo Vehículos)
      let vehData: any[] | null = null;
      let vehErr: any = null;
      const vehRes = await supabase
        .from('vehiculos')
        .select('id, placa, marca, modelo, carroceria, anio, estado, seccional_id, millaje_actual, unidad_distancia')
        .order('placa', { ascending: true });
      vehData = vehRes.data;
      vehErr = vehRes.error;

      if (vehErr) {
        const fallbackVeh = await supabase
          .from('vehiculos')
          .select('id, placa, marca, modelo, carroceria, seccional_id, millaje_actual, unidad_distancia');
        vehData = fallbackVeh.data;
        vehErr = fallbackVeh.error;
      }

      let loadedVehs: VehiculoSimple[] = [];
      if (!vehErr && vehData) {
        loadedVehs = vehData.map((v: any) => {
          const normalizedSecId = v.seccional_id !== null && v.seccional_id !== undefined ? Number(v.seccional_id) : undefined;
          return {
            ...v,
            seccional_id: normalizedSecId,
            seccional_nombre: loadedSeccs.find(s => Number(s.id) === normalizedSecId)?.nombre || 'Sin seccional'
          };
        });
      } else {
        // Fallback local desde storage si la tabla aún no se ha ejecutado
        const localV = sessionStorage.getItem('cruz_verde_demo_vehiculos');
        if (localV) {
          try {
            loadedVehs = JSON.parse(localV);
          } catch (e) {}
        } else {
          loadedVehs = [
            { id: 1, placa: 'CVS-014', marca: 'Toyota', modelo: 'Land Cruiser HZJ78', carroceria: 'Ambulancia', estado: 'Disponible', seccional_id: loadedSeccs[0]?.id, millaje_actual: 34500, unidad_distancia: 'km' },
            { id: 2, placa: 'CVS-022', marca: 'Nissan', modelo: 'Urvan NV350', carroceria: 'Ambulancia', estado: 'Disponible', seccional_id: loadedSeccs[1]?.id, millaje_actual: 58200, unidad_distancia: 'km' },
            { id: 3, placa: 'P-445-912', marca: 'Toyota', modelo: 'Hilux 4x4', carroceria: 'Pick Up', estado: 'Disponible', seccional_id: loadedSeccs[0]?.id, millaje_actual: 91400, unidad_distancia: 'km' },
            { id: 4, placa: 'M-112-908', marca: 'Yamaha', modelo: 'XTZ 125', carroceria: 'Motocicleta', estado: 'Disponible', seccional_id: loadedSeccs[2]?.id, millaje_actual: 12400, unidad_distancia: 'km' }
          ];
        }
      }
      setVehiculos(loadedVehs);

      // 3. Cargar Parámetros de Configuración
      const { data: confData } = await supabase.from('configuracion').select('*');
      if (confData) {
        const confMap: any = {};
        confData.forEach(c => { confMap[c.clave] = c.valor; });
        setConfigParams(prev => ({
          correoDestino: confMap.solicitudes_correo_destino || prev.correoDestino,
          correoRemitente: confMap.solicitudes_correo_remitente || prev.correoRemitente,
          correoCcDefault: confMap.solicitudes_correo_cc || prev.correoCcDefault,
          asuntoPlantilla: confMap.solicitudes_asunto_plantilla || prev.asuntoPlantilla,
          enviarCopiaSolicitante: confMap.solicitudes_enviar_copia_solicitante !== 'false',
          pdfTitulo: confMap.solicitudes_pdf_titulo || prev.pdfTitulo,
          pdfDepartamento: confMap.solicitudes_pdf_departamento || prev.pdfDepartamento,
          pdfSubtitulo: confMap.solicitudes_pdf_subtitulo || prev.pdfSubtitulo,
          pdfWatermark: confMap.solicitudes_pdf_watermark !== 'false',
          pdfWatermarkText: confMap.solicitudes_pdf_watermark_text || prev.pdfWatermarkText,
          pdfWatermarkOpacity: confMap.solicitudes_pdf_watermark_opacity || prev.pdfWatermarkOpacity,
          pdfMostrarUrgencia: confMap.solicitudes_pdf_mostrar_urgencia !== 'false',
          pdfMostrarVehiculo: confMap.solicitudes_pdf_mostrar_vehiculo !== 'false',
          pdfMostrarCostos: confMap.solicitudes_pdf_mostrar_costos !== 'false',
          pdfMostrarProveedor: confMap.solicitudes_pdf_mostrar_proveedor !== 'false',
          pdfMostrarFechaHora: confMap.solicitudes_pdf_mostrar_fechahora !== 'false',
          pdfFirma1Titulo: confMap.solicitudes_pdf_firma1_titulo || prev.pdfFirma1Titulo,
          pdfFirma1Subtitulo: confMap.solicitudes_pdf_firma1_subtitulo || prev.pdfFirma1Subtitulo,
          pdfFirma2Titulo: confMap.solicitudes_pdf_firma2_titulo || prev.pdfFirma2Titulo,
          pdfFirma2Subtitulo: confMap.solicitudes_pdf_firma2_subtitulo || prev.pdfFirma2Subtitulo,
          pdfFirma3Titulo: confMap.solicitudes_pdf_firma3_titulo || prev.pdfFirma3Titulo,
          pdfFirma3Subtitulo: confMap.solicitudes_pdf_firma3_subtitulo || prev.pdfFirma3Subtitulo,
          pdfPiePagina: confMap.solicitudes_pdf_pie_pagina || prev.pdfPiePagina
        }));

        let storedLocalCompra: Partial<CompraConfig> = {};
        try {
          const cached = localStorage.getItem('cruz_verde_compra_config');
          if (cached) storedLocalCompra = JSON.parse(cached);
        } catch {
          // ignorar caché inválido
        }

        const parsedConfig = parseCompraConfigFromMap(confMap, storedLocalCompra, compraConfig);
        setCompraConfig(parsedConfig);

        // 3b. Cargar Tipos de Solicitud de Mantenimiento desde Supabase (con fallback a configuración)
        try {
          const { data: tiposRows, error: tiposErr } = await supabase
            .from('tipos_solicitud_mantenimiento')
            .select('id, nombre, descripcion, requiere_vehiculo, activo, orden')
            .order('orden', { ascending: true })
            .order('id', { ascending: true });
          if (!tiposErr && tiposRows && tiposRows.length > 0) {
            const normalizedTipos = normalizeTiposSolicitudList(tiposRows);
            setTiposSolicitud(normalizedTipos);
            setCompraConfig((prev) => ({ ...prev, tiposSolicitud: normalizedTipos }));
          } else if (parsedConfig.tiposSolicitud?.length) {
            setTiposSolicitud(parsedConfig.tiposSolicitud);
          }
        } catch {
          if (parsedConfig.tiposSolicitud?.length) {
            setTiposSolicitud(parsedConfig.tiposSolicitud);
          }
        }
      }

      // 4. Cargar Solicitudes de Compra y Mantenimiento
      const { data: solData, error: solErr } = await supabase
        .from('solicitudes_compra')
        .select('*')
        .order('id', { ascending: false });

      // Verificación de columnas requeridas en el esquema
      const { error: schemaCheckErr } = await supabase
        .from('solicitudes_compra')
        .select('folio, cargo, descripcion')
        .limit(1);

      const tableIncomplete = !!solErr || !!schemaCheckErr;

      if (tableIncomplete) {
        setDbTableMissing(true);
        // Cargar desde sessionStorage
        const localSols = sessionStorage.getItem('cruz_verde_solicitudes_compra');
        if (localSols) {
          setSolicitudes(JSON.parse(localSols));
        } else {
          // Solicitud de ejemplo inicial idéntica a la fotografía del usuario
          const demoSol: SolicitudCompra[] = [
            {
              id: 1,
              folio: 'SC-2026-0001',
              seccional_id: loadedSeccs[0]?.id || 1,
              seccional_nombre: loadedSeccs[0]?.nombre || 'Santa Ana',
              solicitado_por: loadedSeccs[0]?.director || 'Daniel Martinez',
              cargo: 'Director',
              user_email: user?.email || 'director.santaana@cruzverdesv.org',
              tipo_solicitud: 'Repuestos para Vehículo',
              es_para_vehiculo: true,
              vehiculo_id: loadedVehs[0]?.id || 1,
              vehiculo_placa: 'CVS-014',
              vehiculo_descripcion: 'Toyota Land Cruiser HZJ78 (Ambulancia)',
              descripcion: 'Repuestos eq 231-145: Pastillas de frenos delanteros y traseros, kit de empaquetadura de bomba auxiliar de embrague y líquido DOT 4 para ambulancia institucional.',
              monto_estimado: 245.50,
              proveedor_sugerido: 'Repuestos Los Andes / Taller Central',
              prioridad: 'Urgente',
              lugar_fecha: 'San Salvador, 15 de agosto de 2025 (10:30 AM)',
              fecha_solicitud: '2025-08-15',
              hora_solicitud: '10:30 AM',
              estado: 'Pendiente',
              correo_enviado: true,
              correos_notificados: 'administracion@cruzverdesv.org, presidencia@cruzverdesv.org',
              created_at: getElSalvadorIsoTimestamp(new Date(Date.now() - 86400000))
            }
          ];
          setSolicitudes(demoSol);
          sessionStorage.setItem('cruz_verde_solicitudes_compra', JSON.stringify(demoSol));
        }
      } else {
        let list = solData || [];
        list = list.filter((s) => matchesCompraScope(s, loadedSeccs));
        setSolicitudes(list);
        setDbTableMissing(false);
      }

    } catch (err) {
      console.error('Error cargando solicitudes:', err);
    } finally {
      setLoading(false);
    }
  };

  // Guardar configuración completa de plantillas de compras
  const handleSaveCompraConfig = async (newConfig: CompraConfig) => {
    setSavingCompraConfig(true);
    try {
      setCompraConfig(newConfig);
      if (newConfig.tiposSolicitud?.length) {
        setTiposSolicitud(newConfig.tiposSolicitud);
      }
      try {
        localStorage.setItem('cruz_verde_compra_config', JSON.stringify(newConfig));
      } catch (storageErr) {
        console.warn('localStorage quota excedida para compra_config, omitiendo almacenamiento local:', storageErr);
      }

      // Actualizar también configParams para compatibilidad hacia atrás
      setConfigParams(prev => ({
        ...prev,
        correoDestino: newConfig.correoDestino,
        correoRemitente: newConfig.correoRemitente,
        correoCcDefault: newConfig.correoCcDefault,
        asuntoPlantilla: newConfig.asuntoPlantilla,
        enviarCopiaSolicitante: newConfig.enviarCopiaSolicitante,
        pdfTitulo: newConfig.pdfTitulo,
        pdfDepartamento: newConfig.pdfDepartamento,
        pdfSubtitulo: newConfig.pdfSubtitulo,
        pdfWatermark: newConfig.pdfWatermark,
        pdfWatermarkText: newConfig.pdfWatermarkText,
        pdfWatermarkOpacity: newConfig.pdfWatermarkOpacity,
        pdfPiePagina: newConfig.pdfPiePagina,
        pdfFirma1Titulo: newConfig.pdfFirma1Titulo,
        pdfFirma1Subtitulo: newConfig.pdfFirma1Subtitulo,
        pdfFirma2Titulo: newConfig.pdfFirma2Titulo,
        pdfFirma2Subtitulo: newConfig.pdfFirma2Subtitulo,
        pdfFirma3Titulo: newConfig.pdfFirma3Titulo,
        pdfFirma3Subtitulo: newConfig.pdfFirma3Subtitulo
      }));

      const entries = serializeCompraConfigToEntries(newConfig);

      // 1. Guardar en SQLite del Backend
      try {
        const confObj: Record<string, string> = {};
        entries.forEach(e => { confObj[e.clave] = e.valor; });
        await fetch(getApiUrl('/api/configuracion'), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(confObj)
        });
      } catch (errApi) {
        console.warn('Error guardando en backend /api/configuracion:', errApi);
      }

      // 2. Guardar en Supabase
      try {
        for (const item of entries) {
          await supabase
            .from('configuracion')
            .upsert(item, { onConflict: 'clave' });
        }
      } catch (errSupabase) {
        console.warn('Error sincronizando con Supabase configuracion:', errSupabase);
      }

      await logActivity('Actualizó configuración de Solicitud de Mantenimiento', 'Configuracion', 'plantilla_mantenimiento');
    } catch (err) {
      console.warn('Configuración de mantenimiento guardada localmente:', err);
    } finally {
      setSavingCompraConfig(false);
    }
  };

  const allowedSecKey = allowedSeccionalIds.join(',');
  useEffect(() => {
    fetchData();
  }, [isAdmin, compraScope, allowedSecKey, effectiveSeccionalId, userSeccionalNombre, user?.email, user?.id, userName]);

  // Prellenar automáticamente el formulario según el usuario detectado
  useEffect(() => {
    if (seccionales.length === 0) return;

    let targetSec: any = null;

    if (!isAdmin && userSeccionalNombre) {
      // Buscar seccional del usuario no-admin
      targetSec = seccionales.find(s => 
        (userSeccionalId && s.id === userSeccionalId) || 
        s.nombre.toLowerCase() === userSeccionalNombre.toLowerCase()
      );
    }

    if (!targetSec) {
      targetSec = seccionales[0];
    }

    if (targetSec) {
      const infoFecha = getFechaHoraElSalvador();
      const vehsDeSec = vehiculos.filter(v => v.seccional_id === targetSec.id);

      setFormData(prev => ({
        ...prev,
        seccional_id: String(targetSec.id),
        seccional_nombre: targetSec.nombre,
        solicitado_por: formatDirectorSeccional(targetSec, userName && userName !== 'Usuario' ? userName : 'Director Seccional'),
        cargo: 'Director',
        lugar: 'San Salvador',
        vehiculo_id: vehsDeSec[0] ? String(vehsDeSec[0].id) : '',
        vehiculo_placa: vehsDeSec[0]?.placa || '',
        vehiculo_descripcion: vehsDeSec[0] ? `${vehsDeSec[0].marca} ${vehsDeSec[0].modelo} (${vehsDeSec[0].carroceria})` : ''
      }));
    }
  }, [seccionales, isAdmin, userSeccionalId, userSeccionalNombre, userName]);

  // Al cambiar la seccional en el formulario (solo permitido para Admin)
  const handleSeccionalChange = (secId: string) => {
    const sec = seccionales.find(s => String(s.id) === secId);
    if (!sec) return;

    const vehsDeSec = vehiculos.filter(v => v.seccional_id === sec.id);

    setFormData(prev => ({
      ...prev,
      seccional_id: String(sec.id),
      seccional_nombre: sec.nombre,
      solicitado_por: formatDirectorSeccional(sec, 'Director Seccional'),
      cargo: 'Director',
      vehiculo_id: vehsDeSec[0] ? String(vehsDeSec[0].id) : '',
      vehiculo_placa: vehsDeSec[0]?.placa || '',
      vehiculo_descripcion: vehsDeSec[0] ? `${vehsDeSec[0].marca} ${vehsDeSec[0].modelo} (${vehsDeSec[0].carroceria})` : ''
    }));
  };

  // Al cambiar el vehículo en el formulario
  const handleVehiculoChange = (vehId: string) => {
    if (!vehId) {
      setFormData(prev => ({
        ...prev,
        vehiculo_id: '',
        vehiculo_placa: '',
        vehiculo_descripcion: ''
      }));
      return;
    }

    const veh = vehiculos.find(v => String(v.id) === vehId);
    if (veh) {
      setFormData(prev => ({
        ...prev,
        vehiculo_id: String(veh.id),
        vehiculo_placa: veh.placa,
        vehiculo_descripcion: `${veh.marca} ${veh.modelo} (${veh.carroceria})`
      }));
    }
  };

  // Vehículos disponibles para el formulario (filtrados por la seccional elegida)
  const vehiculosDisponiblesParaForm = useMemo(() => {
    if (!formData.seccional_id) return [];
    return vehiculos.filter(v => String(v.seccional_id) === String(formData.seccional_id));
  }, [vehiculos, formData.seccional_id]);

  // Copiar script SQL (Migración 69 no destructiva)
  const handleCopySql = () => {
    const sqlText = `-- Ejecute el archivo 69_solicitud_mantenimiento_campos_tipos_historial.sql en el SQL Editor de Supabase.
CREATE TABLE IF NOT EXISTS public.tipos_solicitud_mantenimiento (
  id BIGSERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  descripcion TEXT DEFAULT '',
  requiere_vehiculo BOOLEAN NOT NULL DEFAULT FALSE,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  orden INTEGER NOT NULL DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.solicitudes_compra
  ADD COLUMN IF NOT EXISTS hora_solicitud TEXT,
  ADD COLUMN IF NOT EXISTS fecha_aprobacion TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS aprobado_por TEXT,
  ADD COLUMN IF NOT EXISTS fecha_finalizacion TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS finalizado_por TEXT,
  ADD COLUMN IF NOT EXISTS historial_estados JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.solicitudes_compra ALTER COLUMN monto_estimado DROP NOT NULL;
ALTER TABLE public.solicitudes_compra ALTER COLUMN proveedor_sugerido DROP NOT NULL;
NOTIFY pgrst, 'reload schema';`;

    navigator.clipboard.writeText(sqlText);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 3000);
  };

  // Crear y guardar la Solicitud
  const handleSubmitSolicitud = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.descripcion.trim()) {
      showBanner('error', 'Por favor ingrese la descripción detallada del servicio o mantenimiento solicitado.');
      return;
    }

    if (!formData.solicitado_por.trim()) {
      showBanner('error', 'El nombre del solicitante es requerido.');
      return;
    }

    setSubmitting(true);
    try {
      const infoFecha = getFechaHoraElSalvador();
      const lugarFechaStr = `${formData.lugar}, ${infoFecha.fechaTexto} (${infoFecha.horaTexto})`;

      // Generar Folio
      const year = new Date().getFullYear();
      const randomNum = Math.floor(1000 + Math.random() * 9000);
      const folioGenerado = `SC-${year}-${randomNum}`;

      // Armar lista de correos a notificar
      const correosArr: string[] = [configParams.correoDestino];
      if (configParams.correoCcDefault) correosArr.push(configParams.correoCcDefault);
      if (formData.enviar_correo_ahora && user?.email && configParams.enviarCopiaSolicitante) {
        correosArr.push(user.email);
      }
      if (formData.correo_cc_extra.trim()) {
        formData.correo_cc_extra.split(',').forEach(c => {
          const trimmed = c.trim();
          if (trimmed && !correosArr.includes(trimmed)) correosArr.push(trimmed);
        });
      }

      const payload = {
        folio: folioGenerado,
        seccional_id: formData.seccional_id ? parseInt(formData.seccional_id) : null,
        seccional_nombre: formData.seccional_nombre || 'Seccional Central',
        solicitado_por: formData.solicitado_por.trim(),
        cargo: formData.cargo.trim() || 'Director',
        user_id: user?.id || null,
        user_email: user?.email || null,
        tipo_solicitud: formData.tipo_solicitud,
        es_para_vehiculo: formData.es_para_vehiculo,
        vehiculo_id: (formData.es_para_vehiculo && formData.vehiculo_id) ? parseInt(formData.vehiculo_id) : null,
        vehiculo_placa: formData.es_para_vehiculo ? (formData.vehiculo_placa || null) : null,
        vehiculo_descripcion: formData.es_para_vehiculo ? (formData.vehiculo_descripcion || null) : null,
        descripcion: formData.descripcion.trim(),
        monto_estimado: formData.monto_estimado ? parseFloat(formData.monto_estimado) : null,
        proveedor_sugerido: formData.proveedor_sugerido.trim() || null,
        prioridad: formData.prioridad,
        lugar_fecha: lugarFechaStr,
        fecha_solicitud: infoFecha.fechaIso,
        hora_solicitud: infoFecha.horaTexto,
        estado: 'Pendiente' as const,
        correo_enviado: formData.enviar_correo_ahora,
        correos_notificados: correosArr.join(', ')
      };

      if (dbTableMissing) {
        // Guardado local
        const newRecord: SolicitudCompra = {
          id: Date.now(),
          ...payload,
          created_at: getElSalvadorIsoTimestamp()
        };
        const updatedList = [newRecord, ...solicitudes];
        setSolicitudes(updatedList);
        sessionStorage.setItem('cruz_verde_solicitudes_compra', JSON.stringify(updatedList));
      } else {
        const { error: insErr } = await supabase
          .from('solicitudes_compra')
          .insert([payload]);

        if (insErr) {
          console.warn('Error al insertar en Supabase (posible esquema incompleto):', insErr);
          setDbTableMissing(true);
          const newRecord: SolicitudCompra = {
            id: Date.now(),
            ...payload,
            created_at: getElSalvadorIsoTimestamp()
          };
          const updatedList = [newRecord, ...solicitudes];
          setSolicitudes(updatedList);
          sessionStorage.setItem('cruz_verde_solicitudes_compra', JSON.stringify(updatedList));
          showBanner('success', `La solicitud ${folioGenerado} fue guardada localmente.`);
        } else {
          await fetchData();
        }
      }

      await logActivity('Creó solicitud de compra/mantenimiento', 'SolicitudCompra', folioGenerado, {
        seccional: formData.seccional_nombre,
        solicitante: formData.solicitado_por,
        tipo: formData.tipo_solicitud,
        vehiculo: formData.vehiculo_placa
      });

      // Enviar notificación automática por correo SMTP si hay destinatarios configurados
      if (correosArr.length > 0) {
        try {
          const createdAtIso = getElSalvadorIsoTimestamp();
          const initialHist = createInitialHistorialEntry({
            usuarioNombre: formData.solicitado_por.trim() || userName || 'Solicitante',
            usuarioEmail: user?.email || null,
            usuarioId: user?.id || null,
            fechaIso: createdAtIso,
          });
          const fechaHoraResumen = formatSolicitudMantenimientoFechaHoraSV({
            created_at: createdAtIso,
            fecha_solicitud: infoFecha.fechaIso,
            hora_solicitud: infoFecha.horaTexto,
          });
          const htmlEmail = generarHtmlCorreoCompra({
            folio: folioGenerado,
            numeroSolicitud: folioGenerado,
            fecha: fechaHoraResumen.fecha,
            fechaEnvio: fechaHoraResumen.completa,
            horaSolicitud: fechaHoraResumen.hora,
            seccional: formData.seccional_nombre || 'Seccional Central',
            solicitante: formData.solicitado_por,
            cargoSolicitante: visibleFields.cargo ? formData.cargo : undefined,
            tipo: formData.tipo_solicitud,
            estado: 'Pendiente',
            esParaVehiculo: visibleFields.vehiculo ? formData.es_para_vehiculo : false,
            vehiculoPlaca: visibleFields.vehiculo ? formData.vehiculo_placa : undefined,
            vehiculoDescripcion: visibleFields.vehiculo ? formData.vehiculo_descripcion : undefined,
            urgencia: visibleFields.urgencia ? formData.prioridad : undefined,
            justificacion: formData.descripcion,
            proveedorSugerido: visibleFields.proveedor ? formData.proveedor_sugerido : null,
            totalEstimado: visibleFields.costo && formData.monto_estimado ? parseFloat(formData.monto_estimado) : null,
            cotizacionesCount: 0,
            historialEstados: initialHist,
            mostrarCosto: visibleFields.costo,
            mostrarProveedor: visibleFields.proveedor,
            mostrarVehiculo: visibleFields.vehiculo,
            mostrarUrgencia: visibleFields.urgencia,
            mostrarCargo: visibleFields.cargo,
            mostrarCotizaciones: visibleFields.cotizaciones,
            mostrarHistorialEstados: visibleFields.historialEstados,
            logoUrl: compraConfig.pdfLogoUrl || undefined,
            subtituloSecundario: compraConfig.pdfDepartamento || 'Departamento Administrativo',
            nombreArchivoPdf: `Solicitud_Mantenimiento_${folioGenerado}.pdf`,
            pdfUrl: getOfficialSolicitudPdfUrl('compra', folioGenerado),
          });

          await sendEmailNotification({
            destinatario: correosArr.join(', '),
            asunto: `Solicitud de Mantenimiento: ${folioGenerado} - ${formData.seccional_nombre || 'Cruz Verde'}`,
            cuerpoHtml: htmlEmail,
            tipo: 'solicitud_compra',
            remitente: 'Cruz Verde Salvadoreña (No Responder) <notificaciones@cruzverdesv.org>'
          });
        } catch (mailErr) {
          console.warn('[MANTENIMIENTO] Aviso al enviar correo automático:', mailErr);
        }
      }

      // Limpiar formulario y pasar a lista
      setFormData(prev => ({
        ...prev,
        descripcion: '',
        monto_estimado: '',
        proveedor_sugerido: '',
        correo_cc_extra: ''
      }));

      setActiveTab('lista');
      window.dispatchEvent(new Event('solicitudes_updated'));
      showBanner('success', `Solicitud ${folioGenerado} registrada correctamente.`);

    } catch (err: any) {
      console.error('Error guardando solicitud:', err);
      showBanner('error', `Error al registrar la solicitud: ${err.message || 'Error desconocido'}`);
    } finally {
      setSubmitting(false);
    }
  };

  // Verificar si la seccional seleccionada ya tiene una solicitud de compra en proceso al abrir el formulario
  useEffect(() => {
    if (activeTab !== 'nueva' || !canCreateCompra) {
      setShowActiveLockModal(false);
      return;
    }

    const lockedId = !canSelectAnySeccionalOnCreate
      ? (compraCreateSeccionalId || effectiveSeccionalId)
      : userSeccionalId;
    const lockedObj = lockedId ? seccionales.find((s) => Number(s.id) === Number(lockedId)) : null;

    const targetId = selectedFormSeccional?.id ?? (lockedId ? Number(lockedId) : null);
    const targetNombre =
      (selectedFormSeccional?.nombre || '').trim() ||
      (lockedObj?.nombre || userSeccionalNombre || '').trim();

    if (!targetId && !targetNombre) {
      setActiveQuota(null);
      setShowActiveLockModal(false);
      return;
    }

    let cancelled = false;
    (async () => {
      const activeItems = await fetchActiveSolicitudesForSeccional(
        'compra',
        targetId,
        targetNombre,
        solicitudes
      );
      if (cancelled) return;
      const result = evaluateSolicitudQuota(activeItems, extraCompraAllowed);
      setActiveQuota(result);
      setShowActiveLockModal(result.blocked);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    canCreateCompra,
    canSelectAnySeccionalOnCreate,
    compraCreateSeccionalId,
    effectiveSeccionalId,
    userSeccionalId,
    userSeccionalNombre,
    seccionales,
    selectedFormSeccional,
    extraCompraAllowed,
    solicitudes,
  ]);

  // Crear solicitud desde el formulario limpio y simplificado CompraForm
  const handleCrearCompraFromForm = async (payloadData: {
    seccional_id?: number;
    seccional_nombre: string;
    solicitado_por: string;
    director_nombre?: string | null;
    director_carnet?: string | null;
    subdirector_nombre?: string | null;
    subdirector_carnet?: string | null;
    cargo: string;
    tipo_solicitud: string;
    es_para_vehiculo: boolean;
    vehiculo_id?: number | null;
    vehiculo_placa?: string | null;
    vehiculo_descripcion?: string | null;
    equipo_nombre?: string | null;
    descripcion: string;
    monto_estimado?: number | null;
    proveedor_sugerido?: string | null;
    prioridad: 'Normal' | 'Urgente' | 'Emergencia';
    cotizaciones_archivos?: ArchivoCotizacion[];
  }) => {
    setSubmitting(true);
    try {
      // Verificación estricta de solicitudes en proceso antes de registrar
      const activeItems = await fetchActiveSolicitudesForSeccional(
        'compra',
        payloadData.seccional_id ?? null,
        payloadData.seccional_nombre,
        solicitudes
      );
      const quotaCheck = evaluateSolicitudQuota(activeItems, extraCompraAllowed);
      setActiveQuota(quotaCheck);
      if (quotaCheck.blocked) {
        setShowActiveLockModal(true);
        setSubmitting(false);
        return;
      }

      const infoFecha = getFechaHoraElSalvador();
      const lugarFechaStr = `San Salvador, ${infoFecha.fechaTexto} (${infoFecha.horaTexto})`;

      // Generar Folio institucional
      const year = getElSalvadorDateTime().year;
      const randomNum = Math.floor(1000 + Math.random() * 9000);
      const folioGenerado = `SC-${year}-${randomNum}`;

      // Armar lista de correos a notificar
      const correosArr: string[] = [configParams.correoDestino];
      if (configParams.correoCcDefault) correosArr.push(configParams.correoCcDefault);
      if (user?.email && configParams.enviarCopiaSolicitante) {
        correosArr.push(user.email);
      }

      const matchedSecForAuth = seccionales.find(
        (s) =>
          (payloadData.seccional_id && Number(s.id) === Number(payloadData.seccional_id)) ||
          s.nombre.toLowerCase() === (payloadData.seccional_nombre || '').toLowerCase()
      );
      const resolvedDirectorNombre =
        payloadData.director_nombre || formatDirectorSeccional(matchedSecForAuth, '') || null;
      const resolvedDirectorCarnet =
        payloadData.director_carnet || matchedSecForAuth?.director_carnet || null;
      const resolvedSubdirectorNombre =
        payloadData.subdirector_nombre || formatSubdirectorSeccional(matchedSecForAuth) || null;
      const resolvedSubdirectorCarnet =
        payloadData.subdirector_carnet || matchedSecForAuth?.subdirector_carnet || null;

      const payload = {
        folio: folioGenerado,
        seccional_id: payloadData.seccional_id || null,
        seccional_nombre: payloadData.seccional_nombre || 'Seccional',
        solicitado_por: payloadData.solicitado_por.trim(),
        director_nombre: resolvedDirectorNombre,
        director_carnet: resolvedDirectorCarnet,
        subdirector_nombre: resolvedSubdirectorNombre,
        subdirector_carnet: resolvedSubdirectorCarnet,
        cargo: payloadData.cargo.trim() || 'Motorista',
        user_id: user?.id || null,
        user_email: user?.email || null,
        tipo_solicitud: payloadData.tipo_solicitud,
        es_para_vehiculo: payloadData.es_para_vehiculo,
        vehiculo_id: payloadData.vehiculo_id || null,
        vehiculo_placa: payloadData.vehiculo_placa || null,
        vehiculo_descripcion: payloadData.vehiculo_descripcion || null,
        equipo_nombre: payloadData.equipo_nombre || null,
        descripcion: payloadData.descripcion.trim(),
        monto_estimado: payloadData.monto_estimado || null,
        proveedor_sugerido: payloadData.proveedor_sugerido?.trim() || null,
        prioridad: payloadData.prioridad,
        lugar_fecha: lugarFechaStr,
        fecha_solicitud: infoFecha.fechaIso,
        hora_solicitud: infoFecha.horaTexto,
        estado: 'Pendiente' as const,
        correo_enviado: true,
        correos_notificados: correosArr.join(', '),
        cotizaciones_archivos: payloadData.cotizaciones_archivos || [],
        historial_estados: createInitialHistorialEntry({
          usuarioNombre: payloadData.solicitado_por.trim() || userName || 'Solicitante',
          usuarioEmail: user?.email || null,
          usuarioId: user?.id || null,
          fechaIso: getElSalvadorIsoTimestamp(),
        }),
      };

      if (dbTableMissing) {
        const newRecord: SolicitudCompra = {
          id: Date.now(),
          ...payload,
          created_at: getElSalvadorIsoTimestamp()
        };
        const updatedList = [newRecord, ...solicitudes];
        setSolicitudes(updatedList);
        sessionStorage.setItem('cruz_verde_solicitudes_compra', JSON.stringify(updatedList));
      } else {
        let { error: insErr } = await supabase
          .from('solicitudes_compra')
          .insert([payload]);

        // Si columnas opcionales aún no existen en Supabase (antes de M63/M70/M73), reintentar sin columnas opcionales
        if (
          insErr &&
          (insErr.message?.includes('cotizaciones_archivos') ||
            /equipo_nombre|director_nombre|director_carnet|subdirector_nombre|subdirector_carnet|column .* does not exist|schema cache/i.test(insErr.message || '') ||
            isMissingAuditColumnError(insErr))
        ) {
          console.warn('Columnas opcionales no detectadas en Supabase, guardando campos principales...');
          const {
            cotizaciones_archivos: _ca,
            historial_estados: _he,
            director_nombre: _dn,
            director_carnet: _dc,
            subdirector_nombre: _sn,
            subdirector_carnet: _sc,
            equipo_nombre: _eq,
            ...payloadBase
          } = payload;
          const retry = await supabase.from('solicitudes_compra').insert([payloadBase]);
          insErr = retry.error;
        }

        if (insErr) {
          console.warn('Error al insertar en Supabase (modo fallback local):', insErr);
          setDbTableMissing(true);
          const newRecord: SolicitudCompra = {
            id: Date.now(),
            ...payload,
            created_at: getElSalvadorIsoTimestamp()
          };
          const updatedList = [newRecord, ...solicitudes];
          setSolicitudes(updatedList);
          sessionStorage.setItem('cruz_verde_solicitudes_compra', JSON.stringify(updatedList));
        } else {
          await fetchData();
        }
      }

      await logActivity('Creó solicitud de compra/mantenimiento', 'SolicitudCompra', folioGenerado, {
        seccional: payloadData.seccional_nombre,
        solicitante: payloadData.solicitado_por,
        tipo: payloadData.tipo_solicitud,
        vehiculo: payloadData.vehiculo_placa
      });

      // Enviar notificación automática por correo SMTP si hay destinatarios configurados
      if (correosArr.length > 0) {
        try {
          const fechaHoraResumen = formatSolicitudMantenimientoFechaHoraSV({
            created_at: payload.historial_estados?.[0]?.fecha || getElSalvadorIsoTimestamp(),
            fecha_solicitud: infoFecha.fechaIso,
            hora_solicitud: infoFecha.horaTexto,
          });
          const htmlEmail = generarHtmlCorreoCompra({
            folio: folioGenerado,
            numeroSolicitud: folioGenerado,
            fecha: fechaHoraResumen.fecha,
            fechaEnvio: fechaHoraResumen.completa,
            horaSolicitud: fechaHoraResumen.hora,
            seccional: payloadData.seccional_nombre || 'Seccional Central',
            director: resolvedDirectorNombre || undefined,
            subdirector: resolvedSubdirectorNombre || undefined,
            solicitante: payloadData.solicitado_por,
            cargoSolicitante: visibleFields.cargo ? payloadData.cargo : undefined,
            tipo: payloadData.tipo_solicitud,
            estado: 'Pendiente',
            esParaVehiculo: visibleFields.vehiculo ? payloadData.es_para_vehiculo : false,
            vehiculoPlaca: visibleFields.vehiculo ? (payloadData.vehiculo_placa || undefined) : undefined,
            vehiculoDescripcion: visibleFields.vehiculo ? (payloadData.vehiculo_descripcion || undefined) : undefined,
            urgencia: visibleFields.urgencia ? payloadData.prioridad : undefined,
            justificacion: payloadData.descripcion,
            proveedorSugerido: visibleFields.proveedor ? payloadData.proveedor_sugerido : null,
            totalEstimado: visibleFields.costo ? (payloadData.monto_estimado ?? null) : null,
            cotizacionesCount: visibleFields.cotizaciones ? (payloadData.cotizaciones_archivos?.length || 0) : 0,
            historialEstados: payload.historial_estados,
            mostrarCosto: visibleFields.costo,
            mostrarProveedor: visibleFields.proveedor,
            mostrarVehiculo: visibleFields.vehiculo,
            mostrarUrgencia: visibleFields.urgencia,
            mostrarCargo: visibleFields.cargo,
            mostrarCotizaciones: visibleFields.cotizaciones,
            mostrarHistorialEstados: visibleFields.historialEstados,
            logoUrl: compraConfig.pdfLogoUrl || undefined,
            subtituloSecundario: compraConfig.pdfDepartamento || 'Departamento Administrativo',
            nombreArchivoPdf: `Solicitud_Mantenimiento_${folioGenerado}.pdf`,
            pdfUrl: getOfficialSolicitudPdfUrl('compra', folioGenerado)
          });

          await sendEmailNotification({
            destinatario: correosArr.join(', '),
            asunto: `Solicitud de Mantenimiento: ${folioGenerado} - ${payloadData.seccional_nombre || 'Cruz Verde'}`,
            cuerpoHtml: htmlEmail,
            tipo: 'solicitud_compra',
            remitente: 'Cruz Verde Salvadoreña (No Responder) <notificaciones@cruzverdesv.org>'
          });
        } catch (mailErr) {
          console.warn('[MANTENIMIENTO] Aviso al enviar correo automático:', mailErr);
        }
      }

      showBanner('success', `Solicitud ${folioGenerado} registrada y remitida al Área Administrativa.`);
      window.dispatchEvent(new Event('solicitudes_updated'));
      setActiveTab('lista');
    } catch (err: any) {
      console.error('Error guardando solicitud:', err);
      showBanner('error', `Error al registrar la solicitud: ${err.message || 'Error desconocido'}`);
    } finally {
      setSubmitting(false);
    }
  };

  // Abrir Modal de Envío de Correo
  const handleOpenEmailModal = (sol: SolicitudCompra) => {
    setSelectedSolicitud(sol);

    const fechaHoraSV = formatSolicitudMantenimientoFechaHoraSV(sol);
    const milestones = extractSolicitudMilestoneDates(sol);

    // Formatear asunto con la plantilla de configuración
    const asuntoBase = (compraConfig.asuntoPlantilla || configParams.asuntoPlantilla || 'Solicitud de Mantenimiento: {folio} - {seccional}')
      .replace('[DIRECTOR]', sol.solicitado_por)
      .replace('{solicitante}', sol.solicitado_por)
      .replace('[SECCIONAL]', sol.seccional_nombre)
      .replace('{seccional}', sol.seccional_nombre)
      .replace('[FECHA]', sol.fecha_solicitud)
      .replace('{fecha}', sol.fecha_solicitud)
      .replace('[FOLIO]', sol.folio)
      .replace('{folio}', sol.folio)
      .replace('[PLACA]', sol.vehiculo_placa || 'N/A');

    const lines: string[] = [
      'Estimado Departamento Administrativo de Cruz Verde Salvadoreña,',
      '',
      `Por medio de la presente, la Seccional ${sol.seccional_nombre} remite la Solicitud de Mantenimiento ${sol.folio}:`,
      '',
      `• Seccional: ${sol.seccional_nombre}`,
      `• Solicitado por: ${sol.solicitado_por}${visibleFields.cargo && sol.cargo ? ` (${sol.cargo})` : ''}`,
      `• Tipo de Solicitud: ${sol.tipo_solicitud}`,
      `• Fecha y Hora de Solicitud (SV): ${fechaHoraSV.completa}`,
      `• Estado Actual: ${sol.estado}`,
    ];
    if (milestones.fechaAprobacionTexto) {
      lines.push(`• Registro de Aprobado: ${milestones.fechaAprobacionTexto}${milestones.aprobadoPor ? ` (${milestones.aprobadoPor})` : ''}`);
    }
    if (milestones.fechaFinalizacionTexto) {
      lines.push(`• Registro de Finalizado: ${milestones.fechaFinalizacionTexto}${milestones.finalizadoPor ? ` (${milestones.finalizadoPor})` : ''}`);
    }
    if (visibleFields.vehiculo && sol.es_para_vehiculo && sol.vehiculo_placa) {
      lines.push(`• Unidad Vehicular: Placa ${sol.vehiculo_placa}${sol.vehiculo_descripcion ? ` - ${sol.vehiculo_descripcion}` : ''}`);
    }
    if (visibleFields.urgencia && sol.prioridad) {
      lines.push(`• Prioridad: ${sol.prioridad}`);
    }
    if (visibleFields.costo) {
      lines.push(`• Costo Estimado: ${sol.monto_estimado !== undefined && sol.monto_estimado !== null && Number(sol.monto_estimado) > 0 ? `$${Number(sol.monto_estimado).toFixed(2)} USD` : 'Por cotizar'}`);
    }
    if (visibleFields.proveedor && sol.proveedor_sugerido) {
      lines.push(`• Proveedor / Taller Sugerido: ${sol.proveedor_sugerido}`);
    }
    lines.push(
      '',
      'DESCRIPCIÓN DEL REQUERIMIENTO:',
      sol.descripcion,
      '',
      'Atentamente,',
      sol.solicitado_por,
      `${visibleFields.cargo && sol.cargo ? `${sol.cargo} - ` : ''}Seccional ${sol.seccional_nombre}`,
      'Cruz Verde Salvadoreña'
    );

    setEmailForm({
      destinatario: compraConfig.correoDestino || configParams.correoDestino,
      remitente: user?.email || compraConfig.correoRemitente || configParams.correoRemitente,
      cc: (compraConfig.correoCcDefault || configParams.correoCcDefault)
        ? `${compraConfig.correoCcDefault || configParams.correoCcDefault}${sol.user_email ? `, ${sol.user_email}` : ''}`
        : (sol.user_email || ''),
      asunto: asuntoBase,
      mensaje: lines.join('\n'),
      enviando: false,
      enviadoExitoso: false
    });

    setShowEmailModal(true);
  };

  // Enviar correo (Despacho SMTP con registro de notificación)
  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSolicitud) return;

    setEmailForm(prev => ({ ...prev, enviando: true }));

    try {
      const pdfFileName = `Solicitud_Mantenimiento_${selectedSolicitud.folio}.pdf`;
      const fechaHoraSV = formatSolicitudMantenimientoFechaHoraSV(selectedSolicitud);
      const milestones = extractSolicitudMilestoneDates(selectedSolicitud);
      const timeline = buildSolicitudTimeline({
        ...selectedSolicitud,
        solicitante_nombre: selectedSolicitud.solicitado_por,
        solicitante_email: selectedSolicitud.user_email,
      });

      const htmlEmail = generarHtmlCorreoCompra({
        remitenteNombre: 'Cruz Verde Salvadoreña (No Responder)',
        remitenteCorreo: 'no-reply@cruzverdesv.org',
        destinatarioCorreo: emailForm.destinatario,
        destinatarioNombre: 'Departamento Administrativo',
        asunto: emailForm.asunto,
        seccionalNombre: selectedSolicitud.seccional_nombre,
        numeroSolicitud: selectedSolicitud.folio
      }, {
        numeroSolicitud: selectedSolicitud.folio,
        folio: selectedSolicitud.folio,
        fecha: fechaHoraSV.fecha,
        fechaEnvio: fechaHoraSV.completa,
        horaSolicitud: fechaHoraSV.hora,
        seccional: selectedSolicitud.seccional_nombre,
        solicitante: selectedSolicitud.solicitado_por,
        cargoSolicitante: visibleFields.cargo ? selectedSolicitud.cargo : undefined,
        director: selectedSolicitud.director_nombre || formatDirectorSeccional(seccionales.find(s => s.id === selectedSolicitud.seccional_id), '') || undefined,
        subdirector: selectedSolicitud.subdirector_nombre || formatSubdirectorSeccional(seccionales.find(s => s.id === selectedSolicitud.seccional_id)) || undefined,
        tipo: selectedSolicitud.tipo_solicitud,
        estado: selectedSolicitud.estado,
        esParaVehiculo: visibleFields.vehiculo ? selectedSolicitud.es_para_vehiculo : false,
        vehiculoPlaca: visibleFields.vehiculo ? (selectedSolicitud.vehiculo_placa || undefined) : undefined,
        vehiculoDescripcion: visibleFields.vehiculo ? (selectedSolicitud.vehiculo_descripcion || undefined) : undefined,
        urgencia: visibleFields.urgencia ? selectedSolicitud.prioridad : undefined,
        justificacion: selectedSolicitud.descripcion,
        proveedorSugerido: visibleFields.proveedor ? selectedSolicitud.proveedor_sugerido : null,
        totalEstimado: visibleFields.costo ? (selectedSolicitud.monto_estimado ?? null) : null,
        cotizacionesCount: visibleFields.cotizaciones ? (selectedSolicitud.cotizaciones_archivos?.length || 0) : 0,
        fechaAprobacionTexto: milestones.fechaAprobacionTexto,
        aprobadoPor: milestones.aprobadoPor,
        fechaFinalizacionTexto: milestones.fechaFinalizacionTexto,
        finalizadoPor: milestones.finalizadoPor,
        historialEstados: timeline,
        mostrarCosto: visibleFields.costo,
        mostrarProveedor: visibleFields.proveedor,
        mostrarVehiculo: visibleFields.vehiculo,
        mostrarUrgencia: visibleFields.urgencia,
        mostrarCargo: visibleFields.cargo,
        mostrarCotizaciones: visibleFields.cotizaciones,
        mostrarHistorialEstados: visibleFields.historialEstados,
        logoUrl: compraConfig.pdfLogoUrl || undefined,
        subtituloSecundario: compraConfig.pdfDepartamento || 'Departamento Administrativo',
        nombreArchivoPdf: pdfFileName,
        pdfUrl: getOfficialSolicitudPdfUrl('compra', selectedSolicitud.folio)
      });

      // Despacho vía servicio SMTP (Hostinger / Servidor)
      try {
        await sendEmailNotification({
          remitente: 'Cruz Verde Salvadoreña (No Responder) <notificaciones@cruzverdesv.org>',
          destinatario: emailForm.destinatario,
          cc: emailForm.cc,
          asunto: emailForm.asunto,
          cuerpoHtml: htmlEmail,
          tipo: 'solicitud_compra',
          nombreArchivoPdf: pdfFileName
        });
      } catch (errApi) {
        console.warn('Aviso de envío por SMTP:', errApi);
      }

      // Delay visual de envío
      await new Promise(res => setTimeout(res, 800));

      const updatedNotificados = `${selectedSolicitud.correos_notificados ? selectedSolicitud.correos_notificados + ', ' : ''}${emailForm.destinatario}`;

      if (dbTableMissing) {
        const updatedSols = solicitudes.map(s => s.id === selectedSolicitud.id ? {
          ...s,
          correo_enviado: true,
          correos_notificados: updatedNotificados
        } : s);
        setSolicitudes(updatedSols);
        sessionStorage.setItem('cruz_verde_solicitudes_compra', JSON.stringify(updatedSols));
      } else {
        await supabase
          .from('solicitudes_compra')
          .update({
            correo_enviado: true,
            correos_notificados: updatedNotificados,
            updated_at: getElSalvadorIsoTimestamp()
          })
          .eq('id', selectedSolicitud.id);
        
        await fetchData();
      }

      await logActivity('Envió correo de notificación de solicitud', 'SolicitudCompra', selectedSolicitud.folio, {
        destinatario: emailForm.destinatario,
        cc: emailForm.cc,
        asunto: emailForm.asunto
      });

      setEmailForm(prev => ({ ...prev, enviando: false, enviadoExitoso: true }));
      setTimeout(() => {
        setShowEmailModal(false);
      }, 1800);

    } catch (err: any) {
      console.error('Error enviando correo:', err);
      showBanner('error', `Error al enviar notificación: ${err.message || 'Error de red'}`);
      setEmailForm(prev => ({ ...prev, enviando: false }));
    }
  };

  // Cambiar Estado / Autorizar Solicitud (Solo Administradores o Autorizados)
  const handleUpdateStatus = async () => {
    if (!selectedSolicitud) return;
    if (isSolicitudFinalizadaOCancelada(selectedSolicitud.estado)) {
      setShowStatusModal(false);
      openReactivacionForCompra(selectedSolicitud, canReactivate ? 'reactivate' : 'request');
      return;
    }

    setUpdatingStatus(true);
    try {
      const { fullPayload, legacyPayload } = buildStatusTransitionPayloads({
        current: {
          estado: selectedSolicitud.estado,
          historial_estados: selectedSolicitud.historial_estados,
          created_at: selectedSolicitud.created_at,
          fecha_solicitud: selectedSolicitud.fecha_solicitud,
          hora_solicitud: selectedSolicitud.hora_solicitud,
          fecha_aprobacion: selectedSolicitud.fecha_aprobacion,
          aprobado_por: selectedSolicitud.aprobado_por,
          fecha_finalizacion: selectedSolicitud.fecha_finalizacion,
          finalizado_por: selectedSolicitud.finalizado_por,
          fecha_autorizacion: selectedSolicitud.fecha_autorizacion,
          autorizado_por: selectedSolicitud.autorizado_por,
          motivo_rechazo: selectedSolicitud.motivo_rechazo,
          solicitante_nombre: selectedSolicitud.solicitado_por,
          solicitante_email: selectedSolicitud.user_email,
        },
        newStatus,
        actor: {
          id: user?.id || null,
          nombre: userName || user?.email || 'Departamento Administrativo',
          email: user?.email || null,
        },
        motivoRechazo,
      });

      if (dbTableMissing) {
        const updatedSols = solicitudes.map(s => s.id === selectedSolicitud.id ? {
          ...s,
          ...fullPayload
        } : s);
        setSolicitudes(updatedSols);
        sessionStorage.setItem('cruz_verde_solicitudes_compra', JSON.stringify(updatedSols));
      } else {
        let { error: updErr } = await supabase
          .from('solicitudes_compra')
          .update(fullPayload)
          .eq('id', selectedSolicitud.id);

        if (updErr && isMissingAuditColumnError(updErr)) {
          const retry = await supabase
            .from('solicitudes_compra')
            .update(legacyPayload)
            .eq('id', selectedSolicitud.id);
          updErr = retry.error;
        }

        if (updErr) throw updErr;
        await fetchData();
      }

      await logActivity(`Cambió estado de solicitud a ${newStatus}`, 'SolicitudCompra', selectedSolicitud.folio, {
        estado: newStatus,
        autorizado_por: fullPayload.autorizado_por
      });

      window.dispatchEvent(new Event('solicitudes_updated'));
      setShowStatusModal(false);
      setShowDetailModal(false);
      showBanner('success', `El estado de la solicitud ${selectedSolicitud.folio} se actualizó a ${newStatus}.`);

    } catch (err: any) {
      console.error('Error actualizando estado:', err);
      showBanner('error', `Error al actualizar estado: ${err.message || 'Error desconocido'}`);
    } finally {
      setUpdatingStatus(false);
    }
  };

  // Disparar Impresión de PDF
  const handleTriggerPrint = (sol: SolicitudCompra) => {
    markAsRead('compra', sol.id);
    setSelectedSolicitud(sol);
    setShowPrintModal(true);
  };

  const executePrint = () => {
    window.print();
  };

  // Filtrado de solicitudes en la tabla
  const filteredSolicitudes = useMemo(() => {
    return solicitudes.filter(s => {
      if (!matchesCompraScope(s)) {
        return false;
      }

      const search = searchTerm.toLowerCase().trim();
      const matchesSearch = !search ||
        s.folio.toLowerCase().includes(search) ||
        s.seccional_nombre.toLowerCase().includes(search) ||
        s.solicitado_por.toLowerCase().includes(search) ||
        s.descripcion.toLowerCase().includes(search) ||
        (s.vehiculo_placa && s.vehiculo_placa.toLowerCase().includes(search));

      let matchesEstado = true;
      if (filterEstado === 'Activas') {
        matchesEstado = !isSolicitudFinalizadaOCancelada(s.estado);
      } else if (filterEstado === 'Finalizada') {
        matchesEstado = isSolicitudFinalizadaEstado(s.estado);
      } else if (filterEstado === 'Cancelada') {
        matchesEstado = isSolicitudCanceladaEstado(s.estado);
      } else if (filterEstado === 'Reactivacion') {
        matchesEstado = isSolicitudFinalizadaOCancelada(s.estado) && Boolean(s.reactivacion_solicitada);
      } else {
        matchesEstado = s.estado === filterEstado;
      }

      let matchesSeccional = true;
      const canFilterBySec = hasNivelNacional || (isSeccionalOnly && allowedSeccionalIds.length > 1);
      if (canFilterBySec) {
        matchesSeccional = filterSeccional === 'Todas' || s.seccional_nombre === filterSeccional;
      }

      const matchesTipo = filterTipo === 'Todos' || s.tipo_solicitud === filterTipo;

      return matchesSearch && matchesEstado && matchesSeccional && matchesTipo;
    });
  }, [solicitudes, searchTerm, filterEstado, filterSeccional, filterTipo, compraScope, hasNivelNacional, isSeccionalOnly, allowedSecKey, effectiveSeccionalId, userSeccionalNombre, user, userName]);

  const COMPRA_PAGE_SIZE = 10;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterEstado, filterSeccional, filterTipo, activeTab]);

  const paginatedSolicitudes = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredSolicitudes.length / COMPRA_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * COMPRA_PAGE_SIZE;
    return filteredSolicitudes.slice(start, start + COMPRA_PAGE_SIZE);
  }, [filteredSolicitudes, currentPage]);

  const unreadAllCompra = useMemo(
    () =>
      solicitudes
        .filter(s => matchesCompraScope(s))
        .filter(s => isUnread('compra', s.id, s.estado, s.created_at || s.fecha_solicitud)).length,
    [solicitudes, isUnread, compraScope, allowedSecKey, effectiveSeccionalId, userSeccionalNombre, user, userName]
  );

  const unreadVisibleCompra = useMemo(
    () =>
      filteredSolicitudes.filter(s =>
        isUnread('compra', s.id, s.estado, s.created_at || s.fecha_solicitud)
      ),
    [filteredSolicitudes, isUnread]
  );

  // Contadores de resumen
  const stats = useMemo(() => {
    let pendientes = 0;
    let aprobadas = 0;
    let enProceso = 0;
    let rechazadas = 0;

    solicitudes.forEach(s => {
      if (s.estado === 'Pendiente') pendientes++;
      if (s.estado === 'Aprobada') aprobadas++;
      if (s.estado === 'En Proceso de Compra') enProceso++;
      if (s.estado === 'Rechazada') rechazadas++;
    });

    return {
      total: solicitudes.length,
      pendientes,
      aprobadas,
      enProceso,
      rechazadas
    };
  }, [solicitudes]);

  // Render badge de estado
  const renderEstadoBadge = (estado: SolicitudCompra['estado']) => {
    switch (estado) {
      case 'Pendiente':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
            <Clock className="w-3 h-3 mr-1" /> Pendiente
          </span>
        );
      case 'Aprobada':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-800 border border-green-200">
            <CheckCircle2 className="w-3 h-3 mr-1" /> Aprobada
          </span>
        );
      case 'En Proceso de Compra':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-200">
            <DollarSign className="w-3 h-3 mr-1" /> En Proceso
          </span>
        );
      case 'Rechazada':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 border border-red-200">
            <XCircle className="w-3 h-3 mr-1" /> Rechazada
          </span>
        );
      case 'Finalizada':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
            <Check className="w-3 h-3 mr-1" /> Finalizada
          </span>
        );
      case 'Cancelada':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-800 border border-slate-300">
            <Lock className="w-3 h-3 mr-1" /> Cancelada
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6 w-full max-w-7xl mx-auto pb-16">
      
      {/* Encabezado Principal Estilo Apple iOS */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/solicitudes')}
            className="inline-flex items-center px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200/80 rounded-2xl text-xs font-semibold transition shadow-2xs cursor-pointer shrink-0 whitespace-nowrap"
          >
            <ChevronLeft className="w-4 h-4 mr-1" />
            Menú
          </button>

          <div className="w-11 h-11 rounded-2xl bg-emerald-500/12 text-emerald-700 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
                Solicitud de Mantenimiento
              </h1>
              {isSeccionalOnly && userSeccionalNombre && (
                <span className="text-xs font-semibold text-slate-500">
                  · {userSeccionalNombre}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 truncate">
              Departamento Administrativo · Gestión y seguimiento de solicitudes de mantenimiento
            </p>
          </div>
        </div>

        {/* Segmented Control iOS y Acciones */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-2xl border border-slate-200/80">
            {!hasNivelNacional ? (
              <>
                {canCreateCompra && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('nueva')}
                    className={`inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'nueva'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                    Formulario
                  </button>
                )}
                {canViewHistorial && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('lista')}
                    className={`inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      activeTab === 'lista'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>
                      {isSeccionalOnly ? `Solicitudes Seccional (${solicitudes.length})` : `Mis Solicitudes (${solicitudes.length})`}
                    </span>
                    {unreadAllCompra > 0 && (
                      <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-black bg-rose-500 text-white rounded-full min-w-5 text-center leading-none shadow-2xs">
                        {unreadAllCompra}
                      </span>
                    )}
                  </button>
                )}
                {canViewPlantillas && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('plantillas')}
                    className={`inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'plantillas'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5 mr-1 text-slate-500" />
                    Plantillas
                  </button>
                )}
              </>
            ) : (
              <>
                {canViewHistorial && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('lista')}
                    className={`inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                      activeTab === 'lista'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Historial ({solicitudes.length})</span>
                    {unreadAllCompra > 0 && (
                      <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-black bg-rose-500 text-white rounded-full min-w-5 text-center leading-none shadow-2xs">
                        {unreadAllCompra}
                      </span>
                    )}
                  </button>
                )}
                {canCreateCompra && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('nueva')}
                    className={`inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'nueva'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                    Formulario
                  </button>
                )}
                {canViewPlantillas && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('plantillas')}
                    className={`inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'plantillas'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5 mr-1 text-slate-500" />
                    Plantillas
                  </button>
                )}
              </>
            )}
          </div>

          {activeTab === 'lista' && unreadVisibleCompra.length > 0 && (
            <button
              type="button"
              onClick={() =>
                markManyAsRead(
                  unreadVisibleCompra.map((s) => ({ modulo: 'compra' as const, solicitudKey: s.id }))
                )
              }
              className="inline-flex items-center px-3.5 py-2 bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 rounded-2xl text-xs font-semibold transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
              title="Marcar las solicitudes visibles como leídas"
            >
              <CheckCheck className="w-3.5 h-3.5 mr-1.5 text-sky-700" />
              Marcar vistas ({unreadVisibleCompra.length})
            </button>
          )}

          {canPreviewPdf && (
            <button
              type="button"
              onClick={() => {
                const sol = selectedSolicitud || (solicitudes.length > 0 ? solicitudes[0] : null);
                if (sol) markAsRead('compra', sol.id);
                setPreviewPdfSolicitud(sol);
                setShowPreviewPdfModal(true);
              }}
              className="inline-flex items-center px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-semibold transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
              title="Previsualizar el formato oficial PDF con logotipo y bloques actuales"
            >
              <Eye className="w-3.5 h-3.5 mr-1.5" />
              Previsualizar PDF
            </button>
          )}
        </div>
      </div>

      {feedbackBanner && (
        <div
          className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs font-medium animate-in fade-in ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="p-1 rounded-full hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VISTA 1: FORMULARIO ESTILO APPLE IOS                                      */}
      {/* ========================================================================= */}
      {activeTab === 'nueva' && canCreateCompra && (() => {
        const lockedId = !canSelectAnySeccionalOnCreate
          ? (compraCreateSeccionalId || effectiveSeccionalId)
          : userSeccionalId;
        const lockedObj = lockedId ? seccionales.find(s => Number(s.id) === Number(lockedId)) : null;
        const resolvedSecNombre = lockedObj?.nombre || userSeccionalNombre;
        const isBlocked = Boolean(activeQuota?.blocked);
        const activeSecDisplay = selectedFormSeccional?.nombre || resolvedSecNombre || 'esta seccional';

        return (
          <CompraForm
            seccionales={seccionales}
            vehiculos={vehiculos}
            isAdmin={isAdmin}
            canSelectAnySeccional={canSelectAnySeccionalOnCreate}
            userSeccionalNombre={resolvedSecNombre}
            userSeccionalId={lockedId}
            submitting={submitting}
            blockedByActive={isBlocked}
            config={compraConfig}
            tiposSolicitud={tiposSolicitud}
            onSeccionalChange={handleFormSeccionalChange}
            blockedNotice={
              isBlocked && activeQuota ? (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-xs min-w-0">
                      <p className="font-semibold text-amber-950">
                        Tiene una solicitud de mantenimiento en proceso ({activeSecDisplay})
                      </p>
                      <p className="text-amber-800 mt-0.5">
                        Podrá realizar otra hasta que finalice la solicitud anterior ({activeQuota.activeCount} de {activeQuota.maxAllowed ?? 1} activas).
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowActiveLockModal(true)}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                  >
                    Ver detalle
                  </button>
                </div>
              ) : undefined
            }
            onSubmit={handleCrearCompraFromForm}
          />
        );
      })()}

      {/* ========================================================================= */}
      {/* VISTA 2: TABLA DE HISTORIAL Y SEGUIMIENTO                                 */}
      {/* ========================================================================= */}
      {canViewHistorial && activeTab === 'lista' && (
        <div className="space-y-4">
          
          {/* Banner de Ayuda Supabase si la tabla aún no existe (Solo Administrador) */}
          {dbTableMissing && isAdmin && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
              <div className="flex items-start space-x-3">
                <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 flex-shrink-0" />
                <div>
                  <h4 className="text-sm font-semibold text-amber-900">
                    Tabla <code className="bg-amber-100 px-1 py-0.5 rounded">solicitudes_compra</code> pendiente de ejecutar en Supabase
                  </h4>
                  <p className="text-xs text-amber-700 mt-0.5">
                    Para sincronización permanente, ejecute el script <span className="font-semibold">69_solicitud_mantenimiento_campos_tipos_historial.sql</span> en el SQL Editor de Supabase.
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2 flex-shrink-0">
                <button
                  onClick={handleCopySql}
                  className="inline-flex items-center px-3 py-1.5 text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white rounded-xl transition-colors cursor-pointer"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5 mr-1" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                  {copiedSql ? 'Copiado' : 'Copiar SQL'}
                </button>
                <button
                  onClick={fetchData}
                  className="inline-flex items-center px-3 py-1.5 text-xs font-medium border border-amber-300 text-amber-800 bg-white hover:bg-amber-100 rounded-xl transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1" />
                  Reintentar
                </button>
              </div>
            </div>
          )}

          {/* Tarjetas de Métricas Rápidas */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total</span>
              <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{stats.total}</p>
              <span className="text-[11px] text-slate-400">Registradas</span>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-600">Pendientes</span>
              <p className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">{stats.pendientes}</p>
              <span className="text-[11px] text-slate-400">Por autorizar</span>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600">Aprobadas</span>
              <p className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">{stats.aprobadas}</p>
              <span className="text-[11px] text-slate-400">Con visto bueno</span>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">En Proceso</span>
              <p className="text-2xl font-bold text-blue-600 mt-1 tabular-nums">{stats.enProceso}</p>
              <span className="text-[11px] text-slate-400">Mantenimiento / taller</span>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs col-span-2 md:col-span-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-600">Rechazadas</span>
              <p className="text-2xl font-bold text-rose-600 mt-1 tabular-nums">{stats.rechazadas}</p>
              <span className="text-[11px] text-slate-400">No procedentes</span>
            </div>
          </div>

          {/* Barra de Filtros */}
          <div className="bg-white border border-slate-200/80 rounded-2xl p-3.5 shadow-2xs">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              
              {/* Búsqueda */}
              <div className="md:col-span-4 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
                <input
                  type="text"
                  placeholder="Buscar por folio, seccional, repuesto..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                />
              </div>

              {/* Filtro Estado */}
              <div className="md:col-span-3">
                <select
                  value={filterEstado}
                  onChange={(e) => setFilterEstado(e.target.value)}
                  className="w-full py-2 px-3 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none bg-slate-50 focus:bg-white font-medium text-slate-700"
                >
                  <option value="Activas">Estado: Activas / Pendientes</option>
                  <option value="Pendiente">Pendiente</option>
                  <option value="Aprobada">Aprobada</option>
                  <option value="En Proceso de Compra">En Proceso de Mantenimiento</option>
                  <option value="Rechazada">Rechazada</option>
                  <option value="Finalizada">Finalizada</option>
                  <option value="Cancelada">Cancelada</option>
                  {solicitudes.some((s) => isSolicitudFinalizadaOCancelada(s.estado) && s.reactivacion_solicitada) && (
                    <option value="Reactivacion">Con solicitud de reactivación</option>
                  )}
                </select>
              </div>

              {/* Filtro Seccional */}
              <div className="md:col-span-3">
                {hasNivelNacional || (isSeccionalOnly && allowedSeccionalIds.length > 1) ? (
                  <select
                    value={filterSeccional}
                    onChange={(e) => setFilterSeccional(e.target.value)}
                    className="w-full py-2 px-3 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none bg-slate-50 focus:bg-white font-medium text-slate-700"
                  >
                    <option value="Todas">
                      {hasNivelNacional ? 'Seccional: Todas' : `Seccionales (${allowedSeccionalIds.length}): Todas`}
                    </option>
                    {(hasNivelNacional
                      ? seccionales
                      : seccionales.filter(s => allowedSeccionalIds.includes(s.id))
                    ).map(s => (
                      <option key={s.id} value={s.nombre}>{s.nombre}</option>
                    ))}
                  </select>
                ) : (
                  <div className="w-full py-2 px-3 text-xs bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-slate-700 font-medium">
                    <span className="truncate">
                      {compraScope === 'seccional'
                        ? `${seccionales.find(s => allowedSeccionalIds.includes(s.id))?.nombre || userSeccionalNombre || 'Asignada'}`
                        : 'Mis solicitudes'}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500">
                      {compraScope === 'seccional' ? 'Seccional' : 'Usuario'}
                    </span>
                  </div>
                )}
              </div>

              {/* Filtro Tipo */}
              <div className="md:col-span-2">
                <select
                  value={filterTipo}
                  onChange={(e) => setFilterTipo(e.target.value)}
                  className="w-full py-2 px-3 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none bg-slate-50 focus:bg-white font-medium text-slate-700"
                >
                  <option value="Todos">Tipo: Todos</option>
                  {Array.from(
                    new Set([
                      ...tiposSolicitud.map((t) => t.nombre),
                      ...solicitudes.map((s) => s.tipo_solicitud).filter(Boolean),
                    ])
                  ).map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Tabla de Solicitudes */}
          <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xs overflow-hidden">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-16">
                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
                <p className="mt-3 text-sm text-gray-500">Cargando solicitudes de mantenimiento...</p>
              </div>
            ) : filteredSolicitudes.length === 0 ? (
              <div className="text-center py-16 p-8">
                <FileText className="mx-auto h-12 w-12 text-gray-300" />
                <h3 className="mt-3 text-lg font-medium text-gray-900">
                  {filterEstado === 'Activas' ? 'No hay solicitudes activas o pendientes' : 'No hay solicitudes con este filtro'}
                </h3>
                <p className="mt-1 text-sm text-gray-500 max-w-md mx-auto">
                  {filterEstado === 'Activas'
                    ? 'Las solicitudes finalizadas o canceladas no aparecen aquí. Selecciona «Finalizada» o «Cancelada» en el filtro de estado para consultarlas.'
                    : 'No se encontraron solicitudes con los filtros aplicados.'}
                </p>
                {canCreateCompra && (
                  <button
                    onClick={() => setActiveTab('nueva')}
                    className="mt-4 inline-flex items-center px-4 py-2 rounded-lg text-sm font-medium text-white bg-primary hover:bg-blue-900 transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4 mr-1.5" />
                    Crear Primera Solicitud
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">Folio / Hora Solicitud</th>
                      <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">Seccional & Solicitante</th>
                      <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">
                        {visibleFields.vehiculo ? 'Tipo / Vehículo' : 'Tipo de Solicitud'}
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">Descripción</th>
                      {(visibleFields.costo || visibleFields.cotizaciones) && (
                        <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">
                          {visibleFields.costo ? 'Costo Est.' : 'Cotizaciones'}
                        </th>
                      )}
                      <th className="px-4 py-3 text-left text-xs font-bold text-gray-600 uppercase tracking-wider">Estado y Trazabilidad</th>
                      <th className="px-4 py-3 text-right text-xs font-bold text-gray-600 uppercase tracking-wider">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {paginatedSolicitudes.map((sol) => {
                      const rowUnread = isUnread('compra', sol.id, sol.estado, sol.created_at || sol.fecha_solicitud);
                      const rowFinalizada = isSolicitudFinalizadaEstado(sol.estado);
                      const rowCancelada = isSolicitudCanceladaEstado(sol.estado);
                      const rowClosed = isSolicitudFinalizadaOCancelada(sol.estado);
                      const fechaHoraSV = formatSolicitudMantenimientoFechaHoraSV(sol);
                      const milestones = extractSolicitudMilestoneDates(sol);
                      const timeline = buildSolicitudTimeline({
                        ...sol,
                        solicitante_nombre: sol.solicitado_por,
                        solicitante_email: sol.user_email,
                      });
                      const cambiosCount = timeline.length;

                      return (
                        <tr
                          key={sol.id}
                          onClick={() => {
                            if (rowUnread) markAsRead('compra', sol.id);
                          }}
                          className={`transition-colors ${
                            rowUnread
                              ? 'bg-sky-50/85 hover:bg-sky-100/75 border-l-4 border-l-rose-500 cursor-pointer'
                              : rowFinalizada
                              ? 'bg-emerald-50/75 hover:bg-emerald-100/65 border-l-4 border-l-emerald-500'
                              : rowCancelada
                              ? 'bg-slate-100/75 hover:bg-slate-100 border-l-4 border-l-slate-400'
                              : 'bg-white hover:bg-gray-50/80 border-l-4 border-l-transparent'
                          }`}
                        >
                          
                          {/* Folio y Hora exacta de solicitud (SV) */}
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {rowUnread && (
                                <span
                                  className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0"
                                  title="Solicitud no leída"
                                />
                              )}
                              <span className={`font-mono text-primary text-sm ${rowUnread ? 'font-black' : 'font-bold'}`}>
                                {sol.folio}
                              </span>
                              {rowUnread && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9px] font-black uppercase tracking-wide">
                                  Sin leer
                                </span>
                              )}
                            </div>
                            <span className={`text-[11px] font-mono tabular-nums block mt-0.5 ${rowUnread ? 'text-slate-800 font-semibold' : 'text-gray-500'}`}>
                              {fechaHoraSV.completa}
                            </span>
                            {visibleFields.urgencia && sol.prioridad === 'Emergencia' && (
                              <span className="inline-block mt-1 text-2xs font-bold px-1.5 py-0.5 bg-red-100 text-red-800 rounded">
                                Emergencia
                              </span>
                            )}
                            {visibleFields.urgencia && sol.prioridad === 'Urgente' && (
                              <span className="inline-block mt-1 text-2xs font-bold px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded">
                                Urgente
                              </span>
                            )}
                          </td>

                          {/* Seccional y Solicitante */}
                          <td className="px-4 py-3.5">
                            <div className={`flex items-center space-x-1 text-sm ${rowUnread ? 'font-bold text-slate-950' : 'font-semibold text-gray-900'}`}>
                              <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
                              <span>Seccional {sol.seccional_nombre}</span>
                            </div>
                            <div className="flex items-center space-x-1 text-xs text-gray-600 mt-0.5">
                              <User className="w-3 h-3 text-gray-400 shrink-0" />
                              <span className="truncate">
                                {sol.solicitado_por}
                                {visibleFields.cargo && sol.cargo ? ` (${sol.cargo})` : ''}
                              </span>
                            </div>
                          </td>

                          {/* Tipo y Equipo / Vehículo */}
                          <td className="px-4 py-3.5">
                            <span className={`text-xs block ${rowUnread ? 'font-bold text-slate-950' : 'font-medium text-gray-800'}`}>
                              {sol.tipo_solicitud}
                            </span>
                            {visibleFields.vehiculo && (
                              sol.vehiculo_placa ? (
                                <div className="inline-flex items-center space-x-1 text-2xs font-mono font-bold text-blue-800 bg-blue-50 px-2 py-0.5 rounded mt-1 border border-blue-200" title={sol.vehiculo_descripcion || sol.vehiculo_placa}>
                                  <Truck className="w-3 h-3 text-blue-600 mr-1" />
                                  <span>{sol.vehiculo_placa}</span>
                                </div>
                              ) : (sol.equipo_nombre || sol.vehiculo_descripcion) ? (
                                <div className="inline-flex items-center space-x-1 text-2xs font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded mt-1 border border-emerald-200">
                                  <Truck className="w-3 h-3 text-emerald-600 mr-1" />
                                  <span>{sol.equipo_nombre || sol.vehiculo_descripcion}</span>
                                </div>
                              ) : (
                                <span className="text-2xs text-gray-400">Sin equipo vinculado</span>
                              )
                            )}
                          </td>

                          {/* Descripción Resumida */}
                          <td className="px-4 py-3.5 max-w-xs">
                            <p className={`text-xs line-clamp-2 ${rowUnread ? 'text-slate-900 font-medium' : 'text-gray-700'}`} title={sol.descripcion}>
                              {sol.descripcion}
                            </p>
                          </td>

                          {/* Monto / Cotizaciones (solo si están activos en formulario) */}
                          {(visibleFields.costo || visibleFields.cotizaciones) && (
                            <td className="px-4 py-3.5 whitespace-nowrap text-xs font-semibold text-gray-900">
                              {visibleFields.costo && (
                                sol.monto_estimado !== undefined && sol.monto_estimado !== null && Number(sol.monto_estimado) > 0 ? (
                                  <span>${Number(sol.monto_estimado).toFixed(2)}</span>
                                ) : (
                                  <span className="text-gray-400 font-normal">Por cotizar</span>
                                )
                              )}
                              {visibleFields.cotizaciones && sol.cotizaciones_archivos && sol.cotizaciones_archivos.length > 0 && (
                                <div className="flex items-center text-3xs font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 mt-1 w-fit">
                                  <Paperclip className="w-2.5 h-2.5 mr-1" />
                                  <span>{sol.cotizaciones_archivos.length} cotización(es)</span>
                                </div>
                              )}
                            </td>
                          )}

                          {/* Estado y Trazabilidad (Aprobado / Finalizado / Cambios) */}
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {renderEstadoBadge(sol.estado)}
                              {rowClosed && sol.reactivacion_solicitada && (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300"
                                  title={sol.reactivacion_motivo || 'Reactivación solicitada'}
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  Reactivación solicitada
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  markAsRead('compra', sol.id);
                                  setSelectedSolicitud(sol);
                                  setShowDetailModal(true);
                                }}
                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-semibold cursor-pointer transition"
                                title="Ver historial completo de cambios de estado"
                              >
                                {cambiosCount} {cambiosCount === 1 ? 'registro' : 'cambios'}
                              </button>
                            </div>
                            <div className="mt-1.5 space-y-0.5 text-[10px] leading-tight">
                              {milestones.fechaAprobacionTexto ? (
                                <div className="text-blue-700 font-medium tabular-nums">
                                  <span className="font-bold">Aprob.:</span> {milestones.fechaAprobacionTexto}
                                  {milestones.aprobadoPor ? ` · ${milestones.aprobadoPor}` : ''}
                                </div>
                              ) : null}
                              {milestones.fechaFinalizacionTexto ? (
                                <div className="text-emerald-700 font-medium tabular-nums">
                                  <span className="font-bold">Final.:</span> {milestones.fechaFinalizacionTexto}
                                  {milestones.finalizadoPor ? ` · ${milestones.finalizadoPor}` : ''}
                                </div>
                              ) : null}
                              {!milestones.fechaAprobacionTexto && !milestones.fechaFinalizacionTexto && sol.autorizado_por && (
                                <div className="text-gray-400 truncate">
                                  Por: {sol.autorizado_por}
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Acciones */}
                          <td className="px-4 py-3.5 whitespace-nowrap text-right text-xs font-medium">
                            <div className="inline-flex items-center justify-end gap-1">
                              {rowClosed ? (
                                <>
                                  {canReactivate ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openReactivacionForCompra(sol, 'reactivate');
                                      }}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-white transition cursor-pointer ${
                                        sol.reactivacion_solicitada
                                          ? 'bg-amber-600 hover:bg-amber-700'
                                          : 'bg-emerald-700 hover:bg-emerald-800'
                                      }`}
                                      title="Reactivar solicitud cerrada"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      Reactivar
                                    </button>
                                  ) : sol.reactivacion_solicitada ? (
                                    <span
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200"
                                      title={sol.reactivacion_motivo || 'Solicitud de reactivación en revisión'}
                                    >
                                      <Clock className="w-3.5 h-3.5" />
                                      Reactivación enviada
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openReactivacionForCompra(sol, 'request');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition cursor-pointer"
                                      title="Solicitar reactivación"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      Solicitar reactivación
                                    </button>
                                  )}
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      markAsRead('compra', sol.id);
                                      setSelectedSolicitud(sol);
                                      setShowDetailModal(true);
                                    }}
                                    className="p-1.5 text-gray-600 hover:text-primary hover:bg-gray-100 rounded-md transition cursor-pointer"
                                    title="Ver detalles completos"
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      markAsRead('compra', sol.id);
                                      setSelectedSolicitud(sol);
                                      setShowDetailModal(true);
                                    }}
                                    className="p-1.5 text-gray-600 hover:text-primary hover:bg-gray-100 rounded-md transition cursor-pointer"
                                    title="Ver detalles completos"
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>

                                  {canPreviewPdf && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleTriggerPrint(sol);
                                      }}
                                      className="p-1.5 text-gray-600 hover:text-green-700 hover:bg-green-50 rounded-md transition cursor-pointer"
                                      title="Imprimir / Descargar PDF Oficial"
                                    >
                                      <Printer className="w-4 h-4" />
                                    </button>
                                  )}

                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      markAsRead('compra', sol.id);
                                      handleOpenEmailModal(sol);
                                    }}
                                    className="p-1.5 text-gray-600 hover:text-blue-600 hover:bg-blue-50 rounded-md transition cursor-pointer"
                                    title="Enviar por Correo Electrónico"
                                  >
                                    <Mail className="w-4 h-4" />
                                  </button>

                                  {canApprove && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        markAsRead('compra', sol.id);
                                        setSelectedSolicitud(sol);
                                        setNewStatus(sol.estado);
                                        setMotivoRechazo(sol.motivo_rechazo || '');
                                        setShowStatusModal(true);
                                      }}
                                      className="p-1.5 text-gray-600 hover:text-purple-600 hover:bg-purple-50 rounded-md transition cursor-pointer"
                                      title="Gestionar estado de autorización"
                                    >
                                      <Shield className="w-4 h-4" />
                                    </button>
                                  )}
                                </>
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
                  totalItems={filteredSolicitudes.length}
                  pageSize={COMPRA_PAGE_SIZE}
                  onPageChange={setCurrentPage}
                  itemLabel="solicitudes de mantenimiento"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VISTA 3: PLANTILLAS, CAMPOS Y TIPOS DE SOLICITUD                          */}
      {/* ========================================================================= */}
      {canViewPlantillas && activeTab === 'plantillas' && (
        <CompraTemplateConfig
          config={compraConfig}
          onSave={handleSaveCompraConfig}
          saving={savingCompraConfig}
          canPreviewPdf={canPreviewPdf}
          tiposSolicitud={tiposSolicitud}
          onTiposChange={(nuevosTipos) => {
            setTiposSolicitud(nuevosTipos);
            setCompraConfig((prev) => ({ ...prev, tiposSolicitud: nuevosTipos }));
          }}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: DETALLES DE LA SOLICITUD */}
      {/* ========================================================================= */}
      {showDetailModal && selectedSolicitud && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
            <div className="p-5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-primary">Detalle de Solicitud</span>
                <h3 className="text-xl font-bold text-gray-900">{selectedSolicitud.folio}</h3>
              </div>
              <button
                onClick={() => setShowDetailModal(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-sm">
              <div className="grid grid-cols-2 gap-4 pb-4 border-b border-gray-100">
                <div>
                  <span className="text-xs font-semibold text-gray-400 block">Fecha y Hora de Solicitud (SV):</span>
                  <span className="font-mono font-semibold text-gray-900 text-xs">
                    {formatSolicitudMantenimientoFechaHoraSV(selectedSolicitud).completa}
                  </span>
                </div>
                <div>
                  <span className="text-xs font-semibold text-gray-400 block">Estado Actual:</span>
                  <div className="mt-1">{renderEstadoBadge(selectedSolicitud.estado)}</div>
                </div>
                <div>
                  <span className="text-xs font-semibold text-gray-400 block">Seccional o Dependencia:</span>
                  <span className="font-bold text-gray-900">{selectedSolicitud.seccional_nombre}</span>
                </div>
                <div>
                  <span className="text-xs font-semibold text-gray-400 block">Solicitado por:</span>
                  <span className="font-bold text-gray-900">
                    {selectedSolicitud.solicitado_por}
                    {visibleFields.cargo && selectedSolicitud.cargo ? ` (${selectedSolicitud.cargo})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-xs font-semibold text-gray-400 block">Tipo de Solicitud:</span>
                  <span className="font-medium text-gray-900">{selectedSolicitud.tipo_solicitud}</span>
                </div>
                {visibleFields.urgencia && (
                  <div>
                    <span className="text-xs font-semibold text-gray-400 block">Prioridad:</span>
                    <span className="font-bold text-gray-900">{selectedSolicitud.prioridad}</span>
                  </div>
                )}
              </div>

              {visibleFields.vehiculo && selectedSolicitud.vehiculo_placa && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex items-center space-x-3">
                  <Truck className="w-6 h-6 text-blue-600 shrink-0" />
                  <div>
                    <span className="text-xs font-bold text-blue-900 block">Unidad Vehicular Asignada</span>
                    <span className="text-sm font-semibold text-blue-800">
                      Placa {selectedSolicitud.vehiculo_placa}{selectedSolicitud.vehiculo_descripcion ? ` — ${selectedSolicitud.vehiculo_descripcion}` : ''}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <span className="text-xs font-bold text-gray-800 uppercase tracking-wider block mb-1">
                  Descripción del Mantenimiento o Servicio:
                </span>
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 text-gray-800 leading-relaxed whitespace-pre-wrap">
                  {selectedSolicitud.descripcion}
                </div>
              </div>

              {(visibleFields.costo || visibleFields.proveedor) && (
                <div className="grid grid-cols-2 gap-4 pt-2">
                  {visibleFields.costo && (
                    <div>
                      <span className="text-xs font-semibold text-gray-400 block">Costo Estimado:</span>
                      <span className="text-lg font-bold text-green-700">
                        {selectedSolicitud.monto_estimado !== undefined && selectedSolicitud.monto_estimado !== null && Number(selectedSolicitud.monto_estimado) > 0
                          ? `$${Number(selectedSolicitud.monto_estimado).toFixed(2)} USD`
                          : 'Por cotizar'}
                      </span>
                    </div>
                  )}
                  {visibleFields.proveedor && (
                    <div>
                      <span className="text-xs font-semibold text-gray-400 block">Proveedor o Taller Sugerido:</span>
                      <span className="text-sm font-medium text-gray-800">
                        {selectedSolicitud.proveedor_sugerido || 'No especificado'}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Archivos / Cotizaciones Adjuntas */}
              {visibleFields.cotizaciones && selectedSolicitud.cotizaciones_archivos && selectedSolicitud.cotizaciones_archivos.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-800 flex items-center">
                      <Paperclip className="w-3.5 h-3.5 text-emerald-600 mr-1.5" />
                      Cotizaciones Adjuntas ({selectedSolicitud.cotizaciones_archivos.length}):
                    </span>
                    <span className="text-3xs text-gray-500">Documentos y fotografías respaldatorias</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedSolicitud.cotizaciones_archivos.map((archivo, aIdx) => (
                      <a
                        key={aIdx}
                        href={archivo.url}
                        target="_blank"
                        rel="noreferrer"
                        download={archivo.nombre}
                        className="flex items-center space-x-2.5 p-2 bg-white border border-gray-200 rounded-lg hover:border-emerald-400 hover:shadow-xs transition group"
                      >
                        {archivo.tipo?.startsWith('image/') ? (
                          <img 
                            src={archivo.url} 
                            alt={archivo.nombre} 
                            className="w-10 h-10 object-cover rounded border border-gray-200 shrink-0" 
                          />
                        ) : (
                          <div className="w-10 h-10 bg-red-50 text-red-600 rounded flex items-center justify-center border border-red-200 shrink-0">
                            <FileText className="w-5 h-5" />
                          </div>
                        )}
                        <div className="truncate flex-1 min-w-0 text-left">
                          <p className="text-xs font-semibold text-gray-800 truncate group-hover:text-emerald-700">
                            {archivo.nombre}
                          </p>
                          <span className="text-3xs text-gray-400 block">
                            {archivo.tipo?.startsWith('image/') ? 'Foto cotización' : 'Documento PDF'} • Clic para ver / descargar
                          </span>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-gray-400 group-hover:text-emerald-600 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {selectedSolicitud.motivo_rechazo && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-3">
                  <span className="text-xs font-bold text-red-900 block">Motivo de Rechazo:</span>
                  <span className="text-sm text-red-800 font-medium">
                    {selectedSolicitud.motivo_rechazo}
                  </span>
                </div>
              )}

              {(visibleFields.historialEstados || canViewProcessHistory) && (
                <SolicitudHistorialProcesos
                  solicitud={{
                    estado: selectedSolicitud.estado,
                    historial_estados: selectedSolicitud.historial_estados,
                    created_at: selectedSolicitud.created_at,
                    fecha_solicitud: selectedSolicitud.fecha_solicitud,
                    hora_solicitud: selectedSolicitud.hora_solicitud,
                    fecha_aprobacion: selectedSolicitud.fecha_aprobacion,
                    aprobado_por: selectedSolicitud.aprobado_por,
                    fecha_finalizacion: selectedSolicitud.fecha_finalizacion,
                    finalizado_por: selectedSolicitud.finalizado_por,
                    fecha_autorizacion: selectedSolicitud.fecha_autorizacion,
                    autorizado_por: selectedSolicitud.autorizado_por,
                    motivo_rechazo: selectedSolicitud.motivo_rechazo,
                    updated_at: selectedSolicitud.updated_at,
                    solicitante_nombre: selectedSolicitud.solicitado_por,
                    solicitante_email: selectedSolicitud.user_email,
                  }}
                />
              )}

              {selectedSolicitud.correos_notificados && (
                <div className="text-xs text-gray-500 pt-2 border-t border-gray-100">
                  <span className="font-semibold text-gray-700">Correos notificados:</span> {selectedSolicitud.correos_notificados}
                </div>
              )}
            </div>

            <div className="p-4 bg-gray-50 border-t border-gray-200 flex items-center justify-between">
              {canPreviewPdf ? (
                <button
                  onClick={() => {
                    setShowDetailModal(false);
                    handleTriggerPrint(selectedSolicitud);
                  }}
                  className="inline-flex items-center px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-semibold shadow-2xs cursor-pointer"
                >
                  <Printer className="w-4 h-4 mr-1.5 text-slate-600" />
                  Imprimir Documento
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                {isSolicitudFinalizadaOCancelada(selectedSolicitud.estado) ? (
                  canReactivate ? (
                    <button
                      type="button"
                      onClick={() => {
                        const target = selectedSolicitud;
                        setShowDetailModal(false);
                        openReactivacionForCompra(target, 'reactivate');
                      }}
                      className="inline-flex items-center px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-2xs cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4 mr-1.5" />
                      Reactivar Solicitud
                    </button>
                  ) : selectedSolicitud.reactivacion_solicitada ? (
                    <span className="inline-flex items-center px-3 py-2 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 text-xs font-semibold">
                      <Clock className="w-4 h-4 mr-1.5" />
                      Reactivación solicitada
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const target = selectedSolicitud;
                        setShowDetailModal(false);
                        openReactivacionForCompra(target, 'request');
                      }}
                      className="inline-flex items-center px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-2xs cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4 mr-1.5" />
                      Solicitar Reactivación
                    </button>
                  )
                ) : (
                  canApprove && (
                    <button
                      onClick={() => {
                        setNewStatus(selectedSolicitud.estado);
                        setMotivoRechazo(selectedSolicitud.motivo_rechazo || '');
                        setShowStatusModal(true);
                      }}
                      className="inline-flex items-center px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold shadow-2xs cursor-pointer"
                    >
                      <Shield className="w-4 h-4 mr-1.5" />
                      Cambiar Estado
                    </button>
                  )
                )}
                <button
                  onClick={() => setShowDetailModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: VISTA PREVIA E IMPRESIÓN OFICIAL PDF SEGÚN PLANTILLA Y BLOQUES    */}
      {/* ========================================================================= */}
      {canPreviewPdf && (showPrintModal || showPreviewPdfModal) && (
        <CompraPdfPreviewModal
          solicitud={selectedSolicitud || previewPdfSolicitud || {
            id: 999,
            folio: 'SC-2026-DEMO',
            seccional_id: 1,
            seccional_nombre: 'Santa Anita',
            solicitado_por: 'Carlos Hernández',
            cargo: 'Director Seccional',
            tipo_solicitud: 'Repuestos para Vehículo',
            es_para_vehiculo: true,
            vehiculo_id: 1,
            vehiculo_placa: 'CVS-014',
            vehiculo_descripcion: 'Toyota Land Cruiser HZJ78 (Ambulancia)',
            descripcion: 'Repuestos eq 231-145: Pastillas de frenos delanteros y traseros, kit de empaquetadura de bomba auxiliar de embrague y líquido DOT 4 para ambulancia institucional.',
            monto_estimado: 245.50,
            proveedor_sugerido: 'Repuestos Los Andes / Taller Central',
            prioridad: 'Urgente',
            lugar_fecha: 'San Salvador, 15 de agosto de 2026 (10:30 AM)',
            fecha_solicitud: getElSalvadorDateString(),
            hora_solicitud: '10:30 AM',
            estado: 'Pendiente',
            correo_enviado: true,
            correos_notificados: 'administracion@cruzverdesv.org',
            created_at: getElSalvadorIsoTimestamp()
          }}
          config={compraConfig}
          onClose={() => {
            setShowPrintModal(false);
            setShowPreviewPdfModal(false);
          }}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: ENVIAR NOTIFICACIÓN POR CORREO                                   */}
      {/* ========================================================================= */}
      {showEmailModal && selectedSolicitud && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden animate-in fade-in">
            <div className="p-5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Mail className="w-5 h-5 text-primary" />
                <h3 className="font-bold text-gray-900 text-base">
                  Enviar Notificación de Solicitud ({selectedSolicitud.folio})
                </h3>
              </div>
              <button
                onClick={() => setShowEmailModal(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSendEmail} className="p-6 space-y-4 text-sm">
              {emailForm.enviadoExitoso ? (
                <div className="text-center py-8">
                  <div className="w-12 h-12 rounded-full bg-green-100 text-green-600 flex items-center justify-center mx-auto mb-3">
                    <Check className="w-6 h-6" />
                  </div>
                  <h4 className="text-lg font-bold text-gray-900">¡Correo Enviado con Éxito!</h4>
                  <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                    Se ha remitido la notificación oficial de la solicitud a {emailForm.destinatario} y copias correspondientes.
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Remitente (De:):
                    </label>
                    <input
                      type="email"
                      required
                      value={emailForm.remitente}
                      onChange={(e) => setEmailForm({ ...emailForm, remitente: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Destinatario Principal (Para:):
                    </label>
                    <input
                      type="email"
                      required
                      value={emailForm.destinatario}
                      onChange={(e) => setEmailForm({ ...emailForm, destinatario: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary outline-none"
                    />
                    <span className="text-2xs text-gray-400">Dirección del Departamento Administrativo de Cruz Verde</span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      En Copia (CC:):
                    </label>
                    <input
                      type="text"
                      value={emailForm.cc}
                      onChange={(e) => setEmailForm({ ...emailForm, cc: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary outline-none"
                      placeholder="presidencia@cruzverdesv.org, director@cruzverdesv.org"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Asunto:
                    </label>
                    <input
                      type="text"
                      required
                      value={emailForm.asunto}
                      onChange={(e) => setEmailForm({ ...emailForm, asunto: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary outline-none font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Cuerpo del Mensaje:
                    </label>
                    <textarea
                      rows={6}
                      value={emailForm.mensaje}
                      onChange={(e) => setEmailForm({ ...emailForm, mensaje: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary outline-none font-mono text-gray-800"
                    />
                  </div>

                  {/* Documento PDF adjunto y aviso No-Reply */}
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between text-xs text-red-900">
                    <div className="flex items-center space-x-2">
                      <span className="bg-red-600 text-white text-3xs font-extrabold px-1.5 py-0.5 rounded">PDF</span>
                      <div>
                        <span className="font-bold">Solicitud_Mantenimiento_{selectedSolicitud.folio}.pdf</span>
                        <span className="block text-3xs text-gray-500">Documento oficial membretado con trazabilidad</span>
                      </div>
                    </div>
                    <span className="text-3xs text-red-700 bg-red-100 px-2 py-0.5 rounded font-bold">Adjunto Oficial</span>
                  </div>

                  <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center space-x-2 text-2xs text-amber-900">
                    <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                    <span><strong>Remitente Oficial No-Reply:</strong> Se despachará desde <code>no-reply@cruzverdesv.org</code> con plantilla oficial y membrete para proteger la cuenta institucional.</span>
                  </div>

                  <div className="flex items-center justify-end space-x-2 pt-2 border-t border-gray-200">
                    <button
                      type="button"
                      onClick={() => setShowEmailModal(false)}
                      className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs font-medium hover:bg-gray-50"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={emailForm.enviando}
                      className="inline-flex items-center px-5 py-2 rounded-lg bg-primary hover:bg-blue-900 text-white text-xs font-bold shadow-xs transition disabled:opacity-50"
                    >
                      {emailForm.enviando ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                          Enviando...
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5 mr-1.5" />
                          Enviar Notificación
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: CAMBIAR ESTADO DE AUTORIZACIÓN (SOLO ADMIN / AUTORIZADOS)         */}
      {/* ========================================================================= */}
      {showStatusModal && selectedSolicitud && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden animate-in fade-in">
            <div className="p-5 bg-purple-50 border-b border-purple-100 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Shield className="w-5 h-5 text-purple-700" />
                <h3 className="font-bold text-gray-900 text-base">
                  Gestionar Autorización
                </h3>
              </div>
              <button
                onClick={() => setShowStatusModal(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-sm max-h-[80vh] overflow-y-auto">
              <div>
                <span className="text-xs font-bold text-gray-500 uppercase block">Solicitud de Mantenimiento:</span>
                <span className="font-bold text-gray-900">{selectedSolicitud.folio} — Seccional {selectedSolicitud.seccional_nombre}</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Nuevo Estado de la Solicitud:
                </label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as any)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary outline-none bg-white font-medium"
                >
                  <option value="Pendiente">Pendiente de Revisión</option>
                  <option value="Aprobada">Aprobada (Autorizada)</option>
                  <option value="En Proceso de Compra">En Proceso de Mantenimiento / Taller</option>
                  <option value="Rechazada">Rechazada</option>
                  <option value="Finalizada">Finalizada (Mantenimiento completado)</option>
                  <option value="Cancelada">Cancelada (Anulada)</option>
                </select>
              </div>

              {newStatus === 'Rechazada' && (
                <div>
                  <label className="block text-xs font-semibold text-red-700 mb-1">
                    Motivo de Rechazo:
                  </label>
                  <textarea
                    rows={3}
                    value={motivoRechazo}
                    onChange={(e) => setMotivoRechazo(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-red-300 rounded-lg focus:ring-2 focus:ring-red-500 outline-none"
                    placeholder="Explique el motivo por el cual no procede la solicitud..."
                  />
                </div>
              )}

              {(newStatus === 'Aprobada' || newStatus === 'Finalizada') && (
                <div className="p-3 bg-green-50 border border-green-200 rounded-xl text-xs text-green-800">
                  <p className="font-semibold">
                    {newStatus === 'Finalizada'
                      ? 'Se registrará fecha, hora y responsable de finalización:'
                      : 'Se registrará fecha, hora y responsable de aprobación:'}
                  </p>
                  <p className="mt-0.5">{userName || user?.email || 'Administrador'}</p>
                </div>
              )}

              <SolicitudHistorialProcesos
                compact
                solicitud={{
                  estado: selectedSolicitud.estado,
                  historial_estados: selectedSolicitud.historial_estados,
                  created_at: selectedSolicitud.created_at,
                  fecha_solicitud: selectedSolicitud.fecha_solicitud,
                  hora_solicitud: selectedSolicitud.hora_solicitud,
                  fecha_aprobacion: selectedSolicitud.fecha_aprobacion,
                  aprobado_por: selectedSolicitud.aprobado_por,
                  fecha_finalizacion: selectedSolicitud.fecha_finalizacion,
                  finalizado_por: selectedSolicitud.finalizado_por,
                  fecha_autorizacion: selectedSolicitud.fecha_autorizacion,
                  autorizado_por: selectedSolicitud.autorizado_por,
                  motivo_rechazo: selectedSolicitud.motivo_rechazo,
                  updated_at: selectedSolicitud.updated_at,
                  solicitante_nombre: selectedSolicitud.solicitado_por,
                  solicitante_email: selectedSolicitud.user_email,
                }}
              />

              <div className="flex items-center justify-end space-x-2 pt-3 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setShowStatusModal(false)}
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs font-medium hover:bg-gray-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={handleUpdateStatus}
                  className="inline-flex items-center px-5 py-2 rounded-lg bg-primary hover:bg-blue-900 text-white text-xs font-bold shadow-xs transition disabled:opacity-50"
                >
                  {updatingStatus ? 'Guardando...' : 'Confirmar Estado'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE BLOQUEO POR SOLICITUD EN PROCESO */}
      {activeQuota && (
        <SolicitudEnProcesoModal
          open={showActiveLockModal}
          tipo="compra"
          seccionalNombre={selectedFormSeccional?.nombre || userSeccionalNombre || 'Seccional'}
          quota={activeQuota}
          canViewHistorial={canViewHistorial}
          onGoToHistorial={() => setActiveTab('lista')}
          onClose={() => setShowActiveLockModal(false)}
        />
      )}

      <SolicitudReactivacionModal
        open={Boolean(reactivacionModal)}
        mode={reactivacionModal?.mode || 'request'}
        target={reactivacionModal?.target || null}
        actor={{
          id: user?.id || null,
          nombre: userName || user?.email || 'Usuario',
          email: user?.email || null,
        }}
        onClose={() => setReactivacionModal(null)}
        onSuccess={async (msg) => {
          showBanner('success', msg);
          await fetchData();
        }}
      />

    </div>
  );
}
