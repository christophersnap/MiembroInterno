import React, { useState, useEffect, useRef } from 'react';
import { Search, Upload, Save, Image as ImageIcon, Settings, Trash2, CheckCircle2, Plus, Type as TypeIcon, XCircle, Eye, Sliders, Shield, ChevronDown, ChevronUp, Check, Crop, AlertCircle, X, Printer, PackageCheck, Clock } from 'lucide-react';
import * as QRCode from 'qrcode';
import { supabase } from '../lib/supabase';
import { logActivity } from '../lib/logger';
import { useAuth } from '../contexts/AuthContext';
import { generateSecureQrToken } from '../utils/qrSecurity';
import { getApiUrl } from '../lib/api';

import WatermarkImage from '../components/WatermarkImage';
import SmartStorageImage from '../components/common/SmartStorageImage';
import CarnetPhotoCaptureModal from '../components/common/CarnetPhotoCaptureModal';
import {
  DEFAULT_ESPECIALIDADES,
  getCachedCargosCatalog,
  loadCargosCatalog,
  parseCargosSecundarios,
  parseEspecialidades,
} from '../utils/cargosCatalog';
import { optimizeImageForUpload, getExtensionFromFile } from '../utils/imageOptimizer';
import { uploadCarnetPhotoWithFallback } from '../utils/solicitudesCarnet';
import { loadImageSafelyAsDataUrl } from '../utils/carnetPhotoAnalyzer';
import { formatFechaSV, getElSalvadorIsoTimestamp } from '../utils/dateUtils';
import { formatNumeroEmisionLabel, registrarEmisionCarnet } from '../lib/carnetHistorial';
import { appendCarnetHistorialEntry, resolveCarnetActor } from '../utils/solicitudHistorial';
import {
  CarnetGuidelinesOverlay,
  CarnetGuidelinesState,
  CarnetGuidelinesToggleButton,
  CarnetGuidelinesToolbar,
  loadSavedGuidelinesState,
  saveGuidelinesState,
} from '../components/carnet/CarnetPreviewGuidelines';

type CargoSlotSource =
  | 'auto'
  | 'segundo_cargo_admin'
  | 'cargo_admin'
  | 'cargo_jdn'
  | 'cargo_institucional'
  | 'primera_especialidad'
  | 'custom'
  | 'none';

type TextAlignOption = 'left' | 'center' | 'right';

interface CarnetEspecialidadStyle {
  variant: 'filled' | 'outline';
  bgColor: string;
  textColor: string;
  borderColor: string;
}

interface CarnetEspecialidadItem {
  label: string;
  variant?: 'filled' | 'outline';
  bgColor?: string;
  textColor?: string;
  borderColor?: string;
}

const DEFAULT_CARNET_LAYOUT_CONFIG_KEY = 'carnet_default_layout_config';
const MAX_CARNET_ESPECIALIDADES = 4;

const CARNET_QUEUE_ACTIVE_STATUSES = ['Aprobada', 'Aceptada', 'En impresión', 'Lista para entrega'] as const;

const GENERATE_CARNET_STATUS_OPTIONS = [
  {
    value: 'En impresión',
    label: 'En impresión',
    description: 'Carnet generado y enviado a impresión física.',
    recommended: true,
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  {
    value: 'Lista para entrega',
    label: 'Lista para entrega',
    description: 'Carnet impreso y listo para entregar al elemento.',
    recommended: false,
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
  },
  {
    value: 'Completado',
    label: 'Completado',
    description: 'Proceso finalizado y solicitud cerrada.',
    recommended: false,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    value: 'Aprobada',
    label: 'Aprobada',
    description: 'Mantener solicitud aprobada en cola de generación.',
    recommended: false,
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    value: 'En revisión',
    label: 'En revisión',
    description: 'Regresar la solicitud a estado En revisión.',
    recommended: false,
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    value: 'Observada',
    label: 'Observada',
    description: 'Marcar solicitud con observación pendiente de corrección.',
    recommended: false,
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  {
    value: '__KEEP__',
    label: 'No cambiar estado',
    description: 'Guardar el carnet y conservar el estado actual de la solicitud.',
    recommended: false,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
] as const;

const getQueueStatusBadge = (estado?: string | null) => {
  const clean = String(estado || 'Aprobada').trim();
  if (clean === 'En impresión') {
    return { label: 'En impresión', className: 'bg-violet-50 text-violet-700 border-violet-200' };
  }
  if (clean === 'Lista para entrega') {
    return { label: 'Lista para entrega', className: 'bg-teal-50 text-teal-700 border-teal-200' };
  }
  return { label: 'Aceptada', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
};

export const VERIFICATION_FIELD_DEFINITIONS = [
  { id: 'foto', label: 'Fotografía Oficial' },
  { id: 'carnetId', label: 'Número de Carnet' },
  { id: 'nombre', label: 'Nombre Completo' },
  { id: 'cargoInstitucional', label: 'Cargo Institucional' },
  { id: 'cargoAdministrativo', label: 'Cargo Administrativo' },
  { id: 'seccional', label: 'Seccional' },
  { id: 'estado', label: 'Estado de Membresía' },
  { id: 'dui', label: 'Documento DUI' },
  { id: 'telefono', label: 'Teléfono de Contacto' },
  { id: 'email', label: 'Correo Electrónico' },
  { id: 'fechaNacimiento', label: 'Fecha de Nacimiento' },
  { id: 'fechaIngreso', label: 'Fecha de Ingreso' },
  { id: 'tipoSangre', label: 'Tipo de Sangre' },
  { id: 'motoristaAutorizado', label: 'Habilitación de Motorista' },
  { id: 'licencias', label: 'Licencias de Conducir' },
  { id: 'cursos', label: 'Cursos y Capacitaciones' },
  { id: 'carnetImagen', label: 'Fotografía del Carnet Físico' }
];

export const DEFAULT_VERIFICATION_FIELDS: Record<string, boolean> = {
  foto: true,
  carnetId: true,
  nombre: true,
  cargoInstitucional: true,
  cargoAdministrativo: true,
  seccional: true,
  estado: true,
  dui: true,
  telefono: true,
  email: true,
  fechaNacimiento: true,
  fechaIngreso: true,
  tipoSangre: true,
  motoristaAutorizado: true,
  licencias: true,
  cursos: true,
  carnetImagen: true
};

export default function GenerarCarnet() {
  const { role, watermarkEnabled, userName } = useAuth();
  const [socorristas, setSocorristas] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSeccional, setFilterSeccional] = useState('Todas');
  const [filterHasPhoto, setFilterHasPhoto] = useState('Todos');
  const [filterSolicitud, setFilterSolicitud] = useState('Todos');
  const [selectedSocorrista, setSelectedSocorrista] = useState<any>(null);
  const [templateImage, setTemplateImage] = useState<HTMLImageElement | null>(null);
  const [currentTemplateUrl, setCurrentTemplateUrl] = useState<string | null>(null);
  const [loadedSocorristaAjustes, setLoadedSocorristaAjustes] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sortOrder, setSortOrder] = useState<'alphabetical' | 'carnet'>('alphabetical');
  const [previewTemplate, setPreviewTemplate] = useState<string | null>(null);
  const [showGuidelines, setShowGuidelines] = useState<boolean>(false);
  const [guidelinesState, setGuidelinesState] = useState<CarnetGuidelinesState>(() => loadSavedGuidelinesState());
  const [selectedGuidelineId, setSelectedGuidelineId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const handleGuidelinesStateChange = (next: CarnetGuidelinesState) => {
    setGuidelinesState(next);
    saveGuidelinesState(next);
  };

  const handleToggleGuidelines = () => {
    setShowGuidelines((prev) => {
      const nextVisible = !prev;
      if (nextVisible && guidelinesState.guides.length === 0) {
        const seeded: CarnetGuidelinesState = {
          ...guidelinesState,
          guides: [
            { id: `guide-v-50-${Date.now()}`, orientation: 'vertical', position: 50 },
            { id: `guide-h-50-${Date.now() + 1}`, orientation: 'horizontal', position: 50 },
          ],
        };
        handleGuidelinesStateChange(seeded);
      }
      if (!nextVisible) {
        setSelectedGuidelineId(null);
      }
      return nextVisible;
    });
  };

  // Font customization state
  const [customFontName, setCustomFontName] = useState<string>('Arial');
  const [fontSizeNames, setFontSizeNames] = useState<number>(45);
  const [fontColorNames, setFontColorNames] = useState<string>('#000000');
  const [posNamesX, setPosNamesX] = useState<number>(50);
  const [posNamesY, setPosNamesY] = useState<number>(48);

  const [fontSizeLastNames, setFontSizeLastNames] = useState<number>(45);
  const [fontColorLastNames, setFontColorLastNames] = useState<string>('#000000');
  const [posLastNamesX, setPosLastNamesX] = useState<number>(50);
  const [posLastNamesY, setPosLastNamesY] = useState<number>(54);

  const [fontSizeCargo, setFontSizeCargo] = useState<number>(55);
  const [fontColorCargo, setFontColorCargo] = useState<string>('#FFFFFF');
  const [bgColorCargo, setBgColorCargo] = useState<string>('#000066');
  const [borderRadiusCargo, setBorderRadiusCargo] = useState<number>(20);
  const [posCargoX, setPosCargoX] = useState<number>(50);
  const [posCargoY, setPosCargoY] = useState<number>(57);

  const [fontSizeCargoAdmin, setFontSizeCargoAdmin] = useState<number>(30);
  const [fontColorCargoAdmin, setFontColorCargoAdmin] = useState<string>('#FFFFFF');
  const [bgColorCargoAdmin, setBgColorCargoAdmin] = useState<string>('#008000');
  const [borderRadiusCargoAdmin, setBorderRadiusCargoAdmin] = useState<number>(15);
  const [posCargoAdminX, setPosCargoAdminX] = useState<number>(50);
  const [posCargoAdminY, setPosCargoAdminY] = useState<number>(64);

  const [showBgCargo, setShowBgCargo] = useState<boolean>(true);
  const [bgCargoWidth, setBgCargoWidth] = useState<number>(75);
  const [bgCargoHeight, setBgCargoHeight] = useState<number>(80);
  const [showCargoSecundario, setShowCargoSecundario] = useState<boolean>(false);
  const [fontSizeCargoSecundario, setFontSizeCargoSecundario] = useState<number>(26);
  const [fontColorCargoSecundario, setFontColorCargoSecundario] = useState<string>('#E2E8F0');
  const [cargoSecundarioSeparator, setCargoSecundarioSeparator] = useState<string>(' | ');
  const [cargoSecundarioGap, setCargoSecundarioGap] = useState<number>(6);

  // Selector flexible de Cargo Superior (ej. DIRECTOR DE SECCIONAL) y Sub-cargo (ej. Rescatista)
  const [cargoSuperiorSource, setCargoSuperiorSource] = useState<CargoSlotSource>('auto');
  const [cargoSuperiorCustom, setCargoSuperiorCustom] = useState<string>('');
  const [cargoSuperiorAlign, setCargoSuperiorAlign] = useState<TextAlignOption>('center');
  const [cargoSuperiorUppercase, setCargoSuperiorUppercase] = useState<boolean>(true);

  const [showSubCargo, setShowSubCargo] = useState<boolean>(true);
  const [subCargoSource, setSubCargoSource] = useState<CargoSlotSource>('cargo_institucional');
  const [subCargoCustom, setSubCargoCustom] = useState<string>('');
  const [subCargoAlign, setSubCargoAlign] = useState<TextAlignOption>('center');
  const [subCargoUppercase, setSubCargoUppercase] = useState<boolean>(false);
  const [subCargoBold, setSubCargoBold] = useState<boolean>(false);
  const [fontSizeSubCargo, setFontSizeSubCargo] = useState<number>(30);
  const [fontColorSubCargo, setFontColorSubCargo] = useState<string>('#FFFFFF');
  const [posSubCargoX, setPosSubCargoX] = useState<number>(50);
  const [posSubCargoY, setPosSubCargoY] = useState<number>(20);

  // Insignias de Especialidades debajo de la foto / nombre (hasta máximo 4, configurables y guardables)
  const [especialidadesCatalog, setEspecialidadesCatalog] = useState<string[]>(
    () => getCachedCargosCatalog().especialidades || DEFAULT_ESPECIALIDADES
  );
  const [showEspecialidades, setShowEspecialidades] = useState<boolean>(true);
  const [selectedEspecialidades, setSelectedEspecialidades] = useState<CarnetEspecialidadItem[]>([]);
  const [customEspInput, setCustomEspInput] = useState<string>('');
  const [espDefaultVariant, setEspDefaultVariant] = useState<'filled' | 'outline'>('filled');
  const [espBgColor, setEspBgColor] = useState<string>('#166534');
  const [espTextColor, setEspTextColor] = useState<string>('#FFFFFF');
  const [espBorderColor, setEspBorderColor] = useState<string>('#166534');
  const [espOutlineTextColor, setEspOutlineTextColor] = useState<string>('#166534');
  const [espStyleByName, setEspStyleByName] = useState<Record<string, CarnetEspecialidadStyle>>({});
  const [posEspX, setPosEspX] = useState<number>(50);
  const [posEspY, setPosEspY] = useState<number>(57);
  const [fontSizeEsp, setFontSizeEsp] = useState<number>(22);
  const [espPaddingX, setEspPaddingX] = useState<number>(18);
  const [espPaddingY, setEspPaddingY] = useState<number>(7);
  const [espGap, setEspGap] = useState<number>(10);
  const [espBorderRadius, setEspBorderRadius] = useState<number>(999);
  const [espBorderWidth, setEspBorderWidth] = useState<number>(2.5);
  const [espUppercase, setEspUppercase] = useState<boolean>(false);

  // Fecha de vencimiento opcional
  const [showVencimiento, setShowVencimiento] = useState<boolean>(false);
  const [vencimientoText, setVencimientoText] = useState<string>('31/12/2028');
  const [fontSizeVencimiento, setFontSizeVencimiento] = useState<number>(26);
  const [fontColorVencimiento, setFontColorVencimiento] = useState<string>('#166534');
  const [posVencimientoX, setPosVencimientoX] = useState<number>(78);
  const [posVencimientoY, setPosVencimientoY] = useState<number>(77);

  const [savingDefaultConfig, setSavingDefaultConfig] = useState<boolean>(false);
  const [showCargoAdminLegacy, setShowCargoAdminLegacy] = useState<boolean>(false);

  const [showBgCargoAdmin, setShowBgCargoAdmin] = useState<boolean>(true);
  const [bgCargoAdminWidth, setBgCargoAdminWidth] = useState<number>(55);
  const [bgCargoAdminHeight, setBgCargoAdminHeight] = useState<number>(50);

  const [photoSize, setPhotoSize] = useState<number>(22);
  const [posPhotoX, setPosPhotoX] = useState<number>(50);
  const [posPhotoY, setPosPhotoY] = useState<number>(28);

  const [fontSizeSeccional, setFontSizeSeccional] = useState<number>(35);
  const [fontColorSeccional, setFontColorSeccional] = useState<string>('#008000');
  const [posSeccionalX, setPosSeccionalX] = useState<number>(18);
  const [posSeccionalY, setPosSeccionalY] = useState<number>(72);

  const [fontSizeDui, setFontSizeDui] = useState<number>(35);
  const [fontColorDui, setFontColorDui] = useState<string>('#008000');
  const [posDuiX, setPosDuiX] = useState<number>(18);
  const [posDuiY, setPosDuiY] = useState<number>(78);

  const [fontSizeCarnet, setFontSizeCarnet] = useState<number>(35);
  const [fontColorCarnet, setFontColorCarnet] = useState<string>('#008000');
  const [posCarnetX, setPosCarnetX] = useState<number>(18);
  const [posCarnetY, setPosCarnetY] = useState<number>(84);

  const [showMotorista, setShowMotorista] = useState<boolean>(true);
  const [fontSizeMotorista, setFontSizeMotorista] = useState<number>(32);
  const [fontColorMotorista, setFontColorMotorista] = useState<string>('#ffffff');
  const [posMotoristaX, setPosMotoristaX] = useState<number>(50);
  const [posMotoristaY, setPosMotoristaY] = useState<number>(88);
  const [showBgMotorista, setShowBgMotorista] = useState<boolean>(true);
  const [bgColorMotorista, setBgColorMotorista] = useState<string>('#008000');
  const [borderRadiusMotorista, setBorderRadiusMotorista] = useState<number>(8);
  const [bgMotoristaWidth, setBgMotoristaWidth] = useState<number>(55);
  const [bgMotoristaHeight, setBgMotoristaHeight] = useState<number>(48);

  // QR Code state
  const [showQR, setShowQR] = useState<boolean>(false);
  const [posQrX, setPosQrX] = useState<number>(80);
  const [posQrY, setPosQrY] = useState<number>(80);
  const [qrSize, setQrSize] = useState<number>(15);
  const [qrBaseUrl, setQrBaseUrl] = useState<string>('https://cruzverdesv.org/miembros');
  const [qrLinkFormat, setQrLinkFormat] = useState<string>('short');

  // Verification fields & mode state
  const [verificationMode, setVerificationMode] = useState<'system' | 'custom'>('system');
  const [systemVerificationFields, setSystemVerificationFields] = useState<Record<string, boolean>>(DEFAULT_VERIFICATION_FIELDS);
  const [verificationFields, setVerificationFields] = useState<Record<string, boolean>>(DEFAULT_VERIFICATION_FIELDS);

  // Presets, Templates, Fonts
  const [presets, setPresets] = useState<any[]>([]);
  const [savedTemplates, setSavedTemplates] = useState<any[]>([]);
  const [templatesExpanded, setTemplatesExpanded] = useState<boolean>(true);
  const [previewSolicitudPhoto, setPreviewSolicitudPhoto] = useState<boolean>(true);
  const [showPhotoEditModal, setShowPhotoEditModal] = useState<boolean>(false);
  const [updatingPhoto, setUpdatingPhoto] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [approvingPhoto, setApprovingPhoto] = useState<boolean>(false);
  const [deletingTemplateId, setDeletingTemplateId] = useState<string | number | null>(null);
  const [savedFonts, setSavedFonts] = useState<any[]>([]);
  const [presetName, setPresetName] = useState('');
  const [showPresetModal, setShowPresetModal] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [showFontModal, setShowFontModal] = useState(false);
  const [showGenerateStatusModal, setShowGenerateStatusModal] = useState(false);
  const [generateTargetStatus, setGenerateTargetStatus] = useState<string>('En impresión');
  const [generateStatusNote, setGenerateStatusNote] = useState<string>('');
  const [filterQueueStatus, setFilterQueueStatus] = useState<string>('Todos');

  useEffect(() => {
    fetchData();
    loadSupabaseData();
    const onSolicitudesUpdated = () => {
      fetchData();
    };
    window.addEventListener('solicitudes_updated', onSolicitudesUpdated);
    return () => window.removeEventListener('solicitudes_updated', onSolicitudesUpdated);
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      // 1. Consultar solicitudes habilitadas en cola de emisión ('Aprobada', 'Aceptada', 'En impresión', 'Lista para entrega')
      const solicitudesMap: Record<number, any> = {};
      try {
        const { data: solData } = await supabase
          .from('solicitudes_carnet')
          .select('*')
          .in('estado_solicitud', [...CARNET_QUEUE_ACTIVE_STATUSES])
          .order('fecha_solicitud', { ascending: false });

        if (solData) {
          solData.forEach((sol) => {
            const sid = Number(sol.socorrista_id);
            if (sid && !solicitudesMap[sid]) {
              solicitudesMap[sid] = sol;
            }
          });
        }
      } catch (e) {}

      // Fallback: consultar solicitudes habilitadas guardadas en configuracion
      try {
        const { data: backupSols } = await supabase
          .from('configuracion')
          .select('clave, valor')
          .like('clave', 'solicitud_carnet_%');

        if (backupSols) {
          backupSols.forEach((row) => {
            try {
              const sol = JSON.parse(row.valor);
              const sid = Number(sol?.socorrista_id || 0);
              const isEligible = (CARNET_QUEUE_ACTIVE_STATUSES as readonly string[]).includes(
                String(sol?.estado_solicitud || '')
              );
              if (sid && isEligible && !solicitudesMap[sid]) {
                solicitudesMap[sid] = { ...sol, backup_key: row.clave };
              }
            } catch (err) {}
          });
        }
      } catch (backupErr) {}

      const acceptedSocorristaIds = Object.keys(solicitudesMap)
        .map((idStr) => Number(idStr))
        .filter((id) => !Number.isNaN(id) && id > 0);

      // Si no hay solicitudes aceptadas, no mostrar socorristas en Generar Carnet
      if (acceptedSocorristaIds.length === 0) {
        setSocorristas([]);
        setSelectedSocorrista(null);
        return;
      }

      let data: any[] | null = null;
      const primarySocRes = await supabase
        .from('socorristas')
        .select('*, seccionales!socorristas_seccional_id_fkey(nombre)')
        .in('id', acceptedSocorristaIds);

      if (primarySocRes.error) {
        const fallbackSocRes = await supabase
          .from('socorristas')
          .select('*')
          .in('id', acceptedSocorristaIds);
        if (fallbackSocRes.error) throw fallbackSocRes.error;
        const { data: secList } = await supabase.from('seccionales').select('id, nombre');
        const secMap: Record<number, string> = {};
        (secList || []).forEach((sec: any) => {
          secMap[Number(sec.id)] = sec.nombre;
        });
        data = (fallbackSocRes.data || []).map((row: any) => ({
          ...row,
          seccionales: row.seccional_id ? { nombre: secMap[Number(row.seccional_id)] || 'N/A' } : null,
        }));
      } else {
        data = primarySocRes.data || [];
      }

      // Consultar especialidades / cargos secundarios de respaldo en configuracion solo para los aceptados
      const cargosBackupMap: Record<number, string[]> = {};
      try {
        const backupKeys = acceptedSocorristaIds.flatMap((id) => [
          `socorrista_especialidades_${id}`,
          `socorrista_cargos_${id}`,
        ]);
        const { data: cargosBackupRows } = await supabase
          .from('configuracion')
          .select('clave, valor')
          .in('clave', backupKeys);
        if (cargosBackupRows) {
          cargosBackupRows.forEach((row) => {
            if (!row.valor) return;
            const isEspKey = row.clave.startsWith('socorrista_especialidades_');
            const idStr = row.clave.replace('socorrista_especialidades_', '').replace('socorrista_cargos_', '');
            const idNum = Number(idStr);
            if (!Number.isNaN(idNum)) {
              const parsed = parseCargosSecundarios(row.valor);
              if (parsed.length > 0 && (isEspKey || !cargosBackupMap[idNum]?.length)) {
                cargosBackupMap[idNum] = parsed;
              }
            }
          });
        }
      } catch (e) {}

      const mappedData = (data || [])
        .filter((s) => Boolean(solicitudesMap[Number(s.id)]))
        .map((s) => {
          let seccional_nombre = 'N/A';
          if (s.seccionales) {
            if (Array.isArray(s.seccionales)) {
              seccional_nombre = s.seccionales[0]?.nombre || 'N/A';
            } else {
              seccional_nombre = (s.seccionales as any).nombre || 'N/A';
            }
          }
          const directEsp = parseEspecialidades(s.especialidades, s.cargos_secundarios);
          const resolvedEsp = directEsp.length > 0 ? directEsp : (cargosBackupMap[s.id] || []);
          const acceptedSol = solicitudesMap[Number(s.id)];
          return {
            ...s,
            seccional_nombre,
            especialidades: resolvedEsp,
            cargos_secundarios: resolvedEsp,
            foto_url: s.foto_url || acceptedSol?.foto_url || null,
            solicitud: acceptedSol,
          };
        });

      setSocorristas(mappedData);
      setSelectedSocorrista((prev: any) => {
        if (!prev) return null;
        return mappedData.find((item) => item.id === prev.id) || null;
      });
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const loadSupabaseData = async () => {
    try {
      const { data: presetsData, error: presetsError } = await supabase.from('presets').select('*');
      if (presetsError) console.warn('Error loading presets:', presetsError);
      else if (presetsData) setPresets(presetsData);
    } catch (e) { console.warn(e); }

    try {
      const { data: templatesData, error: templatesError } = await supabase.from('templates').select('*');
      if (templatesError) console.warn('Error loading templates:', templatesError);
      else if (templatesData) setSavedTemplates(templatesData);
    } catch (e) { console.warn(e); }

    try {
      const { data: fontsData, error: fontsError } = await supabase.from('fonts').select('*');
      if (fontsError) console.warn('Error loading fonts:', fontsError);
      else if (fontsData) setSavedFonts(fontsData);
    } catch (e) { console.warn(e); }

    try {
      const cat = await loadCargosCatalog();
      if (cat.especialidades?.length) {
        setEspecialidadesCatalog(cat.especialidades);
      }
    } catch {}

    let defaultLayoutLoaded: any = null;
    try {
      const localDef = localStorage.getItem(DEFAULT_CARNET_LAYOUT_CONFIG_KEY);
      if (localDef) defaultLayoutLoaded = JSON.parse(localDef);
    } catch {}

    try {
      const { data: configRows } = await supabase
        .from('configuracion')
        .select('clave, valor')
        .in('clave', ['verificacion_fields', 'qr_base_url', 'qr_link_format', DEFAULT_CARNET_LAYOUT_CONFIG_KEY]);
      if (configRows) {
        configRows.forEach(row => {
          if (row.clave === 'verificacion_fields' && row.valor) {
            try {
              const parsed = JSON.parse(row.valor);
              setSystemVerificationFields(parsed);
              setVerificationFields(parsed);
            } catch (e) {}
          }
          if (row.clave === 'qr_base_url' && row.valor) {
            setQrBaseUrl(row.valor);
          }
          if (row.clave === 'qr_link_format' && row.valor) {
            setQrLinkFormat(row.valor);
          }
          if (row.clave === DEFAULT_CARNET_LAYOUT_CONFIG_KEY && row.valor) {
            try {
              defaultLayoutLoaded = JSON.parse(row.valor);
            } catch (e) {}
          }
        });
      }
    } catch (e) { console.warn(e); }

    try {
      const res = await fetch(getApiUrl('/api/configuracion'));
      if (res.ok) {
        const confObj = await res.json();
        if (confObj.verificacion_fields) {
          try {
            const parsed = typeof confObj.verificacion_fields === 'string' ? JSON.parse(confObj.verificacion_fields) : confObj.verificacion_fields;
            setSystemVerificationFields(parsed);
            setVerificationFields(parsed);
          } catch (e) {}
        }
        if (confObj.qr_base_url) setQrBaseUrl(confObj.qr_base_url);
        if (confObj.qr_link_format) setQrLinkFormat(confObj.qr_link_format);
        if (!defaultLayoutLoaded && confObj[DEFAULT_CARNET_LAYOUT_CONFIG_KEY]) {
          try {
            defaultLayoutLoaded = JSON.parse(confObj[DEFAULT_CARNET_LAYOUT_CONFIG_KEY]);
          } catch (e) {}
        }
      }
    } catch (e) {}

    if (defaultLayoutLoaded) {
      applyAdjustments(defaultLayoutLoaded);
    }
  };

  const buildLayoutConfigSnapshot = (includePerSocorrista = false) => ({
    templateUrl: currentTemplateUrl,
    customFontName,
    fontSizeNames, fontColorNames, posNamesX, posNamesY,
    fontSizeLastNames, fontColorLastNames, posLastNamesX, posLastNamesY,
    fontSizeCargo, fontColorCargo, bgColorCargo, borderRadiusCargo, posCargoX, posCargoY, showBgCargo, bgCargoWidth, bgCargoHeight,
    cargoSuperiorSource, cargoSuperiorCustom, cargoSuperiorAlign, cargoSuperiorUppercase,
    showSubCargo, subCargoSource, subCargoCustom, subCargoAlign, subCargoUppercase, subCargoBold,
    fontSizeSubCargo, fontColorSubCargo, posSubCargoX, posSubCargoY,
    showCargoSecundario, fontSizeCargoSecundario, fontColorCargoSecundario, cargoSecundarioSeparator, cargoSecundarioGap,
    showEspecialidades, espDefaultVariant, espBgColor, espTextColor, espBorderColor, espOutlineTextColor,
    espStyleByName, posEspX, posEspY, fontSizeEsp, espPaddingX, espPaddingY, espGap, espBorderRadius, espBorderWidth, espUppercase,
    ...(includePerSocorrista ? { selectedEspecialidades } : {}),
    showVencimiento, vencimientoText, fontSizeVencimiento, fontColorVencimiento, posVencimientoX, posVencimientoY,
    showCargoAdminLegacy,
    fontSizeCargoAdmin, fontColorCargoAdmin, bgColorCargoAdmin, borderRadiusCargoAdmin, posCargoAdminX, posCargoAdminY, showBgCargoAdmin, bgCargoAdminWidth, bgCargoAdminHeight,
    fontSizeSeccional, fontColorSeccional, posSeccionalX, posSeccionalY,
    fontSizeDui, fontColorDui, posDuiX, posDuiY,
    fontSizeCarnet, fontColorCarnet, posCarnetX, posCarnetY,
    showMotorista, fontSizeMotorista, fontColorMotorista, posMotoristaX, posMotoristaY, showBgMotorista, bgColorMotorista, borderRadiusMotorista, bgMotoristaWidth, bgMotoristaHeight,
    showQR, qrSize, posQrX, posQrY, qrBaseUrl, qrLinkFormat,
    photoSize, posPhotoX, posPhotoY,
    verificationMode, verificationFields,
  });

  const saveDefaultCarnetConfig = async () => {
    setSavingDefaultConfig(true);
    setSaveFeedback(null);
    const configObj = buildLayoutConfigSnapshot(false);
    const serialized = JSON.stringify(configObj);
    try {
      localStorage.setItem(DEFAULT_CARNET_LAYOUT_CONFIG_KEY, serialized);
    } catch {}
    try {
      const { data: existing } = await supabase
        .from('configuracion')
        .select('id')
        .eq('clave', DEFAULT_CARNET_LAYOUT_CONFIG_KEY)
        .maybeSingle();
      if (existing) {
        await supabase.from('configuracion').update({ valor: serialized }).eq('id', existing.id);
      } else {
        await supabase.from('configuracion').insert({ clave: DEFAULT_CARNET_LAYOUT_CONFIG_KEY, valor: serialized });
      }
      try {
        await fetch(getApiUrl('/api/configuracion'), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [DEFAULT_CARNET_LAYOUT_CONFIG_KEY]: serialized }),
        });
      } catch {}
      setSaveFeedback({
        type: 'success',
        text: 'Configuración de plantilla, cargos y estilos de especialidades guardada como predeterminada.',
      });
    } catch (err: any) {
      console.error('Error guardando configuración predeterminada de carnet:', err);
      setSaveFeedback({
        type: 'error',
        text: 'No se pudo guardar en la nube, pero se guardó en este navegador.',
      });
    } finally {
      setSavingDefaultConfig(false);
    }
  };

  const applyVerticalTemplateLayoutPreset = () => {
    setCargoSuperiorSource('auto');
    setCargoSuperiorAlign('left');
    setCargoSuperiorUppercase(true);
    setShowBgCargo(false);
    setFontSizeCargo(54);
    setFontColorCargo('#FFFFFF');
    setPosCargoX(8);
    setPosCargoY(13);

    setShowSubCargo(true);
    setSubCargoSource('cargo_institucional');
    setSubCargoAlign('left');
    setSubCargoUppercase(false);
    setSubCargoBold(false);
    setFontSizeSubCargo(30);
    setFontColorSubCargo('#FFFFFF');
    setPosSubCargoX(8);
    setPosSubCargoY(19);

    setPhotoSize(21);
    setPosPhotoX(50);
    setPosPhotoY(31);

    setFontSizeNames(46);
    setFontColorNames('#111827');
    setPosNamesX(50);
    setPosNamesY(47);

    setFontSizeLastNames(34);
    setFontColorLastNames('#1F2937');
    setPosLastNamesX(50);
    setPosLastNamesY(51);

    setShowEspecialidades(true);
    setEspDefaultVariant('filled');
    setEspBgColor('#166534');
    setEspTextColor('#FFFFFF');
    setEspBorderColor('#166534');
    setEspOutlineTextColor('#166534');
    setPosEspX(50);
    setPosEspY(56);
    setFontSizeEsp(22);
    setEspPaddingX(20);
    setEspPaddingY(7);
    setEspGap(10);
    setEspBorderRadius(999);
    setEspBorderWidth(2.5);

    setShowCargoSecundario(false);
    setShowCargoAdminLegacy(false);
    setShowMotorista(false);

    setFontSizeSeccional(26);
    setFontColorSeccional('#166534');
    setPosSeccionalX(26);
    setPosSeccionalY(63);

    setFontSizeDui(26);
    setFontColorDui('#166534');
    setPosDuiX(17);
    setPosDuiY(67);

    setFontSizeCarnet(26);
    setFontColorCarnet('#166534');
    setPosCarnetX(26);
    setPosCarnetY(71);

    setShowQR(true);
    setQrSize(22);
    setPosQrX(80);
    setPosQrY(67);

    setSaveFeedback({
      type: 'success',
      text: 'Posiciones ajustadas al diseño vertical nuevo. Puedes afinar X/Y y pulsar "Guardar Diseño Predeterminado".',
    });
  };

  const saveVerificationConfig = async (fields: any) => {
    try {
      const { error } = await supabase
        .from('configuracion')
        .upsert({ clave: 'verificacion_fields', valor: JSON.stringify(fields) }, { onConflict: 'clave' });
      if (error) throw error;
    } catch (error) {
      console.error('Error saving verification config:', error);
    }
  };

  const savePreset = async (name: string) => {
    if (!name) return;
    const presetData = buildLayoutConfigSnapshot(false);

    try {
      // Fetch max ID to avoid sequence out of sync errors
      const { data: maxIdData } = await supabase
        .from('presets')
        .select('id')
        .order('id', { ascending: false })
        .limit(1);
        
      let nextId = undefined;
      if (maxIdData && maxIdData.length > 0 && typeof maxIdData[0].id === 'number') {
        nextId = maxIdData[0].id + 1;
      }

      const { data, error } = await supabase
        .from('presets')
        .insert({ ...(nextId ? { id: nextId } : {}), nombre: name, configuracion: presetData })
        .select();
      
      if (error) throw error;
      if (data) setPresets([...presets, data[0]]);
      setShowPresetModal(false);
      setPresetName('');
      setSaveFeedback({ type: 'success', text: `Preset "${name}" guardado correctamente.` });
    } catch (error) {
      console.error('Error saving preset:', error);
      setSaveFeedback({ type: 'error', text: 'Error al guardar el preset.' });
    }
  };

  const applyPreset = (preset: any) => {
    applyAdjustments(preset.configuracion);
    setShowPresetModal(false);
  };

  // Carga y aplica todos los ajustes guardados de un carnet específico o preset
  const applyAdjustments = (config: any) => {
    if (!config) return;
    if (config.customFontName) setCustomFontName(config.customFontName);
    if (config.fontSizeNames !== undefined) setFontSizeNames(config.fontSizeNames);
    if (config.fontColorNames) setFontColorNames(config.fontColorNames);
    if (config.posNamesX !== undefined) setPosNamesX(config.posNamesX);
    if (config.posNamesY !== undefined) setPosNamesY(config.posNamesY);

    if (config.fontSizeLastNames !== undefined) setFontSizeLastNames(config.fontSizeLastNames);
    if (config.fontColorLastNames) setFontColorLastNames(config.fontColorLastNames);
    if (config.posLastNamesX !== undefined) setPosLastNamesX(config.posLastNamesX);
    if (config.posLastNamesY !== undefined) setPosLastNamesY(config.posLastNamesY);

    if (config.fontSizeCargo !== undefined) setFontSizeCargo(config.fontSizeCargo);
    if (config.fontColorCargo) setFontColorCargo(config.fontColorCargo);
    if (config.bgColorCargo) setBgColorCargo(config.bgColorCargo);
    if (config.borderRadiusCargo !== undefined) setBorderRadiusCargo(config.borderRadiusCargo);
    if (config.posCargoX !== undefined) setPosCargoX(config.posCargoX);
    if (config.posCargoY !== undefined) setPosCargoY(config.posCargoY);
    if (config.showBgCargo !== undefined) setShowBgCargo(config.showBgCargo);
    if (config.bgCargoWidth !== undefined) setBgCargoWidth(config.bgCargoWidth);
    if (config.bgCargoHeight !== undefined) setBgCargoHeight(config.bgCargoHeight);

    if (config.cargoSuperiorSource) setCargoSuperiorSource(config.cargoSuperiorSource);
    if (config.cargoSuperiorCustom !== undefined) setCargoSuperiorCustom(config.cargoSuperiorCustom);
    if (config.cargoSuperiorAlign) setCargoSuperiorAlign(config.cargoSuperiorAlign);
    if (config.cargoSuperiorUppercase !== undefined) setCargoSuperiorUppercase(config.cargoSuperiorUppercase);

    if (config.showSubCargo !== undefined) setShowSubCargo(config.showSubCargo);
    if (config.subCargoSource) setSubCargoSource(config.subCargoSource);
    if (config.subCargoCustom !== undefined) setSubCargoCustom(config.subCargoCustom);
    if (config.subCargoAlign) setSubCargoAlign(config.subCargoAlign);
    if (config.subCargoUppercase !== undefined) setSubCargoUppercase(config.subCargoUppercase);
    if (config.subCargoBold !== undefined) setSubCargoBold(config.subCargoBold);
    if (config.fontSizeSubCargo !== undefined) setFontSizeSubCargo(config.fontSizeSubCargo);
    if (config.fontColorSubCargo) setFontColorSubCargo(config.fontColorSubCargo);
    if (config.posSubCargoX !== undefined) setPosSubCargoX(config.posSubCargoX);
    if (config.posSubCargoY !== undefined) setPosSubCargoY(config.posSubCargoY);

    if (config.showCargoSecundario !== undefined) setShowCargoSecundario(config.showCargoSecundario);
    if (config.fontSizeCargoSecundario !== undefined) setFontSizeCargoSecundario(config.fontSizeCargoSecundario);
    if (config.fontColorCargoSecundario) setFontColorCargoSecundario(config.fontColorCargoSecundario);
    if (config.cargoSecundarioSeparator !== undefined) setCargoSecundarioSeparator(config.cargoSecundarioSeparator);
    if (config.cargoSecundarioGap !== undefined) setCargoSecundarioGap(config.cargoSecundarioGap);

    if (config.showEspecialidades !== undefined) setShowEspecialidades(config.showEspecialidades);
    if (config.espDefaultVariant) setEspDefaultVariant(config.espDefaultVariant);
    if (config.espBgColor) setEspBgColor(config.espBgColor);
    if (config.espTextColor) setEspTextColor(config.espTextColor);
    if (config.espBorderColor) setEspBorderColor(config.espBorderColor);
    if (config.espOutlineTextColor) setEspOutlineTextColor(config.espOutlineTextColor);
    if (config.espStyleByName && typeof config.espStyleByName === 'object') setEspStyleByName(config.espStyleByName);
    if (Array.isArray(config.selectedEspecialidades)) {
      setSelectedEspecialidades(config.selectedEspecialidades.slice(0, MAX_CARNET_ESPECIALIDADES));
    }
    if (config.posEspX !== undefined) setPosEspX(config.posEspX);
    if (config.posEspY !== undefined) setPosEspY(config.posEspY);
    if (config.fontSizeEsp !== undefined) setFontSizeEsp(config.fontSizeEsp);
    if (config.espPaddingX !== undefined) setEspPaddingX(config.espPaddingX);
    if (config.espPaddingY !== undefined) setEspPaddingY(config.espPaddingY);
    if (config.espGap !== undefined) setEspGap(config.espGap);
    if (config.espBorderRadius !== undefined) setEspBorderRadius(config.espBorderRadius);
    if (config.espBorderWidth !== undefined) setEspBorderWidth(config.espBorderWidth);
    if (config.espUppercase !== undefined) setEspUppercase(config.espUppercase);

    if (config.showVencimiento !== undefined) setShowVencimiento(config.showVencimiento);
    if (config.vencimientoText !== undefined) setVencimientoText(config.vencimientoText);
    if (config.fontSizeVencimiento !== undefined) setFontSizeVencimiento(config.fontSizeVencimiento);
    if (config.fontColorVencimiento) setFontColorVencimiento(config.fontColorVencimiento);
    if (config.posVencimientoX !== undefined) setPosVencimientoX(config.posVencimientoX);
    if (config.posVencimientoY !== undefined) setPosVencimientoY(config.posVencimientoY);

    if (config.showCargoAdminLegacy !== undefined) setShowCargoAdminLegacy(config.showCargoAdminLegacy);
    if (config.fontSizeCargoAdmin !== undefined) setFontSizeCargoAdmin(config.fontSizeCargoAdmin);
    if (config.fontColorCargoAdmin) setFontColorCargoAdmin(config.fontColorCargoAdmin);
    if (config.bgColorCargoAdmin) setBgColorCargoAdmin(config.bgColorCargoAdmin);
    if (config.borderRadiusCargoAdmin !== undefined) setBorderRadiusCargoAdmin(config.borderRadiusCargoAdmin);
    if (config.posCargoAdminX !== undefined) setPosCargoAdminX(config.posCargoAdminX);
    if (config.posCargoAdminY !== undefined) setPosCargoAdminY(config.posCargoAdminY);
    if (config.showBgCargoAdmin !== undefined) setShowBgCargoAdmin(config.showBgCargoAdmin);
    if (config.bgCargoAdminWidth !== undefined) setBgCargoAdminWidth(config.bgCargoAdminWidth);
    if (config.bgCargoAdminHeight !== undefined) setBgCargoAdminHeight(config.bgCargoAdminHeight);

    if (config.fontSizeSeccional !== undefined) setFontSizeSeccional(config.fontSizeSeccional);
    if (config.fontColorSeccional) setFontColorSeccional(config.fontColorSeccional);
    if (config.posSeccionalX !== undefined) setPosSeccionalX(config.posSeccionalX);
    if (config.posSeccionalY !== undefined) setPosSeccionalY(config.posSeccionalY);

    if (config.fontSizeDui !== undefined) setFontSizeDui(config.fontSizeDui);
    if (config.fontColorDui) setFontColorDui(config.fontColorDui);
    if (config.posDuiX !== undefined) setPosDuiX(config.posDuiX);
    if (config.posDuiY !== undefined) setPosDuiY(config.posDuiY);

    if (config.fontSizeCarnet !== undefined) setFontSizeCarnet(config.fontSizeCarnet);
    if (config.fontColorCarnet) setFontColorCarnet(config.fontColorCarnet);
    if (config.posCarnetX !== undefined) setPosCarnetX(config.posCarnetX);
    if (config.posCarnetY !== undefined) setPosCarnetY(config.posCarnetY);

    if (config.showMotorista !== undefined) setShowMotorista(config.showMotorista);
    if (config.fontSizeMotorista !== undefined) setFontSizeMotorista(config.fontSizeMotorista);
    if (config.fontColorMotorista) setFontColorMotorista(config.fontColorMotorista);
    if (config.posMotoristaX !== undefined) setPosMotoristaX(config.posMotoristaX);
    if (config.posMotoristaY !== undefined) setPosMotoristaY(config.posMotoristaY);
    if (config.showBgMotorista !== undefined) setShowBgMotorista(config.showBgMotorista);
    if (config.bgColorMotorista) setBgColorMotorista(config.bgColorMotorista);
    if (config.borderRadiusMotorista !== undefined) setBorderRadiusMotorista(config.borderRadiusMotorista);
    if (config.bgMotoristaWidth !== undefined) setBgMotoristaWidth(config.bgMotoristaWidth);
    if (config.bgMotoristaHeight !== undefined) setBgMotoristaHeight(config.bgMotoristaHeight);

    if (config.qrSize !== undefined) setQrSize(config.qrSize);
    if (config.posQrX !== undefined) setPosQrX(config.posQrX);
    if (config.posQrY !== undefined) setPosQrY(config.posQrY);
    if (config.showQR !== undefined) setShowQR(config.showQR);
    if (config.photoSize !== undefined) setPhotoSize(config.photoSize);
    if (config.posPhotoX !== undefined) setPosPhotoX(config.posPhotoX);
    if (config.posPhotoY !== undefined) setPosPhotoY(config.posPhotoY);

    if (config.verificationMode) setVerificationMode(config.verificationMode);
    if (config.verificationFields) setVerificationFields(config.verificationFields);

    if (config.templateUrl) {
      setCurrentTemplateUrl(config.templateUrl);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => setTemplateImage(img);
      img.src = config.templateUrl;
    }
  };

  // Al seleccionar un socorrista, cargar sus especialidades y ajustes previos si existen
  const handleSelectSocorrista = async (socorrista: any) => {
    setSelectedSocorrista(socorrista);
    setPreviewSolicitudPhoto(false);
    setLoadedSocorristaAjustes(false);

    // Pre-cargar hasta 4 especialidades del expediente del socorrista
    const socEspList = parseEspecialidades(socorrista.especialidades, socorrista.cargos_secundarios).slice(
      0,
      MAX_CARNET_ESPECIALIDADES
    );
    const initialChips: CarnetEspecialidadItem[] = socEspList.map((label) => {
      const savedStyle = espStyleByName[label.toLowerCase()];
      return savedStyle ? { label, ...savedStyle } : { label };
    });
    setSelectedEspecialidades(initialChips);

    let loadedConfig: any = null;

    // 1. Consultar localStorage
    try {
      const local = localStorage.getItem(`carnet_ajustes_${socorrista.id}`);
      if (local) {
        loadedConfig = JSON.parse(local);
      }
    } catch (e) {}

    // 2. Consultar SQLite del backend
    try {
      const res = await fetch(getApiUrl('/api/configuracion'));
      if (res.ok) {
        const confObj = await res.json();
        const key = `carnet_ajustes_${socorrista.id}`;
        if (confObj[key]) {
          try {
            loadedConfig = JSON.parse(confObj[key]);
          } catch (e) {}
        }
      }
    } catch (e) {}

    // 3. Fallback a Supabase
    if (!loadedConfig) {
      try {
        const { data: row } = await supabase
          .from('configuracion')
          .select('valor')
          .eq('clave', `carnet_ajustes_${socorrista.id}`)
          .maybeSingle();
        if (row?.valor) {
          try {
            loadedConfig = JSON.parse(row.valor);
          } catch (e) {}
        }
      } catch (e) {}
    }

    if (loadedConfig) {
      applyAdjustments(loadedConfig);
      if (!Array.isArray(loadedConfig.selectedEspecialidades)) {
        setSelectedEspecialidades(initialChips);
      }
      setLoadedSocorristaAjustes(true);
    }
  };

  const deletePreset = async (id: string) => {
    try {
      const { error } = await supabase
        .from('presets')
        .delete()
        .eq('id', id);
      if (error) throw error;
      setPresets(presets.filter(p => p.id !== id));
    } catch (error) {
      console.error('Error deleting preset:', error);
    }
  };

  const handleTemplateUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => setTemplateImage(img);
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);

      // Save to Supabase
      try {
        const optimizedTemplate = await optimizeImageForUpload(file, {
          profile: 'template',
          modulo: 'plantillas',
          bucketId: 'assets',
        });
        const fileExt = getExtensionFromFile(optimizedTemplate, 'png');
        const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
        const filePath = `templates/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('assets')
          .upload(filePath, optimizedTemplate, {
            contentType: optimizedTemplate.type || undefined,
          });

        if (uploadError) throw uploadError;

        const { data: { publicUrl } } = supabase.storage
          .from('assets')
          .getPublicUrl(filePath);

        // Fetch max ID to avoid sequence out of sync errors
        const { data: maxIdData } = await supabase
          .from('templates')
          .select('id')
          .order('id', { ascending: false })
          .limit(1);
          
        let nextId = undefined;
        if (maxIdData && maxIdData.length > 0 && typeof maxIdData[0].id === 'number') {
          nextId = maxIdData[0].id + 1;
        }

        const { data, error: dbError } = await supabase
          .from('templates')
          .insert({ ...(nextId ? { id: nextId } : {}), nombre: file.name, url: publicUrl })
          .select();

        if (dbError) throw dbError;
        setCurrentTemplateUrl(publicUrl);
        if (data) setSavedTemplates([...savedTemplates, data[0]]);
      } catch (error) {
        console.error('Error uploading template:', error);
      }
    }
  };

  const handleFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const fontName = file.name.split('.')[0];
      const reader = new FileReader();
      reader.onload = async (event) => {
        const fontData = event.target?.result as ArrayBuffer;
        const fontFace = new FontFace(fontName, fontData);
        try {
          const loadedFace = await fontFace.load();
          document.fonts.add(loadedFace);
          setCustomFontName(fontName);
          
          // Save to Supabase
          const fileExt = file.name.split('.').pop();
          const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
          const filePath = `fonts/${fileName}`;

          const { error: uploadError } = await supabase.storage
            .from('assets')
            .upload(filePath, file);

          if (uploadError) throw uploadError;

          const { data: { publicUrl } } = supabase.storage
            .from('assets')
            .getPublicUrl(filePath);

          // Fetch max ID to avoid sequence out of sync errors
          const { data: maxIdData } = await supabase
            .from('fonts')
            .select('id')
            .order('id', { ascending: false })
            .limit(1);
            
          let nextId = undefined;
          if (maxIdData && maxIdData.length > 0 && typeof maxIdData[0].id === 'number') {
            nextId = maxIdData[0].id + 1;
          }

          const { data, error: dbError } = await supabase
            .from('fonts')
            .insert({ ...(nextId ? { id: nextId } : {}), nombre: fontName, url: publicUrl })
            .select();

          if (dbError) throw dbError;
          if (data) setSavedFonts([...savedFonts, data[0]]);
        } catch (err) {
          console.error('Error loading font:', err);
          alert('Error al cargar la fuente');
        }
      };
      reader.readAsArrayBuffer(file);
    }
  };

  const loadSavedTemplate = (url: string) => {
    setCurrentTemplateUrl(url);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => setTemplateImage(img);
    img.src = url;
  };

  const deleteSavedTemplate = async (templateId: any, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('¿Deseas eliminar esta plantilla guardada del mosaico?')) return;
    setDeletingTemplateId(templateId);
    try {
      const { error } = await supabase.from('templates').delete().eq('id', templateId);
      if (error) throw error;
      setSavedTemplates(prev => prev.filter(t => t.id !== templateId));
    } catch (err: any) {
      console.warn('Error eliminando plantilla:', err);
      setSavedTemplates(prev => prev.filter(t => t.id !== templateId));
    } finally {
      setDeletingTemplateId(null);
    }
  };

  const handleAprobarFotoSolicitud = async () => {
    if (!selectedSocorrista || !selectedSocorrista.solicitud?.foto_url) return;
    const newFoto = selectedSocorrista.solicitud.foto_url;
    
    if (!confirm(`¿Aprobar e incorporar esta nueva fotografía al perfil y carnet de ${selectedSocorrista.primer_nombre} ${selectedSocorrista.primer_apellido}?`)) return;

    setApprovingPhoto(true);
    try {
      // 1. Actualizar foto_url en socorristas (Supabase)
      const { error: supaErr } = await supabase
        .from('socorristas')
        .update({ foto_url: newFoto })
        .eq('id', selectedSocorrista.id);

      if (supaErr) console.warn('Aviso actualizando foto en Supabase:', supaErr);

      // 2. Actualizar foto_url en backend SQLite
      try {
        await fetch(getApiUrl(`/api/socorristas/${selectedSocorrista.id}`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ foto_url: newFoto })
        });
      } catch (e) {}

      // 3. Marcar solicitud como 'Aprobada' en solicitudes_carnet
      try {
        await supabase
          .from('solicitudes_carnet')
          .update({ estado_solicitud: 'Aprobada' })
          .eq('socorrista_id', selectedSocorrista.id);
      } catch (e) {}

      // 4. Actualizar respaldo en configuracion si existe
      if (selectedSocorrista.solicitud.backup_key) {
        try {
          await supabase
            .from('configuracion')
            .delete()
            .eq('clave', selectedSocorrista.solicitud.backup_key);
        } catch (e) {}
      }

      // 5. Actualizar estado local inmediatamente
      const updatedSoc = {
        ...selectedSocorrista,
        foto_url: newFoto,
        solicitud: null
      };

      setSelectedSocorrista(updatedSoc);
      setPreviewSolicitudPhoto(false);

      // Actualizar en la lista de socorristas
      setSocorristas(prev => prev.map(s => s.id === updatedSoc.id ? { ...s, foto_url: newFoto, solicitud: null } : s));

      // Registrar actividad
      await logActivity('Aprobó fotografía de solicitud de carnet', 'Socorrista', selectedSocorrista.id, {
        socorrista: `${selectedSocorrista.primer_nombre} ${selectedSocorrista.primer_apellido}`,
        carnet: selectedSocorrista.carnet
      });

      alert('¡Fotografía aprobada exitosamente! Se ha asignado al perfil y carnet del socorrista.');
    } catch (err: any) {
      console.error('Error aprobando fotografía:', err);
      alert('Error al aprobar la fotografía: ' + (err.message || 'Error de conexión'));
    } finally {
      setApprovingPhoto(false);
    }
  };

  const handleRechazarSolicitudFoto = async () => {
    if (!selectedSocorrista || !selectedSocorrista.solicitud) return;
    if (!confirm('¿Deseas rechazar esta solicitud de carnet y descartar la fotografía enviada?')) return;

    try {
      // 1. Marcar como Rechazada en Supabase
      try {
        await supabase
          .from('solicitudes_carnet')
          .update({ estado_solicitud: 'Rechazada' })
          .eq('socorrista_id', selectedSocorrista.id);
      } catch (e) {}

      // 2. Eliminar respaldo en configuracion
      if (selectedSocorrista.solicitud.backup_key) {
        try {
          await supabase
            .from('configuracion')
            .delete()
            .eq('clave', selectedSocorrista.solicitud.backup_key);
        } catch (e) {}
      }

      // 3. Actualizar estado local
      const updatedSoc = {
        ...selectedSocorrista,
        solicitud: null
      };

      setSelectedSocorrista(updatedSoc);
      setPreviewSolicitudPhoto(false);
      setSocorristas(prev => prev.map(s => s.id === updatedSoc.id ? { ...s, solicitud: null } : s));

      alert('La solicitud ha sido rechazada. Se mantendrá la fotografía oficial previa del socorrista.');
    } catch (err) {
      console.error('Error rechazando solicitud:', err);
      alert('Error al rechazar solicitud.');
    }
  };

  const loadSavedFont = async (font: any) => {
    try {
      const fontFace = new FontFace(font.nombre, `url(${font.url})`);
      const loadedFace = await fontFace.load();
      document.fonts.add(loadedFace);
      setCustomFontName(font.nombre);
      setShowFontModal(false);
    } catch (error) {
      console.error('Error loading saved font:', error);
    }
  };

  const resolveCargoTextForSlot = (
    soc: any,
    source: CargoSlotSource,
    customText: string,
    slotRole: 'superior' | 'sub'
  ): string => {
    if (!soc || source === 'none') return '';
    if (source === 'custom') return (customText || '').trim();
    if (source === 'cargo_jdn') return (soc.cargo_jdn || '').trim();
    if (source === 'segundo_cargo_admin') return (soc.segundo_cargo_administrativo || '').trim();
    if (source === 'cargo_admin') return (soc.cargo_administrativo || '').trim();
    if (source === 'cargo_institucional') return (soc.cargo_institucional || '').trim();
    if (source === 'primera_especialidad') {
      const list = selectedEspecialidades.length > 0
        ? selectedEspecialidades.map((e) => e.label)
        : parseEspecialidades(soc.especialidades, soc.cargos_secundarios);
      return (list[0] || '').trim();
    }
    // 'auto'
    if (slotRole === 'superior') {
      return (
        (soc.cargo_jdn || '').trim() ||
        (soc.segundo_cargo_administrativo || '').trim() ||
        (soc.cargo_administrativo || '').trim() ||
        (soc.cargo_institucional || 'SOCORRISTA').trim()
      );
    }
    // sub-cargo auto: muestra cargo institucional si no es igual al superior
    return (soc.cargo_institucional || '').trim();
  };

  const resolveChipStyle = (chip: CarnetEspecialidadItem): CarnetEspecialidadStyle => {
    const byName = espStyleByName[chip.label.toLowerCase()];
    const variant = chip.variant || byName?.variant || espDefaultVariant;
    const bgColor = chip.bgColor || byName?.bgColor || espBgColor;
    const borderColor = chip.borderColor || byName?.borderColor || espBorderColor;
    const textColor =
      chip.textColor ||
      byName?.textColor ||
      (variant === 'outline' ? espOutlineTextColor : espTextColor);
    return { variant, bgColor, textColor, borderColor };
  };

  const handleAddEspecialidadChip = (labelRaw: string) => {
    const label = labelRaw.trim();
    if (!label) return;
    if (selectedEspecialidades.length >= MAX_CARNET_ESPECIALIDADES) return;
    if (selectedEspecialidades.some((item) => item.label.toLowerCase() === label.toLowerCase())) return;
    const savedStyle = espStyleByName[label.toLowerCase()];
    setSelectedEspecialidades((prev) => [
      ...prev,
      savedStyle ? { label, ...savedStyle } : { label },
    ]);
  };

  const handleRemoveEspecialidadChip = (idx: number) => {
    setSelectedEspecialidades((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateEspecialidadChipStyle = (
    idx: number,
    patch: Partial<CarnetEspecialidadStyle>
  ) => {
    setSelectedEspecialidades((prev) => {
      const target = prev[idx];
      if (!target) return prev;
      const mergedStyle: CarnetEspecialidadStyle = {
        ...resolveChipStyle(target),
        ...patch,
      };
      // Si se cambia de filled a outline y no pasaron textColor explícito, usar color contorno/outlineTextColor
      if (patch.variant === 'outline' && !patch.textColor) {
        mergedStyle.textColor = espOutlineTextColor;
      } else if (patch.variant === 'filled' && !patch.textColor) {
        mergedStyle.textColor = espTextColor;
      }
      setEspStyleByName((prevMap) => ({
        ...prevMap,
        [target.label.toLowerCase()]: mergedStyle,
      }));
      return prev.map((item, i) => (i === idx ? { ...item, ...mergedStyle } : item));
    });
  };

  useEffect(() => {
    if (templateImage && selectedSocorrista && canvasRef.current) {
      drawCarnet().catch(e => console.error('Error drawing carnet:', e));
    }
  }, [
    templateImage, selectedSocorrista, previewSolicitudPhoto, customFontName, 
    fontSizeNames, fontColorNames, posNamesX, posNamesY,
    fontSizeLastNames, fontColorLastNames, posLastNamesX, posLastNamesY,
    fontSizeCargo, fontColorCargo, bgColorCargo, borderRadiusCargo, posCargoX, posCargoY, showBgCargo, bgCargoWidth, bgCargoHeight,
    cargoSuperiorSource, cargoSuperiorCustom, cargoSuperiorAlign, cargoSuperiorUppercase,
    showSubCargo, subCargoSource, subCargoCustom, subCargoAlign, subCargoUppercase, subCargoBold,
    fontSizeSubCargo, fontColorSubCargo, posSubCargoX, posSubCargoY,
    showCargoSecundario, fontSizeCargoSecundario, fontColorCargoSecundario, cargoSecundarioSeparator, cargoSecundarioGap,
    showEspecialidades, selectedEspecialidades, espDefaultVariant, espBgColor, espTextColor, espBorderColor, espOutlineTextColor,
    espStyleByName, posEspX, posEspY, fontSizeEsp, espPaddingX, espPaddingY, espGap, espBorderRadius, espBorderWidth, espUppercase,
    showVencimiento, vencimientoText, fontSizeVencimiento, fontColorVencimiento, posVencimientoX, posVencimientoY,
    showCargoAdminLegacy,
    fontSizeCargoAdmin, fontColorCargoAdmin, bgColorCargoAdmin, borderRadiusCargoAdmin, posCargoAdminX, posCargoAdminY, showBgCargoAdmin, bgCargoAdminWidth, bgCargoAdminHeight,
    fontSizeSeccional, fontColorSeccional, posSeccionalX, posSeccionalY,
    fontSizeDui, fontColorDui, posDuiX, posDuiY,
    fontSizeCarnet, fontColorCarnet, posCarnetX, posCarnetY,
    showMotorista, fontSizeMotorista, fontColorMotorista, posMotoristaX, posMotoristaY, showBgMotorista, bgColorMotorista, borderRadiusMotorista, bgMotoristaWidth, bgMotoristaHeight,
    showQR, posQrX, posQrY, qrSize,
    photoSize, posPhotoX, posPhotoY
  ]);

  const drawCarnet = async (forPreview = true, forVerification = false) => {
    const canvas = canvasRef.current;
    if (!canvas || !templateImage || !selectedSocorrista) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Set canvas dimensions to match the template
    canvas.width = templateImage.width;
    canvas.height = templateImage.height;

    // Draw background
    ctx.drawImage(templateImage, 0, 0);

    // Draw photo: usar la fotografía aprobada de la solicitud (o la de perfil si se alternó o no trae otra)
    const effectivePhotoUrl = (previewSolicitudPhoto && selectedSocorrista.solicitud?.foto_url)
      ? selectedSocorrista.solicitud.foto_url
      : (selectedSocorrista.foto_url || selectedSocorrista.solicitud?.foto_url || null);
    if (effectivePhotoUrl) {
      try {
        const photo = new Image();
        photo.crossOrigin = "anonymous";
        const loadImg = (src: string) =>
          new Promise<void>((resolve, reject) => {
            photo.onload = () => resolve();
            photo.onerror = reject;
            photo.src = src;
          });

        try {
          await loadImg(effectivePhotoUrl);
        } catch {
          const safeDataUrl = await loadImageSafelyAsDataUrl(
            effectivePhotoUrl,
            selectedSocorrista.foto_url
          );
          if (!safeDataUrl) throw new Error('Could not load photo safely');
          await loadImg(safeDataUrl);
        }

        // Draw circular photo
        const centerX = canvas.width * (posPhotoX / 100);
        const centerY = canvas.height * (posPhotoY / 100);
        const radius = canvas.width * (photoSize / 100);

        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2, true);
        ctx.closePath();
        ctx.clip();

        const size = radius * 2;
        const imgAspect = photo.width / photo.height;
        let drawWidth = size;
        let drawHeight = size;
        let offsetX = 0;
        let offsetY = 0;

        if (imgAspect > 1) {
          drawWidth = size * imgAspect;
          offsetX = (drawWidth - size) / 2;
        } else {
          drawHeight = size / imgAspect;
          offsetY = (drawHeight - size) / 2;
        }

        ctx.drawImage(photo, centerX - radius - offsetX, centerY - radius - offsetY, drawWidth, drawHeight);
        ctx.restore();
      } catch (err) {
        console.error("Error loading socorrista photo", err);
      }
    }

    // Draw text
    ctx.textAlign = 'center';
    
    // Nombres
    ctx.fillStyle = fontColorNames;
    ctx.font = `bold ${fontSizeNames}px "${customFontName}"`;
    const nombres = `${selectedSocorrista.primer_nombre} ${selectedSocorrista.segundo_nombre || ''}`.trim();
    ctx.fillText(nombres.toUpperCase(), canvas.width * (posNamesX / 100), canvas.height * (posNamesY / 100));

    // Apellidos
    ctx.fillStyle = fontColorLastNames;
    ctx.font = `bold ${fontSizeLastNames}px "${customFontName}"`;
    const apellidos = `${selectedSocorrista.primer_apellido} ${selectedSocorrista.segundo_apellido || ''}`.trim();
    ctx.fillText(apellidos.toUpperCase(), canvas.width * (posLastNamesX / 100), canvas.height * (posLastNamesY / 100));

    // 1. Cargo Superior (ej. DIRECTOR DE SECCIONAL o Cargo Institucional / JDN)
    const isMinor = selectedSocorrista.cargo_institucional === 'Aspirante a Socorrista' || selectedSocorrista.dui === 'Menor de edad';
    const rawCargoSuperior = resolveCargoTextForSlot(
      selectedSocorrista,
      cargoSuperiorSource,
      cargoSuperiorCustom,
      'superior'
    );
    const cargoSuperiorDisplay = cargoSuperiorUppercase
      ? rawCargoSuperior.toUpperCase()
      : rawCargoSuperior;

    if (cargoSuperiorDisplay && (!isMinor || cargoSuperiorSource !== 'auto')) {
      const secCargos = parseEspecialidades(
        selectedSocorrista.especialidades,
        selectedSocorrista.cargos_secundarios
      );
      const hasSecCargos = showCargoSecundario && secCargos.length > 0;
      const secText = secCargos.map(c => c.toUpperCase()).join(cargoSecundarioSeparator);

      const boxWidth = canvas.width * (bgCargoWidth / 100);
      const boxHeight = bgCargoHeight;
      const boxY = canvas.height * (posCargoY / 100);
      const boxX = canvas.width * (posCargoX / 100);
      const maxWidthText = cargoSuperiorAlign === 'left'
        ? Math.max(canvas.width - boxX - canvas.width * 0.06, canvas.width * 0.4)
        : cargoSuperiorAlign === 'right'
          ? Math.max(boxX - canvas.width * 0.06, canvas.width * 0.4)
          : boxWidth * 0.94;

      if (showBgCargo) {
        ctx.fillStyle = bgColorCargo;
        ctx.beginPath();
        const rectX =
          cargoSuperiorAlign === 'left'
            ? boxX
            : cargoSuperiorAlign === 'right'
              ? boxX - boxWidth
              : boxX - boxWidth / 2;
        ctx.roundRect(rectX, boxY, boxWidth, boxHeight, borderRadiusCargo);
        ctx.fill();
      }

      ctx.textAlign = cargoSuperiorAlign;
      ctx.textBaseline = 'middle';
      const textCenterY = showBgCargo ? boxY + boxHeight / 2 : boxY;
      if (hasSecCargos) {
        const totalStackH = fontSizeCargo + cargoSecundarioGap + fontSizeCargoSecundario;
        const topY = showBgCargo ? boxY + (boxHeight - totalStackH) / 2 : boxY - fontSizeCargo / 2;
        const principalCenterY = topY + fontSizeCargo / 2;
        const secCenterY = topY + fontSizeCargo + cargoSecundarioGap + fontSizeCargoSecundario / 2;

        ctx.fillStyle = fontColorCargo;
        ctx.font = `bold ${fontSizeCargo}px "${customFontName}"`;
        ctx.fillText(cargoSuperiorDisplay, boxX, principalCenterY, maxWidthText);

        ctx.fillStyle = fontColorCargoSecundario;
        ctx.font = `600 ${fontSizeCargoSecundario}px "${customFontName}"`;
        ctx.fillText(secText, boxX, secCenterY, maxWidthText);
      } else {
        ctx.fillStyle = fontColorCargo;
        ctx.font = `bold ${fontSizeCargo}px "${customFontName}"`;
        ctx.fillText(cargoSuperiorDisplay, boxX, textCenterY, maxWidthText);
      }
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'center';
    }

    // 2. Sub-cargo (debajo del cargo superior — ej. Rescatista, Téc. en Enfermería)
    if (showSubCargo) {
      const rawSubCargo = resolveCargoTextForSlot(
        selectedSocorrista,
        subCargoSource,
        subCargoCustom,
        'sub'
      );
      const isDuplicateWithTop =
        subCargoSource === 'auto' &&
        rawSubCargo.toLowerCase() === rawCargoSuperior.toLowerCase();
      if (rawSubCargo && !isDuplicateWithTop) {
        const subDisplay = subCargoUppercase ? rawSubCargo.toUpperCase() : rawSubCargo;
        const subX = canvas.width * (posSubCargoX / 100);
        const subY = canvas.height * (posSubCargoY / 100);
        const maxSubWidth =
          subCargoAlign === 'left'
            ? Math.max(canvas.width - subX - canvas.width * 0.06, canvas.width * 0.4)
            : subCargoAlign === 'right'
              ? Math.max(subX - canvas.width * 0.06, canvas.width * 0.4)
              : canvas.width * 0.88;

        ctx.textAlign = subCargoAlign;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = fontColorSubCargo;
        ctx.font = `${subCargoBold ? 'bold' : '600'} ${fontSizeSubCargo}px "${customFontName}"`;
        ctx.fillText(subDisplay, subX, subY, maxSubWidth);
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'center';
      }
    }

    // 3. Insignias de Especialidades debajo de la foto/nombre (hasta máximo 4 — fondo o solo contorno)
    const activeChips = selectedEspecialidades.slice(0, MAX_CARNET_ESPECIALIDADES);
    if (showEspecialidades && activeChips.length > 0) {
      ctx.save();
      ctx.font = `600 ${fontSizeEsp}px "${customFontName}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const chipMetrics = activeChips.map((chip) => {
        const displayLabel = espUppercase ? chip.label.toUpperCase() : chip.label;
        const textW = ctx.measureText(displayLabel).width;
        const width = textW + espPaddingX * 2;
        const height = fontSizeEsp + espPaddingY * 2;
        return { chip, displayLabel, width, height, style: resolveChipStyle(chip) };
      });

      const maxRowWidth = canvas.width * 0.92;
      const totalWidth =
        chipMetrics.reduce((acc, m) => acc + m.width, 0) +
        espGap * Math.max(0, chipMetrics.length - 1);

      // Si los 4 chips son muy largos, escalar proporcionalmente sin recortar texto
      const scaleFactor = totalWidth > maxRowWidth ? maxRowWidth / totalWidth : 1;
      const effFontSize = Math.max(10, Math.round(fontSizeEsp * scaleFactor));
      const effPadX = espPaddingX * scaleFactor;
      const effPadY = espPaddingY * scaleFactor;
      const effGap = espGap * scaleFactor;

      ctx.font = `600 ${effFontSize}px "${customFontName}"`;
      const finalChips = activeChips.map((chip) => {
        const displayLabel = espUppercase ? chip.label.toUpperCase() : chip.label;
        const textW = ctx.measureText(displayLabel).width;
        return {
          displayLabel,
          width: textW + effPadX * 2,
          height: effFontSize + effPadY * 2,
          style: resolveChipStyle(chip),
        };
      });

      const finalTotalWidth =
        finalChips.reduce((acc, m) => acc + m.width, 0) +
        effGap * Math.max(0, finalChips.length - 1);
      const centerRowX = canvas.width * (posEspX / 100);
      const centerRowY = canvas.height * (posEspY / 100);
      let cursorX = centerRowX - finalTotalWidth / 2;

      for (const item of finalChips) {
        const rectY = centerRowY - item.height / 2;
        const radius = Math.min(espBorderRadius, item.height / 2);

        ctx.beginPath();
        ctx.roundRect(cursorX, rectY, item.width, item.height, radius);
        if (item.style.variant === 'filled') {
          ctx.fillStyle = item.style.bgColor;
          ctx.fill();
        } else {
          ctx.strokeStyle = item.style.borderColor;
          ctx.lineWidth = Math.max(1, espBorderWidth);
          ctx.stroke();
        }

        ctx.fillStyle = item.style.textColor;
        ctx.fillText(item.displayLabel, cursorX + item.width / 2, centerRowY + 0.5);
        cursorX += item.width + effGap;
      }

      ctx.restore();
    }

    // 4. Cargo Administrativo (caja adicional opcional / compatibilidad plantillas anteriores)
    const combinedCargoAdmin = [
      selectedSocorrista.cargo_administrativo,
      selectedSocorrista.segundo_cargo_administrativo
    ].filter(Boolean).join(' - ');

    if (showCargoAdminLegacy && combinedCargoAdmin) {
      ctx.fillStyle = fontColorCargoAdmin;
      ctx.font = `bold ${fontSizeCargoAdmin}px "${customFontName}"`;
      const cargoAdmin = combinedCargoAdmin.toUpperCase();
      
      const adminBoxWidth = canvas.width * (bgCargoAdminWidth / 100);
      const adminBoxHeight = bgCargoAdminHeight;
      const adminBoxY = canvas.height * (posCargoAdminY / 100);
      const adminBoxX = canvas.width * (posCargoAdminX / 100);
      
      if (showBgCargoAdmin) {
        ctx.fillStyle = bgColorCargoAdmin;
        ctx.beginPath();
        ctx.roundRect(adminBoxX - adminBoxWidth / 2, adminBoxY, adminBoxWidth, adminBoxHeight, borderRadiusCargoAdmin);
        ctx.fill();
      }
      
      ctx.fillStyle = fontColorCargoAdmin;
      ctx.textBaseline = 'middle';
      ctx.fillText(cargoAdmin, adminBoxX, adminBoxY + adminBoxHeight / 2);
      ctx.textBaseline = 'alphabetic'; // reset
    }

    // Seccional
    ctx.textAlign = 'left';
    ctx.fillStyle = fontColorSeccional;
    ctx.font = `bold ${fontSizeSeccional}px "${customFontName}"`;
    ctx.fillText((selectedSocorrista.seccional_nombre || '').toUpperCase(), canvas.width * (posSeccionalX / 100), canvas.height * (posSeccionalY / 100));

    // DUI
    ctx.fillStyle = fontColorDui;
    ctx.font = `bold ${fontSizeDui}px "${customFontName}"`;
    ctx.fillText(selectedSocorrista.dui || 'N/A', canvas.width * (posDuiX / 100), canvas.height * (posDuiY / 100));

    // Carnet
    ctx.fillStyle = fontColorCarnet;
    ctx.font = `bold ${fontSizeCarnet}px "${customFontName}"`;
    ctx.fillText(selectedSocorrista.carnet || 'N/A', canvas.width * (posCarnetX / 100), canvas.height * (posCarnetY / 100));

    // Fecha de Vencimiento opcional
    if (showVencimiento && vencimientoText.trim()) {
      ctx.textAlign = 'center';
      ctx.fillStyle = fontColorVencimiento;
      ctx.font = `bold ${fontSizeVencimiento}px "${customFontName}"`;
      ctx.fillText(
        vencimientoText.trim(),
        canvas.width * (posVencimientoX / 100),
        canvas.height * (posVencimientoY / 100)
      );
      ctx.textAlign = 'left';
    }

    // Motorista Autorizado (Conductor Autorizado con icono de timon)
    const isAuthorized = Boolean(
      selectedSocorrista.motorista_autorizado === true ||
      selectedSocorrista.motorista_autorizado === 1 ||
      selectedSocorrista.motorista_autorizado === 'true'
    );

    if (showMotorista && (forPreview || isAuthorized)) {
      const boxWidth = canvas.width * (bgMotoristaWidth / 100);
      const boxHeight = bgMotoristaHeight;
      const boxX = canvas.width * (posMotoristaX / 100);
      const boxY = canvas.height * (posMotoristaY / 100);

      if (showBgMotorista) {
        ctx.fillStyle = bgColorMotorista;
        ctx.beginPath();
        ctx.roundRect(boxX - boxWidth / 2, boxY - boxHeight / 2, boxWidth, boxHeight, borderRadiusMotorista);
        ctx.fill();
      }

      ctx.font = `bold ${fontSizeMotorista}px "${customFontName}"`;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = fontColorMotorista;

      const textToDraw = "CONDUCTOR AUTORIZADO";
      const textMetrics = ctx.measureText(textToDraw);
      const textWidth = textMetrics.width;
      const iconSize = fontSizeMotorista * 1.15;
      const gap = Math.max(8, fontSizeMotorista * 0.25);
      const totalContentWidth = iconSize + gap + textWidth;
      
      const startX = boxX - totalContentWidth / 2;
      const iconRadius = iconSize / 2;
      const iconCenterX = startX + iconRadius;
      const iconCenterY = boxY;

      // Dibujar icono de timón directamente sobre canvas
      ctx.save();
      ctx.strokeStyle = fontColorMotorista;
      ctx.lineWidth = Math.max(2, iconSize * 0.085);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Aro exterior del timón
      ctx.beginPath();
      ctx.arc(iconCenterX, iconCenterY, iconRadius * 0.88, 0, Math.PI * 2);
      ctx.stroke();

      // Núcleo central del timón
      ctx.beginPath();
      ctx.arc(iconCenterX, iconCenterY, iconRadius * 0.22, 0, Math.PI * 2);
      ctx.stroke();

      // Rayo inferior vertical
      ctx.beginPath();
      ctx.moveTo(iconCenterX, iconCenterY + iconRadius * 0.22);
      ctx.lineTo(iconCenterX, iconCenterY + iconRadius * 0.88);
      ctx.stroke();

      // Rayo superior izquierdo
      ctx.beginPath();
      ctx.moveTo(iconCenterX - iconRadius * 0.16, iconCenterY - iconRadius * 0.08);
      ctx.lineTo(iconCenterX - iconRadius * 0.76, iconCenterY - iconRadius * 0.44);
      ctx.stroke();

      // Rayo superior derecho
      ctx.beginPath();
      ctx.moveTo(iconCenterX + iconRadius * 0.16, iconCenterY - iconRadius * 0.08);
      ctx.lineTo(iconCenterX + iconRadius * 0.76, iconCenterY - iconRadius * 0.44);
      ctx.stroke();

      ctx.restore();

      // Texto de Conductor Autorizado
      ctx.textAlign = 'left';
      ctx.fillStyle = fontColorMotorista;
      ctx.fillText(textToDraw, startX + iconSize + gap, boxY);

      ctx.textBaseline = 'alphabetic'; // reset
      ctx.textAlign = 'left'; // reset
    }

    // Draw QR Code
    if (showQR) {
      try {
        // Enlace oficial y limpio para escaneo público sin login en el subdominio/subcarpeta institucional
        const baseOrigin = (qrBaseUrl && qrBaseUrl.trim() !== '') 
          ? qrBaseUrl.trim().replace(/\/$/, '') 
          : 'https://cruzverdesv.org/miembros';
        
        const pathPrefix = (qrLinkFormat === 'long') ? '/verificar' : '/v';
        // Generar token criptográfico único y no secuencial (evita adivinar otros carnets)
        const qrSecureToken = generateSecureQrToken(selectedSocorrista.carnet, selectedSocorrista.id);
        const qrUrl = `${baseOrigin}${pathPrefix}/${qrSecureToken}`;
        const toDataURL = QRCode.toDataURL || (QRCode as any).default?.toDataURL;
        if (!toDataURL) throw new Error("QRCode.toDataURL is not available");
        
        const qrDataUrl = await new Promise<string>((resolve, reject) => {
          toDataURL(qrUrl, { margin: 1, width: 400 }, (err: Error | null | undefined, url: string) => {
            if (err) reject(err);
            else resolve(url);
          });
        });

        const qrImg = new Image();
        await new Promise((resolve, reject) => {
          qrImg.onload = resolve;
          qrImg.onerror = reject;
          qrImg.src = qrDataUrl;
        });
        const size = canvas.width * (qrSize / 100);
        const qrX = canvas.width * (posQrX / 100) - size / 2;
        const qrY = canvas.height * (posQrY / 100) - size / 2;
        ctx.drawImage(qrImg, qrX, qrY, size, size);
        
        // Draw the carnet ID below the QR code
        ctx.fillStyle = '#000000';
        ctx.font = `bold ${Math.max(12, size * 0.15)}px "${customFontName}"`;
        ctx.textAlign = 'center';
        ctx.fillText(selectedSocorrista.carnet || '', qrX + size / 2, qrY + size + Math.max(12, size * 0.15));
      } catch (err) {
        console.error("Error generating QR code", err);
      }
    }

    // Draw Verification Watermark repeatedly
    if (forVerification) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.font = 'bold 30px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      
      // Add text shadow for better visibility
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 2;

      // Draw repetitive pattern across the whole canvas
      const stepX = 250;
      const stepY = 200;
      for (let x = -canvas.width; x < canvas.width * 2; x += stepX) {
        for (let y = -canvas.height; y < canvas.height * 2; y += stepY) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(-Math.PI / 6);
          ctx.fillText('COPIA DIGITAL NO VÁLIDA', 0, 0);
          ctx.restore();
        }
      }
      ctx.restore();
    }

    // Draw Watermark if for preview
    if (forPreview) {
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(-Math.PI / 4);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.font = 'bold 120px Arial';
      
      // Add text shadow for better visibility
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetX = 5;
      ctx.shadowOffsetY = 5;
      
      ctx.fillText('PREVIEW CARNET', 0, 0);
      ctx.restore();
    }
  };

  const handleOpenGenerateStatusModal = () => {
    if (!canvasRef.current || !selectedSocorrista || saving) return;
    setGenerateTargetStatus('En impresión');
    setGenerateStatusNote('');
    setShowGenerateStatusModal(true);
  };

  const handleSaveCarnet = async (chosenEstado: string = 'En impresión', chosenNota: string = '') => {
    if (!canvasRef.current || !selectedSocorrista) return;
    
    setSaving(true);
    try {
      // Redraw without watermark for high quality save
      await drawCarnet(false, false);

      // Convert canvas to blob (high quality PNG)
      const blob = await new Promise<Blob | null>((resolve) => {
        canvasRef.current?.toBlob((b) => resolve(b), 'image/png');
      });

      if (!blob) throw new Error('Could not generate image');

      const rawCarnetName = `carnet_${selectedSocorrista.carnet}_${Date.now()}.png`;
      const optimizedCarnetFile = await optimizeImageForUpload(blob, {
        profile: 'template',
        modulo: 'carnet',
        bucketId: 'socorristas',
        fileNameOverride: rawCarnetName,
      });
      const ext = getExtensionFromFile(optimizedCarnetFile, 'png');
      const fileName = `carnet_${selectedSocorrista.carnet}_${Date.now()}.${ext}`;
      const filePath = `${fileName}`;

      // Upload to Supabase Storage
      const { error: uploadError } = await supabase.storage
        .from('socorristas')
        .upload(filePath, optimizedCarnetFile, {
          upsert: true,
          contentType: optimizedCarnetFile.type || 'image/png',
        });

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('socorristas')
        .getPublicUrl(filePath);

      // Actualizar foto_url oficial del socorrista si se usó la fotografía aprobada de la solicitud
      const approvedPhotoUrl =
        (previewSolicitudPhoto && selectedSocorrista.solicitud?.foto_url) ||
        selectedSocorrista.foto_url ||
        null;

      // Update socorrista record
      const socUpdatePayload: any = {
        carnet_generado_url: publicUrl,
        fecha_generacion_carnet: getElSalvadorIsoTimestamp(),
      };
      if (approvedPhotoUrl && approvedPhotoUrl !== selectedSocorrista.foto_url) {
        socUpdatePayload.foto_url = approvedPhotoUrl;
      }

      const { error: updateError } = await supabase
        .from('socorristas')
        .update(socUpdatePayload)
        .eq('id', selectedSocorrista.id);

      // If it fails, try without fecha_generacion_carnet
      if (updateError) {
        console.warn('Failed to update with fecha_generacion_carnet, trying fallback:', updateError);
        const { error: fallbackError } = await supabase
          .from('socorristas')
          .update({
            carnet_generado_url: publicUrl,
            ...(approvedPhotoUrl ? { foto_url: approvedPhotoUrl } : {}),
          })
          .eq('id', selectedSocorrista.id);

        if (fallbackError) {
          console.warn('Failed to update carnet_generado_url, column might be missing:', fallbackError);
        }
      }

      const emisionRes = await registrarEmisionCarnet({
        socorristaId: Number(selectedSocorrista.id),
        carnetUrl: publicUrl,
        carnetNumero: selectedSocorrista.carnet || null,
        motivo: selectedSocorrista.solicitud
          ? 'Generación de Carnet por Solicitud'
          : 'Generación de Carnet Digital',
        generadoPorNombre: userName || 'Administración',
        origen: 'generar_carnet',
      });
      const emisionLabel = formatNumeroEmisionLabel(emisionRes.numeroEmision);

      // Add to history (tabla histórica legada historial_carnet)
      const { data: maxIdData } = await supabase
        .from('historial_carnet')
        .select('id')
        .order('id', { ascending: false })
        .limit(1);

      let nextId = undefined;
      if (maxIdData && maxIdData.length > 0 && typeof maxIdData[0].id === 'number') {
        nextId = maxIdData[0].id + 1;
      }

      const { error: historyError } = await supabase
        .from('historial_carnet')
        .insert({
          ...(nextId ? { id: nextId } : {}),
          socorrista_id: selectedSocorrista.id,
          carnet_nuevo: selectedSocorrista.carnet,
          motivo: `Generación de Carnet (${emisionLabel})`,
        });

      if (historyError) {
        console.error('Error saving to historial_carnet:', historyError);
      }

      // Actualizar estado de la solicitud según lo elegido por el operador en el modal
      const nowIso = getElSalvadorIsoTimestamp();
      const updatedBy = resolveCarnetActor({
        role,
        userName,
        fallback: 'Admin',
      }).nombre;
      const keepCurrentStatus = chosenEstado === '__KEEP__';
      const cleanNote = chosenNota.trim();
      const appliedEstado = keepCurrentStatus
        ? selectedSocorrista.solicitud?.estado_solicitud || 'Aprobada'
        : chosenEstado || 'En impresión';
      const isCompletedEstado = appliedEstado === 'Completado' || appliedEstado === 'Completada';

      if (!keepCurrentStatus) {
        const nextHistorial = selectedSocorrista.solicitud
          ? appendCarnetHistorialEntry(selectedSocorrista.solicitud, {
              estado_anterior: selectedSocorrista.solicitud.estado_solicitud || 'Aprobada',
              estado_nuevo: appliedEstado,
              fecha: nowIso,
              usuario_nombre: updatedBy,
              tipo_evento: appliedEstado === 'Observada' ? 'observacion' : 'cambio_estado',
              observacion: appliedEstado === 'Observada' ? cleanNote || null : null,
              comentario: cleanNote
                ? `Generador de Carnet (${emisionLabel}): ${cleanNote}`
                : `Carnet generado (${emisionLabel}) · Estado actualizado a ${appliedEstado}`,
            })
          : undefined;

        try {
          const buildTargetQuery = (payload: Record<string, any>) => {
            const base = supabase.from('solicitudes_carnet').update(payload);
            if (selectedSocorrista.solicitud?.id && !selectedSocorrista.solicitud?.backup_key) {
              return base.eq('id', selectedSocorrista.solicitud.id);
            }
            return base
              .eq('socorrista_id', selectedSocorrista.id)
              .in('estado_solicitud', [...CARNET_QUEUE_ACTIVE_STATUSES]);
          };

          const fullPayload: Record<string, any> = {
            estado_solicitud: appliedEstado,
            revisado_por: updatedBy,
            fecha_revision: nowIso,
            updated_at: nowIso,
            ...(cleanNote ? { observaciones: cleanNote } : {}),
            ...(nextHistorial ? { historial_estados: nextHistorial } : {}),
            ...(appliedEstado === 'Observada'
              ? {
                  fue_observada: true,
                  ...(cleanNote ? { ultima_observacion: cleanNote } : {}),
                  ultima_observacion_por: updatedBy,
                  ultima_observacion_at: nowIso,
                }
              : {}),
            ...(isCompletedEstado
              ? {
                  fecha_completado: nowIso,
                  completado_por: updatedBy,
                }
              : {}),
          };

          let { error: solErr } = await buildTargetQuery(fullPayload);

          if (solErr) {
            const minimalPayload: Record<string, any> = {
              estado_solicitud: appliedEstado,
              revisado_por: updatedBy,
              fecha_revision: nowIso,
              ...(cleanNote ? { observaciones: cleanNote } : {}),
            };
            const retry1 = await buildTargetQuery(minimalPayload);
            solErr = retry1.error;
          }

          if (solErr && appliedEstado === 'Completado') {
            // Respaldo seguro a 'Completada' si una instancia previa de BD no tuviera 'Completado'
            await buildTargetQuery({
              estado_solicitud: 'Completada',
              revisado_por: updatedBy,
              fecha_revision: nowIso,
              ...(cleanNote ? { observaciones: cleanNote } : {}),
            });
          }
        } catch (e) {
          console.warn('Could not update solicitud status:', appliedEstado, e);
        }

        if (selectedSocorrista.solicitud?.backup_key) {
          try {
            const { data: existingCfg } = await supabase
              .from('configuracion')
              .select('valor')
              .eq('clave', selectedSocorrista.solicitud.backup_key)
              .maybeSingle();
            if (existingCfg?.valor) {
              const parsedCfg = JSON.parse(existingCfg.valor);
              await supabase
                .from('configuracion')
                .update({
                  valor: JSON.stringify({
                    ...parsedCfg,
                    estado_solicitud: appliedEstado,
                    revisado_por: updatedBy,
                    fecha_revision: nowIso,
                    ...(cleanNote ? { observaciones: cleanNote } : {}),
                    ...(nextHistorial ? { historial_estados: nextHistorial } : {}),
                    ...(isCompletedEstado ? { fecha_completado: nowIso } : {}),
                  }),
                })
                .eq('clave', selectedSocorrista.solicitud.backup_key);
            }
          } catch (e) {}
        }
      }

      // Guardar todos los ajustes específicos para este socorrista (incluyendo cargos y especialidades)
      const carnetAjustes = buildLayoutConfigSnapshot(true);

      const ajustesClave = `carnet_ajustes_${selectedSocorrista.id}`;
      try {
        localStorage.setItem(ajustesClave, JSON.stringify(carnetAjustes));
      } catch (e) {}

      try {
        await fetch(getApiUrl('/api/configuracion'), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [ajustesClave]: JSON.stringify(carnetAjustes) })
        });
      } catch (e) {}

      try {
        await supabase
          .from('configuracion')
          .upsert({ clave: ajustesClave, valor: JSON.stringify(carnetAjustes) }, { onConflict: 'clave' });
      } catch (e) {}

      await logActivity('Generó carnet', 'Socorrista', selectedSocorrista.id, {
        nombre: `${selectedSocorrista.primer_nombre} ${selectedSocorrista.primer_apellido}`,
        carnet: selectedSocorrista.carnet,
        url: publicUrl,
        numero_emision: emisionRes.numeroEmision,
        emision_etiqueta: emisionLabel,
        generado_at: emisionRes.generadoAt,
        solicitud_estado: keepCurrentStatus ? `Sin cambio (${appliedEstado})` : appliedEstado,
        ...(cleanNote ? { observaciones: cleanNote } : {}),
      });

      setShowGenerateStatusModal(false);
      window.dispatchEvent(new Event('solicitudes_updated'));

      const statusFeedbackText = keepCurrentStatus
        ? `La solicitud conservó su estado actual (${appliedEstado}).`
        : `Estado de solicitud actualizado a "${appliedEstado}".`;

      setSaveFeedback({
        type: 'success',
        text: `${emisionLabel} de ${selectedSocorrista.primer_nombre} ${selectedSocorrista.primer_apellido} generado correctamente. ${statusFeedbackText}`,
      });

      const remainsInQueue = (CARNET_QUEUE_ACTIVE_STATUSES as readonly string[]).includes(appliedEstado);
      if (remainsInQueue) {
        const updatedSoc = {
          ...selectedSocorrista,
          carnet_generado_url: publicUrl,
          ...(approvedPhotoUrl ? { foto_url: approvedPhotoUrl } : {}),
          solicitud: selectedSocorrista.solicitud
            ? {
                ...selectedSocorrista.solicitud,
                estado_solicitud: appliedEstado,
                ...(cleanNote ? { observaciones: cleanNote } : {}),
              }
            : null,
        };
        setSelectedSocorrista(updatedSoc);
        setSocorristas((prev) => prev.map((s) => (s.id === updatedSoc.id ? updatedSoc : s)));
      } else {
        setSelectedSocorrista(null);
      }
      fetchData(); // Refresh queue
    } catch (error: any) {
      console.error('Error saving carnet:', error);
      setSaveFeedback({
        type: 'error',
        text: 'Error al guardar el carnet: ' + (error.message || 'Error desconocido'),
      });
    } finally {
      // Redraw with watermark again
      try {
        await drawCarnet(true);
      } catch (e) {
        console.error('Error redrawing carnet:', e);
      }
      setSaving(false);
    }
  };

  const handleCarnetPhotoCropped = async (file: File) => {
    if (!selectedSocorrista) return;
    setUpdatingPhoto(true);
    setSaveFeedback(null);
    try {
      const uploadedUrl = await uploadCarnetPhotoWithFallback(
        file,
        `${selectedSocorrista.carnet || `SOC_${selectedSocorrista.id}`}_carnet`
      );

      // Actualizar foto en solicitud aceptada y en perfil del socorrista
      if (selectedSocorrista.solicitud?.id && !selectedSocorrista.solicitud?.backup_key) {
        await supabase
          .from('solicitudes_carnet')
          .update({ foto_url: uploadedUrl, updated_at: getElSalvadorIsoTimestamp() })
          .eq('id', selectedSocorrista.solicitud.id);
      }
      await supabase
        .from('socorristas')
        .update({ foto_url: uploadedUrl })
        .eq('id', selectedSocorrista.id);

      const updatedSoc = {
        ...selectedSocorrista,
        foto_url: uploadedUrl,
        solicitud: selectedSocorrista.solicitud
          ? { ...selectedSocorrista.solicitud, foto_url: uploadedUrl }
          : null,
      };
      setSelectedSocorrista(updatedSoc);
      setSocorristas((prev) => prev.map((s) => (s.id === updatedSoc.id ? updatedSoc : s)));
      setPreviewSolicitudPhoto(true);
      window.dispatchEvent(new Event('solicitudes_updated'));
      setSaveFeedback({
        type: 'success',
        text: 'Fotografía recortada y actualizada para este carnet.',
      });
    } catch (err: any) {
      console.error('Error updating cropped photo in GenerarCarnet:', err);
      setSaveFeedback({
        type: 'error',
        text: 'No se pudo actualizar la fotografía recortada: ' + (err?.message || 'Error de red'),
      });
    } finally {
      setUpdatingPhoto(false);
    }
  };

  const uniqueSeccionales = Array.from(new Set(socorristas.map(s => s.seccional_nombre).filter(Boolean))).sort((a, b) => (a as string).localeCompare(b as string));

  const filteredSocorristas = socorristas.filter(s => {
    const matchesSearch = s.primer_nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.primer_apellido.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.carnet.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesSeccional = filterSeccional === 'Todas' || s.seccional_nombre === filterSeccional;
    
    const hasEffectivePhoto = Boolean(s.solicitud?.foto_url || s.foto_url);
    const matchesPhoto = filterHasPhoto === 'Todos' || 
      (filterHasPhoto === 'Con Foto' ? hasEffectivePhoto : !hasEffectivePhoto);

    const est = String(s.solicitud?.estado_solicitud || 'Aprobada');
    const matchesQueueStatus =
      filterQueueStatus === 'Todos' ||
      (filterQueueStatus === 'Aprobada'
        ? est === 'Aprobada' || est === 'Aceptada'
        : est === filterQueueStatus);

    return matchesSearch && matchesSeccional && matchesPhoto && matchesQueueStatus;
  }).sort((a, b) => {
    if (sortOrder === 'alphabetical') {
      return (a.primer_nombre + a.primer_apellido).localeCompare(b.primer_nombre + b.primer_apellido);
    } else {
      return a.carnet.localeCompare(b.carnet);
    }
  });

  return (
    <div className="space-y-6 w-full mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Generador de Carnet</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Solo se muestran socorristas con solicitud aprobada o en proceso de emisión. Al generar el carnet podrás elegir el nuevo estado (por ejemplo, En impresión).
          </p>
        </div>
        <div className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl tabular-nums">
          {socorristas.length} {socorristas.length === 1 ? 'solicitud en cola' : 'solicitudes en cola'}
        </div>
      </div>

      {saveFeedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            saveFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {saveFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{saveFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveFeedback(null)}
            className="text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Controles con scroll independiente */}
        <div className="lg:col-span-5 space-y-6 max-h-[calc(100vh-100px)] overflow-y-auto pr-2 custom-scrollbar">
          <div className="bg-white shadow rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-base font-bold text-gray-900">1. Plantilla de Fondo</h2>
                <p className="text-2xs text-gray-500">Elige el diseño oficial o sube un nuevo fondo para el carnet</p>
              </div>
              <button
                type="button"
                onClick={() => setTemplatesExpanded(!templatesExpanded)}
                className="inline-flex items-center text-xs font-semibold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 mr-1.5" />
                <span>{templatesExpanded ? 'Ocultar Mosaico' : `Ver Mosaico (${savedTemplates.length})`}</span>
                {templatesExpanded ? <ChevronUp className="w-3.5 h-3.5 ml-1" /> : <ChevronDown className="w-3.5 h-3.5 ml-1" />}
              </button>
            </div>

            {/* Barra de acciones rápidas */}
            <div className="flex items-center gap-2 mb-3">
              <label className="flex-1 inline-flex items-center justify-center px-3 py-2 border border-dashed border-emerald-400 bg-emerald-50/50 hover:bg-emerald-100/60 rounded-xl text-xs font-bold text-emerald-800 transition-all cursor-pointer shadow-2xs">
                <Plus className="w-4 h-4 mr-1.5 text-emerald-600" />
                Subir Nueva Plantilla
                <input type="file" className="sr-only" accept="image/*" onChange={handleTemplateUpload} />
              </label>

              {templateImage && (
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-2xs text-slate-600 font-mono flex items-center shrink-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 mr-1.5 animate-pulse"></span>
                  {templateImage.width}×{templateImage.height}px
                </div>
              )}
            </div>

            {/* Vista Mosaico Expandible */}
            {templatesExpanded && (
              <div className="mt-2 pt-3 border-t border-gray-100">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-2xs font-bold uppercase tracking-wider text-gray-400">
                    Mosaico de Plantillas ({savedTemplates.length})
                  </span>
                  <span className="text-3xs text-gray-400">Haz clic para seleccionar</span>
                </div>

                {savedTemplates.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto pr-1 custom-scrollbar">
                    {savedTemplates.map((t) => {
                      const isSelected = currentTemplateUrl === t.url;
                      return (
                        <div
                          key={t.id}
                          onClick={() => loadSavedTemplate(t.url)}
                          className={`group relative rounded-xl border-2 transition-all cursor-pointer overflow-hidden flex flex-col bg-white shadow-2xs ${
                            isSelected
                              ? 'border-emerald-600 ring-2 ring-emerald-500/30 bg-emerald-50/20'
                              : 'border-gray-200 hover:border-emerald-400 hover:shadow-xs'
                          }`}
                        >
                          <div className="w-full h-28 bg-slate-100/80 flex items-center justify-center p-1.5 relative overflow-hidden">
                            <img
                              src={t.url}
                              alt={t.nombre}
                              className="max-w-full max-h-full object-contain drop-shadow-xs"
                              crossOrigin="anonymous"
                              referrerPolicy="no-referrer"
                            />
                            {isSelected && (
                              <div className="absolute top-1.5 right-1.5 bg-emerald-600 text-white rounded-full p-1 shadow-md">
                                <Check className="w-3 h-3 stroke-[3]" />
                              </div>
                            )}
                          </div>

                          <div className="p-2 bg-white flex items-center justify-between border-t border-gray-100">
                            <p className="text-2xs font-semibold text-gray-800 truncate flex-1" title={t.nombre}>
                              {t.nombre}
                            </p>
                            <div className="flex items-center space-x-1 shrink-0 ml-1">
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); setPreviewTemplate(t.url); }}
                                className="p-1 text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 rounded transition-colors"
                                title="Ver en tamaño completo"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => deleteSavedTemplate(t.id, e)}
                                disabled={deletingTemplateId === t.id}
                                className="p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                                title="Eliminar plantilla"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-8 px-4 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                    <ImageIcon className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-gray-600">No hay plantillas guardadas</p>
                    <p className="text-2xs text-gray-400 mt-0.5">Usa el botón "Subir Nueva Plantilla" para agregar una.</p>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="bg-white shadow rounded-lg p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-medium text-gray-900">2. Solicitudes Aceptadas</h2>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                {filteredSocorristas.length} de {socorristas.length}
              </span>
            </div>
            <div className="relative mb-4">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-5 w-5 text-gray-400" />
              </div>
              <input
                type="text"
                placeholder="Buscar por nombre o carnet..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="block w-full pl-10 pr-3 py-2 border border-gray-300 rounded-md leading-5 bg-white placeholder-gray-500 focus:outline-none focus:placeholder-gray-400 focus:ring-1 focus:ring-primary focus:border-primary sm:text-sm"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Estado</label>
                <select
                  value={filterQueueStatus}
                  onChange={(e) => setFilterQueueStatus(e.target.value)}
                  className="block w-full pl-2 pr-6 py-1.5 text-xs border-gray-300 focus:outline-none focus:ring-primary focus:border-primary rounded-md border"
                >
                  <option value="Todos">Todos</option>
                  <option value="Aprobada">Aceptadas</option>
                  <option value="En impresión">En impresión</option>
                  <option value="Lista para entrega">Lista entrega</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Seccional</label>
                <select
                  value={filterSeccional}
                  onChange={(e) => setFilterSeccional(e.target.value)}
                  className="block w-full pl-2 pr-6 py-1.5 text-xs border-gray-300 focus:outline-none focus:ring-primary focus:border-primary rounded-md border"
                >
                  <option value="Todas">Todas</option>
                  {uniqueSeccionales.map((sec: any) => (
                    <option key={sec} value={sec}>{sec}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Foto</label>
                <select
                  value={filterHasPhoto}
                  onChange={(e) => setFilterHasPhoto(e.target.value)}
                  className="block w-full pl-2 pr-6 py-1.5 text-xs border-gray-300 focus:outline-none focus:ring-primary focus:border-primary rounded-md border"
                >
                  <option value="Todos">Todos</option>
                  <option value="Con Foto">Con Foto</option>
                  <option value="Sin Foto">Sin Foto</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Orden</label>
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as any)}
                  className="block w-full pl-2 pr-6 py-1.5 text-xs border-gray-300 focus:outline-none focus:ring-primary focus:border-primary rounded-md border"
                >
                  <option value="alphabetical">Alfabético</option>
                  <option value="carnet">N° Carnet</option>
                </select>
              </div>
            </div>
            
            <div className="max-h-64 overflow-y-auto border border-gray-200 rounded-md">
              {loading ? (
                <p className="p-6 text-sm text-gray-500 text-center">Cargando solicitudes en cola...</p>
              ) : filteredSocorristas.length > 0 ? (
                <ul className="divide-y divide-gray-200">
                  {filteredSocorristas.map((socorrista) => {
                    const thumbSrc = socorrista.solicitud?.foto_url || socorrista.foto_url;
                    const statusBadge = getQueueStatusBadge(socorrista.solicitud?.estado_solicitud);
                    return (
                      <li 
                        key={socorrista.id} 
                        className={`p-3 hover:bg-gray-50 cursor-pointer flex items-center space-x-3 transition-colors ${selectedSocorrista?.id === socorrista.id ? 'bg-emerald-50/70' : ''}`}
                        onClick={() => {
                          setPreviewSolicitudPhoto(true);
                          handleSelectSocorrista(socorrista);
                        }}
                      >
                        <div className="flex-shrink-0 h-10 w-10">
                          {thumbSrc ? (
                            <WatermarkImage src={thumbSrc} alt="" className="h-10 w-10 border border-gray-200" isRounded={true} />
                          ) : (
                            <div className="h-10 w-10 rounded-full bg-gray-200 flex items-center justify-center text-gray-500 font-bold">
                              {(socorrista.primer_nombre?.[0] || '') + (socorrista.primer_apellido?.[0] || '')}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium text-gray-900 truncate">
                              {socorrista.primer_nombre} {socorrista.primer_apellido}
                            </p>
                            <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold shrink-0 ${statusBadge.className}`}>
                              {statusBadge.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-xs text-gray-500">
                            <span className="font-mono tabular-nums">{socorrista.carnet}</span>
                            <span>·</span>
                            <span className="truncate">{socorrista.solicitud?.tipo_solicitud || 'Carnet'}</span>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="p-6 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-gray-700">
                    {socorristas.length === 0
                      ? 'No hay solicitudes aceptadas pendientes de emisión'
                      : 'No se encontraron resultados con estos filtros'}
                  </p>
                  <p className="text-xs text-gray-500">
                    {socorristas.length === 0
                      ? 'Acepta una solicitud en Solicitudes → Carnet para habilitar la generación del carnet aquí.'
                      : 'Prueba limpiando la búsqueda o cambiando los filtros.'}
                  </p>
                </div>
              )}
            </div>
          </div>

          {selectedSocorrista?.solicitud && (
            <div className="bg-emerald-50/70 border border-emerald-200 p-4 rounded-2xl space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-emerald-200/70">
                <div>
                  <h3 className="text-xs font-bold text-emerald-950">
                    Solicitud ({selectedSocorrista.solicitud.estado_solicitud || 'Aprobada'}) · {selectedSocorrista.solicitud.tipo_solicitud || 'Carnet'}
                  </h3>
                  <p className="text-[11px] text-emerald-800/80">
                    Al pulsar Generar Carnet podrás elegir el nuevo estado (En impresión, Lista para entrega, Completado, etc.)
                  </p>
                </div>
                <span className="text-[11px] text-emerald-800 font-mono tabular-nums">
                  {formatFechaSV(selectedSocorrista.solicitud.fecha_solicitud)}
                </span>
              </div>

              {selectedSocorrista.solicitud.motivo && (
                <p className="text-xs text-slate-700 bg-white/80 p-2.5 rounded-xl border border-emerald-200/70">
                  <strong className="font-semibold text-slate-900">Motivo:</strong> {selectedSocorrista.solicitud.motivo}
                </p>
              )}

              <div className="bg-white p-3 rounded-xl border border-emerald-200/70 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full overflow-hidden border border-emerald-300 bg-slate-100 shrink-0">
                    <SmartStorageImage
                      src={
                        previewSolicitudPhoto
                          ? selectedSocorrista.solicitud.foto_url || selectedSocorrista.foto_url
                          : selectedSocorrista.foto_url || selectedSocorrista.solicitud.foto_url
                      }
                      alt={selectedSocorrista.primer_nombre}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="text-xs">
                    <p className="font-bold text-slate-900">Fotografía para emisión</p>
                    <p className="text-[11px] text-slate-500">
                      {previewSolicitudPhoto && selectedSocorrista.solicitud.foto_url
                        ? 'Usando foto aprobada de la solicitud'
                        : 'Usando foto de perfil del elemento'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {selectedSocorrista.solicitud.foto_url &&
                    selectedSocorrista.foto_url &&
                    selectedSocorrista.solicitud.foto_url !== selectedSocorrista.foto_url && (
                      <button
                        type="button"
                        onClick={() => setPreviewSolicitudPhoto((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {previewSolicitudPhoto ? 'Usar foto perfil' : 'Usar foto solicitud'}
                      </button>
                    )}

                  <button
                    type="button"
                    disabled={updatingPhoto}
                    onClick={() => setShowPhotoEditModal(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Crop className="w-3.5 h-3.5" />
                    {updatingPhoto ? 'Guardando...' : 'Recortar / Fondo'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="bg-white shadow rounded-lg p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-medium text-gray-900">3. Verificación en línea</h2>
              <span className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                verificationMode === 'system' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'
              }`}>
                {verificationMode === 'system' ? 'Predeterminado' : 'Personalizado'}
              </span>
            </div>
            
            <p className="text-xs text-gray-500 mb-4">
              Configura los datos que se revelarán al consultar o escanear el código QR del carnet:
            </p>

            <div className="space-y-3 mb-4">
              <label 
                className={`flex items-start p-3 border rounded-lg cursor-pointer transition-all ${
                  verificationMode === 'system' 
                    ? 'border-emerald-500 bg-emerald-50/50 shadow-sm' 
                    : 'border-gray-200 hover:bg-gray-50'
                }`}
                onClick={() => {
                  setVerificationMode('system');
                  setVerificationFields({ ...systemVerificationFields });
                }}
              >
                <input
                  type="radio"
                  name="verificationMode"
                  checked={verificationMode === 'system'}
                  onChange={() => {
                    setVerificationMode('system');
                    setVerificationFields({ ...systemVerificationFields });
                  }}
                  className="mt-1 h-4 w-4 text-emerald-600 focus:ring-emerald-500 border-gray-300"
                />
                <div className="ml-3">
                  <span className="block text-sm font-medium text-gray-900">
                    Seleccionar el predeterminado del sistema
                  </span>
                  <span className="block text-xs text-gray-500 mt-0.5">
                    Utiliza la configuración global del portal definida en <strong>Configuraciones</strong>.
                  </span>
                </div>
              </label>

              <label 
                className={`flex items-start p-3 border rounded-lg cursor-pointer transition-all ${
                  verificationMode === 'custom' 
                    ? 'border-blue-500 bg-blue-50/50 shadow-sm' 
                    : 'border-gray-200 hover:bg-gray-50'
                }`}
                onClick={() => setVerificationMode('custom')}
              >
                <input
                  type="radio"
                  name="verificationMode"
                  checked={verificationMode === 'custom'}
                  onChange={() => setVerificationMode('custom')}
                  className="mt-1 h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300"
                />
                <div className="ml-3">
                  <span className="block text-sm font-medium text-gray-900">
                    Personalizar verificación para este carnet
                  </span>
                  <span className="block text-xs text-gray-500 mt-0.5">
                    Activa o desactiva campos específicos exclusivamente para este carnet.
                  </span>
                </div>
              </label>
            </div>

            {verificationMode === 'system' ? (
              <div className="bg-gray-50 border border-gray-200 rounded-md p-3 text-xs text-gray-600 space-y-2">
                <div className="flex items-center justify-between text-gray-700 font-medium">
                  <span>Campos activos según configuración del sistema:</span>
                  <span className="text-[11px] text-gray-500">
                    {VERIFICATION_FIELD_DEFINITIONS.filter(def => systemVerificationFields[def.id] !== false).length} de {VERIFICATION_FIELD_DEFINITIONS.length} activos
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {VERIFICATION_FIELD_DEFINITIONS.map(def => {
                    const isActive = systemVerificationFields[def.id] !== false;
                    return (
                      <span
                        key={def.id}
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] ${
                          isActive 
                            ? 'bg-emerald-100 text-emerald-800 font-medium' 
                            : 'bg-gray-200 text-gray-400 line-through'
                        }`}
                      >
                        {def.label}
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="border border-blue-200 bg-blue-50/30 rounded-md p-3 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-blue-100">
                  <span className="text-xs font-semibold text-gray-700">Campos visibles en QR:</span>
                  <div className="flex items-center space-x-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        const allOn: Record<string, boolean> = {};
                        VERIFICATION_FIELD_DEFINITIONS.forEach(d => { allOn[d.id] = true; });
                        setVerificationFields(allOn);
                      }}
                      className="text-primary hover:underline font-medium"
                    >
                      Marcar todos
                    </button>
                    <span className="text-gray-300">|</span>
                    <button
                      type="button"
                      onClick={() => {
                        const allOff: Record<string, boolean> = {};
                        VERIFICATION_FIELD_DEFINITIONS.forEach(d => { allOff[d.id] = false; });
                        setVerificationFields(allOff);
                      }}
                      className="text-gray-500 hover:underline"
                    >
                      Ninguno
                    </button>
                    <span className="text-gray-300">|</span>
                    <button
                      type="button"
                      onClick={() => setVerificationFields({ ...systemVerificationFields })}
                      className="text-gray-500 hover:underline"
                      title="Copiar configuración del sistema"
                    >
                      Restablecer
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
                  {VERIFICATION_FIELD_DEFINITIONS.map(field => {
                    const isChecked = verificationFields[field.id] !== false;
                    return (
                      <label
                        key={field.id}
                        className="flex items-center space-x-2.5 p-1.5 rounded hover:bg-white cursor-pointer transition-colors"
                      >
                        <div className="relative flex-shrink-0">
                          <input
                            type="checkbox"
                            className="sr-only"
                            checked={isChecked}
                            onChange={() => {
                              const updated = {
                                ...verificationFields,
                                [field.id]: !isChecked
                              };
                              setVerificationFields(updated);
                            }}
                          />
                          <div className={`block w-7 h-4 rounded-full transition-colors ${isChecked ? 'bg-primary' : 'bg-gray-300'}`}></div>
                          <div className={`dot absolute left-0.5 top-0.5 bg-white w-3 h-3 rounded-full transition-transform ${isChecked ? 'transform translate-x-3' : ''}`}></div>
                        </div>
                        <span className={`text-xs select-none ${isChecked ? 'font-medium text-gray-800' : 'text-gray-500'}`}>
                          {field.label}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="bg-white shadow rounded-lg p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-lg font-medium text-gray-900">4. Personalización del Carnet</h2>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={applyVerticalTemplateLayoutPreset}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold transition-colors cursor-pointer"
                  title="Ajusta automáticamente posiciones para el diseño vertical nuevo"
                >
                  <Sliders className="h-3.5 w-3.5" />
                  Acoplar Plantilla Vertical
                </button>
                <button
                  type="button"
                  disabled={savingDefaultConfig}
                  onClick={saveDefaultCarnetConfig}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-700 text-white hover:bg-emerald-800 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  title="Guardar esta configuración de cargos, posiciones y colores de especialidades como predeterminada"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingDefaultConfig ? 'Guardando...' : 'Guardar Predeterminado'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowPresetModal(true)}
                  className="p-1.5 text-gray-500 hover:text-primary border border-gray-200 rounded-md transition-colors cursor-pointer"
                  title="Presets de Ajustes"
                >
                  <Settings className="h-4 w-4" />
                </button>
              </div>
            </div>

            {saveFeedback && (
              <div
                className={`mb-4 rounded-md px-3 py-2 text-xs flex items-start justify-between gap-2 border ${
                  saveFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                <span>{saveFeedback.text}</span>
                <button
                  type="button"
                  onClick={() => setSaveFeedback(null)}
                  className="opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
                  aria-label="Cerrar aviso"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Tipografía</label>
                <div className="flex space-x-2">
                  <button
                    type="button"
                    onClick={() => setShowFontModal(true)}
                    className="flex-1 inline-flex items-center justify-center px-3 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 cursor-pointer"
                  >
                    <TypeIcon className="-ml-1 mr-2 h-4 w-4 text-gray-400" />
                    Guardadas
                  </button>
                  <label className="flex-1 inline-flex items-center justify-center px-3 py-2 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-primary hover:bg-primary-hover cursor-pointer">
                    <Plus className="-ml-1 mr-2 h-4 w-4" />
                    Subir
                    <input type="file" accept=".ttf,.otf,.woff" onChange={handleFontUpload} className="sr-only" />
                  </label>
                </div>
                <p className="mt-1 text-xs text-gray-500">Fuente actual: {customFontName}</p>
              </div>

              {/* CARGO SUPERIOR (ENCABEZADO) */}
              <div className="border-t border-gray-200 pt-4">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">Cargo Superior (Encabezado)</h3>
                    <p className="text-[11px] text-gray-500">
                      Ej. DIRECTOR DE SECCIONAL — selecciona qué cargo mostrar arriba
                    </p>
                  </div>
                  <label className="flex items-center cursor-pointer">
                    <span className="mr-2 text-xs text-gray-500">Fondo</span>
                    <div className="relative">
                      <input type="checkbox" className="sr-only" checked={showBgCargo} onChange={e => setShowBgCargo(e.target.checked)} />
                      <div className={`block w-8 h-5 rounded-full ${showBgCargo ? 'bg-primary' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition ${showBgCargo ? 'transform translate-x-3' : ''}`}></div>
                    </div>
                  </label>
                </div>

                <div className="space-y-2 mb-3">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">Qué cargo mostrar arriba</label>
                    <select
                      value={cargoSuperiorSource}
                      onChange={e => setCargoSuperiorSource(e.target.value as CargoSlotSource)}
                      className="block w-full border border-gray-300 rounded-md shadow-sm py-1.5 px-2.5 focus:ring-primary focus:border-primary text-xs bg-white"
                    >
                      <option value="auto">Automático (JDN → 2° Admin → Admin → Institucional)</option>
                      <option value="cargo_admin">Cargo Administrativo (ej. Director de Seccional)</option>
                      <option value="segundo_cargo_admin">2° Cargo Administrativo</option>
                      <option value="cargo_jdn">Cargo JDN</option>
                      <option value="cargo_institucional">Cargo Institucional / Profesional</option>
                      <option value="primera_especialidad">Primera Especialidad</option>
                      <option value="custom">Texto personalizado...</option>
                      <option value="none">Ocultar cargo superior</option>
                    </select>
                  </div>

                  {cargoSuperiorSource === 'custom' && (
                    <input
                      type="text"
                      value={cargoSuperiorCustom}
                      onChange={e => setCargoSuperiorCustom(e.target.value)}
                      placeholder="Ej. DIRECTOR DE SECCIONAL"
                      className="block w-full border border-gray-300 rounded-md shadow-sm py-1.5 px-2.5 focus:ring-primary focus:border-primary text-xs"
                    />
                  )}

                  {selectedSocorrista && cargoSuperiorSource !== 'none' && (
                    <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1 flex items-center justify-between gap-2">
                      <span className="truncate">
                        Vista previa:{' '}
                        <strong>
                          {(() => {
                            const txt = resolveCargoTextForSlot(selectedSocorrista, cargoSuperiorSource, cargoSuperiorCustom, 'superior');
                            return txt ? (cargoSuperiorUppercase ? txt.toUpperCase() : txt) : '(Sin dato en este campo)';
                          })()}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>

                {cargoSuperiorSource !== 'none' && (
                  <>
                    <div className="grid grid-cols-3 gap-2 mb-2">
                      <div>
                        <label className="block text-xs text-gray-500">Alineación</label>
                        <select
                          value={cargoSuperiorAlign}
                          onChange={e => setCargoSuperiorAlign(e.target.value as TextAlignOption)}
                          className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs bg-white"
                        >
                          <option value="left">Izquierda</option>
                          <option value="center">Centro</option>
                          <option value="right">Derecha</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Tamaño</label>
                        <input type="number" value={fontSizeCargo} onChange={e => setFontSizeCargo(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Color Texto</label>
                        <input type="color" value={fontColorCargo} onChange={e => setFontColorCargo(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md shadow-sm" />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 mb-2 items-end">
                      <div>
                        <label className="block text-xs text-gray-500">Posición X (%)</label>
                        <input type="number" value={posCargoX} onChange={e => setPosCargoX(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Posición Y (%)</label>
                        <input type="number" value={posCargoY} onChange={e => setPosCargoY(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs" />
                      </div>
                      <label className="flex items-center gap-1.5 text-xs text-gray-700 pb-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={cargoSuperiorUppercase}
                          onChange={e => setCargoSuperiorUppercase(e.target.checked)}
                          className="rounded border-gray-300 text-primary focus:ring-primary"
                        />
                        Mayúsculas
                      </label>
                    </div>

                    {showBgCargo && (
                      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-dashed border-gray-200">
                        <div>
                          <label className="block text-[11px] text-gray-500">Color Fondo</label>
                          <input type="color" value={bgColorCargo} onChange={e => setBgColorCargo(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md shadow-sm" />
                        </div>
                        <div>
                          <label className="block text-[11px] text-gray-500">Ancho (%)</label>
                          <input type="number" value={bgCargoWidth} onChange={e => setBgCargoWidth(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs" />
                        </div>
                        <div>
                          <label className="block text-[11px] text-gray-500">Alto (px)</label>
                          <input type="number" value={bgCargoHeight} onChange={e => setBgCargoHeight(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs" />
                        </div>
                        <div>
                          <label className="block text-[11px] text-gray-500">Redondez</label>
                          <input type="number" value={borderRadiusCargo} onChange={e => setBorderRadiusCargo(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs" />
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* SUB-CARGO (DEBAJO DEL CARGO SUPERIOR — ej. Rescatista) */}
              <div className="border-t border-gray-200 pt-4">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">Sub-cargo (Debajo del Cargo Superior)</h3>
                    <p className="text-[11px] text-gray-500">
                      Ej. Rescatista, Téc. en Enfermería, Socorrista
                    </p>
                  </div>
                  <label className="flex items-center cursor-pointer">
                    <span className="mr-2 text-xs text-gray-500">Mostrar</span>
                    <div className="relative">
                      <input type="checkbox" className="sr-only" checked={showSubCargo} onChange={e => setShowSubCargo(e.target.checked)} />
                      <div className={`block w-8 h-5 rounded-full ${showSubCargo ? 'bg-primary' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition ${showSubCargo ? 'transform translate-x-3' : ''}`}></div>
                    </div>
                  </label>
                </div>

                {showSubCargo && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-xs text-gray-600 mb-1">Qué cargo mostrar en sub-cargo</label>
                      <select
                        value={subCargoSource}
                        onChange={e => setSubCargoSource(e.target.value as CargoSlotSource)}
                        className="block w-full border border-gray-300 rounded-md shadow-sm py-1.5 px-2.5 focus:ring-primary focus:border-primary text-xs bg-white"
                      >
                        <option value="cargo_institucional">Cargo Institucional / Profesional (ej. Rescatista)</option>
                        <option value="auto">Automático (Cargo Institucional si es distinto al superior)</option>
                        <option value="cargo_admin">Cargo Administrativo</option>
                        <option value="segundo_cargo_admin">2° Cargo Administrativo</option>
                        <option value="cargo_jdn">Cargo JDN</option>
                        <option value="primera_especialidad">Primera Especialidad</option>
                        <option value="custom">Texto personalizado...</option>
                        <option value="none">Ocultar</option>
                      </select>
                    </div>

                    {subCargoSource === 'custom' && (
                      <input
                        type="text"
                        value={subCargoCustom}
                        onChange={e => setSubCargoCustom(e.target.value)}
                        placeholder="Ej. Rescatista"
                        className="block w-full border border-gray-300 rounded-md shadow-sm py-1.5 px-2.5 focus:ring-primary focus:border-primary text-xs"
                      />
                    )}

                    {selectedSocorrista && subCargoSource !== 'none' && (
                      <div className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
                        Vista previa:{' '}
                        <strong>
                          {(() => {
                            const txt = resolveCargoTextForSlot(selectedSocorrista, subCargoSource, subCargoCustom, 'sub');
                            return txt ? (subCargoUppercase ? txt.toUpperCase() : txt) : '(Sin dato en este campo)';
                          })()}
                        </strong>
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs text-gray-500">Alineación</label>
                        <select
                          value={subCargoAlign}
                          onChange={e => setSubCargoAlign(e.target.value as TextAlignOption)}
                          className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs bg-white"
                        >
                          <option value="left">Izquierda</option>
                          <option value="center">Centro</option>
                          <option value="right">Derecha</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Tamaño</label>
                        <input type="number" value={fontSizeSubCargo} onChange={e => setFontSizeSubCargo(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Color Texto</label>
                        <input type="color" value={fontColorSubCargo} onChange={e => setFontColorSubCargo(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md shadow-sm" />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs text-gray-500">Posición X (%)</label>
                        <input type="number" value={posSubCargoX} onChange={e => setPosSubCargoX(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Posición Y (%)</label>
                        <input type="number" value={posSubCargoY} onChange={e => setPosSubCargoY(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-1 px-2 text-xs" />
                      </div>
                    </div>

                    <div className="flex items-center gap-4 text-xs text-gray-700">
                      <label className="flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={subCargoBold}
                          onChange={e => setSubCargoBold(e.target.checked)}
                          className="rounded border-gray-300 text-primary focus:ring-primary"
                        />
                        Negrita
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={subCargoUppercase}
                          onChange={e => setSubCargoUppercase(e.target.checked)}
                          className="rounded border-gray-300 text-primary focus:ring-primary"
                        />
                        Mayúsculas
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* INSIGNIAS DE ESPECIALIDADES (HASTA MÁXIMO 4) */}
              <div className="border-t border-gray-200 pt-4">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-gray-900">Especialidades (Debajo del Nombre)</h3>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                          selectedEspecialidades.length >= MAX_CARNET_ESPECIALIDADES
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {selectedEspecialidades.length} / {MAX_CARNET_ESPECIALIDADES}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500">
                      Agrega hasta 4 especialidades (ej. APAA, Vertical, Vehicular) y define relleno o contorno.
                    </p>
                  </div>
                  <label className="flex items-center cursor-pointer shrink-0">
                    <span className="mr-2 text-xs text-gray-500">Mostrar</span>
                    <div className="relative">
                      <input type="checkbox" className="sr-only" checked={showEspecialidades} onChange={e => setShowEspecialidades(e.target.checked)} />
                      <div className={`block w-8 h-5 rounded-full ${showEspecialidades ? 'bg-primary' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition ${showEspecialidades ? 'transform translate-x-3' : ''}`}></div>
                    </div>
                  </label>
                </div>

                {showEspecialidades && (
                  <div className="space-y-3">
                    {/* Lista de insignias seleccionadas con estilo individual Relleno / Contorno y colores */}
                    {selectedEspecialidades.length > 0 ? (
                      <div className="space-y-2">
                        {selectedEspecialidades.map((chip, idx) => {
                          const resolved = resolveChipStyle(chip);
                          const isOutline = resolved.variant === 'outline';
                          return (
                            <div
                              key={`${chip.label}-${idx}`}
                              className="p-2.5 rounded-lg border border-gray-200 bg-gray-50/70 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span
                                  className="inline-flex items-center px-3 py-0.5 text-xs font-bold"
                                  style={{
                                    borderRadius: `${Math.min(espBorderRadius, 999)}px`,
                                    backgroundColor: isOutline ? 'transparent' : resolved.bgColor,
                                    color: resolved.textColor,
                                    border: isOutline
                                      ? `${Math.max(1.5, Math.min(espBorderWidth, 3))}px solid ${resolved.borderColor}`
                                      : '1.5px solid transparent',
                                  }}
                                >
                                  {espUppercase ? chip.label.toUpperCase() : chip.label}
                                </span>

                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateEspecialidadChipStyle(idx, {
                                        variant: isOutline ? 'filled' : 'outline',
                                      })
                                    }
                                    className={`px-2 py-1 rounded text-[11px] font-semibold border transition-colors cursor-pointer ${
                                      isOutline
                                        ? 'bg-white border-emerald-600 text-emerald-700 hover:bg-emerald-50'
                                        : 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800'
                                    }`}
                                    title="Alternar entre fondo sólido o solo contorno"
                                  >
                                    {isOutline ? 'Solo contorno' : 'Con relleno'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveEspecialidadChip(idx)}
                                    className="p-1 text-red-500 hover:text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                    title="Quitar especialidad"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-2">
                                <label className="flex items-center justify-between gap-2 text-[11px] text-gray-600 bg-white border border-gray-200 rounded px-2 py-1">
                                  <span>{isOutline ? 'Color contorno' : 'Color fondo'}</span>
                                  <input
                                    type="color"
                                    value={isOutline ? resolved.borderColor : resolved.bgColor}
                                    onChange={e =>
                                      handleUpdateEspecialidadChipStyle(
                                        idx,
                                        isOutline ? { borderColor: e.target.value } : { bgColor: e.target.value }
                                      )
                                    }
                                    className="h-5 w-7 border-0 p-0 bg-transparent cursor-pointer"
                                  />
                                </label>
                                <label className="flex items-center justify-between gap-2 text-[11px] text-gray-600 bg-white border border-gray-200 rounded px-2 py-1">
                                  <span>Color texto</span>
                                  <input
                                    type="color"
                                    value={resolved.textColor}
                                    onChange={e =>
                                      handleUpdateEspecialidadChipStyle(idx, { textColor: e.target.value })
                                    }
                                    className="h-5 w-7 border-0 p-0 bg-transparent cursor-pointer"
                                  />
                                </label>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-gray-500 bg-gray-50 border border-dashed border-gray-300 rounded-md p-2.5 text-center">
                        Sin especialidades seleccionadas para este carnet. Agrega abajo hasta {MAX_CARNET_ESPECIALIDADES}.
                      </div>
                    )}

                    {/* Agregar rápido desde catálogo o personalizado */}
                    {selectedEspecialidades.length < MAX_CARNET_ESPECIALIDADES && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {especialidadesCatalog
                            .filter(
                              (esp) =>
                                !selectedEspecialidades.some(
                                  (sel) => sel.label.toLowerCase() === esp.toLowerCase()
                                )
                            )
                            .map((esp) => (
                              <button
                                key={esp}
                                type="button"
                                onClick={() => handleAddEspecialidadChip(esp)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-900 text-[11px] font-medium transition-colors cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                {esp}
                              </button>
                            ))}
                        </div>

                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={customEspInput}
                            onChange={e => setCustomEspInput(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddEspecialidadChip(customEspInput);
                                setCustomEspInput('');
                              }
                            }}
                            placeholder="Otra especialidad (ej. BREC, Acuático)..."
                            className="flex-1 border border-gray-300 rounded-md shadow-sm py-1 px-2.5 text-xs focus:ring-primary focus:border-primary"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              handleAddEspecialidadChip(customEspInput);
                              setCustomEspInput('');
                            }}
                            disabled={!customEspInput.trim()}
                            className="px-2.5 py-1 rounded-md bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                          >
                            Agregar
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Estilo predeterminado y geometría de las insignias */}
                    <div className="p-2.5 rounded-lg border border-gray-200 bg-slate-50/70 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-gray-700">
                          Estilo predeterminado y posición (se guarda con el diseño)
                        </span>
                        <label className="flex items-center gap-1 text-[11px] text-gray-600 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={espUppercase}
                            onChange={e => setEspUppercase(e.target.checked)}
                            className="rounded border-gray-300 text-primary focus:ring-primary"
                          />
                          Mayúsculas
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-gray-500">Estilo base</label>
                          <select
                            value={espDefaultVariant}
                            onChange={e => setEspDefaultVariant(e.target.value as 'filled' | 'outline')}
                            className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs bg-white"
                          >
                            <option value="filled">Con relleno</option>
                            <option value="outline">Solo contorno</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-gray-500">Tamaño texto</label>
                          <input type="number" value={fontSizeEsp} onChange={e => setFontSizeEsp(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs bg-white" />
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        <div>
                          <label className="block text-[10px] text-gray-500 truncate">Fondo</label>
                          <input type="color" value={espBgColor} onChange={e => setEspBgColor(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md" />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-500 truncate">Txt Relleno</label>
                          <input type="color" value={espTextColor} onChange={e => setEspTextColor(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md" />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-500 truncate">Contorno</label>
                          <input type="color" value={espBorderColor} onChange={e => setEspBorderColor(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md" />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-500 truncate">Txt Contorno</label>
                          <input type="color" value={espOutlineTextColor} onChange={e => setEspOutlineTextColor(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md" />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-gray-500">Posición X (%)</label>
                          <input type="number" value={posEspX} onChange={e => setPosEspX(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs bg-white" />
                        </div>
                        <div>
                          <label className="block text-[11px] text-gray-500">Posición Y (%)</label>
                          <input type="number" value={posEspY} onChange={e => setPosEspY(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs bg-white" />
                        </div>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5">
                        <div>
                          <label className="block text-[10px] text-gray-500">Pad X</label>
                          <input type="number" value={espPaddingX} onChange={e => setEspPaddingX(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-1.5 text-xs bg-white" />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-500">Pad Y</label>
                          <input type="number" value={espPaddingY} onChange={e => setEspPaddingY(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-1.5 text-xs bg-white" />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-500">Espacio</label>
                          <input type="number" value={espGap} onChange={e => setEspGap(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-1.5 text-xs bg-white" />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-500">Radio</label>
                          <input type="number" value={espBorderRadius} onChange={e => setEspBorderRadius(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-1.5 text-xs bg-white" />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-500">Borde</label>
                          <input type="number" step="0.5" value={espBorderWidth} onChange={e => setEspBorderWidth(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-1.5 text-xs bg-white" />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-gray-200 pt-4">
                <h3 className="text-sm font-medium text-gray-900 mb-2">Foto del Socorrista</h3>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs text-gray-500">Tamaño (%)</label>
                    <input type="number" value={photoSize} onChange={e => setPhotoSize(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Posición X (%)</label>
                    <input type="number" value={posPhotoX} onChange={e => setPosPhotoX(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Posición Y (%)</label>
                    <input type="number" value={posPhotoY} onChange={e => setPosPhotoY(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 pt-4">
                <h3 className="text-sm font-medium text-gray-900 mb-2">Nombres</h3>
                <div className="grid grid-cols-2 gap-4 mb-2">
                  <div>
                    <label className="block text-xs text-gray-500">Tamaño</label>
                    <input type="number" value={fontSizeNames} onChange={e => setFontSizeNames(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Color</label>
                    <input type="color" value={fontColorNames} onChange={e => setFontColorNames(e.target.value)} className="mt-1 block w-full h-8 border-gray-300 rounded-md shadow-sm" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-gray-500">Posición X (%)</label>
                    <input type="number" value={posNamesX} onChange={e => setPosNamesX(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Posición Y (%)</label>
                    <input type="number" value={posNamesY} onChange={e => setPosNamesY(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 pt-4">
                <h3 className="text-sm font-medium text-gray-900 mb-2">Apellidos</h3>
                <div className="grid grid-cols-2 gap-4 mb-2">
                  <div>
                    <label className="block text-xs text-gray-500">Tamaño</label>
                    <input type="number" value={fontSizeLastNames} onChange={e => setFontSizeLastNames(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Color</label>
                    <input type="color" value={fontColorLastNames} onChange={e => setFontColorLastNames(e.target.value)} className="mt-1 block w-full h-8 border-gray-300 rounded-md shadow-sm" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-gray-500">Posición X (%)</label>
                    <input type="number" value={posLastNamesX} onChange={e => setPosLastNamesX(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Posición Y (%)</label>
                    <input type="number" value={posLastNamesY} onChange={e => setPosLastNamesY(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 pt-4">
                <h3 className="text-sm font-medium text-gray-900 mb-2">Seccional</h3>
                <div className="grid grid-cols-2 gap-4 mb-2">
                  <div>
                    <label className="block text-xs text-gray-500">Tamaño</label>
                    <input type="number" value={fontSizeSeccional} onChange={e => setFontSizeSeccional(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Color</label>
                    <input type="color" value={fontColorSeccional} onChange={e => setFontColorSeccional(e.target.value)} className="mt-1 block w-full h-8 border-gray-300 rounded-md shadow-sm" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-gray-500">Posición X (%)</label>
                    <input type="number" value={posSeccionalX} onChange={e => setPosSeccionalX(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Posición Y (%)</label>
                    <input type="number" value={posSeccionalY} onChange={e => setPosSeccionalY(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 pt-4">
                <h3 className="text-sm font-medium text-gray-900 mb-2">DUI</h3>
                <div className="grid grid-cols-2 gap-4 mb-2">
                  <div>
                    <label className="block text-xs text-gray-500">Tamaño</label>
                    <input type="number" value={fontSizeDui} onChange={e => setFontSizeDui(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Color</label>
                    <input type="color" value={fontColorDui} onChange={e => setFontColorDui(e.target.value)} className="mt-1 block w-full h-8 border-gray-300 rounded-md shadow-sm" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-gray-500">Posición X (%)</label>
                    <input type="number" value={posDuiX} onChange={e => setPosDuiX(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Posición Y (%)</label>
                    <input type="number" value={posDuiY} onChange={e => setPosDuiY(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 pt-4">
                <h3 className="text-sm font-medium text-gray-900 mb-2">Carnet</h3>
                <div className="grid grid-cols-2 gap-4 mb-2">
                  <div>
                    <label className="block text-xs text-gray-500">Tamaño</label>
                    <input type="number" value={fontSizeCarnet} onChange={e => setFontSizeCarnet(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Color</label>
                    <input type="color" value={fontColorCarnet} onChange={e => setFontColorCarnet(e.target.value)} className="mt-1 block w-full h-8 border-gray-300 rounded-md shadow-sm" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-gray-500">Posición X (%)</label>
                    <input type="number" value={posCarnetX} onChange={e => setPosCarnetX(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Posición Y (%)</label>
                    <input type="number" value={posCarnetY} onChange={e => setPosCarnetY(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                  </div>
                </div>
              </div>

              {/* Fecha de Vencimiento opcional */}
              <div className="border-t border-gray-200 pt-4">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h3 className="text-sm font-medium text-gray-900">Fecha de Vencimiento</h3>
                    <p className="text-[11px] text-gray-500">Actívalo solo si tu plantilla no la trae fija</p>
                  </div>
                  <label className="flex items-center cursor-pointer">
                    <span className="mr-2 text-xs text-gray-500">Mostrar</span>
                    <div className="relative">
                      <input type="checkbox" className="sr-only" checked={showVencimiento} onChange={e => setShowVencimiento(e.target.checked)} />
                      <div className={`block w-8 h-5 rounded-full ${showVencimiento ? 'bg-primary' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition ${showVencimiento ? 'transform translate-x-3' : ''}`}></div>
                    </div>
                  </label>
                </div>
                {showVencimiento && (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-xs text-gray-500">Texto (ej. 31/12/2028)</label>
                      <input type="text" value={vencimientoText} onChange={e => setVencimientoText(e.target.value)} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2.5 text-xs" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs text-gray-500">Tamaño</label>
                        <input type="number" value={fontSizeVencimiento} onChange={e => setFontSizeVencimiento(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Color</label>
                        <input type="color" value={fontColorVencimiento} onChange={e => setFontColorVencimiento(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs text-gray-500">Posición X (%)</label>
                        <input type="number" value={posVencimientoX} onChange={e => setPosVencimientoX(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Posición Y (%)</label>
                        <input type="number" value={posVencimientoY} onChange={e => setPosVencimientoY(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Opciones heredadas para plantillas anteriores */}
              <div className="border-t border-gray-200 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-semibold text-gray-700">Línea de texto de especialidades (modo clásico)</h4>
                    <p className="text-[11px] text-gray-500">Opcional para plantillas anteriores sin insignias</p>
                  </div>
                  <label className="flex items-center cursor-pointer">
                    <div className="relative">
                      <input type="checkbox" className="sr-only" checked={showCargoSecundario} onChange={e => setShowCargoSecundario(e.target.checked)} />
                      <div className={`block w-8 h-5 rounded-full ${showCargoSecundario ? 'bg-primary' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition ${showCargoSecundario ? 'transform translate-x-3' : ''}`}></div>
                    </div>
                  </label>
                </div>
                {showCargoSecundario && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[11px] text-gray-500">Tamaño</label>
                      <input type="number" value={fontSizeCargoSecundario} onChange={e => setFontSizeCargoSecundario(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-500">Color</label>
                      <input type="color" value={fontColorCargoSecundario} onChange={e => setFontColorCargoSecundario(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-500">Separador</label>
                      <select value={cargoSecundarioSeparator} onChange={e => setCargoSecundarioSeparator(e.target.value)} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs bg-white">
                        <option value=" | ">Barra ( | )</option>
                        <option value=" • ">Punto ( • )</option>
                        <option value=" - ">Guion ( - )</option>
                        <option value=" / ">Diagonal ( / )</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-gray-500">Espacio Y (px)</label>
                      <input type="number" value={cargoSecundarioGap} onChange={e => setCargoSecundarioGap(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-dashed border-gray-200">
                  <div>
                    <h4 className="text-xs font-semibold text-gray-700">Caja adicional de Cargo Administrativo</h4>
                    <p className="text-[11px] text-gray-500">Solo para plantillas que requieren doble caja</p>
                  </div>
                  <label className="flex items-center cursor-pointer">
                    <div className="relative">
                      <input type="checkbox" className="sr-only" checked={showCargoAdminLegacy} onChange={e => setShowCargoAdminLegacy(e.target.checked)} />
                      <div className={`block w-8 h-5 rounded-full ${showCargoAdminLegacy ? 'bg-primary' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition ${showCargoAdminLegacy ? 'transform translate-x-3' : ''}`}></div>
                    </div>
                  </label>
                </div>

                {showCargoAdminLegacy && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-end">
                      <label className="flex items-center cursor-pointer">
                        <span className="mr-2 text-xs text-gray-500">Fondo</span>
                        <div className="relative">
                          <input type="checkbox" className="sr-only" checked={showBgCargoAdmin} onChange={e => setShowBgCargoAdmin(e.target.checked)} />
                          <div className={`block w-8 h-5 rounded-full ${showBgCargoAdmin ? 'bg-primary' : 'bg-gray-300'}`}></div>
                          <div className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition ${showBgCargoAdmin ? 'transform translate-x-3' : ''}`}></div>
                        </div>
                      </label>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs text-gray-500">Tamaño</label>
                        <input type="number" value={fontSizeCargoAdmin} onChange={e => setFontSizeCargoAdmin(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Ancho Fondo (%)</label>
                        <input type="number" value={bgCargoAdminWidth} onChange={e => setBgCargoAdminWidth(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Alto Fondo (px)</label>
                        <input type="number" value={bgCargoAdminHeight} onChange={e => setBgCargoAdminHeight(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs text-gray-500">Color Texto</label>
                        <input type="color" value={fontColorCargoAdmin} onChange={e => setFontColorCargoAdmin(e.target.value)} className="mt-1 block w-full h-7 border border-gray-300 rounded-md" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Color Fondo</label>
                        <input type="color" value={bgColorCargoAdmin} onChange={e => setBgColorCargoAdmin(e.target.value)} disabled={!showBgCargoAdmin} className="mt-1 block w-full h-7 border border-gray-300 rounded-md disabled:opacity-50" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Redondez</label>
                        <input type="number" value={borderRadiusCargoAdmin} onChange={e => setBorderRadiusCargoAdmin(Number(e.target.value))} disabled={!showBgCargoAdmin} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs disabled:opacity-50" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs text-gray-500">Posición X (%)</label>
                        <input type="number" value={posCargoAdminX} onChange={e => setPosCargoAdminX(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Posición Y (%)</label>
                        <input type="number" value={posCargoAdminY} onChange={e => setPosCargoAdminY(Number(e.target.value))} className="mt-1 block w-full border border-gray-300 rounded-md py-1 px-2 text-xs" />
                      </div>
                    </div>
                  </div>
                )}
              </div>


              <div className="border-t border-gray-200 pt-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-2">
                    <h4 className="text-sm font-medium text-gray-900">Autorización Vehicular</h4>
                    <input
                      type="checkbox"
                      checked={showMotorista}
                      onChange={(e) => setShowMotorista(e.target.checked)}
                      className="h-4 w-4 text-primary focus:ring-primary border-gray-300 rounded"
                      title="Activar o desactivar credencial"
                    />
                  </div>
                  <label className="flex items-center cursor-pointer">
                    <span className="mr-2 text-xs text-gray-500">Fondo</span>
                    <div className="relative">
                      <input type="checkbox" className="sr-only" checked={showBgMotorista} onChange={e => setShowBgMotorista(e.target.checked)} />
                      <div className={`block w-8 h-5 rounded-full ${showBgMotorista ? 'bg-primary' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-3 h-3 rounded-full transition ${showBgMotorista ? 'transform translate-x-3' : ''}`}></div>
                    </div>
                  </label>
                </div>
                {selectedSocorrista && (
                  <div className="mb-2">
                    {selectedSocorrista.motorista_autorizado ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-800">
                        ✓ Conductor autorizado en sistema
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-800">
                        ⓘ Modo diseño: visible en vista previa
                      </span>
                    )}
                  </div>
                )}
                {showMotorista && (
                  <>
                    <div className="grid grid-cols-3 gap-2 mb-2">
                      <div>
                        <label className="block text-xs text-gray-500">Tamaño</label>
                        <input type="number" value={fontSizeMotorista} onChange={e => setFontSizeMotorista(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Ancho Fondo (%)</label>
                        <input type="number" value={bgMotoristaWidth} onChange={e => setBgMotoristaWidth(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Alto Fondo (px)</label>
                        <input type="number" value={bgMotoristaHeight} onChange={e => setBgMotoristaHeight(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 mb-2">
                      <div>
                        <label className="block text-xs text-gray-500">Color Texto</label>
                        <input type="color" value={fontColorMotorista} onChange={e => setFontColorMotorista(e.target.value)} className="mt-1 block w-full h-8 border-gray-300 rounded-md shadow-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Color Fondo</label>
                        <input type="color" value={bgColorMotorista} onChange={e => setBgColorMotorista(e.target.value)} disabled={!showBgMotorista} className="mt-1 block w-full h-8 border-gray-300 rounded-md shadow-sm disabled:opacity-50" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Redondez</label>
                        <input type="number" value={borderRadiusMotorista} onChange={e => setBorderRadiusMotorista(Number(e.target.value))} disabled={!showBgMotorista} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm disabled:opacity-50" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-gray-500">Posición X (%)</label>
                        <input type="number" value={posMotoristaX} onChange={e => setPosMotoristaX(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500">Posición Y (%)</label>
                        <input type="number" value={posMotoristaY} onChange={e => setPosMotoristaY(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="border-t border-gray-200 pt-4">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-medium text-gray-900">Código QR de Verificación</h3>
                  <label className="flex items-center cursor-pointer">
                    <div className="relative">
                      <input type="checkbox" className="sr-only" checked={showQR} onChange={e => setShowQR(e.target.checked)} />
                      <div className={`block w-10 h-6 rounded-full ${showQR ? 'bg-primary' : 'bg-gray-300'}`}></div>
                      <div className={`dot absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition ${showQR ? 'transform translate-x-4' : ''}`}></div>
                    </div>
                  </label>
                </div>
                {showQR && (
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-xs text-gray-500">Tamaño (%)</label>
                      <input type="number" value={qrSize} onChange={e => setQrSize(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500">Posición X (%)</label>
                      <input type="number" value={posQrX} onChange={e => setPosQrX(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500">Posición Y (%)</label>
                      <input type="number" value={posQrY} onChange={e => setPosQrY(Number(e.target.value))} className="mt-1 block w-full border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Vista Previa */}
        <div className="lg:col-span-7 space-y-6 lg:sticky lg:top-6 self-start">
          <div className="bg-white shadow rounded-lg p-6 flex flex-col items-center">
            <div className="flex flex-wrap items-center justify-between gap-2 w-full mb-4">
              <h2 className="text-lg font-medium text-gray-900">5. Vista Previa y Generar</h2>
              <div className="flex flex-wrap items-center gap-2">
                <CarnetGuidelinesToggleButton
                  visible={showGuidelines}
                  count={guidelinesState.guides.length}
                  onClick={handleToggleGuidelines}
                />
                <button
                  type="button"
                  onClick={handleOpenGenerateStatusModal}
                  disabled={!templateImage || !selectedSocorrista || !selectedSocorrista.foto_url || saving}
                  className="inline-flex items-center px-4 py-2 border border-transparent shadow-sm text-sm font-semibold rounded-lg text-white bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:opacity-50 cursor-pointer"
                >
                  <Save className="-ml-1 mr-2 h-5 w-5" />
                  {saving ? 'Generando...' : 'Generar Carnet'}
                </button>
              </div>
            </div>

            <CarnetGuidelinesToolbar
              visible={showGuidelines}
              state={guidelinesState}
              selectedId={selectedGuidelineId}
              onChangeState={handleGuidelinesStateChange}
              onSelectId={setSelectedGuidelineId}
              onToggleVisible={handleToggleGuidelines}
            />
            
            <div
              className="w-full flex justify-center bg-gray-100 rounded-lg p-4 min-h-[500px] overflow-auto"
              onClick={() => {
                if (selectedGuidelineId) setSelectedGuidelineId(null);
              }}
            >
              {!templateImage ? (
                <div className="flex flex-col items-center justify-center text-gray-500">
                  <ImageIcon className="h-16 w-16 mb-2 opacity-50" />
                  <p>Sube una plantilla para comenzar</p>
                </div>
              ) : !selectedSocorrista ? (
                <div className="flex flex-col items-center justify-center text-gray-500">
                  <Search className="h-16 w-16 mb-2 opacity-50" />
                  <p>Selecciona un socorrista</p>
                </div>
              ) : !selectedSocorrista.foto_url ? (
                <div className="flex flex-col items-center justify-center text-red-500">
                  <ImageIcon className="h-16 w-16 mb-2 opacity-50" />
                  <p className="font-medium">Falta una foto para generar carnet</p>
                  <p className="text-sm mt-2 text-gray-500">Por favor, agrega una foto en el perfil del socorrista primero.</p>
                </div>
              ) : (
                <div className="relative inline-block">
                  <canvas 
                    ref={canvasRef} 
                    className="block max-w-full h-auto shadow-lg border border-gray-200"
                    style={{ maxHeight: '800px' }}
                  />
                  <CarnetGuidelinesOverlay
                    visible={showGuidelines}
                    state={guidelinesState}
                    selectedId={selectedGuidelineId}
                    onChangeState={handleGuidelinesStateChange}
                    onSelectId={setSelectedGuidelineId}
                  />
                  {watermarkEnabled && role !== 'admin' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none bg-black/10 rounded-lg">
                      <div className="transform -rotate-45 text-white/70 font-bold text-center w-[200%]">
                        <p className="text-sm sm:text-base tracking-wider uppercase drop-shadow-md">
                          Cruz Verde Salvadoreña<br/>Sistema Interno
                        </p>
                        <p className="text-xs sm:text-sm mt-1 opacity-80 drop-shadow-md">
                          Visualizado por: {userName || 'Usuario'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {/* Modals */}
      {showPresetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-4 border-b border-gray-200 flex justify-between items-center bg-gray-50">
              <h3 className="text-lg font-medium text-gray-900">Presets de Ajustes</h3>
              <button onClick={() => setShowPresetModal(false)} className="text-gray-400 hover:text-gray-500">
                <XCircle className="h-6 w-6" />
              </button>
            </div>
            <div className="p-4 max-h-96 overflow-y-auto">
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1">Guardar ajustes actuales como:</label>
                <div className="flex space-x-2">
                  <input 
                    type="text" 
                    value={presetName} 
                    onChange={e => setPresetName(e.target.value)}
                    placeholder="Nombre del preset..."
                    className="flex-1 border-gray-300 rounded-md shadow-sm focus:ring-primary focus:border-primary sm:text-sm"
                  />
                  <button 
                    onClick={() => savePreset(presetName)}
                    className="inline-flex items-center px-3 py-2 border border-transparent text-sm font-medium rounded-md text-white bg-green-600 hover:bg-green-700"
                  >
                    <Save className="h-4 w-4 mr-1" />
                    Guardar
                  </button>
                </div>
              </div>
              
              <h4 className="text-sm font-semibold text-gray-700 mb-2">Presets Guardados</h4>
              <ul className="divide-y divide-gray-200 border border-gray-200 rounded-md">
                {presets.length > 0 ? presets.map(p => (
                  <li key={p.id} className="p-3 flex items-center justify-between hover:bg-gray-50">
                    <span className="text-sm font-medium text-gray-900">{p.nombre}</span>
                    <div className="flex space-x-2">
                      <button 
                        onClick={() => applyPreset(p)}
                        className="text-primary hover:text-primary-hover text-xs font-bold"
                      >
                        Aplicar
                      </button>
                      <button 
                        onClick={() => deletePreset(p.id)}
                        className="text-red-600 hover:text-red-800"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                )) : (
                  <li className="p-4 text-sm text-gray-500 text-center">No hay presets guardados</li>
                )}
              </ul>
            </div>
          </div>
        </div>
      )}


      {previewTemplate && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4" onClick={() => setPreviewTemplate(null)}>
          <div className="relative bg-white rounded-lg shadow-2xl max-w-4xl w-full overflow-hidden" onClick={e => e.stopPropagation()}>
            <button onClick={() => setPreviewTemplate(null)} className="absolute top-4 right-4 text-gray-500 hover:text-gray-700 bg-white rounded-full p-1 shadow-md">
              <XCircle className="h-8 w-8" />
            </button>
            <div className="p-4">
              <div className="w-full flex items-center justify-center bg-gray-100 rounded-lg overflow-hidden p-4">
                <img src={previewTemplate} alt="Vista Previa" className="max-w-full h-auto max-h-[80vh] object-contain drop-shadow-lg bg-white" crossOrigin="anonymous" referrerPolicy="no-referrer" />
              </div>
              <div className="mt-4 flex justify-center">
                <button 
                  onClick={() => { loadSavedTemplate(previewTemplate); setPreviewTemplate(null); setShowTemplateModal(false); }}
                  className="px-6 py-2 bg-primary text-white rounded-md hover:bg-primary-hover font-medium"
                >
                  Usar esta plantilla
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showFontModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-4 border-b border-gray-200 flex justify-between items-center bg-gray-50">
              <h3 className="text-lg font-medium text-gray-900">Fuentes Guardadas</h3>
              <button onClick={() => setShowFontModal(false)} className="text-gray-400 hover:text-gray-500">
                <XCircle className="h-6 w-6" />
              </button>
            </div>
            <div className="p-4 max-h-96 overflow-y-auto">
              <ul className="divide-y divide-gray-200 border border-gray-200 rounded-md">
                {savedFonts.length > 0 ? savedFonts.map(f => (
                  <li key={f.id} className="p-3 flex items-center justify-between hover:bg-gray-50 cursor-pointer" onClick={() => loadSavedFont(f)}>
                    <span className="text-sm font-medium text-gray-900" style={{ fontFamily: f.nombre }}>{f.nombre}</span>
                    <span className="text-primary text-xs font-bold">Usar</span>
                  </li>
                )) : (
                  <li className="p-4 text-sm text-gray-500 text-center">No hay fuentes guardadas</li>
                )}
              </ul>
            </div>
          </div>
        </div>
      )}

      {showGenerateStatusModal && selectedSocorrista && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={() => {
            if (!saving) setShowGenerateStatusModal(false);
          }}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/80 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Printer className="w-4.5 h-4.5 text-emerald-700" />
                  Confirmar generación y estado de solicitud
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Elige el estado al que pasará la solicitud de carnet al guardar esta emisión.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowGenerateStatusModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/60 transition-colors disabled:opacity-50 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {selectedSocorrista.primer_nombre} {selectedSocorrista.primer_apellido}
                  </p>
                  <p className="text-xs text-slate-500">
                    Carnet <span className="font-mono font-semibold text-slate-700">{selectedSocorrista.carnet}</span>
                    {selectedSocorrista.seccional_nombre ? ` · ${selectedSocorrista.seccional_nombre}` : ''}
                  </p>
                </div>
                {selectedSocorrista.solicitud?.estado_solicitud && (
                  <div className="text-right">
                    <span className="block text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                      Estado actual
                    </span>
                    <span className="inline-flex items-center mt-0.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-white border-slate-200 text-slate-700">
                      {selectedSocorrista.solicitud.estado_solicitud}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                  ¿A qué estado deseas cambiar la solicitud?
                </label>
                <div className="space-y-2">
                  {GENERATE_CARNET_STATUS_OPTIONS.map((opt) => {
                    const isSelected = generateTargetStatus === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={saving}
                        onClick={() => setGenerateTargetStatus(opt.value)}
                        className={`w-full text-left p-3 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50/60 ring-2 ring-emerald-500/20'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                            isSelected ? 'border-emerald-600 bg-emerald-600' : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-900">{opt.label}</span>
                            {opt.recommended && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-violet-100 text-violet-800 border border-violet-200">
                                Sugerido
                              </span>
                            )}
                            {opt.value === 'Lista para entrega' && (
                              <PackageCheck className="w-3.5 h-3.5 text-teal-600" />
                            )}
                            {opt.value === 'En revisión' && (
                              <Clock className="w-3.5 h-3.5 text-sky-600" />
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">{opt.description}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {generateTargetStatus !== '__KEEP__' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nota u observación {generateTargetStatus === 'Observada' ? '(recomendada)' : '(opcional)'}
                  </label>
                  <textarea
                    rows={2}
                    value={generateStatusNote}
                    onChange={(e) => setGenerateStatusNote(e.target.value)}
                    disabled={saving}
                    placeholder="Ej: Enviado a lote de impresión #12, listo para retirar en sede central..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                  />
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowGenerateStatusModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveCarnet(generateTargetStatus, generateStatusNote)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Generando carnet...' : 'Confirmar y Generar Carnet'}
              </button>
            </div>
          </div>
        </div>
      )}

      <CarnetPhotoCaptureModal
        isOpen={showPhotoEditModal}
        onClose={() => setShowPhotoEditModal(false)}
        onPhotoReady={(file) => {
          handleCarnetPhotoCropped(file);
        }}
        initialImageSrc={
          selectedSocorrista?.solicitud?.foto_url || selectedSocorrista?.foto_url || null
        }
        initialFallbackSrc={selectedSocorrista?.foto_url || null}
        title={
          selectedSocorrista
            ? `Recortar / Editar Fotografía — ${selectedSocorrista.primer_nombre} ${selectedSocorrista.primer_apellido}`
            : 'Recortar Fotografía para Carnet'
        }
      />
    </div>
  );
}
