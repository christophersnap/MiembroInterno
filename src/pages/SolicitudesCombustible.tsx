import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Fuel, Plus, List, Settings, Search, CheckCircle2, Clock, 
  AlertCircle, Printer, Mail, Eye, Shield, Copy, Check, Filter, X,
  ChevronLeft, CheckCheck, Lock, RotateCcw
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { logActivity } from '../lib/logger';
import { useAuth } from '../contexts/AuthContext';
import { 
  SolicitudCombustible, 
  CombustibleConfig, 
  DEFAULT_COMBUSTIBLE_CONFIG,
  parseCombustibleConfigFromMap,
  serializeCombustibleConfigToEntries,
  resolveCombustibleLogoUrl,
} from '../types/combustible';
import { isSolicitudRealizadaPorUsuario } from '../utils/solicitudFilter';
import { useSolicitudReadTracker } from '../utils/solicitudReadTracker';
import CombustibleForm from '../components/combustible/CombustibleForm';
import CombustibleEmailModal from '../components/combustible/CombustibleEmailModal';
import CombustiblePdfModal from '../components/combustible/CombustiblePdfModal';
import CombustibleTemplateConfig from '../components/combustible/CombustibleTemplateConfig';
import PaginationBar from '../components/common/PaginationBar';
import { sendEmailNotification, getApiUrl } from '../lib/api';
import { generarHtmlCorreoCombustible } from '../lib/emailNotification';
import {
  getElSalvadorDateTime,
  formatFechaSV,
  formatFechaHoraSV,
  getElSalvadorIsoTimestamp,
} from '../utils/dateUtils';
import { getOfficialSolicitudPdfUrl } from '../utils/appUrl';
import SolicitudEnProcesoModal from '../components/solicitudes/SolicitudEnProcesoModal';
import {
  SolicitudQuotaResult,
  evaluateSolicitudQuota,
  fetchActiveSolicitudesForSeccional,
  isSolicitudFinalizada,
} from '../utils/solicitudLimite';
import {
  buildStatusTransitionPayloads,
  createInitialHistorialEntry,
  isMissingAuditColumnError,
} from '../utils/solicitudHistorial';
import SolicitudHistorialProcesos from '../components/solicitudes/SolicitudHistorialProcesos';
import { fetchSeccionalesSafe, formatDirectorSeccional } from '../utils/seccionales';
import {
  isSolicitudCanceladaEstado,
  isSolicitudFinalizadaEstado,
  isSolicitudFinalizadaOCancelada,
} from '../utils/solicitudReactivacion';
import SolicitudReactivacionModal, {
  SolicitudReactivacionTarget,
} from '../components/solicitudes/SolicitudReactivacionModal';

export default function SolicitudesCombustible() {
  const navigate = useNavigate();
  const { user, userName, role, directorSeccionalId, userSeccionalId, userSeccionalNombre, permissions, getModuleScope, getModuleSeccionalIds, getCreateSolicitudScope, getCreateSolicitudSeccionalId, getExtraSolicitudesEnProceso } = useAuth();
  const { isUnread, markAsRead, markManyAsRead } = useSolicitudReadTracker(user?.id);
  const isAdmin = role === 'admin';
  const effectiveSeccionalId = directorSeccionalId || userSeccionalId;
  const combustibleScope = getModuleScope('solicitudes_combustible');
  const allowedSeccionalIds = getModuleSeccionalIds('solicitudes_combustible');
  const combustibleCreateScope = getCreateSolicitudScope('solicitudes_combustible');
  const combustibleCreateSeccionalId = getCreateSolicitudSeccionalId('solicitudes_combustible');
  const extraCombustibleAllowed = getExtraSolicitudesEnProceso('solicitudes_combustible');
  const canSelectAnySeccionalOnCreate = isAdmin || combustibleCreateScope === 'global';
  const canCreateCombustible = isAdmin || (permissions.crear_solicitudes_combustible ?? true);
  const hasNivelNacional = isAdmin || combustibleScope === 'global';
  const isSeccionalOnly = combustibleScope === 'seccional';
  const canApprove = isAdmin || permissions.edit_solicitudes_combustible === true || permissions.aprobar_solicitudes_combustible === true;
  const canReactivate = isAdmin || role === 'superadmin' || Boolean(permissions.reactivar_solicitudes);
  const canViewProcessHistory = canApprove || Boolean(permissions.ver_historial_procesos_solicitudes);
  const canViewHistorial = isAdmin || Boolean(permissions.view_combustible_historial);
  const canViewPlantillas = isAdmin || Boolean(permissions.view_combustible_plantillas);
  const canPreviewPdf = isAdmin || (permissions.ver_previsualizacion_pdf ?? true);
  const [reactivacionModal, setReactivacionModal] = useState<{
    mode: 'request' | 'reactivate';
    target: SolicitudReactivacionTarget;
  } | null>(null);
  const [reactivacionNotice, setReactivacionNotice] = useState<string | null>(null);

  const openReactivacionForCombustible = (sol: SolicitudCombustible, mode: 'request' | 'reactivate') => {
    markAsRead('combustible', sol.id);
    setReactivacionModal({
      mode,
      target: {
        tipo: 'combustible',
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
  const [solicitudes, setSolicitudes] = useState<SolicitudCombustible[]>([]);
  const [seccionales, setSeccionales] = useState<{
    id: number;
    nombre: string;
    director?: string;
    director_carnet?: string;
    subdirector?: string;
    subdirector_carnet?: string;
    correo?: string;
  }[]>([]);

  const matchesCombustibleScope = (sol: SolicitudCombustible, seccsList: { id: number; nombre: string }[] = seccionales) => {
    if (combustibleScope === 'global') return true;
    if (combustibleScope === 'seccional') {
      const targetIds = allowedSeccionalIds.length > 0
        ? allowedSeccionalIds
        : (effectiveSeccionalId ? [Number(effectiveSeccionalId)] : []);

      if (targetIds.length > 0) {
        if (sol.seccional_id && targetIds.includes(Number(sol.seccional_id))) return true;
        const allowedNames = seccsList
          .filter(s => targetIds.includes(s.id))
          .map(s => s.nombre.toLowerCase());
        if (sol.seccional_nombre && allowedNames.some(n => sol.seccional_nombre.toLowerCase().includes(n))) {
          return true;
        }
        return false;
      }
      if (userSeccionalNombre) {
        return (sol.seccional_nombre || '').toLowerCase().includes(userSeccionalNombre.toLowerCase());
      }
      return isSolicitudRealizadaPorUsuario(sol, user, userName);
    }
    return isSolicitudRealizadaPorUsuario(sol, user, userName);
  };
  const [config, setConfig] = useState<CombustibleConfig>(DEFAULT_COMBUSTIBLE_CONFIG);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [dbTableMissing, setDbTableMissing] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Navegación de pestañas
  const [activeTab, setActiveTab] = useState<'formulario' | 'historial' | 'plantillas'>(
    canCreateCombustible ? 'formulario' : (canViewHistorial ? 'historial' : 'formulario')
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

  useEffect(() => {
    if (activeTab === 'formulario' && !canCreateCombustible && canViewHistorial) {
      setActiveTab('historial');
    } else if (activeTab === 'historial' && !canViewHistorial) {
      setActiveTab('formulario');
    } else if (activeTab === 'plantillas' && !canViewPlantillas) {
      setActiveTab(canCreateCombustible ? 'formulario' : (canViewHistorial ? 'historial' : 'formulario'));
    }
  }, [activeTab, canCreateCombustible, canViewHistorial, canViewPlantillas]);

  // Filtros de búsqueda
  const [searchTerm, setSearchTerm] = useState('');
  const [filterEstado, setFilterEstado] = useState('Activas');
  const [filterSeccional, setFilterSeccional] = useState('Todas');

  // Modales
  const [selectedSolicitud, setSelectedSolicitud] = useState<SolicitudCombustible | null>(null);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [newStatus, setNewStatus] = useState<SolicitudCombustible['estado']>('Aprobada');
  const [motivoRechazo, setMotivoRechazo] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Modal de confirmación inmediata tras enviar solicitud
  const [showCelebrationModal, setShowCelebrationModal] = useState(false);
  const [lastSubmittedSolicitud, setLastSubmittedSolicitud] = useState<SolicitudCombustible | null>(null);

  // Script SQL para copiar en caso de que falte la tabla
  const sqlScript = `-- Ejecutar en el SQL Editor de Supabase:
CREATE TABLE IF NOT EXISTS public.solicitudes_combustible (
  id BIGSERIAL PRIMARY KEY,
  folio TEXT NOT NULL UNIQUE,
  seccional_id INTEGER REFERENCES public.seccionales(id) ON DELETE SET NULL,
  seccional_nombre TEXT NOT NULL,
  director_nombre TEXT NOT NULL,
  correo_electronico TEXT NOT NULL,
  actividad TEXT NOT NULL,
  entrego_liquidacion_anterior BOOLEAN NOT NULL DEFAULT FALSE,
  motivo_no_liquidacion TEXT,
  nombre_solicitante TEXT NOT NULL,
  telefono_solicitante TEXT NOT NULL,
  observaciones TEXT,
  fecha_solicitud DATE DEFAULT CURRENT_DATE,
  hora_solicitud TEXT,
  fecha_envio_completa TEXT,
  estado TEXT NOT NULL DEFAULT 'Pendiente',
  autorizado_por TEXT,
  fecha_autorizacion TIMESTAMPTZ,
  motivo_rechazo TEXT,
  correo_enviado BOOLEAN DEFAULT FALSE,
  correos_notificados TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.solicitudes_combustible ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Permitir todo solicitudes_combustible" ON public.solicitudes_combustible FOR ALL USING (true) WITH CHECK (true);
NOTIFY pgrst, 'reload schema';`;

  const copySqlToClipboard = () => {
    navigator.clipboard.writeText(sqlScript);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 3000);
  };

  // 1. Cargar datos iniciales
  const fetchData = async () => {
    setLoading(true);
    try {
      // A. Cargar Seccionales visibles con autoridades y carnets
      const { data: secData, error: secErr } = await fetchSeccionalesSafe<any>({
        columns: 'id, nombre, director, director_carnet, subdirector, subdirector_carnet, correo, oculta',
        fallbackColumns: 'id, nombre, director, subdirector, correo',
      });

      let loadedSeccs: {
        id: number;
        nombre: string;
        director?: string;
        director_carnet?: string;
        subdirector?: string;
        subdirector_carnet?: string;
        correo?: string;
      }[] = [];
      if (!secErr && secData && secData.length > 0) {
        loadedSeccs = secData.map((s: any) => ({
          id: s.id,
          nombre: s.nombre,
          director: s.director && s.director !== 'N/A' ? s.director : undefined,
          director_carnet: s.director_carnet || undefined,
          subdirector: s.subdirector && s.subdirector !== 'N/A' ? s.subdirector : undefined,
          subdirector_carnet: s.subdirector_carnet || undefined,
          correo: s.correo || undefined
        }));
      } else {
        loadedSeccs = [
          { id: 1, nombre: 'Aguilares', director: 'JOSUE ARMANDO RAMOS URRUTIA', correo: 'aguilares@cruzverdesv.org' },
          { id: 2, nombre: 'Santa Anita', director: 'Lic. Roberto Gómez', correo: 'santaanita@cruzverdesv.org' },
          { id: 3, nombre: 'Santa Tecla', director: 'Juan Carlos Perez', correo: 'santatecla@cruzverdesv.org' },
          { id: 4, nombre: 'San Salvador', director: 'Carlos Ramirez', correo: 'sansalvador@cruzverdesv.org' },
          { id: 5, nombre: 'Soyapango', director: 'Luis Gomez', correo: 'soyapango@cruzverdesv.org' },
          { id: 6, nombre: 'Apopa', director: 'Marcos Rivera', correo: 'apopa@cruzverdesv.org' }
        ];
      }
      setSeccionales(loadedSeccs);

      // B. Cargar Configuración de Combustible
      let storedLocalConfig: Partial<CombustibleConfig> = {};
      try {
        const rawLocal = localStorage.getItem('cruz_verde_combustible_config');
        if (rawLocal) storedLocalConfig = JSON.parse(rawLocal);
      } catch (e) {}

      const confMap: Record<string, string> = {};

      // 1. Intentar cargar desde el backend SQLite
      try {
        const apiRes = await fetch(getApiUrl('/api/configuracion'));
        if (apiRes.ok) {
          const apiJson = await apiRes.json();
          Object.entries(apiJson).forEach(([k, v]) => {
            if (k.startsWith('combustible_') || k === 'email_template_logo') {
              confMap[k] = String(v);
            }
          });
        }
      } catch (e) {}

      // 2. Intentar cargar desde Supabase
      try {
        const { data: confData } = await supabase
          .from('configuracion')
          .select('*')
          .or('clave.like.combustible_%,clave.eq.email_template_logo');

        if (confData && confData.length > 0) {
          confData.forEach(c => {
            if (c.clave && c.valor !== null && c.valor !== undefined) {
              confMap[c.clave] = String(c.valor);
            }
          });
        }
      } catch (e) {}

      if (Object.keys(confMap).length > 0 || Object.keys(storedLocalConfig).length > 0) {
        setConfig(prev => parseCombustibleConfigFromMap(confMap, storedLocalConfig, prev));
      }

      // C. Cargar Solicitudes de Combustible
      let query = supabase
        .from('solicitudes_combustible')
        .select('*')
        .order('created_at', { ascending: false });

      if (combustibleScope === 'seccional' && allowedSeccionalIds.length <= 1 && userSeccionalNombre && !effectiveSeccionalId) {
        query = query.ilike('seccional_nombre', `%${userSeccionalNombre}%`);
      }

      const { data: solData, error: solErr } = await query;

      if (solErr) {
        console.warn('Tabla solicitudes_combustible aún no existe en Supabase, usando almacenamiento local:', solErr);
        setDbTableMissing(true);

        const localData = sessionStorage.getItem('cruz_verde_solicitudes_combustible');
        if (localData) {
          try {
            setSolicitudes(JSON.parse(localData));
          } catch (e) {
            setSolicitudes([]);
          }
        } else {
          setSolicitudes([]);
        }
      } else {
        let list = solData || [];
        list = list.filter((s) => matchesCombustibleScope(s, loadedSeccs));
        setSolicitudes(list);
        setDbTableMissing(false);
      }

    } catch (err) {
      console.error('Error cargando combustible:', err);
    } finally {
      setLoading(false);
    }
  };

  const allowedSecKey = allowedSeccionalIds.join(',');
  useEffect(() => {
    fetchData();
  }, [isAdmin, combustibleScope, allowedSecKey, effectiveSeccionalId, userSeccionalNombre, user?.email, user?.id, userName]);

  // Verificar si la seccional seleccionada ya tiene solicitud en proceso al entrar al formulario
  useEffect(() => {
    if (activeTab !== 'formulario' || !canCreateCombustible) {
      setShowActiveLockModal(false);
      return;
    }

    const lockedId = !canSelectAnySeccionalOnCreate
      ? (combustibleCreateSeccionalId || effectiveSeccionalId)
      : effectiveSeccionalId;
    const lockedObj = lockedId ? seccionales.find((s) => Number(s.id) === Number(lockedId)) : null;

    const targetId = selectedFormSeccional?.id ?? (!canSelectAnySeccionalOnCreate ? (lockedId ? Number(lockedId) : null) : null);
    const targetNombre =
      (selectedFormSeccional?.nombre || '').trim() ||
      (!canSelectAnySeccionalOnCreate ? (lockedObj?.nombre || userSeccionalNombre || '').trim() : '');

    if (!targetId && !targetNombre) {
      setActiveQuota(null);
      setShowActiveLockModal(false);
      return;
    }

    let cancelled = false;
    (async () => {
      const activeItems = await fetchActiveSolicitudesForSeccional(
        'combustible',
        targetId,
        targetNombre,
        solicitudes
      );
      if (cancelled) return;
      const result = evaluateSolicitudQuota(activeItems, extraCombustibleAllowed);
      setActiveQuota(result);
      setShowActiveLockModal(result.blocked);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    canCreateCombustible,
    canSelectAnySeccionalOnCreate,
    combustibleCreateSeccionalId,
    effectiveSeccionalId,
    userSeccionalNombre,
    seccionales,
    selectedFormSeccional,
    extraCombustibleAllowed,
    solicitudes,
  ]);

  // 2. Manejar envío de formulario
  const handleSubmitForm = async (formData: Omit<SolicitudCombustible, 'id' | 'folio' | 'estado' | 'created_at'>) => {
    setSubmitting(true);
    setActionError(null);
    try {
      // Verificación estricta de solicitudes en proceso antes de registrar
      const activeItems = await fetchActiveSolicitudesForSeccional(
        'combustible',
        formData.seccional_id ?? null,
        formData.seccional_nombre,
        solicitudes
      );
      const quotaCheck = evaluateSolicitudQuota(activeItems, extraCombustibleAllowed);
      setActiveQuota(quotaCheck);
      if (quotaCheck.blocked) {
        setShowActiveLockModal(true);
        setSubmitting(false);
        return;
      }

      const svTime = getElSalvadorDateTime();
      const randomNum = Math.floor(1000 + Math.random() * 9000);
      const folioGenerado = `COMB-${svTime.year}-${randomNum}`;
      const horaStr = svTime.hora12;
      const fechaStr = svTime.fechaISO; // Formato YYYY-MM-DD según día en El Salvador
      const fechaCompletaStr = `${svTime.fechaSV} · ${svTime.hora12}`;

      // Determinar destinatarios efectivos respetando la configuración guardada
      let activeCorreoDestino = config.correoDestino;
      let activeCorreoCc = config.correoCcDefault;
      let activeEnviarCopia = config.enviarCopiaSolicitante;
      try {
        const stored = localStorage.getItem('cruz_verde_combustible_config');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed.correoDestino && parsed.correoDestino.trim()) activeCorreoDestino = parsed.correoDestino.trim();
          if (parsed.correoCcDefault !== undefined) activeCorreoCc = parsed.correoCcDefault;
          if (parsed.enviarCopiaSolicitante !== undefined) activeEnviarCopia = parsed.enviarCopiaSolicitante;
        }
      } catch (e) {}

      const correosArr: string[] = [];
      if (activeCorreoDestino && activeCorreoDestino.trim()) {
        correosArr.push(...activeCorreoDestino.split(',').map(c => c.trim()).filter(Boolean));
      }
      if (activeCorreoCc && activeCorreoCc.trim()) {
        correosArr.push(...activeCorreoCc.split(',').map(c => c.trim()).filter(Boolean));
      }
      if (activeEnviarCopia) {
        if (formData.correo_electronico && formData.correo_electronico.trim()) {
          correosArr.push(formData.correo_electronico.trim());
        }
        if (user?.email && !correosArr.includes(user.email.trim())) {
          correosArr.push(user.email.trim());
        }
      }
      const correosUnicos = Array.from(new Set(correosArr.filter(Boolean)));

      const payload: Record<string, any> = {
        ...formData,
        folio: folioGenerado,
        fecha_solicitud: fechaStr,
        hora_solicitud: horaStr,
        fecha_envio_completa: fechaCompletaStr,
        estado: 'Pendiente' as const,
        correo_enviado: true,
        correos_notificados: correosUnicos.join(', '),
        created_at: svTime.isoTimestamp,
        updated_at: svTime.isoTimestamp,
        historial_estados: createInitialHistorialEntry({
          usuarioNombre: formData.nombre_solicitante.trim() || userName || 'Solicitante',
          usuarioEmail: formData.correo_electronico.trim() || user?.email || null,
          usuarioId: user?.id || null,
          fechaIso: svTime.isoTimestamp,
        }),
      };

      let newRecord: SolicitudCombustible;

      if (dbTableMissing) {
        newRecord = {
          id: Date.now(),
          ...(payload as any),
        };
        const updatedList = [newRecord, ...solicitudes];
        setSolicitudes(updatedList);
        sessionStorage.setItem('cruz_verde_solicitudes_combustible', JSON.stringify(updatedList));
      } else {
        let insertRes = await supabase
          .from('solicitudes_combustible')
          .insert([payload])
          .select()
          .single();

        // Si alguna columna opcional aún no existe en Supabase (antes de migraciones 58/63/70), reintentar con columnas base
        if (insertRes.error && /column .* does not exist|schema cache/i.test(insertRes.error.message || '')) {
          const {
            vehiculo_marca: _vm,
            vehiculo_modelo: _vmo,
            vehiculo_placa: _vp,
            tipo_combustible: _tc,
            galones_solicitados: _gs,
            cantidad_dinero: _cd,
            historial_estados: _he,
            director_carnet: _dc,
            subdirector_nombre: _sn,
            subdirector_carnet: _sc,
            ...basePayload
          } = payload;
          insertRes = await supabase
            .from('solicitudes_combustible')
            .insert([basePayload])
            .select()
            .single();
        }

        if (insertRes.error) {
          console.warn('Error insertando en Supabase, guardando localmente:', insertRes.error);
          setDbTableMissing(true);
          newRecord = {
            id: Date.now(),
            ...(payload as any),
          };
          const updatedList = [newRecord, ...solicitudes];
          setSolicitudes(updatedList);
          sessionStorage.setItem('cruz_verde_solicitudes_combustible', JSON.stringify(updatedList));
        } else {
          newRecord = {
            ...insertRes.data,
            vehiculo_marca: insertRes.data.vehiculo_marca ?? formData.vehiculo_marca,
            vehiculo_placa: insertRes.data.vehiculo_placa ?? formData.vehiculo_placa,
            tipo_combustible: insertRes.data.tipo_combustible ?? formData.tipo_combustible,
            galones_solicitados: insertRes.data.galones_solicitados ?? formData.galones_solicitados,
            cantidad_dinero: insertRes.data.cantidad_dinero ?? formData.cantidad_dinero,
          };
          await fetchData();
        }
      }

      await logActivity('Registró solicitud de combustible', 'SolicitudCombustible', folioGenerado, {
        seccional: formData.seccional_nombre,
        solicitante: formData.nombre_solicitante,
        actividad: formData.actividad,
        hora_sv: horaStr,
        fecha_sv: fechaStr
      });

      // Enviar notificación automática por correo SMTP
      try {
        const asuntoGenerado = (config.asuntoPlantilla || 'Solicitud de Combustible: {folio} - {seccional}')
          .replace('{folio}', folioGenerado)
          .replace('[FOLIO]', folioGenerado)
          .replace('{seccional}', formData.seccional_nombre)
          .replace('[SECCIONAL]', formData.seccional_nombre)
          .replace('{fecha}', svTime.fechaSV)
          .replace('[FECHA]', svTime.fechaSV)
          .replace('[SOLICITANTE]', formData.nombre_solicitante);

        const resolvedLogoUrl = resolveCombustibleLogoUrl(config);
        const vehiculoDisplay = [formData.vehiculo_marca, formData.vehiculo_modelo].filter(Boolean).join(' ').trim();

        const htmlEmail = generarHtmlCorreoCombustible(
          {
            remitenteNombre: 'Cruz Verde Salvadoreña (No Responder)',
            remitenteCorreo: 'notificaciones@cruzverdesv.org',
            destinatarioCorreo: correosUnicos.join(', '),
            destinatarioNombre: formData.nombre_solicitante,
            asunto: asuntoGenerado,
            seccionalNombre: formData.seccional_nombre,
            numeroSolicitud: folioGenerado,
          },
          {
            codigoSolicitud: folioGenerado,
            folio: folioGenerado,
            seccional: formData.seccional_nombre,
            seccionalNombre: formData.seccional_nombre,
            director: formData.director_nombre,
            subdirector: formData.subdirector_nombre || undefined,
            solicitante: formData.nombre_solicitante,
            telefonoSolicitante: formData.telefono_solicitante,
            correoSolicitante: formData.correo_electronico,
            actividad: formData.actividad,
            entregoLiquidacionAnterior: !!formData.entrego_liquidacion_anterior,
            motivoNoLiquidacion: formData.motivo_no_liquidacion,
            observaciones: formData.observaciones,
            vehiculo: vehiculoDisplay || undefined,
            placa: formData.vehiculo_placa || undefined,
            tipoCombustible: formData.tipo_combustible || undefined,
            galonesSolicitados: formData.galones_solicitados,
            cantidadDinero: formData.cantidad_dinero,
            fecha: svTime.fechaSV,
            fechaEnvio: fechaCompletaStr,
            nombreArchivoPdf: `Solicitud_Combustible_${folioGenerado}.pdf`,
            pdfUrl: getOfficialSolicitudPdfUrl('combustible', folioGenerado),
            logoUrl: resolvedLogoUrl || undefined,
            subtituloSecundario: config.pdfSubtituloSecundario || 'Documento Oficial Administrativo',
            mostrarVehiculo: config.mostrarVehiculo,
            mostrarPlaca: config.mostrarPlaca,
            mostrarGalones: config.mostrarGalones,
            mostrarTipoGasolina: config.mostrarTipoGasolina,
            mostrarCantidadDinero: config.mostrarCantidadDinero,
          },
          {
            ...(resolvedLogoUrl ? { logoUrl: resolvedLogoUrl, mostrarLogo: true } : {}),
            ...(config.correoContactoTelefono?.trim()
              ? { telefonoContacto: config.correoContactoTelefono.trim() }
              : {}),
          }
        );

        await sendEmailNotification({
          destinatario: correosUnicos.join(', '),
          asunto: asuntoGenerado,
          cuerpoHtml: htmlEmail,
          tipo: 'solicitud_combustible',
          remitente: 'Cruz Verde Salvadoreña (No Responder) <notificaciones@cruzverdesv.org>'
        });
        console.log('[COMBUSTIBLE] Notificación por correo enviada a:', correosUnicos.join(', '));
      } catch (mailErr) {
        console.warn('[COMBUSTIBLE] Aviso al despachar correo automático:', mailErr);
      }

      setLastSubmittedSolicitud(newRecord);
      setShowCelebrationModal(true);
      window.dispatchEvent(new Event('solicitudes_updated'));

    } catch (err: any) {
      console.error('Error guardando solicitud de combustible:', err);
      setActionError(`Error al guardar solicitud: ${err.message || 'Error desconocido'}`);
    } finally {
      setSubmitting(false);
    }
  };

  // 3. Guardar configuración de plantillas
  const handleSaveConfig = async (newConfig: CombustibleConfig) => {
    setSavingConfig(true);
    try {
      setConfig(newConfig);
      try {
        localStorage.setItem('cruz_verde_combustible_config', JSON.stringify(newConfig));
      } catch (storageErr) {
        console.warn('localStorage quota excedida para combustible_config, omitiendo guardado local:', storageErr);
      }

      const entries = serializeCombustibleConfigToEntries(newConfig);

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
            .upsert({ clave: item.clave, valor: item.valor }, { onConflict: 'clave' });
        }
      } catch (errSupabase) {
        console.warn('Error sincronizando con Supabase configuracion:', errSupabase);
      }

      await logActivity('Actualizó plantilla y configuración de combustible', 'Configuracion', 'Combustible', {});

    } catch (err: any) {
      console.warn('Aviso guardando configuración de combustible:', err);
    } finally {
      setSavingConfig(false);
    }
  };

  // 4. Cambiar estado de solicitud
  const handleUpdateStatus = async () => {
    if (!selectedSolicitud) return;
    if (isSolicitudFinalizadaOCancelada(selectedSolicitud.estado)) {
      setShowStatusModal(false);
      openReactivacionForCombustible(selectedSolicitud, canReactivate ? 'reactivate' : 'request');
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
          fecha_envio_completa: selectedSolicitud.fecha_envio_completa,
          fecha_aprobacion: selectedSolicitud.fecha_aprobacion,
          aprobado_por: selectedSolicitud.aprobado_por,
          fecha_finalizacion: selectedSolicitud.fecha_finalizacion,
          finalizado_por: selectedSolicitud.finalizado_por,
          fecha_autorizacion: selectedSolicitud.fecha_autorizacion,
          autorizado_por: selectedSolicitud.autorizado_por,
          motivo_rechazo: selectedSolicitud.motivo_rechazo,
          solicitante_nombre: selectedSolicitud.nombre_solicitante,
          solicitante_email: selectedSolicitud.correo_electronico,
        },
        newStatus,
        actor: {
          id: user?.id || null,
          nombre: userName || user?.email || 'Administración Central',
          email: user?.email || null,
        },
        motivoRechazo,
      });

      if (dbTableMissing) {
        const updated = solicitudes.map(s => s.id === selectedSolicitud.id ? { ...s, ...fullPayload } : s);
        setSolicitudes(updated);
        sessionStorage.setItem('cruz_verde_solicitudes_combustible', JSON.stringify(updated));
      } else {
        let { error: updErr } = await supabase
          .from('solicitudes_combustible')
          .update(fullPayload)
          .eq('id', selectedSolicitud.id);

        if (updErr && isMissingAuditColumnError(updErr)) {
          const retry = await supabase
            .from('solicitudes_combustible')
            .update(legacyPayload)
            .eq('id', selectedSolicitud.id);
          updErr = retry.error;
        }

        if (updErr) throw updErr;
        await fetchData();
      }

      await logActivity(`Cambió estado a ${newStatus}`, 'SolicitudCombustible', selectedSolicitud.folio, { estado: newStatus });
      window.dispatchEvent(new Event('solicitudes_updated'));
      setShowStatusModal(false);

    } catch (err: any) {
      setActionError(`Error al actualizar estado: ${err.message}`);
    } finally {
      setUpdatingStatus(false);
    }
  };

  // Filtrado de solicitudes
  const filteredSolicitudes = solicitudes.filter(sol => {
    if (!matchesCombustibleScope(sol)) {
      return false;
    }

    const matchesSearch = 
      sol.folio.toLowerCase().includes(searchTerm.toLowerCase()) ||
      sol.nombre_solicitante.toLowerCase().includes(searchTerm.toLowerCase()) ||
      sol.seccional_nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      sol.actividad.toLowerCase().includes(searchTerm.toLowerCase());

    let matchesEstado = true;
    if (filterEstado === 'Activas') {
      matchesEstado = !isSolicitudFinalizadaOCancelada(sol.estado);
    } else if (filterEstado === 'Finalizada') {
      matchesEstado = isSolicitudFinalizadaEstado(sol.estado);
    } else if (filterEstado === 'Cancelada') {
      matchesEstado = isSolicitudCanceladaEstado(sol.estado);
    } else if (filterEstado === 'Reactivacion') {
      matchesEstado = isSolicitudFinalizadaOCancelada(sol.estado) && Boolean(sol.reactivacion_solicitada);
    } else {
      matchesEstado = sol.estado === filterEstado;
    }
    const canFilterBySec = hasNivelNacional || (isSeccionalOnly && allowedSeccionalIds.length > 1);
    const matchesSeccional = !canFilterBySec || filterSeccional === 'Todas' || sol.seccional_nombre === filterSeccional;

    return matchesSearch && matchesEstado && matchesSeccional;
  });

  const COMBUSTIBLE_PAGE_SIZE = 10;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterEstado, filterSeccional, activeTab]);

  const totalCombustiblePages = Math.max(1, Math.ceil(filteredSolicitudes.length / COMBUSTIBLE_PAGE_SIZE));
  const safeCombustiblePage = Math.min(currentPage, totalCombustiblePages);
  const paginatedSolicitudes = filteredSolicitudes.slice(
    (safeCombustiblePage - 1) * COMBUSTIBLE_PAGE_SIZE,
    safeCombustiblePage * COMBUSTIBLE_PAGE_SIZE
  );

  const scopedAllSolicitudes = solicitudes.filter(sol => matchesCombustibleScope(sol));
  const unreadAllCombustible = scopedAllSolicitudes.filter(sol =>
    isUnread('combustible', sol.id, sol.estado, sol.created_at || sol.fecha_solicitud)
  ).length;
  const unreadVisibleCombustible = filteredSolicitudes.filter(sol =>
    isUnread('combustible', sol.id, sol.estado, sol.created_at || sol.fecha_solicitud)
  );

  return (
    <div className="space-y-6">

      {actionError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 flex items-center justify-between gap-3 text-xs text-red-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span className="font-semibold">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-500 hover:text-red-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      
      {/* Banner de Ayuda si falta la tabla en Supabase */}
      {dbTableMissing && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-start space-x-3">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                Módulo de Combustible Activo en Modo Local / En espera de migración en Supabase
              </p>
              <p className="text-amber-800 mt-0.5">
                La tabla <code className="bg-amber-100 px-1 py-0.5 rounded font-mono">public.solicitudes_combustible</code> aún no se ha ejecutado en Supabase. El sistema funciona con persistencia en memoria local. Copie el script SQL para crear la tabla oficial.
              </p>
            </div>
          </div>

          <button
            onClick={copySqlToClipboard}
            className="inline-flex items-center px-4 py-2 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white rounded-lg font-bold shadow-xs transition shrink-0 cursor-pointer"
          >
            {copiedSql ? (
              <>
                <Check className="w-4 h-4 mr-1.5" />
                ¡Script Copiado!
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 mr-1.5" />
                Copiar Script SQL
              </>
            )}
          </button>
        </div>
      )}

      {/* Cabecera Principal con Navegación o Botón de Regresar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <button
            onClick={() => navigate('/solicitudes')}
            className="inline-flex items-center px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer mr-1"
          >
            <ChevronLeft className="w-4 h-4 mr-1" />
            Regresar al Menú
          </button>
          
          <div className="p-2.5 bg-emerald-600 rounded-2xl text-white shadow-sm">
            <Fuel className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h1 className="text-xl md:text-2xl font-black text-gray-900 tracking-tight">
                Solicitud de Combustible
              </h1>
              {isSeccionalOnly && userSeccionalNombre && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  {userSeccionalNombre}
                </span>
              )}
            </div>
            <p className="text-xs md:text-sm text-gray-500">
              Formulario oficial de requerimiento de combustible institucional
            </p>
          </div>
        </div>

        {/* Pestañas */}
        <div className="flex items-center bg-gray-100 p-1 rounded-xl shadow-2xs">
          {canCreateCombustible && (
            <button
              onClick={() => setActiveTab('formulario')}
              className={`inline-flex items-center px-4 py-2 rounded-lg text-xs font-bold transition ${
                activeTab === 'formulario'
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Plus className="w-4 h-4 mr-1.5 text-emerald-600" />
              Formulario
            </button>
          )}

          {canViewHistorial && (
            <button
              onClick={() => setActiveTab('historial')}
              className={`inline-flex items-center px-4 py-2 rounded-lg text-xs font-bold transition ${
                activeTab === 'historial'
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <List className="w-4 h-4 mr-1.5 text-blue-600" />
              <span>
                {hasNivelNacional ? `Historial (${solicitudes.length})` : isSeccionalOnly ? `Solicitudes Seccional (${solicitudes.length})` : `Mis Solicitudes (${solicitudes.length})`}
              </span>
              {unreadAllCombustible > 0 && (
                <span className="ml-2 px-1.5 py-0.5 text-[10px] font-black bg-rose-500 text-white rounded-full min-w-5 text-center leading-none shadow-2xs">
                  {unreadAllCombustible}
                </span>
              )}
            </button>
          )}

          {canViewPlantillas && (
            <button
              onClick={() => setActiveTab('plantillas')}
              className={`inline-flex items-center px-4 py-2 rounded-lg text-xs font-bold transition ${
                activeTab === 'plantillas'
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Settings className="w-4 h-4 mr-1.5 text-purple-600" />
              Plantillas y Configuración
            </button>
          )}
        </div>
      </div>

      {/* PESTAÑA 1: FORMULARIO */}
      {activeTab === 'formulario' && canCreateCombustible && (() => {
        const lockedId = !canSelectAnySeccionalOnCreate
          ? (combustibleCreateSeccionalId || effectiveSeccionalId)
          : effectiveSeccionalId;
        const lockedObj = lockedId ? seccionales.find(s => Number(s.id) === Number(lockedId)) : null;
        const resolvedSecNombre = lockedObj?.nombre || userSeccionalNombre;
        const matchedSecObj = lockedObj || (resolvedSecNombre ? seccionales.find(s => s.nombre.toLowerCase() === resolvedSecNombre.toLowerCase()) : null);
        const resolvedDirector = formatDirectorSeccional(matchedSecObj, 'Director Seccional');
        const isBlocked = Boolean(activeQuota?.blocked);
        const activeSecDisplay = selectedFormSeccional?.nombre || resolvedSecNombre || 'esta seccional';

        return (
          <CombustibleForm
            seccionales={seccionales}
            isAdmin={isAdmin}
            canSelectAnySeccional={canSelectAnySeccionalOnCreate}
            userSeccionalId={lockedId}
            userSeccionalNombre={resolvedSecNombre}
            defaultDirector={resolvedDirector}
            defaultEmail={user?.email || ''}
            defaultSolicitante={userName && userName !== 'Usuario' ? userName : ''}
            config={config}
            submitting={submitting}
            blockedByActive={isBlocked}
            onSeccionalChange={handleFormSeccionalChange}
            blockedNotice={
              isBlocked && activeQuota ? (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-xs min-w-0">
                      <p className="font-semibold text-amber-950">
                        Tiene una solicitud de combustible en proceso ({activeSecDisplay})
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
            onSubmit={handleSubmitForm}
          />
        );
      })()}

      {/* PESTAÑA 2: HISTORIAL DE SOLICITUDES */}
      {canViewHistorial && activeTab === 'historial' && (
        <div className="space-y-4">
          
          {/* Barra de Filtros y Búsqueda */}
          <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 text-xs">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por folio, solicitante, seccional o actividad..."
                className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center flex-wrap gap-2">
              {unreadVisibleCombustible.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    markManyAsRead(
                      unreadVisibleCombustible.map((s) => ({ modulo: 'combustible' as const, solicitudKey: s.id }))
                    )
                  }
                  className="inline-flex items-center px-3 py-2 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 font-bold transition cursor-pointer"
                  title="Marcar las solicitudes visibles como leídas"
                >
                  <CheckCheck className="w-3.5 h-3.5 mr-1.5 text-sky-700" />
                  Marcar vistas ({unreadVisibleCombustible.length})
                </button>
              )}

              <select
                value={filterEstado}
                onChange={(e) => setFilterEstado(e.target.value)}
                className="px-3 py-2 border border-gray-300 rounded-lg outline-none bg-white font-medium"
              >
                <option value="Activas">Activas / Pendientes</option>
                <option value="Pendiente">Pendiente</option>
                <option value="Aprobada">Aprobada</option>
                <option value="En Proceso">En Proceso</option>
                <option value="Rechazada">Rechazada</option>
                <option value="Finalizada">Finalizada / Entregada</option>
                <option value="Cancelada">Cancelada</option>
                {solicitudes.some((s) => isSolicitudFinalizadaOCancelada(s.estado) && s.reactivacion_solicitada) && (
                  <option value="Reactivacion">Con solicitud de reactivación</option>
                )}
              </select>

              {(hasNivelNacional || (isSeccionalOnly && allowedSeccionalIds.length > 1)) && (
                <select
                  value={filterSeccional}
                  onChange={(e) => setFilterSeccional(e.target.value)}
                  className="px-3 py-2 border border-gray-300 rounded-lg outline-none bg-white font-medium"
                >
                  <option value="Todas">
                    {hasNivelNacional ? 'Todas las Seccionales' : `Mis Seccionales (${allowedSeccionalIds.length})`}
                  </option>
                  {(hasNivelNacional
                    ? seccionales
                    : seccionales.filter(s => allowedSeccionalIds.includes(s.id))
                  ).map(s => (
                    <option key={s.id} value={s.nombre}>{s.nombre}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {reactivacionNotice && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{reactivacionNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setReactivacionNotice(null)}
                className="text-emerald-700 hover:text-emerald-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Tabla de Resultados */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 uppercase font-semibold border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-3">Folio</th>
                    <th className="px-4 py-3">Seccional</th>
                    <th className="px-4 py-3">Solicitante</th>
                    <th className="px-4 py-3">Actividad</th>
                    <th className="px-4 py-3 text-center">Liquidación Anterior</th>
                    <th className="px-4 py-3">Fecha y Hora</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {filteredSolicitudes.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                        {filterEstado === 'Activas'
                          ? 'No hay solicitudes activas o pendientes. Las solicitudes finalizadas o canceladas aparecen únicamente al elegir esos filtros.'
                          : 'No se encontraron solicitudes registradas con los filtros aplicados.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedSolicitudes.map((sol) => {
                      const rowUnread = isUnread('combustible', sol.id, sol.estado, sol.created_at || sol.fecha_solicitud);
                      const rowFinalizada = isSolicitudFinalizadaEstado(sol.estado);
                      const rowCancelada = isSolicitudCanceladaEstado(sol.estado);
                      const rowClosed = isSolicitudFinalizadaOCancelada(sol.estado);
                      return (
                        <tr
                          key={sol.id}
                          onClick={() => {
                            if (rowUnread) markAsRead('combustible', sol.id);
                          }}
                          className={`transition ${
                            rowUnread
                              ? 'bg-sky-50/85 hover:bg-sky-100/75 border-l-4 border-l-rose-500 cursor-pointer'
                              : rowFinalizada
                              ? 'bg-emerald-50/75 hover:bg-emerald-100/65 border-l-4 border-l-emerald-500'
                              : rowCancelada
                              ? 'bg-slate-100/75 hover:bg-slate-100 border-l-4 border-l-slate-400'
                              : 'bg-white hover:bg-gray-50 border-l-4 border-l-transparent'
                          }`}
                        >
                          <td className="px-4 py-3 font-mono whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {rowUnread && (
                                <span
                                  className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0"
                                  title="Solicitud no leída"
                                />
                              )}
                              <span className={rowUnread ? 'font-black text-slate-950' : 'font-bold text-gray-900'}>
                                {sol.folio}
                              </span>
                              {rowUnread && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9px] font-black font-sans uppercase tracking-wide">
                                  Sin leer
                                </span>
                              )}
                            </div>
                          </td>
                          <td className={`px-4 py-3 ${rowUnread ? 'font-bold text-slate-900' : 'font-semibold text-gray-800'}`}>
                            {sol.seccional_nombre}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`${rowUnread ? 'font-black text-slate-950' : 'font-bold text-gray-900'} block`}>
                              {sol.nombre_solicitante}
                            </span>
                            <span className="text-3xs text-gray-500">{sol.telefono_solicitante}</span>
                          </td>
                          <td className={`px-4 py-3 max-w-xs truncate ${rowUnread ? 'font-semibold text-slate-900' : 'text-gray-700'}`} title={sol.actividad}>
                            {sol.actividad}
                          </td>
                          <td className="px-4 py-3 text-center">
                            {sol.entrego_liquidacion_anterior ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-3xs font-bold bg-emerald-100 text-emerald-800">
                                <CheckCircle2 className="w-3 h-3 mr-1" /> Sí
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-3xs font-bold bg-amber-100 text-amber-800" title={sol.motivo_no_liquidacion || 'Pendiente'}>
                                <AlertCircle className="w-3 h-3 mr-1" /> No
                              </span>
                            )}
                          </td>
                          <td className={`px-4 py-3 font-mono text-3xs ${rowUnread ? 'text-slate-900 font-semibold' : 'text-gray-600'}`}>
                            {sol.fecha_envio_completa || `${sol.fecha_solicitud} ${sol.hora_solicitud || ''}`}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-1">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-3xs font-bold w-fit ${
                                sol.estado === 'Aprobada' ? 'bg-emerald-100 text-emerald-800' :
                                sol.estado === 'Rechazada' ? 'bg-red-100 text-red-800' :
                                sol.estado === 'En Proceso' ? 'bg-blue-100 text-blue-800' :
                                rowFinalizada ? 'bg-emerald-600 text-white' :
                                rowCancelada ? 'bg-slate-600 text-white' :
                                'bg-yellow-100 text-yellow-800'
                              }`}>
                                {rowCancelada && <Lock className="w-2.5 h-2.5 mr-1" />}
                                {sol.estado}
                              </span>
                              {rowClosed && sol.reactivacion_solicitada && (
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 w-fit"
                                  title={sol.reactivacion_motivo || 'Reactivación solicitada'}
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  Reactivación solicitada
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end space-x-1">
                              {rowClosed ? (
                                <>
                                  {canReactivate ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openReactivacionForCombustible(sol, 'reactivate');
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
                                        openReactivacionForCombustible(sol, 'request');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition cursor-pointer"
                                      title="Solicitar reactivación"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      Solicitar reactivación
                                    </button>
                                  )}
                                  {canPreviewPdf && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        markAsRead('combustible', sol.id);
                                        setSelectedSolicitud(sol);
                                        setShowPdfModal(true);
                                      }}
                                      className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                                      title="Ver / Imprimir Hoja Oficial PDF"
                                    >
                                      <Printer className="w-4 h-4" />
                                    </button>
                                  )}
                                </>
                              ) : (
                                <>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      markAsRead('combustible', sol.id);
                                      setSelectedSolicitud(sol);
                                      setShowEmailModal(true);
                                    }}
                                    className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                                    title="Ver Acuse de Correo Recibido"
                                  >
                                    <Mail className="w-4 h-4" />
                                  </button>

                                  {canPreviewPdf && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        markAsRead('combustible', sol.id);
                                        setSelectedSolicitud(sol);
                                        setShowPdfModal(true);
                                      }}
                                      className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                                      title="Ver / Imprimir Hoja Oficial PDF"
                                    >
                                      <Printer className="w-4 h-4" />
                                    </button>
                                  )}

                                  {canApprove && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        markAsRead('combustible', sol.id);
                                        setSelectedSolicitud(sol);
                                        setNewStatus(sol.estado);
                                        setMotivoRechazo(sol.motivo_rechazo || '');
                                        setShowStatusModal(true);
                                      }}
                                      className="p-1.5 text-purple-600 hover:bg-purple-50 rounded-lg transition cursor-pointer"
                                      title="Cambiar Estado / Autorización"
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
                    })
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              currentPage={safeCombustiblePage}
              totalItems={filteredSolicitudes.length}
              pageSize={COMBUSTIBLE_PAGE_SIZE}
              onPageChange={setCurrentPage}
              itemLabel="solicitudes de combustible"
            />
          </div>

        </div>
      )}

      {/* PESTAÑA 3: PLANTILLAS Y CONFIGURACIÓN */}
      {canViewPlantillas && activeTab === 'plantillas' && (
        <CombustibleTemplateConfig
          config={config}
          onSave={handleSaveConfig}
          saving={savingConfig}
          canPreviewPdf={canPreviewPdf}
        />
      )}

      {/* MODAL 1: ACUSE DE RECIBO POR CORREO (IMAGEN 2) */}
      {showEmailModal && selectedSolicitud && (
        <CombustibleEmailModal
          solicitud={selectedSolicitud}
          config={config}
          onClose={() => setShowEmailModal(false)}
        />
      )}

      {/* MODAL 2: DOCUMENTO OFICIAL PDF TAMAÑO CARTA (DOCUMENTO 3) */}
      {canPreviewPdf && showPdfModal && selectedSolicitud && (
        <CombustiblePdfModal
          solicitud={selectedSolicitud}
          config={config}
          onClose={() => setShowPdfModal(false)}
        />
      )}

      {/* MODAL 3: CELEBRACIÓN Y CONFIRMACIÓN INMEDIATA TRAS REGISTRAR */}
      {showCelebrationModal && lastSubmittedSolicitud && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl p-6 text-center space-y-4 animate-in fade-in">
            <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <h3 className="text-xl font-black text-gray-900">
              ¡Solicitud de Combustible Enviada con Éxito!
            </h3>

            <p className="text-xs text-gray-600">
              Folio generado: <strong className="text-emerald-700 font-mono text-sm">{lastSubmittedSolicitud.folio}</strong>
              <br />
              Se ha preparado el acuse de recibo para el correo institucional y el solicitante.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-3 border-t border-gray-100">
              <button
                onClick={() => {
                  setSelectedSolicitud(lastSubmittedSolicitud);
                  setShowCelebrationModal(false);
                  setShowEmailModal(true);
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold hover:bg-blue-100 transition"
              >
                <Mail className="w-4 h-4 mr-1.5" />
                Ver Acuse de Correo
              </button>

              {canPreviewPdf && (
                <button
                  onClick={() => {
                    setSelectedSolicitud(lastSubmittedSolicitud);
                    setShowCelebrationModal(false);
                    setShowPdfModal(true);
                  }}
                  className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2 bg-emerald-600 text-white rounded-lg text-xs font-bold hover:bg-emerald-700 transition cursor-pointer"
                >
                  <Printer className="w-4 h-4 mr-1.5" />
                  Imprimir Documento PDF
                </button>
              )}

              <button
                onClick={() => {
                  setShowCelebrationModal(false);
                  setActiveTab('historial');
                }}
                className="w-full sm:w-auto px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs font-medium hover:bg-gray-50 transition"
              >
                Ir al Historial
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: GESTIÓN DE ESTADO / AUTORIZACIÓN (SOLO GESTIONADORES) */}
      {showStatusModal && selectedSolicitud && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in">
            <div className="p-4 bg-purple-50 border-b border-purple-100 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-2">
                <Shield className="w-5 h-5 text-purple-700" />
                <h3 className="font-bold text-gray-900 text-sm">
                  Gestionar Solicitud de Combustible
                </h3>
              </div>
              <button
                onClick={() => setShowStatusModal(false)}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
              <div>
                <span className="font-bold text-gray-500 uppercase block text-3xs">Solicitud:</span>
                <span className="font-bold text-gray-900 text-sm">
                  {selectedSolicitud.folio} • Seccional {selectedSolicitud.seccional_nombre}
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Estado de la Solicitud:
                </label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as any)}
                  className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg outline-none bg-white font-medium"
                >
                  <option value="Pendiente">Pendiente de Revisión</option>
                  <option value="Aprobada">Aprobada (Autorizada para dotación)</option>
                  <option value="En Proceso">En Proceso de Despacho</option>
                  <option value="Finalizada">Finalizada</option>
                  <option value="Entregada">Entregada / Finalizada</option>
                  <option value="Cancelada">Cancelada (Anulada)</option>
                  <option value="Rechazada">Rechazada</option>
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
                    placeholder="Explique el motivo por el cual no procede la dotación de combustible..."
                    className="w-full px-3 py-2 text-xs border border-red-300 rounded-lg outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
              )}

              {canViewProcessHistory && (
                <SolicitudHistorialProcesos
                  compact
                  solicitud={{
                    estado: selectedSolicitud.estado,
                    historial_estados: selectedSolicitud.historial_estados,
                    created_at: selectedSolicitud.created_at,
                    fecha_solicitud: selectedSolicitud.fecha_solicitud,
                    hora_solicitud: selectedSolicitud.hora_solicitud,
                    fecha_envio_completa: selectedSolicitud.fecha_envio_completa,
                    fecha_aprobacion: selectedSolicitud.fecha_aprobacion,
                    aprobado_por: selectedSolicitud.aprobado_por,
                    fecha_finalizacion: selectedSolicitud.fecha_finalizacion,
                    finalizado_por: selectedSolicitud.finalizado_por,
                    fecha_autorizacion: selectedSolicitud.fecha_autorizacion,
                    autorizado_por: selectedSolicitud.autorizado_por,
                    motivo_rechazo: selectedSolicitud.motivo_rechazo,
                    updated_at: selectedSolicitud.updated_at,
                    solicitante_nombre: selectedSolicitud.nombre_solicitante,
                    solicitante_email: selectedSolicitud.correo_electronico,
                  }}
                />
              )}

              <div className="flex items-center justify-end space-x-2 pt-3 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setShowStatusModal(false)}
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs font-medium hover:bg-gray-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={handleUpdateStatus}
                  className="inline-flex items-center px-5 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shadow-xs transition disabled:opacity-50 cursor-pointer"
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
          tipo="combustible"
          seccionalNombre={selectedFormSeccional?.nombre || userSeccionalNombre || 'Seccional'}
          quota={activeQuota}
          canViewHistorial={canViewHistorial}
          onGoToHistorial={() => setActiveTab('historial')}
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
          setReactivacionNotice(msg);
          await fetchData();
          setTimeout(() => setReactivacionNotice(null), 6000);
        }}
      />

    </div>
  );
}
