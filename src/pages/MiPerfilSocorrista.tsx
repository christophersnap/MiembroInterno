import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  User,
  Lock,
  Camera,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Pencil,
  Send,
  X,
  Car,
  PhoneCall,
  Award,
  BookOpen,
  FileText,
  IdCard,
  RotateCcw,
  MapPin,
  Phone,
  Mail,
  Droplets,
  Calendar,
  Briefcase,
  HeartPulse,
  ShieldCheck,
  History,
  Sparkles,
  Users,
  Search,
  ChevronRight,
  ScanFace,
  Plus,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { logActivity } from '../lib/logger';
import { formatFechaHoraSV, formatFechaSV, getElSalvadorIsoTimestamp } from '../utils/dateUtils';
import { optimizeImageForUpload, getExtensionFromFile } from '../utils/imageOptimizer';
import { getSocorristaDocumentoInfo } from '../utils/socorristaDocumento';
import {
  EDITABLE_PERFIL_FIELDS,
  EDITABLE_PERFIL_FIELD_LABELS,
  SolicitudCambioPerfil,
  normalizeFieldValue,
  formatPerfilFieldDisplay,
  getCampoDecisionEstado,
} from '../utils/socorristaPerfilCambios';
import {
  BadgeId,
  DEFAULT_INSIGNIAS_CATALOG,
  DEFAULT_PEER_VISIBILITY,
  PeerProfileVisibilityConfig,
  VerificationBadgeDefinition,
  fetchAllSocorristasInsigniasMap,
  fetchSocorristaInsignias,
  fetchSocorristaProfileSettings,
  resolveGeneratedCarnetUrl,
} from '../lib/perfilSocialConfig';
import VerificationBadgesList from '../components/socorristas/VerificationBadgesList';
import GeneratedCarnetModal from '../components/socorristas/GeneratedCarnetModal';
import SocialPeerProfileView from '../components/socorristas/SocialPeerProfileView';
import MiSeccionalDirectory from '../components/socorristas/MiSeccionalDirectory';
import CarnetPhotoCaptureModal, { CarnetPhotoReadyMeta } from '../components/common/CarnetPhotoCaptureModal';
import { fetchHistorialEmisionesCarnet } from '../lib/carnetHistorial';
import {
  parseEspecialidades,
  loadCargosCatalog,
  getCachedCargosCatalog,
  normalizeCargoRuleKey,
} from '../utils/cargosCatalog';

const TIPOS_SANGRE = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Desconocido'];
const CLASES_LICENCIA_VEHICULO = ['Particular', 'Liviana', 'Pesada', 'Pesada T', 'Juvenil'];
const ESTADOS_CIVILES = ['Soltero/a', 'Casado/a', 'Acompañado/a', 'Divorciado/a', 'Viudo/a'];

type ProfileSocialTab = 'perfil' | 'seccional' | 'cursos' | 'meritos' | 'solicitudes';

function formatPhoneSv(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4, 8)}`;
}

function formatDuiMask(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 9);
  if (digits.length <= 8) return digits;
  return `${digits.slice(0, 8)}-${digits.slice(8, 9)}`;
}

function computeYearsOfService(fechaIngreso?: string | null): string {
  if (!fechaIngreso) return '0';
  const parts = String(fechaIngreso).split('T')[0].split('-');
  if (parts.length !== 3) return '0';
  const start = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(start.getTime())) return '0';
  const now = new Date();
  let years = now.getFullYear() - start.getFullYear();
  const monthDiff = now.getMonth() - start.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < start.getDate())) {
    years -= 1;
  }
  if (years < 1) {
    const months = Math.max(
      0,
      (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth())
    );
    return months <= 0 ? '<1m' : `${months}m`;
  }
  return String(years);
}

function checkIsMinorSocorrista(fechaNacimiento?: string | null, dui?: string | null): boolean {
  if (String(dui || '').trim().toLowerCase() === 'menor de edad') return true;
  if (!fechaNacimiento) return false;
  const parts = String(fechaNacimiento).split('T')[0].split('-');
  if (parts.length !== 3) return false;
  const birth = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(birth.getTime())) return false;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age -= 1;
  return age >= 0 && age < 18;
}

export default function MiPerfilSocorrista() {
  const { user, role, permissions, socorristaId, socorristaCarnet, userName } = useAuth();

  const canViewOwnCarnet = Boolean(
    role === 'admin' || role === 'superadmin' || permissions.ver_mi_carnet_digital
  );
  const canDownloadOwnCarnet = Boolean(
    canViewOwnCarnet &&
      (role === 'admin' || role === 'superadmin' || permissions.descargar_mi_carnet_digital)
  );

  const [loading, setLoading] = useState(true);
  const [socorrista, setSocorrista] = useState<any>(null);
  const [cursos, setCursos] = useState<any[]>([]);
  const [meritos, setMeritos] = useState<any[]>([]);
  const [solicitudesCambio, setSolicitudesCambio] = useState<SolicitudCambioPerfil[]>([]);
  const [tableMissing, setTableMissing] = useState(false);

  // Carnet oficial YA generado (no inventa uno nuevo)
  const [carnetGeneradoUrl, setCarnetGeneradoUrl] = useState<string | null>(null);
  const [fechaGeneracionCarnet, setFechaGeneracionCarnet] = useState<string | null>(null);
  const [carnetEmisionNumero, setCarnetEmisionNumero] = useState<number | null>(null);

  // Insignias y configuración social de compañeros de seccional
  const [assignedBadges, setAssignedBadges] = useState<BadgeId[]>([]);
  const [badgesCatalog, setBadgesCatalog] = useState<VerificationBadgeDefinition[]>(
    DEFAULT_INSIGNIAS_CATALOG
  );
  const [peerVisibility, setPeerVisibility] = useState<PeerProfileVisibilityConfig>({
    ...DEFAULT_PEER_VISIBILITY,
  });

  // Directorio "Mi Seccional" y visor de compañero
  const [compas, setCompas] = useState<any[]>([]);
  const [loadingCompas, setLoadingCompas] = useState(false);
  const [compasSearch, setCompasSearch] = useState('');
  const [selectedPeerId, setSelectedPeerId] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useState<ProfileSocialTab>('perfil');
  const [showEditSheet, setShowEditSheet] = useState(false);
  const [showCarnetModal, setShowCarnetModal] = useState(false);

  const [editForm, setEditForm] = useState<Record<string, any>>({});
  const [editEspecialidades, setEditEspecialidades] = useState<string[]>([]);
  const [customEspInput, setCustomEspInput] = useState('');
  const [cargosCatalog, setCargosCatalog] = useState(() => getCachedCargosCatalog());
  const [tieneLicVehiculo, setTieneLicVehiculo] = useState(false);
  const [tieneLicMoto, setTieneLicMoto] = useState(false);
  const [comentario, setComentario] = useState('');

  const [newPhotoFile, setNewPhotoFile] = useState<File | null>(null);
  const [newPhotoPreview, setNewPhotoPreview] = useState<string | null>(null);
  const [newPhotoMeta, setNewPhotoMeta] = useState<CarnetPhotoReadyMeta | null>(null);
  const [showPhotoCaptureModal, setShowPhotoCaptureModal] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showNotice = (text: string, type: 'success' | 'error' = 'success') => {
    setNotice({ text, type });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  const populateEditForm = useCallback((row: any) => {
    const initial: Record<string, any> = {};
    EDITABLE_PERFIL_FIELDS.forEach((f) => {
      if (f.key === 'especialidades') return;
      initial[f.key] = row?.[f.key] ?? '';
    });
    setEditForm(initial);
    setEditEspecialidades(parseEspecialidades(row?.especialidades, row?.cargos_secundarios));
    setCustomEspInput('');
    setTieneLicVehiculo(Boolean(row?.licencia_vehiculo_numero));
    setTieneLicMoto(Boolean(row?.licencia_moto_numero));
    setNewPhotoFile(null);
    setNewPhotoPreview(null);
    setNewPhotoMeta(null);
    setComentario('');
  }, []);

  const loadCompasSeccional = useCallback(
    async (seccionalIdVal: number | null | undefined, vis: PeerProfileVisibilityConfig) => {
      if (!vis.directorio_seccional_habilitado) {
        setCompas([]);
        return;
      }
      setLoadingCompas(true);
      try {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('get_compas_seccional_socorrista');
        if (!rpcErr && rpcRes && rpcRes.ok && Array.isArray(rpcRes.items)) {
          setCompas(rpcRes.items);
          return;
        }

        // Respaldo si aún no se aplica Migración 66
        if (!seccionalIdVal) {
          setCompas([]);
          return;
        }
        const [listRes, mapRes] = await Promise.all([
          supabase
            .from('socorristas')
            .select(
              'id, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, foto_url, carnet, seccional_id, cargo_institucional, cargo_administrativo, segundo_cargo_administrativo, cargo_jdn, especialidades, cargos_secundarios, estado, fecha_ingreso, seccionales!socorristas_seccional_id_fkey(nombre)'
            )
            .eq('seccional_id', seccionalIdVal)
            .neq('id', socorristaId || 0)
            .order('primer_nombre', { ascending: true }),
          fetchAllSocorristasInsigniasMap(),
        ]);

        if (!listRes.error && Array.isArray(listRes.data)) {
          const onlyActive = listRes.data.filter(
            (r: any) => String(r.estado || 'Activo').trim().toLowerCase() === 'activo'
          );
          const sortedByAntiguedad = [...onlyActive].sort((a: any, b: any) => {
            const aDate = a.fecha_ingreso ? String(a.fecha_ingreso) : '9999-99-99';
            const bDate = b.fecha_ingreso ? String(b.fecha_ingreso) : '9999-99-99';
            return aDate.localeCompare(bDate) || Number(a.id) - Number(b.id);
          });
          const antiguedadRank = new Map<number, number>();
          sortedByAntiguedad.forEach((r: any, idx: number) => antiguedadRank.set(Number(r.id), idx + 1));

          setCompas(
            onlyActive.map((r: any) => ({
              id: r.id,
              primer_nombre: r.primer_nombre,
              segundo_nombre: r.segundo_nombre,
              primer_apellido: r.primer_apellido,
              segundo_apellido: r.segundo_apellido,
              foto_url: vis.foto_perfil ? r.foto_url : null,
              carnet: vis.carnet_numero ? r.carnet : null,
              seccional_id: r.seccional_id,
              seccional_nombre: vis.seccional
                ? Array.isArray(r.seccionales)
                  ? r.seccionales[0]?.nombre
                  : r.seccionales?.nombre
                : null,
              cargo_institucional: vis.cargo_institucional ? r.cargo_institucional : null,
              cargo_administrativo: vis.cargo_administrativo ? r.cargo_administrativo : null,
              segundo_cargo_administrativo: vis.cargo_administrativo
                ? r.segundo_cargo_administrativo
                : null,
              cargo_jdn: vis.cargo_administrativo ? r.cargo_jdn : null,
              especialidades: vis.especialidades
                ? parseEspecialidades(r.especialidades, r.cargos_secundarios)
                : [],
              estado: vis.estado ? r.estado : null,
              fecha_ingreso: vis.fecha_ingreso ? r.fecha_ingreso : null,
              antiguedad_orden: antiguedadRank.get(Number(r.id)) ?? 999999,
              insignia_ids: vis.insignias ? mapRes.map[Number(r.id)] || [] : [],
            }))
          );
        }
      } catch {
        setCompas([]);
      } finally {
        setLoadingCompas(false);
      }
    },
    [socorristaId]
  );

  const loadProfileData = useCallback(async () => {
    if (!socorristaId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [socRes, cursosRes, cambiosRes, settingsRes, myBadges, espFallbackRes] = await Promise.all([
        supabase
          .from('socorristas')
          .select('*, seccionales!socorristas_seccional_id_fkey(id, nombre)')
          .eq('id', socorristaId)
          .single(),
        supabase
          .from('socorrista_cursos')
          .select('*, cursos(nombre, tipo, duracion_horas)')
          .eq('socorrista_id', socorristaId)
          .order('fecha_finalizacion', { ascending: false }),
        supabase
          .from('solicitudes_cambio_perfil')
          .select('*')
          .eq('socorrista_id', socorristaId)
          .order('fecha_solicitud', { ascending: false })
          .limit(30),
        fetchSocorristaProfileSettings(),
        fetchSocorristaInsignias(socorristaId),
        supabase
          .from('configuracion')
          .select('clave, valor')
          .in('clave', [`socorrista_especialidades_${socorristaId}`, `socorrista_cargos_${socorristaId}`]),
      ]);

      setBadgesCatalog(settingsRes.settings.insignias_catalog);
      setPeerVisibility(settingsRes.settings.peer_visibility);
      setAssignedBadges(myBadges);

      let resolvedSecId: number | null = null;
      if (!socRes.error && socRes.data) {
        const secName = Array.isArray(socRes.data.seccionales)
          ? socRes.data.seccionales[0]?.nombre
          : socRes.data.seccionales?.nombre;
        const rowEsp = parseEspecialidades(socRes.data.especialidades, socRes.data.cargos_secundarios);
        let fallbackEsp: string[] = [];
        if (rowEsp.length === 0 && Array.isArray(espFallbackRes.data)) {
          const espRow = espFallbackRes.data.find((r: any) => r.clave === `socorrista_especialidades_${socorristaId}`);
          const oldRow = espFallbackRes.data.find((r: any) => r.clave === `socorrista_cargos_${socorristaId}`);
          fallbackEsp = parseEspecialidades(espRow?.valor, oldRow?.valor);
        }
        const formatted = {
          ...socRes.data,
          seccional_nombre: secName || 'Sin seccional',
          especialidades: rowEsp.length > 0 ? rowEsp : fallbackEsp,
        };
        resolvedSecId = socRes.data.seccional_id || null;
        setSocorrista(formatted);
        populateEditForm(formatted);

        // Resolver carnet oficial YA generado + número de emisión consecutivo
        const [resolvedCarnet, histCarnet] = await Promise.all([
          resolveGeneratedCarnetUrl(socRes.data),
          fetchHistorialEmisionesCarnet(socorristaId),
        ]);
        setCarnetGeneradoUrl(resolvedCarnet.url);
        setFechaGeneracionCarnet(
          histCarnet[0]?.generado_at || resolvedCarnet.fechaGeneracion || null
        );
        const countFromRow = Number(socRes.data.carnet_emisiones_count || 0);
        const countFromHist = histCarnet[0]?.numero_emision || 0;
        setCarnetEmisionNumero(
          Math.max(countFromRow, countFromHist) || (resolvedCarnet.url ? 1 : null)
        );
      }

      if (!cursosRes.error && Array.isArray(cursosRes.data)) {
        setCursos(
          cursosRes.data.map((c: any) => ({
            ...c,
            curso_nombre: c.cursos?.nombre || c.nombre_curso || 'Curso institucional',
            curso_tipo: c.cursos?.tipo || null,
            curso_horas: c.cursos?.duracion_horas || null,
          }))
        );
      } else {
        setCursos([]);
      }

      if (cambiosRes.error) {
        const msg = String(cambiosRes.error.message || '').toLowerCase();
        if (msg.includes('does not exist') || msg.includes('schema cache') || cambiosRes.error.code === '42P01') {
          setTableMissing(true);
        }
        setSolicitudesCambio([]);
      } else {
        setTableMissing(false);
        setSolicitudesCambio((cambiosRes.data || []) as SolicitudCambioPerfil[]);
      }

      // Méritos del socorrista
      let loadedMeritos: any[] = [];
      try {
        const { data: meritosData, error: meritosErr } = await supabase
          .from('meritos')
          .select('*')
          .eq('activo', true)
          .order('fecha_otorgamiento', { ascending: false });

        if (!meritosErr && Array.isArray(meritosData)) {
          loadedMeritos = meritosData.filter(
            (m: any) =>
              Array.isArray(m.socorristas_asignados) &&
              m.socorristas_asignados.some((a: any) => Number(a.socorrista_id) === Number(socorristaId))
          );
        } else {
          const { data: cfg } = await supabase
            .from('configuracion')
            .select('valor')
            .eq('clave', 'sistema_meritos')
            .maybeSingle();
          if (cfg?.valor) {
            const parsed = typeof cfg.valor === 'string' ? JSON.parse(cfg.valor) : cfg.valor;
            if (Array.isArray(parsed)) {
              loadedMeritos = parsed.filter(
                (m: any) =>
                  m?.activo !== false &&
                  Array.isArray(m.socorristas_asignados) &&
                  m.socorristas_asignados.some((a: any) => Number(a.socorrista_id) === Number(socorristaId))
              );
            }
          }
        }
      } catch {
        loadedMeritos = [];
      }
      setMeritos(loadedMeritos);

      // Cargar compañeros de la misma seccional en paralelo
      loadCompasSeccional(resolvedSecId, settingsRes.settings.peer_visibility);
    } catch (err) {
      console.error('Error cargando perfil del socorrista:', err);
    } finally {
      setLoading(false);
    }
  }, [socorristaId, populateEditForm, loadCompasSeccional]);

  useEffect(() => {
    loadProfileData();
    loadCargosCatalog()
      .then((cat) => setCargosCatalog(cat))
      .catch(() => {});
  }, [loadProfileData]);

  useEffect(() => {
    const refreshBadgesAndSettings = () => {
      loadProfileData();
    };
    const refreshCatalog = () => {
      loadCargosCatalog()
        .then((cat) => setCargosCatalog(cat))
        .catch(() => {});
    };
    window.addEventListener('perfil_social_settings_updated', refreshBadgesAndSettings);
    window.addEventListener('socorrista_insignias_updated', refreshBadgesAndSettings);
    window.addEventListener('cargos_catalog_updated', refreshCatalog);
    return () => {
      window.removeEventListener('perfil_social_settings_updated', refreshBadgesAndSettings);
      window.removeEventListener('socorrista_insignias_updated', refreshBadgesAndSettings);
      window.removeEventListener('cargos_catalog_updated', refreshCatalog);
    };
  }, [loadProfileData]);

  const pendingRequest = useMemo(
    () => solicitudesCambio.find((s) => s.estado === 'pendiente') || null,
    [solicitudesCambio]
  );

  const filteredCompas = useMemo(() => {
    const q = compasSearch.trim().toLowerCase();
    if (!q) return compas;
    return compas.filter((c) => {
      const full = [c.primer_nombre, c.segundo_nombre, c.primer_apellido, c.segundo_apellido]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return (
        full.includes(q) ||
        String(c.carnet || '').toLowerCase().includes(q) ||
        String(c.cargo_institucional || '').toLowerCase().includes(q)
      );
    });
  }, [compas, compasSearch]);

  const openEditSheet = () => {
    if (!socorrista || pendingRequest) return;
    populateEditForm(socorrista);
    setShowEditSheet(true);
  };

  const toggleEditEspecialidad = (esp: string) => {
    const clean = esp.trim();
    if (!clean) return;
    setEditEspecialidades((prev) => {
      const exists = prev.some((item) => normalizeCargoRuleKey(item) === normalizeCargoRuleKey(clean));
      if (exists) {
        return prev.filter((item) => normalizeCargoRuleKey(item) !== normalizeCargoRuleKey(clean));
      }
      return [...prev, clean];
    });
  };

  const handleAddCustomEspecialidad = () => {
    const clean = customEspInput.trim();
    if (!clean) return;
    setEditEspecialidades((prev) => {
      if (prev.some((item) => normalizeCargoRuleKey(item) === normalizeCargoRuleKey(clean))) {
        return prev;
      }
      return [...prev, clean];
    });
    setCustomEspInput('');
  };

  const handleCarnetPhotoReady = (
    file: File,
    previewUrl: string,
    meta?: CarnetPhotoReadyMeta
  ) => {
    setNewPhotoFile(file);
    setNewPhotoPreview(previewUrl);
    setNewPhotoMeta(meta || null);
    setShowPhotoCaptureModal(false);
  };

  const handleFieldChange = (key: string, value: string) => {
    let nextVal = value;
    if (key === 'telefono' || key === 'contacto_emergencia_telefono' || key === 'contacto_emergencia_telefono_2') {
      nextVal = formatPhoneSv(value);
    } else if (key === 'licencia_vehiculo_numero' || key === 'licencia_moto_numero') {
      nextVal = formatDuiMask(value);
    }
    setEditForm((prev) => ({ ...prev, [key]: nextVal }));
  };

  const handleSubmitChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!socorrista || !user?.id || !socorristaId) return;

    if (tableMissing) {
      showNotice(
        'Aún no se ha aplicado la Migración SQL 64/65 en Supabase para registrar cambios de perfil.',
        'error'
      );
      return;
    }

    if (pendingRequest) {
      showNotice(
        'Ya tienes una solicitud de actualización pendiente. Espera la revisión del administrador o cancélala antes de enviar una nueva.',
        'error'
      );
      return;
    }

    setSubmitting(true);
    try {
      let uploadedPendingPhotoUrl: string | null = null;
      if (newPhotoFile) {
        const optimized = await optimizeImageForUpload(newPhotoFile, {
          profile: 'carnet',
          modulo: 'mi_perfil_socorrista',
          bucketId: 'socorristas',
          customMaxDim: 900,
        });
        const ext = getExtensionFromFile(optimized);
        const filePath = `pendientes/${socorristaId}/cambio_${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from('socorristas')
          .upload(filePath, optimized, {
            upsert: true,
            contentType: optimized.type || undefined,
          });
        if (uploadErr) {
          throw new Error(`No se pudo subir la nueva fotografía: ${uploadErr.message}`);
        }
        const {
          data: { publicUrl },
        } = supabase.storage.from('socorristas').getPublicUrl(filePath);
        uploadedPendingPhotoUrl = publicUrl;
      }

      const isMinorElem = checkIsMinorSocorrista(socorrista.fecha_nacimiento, socorrista.dui);
      const aspiranteLabel =
        cargosCatalog.institucionales.find((c) => normalizeCargoRuleKey(c).includes('aspirante')) ||
        'Aspirante a Socorrista';

      const proposedCargo = isMinorElem
        ? aspiranteLabel
        : String(editForm.cargo_institucional || '').trim();

      const candidateValues: Record<string, any> = {
        ...editForm,
        cargo_institucional: proposedCargo,
        licencia_vehiculo_numero: tieneLicVehiculo ? editForm.licencia_vehiculo_numero : '',
        licencia_vehiculo_clase: tieneLicVehiculo ? editForm.licencia_vehiculo_clase : '',
        licencia_vehiculo_vencimiento: tieneLicVehiculo ? editForm.licencia_vehiculo_vencimiento : '',
        licencia_moto_numero: tieneLicMoto ? editForm.licencia_moto_numero : '',
        licencia_moto_vencimiento: tieneLicMoto ? editForm.licencia_moto_vencimiento : '',
      };

      const datosAnteriores: Record<string, any> = {};
      const datosPropuestos: Record<string, any> = {};
      const camposModificados: string[] = [];

      EDITABLE_PERFIL_FIELDS.forEach(({ key }) => {
        if (key === 'foto_url') {
          if (uploadedPendingPhotoUrl) {
            datosAnteriores.foto_url = socorrista.foto_url || null;
            datosPropuestos.foto_url = uploadedPendingPhotoUrl;
            camposModificados.push('foto_url');
          }
          return;
        }
        if (key === 'especialidades') {
          const prevEsp = parseEspecialidades(socorrista.especialidades, socorrista.cargos_secundarios);
          const nextEsp = parseEspecialidades(editEspecialidades);
          const prevSig = [...prevEsp].map((x) => normalizeCargoRuleKey(x)).sort().join('|');
          const nextSig = [...nextEsp].map((x) => normalizeCargoRuleKey(x)).sort().join('|');
          if (prevSig !== nextSig) {
            datosAnteriores.especialidades = prevEsp;
            datosPropuestos.especialidades = nextEsp;
            camposModificados.push('especialidades');
          }
          return;
        }
        const prevNorm = normalizeFieldValue(socorrista[key]);
        const nextNorm = normalizeFieldValue(candidateValues[key]);
        if (prevNorm !== nextNorm) {
          datosAnteriores[key] = prevNorm || null;
          datosPropuestos[key] = nextNorm || null;
          camposModificados.push(key);
        }
      });

      if (camposModificados.length === 0) {
        showNotice('No se detectaron cambios respecto a tu perfil actual.', 'error');
        setSubmitting(false);
        return;
      }

      const fullName = [
        socorrista.primer_nombre,
        socorrista.segundo_nombre,
        socorrista.primer_apellido,
        socorrista.segundo_apellido,
      ]
        .filter(Boolean)
        .join(' ');

      const { error: insertErr } = await supabase.from('solicitudes_cambio_perfil').insert({
        socorrista_id: socorristaId,
        user_id: user.id,
        carnet: socorrista.carnet || socorristaCarnet || null,
        socorrista_nombre: fullName || userName || 'Socorrista',
        seccional_id: socorrista.seccional_id || null,
        seccional_nombre: socorrista.seccional_nombre || null,
        datos_anteriores: datosAnteriores,
        datos_propuestos: datosPropuestos,
        campos_modificados: camposModificados,
        foto_anterior_url: uploadedPendingPhotoUrl ? socorrista.foto_url || null : null,
        foto_propuesta_url: uploadedPendingPhotoUrl,
        comentario_socorrista: comentario.trim() || null,
        estado: 'pendiente',
        fecha_solicitud: getElSalvadorIsoTimestamp(),
      });

      if (insertErr) throw insertErr;

      await logActivity('Solicitó actualización de perfil personal', 'Socorristas', String(socorristaId), {
        carnet: socorrista.carnet,
        campos: camposModificados,
      });

      setShowEditSheet(false);
      setNewPhotoFile(null);
      setNewPhotoPreview(null);
      setNewPhotoMeta(null);
      setComentario('');
      showNotice(
        'Cambios enviados correctamente. Un administrador los revisará y aprobará desde el panel de Cambios de Perfil.',
        'success'
      );
      window.dispatchEvent(new Event('solicitudes_updated'));
      await loadProfileData();
    } catch (err: any) {
      showNotice(err?.message || 'Error al enviar la solicitud de actualización.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPending = async (solId: string) => {
    setCancelingId(solId);
    try {
      const { error } = await supabase
        .from('solicitudes_cambio_perfil')
        .update({ estado: 'cancelado', updated_at: getElSalvadorIsoTimestamp() })
        .eq('id', solId)
        .eq('estado', 'pendiente');

      if (error) throw error;
      showNotice('Solicitud pendiente cancelada. Ya puedes enviar una nueva si lo necesitas.', 'success');
      window.dispatchEvent(new Event('solicitudes_updated'));
      await loadProfileData();
    } catch (err: any) {
      showNotice(err?.message || 'No se pudo cancelar la solicitud.', 'error');
    } finally {
      setCancelingId(null);
    }
  };

  // Si seleccionó ver el perfil de un compañero de su seccional
  if (selectedPeerId !== null) {
    return (
      <SocialPeerProfileView
        targetSocorristaId={selectedPeerId}
        onBack={() => setSelectedPeerId(null)}
      />
    );
  }

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto pb-12 sm:py-6 sm:px-4 space-y-4">
        <div className="bg-white sm:rounded-3xl border-b sm:border border-slate-200/80 overflow-hidden">
          <div className="h-44 bg-slate-200 animate-pulse" />
          <div className="px-6 pb-8 -mt-14 flex flex-col items-center">
            <div className="w-28 h-28 rounded-full bg-slate-300 ring-4 ring-white animate-pulse" />
            <div className="mt-4 h-6 w-52 bg-slate-200 rounded-lg animate-pulse" />
            <div className="mt-2 h-4 w-36 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        </div>
        <div className="mx-4 sm:mx-0 h-56 bg-white rounded-3xl border border-slate-200/80 animate-pulse" />
      </div>
    );
  }

  if (!socorristaId || !socorrista) {
    return (
      <div className="max-w-2xl mx-auto p-6">
        <div className="bg-white rounded-3xl border border-slate-200/80 p-10 text-center">
          <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-4">
            <IdCard className="w-7 h-7" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">Perfil de Socorrista no vinculado</h1>
          <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
            Tu cuenta aún no tiene un número de carnet vinculado en el sistema. Solicita a un administrador vincular tu carnet en el módulo de Accesos.
          </p>
        </div>
      </div>
    );
  }

  const fullName = [
    socorrista.primer_nombre,
    socorrista.segundo_nombre,
    socorrista.primer_apellido,
    socorrista.segundo_apellido,
  ]
    .filter(Boolean)
    .join(' ');

  const initials =
    [socorrista.primer_nombre?.[0], socorrista.primer_apellido?.[0]]
      .filter(Boolean)
      .join('')
      .toUpperCase() || 'CV';

  const isActivo = String(socorrista.estado || 'Activo').trim().toLowerCase() === 'activo';
  const yearsService = computeYearsOfService(socorrista.fecha_ingreso);
  const cargoAdminText = [
    socorrista.cargo_jdn,
    socorrista.segundo_cargo_administrativo,
    socorrista.cargo_administrativo,
  ]
    .filter(Boolean)
    .join(' · ');
  const myEspecialidades = parseEspecialidades(
    socorrista.especialidades,
    socorrista.cargos_secundarios
  );

  const handleLabel = socorrista.carnet
    ? `@${String(socorrista.carnet).trim()}`
    : socorristaCarnet
    ? `@${String(socorristaCarnet).trim()}`
    : '@socorrista';

  const socialTabs: {
    id: ProfileSocialTab;
    label: string;
    count?: number;
    highlight?: boolean;
    icon: any;
  }[] = [{ id: 'perfil', label: 'Perfil', icon: User }];

  if (peerVisibility.directorio_seccional_habilitado) {
    socialTabs.push({
      id: 'seccional',
      label: 'Seccional',
      count: compas.length,
      icon: Users,
    });
  }

  socialTabs.push(
    { id: 'cursos', label: 'Cursos', count: cursos.length, icon: BookOpen },
    { id: 'meritos', label: 'Méritos', count: meritos.length, icon: Award },
    {
      id: 'solicitudes',
      label: 'Cambios',
      count: solicitudesCambio.length,
      highlight: Boolean(pendingRequest),
      icon: History,
    }
  );

  return (
    <div className="max-w-3xl mx-auto pb-16 sm:py-6 sm:px-4">
      {/* ===================================================================== */}
      {/* PERFIL SOCIAL ESTILO iOS + FACEBOOK + TIKTOK                          */}
      {/* ===================================================================== */}
      <div className="bg-white sm:rounded-3xl border-b sm:border border-slate-200/80 shadow-xs overflow-hidden">
        {/* Portada institucional */}
        <div className="relative h-40 sm:h-52 bg-gradient-to-br from-[#062816] via-[#0c4a2a] to-[#136c3e] overflow-hidden">
          <div
            className="absolute inset-0 opacity-20 pointer-events-none"
            style={{
              backgroundImage:
                'radial-gradient(circle at 20% 20%, rgba(110, 231, 183, 0.45), transparent 52%), radial-gradient(circle at 82% 75%, rgba(16, 185, 129, 0.35), transparent 48%)',
            }}
          />
          <div className="absolute -right-8 -top-10 w-48 h-48 rounded-full border border-white/10 pointer-events-none" />
          <div className="absolute right-8 top-4 w-24 h-24 rounded-full border border-white/10 pointer-events-none" />

          <div className="absolute top-4 left-4 sm:left-6 flex items-center gap-2 text-white/80">
            <ShieldCheck className="w-4 h-4 text-emerald-300" />
            <span className="text-xs font-semibold tracking-tight">Cruz Verde Salvadoreña</span>
          </div>

          {canViewOwnCarnet && (
            <button
              type="button"
              onClick={() => setShowCarnetModal(true)}
              className="absolute top-3.5 right-3.5 sm:right-5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/25 hover:bg-black/40 backdrop-blur-md text-white text-xs font-semibold border border-white/15 transition-colors cursor-pointer"
            >
              <IdCard className="w-3.5 h-3.5" />
              <span>Mi Carnet</span>
            </button>
          )}
        </div>

        {/* Avatar circular superpuesto + Identidad centrada */}
        <div className="px-5 sm:px-8 pb-6">
          <div className="relative z-10 -mt-16 sm:-mt-20 flex flex-col items-center text-center">
            <div className="relative">
              {socorrista.foto_url ? (
                <img
                  src={socorrista.foto_url}
                  alt={fullName}
                  referrerPolicy="no-referrer"
                  className="w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover ring-4 ring-white shadow-lg bg-slate-100"
                />
              ) : (
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-gradient-to-br from-emerald-100 to-teal-50 ring-4 ring-white shadow-lg flex items-center justify-center text-3xl font-bold text-emerald-800">
                  {initials}
                </div>
              )}

              <button
                type="button"
                onClick={openEditSheet}
                disabled={Boolean(pendingRequest)}
                title={
                  pendingRequest
                    ? 'Tienes una solicitud pendiente de aprobación'
                    : 'Cambiar foto o editar perfil'
                }
                aria-label="Editar fotografía o perfil"
                className="absolute bottom-0.5 right-0.5 w-10 h-10 rounded-full bg-slate-900 hover:bg-black text-white ring-4 ring-white shadow-md flex items-center justify-center transition-transform active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>

            {/* Nombre + Insignias verificadas asignadas por administración */}
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 max-w-full">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 leading-tight">
                {fullName}
              </h1>
              <VerificationBadgesList
                assignedIds={assignedBadges}
                catalog={badgesCatalog}
                size="md"
              />
            </div>

            {/* Handle (@carnet) */}
            <p className="mt-0.5 text-sm font-mono font-semibold text-slate-500 tabular-nums">
              {handleLabel}
            </p>

            {/* Bio institucional limpia */}
            <p className="mt-2 text-sm text-slate-600 max-w-md leading-relaxed">
              <span className="font-semibold text-slate-800">
                {socorrista.cargo_institucional || 'Socorrista Voluntario'}
              </span>
              {' · '}
              <span>{socorrista.seccional_nombre}</span>
              {' · '}
              <span className={isActivo ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                {socorrista.estado || 'Activo'}
              </span>
              {cargoAdminText ? (
                <span className="block text-xs text-slate-500 mt-0.5">{cargoAdminText}</span>
              ) : null}
            </p>

            {/* Especialidades operativas y técnicas */}
            {myEspecialidades.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 max-w-md">
                {myEspecialidades.map((esp) => (
                  <span
                    key={esp}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-700 text-white shadow-2xs"
                  >
                    {esp}
                  </span>
                ))}
              </div>
            )}

            {/* Franja de 3 métricas centradas estilo TikTok */}
            <div className="mt-5 w-full max-w-sm grid grid-cols-3 divide-x divide-slate-200/90">
              <div className="px-2">
                <p className="text-lg sm:text-xl font-bold text-slate-900 tabular-nums leading-tight">
                  {yearsService}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Años servicio</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('cursos')}
                className="px-2 hover:bg-slate-50 rounded-xl py-0.5 transition-colors cursor-pointer"
              >
                <p className="text-lg sm:text-xl font-bold text-slate-900 tabular-nums leading-tight">
                  {cursos.length}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Cursos</p>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('meritos')}
                className="px-2 hover:bg-slate-50 rounded-xl py-0.5 transition-colors cursor-pointer"
              >
                <p className="text-lg sm:text-xl font-bold text-slate-900 tabular-nums leading-tight">
                  {meritos.length}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">Méritos</p>
              </button>
            </div>

            {/* Botonera principal */}
            <div
              className={`mt-5 w-full max-w-sm grid gap-2.5 ${
                canViewOwnCarnet ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              <button
                type="button"
                onClick={openEditSheet}
                disabled={Boolean(pendingRequest)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-black text-white text-sm font-semibold transition-all active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
                <span>{pendingRequest ? 'En revisión' : 'Editar perfil'}</span>
              </button>

              {canViewOwnCarnet && (
                <button
                  type="button"
                  onClick={() => setShowCarnetModal(true)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200/80 text-slate-900 text-sm font-semibold transition-all active:scale-[0.99] cursor-pointer"
                >
                  <IdCard className="w-4 h-4 text-emerald-700" />
                  <span>Carnet digital</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Barra de pestañas estilo red social */}
        <div
          className={`border-t border-slate-100 grid bg-white overflow-x-auto ${
            socialTabs.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
          }`}
        >
          {socialTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative min-h-[48px] px-1 flex items-center justify-center gap-1 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                  active ? 'text-slate-900' : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className={`hidden sm:inline text-[11px] font-bold tabular-nums ${
                      tab.highlight
                        ? 'text-amber-600'
                        : active
                        ? 'text-slate-600'
                        : 'text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
                {active && (
                  <span className="absolute bottom-0 inset-x-3 h-[2.5px] rounded-full bg-slate-900" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Avisos de estado */}
      <div className="px-4 sm:px-0 mt-4 space-y-3">
        {notice && (
          <div
            className={`px-4 py-3.5 rounded-2xl border text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
              notice.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="opacity-60 hover:opacity-100 cursor-pointer shrink-0 p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {tableMissing && (
          <div className="px-4 py-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              El módulo de aprobación de cambios requiere aplicar la migración SQL de cambios de perfil en Supabase.
            </span>
          </div>
        )}

        {pendingRequest && (
          <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Solicitud de modificación enviada a revisión</span>
              </div>
              <p className="text-xs text-amber-900 leading-relaxed">
                Enviada el{' '}
                <span className="font-mono tabular-nums">
                  {formatFechaHoraSV(pendingRequest.fecha_solicitud)}
                </span>
                {' · '}
                <span className="font-semibold">
                  {(pendingRequest.campos_modificados || [])
                    .map((k) => EDITABLE_PERFIL_FIELD_LABELS[k] || k)
                    .join(', ')}
                </span>
              </p>
            </div>
            <button
              type="button"
              disabled={cancelingId === pendingRequest.id}
              onClick={() => handleCancelPending(pendingRequest.id)}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-300 text-xs font-semibold text-amber-950 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{cancelingId === pendingRequest.id ? 'Cancelando...' : 'Cancelar'}</span>
            </button>
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* CONTENIDO DE PESTAÑAS                                                 */}
      {/* ===================================================================== */}
      <div className="px-4 sm:px-0 mt-5 space-y-5">
        {activeTab === 'perfil' && (
          <>
            <section className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Información de contacto
                </h2>
                {!pendingRequest && (
                  <button
                    type="button"
                    onClick={openEditSheet}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                  >
                    Solicitar cambio
                  </button>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                <InfoRow
                  icon={<Phone className="w-4 h-4 text-emerald-600" />}
                  label="Teléfono"
                  value={socorrista.telefono || 'No registrado'}
                  mono
                />
                <InfoRow
                  icon={<Mail className="w-4 h-4 text-sky-600" />}
                  label="Correo electrónico"
                  value={socorrista.email || user?.email || 'No registrado'}
                />
                <InfoRow
                  icon={<MapPin className="w-4 h-4 text-rose-500" />}
                  label="Dirección de residencia"
                  value={socorrista.direccion || 'No registrada'}
                />
                <InfoRow
                  icon={<Droplets className="w-4 h-4 text-rose-600" />}
                  label="Tipo de sangre"
                  value={socorrista.tipo_sangre || 'No registrado'}
                />
              </div>
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Cargos y Especialidades
                  </h2>
                </div>
                {!pendingRequest ? (
                  <button
                    type="button"
                    onClick={openEditSheet}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                  >
                    Solicitar cambio
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">Asignación institucional</span>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                <InfoRow
                  icon={<ShieldCheck className="w-4 h-4 text-emerald-600" />}
                  label="Cargo institucional / profesional"
                  value={socorrista.cargo_institucional || 'Socorrista Voluntario'}
                />
                {socorrista.cargo_administrativo && (
                  <InfoRow
                    icon={<Briefcase className="w-4 h-4 text-emerald-700" />}
                    label="Cargo administrativo"
                    value={socorrista.cargo_administrativo}
                  />
                )}
                {socorrista.segundo_cargo_administrativo && (
                  <InfoRow
                    icon={<Briefcase className="w-4 h-4 text-teal-600" />}
                    label="Segundo cargo administrativo"
                    value={socorrista.segundo_cargo_administrativo}
                  />
                )}
                {socorrista.cargo_jdn && (
                  <InfoRow
                    icon={<Award className="w-4 h-4 text-amber-600" />}
                    label="Cargo Junta Directiva Nacional (JDN)"
                    value={socorrista.cargo_jdn}
                  />
                )}
                <div className="px-4 py-3.5 flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-slate-400">
                      Especialidades operativas y técnicas
                    </p>
                    {myEspecialidades.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {myEspecialidades.map((esp) => (
                          <span
                            key={esp}
                            className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200"
                          >
                            {esp}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm font-semibold text-slate-400 mt-0.5">
                        Sin especialidades registradas
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Datos institucionales fijos
                  </h2>
                </div>
                <span className="text-[11px] text-slate-400">Solo administración</span>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                <InfoRow
                  icon={<IdCard className="w-4 h-4 text-slate-500" />}
                  label="Número de Carnet"
                  value={socorrista.carnet || 'No asignado'}
                  mono
                />
                {(() => {
                  const docInfo = getSocorristaDocumentoInfo(socorrista);
                  return (
                    <>
                      {docInfo.isExtranjero && (
                        <InfoRow
                          icon={<User className="w-4 h-4 text-sky-600" />}
                          label="Nacionalidad"
                          value={`${docInfo.nacionalidad} (Extranjero residente)`}
                        />
                      )}
                      <InfoRow
                        icon={<FileText className="w-4 h-4 text-slate-500" />}
                        label={docInfo.etiquetaDocumento}
                        value={docInfo.numeroDocumento || 'No registrado'}
                        mono
                      />
                    </>
                  );
                })()}
                <InfoRow
                  icon={<Calendar className="w-4 h-4 text-slate-500" />}
                  label="Fecha de nacimiento"
                  value={
                    socorrista.fecha_nacimiento
                      ? formatFechaSV(socorrista.fecha_nacimiento)
                      : 'No registrada'
                  }
                  mono
                />
                <InfoRow
                  icon={<Calendar className="w-4 h-4 text-emerald-600" />}
                  label="Fecha de ingreso"
                  value={
                    socorrista.fecha_ingreso
                      ? formatFechaSV(socorrista.fecha_ingreso)
                      : 'No registrada'
                  }
                  mono
                />
                <InfoRow
                  icon={<User className="w-4 h-4 text-slate-500" />}
                  label="Sexo"
                  value={socorrista.sexo || 'No registrado'}
                />
              </div>
            </section>

            <section className="space-y-2">
              <div className="px-1">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Licencias de conducir
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                    <Car className="w-4 h-4 text-emerald-600" />
                    <span>Licencia de Vehículo</span>
                  </div>
                  {socorrista.licencia_vehiculo_numero ? (
                    <div className="mt-2.5 space-y-1">
                      <p className="text-sm font-mono font-bold text-slate-900 tabular-nums">
                        {socorrista.licencia_vehiculo_numero}
                      </p>
                      <p className="text-xs text-slate-500">
                        Clase <strong className="text-slate-700">{socorrista.licencia_vehiculo_clase || 'N/A'}</strong>
                        {' · '}
                        Vence{' '}
                        <span className="font-mono tabular-nums text-slate-700">
                          {socorrista.licencia_vehiculo_vencimiento
                            ? formatFechaSV(socorrista.licencia_vehiculo_vencimiento)
                            : 'N/A'}
                        </span>
                      </p>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-400">Sin licencia registrada</p>
                  )}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                    <Car className="w-4 h-4 text-sky-600" />
                    <span>Licencia de Motocicleta</span>
                  </div>
                  {socorrista.licencia_moto_numero ? (
                    <div className="mt-2.5 space-y-1">
                      <p className="text-sm font-mono font-bold text-slate-900 tabular-nums">
                        {socorrista.licencia_moto_numero}
                      </p>
                      <p className="text-xs text-slate-500">
                        Vence{' '}
                        <span className="font-mono tabular-nums text-slate-700">
                          {socorrista.licencia_moto_vencimiento
                            ? formatFechaSV(socorrista.licencia_moto_vencimiento)
                            : 'N/A'}
                        </span>
                      </p>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-400">Sin licencia registrada</p>
                  )}
                </div>
              </div>
            </section>

            <section className="space-y-2">
              <div className="px-1">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Contactos de emergencia
                </h2>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                <InfoRow
                  icon={<PhoneCall className="w-4 h-4 text-rose-500" />}
                  label="Contacto principal"
                  value={
                    socorrista.contacto_emergencia_nombre
                      ? `${socorrista.contacto_emergencia_nombre}${
                          socorrista.contacto_emergencia_telefono
                            ? ` · ${socorrista.contacto_emergencia_telefono}`
                            : ''
                        }`
                      : 'No registrado'
                  }
                />
                <InfoRow
                  icon={<PhoneCall className="w-4 h-4 text-slate-400" />}
                  label="Contacto secundario"
                  value={
                    socorrista.contacto_emergencia_nombre_2
                      ? `${socorrista.contacto_emergencia_nombre_2}${
                          socorrista.contacto_emergencia_telefono_2
                            ? ` · ${socorrista.contacto_emergencia_telefono_2}`
                            : ''
                        }`
                      : 'No registrado'
                  }
                />
              </div>
            </section>

            <section className="space-y-2">
              <div className="px-1">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Salud, profesión y tallas
                </h2>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                <InfoRow
                  icon={<Briefcase className="w-4 h-4 text-slate-500" />}
                  label="Profesión / Lugar de trabajo"
                  value={
                    [socorrista.profesion_oficio, socorrista.lugar_trabajo]
                      .filter(Boolean)
                      .join(' · ') || 'No registrado'
                  }
                />
                <InfoRow
                  icon={<BookOpen className="w-4 h-4 text-slate-500" />}
                  label="Nivel académico / Estado civil"
                  value={
                    [socorrista.nivel_academico, socorrista.estado_civil]
                      .filter(Boolean)
                      .join(' · ') || 'No registrado'
                  }
                />
                <InfoRow
                  icon={<HeartPulse className="w-4 h-4 text-rose-500" />}
                  label="Alergias"
                  value={socorrista.alergias || 'Ninguna registrada'}
                />
                <InfoRow
                  icon={<HeartPulse className="w-4 h-4 text-amber-500" />}
                  label="Enfermedades crónicas / Medicamentos"
                  value={
                    [socorrista.enfermedades_cronicas, socorrista.medicamentos_permanentes]
                      .filter(Boolean)
                      .join(' · ') || 'Ninguna registrada'
                  }
                />
                <InfoRow
                  icon={<Sparkles className="w-4 h-4 text-emerald-600" />}
                  label="Tallas (Camisa / Pantalón / Calzado)"
                  value={
                    [
                      socorrista.talla_camisa ? `Camisa ${socorrista.talla_camisa}` : null,
                      socorrista.talla_pantalon ? `Pantalón ${socorrista.talla_pantalon}` : null,
                      socorrista.talla_calzado ? `Calzado ${socorrista.talla_calzado}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'No registradas'
                  }
                />
              </div>
            </section>
          </>
        )}

        {/* PESTAÑA: COMPAÑEROS DE MI SECCIONAL */}
        {activeTab === 'seccional' && peerVisibility.directorio_seccional_habilitado && (
          <MiSeccionalDirectory
            embedded
            preloadedItems={compas}
            preloadedLoading={loadingCompas}
            preloadedVisibility={peerVisibility}
            preloadedCatalog={badgesCatalog}
            seccionalNombreOverride={socorrista.seccional_nombre}
            onSelectPeer={(peerId) => setSelectedPeerId(peerId)}
          />
        )}

        {/* PESTAÑA: CURSOS */}
        {activeTab === 'cursos' && (
          <section className="space-y-3">
            {cursos.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200/80 py-14 px-6 text-center">
                <BookOpen className="w-9 h-9 text-slate-300 mx-auto mb-3" />
                <p className="text-sm font-semibold text-slate-700">Aún no tienes cursos registrados</p>
                <p className="mt-1 text-xs text-slate-400">
                  Cuando completes capacitaciones institucionales aparecerán en tu historial.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-3xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                {cursos.map((curso, idx) => (
                  <div key={curso.id || idx} className="p-4 sm:p-5 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                        <BookOpen className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 leading-snug">
                          {curso.curso_nombre}
                        </h3>
                        <p className="mt-1 text-xs text-slate-500">
                          {curso.estado || 'Completado'}
                          {curso.curso_horas ? ` · ${curso.curso_horas} horas` : ''}
                          {curso.fecha_finalizacion
                            ? ` · Finalizado ${formatFechaSV(curso.fecha_finalizacion)}`
                            : curso.fecha_inscripcion
                            ? ` · Inscrito ${formatFechaSV(curso.fecha_inscripcion)}`
                            : ''}
                        </p>
                      </div>
                    </div>
                    {curso.nota !== null && curso.nota !== undefined && (
                      <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-xl shrink-0 tabular-nums">
                        {curso.nota}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* PESTAÑA: MÉRITOS */}
        {activeTab === 'meritos' && (
          <section className="space-y-3">
            {meritos.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200/80 py-14 px-6 text-center">
                <Award className="w-9 h-9 text-slate-300 mx-auto mb-3" />
                <p className="text-sm font-semibold text-slate-700">Sin méritos registrados todavía</p>
                <p className="mt-1 text-xs text-slate-400">
                  Tus reconocimientos y condecoraciones institucionales se mostrarán aquí.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {meritos.map((m, idx) => (
                  <article
                    key={m.id || idx}
                    className="bg-white rounded-3xl border border-slate-200/80 p-5 flex items-start gap-3.5"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                      <Award className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 leading-snug">
                        {m.titulo || m.nombre || 'Reconocimiento institucional'}
                      </h3>
                      {m.descripcion && (
                        <p className="mt-1 text-xs text-slate-500 line-clamp-3">{m.descripcion}</p>
                      )}
                      {m.fecha_otorgamiento && (
                        <p className="mt-2 text-[11px] font-mono text-slate-400 tabular-nums">
                          {formatFechaSV(m.fecha_otorgamiento)}
                        </p>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* PESTAÑA: HISTORIAL DE SOLICITUDES DE CAMBIO */}
        {activeTab === 'solicitudes' && (
          <section className="space-y-3">
            {solicitudesCambio.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200/80 py-14 px-6 text-center">
                <History className="w-9 h-9 text-slate-300 mx-auto mb-3" />
                <p className="text-sm font-semibold text-slate-700">
                  No has enviado solicitudes de modificación
                </p>
                <p className="mt-1 text-xs text-slate-400 max-w-sm mx-auto">
                  Cuando solicites actualizar tu fotografía, teléfono, licencia o datos editables, podrás ver aquí su estado de aprobación.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {solicitudesCambio.map((sol) => {
                  const hasPerFieldDecisions =
                    Boolean(sol.decisiones_campos && Object.keys(sol.decisiones_campos).length > 0) ||
                    Boolean(sol.campos_aprobados && sol.campos_aprobados.length > 0) ||
                    Boolean(sol.campos_rechazados && sol.campos_rechazados.length > 0);

                  return (
                    <article
                      key={sol.id}
                      className="bg-white rounded-3xl border border-slate-200/80 p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-mono text-slate-400 tabular-nums">
                            {formatFechaHoraSV(sol.fecha_solicitud)}
                          </p>
                          <p className="mt-1 text-sm font-bold text-slate-900">
                            {(sol.campos_modificados || [])
                              .map((k) => EDITABLE_PERFIL_FIELD_LABELS[k] || k)
                              .join(', ')}
                          </p>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                            sol.estado === 'aprobado'
                              ? 'text-emerald-700'
                              : sol.estado === 'parcial'
                              ? 'text-sky-700'
                              : sol.estado === 'rechazado'
                              ? 'text-rose-700'
                              : sol.estado === 'pendiente'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {sol.estado === 'aprobado' ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : sol.estado === 'parcial' ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : sol.estado === 'rechazado' ? (
                            <XCircle className="w-4 h-4" />
                          ) : (
                            <Clock className="w-4 h-4" />
                          )}
                          <span>
                            {sol.estado === 'parcial'
                              ? 'Parcial'
                              : sol.estado.charAt(0).toUpperCase() + sol.estado.slice(1)}
                          </span>
                        </span>
                      </div>

                      {/* Detalle por campo (incluyendo decisiones individuales) */}
                      {(sol.campos_modificados || []).length > 0 && (
                        <div className="rounded-2xl bg-slate-50/80 border border-slate-100 divide-y divide-slate-100 overflow-hidden">
                          {(sol.campos_modificados || []).map((fieldKey) => {
                            const decision = getCampoDecisionEstado(sol, fieldKey);
                            const fieldMotivo = sol.decisiones_campos?.[fieldKey]?.motivo;
                            const proposedDisplay =
                              fieldKey === 'foto_url'
                                ? 'Nueva fotografía propuesta'
                                : formatPerfilFieldDisplay(fieldKey, sol.datos_propuestos?.[fieldKey]) || 'Sin valor';
                            return (
                              <div key={fieldKey} className="px-3 py-2 flex items-start justify-between gap-2 text-xs">
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-800">
                                    {EDITABLE_PERFIL_FIELD_LABELS[fieldKey] || fieldKey}
                                  </p>
                                  <p className="text-[11px] text-slate-500 break-words">
                                    Propuesto: <span className="text-slate-700 font-medium">{proposedDisplay}</span>
                                  </p>
                                  {fieldMotivo && decision === 'rechazado' && (
                                    <p className="text-[11px] text-rose-700 mt-0.5">
                                      Motivo: {fieldMotivo}
                                    </p>
                                  )}
                                </div>
                                {(hasPerFieldDecisions || sol.estado !== 'pendiente') && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                      decision === 'aprobado'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : decision === 'rechazado'
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {decision === 'aprobado'
                                      ? 'Aprobado'
                                      : decision === 'rechazado'
                                      ? 'Rechazado'
                                      : 'Pendiente'}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {sol.comentario_socorrista && (
                        <p className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2">
                          <span className="font-semibold text-slate-700">Tu nota:</span>{' '}
                          {sol.comentario_socorrista}
                        </p>
                      )}

                      {sol.motivo_rechazo && (sol.estado === 'rechazado' || sol.estado === 'parcial') && (
                        <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200/70 rounded-xl px-3 py-2">
                          <span className="font-semibold">Observación de administración:</span>{' '}
                          {sol.motivo_rechazo}
                        </p>
                      )}

                      {sol.revisado_por_nombre && (
                        <p className="text-[11px] text-slate-400">
                          Revisado por {sol.revisado_por_nombre}
                          {sol.fecha_revision ? ` · ${formatFechaHoraSV(sol.fecha_revision)}` : ''}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      {/* ===================================================================== */}
      {/* MODAL: CARNET DIGITAL OFICIAL YA GENERADO (NO CREA UNO NUEVO)         */}
      {/* ===================================================================== */}
      <GeneratedCarnetModal
        open={canViewOwnCarnet && showCarnetModal}
        onClose={() => setShowCarnetModal(false)}
        carnetUrl={carnetGeneradoUrl}
        carnetNumber={socorrista.carnet}
        fullName={fullName}
        fechaGeneracion={fechaGeneracionCarnet}
        numeroEmision={carnetEmisionNumero}
        allowDownload={canDownloadOwnCarnet}
      />

      {/* ===================================================================== */}
      {/* HOJA MODAL ESTILO iOS: EDITAR PERFIL (SOLICITUD DE APROBACIÓN)        */}
      {/* ===================================================================== */}
      {showEditSheet && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => !submitting && setShowEditSheet(false)}
        >
          <div
            className="w-full sm:max-w-2xl max-h-[92vh] bg-[#f8fafc] sm:rounded-3xl rounded-t-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-white border-b border-slate-200/80 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-bold text-slate-900">Editar perfil</h2>
                <p className="text-xs text-slate-500">
                  Los cambios se envían a aprobación del administrador antes de aplicarse.
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowEditSheet(false)}
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitChanges} className="flex-1 overflow-y-auto p-5 space-y-5">
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col items-center text-center">
                <div className="relative">
                  {newPhotoPreview || socorrista.foto_url ? (
                    <img
                      src={newPhotoPreview || socorrista.foto_url}
                      alt={fullName}
                      referrerPolicy="no-referrer"
                      className="w-24 h-24 rounded-full object-cover ring-4 ring-slate-100"
                    />
                  ) : (
                    <div className="w-24 h-24 rounded-full bg-emerald-50 text-emerald-700 font-bold text-2xl flex items-center justify-center ring-4 ring-slate-100">
                      {initials}
                    </div>
                  )}
                </div>

                {/* Aviso obligatorio: uso para Carnet Oficial, lineamientos y análisis automático */}
                <div className="mt-3.5 w-full text-left rounded-2xl bg-emerald-50/80 border border-emerald-200/80 p-3.5 space-y-2">
                  <div className="flex items-start gap-2.5">
                    <div className="w-7 h-7 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0 mt-0.5">
                      <IdCard className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-emerald-950">
                        Fotografía oficial para Perfil y Carnet Institucional
                      </p>
                      <p className="text-[11px] text-emerald-900/90 leading-relaxed mt-0.5">
                        La foto que subas también se utilizará para la emisión de tu{' '}
                        <strong>Carnet Oficial de Cruz Verde Salvadoreña</strong> y pasará por un{' '}
                        <strong>análisis automático de calidad y lineamientos</strong> antes de enviarse a aprobación del administrador.
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[11px] text-emerald-900">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>De frente tipo pasaporte, rostro despejado</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Camisa blanca formal y fondo liso uniforme</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Buena iluminación, sin gorras ni filtros</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ScanFace className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>Validación y análisis automático al cargar</span>
                    </div>
                  </div>
                </div>

                {newPhotoFile && newPhotoMeta?.analysis && (
                  <div className="mt-3 w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-left">
                    <div className="flex items-center gap-2 min-w-0">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">
                          Foto validada por análisis automático ({newPhotoMeta.analysis.score}%)
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {newPhotoMeta.backgroundReplaced
                            ? 'Fondo ajustado y lista para aprobación y uso en carnet.'
                            : 'Cumple lineamientos y está lista para enviarse a aprobación.'}
                        </p>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                      Lista para carnet
                    </span>
                  </div>
                )}

                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowPhotoCaptureModal(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>
                      {newPhotoFile
                        ? 'Ver lineamientos / Cambiar foto'
                        : 'Cambiar fotografía (Ver lineamientos y análisis)'}
                    </span>
                  </button>
                  {newPhotoFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewPhotoFile(null);
                        setNewPhotoPreview(null);
                        setNewPhotoMeta(null);
                      }}
                      className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer px-2 py-1"
                    >
                      Quitar foto nueva
                    </button>
                  )}
                </div>
                <p className="mt-2 text-[11px] text-slate-400">
                  Nombre, DUI, fecha de nacimiento y carnet son datos fijos institucionales.
                </p>
              </div>

              {/* Cargo institucional / Rango y Especialidades */}
              {(() => {
                const isMinorEdit = checkIsMinorSocorrista(socorrista.fecha_nacimiento, socorrista.dui);
                const aspiranteOption =
                  cargosCatalog.institucionales.find((c) => normalizeCargoRuleKey(c).includes('aspirante')) ||
                  'Aspirante a Socorrista';
                const cargoOptions = isMinorEdit
                  ? [aspiranteOption]
                  : cargosCatalog.institucionales;
                const availableEspecialidades = Array.from(
                  new Set([...cargosCatalog.especialidades, ...editEspecialidades])
                );

                return (
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Cargo institucional y especialidades
                      </h3>
                      <span className="text-[11px] text-emerald-700 font-semibold">
                        Sujeto a aprobación
                      </span>
                    </div>

                    <div className="space-y-3 text-xs">
                      <div>
                        <label className="block text-slate-600 font-semibold mb-1">
                          Cargo institucional / Rango
                        </label>
                        <select
                          value={isMinorEdit ? aspiranteOption : editForm.cargo_institucional || ''}
                          disabled={isMinorEdit}
                          onChange={(e) => handleFieldChange('cargo_institucional', e.target.value)}
                          className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none disabled:opacity-75 disabled:cursor-not-allowed"
                        >
                          {!isMinorEdit && <option value="">Seleccionar rango oficial...</option>}
                          {cargoOptions.map((cargo) => (
                            <option key={cargo} value={cargo}>
                              {cargo}
                            </option>
                          ))}
                          {!isMinorEdit &&
                            editForm.cargo_institucional &&
                            !cargoOptions.some(
                              (c) =>
                                normalizeCargoRuleKey(c) ===
                                normalizeCargoRuleKey(editForm.cargo_institucional)
                            ) && (
                              <option value={editForm.cargo_institucional}>
                                {editForm.cargo_institucional} (Actual - seleccionar rango oficial)
                              </option>
                            )}
                        </select>
                        {isMinorEdit ? (
                          <p className="mt-1 text-[11px] text-amber-700 font-medium">
                            Por ser menor de edad, el cargo institucional asignable es {aspiranteOption}.
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] text-slate-400">
                            Selecciona tu rango oficial (ej. Socorrista, Rescatista, Téc. en Enfermería, Lic. en Enfermería).
                          </p>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-slate-600 font-semibold">
                            Especialidades operativas y técnicas
                          </label>
                          <span className="text-[11px] text-slate-400">
                            {editEspecialidades.length} seleccionadas
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {availableEspecialidades.map((esp) => {
                            const selected = editEspecialidades.some(
                              (item) => normalizeCargoRuleKey(item) === normalizeCargoRuleKey(esp)
                            );
                            return (
                              <button
                                key={esp}
                                type="button"
                                onClick={() => toggleEditEspecialidad(esp)}
                                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                                  selected
                                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {selected ? `✓ ${esp}` : esp}
                              </button>
                            );
                          })}
                        </div>
                        <div className="mt-2.5 flex items-center gap-2">
                          <input
                            type="text"
                            value={customEspInput}
                            onChange={(e) => setCustomEspInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddCustomEspecialidad();
                              }
                            }}
                            placeholder="Agregar otra especialidad (ej. APAA, BREC)..."
                            className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleAddCustomEspecialidad}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Agregar</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Contacto y residencia
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Teléfono</label>
                    <input
                      type="tel"
                      value={editForm.telefono || ''}
                      onChange={(e) => handleFieldChange('telefono', e.target.value)}
                      placeholder="0000-0000"
                      maxLength={9}
                      className="w-full px-3 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Correo electrónico</label>
                    <input
                      type="email"
                      value={editForm.email || ''}
                      onChange={(e) => handleFieldChange('email', e.target.value)}
                      placeholder="correo@ejemplo.com"
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Tipo de sangre</label>
                    <select
                      value={editForm.tipo_sangre || ''}
                      onChange={(e) => handleFieldChange('tipo_sangre', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    >
                      <option value="">Seleccionar...</option>
                      {TIPOS_SANGRE.map((ts) => (
                        <option key={ts} value={ts}>
                          {ts}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Estado civil</label>
                    <select
                      value={editForm.estado_civil || ''}
                      onChange={(e) => handleFieldChange('estado_civil', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    >
                      <option value="">Seleccionar...</option>
                      {ESTADOS_CIVILES.map((ec) => (
                        <option key={ec} value={ec}>
                          {ec}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-slate-600 font-semibold mb-1">Dirección de residencia</label>
                    <input
                      type="text"
                      value={editForm.direccion || ''}
                      onChange={(e) => handleFieldChange('direccion', e.target.value)}
                      placeholder="Colonia, calle, municipio, departamento"
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Licencias de conducir
                </h3>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">Licencia de Vehículo</span>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tieneLicVehiculo}
                        onChange={(e) => setTieneLicVehiculo(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                      />
                      <span>Posee licencia</span>
                    </label>
                  </div>
                  {tieneLicVehiculo && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Número</label>
                        <input
                          type="text"
                          value={editForm.licencia_vehiculo_numero || ''}
                          onChange={(e) => handleFieldChange('licencia_vehiculo_numero', e.target.value)}
                          placeholder="00000000-0"
                          className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg outline-none tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Clase</label>
                        <select
                          value={editForm.licencia_vehiculo_clase || ''}
                          onChange={(e) => handleFieldChange('licencia_vehiculo_clase', e.target.value)}
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg outline-none"
                        >
                          <option value="">Seleccionar</option>
                          {CLASES_LICENCIA_VEHICULO.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Vencimiento</label>
                        <input
                          type="date"
                          value={editForm.licencia_vehiculo_vencimiento || ''}
                          onChange={(e) => handleFieldChange('licencia_vehiculo_vencimiento', e.target.value)}
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg outline-none tabular-nums"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">Licencia de Motocicleta</span>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tieneLicMoto}
                        onChange={(e) => setTieneLicMoto(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                      />
                      <span>Posee licencia</span>
                    </label>
                  </div>
                  {tieneLicMoto && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Número</label>
                        <input
                          type="text"
                          value={editForm.licencia_moto_numero || ''}
                          onChange={(e) => handleFieldChange('licencia_moto_numero', e.target.value)}
                          placeholder="00000000-0"
                          className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg outline-none tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Vencimiento</label>
                        <input
                          type="date"
                          value={editForm.licencia_moto_vencimiento || ''}
                          onChange={(e) => handleFieldChange('licencia_moto_vencimiento', e.target.value)}
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg outline-none tabular-nums"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3.5 text-xs">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Contactos de emergencia
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Contacto 1 · Nombre</label>
                    <input
                      type="text"
                      value={editForm.contacto_emergencia_nombre || ''}
                      onChange={(e) => handleFieldChange('contacto_emergencia_nombre', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Contacto 1 · Teléfono</label>
                    <input
                      type="tel"
                      maxLength={9}
                      value={editForm.contacto_emergencia_telefono || ''}
                      onChange={(e) => handleFieldChange('contacto_emergencia_telefono', e.target.value)}
                      placeholder="0000-0000"
                      className="w-full px-3 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Contacto 2 · Nombre</label>
                    <input
                      type="text"
                      value={editForm.contacto_emergencia_nombre_2 || ''}
                      onChange={(e) => handleFieldChange('contacto_emergencia_nombre_2', e.target.value)}
                      placeholder="Opcional"
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Contacto 2 · Teléfono</label>
                    <input
                      type="tel"
                      maxLength={9}
                      value={editForm.contacto_emergencia_telefono_2 || ''}
                      onChange={(e) => handleFieldChange('contacto_emergencia_telefono_2', e.target.value)}
                      placeholder="0000-0000"
                      className="w-full px-3 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3.5 text-xs">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Salud, profesión y tallas
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Profesión u oficio</label>
                    <input
                      type="text"
                      value={editForm.profesion_oficio || ''}
                      onChange={(e) => handleFieldChange('profesion_oficio', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Lugar de trabajo / estudio</label>
                    <input
                      type="text"
                      value={editForm.lugar_trabajo || ''}
                      onChange={(e) => handleFieldChange('lugar_trabajo', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Nivel académico</label>
                    <input
                      type="text"
                      value={editForm.nivel_academico || ''}
                      onChange={(e) => handleFieldChange('nivel_academico', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Alergias</label>
                    <input
                      type="text"
                      value={editForm.alergias || ''}
                      onChange={(e) => handleFieldChange('alergias', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Enfermedades crónicas</label>
                    <input
                      type="text"
                      value={editForm.enfermedades_cronicas || ''}
                      onChange={(e) => handleFieldChange('enfermedades_cronicas', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Medicamentos permanentes</label>
                    <input
                      type="text"
                      value={editForm.medicamentos_permanentes || ''}
                      onChange={(e) => handleFieldChange('medicamentos_permanentes', e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 pt-1">
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Talla camisa</label>
                    <input
                      type="text"
                      value={editForm.talla_camisa || ''}
                      onChange={(e) => handleFieldChange('talla_camisa', e.target.value)}
                      placeholder="S, M, L..."
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Talla pantalón</label>
                    <input
                      type="text"
                      value={editForm.talla_pantalon || ''}
                      onChange={(e) => handleFieldChange('talla_pantalon', e.target.value)}
                      placeholder="30, 32..."
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Calzado</label>
                    <input
                      type="text"
                      value={editForm.talla_calzado || ''}
                      onChange={(e) => handleFieldChange('talla_calzado', e.target.value)}
                      placeholder="38, 40..."
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Nota opcional para administración
                </label>
                <textarea
                  rows={2}
                  value={comentario}
                  onChange={(e) => setComentario(e.target.value)}
                  placeholder="Ej. Actualicé mi número de teléfono y renové mi licencia de vehículo."
                  className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                />
              </div>

              <div className="sticky bottom-0 -mx-5 -mb-5 px-5 py-3.5 bg-white/95 backdrop-blur-md border-t border-slate-200/80 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowEditSheet(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{submitting ? 'Enviando...' : 'Enviar a aprobación'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal oficial de lineamientos, captura, recorte y análisis automático de foto para perfil y carnet */}
      <CarnetPhotoCaptureModal
        isOpen={showPhotoCaptureModal}
        onClose={() => setShowPhotoCaptureModal(false)}
        onPhotoReady={handleCarnetPhotoReady}
        title="Fotografía Oficial de Perfil y Carnet"
        initialStep="guidelines"
        purposeNotice="Esta fotografía será utilizada también para la emisión de tu Carnet Oficial de Cruz Verde Salvadoreña. Debe cumplir todos los lineamientos institucionales y superar el análisis automático de calidad (enfoque, rostro centrado, iluminación y fondo uniforme) antes de enviarse a aprobación del administrador."
      />
    </div>
  );
}

function InfoRow({
  icon,
  label,
  value,
  mono = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="px-4 py-3.5 flex items-center gap-3.5">
      <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium text-slate-400">{label}</p>
        <p
          className={`text-sm font-semibold text-slate-900 break-words ${
            mono ? 'font-mono tabular-nums' : ''
          }`}
        >
          {value}
        </p>
      </div>
    </div>
  );
}
