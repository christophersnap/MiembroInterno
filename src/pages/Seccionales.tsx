import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Edit,
  MapPin,
  Phone,
  Copy,
  Check,
  Navigation,
  ExternalLink,
  Mail,
  UserCheck,
  X,
  Eye,
  EyeOff,
  Trash2,
  CreditCard,
  AlertTriangle,
  Search,
  CheckCircle2,
  ShieldAlert,
  Upload,
  Download,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { logActivity } from '../lib/logger';
import { useAuth } from '../contexts/AuthContext';
import {
  formatInternationalPhone,
  applyInternationalPhoneMask,
  buildTelHref,
  buildGoogleMapsHref,
  buildWazeHref,
} from '../utils/phoneFormat';
import {
  buildSocorristaFullName,
  formatCarnetMask,
  isMissingSeccionalV70ColumnError,
} from '../utils/seccionales';
import SpreadsheetBulkImportModal, {
  downloadSpreadsheetTemplate,
  ImportExecutionPlan,
  ImportExecutionResult,
  ImportFieldSpec,
} from '../components/common/SpreadsheetBulkImportModal';

interface DirectorCandidate {
  id: string;
  email: string;
  primer_nombre: string;
  primer_apellido: string;
  nombre_completo: string;
  carnet: string;
  socorrista_id?: number | null;
  role?: string;
  seccional_id?: number | null;
}

interface SocorristaOption {
  id: number;
  nombre_completo: string;
  carnet: string;
  seccional_id: number | null;
  estado?: string | null;
}

interface DeleteDependencies {
  socorristas: number;
  vehiculos: number;
  solicitudes_mantenimiento: number;
  solicitudes_combustible: number;
  solicitudes_carnet: number;
  total: number;
}

const INITIAL_FORM_DATA = {
  nombre: '',
  direccion: '',
  telefono1: '',
  telefono2: '',
  director: '',
  director_carnet: '',
  director_id: '',
  director_socorrista_id: '',
  subdirector: '',
  subdirector_carnet: '',
  subdirector_id: '',
  subdirector_socorrista_id: '',
  estado: 'Activa',
  oculta: false,
  correo: '',
  departamento: '',
  zona: 'Central',
  google_maps_url: '',
  waze_url: '',
};

export default function Seccionales() {
  const { role, permissions } = useAuth();

  const canEdit = permissions?.edit_seccionales || role === 'admin' || role === 'superadmin';
  const canImportExcel =
    role === 'admin' || role === 'superadmin' || Boolean(permissions?.import_seccionales_excel);
  const [showImportModal, setShowImportModal] = useState(false);
  const [seccionales, setSeccionales] = useState<any[]>([]);
  const [directorsList, setDirectorsList] = useState<DirectorCandidate[]>([]);
  const [socorristasList, setSocorristasList] = useState<SocorristaOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({ ...INITIAL_FORM_DATA });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [filterZona, setFilterZona] = useState<string>('');
  const [filterDepartamento, setFilterDepartamento] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showHidden, setShowHidden] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Estado para modal de confirmación de eliminación
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleteDeps, setDeleteDeps] = useState<DeleteDependencies | null>(null);
  const [checkingDeps, setCheckingDeps] = useState(false);
  const [confirmForceDelete, setConfirmForceDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [togglingHiddenId, setTogglingHiddenId] = useState<string | number | null>(null);

  // Menú interactivo al tocar un teléfono o dirección (llamar / copiar / abrir mapa)
  const [activePhoneMenuKey, setActivePhoneMenuKey] = useState<string | null>(null);
  const [activeAddressMenuId, setActiveAddressMenuId] = useState<string | number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const showToast = (type: 'success' | 'error' | 'warning', message: string) => {
    setFeedbackBanner({ type, message });
    setTimeout(() => {
      setFeedbackBanner((prev) => (prev?.message === message ? null : prev));
    }, 5500);
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      // Fallback silencioso
    }
  };

  const fetchDirectors = async () => {
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_directores_list');
      if (!rpcErr && Array.isArray(rpcData)) {
        const mapped: DirectorCandidate[] = rpcData.map((r: any) => ({
          id: String(r.id),
          email: String(r.email || ''),
          primer_nombre: String(r.primer_nombre || ''),
          primer_apellido: String(r.primer_apellido || ''),
          nombre_completo:
            String(r.nombre_completo || '').trim() ||
            [r.primer_nombre, r.primer_apellido].filter(Boolean).join(' ').trim() ||
            String(r.email || 'Usuario'),
          carnet: String(r.carnet || '').trim().toUpperCase(),
          socorrista_id: r.socorrista_id ? Number(r.socorrista_id) : null,
          role: String(r.role || ''),
          seccional_id: r.seccional_id ? Number(r.seccional_id) : null,
        }));
        setDirectorsList(mapped);
        return;
      }

      const { data: roleRows, error: roleErr } = await supabase
        .from('user_roles')
        .select(
          'id, role, nombre_usuario, nombre_completo, socorrista_id, socorristas (id, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, carnet, email, seccional_id)'
        )
        .in('role', ['director', 'subdirector', 'admin', 'jdn']);

      if (!roleErr && roleRows) {
        const mapped: DirectorCandidate[] = roleRows.map((r: any) => {
          const soc = Array.isArray(r.socorristas) ? r.socorristas[0] : r.socorristas;
          const fullName =
            buildSocorristaFullName(soc) ||
            String(r.nombre_completo || r.nombre_usuario || 'Usuario').trim();
          return {
            id: String(r.id),
            email: String(soc?.email || ''),
            primer_nombre: String(soc?.primer_nombre || r.nombre_usuario || fullName),
            primer_apellido: String(soc?.primer_apellido || ''),
            nombre_completo: fullName,
            carnet: String(soc?.carnet || '').trim().toUpperCase(),
            socorrista_id: soc?.id ? Number(soc.id) : r.socorrista_id ? Number(r.socorrista_id) : null,
            role: String(r.role || ''),
            seccional_id: soc?.seccional_id ? Number(soc.seccional_id) : null,
          };
        });
        setDirectorsList(mapped);
      }
    } catch (err) {
      console.error('Error fetching directors:', err);
    }
  };

  const fetchSocorristasOptions = async () => {
    try {
      const { data, error } = await supabase
        .from('socorristas')
        .select('id, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, carnet, seccional_id, estado')
        .order('primer_nombre', { ascending: true });

      if (!error && Array.isArray(data)) {
        const mapped: SocorristaOption[] = data
          .map((s: any) => ({
            id: Number(s.id),
            nombre_completo: buildSocorristaFullName(s),
            carnet: String(s.carnet || '').trim().toUpperCase(),
            seccional_id: s.seccional_id ? Number(s.seccional_id) : null,
            estado: s.estado || null,
          }))
          .filter((s) => Boolean(s.nombre_completo));
        setSocorristasList(mapped);
      }
    } catch (err) {
      console.warn('Error cargando socorristas para enlace de autoridades:', err);
    }
  };

  const fetchSeccionales = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('seccionales')
        .select('*')
        .order('nombre');

      if (error) throw error;
      setSeccionales(data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSeccionales();
    fetchDirectors();
    if (canEdit) {
      fetchSocorristasOptions();
    }
  }, [canEdit]);

  // Ordenar socorristas poniendo primero los de la seccional en edición
  const sortedSocorristasForForm = useMemo(() => {
    const currentId = editingId ? Number(editingId) : null;
    return [...socorristasList].sort((a, b) => {
      const aMatch = currentId && a.seccional_id === currentId ? 0 : 1;
      const bMatch = currentId && b.seccional_id === currentId ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.nombre_completo.localeCompare(b.nombre_completo, 'es');
    });
  }, [socorristasList, editingId]);

  // Al seleccionar un usuario Director, autocompletar nombre completo y carnet
  const handleSelectDirectorUser = (userId: string) => {
    if (!userId) {
      setFormData((prev) => ({ ...prev, director_id: '' }));
      return;
    }
    const candidate = directorsList.find((d) => String(d.id) === String(userId));
    if (!candidate) {
      setFormData((prev) => ({ ...prev, director_id: userId }));
      return;
    }

    const linkedSoc = candidate.socorrista_id
      ? socorristasList.find((s) => s.id === candidate.socorrista_id)
      : null;

    const fullName = linkedSoc?.nombre_completo || candidate.nombre_completo;
    const carnet = linkedSoc?.carnet || candidate.carnet || '';

    setFormData((prev) => ({
      ...prev,
      director_id: userId,
      director_socorrista_id: linkedSoc ? String(linkedSoc.id) : candidate.socorrista_id ? String(candidate.socorrista_id) : prev.director_socorrista_id,
      director: fullName || prev.director,
      director_carnet: carnet ? formatCarnetMask(carnet) : prev.director_carnet,
    }));
  };

  // Al seleccionar un socorrista como Director, autocompletar nombre completo, carnet y cuenta de usuario si existe
  const handleSelectDirectorSocorrista = (socId: string) => {
    if (!socId) {
      setFormData((prev) => ({ ...prev, director_socorrista_id: '' }));
      return;
    }
    const soc = socorristasList.find((s) => String(s.id) === String(socId));
    if (!soc) {
      setFormData((prev) => ({ ...prev, director_socorrista_id: socId }));
      return;
    }
    const matchedUser = directorsList.find((d) => d.socorrista_id === soc.id);

    setFormData((prev) => ({
      ...prev,
      director_socorrista_id: String(soc.id),
      director: soc.nombre_completo,
      director_carnet: soc.carnet ? formatCarnetMask(soc.carnet) : '',
      director_id: matchedUser ? matchedUser.id : prev.director_id,
    }));
  };

  // Al seleccionar un usuario Subdirector, autocompletar nombre completo y carnet
  const handleSelectSubdirectorUser = (userId: string) => {
    if (!userId) {
      setFormData((prev) => ({ ...prev, subdirector_id: '' }));
      return;
    }
    const candidate = directorsList.find((d) => String(d.id) === String(userId));
    if (!candidate) {
      setFormData((prev) => ({ ...prev, subdirector_id: userId }));
      return;
    }

    const linkedSoc = candidate.socorrista_id
      ? socorristasList.find((s) => s.id === candidate.socorrista_id)
      : null;

    const fullName = linkedSoc?.nombre_completo || candidate.nombre_completo;
    const carnet = linkedSoc?.carnet || candidate.carnet || '';

    setFormData((prev) => ({
      ...prev,
      subdirector_id: userId,
      subdirector_socorrista_id: linkedSoc ? String(linkedSoc.id) : candidate.socorrista_id ? String(candidate.socorrista_id) : prev.subdirector_socorrista_id,
      subdirector: fullName || prev.subdirector,
      subdirector_carnet: carnet ? formatCarnetMask(carnet) : prev.subdirector_carnet,
    }));
  };

  // Al seleccionar un socorrista como Subdirector, autocompletar nombre completo, carnet y cuenta de usuario si existe
  const handleSelectSubdirectorSocorrista = (socId: string) => {
    if (!socId) {
      setFormData((prev) => ({ ...prev, subdirector_socorrista_id: '' }));
      return;
    }
    const soc = socorristasList.find((s) => String(s.id) === String(socId));
    if (!soc) {
      setFormData((prev) => ({ ...prev, subdirector_socorrista_id: socId }));
      return;
    }
    const matchedUser = directorsList.find((d) => d.socorrista_id === soc.id);

    setFormData((prev) => ({
      ...prev,
      subdirector_socorrista_id: String(soc.id),
      subdirector: soc.nombre_completo,
      subdirector_carnet: soc.carnet ? formatCarnetMask(soc.carnet) : '',
      subdirector_id: matchedUser ? matchedUser.id : prev.subdirector_id,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    try {
      const formattedTel1 = formatInternationalPhone(formData.telefono1);
      const formattedTel2 = formData.telefono2.trim()
        ? formatInternationalPhone(formData.telefono2)
        : '';

      const cleanDirector = formData.director.trim();
      const cleanDirectorCarnet = formData.director_carnet.trim().toUpperCase() || null;
      const cleanSubdirector = formData.subdirector.trim();
      const cleanSubdirectorCarnet = formData.subdirector_carnet.trim().toUpperCase() || null;

      const preparedData: Record<string, any> = {
        nombre: formData.nombre.trim(),
        direccion: formData.direccion.trim(),
        telefono1: formattedTel1 || formData.telefono1.trim(),
        telefono2: formattedTel2,
        director: cleanDirector,
        director_carnet: cleanDirectorCarnet,
        director_id: formData.director_id || null,
        director_socorrista_id: formData.director_socorrista_id ? Number(formData.director_socorrista_id) : null,
        subdirector: cleanSubdirector,
        subdirector_carnet: cleanSubdirectorCarnet,
        subdirector_id: formData.subdirector_id || null,
        subdirector_socorrista_id: formData.subdirector_socorrista_id ? Number(formData.subdirector_socorrista_id) : null,
        estado: formData.estado,
        oculta: Boolean(formData.oculta),
        correo: formData.correo?.trim().toLowerCase() || null,
        departamento: formData.departamento,
        zona: formData.zona,
        google_maps_url: formData.google_maps_url.trim(),
        waze_url: formData.waze_url.trim(),
      };

      const stripV70Fields = (obj: Record<string, any>) => {
        const {
          oculta: _o,
          director_carnet: _dc,
          director_socorrista_id: _dsi,
          subdirector_carnet: _sc,
          subdirector_id: _si,
          subdirector_socorrista_id: _ssi,
          ...legacy
        } = obj;
        return legacy;
      };

      let usedLegacyFallback = false;

      if (editingId) {
        let { error } = await supabase
          .from('seccionales')
          .update(preparedData)
          .eq('id', editingId);

        if (error && isMissingSeccionalV70ColumnError(error)) {
          usedLegacyFallback = true;
          const retry = await supabase
            .from('seccionales')
            .update(stripV70Fields(preparedData))
            .eq('id', editingId);
          error = retry.error;
        }

        if (error && error.message?.includes('correo')) {
          const { correo: _c, ...withoutCorreo } = usedLegacyFallback
            ? stripV70Fields(preparedData)
            : preparedData;
          const retry = await supabase
            .from('seccionales')
            .update(withoutCorreo)
            .eq('id', editingId);
          error = retry.error;
        }

        if (error) throw error;
        await logActivity('Actualizó seccional', 'Seccional', editingId, {
          nombre: preparedData.nombre,
          director: cleanDirector,
          director_carnet: cleanDirectorCarnet,
          subdirector: cleanSubdirector,
          subdirector_carnet: cleanSubdirectorCarnet,
          oculta: preparedData.oculta,
        });
      } else {
        const { data: maxIdData } = await supabase
          .from('seccionales')
          .select('id')
          .order('id', { ascending: false })
          .limit(1);

        let nextId = undefined;
        if (maxIdData && maxIdData.length > 0 && typeof maxIdData[0].id === 'number') {
          nextId = maxIdData[0].id + 1;
        }

        const insertData = {
          ...(nextId ? { id: nextId } : {}),
          ...preparedData,
        };

        let { data, error } = await supabase
          .from('seccionales')
          .insert([insertData])
          .select();

        if (error && isMissingSeccionalV70ColumnError(error)) {
          usedLegacyFallback = true;
          const retry = await supabase
            .from('seccionales')
            .insert([stripV70Fields(insertData)])
            .select();
          data = retry.data;
          error = retry.error;
        }

        if (error && error.message?.includes('correo')) {
          const baseForCorreo: Record<string, any> = usedLegacyFallback
            ? stripV70Fields(insertData)
            : insertData;
          const { correo: _c, ...withoutCorreo } = baseForCorreo;
          const retry = await supabase
            .from('seccionales')
            .insert([withoutCorreo])
            .select();
          data = retry.data;
          error = retry.error;
        }

        if (error) throw error;
        if (data && data[0]) {
          await logActivity('Creó seccional', 'Seccional', data[0].id, {
            nombre: preparedData.nombre,
            director: cleanDirector,
            director_carnet: cleanDirectorCarnet,
            subdirector: cleanSubdirector,
            subdirector_carnet: cleanSubdirectorCarnet,
          });
        }
      }

      setShowForm(false);
      setEditingId(null);
      setFormData({ ...INITIAL_FORM_DATA });
      setSubmitError('');
      await fetchSeccionales();

      if (usedLegacyFallback) {
        showToast(
          'warning',
          'Se guardaron los datos básicos, pero debes ejecutar la migración SQL 70 en Supabase para guardar carnets de director/subdirector y el estado oculto.'
        );
      } else {
        showToast(
          'success',
          editingId ? 'Seccional actualizada correctamente.' : 'Seccional creada correctamente.'
        );
      }
    } catch (error: any) {
      console.error(error);
      setSubmitError(error.message || 'Error desconocido al guardar la seccional.');
    }
  };

  const handleEdit = (seccional: any) => {
    setFormData({
      nombre: seccional.nombre || '',
      direccion: seccional.direccion || '',
      telefono1: formatInternationalPhone(seccional.telefono1),
      telefono2: formatInternationalPhone(seccional.telefono2),
      director: seccional.director || '',
      director_carnet: seccional.director_carnet || '',
      director_id: seccional.director_id || '',
      director_socorrista_id: seccional.director_socorrista_id ? String(seccional.director_socorrista_id) : '',
      subdirector: seccional.subdirector || '',
      subdirector_carnet: seccional.subdirector_carnet || '',
      subdirector_id: seccional.subdirector_id || '',
      subdirector_socorrista_id: seccional.subdirector_socorrista_id ? String(seccional.subdirector_socorrista_id) : '',
      estado: seccional.estado || 'Activa',
      oculta: Boolean(seccional.oculta),
      correo: seccional.correo || '',
      departamento: seccional.departamento || '',
      zona: seccional.zona || 'Central',
      google_maps_url: seccional.google_maps_url || '',
      waze_url: seccional.waze_url || '',
    });
    setEditingId(String(seccional.id));
    setSubmitError('');
    setShowForm(true);
  };

  const handleCancel = () => {
    setShowForm(false);
    setEditingId(null);
    setSubmitError('');
    setFormData({ ...INITIAL_FORM_DATA });
  };

  const handleToggleOculta = async (seccional: any) => {
    if (!canEdit) return;
    const nextHidden = !Boolean(seccional.oculta);
    setTogglingHiddenId(seccional.id);
    try {
      const { error } = await supabase
        .from('seccionales')
        .update({ oculta: nextHidden })
        .eq('id', seccional.id);

      if (error) {
        if (isMissingSeccionalV70ColumnError(error)) {
          showToast(
            'warning',
            'Para ocultar o mostrar seccionales primero ejecuta el script 70_seccionales_ocultar_eliminar_y_carnet_directores.sql en Supabase.'
          );
          return;
        }
        throw error;
      }

      await logActivity(
        nextHidden ? 'Ocultó seccional' : 'Restauró visibilidad de seccional',
        'Seccional',
        seccional.id,
        { nombre: seccional.nombre, oculta: nextHidden }
      );

      setSeccionales((prev) =>
        prev.map((item) => (item.id === seccional.id ? { ...item, oculta: nextHidden } : item))
      );

      showToast(
        'success',
        nextHidden
          ? `La seccional "${seccional.nombre}" fue ocultada y ya no aparecerá en el sistema.`
          : `La seccional "${seccional.nombre}" vuelve a estar visible en el sistema.`
      );
    } catch (err: any) {
      console.error('Error al cambiar visibilidad de seccional:', err);
      showToast('error', err.message || 'No se pudo actualizar la visibilidad de la seccional.');
    } finally {
      setTogglingHiddenId(null);
    }
  };

  const openDeleteModal = async (seccional: any) => {
    setDeleteTarget(seccional);
    setDeleteDeps(null);
    setConfirmForceDelete(false);
    setCheckingDeps(true);

    try {
      const secId = Number(seccional.id);
      const [socRes, vehRes, compRes, combRes, carnetRes] = await Promise.all([
        supabase.from('socorristas').select('id', { count: 'exact', head: true }).eq('seccional_id', secId),
        supabase.from('vehiculos').select('id', { count: 'exact', head: true }).eq('seccional_id', secId),
        supabase.from('solicitudes_compra').select('id', { count: 'exact', head: true }).eq('seccional_id', secId),
        supabase.from('solicitudes_combustible').select('id', { count: 'exact', head: true }).eq('seccional_id', secId),
        supabase.from('solicitudes_carnet').select('id', { count: 'exact', head: true }).eq('seccional_id', secId),
      ]);

      const socorristas = socRes.count || 0;
      const vehiculos = vehRes.count || 0;
      const solicitudes_mantenimiento = compRes.count || 0;
      const solicitudes_combustible = combRes.count || 0;
      const solicitudes_carnet = carnetRes.count || 0;

      setDeleteDeps({
        socorristas,
        vehiculos,
        solicitudes_mantenimiento,
        solicitudes_combustible,
        solicitudes_carnet,
        total:
          socorristas +
          vehiculos +
          solicitudes_mantenimiento +
          solicitudes_combustible +
          solicitudes_carnet,
      });
    } catch (err) {
      console.warn('No se pudieron verificar dependencias previas:', err);
      setDeleteDeps({
        socorristas: 0,
        vehiculos: 0,
        solicitudes_mantenimiento: 0,
        solicitudes_combustible: 0,
        solicitudes_carnet: 0,
        total: 0,
      });
    } finally {
      setCheckingDeps(false);
    }
  };

  const handleConfirmDelete = async (forceUnlink: boolean) => {
    if (!deleteTarget || !canEdit) return;
    setDeleting(true);

    try {
      const secId = Number(deleteTarget.id);
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('admin_delete_seccional', {
        p_seccional_id: secId,
        p_force_unlink: forceUnlink,
      });

      if (!rpcErr && rpcRes) {
        if (rpcRes.deleted) {
          await logActivity('Eliminó seccional', 'Seccional', secId, {
            nombre: deleteTarget.nombre,
            desvinculo_registros: forceUnlink,
          });
          setSeccionales((prev) => prev.filter((item) => item.id !== deleteTarget.id));
          showToast('success', `Seccional "${deleteTarget.nombre}" eliminada definitivamente.`);
          setDeleteTarget(null);
          return;
        }
        if (rpcRes.has_dependencies && rpcRes.counts) {
          setDeleteDeps(rpcRes.counts);
          showToast('warning', rpcRes.message || 'Esta seccional tiene registros vinculados.');
          return;
        }
        throw new Error(rpcRes.message || 'No se pudo eliminar la seccional.');
      }

      // Fallback si la RPC de Migración 70 aún no está instalada
      if (forceUnlink) {
        await Promise.allSettled([
          supabase.from('socorristas').update({ seccional_id: null }).eq('seccional_id', secId),
          supabase.from('vehiculos').update({ seccional_id: null }).eq('seccional_id', secId),
          supabase.from('solicitudes_compra').update({ seccional_id: null }).eq('seccional_id', secId),
          supabase.from('solicitudes_combustible').update({ seccional_id: null }).eq('seccional_id', secId),
          supabase.from('solicitudes_carnet').update({ seccional_id: null }).eq('seccional_id', secId),
        ]);
      }

      const { error: delErr } = await supabase.from('seccionales').delete().eq('id', secId);
      if (delErr) {
        if (delErr.code === '23503') {
          showToast(
            'warning',
            'No se pudo eliminar porque existen registros vinculados. Ejecuta la migración SQL 70 o elige ocultar la seccional.'
          );
          return;
        }
        throw delErr;
      }

      await logActivity('Eliminó seccional', 'Seccional', secId, {
        nombre: deleteTarget.nombre,
      });
      setSeccionales((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      showToast('success', `Seccional "${deleteTarget.nombre}" eliminada correctamente.`);
      setDeleteTarget(null);
    } catch (err: any) {
      console.error('Error eliminando seccional:', err);
      showToast('error', err.message || 'No se pudo eliminar la seccional.');
    } finally {
      setDeleting(false);
    }
  };

  if (loading && seccionales.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
        <p className="mt-4 text-slate-500 font-medium text-sm">Cargando seccionales...</p>
      </div>
    );
  }

  const hiddenCount = seccionales.filter((s) => Boolean(s.oculta)).length;

  const filteredSeccionales = seccionales.filter((s) => {
    if (!canEdit && Boolean(s.oculta)) return false;
    if (canEdit && !showHidden && Boolean(s.oculta)) return false;
    if (filterZona && s.zona !== filterZona) return false;
    if (filterDepartamento && s.departamento !== filterDepartamento) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const haystack = [
        s.nombre,
        s.director,
        s.director_carnet,
        s.subdirector,
        s.subdirector_carnet,
        s.departamento,
        s.zona,
        s.correo,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const renderInteractivePhone = (seccionalId: string | number, slot: 'tel1' | 'tel2', rawPhone: string) => {
    const formatted = formatInternationalPhone(rawPhone);
    if (!formatted) return null;

    const telHref = buildTelHref(rawPhone);
    const key = `${seccionalId}-${slot}`;
    const isOpen = activePhoneMenuKey === key;
    const isCopied = copiedKey === key;

    return (
      <div key={key} className="space-y-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setActivePhoneMenuKey(isOpen ? null : key)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:text-emerald-900 underline decoration-emerald-300 underline-offset-2 tabular-nums cursor-pointer transition-colors"
            title="Toca para llamar o copiar número"
          >
            <Phone className="w-3.5 h-3.5 shrink-0" />
            <span>{formatted}</span>
          </button>

          <button
            type="button"
            onClick={() => handleCopyText(key, formatted)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 px-1.5 py-0.5 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
            title="Copiar número"
          >
            {isCopied ? (
              <>
                <Check className="w-3 h-3 text-emerald-600" />
                <span className="text-emerald-700">Copiado</span>
              </>
            ) : (
              <Copy className="w-3 h-3" />
            )}
          </button>
        </div>

        {isOpen && (
          <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200/90">
            {telHref && (
              <a
                href={telHref}
                onClick={() => setActivePhoneMenuKey(null)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Llamar</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                handleCopyText(key, formatted);
                setActivePhoneMenuKey(null);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copiar número</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const seccionalImportFields: ImportFieldSpec[] = [
    {
      key: 'nombre',
      label: 'Nombre de Seccional',
      aliases: ['seccional', 'nombre_seccional', 'sede'],
      example: 'Seccional Santa Ana',
      requiredForCreate: true,
      description: 'Nombre oficial de la seccional (también se usa para emparejar registros existentes si no incluyes ID).',
    },
    {
      key: 'zona',
      label: 'Zona',
      aliases: ['region'],
      example: 'Occidental',
      description: 'Central, Occidental, Oriental o Paracentral.',
    },
    {
      key: 'departamento',
      label: 'Departamento',
      aliases: ['depto'],
      example: 'Santa Ana',
    },
    {
      key: 'direccion',
      label: 'Dirección',
      aliases: ['ubicacion'],
      example: '4a Calle Oriente #12, Santa Ana',
    },
    {
      key: 'telefono1',
      label: 'Teléfono 1',
      aliases: ['telefono_1', 'tel1', 'telefono', 'telefono_principal'],
      example: '+503 2440-1234',
      transform: (v) => (v ? formatInternationalPhone(v) : ''),
    },
    {
      key: 'telefono2',
      label: 'Teléfono 2',
      aliases: ['telefono_2', 'tel2', 'telefono_secundario'],
      example: '+503 7000-0000',
      transform: (v) => (v ? formatInternationalPhone(v) : ''),
    },
    {
      key: 'correo',
      label: 'Correo Electrónico',
      aliases: ['email', 'correo_electronico'],
      example: 'santaana@cruzverdesv.org',
    },
    {
      key: 'director',
      label: 'Director',
      aliases: ['nombre_director', 'director_seccional'],
      example: 'Juan Carlos Pérez',
    },
    {
      key: 'director_carnet',
      label: 'Carnet Director',
      aliases: ['carnet_director'],
      example: 'CVS-0123-JP',
      transform: (v) => (v ? formatCarnetMask(v) : ''),
    },
    {
      key: 'subdirector',
      label: 'Subdirector',
      aliases: ['nombre_subdirector'],
      example: 'María Elena López',
    },
    {
      key: 'subdirector_carnet',
      label: 'Carnet Subdirector',
      aliases: ['carnet_subdirector'],
      example: 'CVS-0456-ML',
      transform: (v) => (v ? formatCarnetMask(v) : ''),
    },
    {
      key: 'estado',
      label: 'Estado',
      aliases: ['status'],
      example: 'Activa',
      description: 'Activa o Inactiva.',
    },
    {
      key: 'google_maps_url',
      label: 'Google Maps URL',
      aliases: ['google_maps', 'maps_url', 'mapa'],
      example: 'https://maps.google.com/?q=13.9942,-89.5597',
    },
    {
      key: 'waze_url',
      label: 'Waze URL',
      aliases: ['waze'],
      example: 'https://waze.com/ul?ll=13.9942,-89.5597&navigate=yes',
    },
  ];

  const seccionalSampleRows: Record<string, string>[] = [
    {
      id: '',
      nombre: 'Seccional Ejemplo Norte',
      zona: 'Central',
      departamento: 'San Salvador',
      direccion: 'Av. Principal #10, San Salvador',
      telefono1: '+503 2284-5792',
      telefono2: '+503 7000-1111',
      correo: 'norte@cruzverdesv.org',
      director: 'Carlos Alberto Ramírez',
      director_carnet: 'CVS-0101-CR',
      subdirector: 'Ana Sofía Martínez',
      subdirector_carnet: 'CVS-0202-AM',
      estado: 'Activa',
      google_maps_url: '',
      waze_url: '',
    },
  ];

  const handleApplySeccionalesImport = async (
    plan: ImportExecutionPlan
  ): Promise<ImportExecutionResult> => {
    let updated = 0;
    let created = 0;
    const errors: string[] = [];

    for (const item of plan.toUpdate) {
      const { error } = await supabase
        .from('seccionales')
        .update(item.patch)
        .eq('id', item.id);
      if (error) {
        errors.push(`Error actualizando "${item.label}": ${error.message}`);
      } else {
        updated++;
      }
    }

    for (const item of plan.toCreate) {
      const insertPayload = {
        estado: 'Activa',
        zona: 'Central',
        ...item.payload,
      };
      const { error } = await supabase.from('seccionales').insert([insertPayload]);
      if (error) {
        errors.push(`Error creando "${item.label}": ${error.message}`);
      } else {
        created++;
      }
    }

    await fetchSeccionales();
    await logActivity(
      `Importó archivo "${plan.fileName}" en Seccionales (${updated} actualizadas, ${created} creadas)`,
      'Seccional',
      'import_excel',
      { campos: plan.selectedFieldKeys, updated, created, errores: errors.length }
    );

    if (updated > 0 || created > 0) {
      showToast(
        'success',
        `Importación aplicada: ${updated} seccional(es) actualizada(s) y ${created} creada(s).`
      );
    }

    return { updated, created, errors };
  };

  return (
    <div className="space-y-6">
      <div className="sm:flex sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Seccionales</h1>
          <p className="mt-1 text-sm text-slate-600">
            Administra las seccionales de Cruz Verde Salvadoreña, autoridades con carnet, visibilidad y ubicación.
          </p>
        </div>
        <div className="mt-4 sm:mt-0 flex items-center gap-2.5 flex-wrap">
          {canImportExcel && (
            <>
              <button
                type="button"
                onClick={() =>
                  downloadSpreadsheetTemplate({
                    fileBaseName: 'seccionales_plantilla',
                    fields: seccionalImportFields,
                    sampleRows: seccionalSampleRows,
                    format: 'xlsx',
                  })
                }
                className="inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Descargar plantilla de ejemplo en Excel para llenar o actualizar seccionales"
              >
                <Download className="-ml-0.5 mr-1.5 h-4 w-4 text-emerald-600" />
                <span>Plantilla Excel</span>
              </button>
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Upload className="-ml-0.5 mr-1.5 h-4 w-4" />
                <span>Importar Excel / CSV</span>
              </button>
            </>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => (showForm ? handleCancel() : setShowForm(true))}
              className="inline-flex items-center px-4 py-2 rounded-xl text-sm font-semibold text-white bg-primary hover:bg-primary-hover transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="-ml-0.5 mr-1.5 h-4 w-4" />
              <span>{showForm ? 'Cancelar' : 'Nueva Seccional'}</span>
            </button>
          )}
        </div>
      </div>

      {feedbackBanner && (
        <div
          className={`flex items-start justify-between gap-3 px-4 py-3 rounded-2xl border text-sm ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedbackBanner.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="font-medium">{feedbackBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="p-0.5 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
            aria-label="Cerrar notificación"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!showForm && (
        <div className="flex flex-col lg:flex-row lg:items-end gap-3 bg-white p-4 rounded-2xl border border-slate-200/80">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Buscar seccional o autoridad</label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nombre, director, subdirector o carnet..."
                className="block w-full border-slate-200 bg-slate-50 focus:bg-white rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm border pl-9 pr-3 py-2 outline-none"
              />
            </div>
          </div>

          <div className="flex-1 max-w-xs">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Filtrar por Zona</label>
            <select
              value={filterZona}
              onChange={(e) => setFilterZona(e.target.value)}
              className="block w-full border-slate-200 bg-slate-50 focus:bg-white rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm border px-3 py-2 outline-none"
            >
              <option value="">Todas las Zonas</option>
              <option value="Central">Central</option>
              <option value="Occidental">Occidental</option>
              <option value="Oriental">Oriental</option>
              <option value="Paracentral">Paracentral</option>
            </select>
          </div>

          <div className="flex-1 max-w-xs">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Filtrar por Departamento
            </label>
            <select
              value={filterDepartamento}
              onChange={(e) => setFilterDepartamento(e.target.value)}
              className="block w-full border-slate-200 bg-slate-50 focus:bg-white rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary text-sm border px-3 py-2 outline-none"
            >
              <option value="">Todos los Departamentos</option>
              <option value="San Salvador">San Salvador</option>
              <option value="La Libertad">La Libertad</option>
              <option value="Chalatenango">Chalatenango</option>
              <option value="Cuscatlán">Cuscatlán</option>
              <option value="Santa Ana">Santa Ana</option>
              <option value="Ahuachapán">Ahuachapán</option>
              <option value="Sonsonate">Sonsonate</option>
              <option value="San Miguel">San Miguel</option>
              <option value="Usulután">Usulután</option>
              <option value="Morazán">Morazán</option>
              <option value="La Unión">La Unión</option>
              <option value="La Paz">La Paz</option>
              <option value="Cabañas">Cabañas</option>
              <option value="San Vicente">San Vicente</option>
            </select>
          </div>

          {canEdit && (
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => setShowHidden((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  showHidden
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
                title="Alternar visualización de seccionales ocultas"
              >
                {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>
                  {showHidden ? 'Mostrando ocultas' : 'Mostrar ocultas'} ({hiddenCount})
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden my-8">
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
              <h3 className="text-base font-bold text-slate-900" id="modal-title">
                {editingId ? 'Actualizar Seccional' : 'Nueva Seccional'}
              </h3>
              <button
                type="button"
                onClick={handleCancel}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 cursor-pointer"
                aria-label="Cerrar formulario"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 sm:p-6 max-h-[82vh] overflow-y-auto">
              {submitError && (
                <div className="mb-4 bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-sm">
                  {submitError}
                </div>
              )}
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="grid grid-cols-1 gap-y-4 gap-x-4 sm:grid-cols-6">
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nombre de Seccional
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.nombre}
                      onChange={(e) => setFormData({ ...formData, nombre: e.target.value })}
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Estado</label>
                    <select
                      value={formData.estado}
                      onChange={(e) => setFormData({ ...formData, estado: e.target.value })}
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    >
                      <option value="Activa">Activa</option>
                      <option value="Inactiva">Inactiva</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Zona</label>
                    <select
                      required
                      value={formData.zona}
                      onChange={(e) => setFormData({ ...formData, zona: e.target.value })}
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    >
                      <option value="Central">Central</option>
                      <option value="Occidental">Occidental</option>
                      <option value="Oriental">Oriental</option>
                      <option value="Paracentral">Paracentral</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Departamento
                    </label>
                    <select
                      required
                      value={formData.departamento}
                      onChange={(e) => setFormData({ ...formData, departamento: e.target.value })}
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    >
                      <option value="">Seleccione Departamento</option>
                      <option value="San Salvador">San Salvador</option>
                      <option value="La Libertad">La Libertad</option>
                      <option value="Chalatenango">Chalatenango</option>
                      <option value="Cuscatlán">Cuscatlán</option>
                      <option value="Santa Ana">Santa Ana</option>
                      <option value="Ahuachapán">Ahuachapán</option>
                      <option value="Sonsonate">Sonsonate</option>
                      <option value="San Miguel">San Miguel</option>
                      <option value="Usulután">Usulután</option>
                      <option value="Morazán">Morazán</option>
                      <option value="La Unión">La Unión</option>
                      <option value="La Paz">La Paz</option>
                      <option value="Cabañas">Cabañas</option>
                      <option value="San Vicente">San Vicente</option>
                    </select>
                  </div>
                  <div className="sm:col-span-6">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Dirección
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. Calle Principal #12, Colonia..."
                      value={formData.direccion}
                      onChange={(e) => setFormData({ ...formData, direccion: e.target.value })}
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Al guardar una dirección, se habilitará acceso directo para abrir en Google Maps, Waze o copiarla.
                    </p>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Teléfono 1 (+503 0000-0000)
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="+503 2284-5792"
                      value={formData.telefono1}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          telefono1: applyInternationalPhoneMask(e.target.value),
                        })
                      }
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 font-mono tabular-nums focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Teléfono 2 (Opcional)
                    </label>
                    <input
                      type="tel"
                      placeholder="+503 7000-0000"
                      value={formData.telefono2}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          telefono2: applyInternationalPhoneMask(e.target.value),
                        })
                      }
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 font-mono tabular-nums focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Enlace de Google Maps (Opcional)
                    </label>
                    <input
                      type="url"
                      placeholder="https://maps.google.com/..."
                      value={formData.google_maps_url}
                      onChange={(e) => setFormData({ ...formData, google_maps_url: e.target.value })}
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Enlace de Waze (Opcional)
                    </label>
                    <input
                      type="url"
                      placeholder="https://waze.com/ul/..."
                      value={formData.waze_url}
                      onChange={(e) => setFormData({ ...formData, waze_url: e.target.value })}
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Correo Institucional de la Seccional
                    </label>
                    <input
                      type="email"
                      placeholder="santaanita@cruzverdesv.org"
                      value={formData.correo}
                      onChange={(e) => setFormData({ ...formData, correo: e.target.value })}
                      className="block w-full text-sm border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    />
                  </div>
                </div>

                {/* BLOQUE AUTORIDADES: DIRECTOR CON NOMBRE COMPLETO Y CARNET */}
                <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-emerald-950 uppercase tracking-wider">
                        Director(a) de Seccional
                      </h4>
                      <p className="text-[11px] text-emerald-800/80">
                        Al enlazar un usuario o socorrista, se recaba automáticamente su nombre completo y código de carnet para las solicitudes.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Enlazar Usuario Director (Cuenta)
                      </label>
                      <select
                        value={formData.director_id}
                        onChange={(e) => handleSelectDirectorUser(e.target.value)}
                        className="block w-full text-sm bg-white border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                      >
                        <option value="">Ninguno</option>
                        {directorsList.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.nombre_completo}
                            {d.carnet ? ` (${d.carnet})` : ''}
                            {d.email ? ` · ${d.email}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        O enlazar elemento (Socorrista)
                      </label>
                      <select
                        value={formData.director_socorrista_id}
                        onChange={(e) => handleSelectDirectorSocorrista(e.target.value)}
                        className="block w-full text-sm bg-white border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                      >
                        <option value="">Seleccionar socorrista...</option>
                        {sortedSocorristasForForm.map((soc) => (
                          <option key={soc.id} value={String(soc.id)}>
                            {soc.nombre_completo}
                            {soc.carnet ? ` — ${soc.carnet}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nombre Completo del Director(a)
                      </label>
                      <input
                        type="text"
                        placeholder="Nombres y apellidos completos"
                        value={formData.director}
                        onChange={(e) => setFormData({ ...formData, director: e.target.value })}
                        className="block w-full text-sm bg-white border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Código de Carnet del Director(a)
                      </label>
                      <input
                        type="text"
                        placeholder="CVS-0000-AA"
                        maxLength={11}
                        value={formData.director_carnet}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw.trim() === '' || raw.trim().toUpperCase() === 'C' || raw.trim().toUpperCase() === 'CV') {
                            setFormData({ ...formData, director_carnet: '' });
                            return;
                          }
                          setFormData({ ...formData, director_carnet: formatCarnetMask(raw) });
                        }}
                        className="block w-full text-sm bg-white border-slate-300 rounded-xl border px-3 py-2 font-mono uppercase tracking-wider focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* BLOQUE AUTORIDADES: SUBDIRECTOR CON NOMBRE COMPLETO Y CARNET */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Subdirector(a) de Seccional
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Enlaza al subdirector(a) para registrar su nombre completo y código de carnet institucional.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Enlazar Usuario Subdirector (Opcional)
                      </label>
                      <select
                        value={formData.subdirector_id}
                        onChange={(e) => handleSelectSubdirectorUser(e.target.value)}
                        className="block w-full text-sm bg-white border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                      >
                        <option value="">Ninguno</option>
                        {directorsList.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.nombre_completo}
                            {d.carnet ? ` (${d.carnet})` : ''}
                            {d.email ? ` · ${d.email}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        O enlazar elemento (Socorrista)
                      </label>
                      <select
                        value={formData.subdirector_socorrista_id}
                        onChange={(e) => handleSelectSubdirectorSocorrista(e.target.value)}
                        className="block w-full text-sm bg-white border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                      >
                        <option value="">Seleccionar socorrista...</option>
                        {sortedSocorristasForForm.map((soc) => (
                          <option key={soc.id} value={String(soc.id)}>
                            {soc.nombre_completo}
                            {soc.carnet ? ` — ${soc.carnet}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nombre Completo del Subdirector(a)
                      </label>
                      <input
                        type="text"
                        placeholder="Nombres y apellidos completos"
                        value={formData.subdirector}
                        onChange={(e) => setFormData({ ...formData, subdirector: e.target.value })}
                        className="block w-full text-sm bg-white border-slate-300 rounded-xl border px-3 py-2 focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Código de Carnet del Subdirector(a)
                      </label>
                      <input
                        type="text"
                        placeholder="CVS-0000-AA"
                        maxLength={11}
                        value={formData.subdirector_carnet}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw.trim() === '' || raw.trim().toUpperCase() === 'C' || raw.trim().toUpperCase() === 'CV') {
                            setFormData({ ...formData, subdirector_carnet: '' });
                            return;
                          }
                          setFormData({ ...formData, subdirector_carnet: formatCarnetMask(raw) });
                        }}
                        className="block w-full text-sm bg-white border-slate-300 rounded-xl border px-3 py-2 font-mono uppercase tracking-wider focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* VISIBILIDAD EN EL SISTEMA */}
                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formData.oculta}
                    onChange={(e) => setFormData({ ...formData, oculta: e.target.checked })}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-primary"
                  />
                  <div>
                    <span className="block text-xs font-bold text-slate-900">
                      Ocultar esta seccional en el sistema
                    </span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">
                      No se mostrará en formularios, solicitudes, listados ni páginas públicas. Podrás volver a mostrarla o eliminarla desde aquí.
                    </span>
                  </div>
                </label>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-primary text-sm font-semibold text-white hover:bg-primary-hover cursor-pointer"
                  >
                    {editingId ? 'Actualizar Seccional' : 'Guardar Seccional'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMACIÓN PARA ELIMINAR SECCIONAL */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-rose-50/60">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Eliminar Seccional</h3>
                  <p className="text-xs text-slate-500">{deleteTarget.nombre}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {checkingDeps ? (
                <div className="flex items-center gap-3 py-4 text-sm text-slate-600">
                  <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
                  <span>Verificando registros asociados a esta seccional...</span>
                </div>
              ) : deleteDeps && deleteDeps.total > 0 ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                    <p className="font-bold">
                      Esta seccional tiene {deleteDeps.total} registro(s) vinculado(s):
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {deleteDeps.socorristas > 0 && <li>{deleteDeps.socorristas} socorrista(s)</li>}
                      {deleteDeps.vehiculos > 0 && <li>{deleteDeps.vehiculos} vehículo(s)</li>}
                      {deleteDeps.solicitudes_mantenimiento > 0 && (
                        <li>{deleteDeps.solicitudes_mantenimiento} solicitud(es) de mantenimiento</li>
                      )}
                      {deleteDeps.solicitudes_combustible > 0 && (
                        <li>{deleteDeps.solicitudes_combustible} solicitud(es) de combustible</li>
                      )}
                      {deleteDeps.solicitudes_carnet > 0 && (
                        <li>{deleteDeps.solicitudes_carnet} solicitud(es) de carnet</li>
                      )}
                    </ul>
                    <p className="pt-1">
                      <strong>Recomendación:</strong> Si solo deseas que deje de aparecer en el sistema sin alterar registros históricos, usa la opción <strong>Ocultar</strong>.
                    </p>
                  </div>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-rose-200 bg-rose-50/40 cursor-pointer text-xs text-rose-900">
                    <input
                      type="checkbox"
                      checked={confirmForceDelete}
                      onChange={(e) => setConfirmForceDelete(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span>
                      Entiendo que se desvincularán los registros asociados y deseo eliminar definitivamente la seccional <strong>{deleteTarget.nombre}</strong>.
                    </span>
                  </label>
                </div>
              ) : (
                <p className="text-sm text-slate-600 leading-relaxed">
                  No se detectaron registros asociados a <strong>{deleteTarget.nombre}</strong>. Esta acción eliminará la seccional permanentemente de la base de datos.
                </p>
              )}

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>

                {!Boolean(deleteTarget.oculta) && (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={async () => {
                      const target = deleteTarget;
                      setDeleteTarget(null);
                      await handleToggleOculta(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-semibold cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Ocultar en su lugar</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={
                    deleting ||
                    checkingDeps ||
                    Boolean(deleteDeps && deleteDeps.total > 0 && !confirmForceDelete)
                  }
                  onClick={() => handleConfirmDelete(Boolean(deleteDeps && deleteDeps.total > 0))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deleting ? 'Eliminando...' : 'Eliminar definitivamente'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {loading ? (
          <div className="col-span-full text-center py-10 text-slate-500 text-sm">
            Cargando seccionales...
          </div>
        ) : filteredSeccionales.length === 0 ? (
          <div className="col-span-full text-center py-10 text-slate-500 text-sm bg-white rounded-2xl border border-slate-200/80">
            No hay seccionales registradas con los filtros seleccionados.
          </div>
        ) : (
          filteredSeccionales.map((seccional) => {
            const isHidden = Boolean(seccional.oculta);
            const hasAddress = Boolean(String(seccional.direccion || '').trim());
            const mapsHref = buildGoogleMapsHref(
              seccional.google_maps_url,
              seccional.direccion,
              seccional.departamento,
              seccional.nombre
            );
            const wazeHref = buildWazeHref(
              seccional.waze_url,
              seccional.direccion,
              seccional.departamento
            );
            const addressMenuOpen = activeAddressMenuId === seccional.id;
            const addressCopyKey = `addr-${seccional.id}`;
            const addressCopied = copiedKey === addressCopyKey;
            const directorUser = directorsList.find((d) => d.id === seccional.director_id);
            const directorEmail = directorUser?.email;
            const resolvedDirectorCarnet = seccional.director_carnet || directorUser?.carnet || '';
            const subdirectorUser = directorsList.find((d) => d.id === seccional.subdirector_id);
            const resolvedSubdirectorCarnet = seccional.subdirector_carnet || subdirectorUser?.carnet || '';

            return (
              <div
                key={seccional.id}
                className={`bg-white rounded-2xl border flex flex-col justify-between overflow-hidden transition-opacity ${
                  isHidden
                    ? 'border-amber-300/90 bg-amber-50/20 opacity-90'
                    : 'border-slate-200/80'
                }`}
              >
                <div className="divide-y divide-slate-100">
                  {/* Cabecera */}
                  <div className="px-5 py-4 flex justify-between items-start gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-bold text-slate-900 truncate">
                          {seccional.nombre}
                        </h3>
                        {isHidden && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold uppercase tracking-wide shrink-0">
                            <EyeOff className="w-3 h-3" />
                            Oculta
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {seccional.zona} · {seccional.departamento || 'Sin departamento'}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        seccional.estado === 'Activa' ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {seccional.estado}
                    </span>
                  </div>

                  {/* Dirección y Mapas (interactivo cuando tiene dirección o enlaces) */}
                  <div className="px-5 py-3.5 space-y-2">
                    <p className="text-[11px] font-semibold text-slate-400">Dirección</p>
                    {hasAddress ? (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveAddressMenuId(addressMenuOpen ? null : seccional.id)
                          }
                          className="w-full text-left flex items-start gap-2 group cursor-pointer"
                          title="Toca para abrir en mapas o copiar dirección"
                        >
                          <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span className="text-sm text-slate-800 group-hover:text-emerald-800 underline decoration-slate-300 group-hover:decoration-emerald-400 underline-offset-2 leading-snug">
                            {seccional.direccion}
                          </span>
                        </button>

                        {addressMenuOpen && (
                          <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-xl bg-slate-50 border border-slate-200/80">
                            {mapsHref && (
                              <a
                                href={mapsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Google Maps</span>
                              </a>
                            )}
                            {wazeHref && (
                              <a
                                href={wazeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                <Navigation className="w-3 h-3" />
                                <span>Waze</span>
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                handleCopyText(addressCopyKey, seccional.direccion);
                                setActiveAddressMenuId(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {addressCopied ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-600" />
                                  <span className="text-emerald-700">Copiada</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copiar</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}

                        {!addressMenuOpen && (
                          <div className="flex items-center gap-3 pl-6 text-xs">
                            {mapsHref && (
                              <a
                                href={mapsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-600 hover:text-emerald-700 font-medium inline-flex items-center gap-1"
                              >
                                <span>Google Maps</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {wazeHref && (
                              <a
                                href={wazeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-600 hover:text-sky-700 font-medium inline-flex items-center gap-1"
                              >
                                <span>Waze</span>
                                <Navigation className="w-3 h-3" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopyText(addressCopyKey, seccional.direccion)}
                              className="text-slate-500 hover:text-slate-800 font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              {addressCopied ? (
                                <span className="text-emerald-700">Copiada</span>
                              ) : (
                                <span>Copiar</span>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-xs text-slate-400 italic">Sin dirección registrada</p>
                        {(mapsHref || wazeHref) && (
                          <div className="flex items-center gap-3 text-xs">
                            {mapsHref && (
                              <a
                                href={mapsHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-600 hover:text-emerald-700 font-medium inline-flex items-center gap-1"
                              >
                                <span>Google Maps</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {wazeHref && (
                              <a
                                href={wazeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-600 hover:text-sky-700 font-medium inline-flex items-center gap-1"
                              >
                                <span>Waze</span>
                                <Navigation className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Teléfonos con máscara internacional (+503 0000-0000) */}
                  <div className="px-5 py-3.5 space-y-2">
                    <p className="text-[11px] font-semibold text-slate-400">
                      Teléfonos (toca para llamar o copiar)
                    </p>
                    {seccional.telefono1 || seccional.telefono2 ? (
                      <div className="space-y-2">
                        {seccional.telefono1 &&
                          renderInteractivePhone(seccional.id, 'tel1', seccional.telefono1)}
                        {seccional.telefono2 &&
                          renderInteractivePhone(seccional.id, 'tel2', seccional.telefono2)}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 italic">Sin teléfono registrado</p>
                    )}
                  </div>

                  {/* Contacto y Autoridades */}
                  <div className="px-5 py-3.5 space-y-2 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-medium text-slate-700">Correo:</span>
                      {seccional.correo ? (
                        <a
                          href={`mailto:${seccional.correo}`}
                          className="text-emerald-700 hover:underline font-semibold truncate"
                        >
                          {seccional.correo}
                        </a>
                      ) : (
                        <span className="text-slate-400 italic">No asignado</span>
                      )}
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex items-start gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-slate-700">Director:</span>{' '}
                          <span className="text-slate-900 font-medium">
                            {seccional.director || 'No asignado'}
                          </span>
                          {resolvedDirectorCarnet && (
                            <span className="ml-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200/80 text-emerald-800 font-mono text-[10px] font-semibold align-middle">
                              <CreditCard className="w-2.5 h-2.5" />
                              {resolvedDirectorCarnet}
                            </span>
                          )}
                        </div>
                      </div>
                      {directorEmail && (
                        <div className="pl-5 text-[11px] text-slate-500 truncate">
                          Cuenta asignada: {directorEmail}
                        </div>
                      )}
                    </div>

                    {(seccional.subdirector || resolvedSubdirectorCarnet) && (
                      <div className="pl-5 space-y-0.5">
                        <div>
                          <span className="font-medium text-slate-700">Subdirector:</span>{' '}
                          <span className="text-slate-900 font-medium">
                            {seccional.subdirector || 'Asignado'}
                          </span>
                          {resolvedSubdirectorCarnet && (
                            <span className="ml-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-mono text-[10px] font-semibold align-middle">
                              <CreditCard className="w-2.5 h-2.5" />
                              {resolvedSubdirectorCarnet}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {canEdit && (
                  <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={togglingHiddenId === seccional.id}
                        onClick={() => handleToggleOculta(seccional)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          isHidden
                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'text-slate-600 hover:text-amber-800 hover:bg-amber-50'
                        }`}
                        title={
                          isHidden
                            ? 'Volver a mostrar esta seccional en el sistema'
                            : 'Ocultar esta seccional para que no se muestre en el sistema'
                        }
                      >
                        {isHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        <span>{isHidden ? 'Mostrar' : 'Ocultar'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openDeleteModal(seccional)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Eliminar seccional"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Eliminar</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleEdit(seccional)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                    >
                      <Edit className="h-3.5 w-3.5" />
                      <span>Editar</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {canImportExcel && (
        <SpreadsheetBulkImportModal
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          title="Importar / Actualizar Seccionales desde Excel o CSV"
          subtitle="Sube tu archivo, elige exactamente qué columnas actualizar y confirma desde la vista previa."
          entityLabelPlural="seccionales"
          templateFileBaseName="seccionales_cruz_verde"
          fields={seccionalImportFields}
          matchKeyField="nombre"
          existingRecords={seccionales}
          sampleRows={seccionalSampleRows}
          onApplyImport={handleApplySeccionalesImport}
        />
      )}
    </div>
  );
}
