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
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { logActivity } from '../lib/logger';
import { formatFechaHoraSV, formatFechaSV, getElSalvadorIsoTimestamp } from '../utils/dateUtils';
import { optimizeImageForUpload, getExtensionFromFile } from '../utils/imageOptimizer';
import {
  EDITABLE_PERFIL_FIELDS,
  EDITABLE_PERFIL_FIELD_LABELS,
  SolicitudCambioPerfil,
  normalizeFieldValue,
} from '../utils/socorristaPerfilCambios';

const TIPOS_SANGRE = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Desconocido'];
const CLASES_LICENCIA_VEHICULO = ['Particular', 'Liviana', 'Pesada', 'Pesada T', 'Juvenil'];
const ESTADOS_CIVILES = ['Soltero/a', 'Casado/a', 'Acompañado/a', 'Divorciado/a', 'Viudo/a'];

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

export default function MiPerfilSocorrista() {
  const { user, socorristaId, socorristaCarnet, userName } = useAuth();

  const [loading, setLoading] = useState(true);
  const [socorrista, setSocorrista] = useState<any>(null);
  const [cursos, setCursos] = useState<any[]>([]);
  const [meritos, setMeritos] = useState<any[]>([]);
  const [solicitudesCambio, setSolicitudesCambio] = useState<SolicitudCambioPerfil[]>([]);
  const [tableMissing, setTableMissing] = useState(false);

  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<Record<string, any>>({});
  const [tieneLicVehiculo, setTieneLicVehiculo] = useState(false);
  const [tieneLicMoto, setTieneLicMoto] = useState(false);
  const [comentario, setComentario] = useState('');

  const [newPhotoFile, setNewPhotoFile] = useState<File | null>(null);
  const [newPhotoPreview, setNewPhotoPreview] = useState<string | null>(null);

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
      initial[f.key] = row?.[f.key] ?? '';
    });
    setEditForm(initial);
    setTieneLicVehiculo(Boolean(row?.licencia_vehiculo_numero));
    setTieneLicMoto(Boolean(row?.licencia_moto_numero));
    setNewPhotoFile(null);
    setNewPhotoPreview(null);
    setComentario('');
  }, []);

  const loadProfileData = useCallback(async () => {
    if (!socorristaId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [socRes, cursosRes, cambiosRes] = await Promise.all([
        supabase
          .from('socorristas')
          .select('*, seccionales(id, nombre)')
          .eq('id', socorristaId)
          .single(),
        supabase
          .from('socorristas_cursos')
          .select('*, cursos(nombre)')
          .eq('socorrista_id', socorristaId),
        supabase
          .from('solicitudes_cambio_perfil')
          .select('*')
          .eq('socorrista_id', socorristaId)
          .order('fecha_solicitud', { ascending: false })
          .limit(20),
      ]);

      if (!socRes.error && socRes.data) {
        const secName = Array.isArray(socRes.data.seccionales)
          ? socRes.data.seccionales[0]?.nombre
          : socRes.data.seccionales?.nombre;
        const formatted = {
          ...socRes.data,
          seccional_nombre: secName || 'Sin seccional',
        };
        setSocorrista(formatted);
        populateEditForm(formatted);
      }

      if (!cursosRes.error && Array.isArray(cursosRes.data)) {
        setCursos(
          cursosRes.data.map((c: any) => ({
            ...c,
            curso_nombre: c.cursos?.nombre || 'Curso institucional',
          }))
        );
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
      try {
        const { data: meritosData } = await supabase
          .from('meritos')
          .select('*')
          .eq('activo', true)
          .order('fecha_otorgamiento', { ascending: false });
        if (Array.isArray(meritosData)) {
          setMeritos(
            meritosData.filter(
              (m: any) =>
                Array.isArray(m.socorristas_asignados) &&
                m.socorristas_asignados.some((a: any) => Number(a.socorrista_id) === Number(socorristaId))
            )
          );
        }
      } catch {
        setMeritos([]);
      }
    } catch (err) {
      console.error('Error cargando perfil del socorrista:', err);
    } finally {
      setLoading(false);
    }
  }, [socorristaId, populateEditForm]);

  useEffect(() => {
    loadProfileData();
  }, [loadProfileData]);

  const pendingRequest = useMemo(
    () => solicitudesCambio.find((s) => s.estado === 'pendiente') || null,
    [solicitudesCambio]
  );

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showNotice('Selecciona un archivo de imagen válido (JPG, PNG o WEBP).', 'error');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showNotice('La fotografía no debe superar los 8 MB.', 'error');
      return;
    }
    setNewPhotoFile(file);
    const previewUrl = URL.createObjectURL(file);
    setNewPhotoPreview(previewUrl);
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
        'Aún no se ha aplicado la Migración SQL 64 en Supabase para registrar cambios de perfil.',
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

      const candidateValues: Record<string, any> = {
        ...editForm,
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
        // Omitir campos opcionales que no existan en el registro si quedan vacíos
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

      setIsEditing(false);
      setNewPhotoFile(null);
      setNewPhotoPreview(null);
      setComentario('');
      showNotice(
        'Cambios enviados correctamente. Tu perfil se actualizará en cuanto un administrador los apruebe.',
        'success'
      );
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
      await loadProfileData();
    } catch (err: any) {
      showNotice(err?.message || 'No se pudo cancelar la solicitud.', 'error');
    } finally {
      setCancelingId(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-6 space-y-4">
        <div className="h-28 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
        <div className="h-44 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
        <div className="h-56 bg-white border border-slate-200/80 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (!socorristaId || !socorrista) {
    return (
      <div className="max-w-3xl mx-auto p-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
          <IdCard className="w-10 h-10 text-slate-400 mx-auto mb-3" />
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

  const initials = [socorrista.primer_nombre?.[0], socorrista.primer_apellido?.[0]]
    .filter(Boolean)
    .join('')
    .toUpperCase() || 'CV';

  const displayedPhoto = newPhotoPreview || socorrista.foto_url || null;

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Encabezado del Perfil */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              {displayedPhoto ? (
                <img
                  src={displayedPhoto}
                  alt={fullName}
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-2xl object-cover border border-slate-200 bg-slate-100"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-xl flex items-center justify-center">
                  {initials}
                </div>
              )}

              {isEditing && (
                <label
                  className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-xl bg-slate-900 hover:bg-black text-white flex items-center justify-center shadow-sm cursor-pointer transition-colors"
                  title="Cambiar fotografía (requiere aprobación)"
                >
                  <Camera className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoSelect}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">
                Expediente personal del socorrista
              </p>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 truncate">
                {fullName}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {socorrista.carnet || 'Sin carnet'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{socorrista.seccional_nombre}</span>
                <span aria-hidden="true">·</span>
                <span>{socorrista.cargo_institucional || 'Socorrista'}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-semibold ${
                    String(socorrista.estado || 'Activo').toLowerCase() === 'activo'
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }`}
                >
                  {socorrista.estado || 'Activo'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
            {!isEditing ? (
              <button
                type="button"
                disabled={Boolean(pendingRequest)}
                onClick={() => {
                  populateEditForm(socorrista);
                  setIsEditing(true);
                }}
                title={
                  pendingRequest
                    ? 'Tienes una solicitud de cambios pendiente de aprobación'
                    : 'Solicitar actualización de datos editables'
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Solicitar actualización</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  populateEditForm(socorrista);
                  setIsEditing(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancelar</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Aviso de resultado */}
      {notice && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs font-medium flex items-center justify-between gap-3 ${
            notice.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="opacity-60 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {tableMissing && (
        <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            El módulo de aprobación de cambios requiere ejecutar el script{' '}
            <strong className="font-mono">64_registro_socorristas_carnet_y_cambios_perfil.sql</strong> en Supabase.
          </span>
        </div>
      )}

      {/* Aviso de solicitud pendiente */}
      {pendingRequest && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Cambios pendientes de aprobación administrativa</span>
            </div>
            <p className="text-xs text-amber-900">
              Enviada el{' '}
              <span className="font-mono tabular-nums">
                {formatFechaHoraSV(pendingRequest.fecha_solicitud)}
              </span>{' '}
              · Campos solicitados:{' '}
              <strong>
                {(pendingRequest.campos_modificados || [])
                  .map((k) => EDITABLE_PERFIL_FIELD_LABELS[k] || k)
                  .join(', ')}
              </strong>
            </p>
          </div>
          <button
            type="button"
            disabled={cancelingId === pendingRequest.id}
            onClick={() => handleCancelPending(pendingRequest.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-300 text-xs font-semibold text-amber-900 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{cancelingId === pendingRequest.id ? 'Cancelando...' : 'Cancelar solicitud'}</span>
          </button>
        </div>
      )}

      {/* SECCIÓN 1: DATOS FIJOS INSTITUCIONALES (SOLO LECTURA) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-slate-400" />
            <h2 className="text-sm font-bold text-slate-900">Datos Fijos Institucionales</h2>
          </div>
          <span className="text-xs text-slate-400">
            Solo lectura · Modificables únicamente por administración
          </span>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-xs">
          <div>
            <p className="text-slate-400 font-medium">Nombre completo</p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">{fullName}</p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Número de Carnet</p>
            <p className="mt-0.5 text-sm font-mono font-semibold text-slate-900 tabular-nums">
              {socorrista.carnet || 'No asignado'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">DUI</p>
            <p className="mt-0.5 text-sm font-mono font-semibold text-slate-900 tabular-nums">
              {socorrista.dui || 'No registrado'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Fecha de nacimiento</p>
            <p className="mt-0.5 text-sm font-medium text-slate-800 tabular-nums">
              {socorrista.fecha_nacimiento ? formatFechaSV(socorrista.fecha_nacimiento) : 'No registrada'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Sexo</p>
            <p className="mt-0.5 text-sm font-medium text-slate-800">{socorrista.sexo || 'No registrado'}</p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Seccional asignada</p>
            <p className="mt-0.5 text-sm font-medium text-slate-800">{socorrista.seccional_nombre}</p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Cargo / Rango Institucional</p>
            <p className="mt-0.5 text-sm font-medium text-slate-800">
              {socorrista.cargo_institucional || 'Socorrista'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Cargo Administrativo / JDN</p>
            <p className="mt-0.5 text-sm font-medium text-slate-800">
              {[socorrista.cargo_jdn, socorrista.segundo_cargo_administrativo, socorrista.cargo_administrativo]
                .filter(Boolean)
                .join(' · ') || 'Ninguno'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Fecha de ingreso</p>
            <p className="mt-0.5 text-sm font-medium text-slate-800 tabular-nums">
              {socorrista.fecha_ingreso ? formatFechaSV(socorrista.fecha_ingreso) : 'No registrada'}
            </p>
          </div>
        </div>
      </section>

      {/* SECCIÓN 2: INFORMACIÓN EDITABLE (SUJETA A APROBACIÓN ADMIN) */}
      <form onSubmit={handleSubmitChanges} className="space-y-6">
        <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-emerald-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Información Personal, Licencias y Contacto
              </h2>
            </div>
            <span className="text-xs text-slate-400">
              {isEditing
                ? 'Editando propuesta · Todo cambio requiere aprobación del administrador'
                : 'Editable mediante solicitud de aprobación'}
            </span>
          </div>

          <div className="p-5 space-y-6">
            {/* Cambio de foto en modo edición */}
            {isEditing && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-slate-100">
                <div>
                  <p className="text-xs font-semibold text-slate-800">Fotografía de perfil</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Sube una foto nítida con fondo limpio. Se aplicará al expediente una vez aprobada.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0">
                    <Camera className="w-3.5 h-3.5" />
                    <span>{newPhotoFile ? 'Cambiar foto seleccionada' : 'Seleccionar nueva foto'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePhotoSelect}
                      className="hidden"
                    />
                  </label>
                  {newPhotoFile && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewPhotoFile(null);
                        setNewPhotoPreview(null);
                      }}
                      className="text-xs text-rose-600 hover:underline font-medium cursor-pointer"
                    >
                      Quitar
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Contacto básico */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-slate-500 font-medium mb-1">Teléfono</label>
                {isEditing ? (
                  <input
                    type="tel"
                    value={editForm.telefono || ''}
                    onChange={(e) => handleFieldChange('telefono', e.target.value)}
                    placeholder="0000-0000"
                    maxLength={9}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none tabular-nums"
                  />
                ) : (
                  <p className="text-sm font-mono font-medium text-slate-900 tabular-nums">
                    {socorrista.telefono || 'No registrado'}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-slate-500 font-medium mb-1">Correo electrónico</label>
                {isEditing ? (
                  <input
                    type="email"
                    value={editForm.email || ''}
                    onChange={(e) => handleFieldChange('email', e.target.value)}
                    placeholder="correo@ejemplo.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                  />
                ) : (
                  <p className="text-sm font-medium text-slate-900 break-all">
                    {socorrista.email || user?.email || 'No registrado'}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-slate-500 font-medium mb-1">Tipo de sangre</label>
                {isEditing ? (
                  <select
                    value={editForm.tipo_sangre || ''}
                    onChange={(e) => handleFieldChange('tipo_sangre', e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                  >
                    <option value="">Seleccionar...</option>
                    {TIPOS_SANGRE.map((ts) => (
                      <option key={ts} value={ts}>
                        {ts}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-sm font-semibold text-slate-900">
                    {socorrista.tipo_sangre || 'No registrado'}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-slate-500 font-medium mb-1">Dirección de residencia</label>
                {isEditing ? (
                  <input
                    type="text"
                    value={editForm.direccion || ''}
                    onChange={(e) => handleFieldChange('direccion', e.target.value)}
                    placeholder="Colonia, calle, municipio, departamento"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                  />
                ) : (
                  <p className="text-sm font-medium text-slate-900">
                    {socorrista.direccion || 'No registrada'}
                  </p>
                )}
              </div>
            </div>

            {/* Licencias de conducir */}
            <div className="pt-5 border-t border-slate-100 space-y-4">
              <div className="flex items-center gap-2">
                <Car className="w-4 h-4 text-slate-500" />
                <h3 className="text-xs font-bold text-slate-900">Licencias de Conducir</h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {/* Vehículo */}
                <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Licencia de Vehículo</span>
                    {isEditing && (
                      <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-600">
                        <input
                          type="checkbox"
                          checked={tieneLicVehiculo}
                          onChange={(e) => setTieneLicVehiculo(e.target.checked)}
                          className="rounded border-slate-300 text-primary focus:ring-primary"
                        />
                        <span>Posee licencia</span>
                      </label>
                    )}
                  </div>

                  {isEditing ? (
                    tieneLicVehiculo ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">Número</label>
                          <input
                            type="text"
                            value={editForm.licencia_vehiculo_numero || ''}
                            onChange={(e) => handleFieldChange('licencia_vehiculo_numero', e.target.value)}
                            placeholder="00000000-0"
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg outline-none tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">Clase</label>
                          <select
                            value={editForm.licencia_vehiculo_clase || ''}
                            onChange={(e) => handleFieldChange('licencia_vehiculo_clase', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none"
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
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none tabular-nums"
                          />
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">Sin licencia de vehículo registrada.</p>
                    )
                  ) : socorrista.licencia_vehiculo_numero ? (
                    <div className="space-y-1 text-slate-700">
                      <p className="font-mono font-semibold text-slate-900 tabular-nums">
                        {socorrista.licencia_vehiculo_numero}
                      </p>
                      <p>
                        Clase: <strong>{socorrista.licencia_vehiculo_clase || 'N/A'}</strong> · Vence:{' '}
                        <span className="font-mono tabular-nums">
                          {socorrista.licencia_vehiculo_vencimiento
                            ? formatFechaSV(socorrista.licencia_vehiculo_vencimiento)
                            : 'N/A'}
                        </span>
                      </p>
                    </div>
                  ) : (
                    <p className="text-slate-400">No registrada</p>
                  )}
                </div>

                {/* Motocicleta */}
                <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">Licencia de Motocicleta</span>
                    {isEditing && (
                      <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-600">
                        <input
                          type="checkbox"
                          checked={tieneLicMoto}
                          onChange={(e) => setTieneLicMoto(e.target.checked)}
                          className="rounded border-slate-300 text-primary focus:ring-primary"
                        />
                        <span>Posee licencia</span>
                      </label>
                    )}
                  </div>

                  {isEditing ? (
                    tieneLicMoto ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">Número</label>
                          <input
                            type="text"
                            value={editForm.licencia_moto_numero || ''}
                            onChange={(e) => handleFieldChange('licencia_moto_numero', e.target.value)}
                            placeholder="00000000-0"
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg outline-none tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">Vencimiento</label>
                          <input
                            type="date"
                            value={editForm.licencia_moto_vencimiento || ''}
                            onChange={(e) => handleFieldChange('licencia_moto_vencimiento', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg outline-none tabular-nums"
                          />
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">Sin licencia de motocicleta registrada.</p>
                    )
                  ) : socorrista.licencia_moto_numero ? (
                    <div className="space-y-1 text-slate-700">
                      <p className="font-mono font-semibold text-slate-900 tabular-nums">
                        {socorrista.licencia_moto_numero}
                      </p>
                      <p>
                        Vence:{' '}
                        <span className="font-mono tabular-nums">
                          {socorrista.licencia_moto_vencimiento
                            ? formatFechaSV(socorrista.licencia_moto_vencimiento)
                            : 'N/A'}
                        </span>
                      </p>
                    </div>
                  ) : (
                    <p className="text-slate-400">No registrada</p>
                  )}
                </div>
              </div>
            </div>

            {/* Contactos de Emergencia */}
            <div className="pt-5 border-t border-slate-100 space-y-4">
              <div className="flex items-center gap-2">
                <PhoneCall className="w-4 h-4 text-slate-500" />
                <h3 className="text-xs font-bold text-slate-900">Contactos de Emergencia</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block text-slate-500 font-medium mb-1">Contacto 1 · Nombre</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.contacto_emergencia_nombre || ''}
                      onChange={(e) => handleFieldChange('contacto_emergencia_nombre', e.target.value)}
                      placeholder="Nombre completo del familiar o contacto"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="text-sm font-medium text-slate-900">
                      {socorrista.contacto_emergencia_nombre || 'No registrado'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-500 font-medium mb-1">Contacto 1 · Teléfono</label>
                  {isEditing ? (
                    <input
                      type="tel"
                      value={editForm.contacto_emergencia_telefono || ''}
                      onChange={(e) => handleFieldChange('contacto_emergencia_telefono', e.target.value)}
                      placeholder="0000-0000"
                      maxLength={9}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl outline-none focus:border-primary tabular-nums"
                    />
                  ) : (
                    <p className="text-sm font-mono font-medium text-slate-900 tabular-nums">
                      {socorrista.contacto_emergencia_telefono || 'No registrado'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-500 font-medium mb-1">Contacto 2 · Nombre</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.contacto_emergencia_nombre_2 || ''}
                      onChange={(e) => handleFieldChange('contacto_emergencia_nombre_2', e.target.value)}
                      placeholder="Opcional"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="text-sm font-medium text-slate-900">
                      {socorrista.contacto_emergencia_nombre_2 || 'No registrado'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-500 font-medium mb-1">Contacto 2 · Teléfono</label>
                  {isEditing ? (
                    <input
                      type="tel"
                      value={editForm.contacto_emergencia_telefono_2 || ''}
                      onChange={(e) => handleFieldChange('contacto_emergencia_telefono_2', e.target.value)}
                      placeholder="0000-0000"
                      maxLength={9}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl outline-none focus:border-primary tabular-nums"
                    />
                  ) : (
                    <p className="text-sm font-mono font-medium text-slate-900 tabular-nums">
                      {socorrista.contacto_emergencia_telefono_2 || 'No registrado'}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Información Complementaria (Profesión, Salud, Tallas) */}
            <div className="pt-5 border-t border-slate-100 space-y-4">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-500" />
                <h3 className="text-xs font-bold text-slate-900">Datos Complementarios y Salud</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block text-slate-500 font-medium mb-1">Estado civil</label>
                  {isEditing ? (
                    <select
                      value={editForm.estado_civil || ''}
                      onChange={(e) => handleFieldChange('estado_civil', e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl outline-none focus:border-primary"
                    >
                      <option value="">Seleccionar...</option>
                      {ESTADOS_CIVILES.map((ec) => (
                        <option key={ec} value={ec}>
                          {ec}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-sm font-medium text-slate-900">{socorrista.estado_civil || 'No registrado'}</p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-500 font-medium mb-1">Profesión u oficio</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.profesion_oficio || ''}
                      onChange={(e) => handleFieldChange('profesion_oficio', e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="text-sm font-medium text-slate-900">
                      {socorrista.profesion_oficio || 'No registrado'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-500 font-medium mb-1">Lugar de trabajo / estudio</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.lugar_trabajo || ''}
                      onChange={(e) => handleFieldChange('lugar_trabajo', e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="text-sm font-medium text-slate-900">
                      {socorrista.lugar_trabajo || 'No registrado'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-500 font-medium mb-1">Nivel académico</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.nivel_academico || ''}
                      onChange={(e) => handleFieldChange('nivel_academico', e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="text-sm font-medium text-slate-900">
                      {socorrista.nivel_academico || 'No registrado'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-500 font-medium mb-1">Alergias</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.alergias || ''}
                      onChange={(e) => handleFieldChange('alergias', e.target.value)}
                      placeholder="Ninguna o especificar"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="text-sm font-medium text-slate-900">{socorrista.alergias || 'Ninguna registrada'}</p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-500 font-medium mb-1">Enfermedades crónicas</label>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editForm.enfermedades_cronicas || ''}
                      onChange={(e) => handleFieldChange('enfermedades_cronicas', e.target.value)}
                      placeholder="Ninguna o especificar"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-primary"
                    />
                  ) : (
                    <p className="text-sm font-medium text-slate-900">
                      {socorrista.enfermedades_cronicas || 'Ninguna registrada'}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {isEditing && (
              <div className="pt-5 border-t border-slate-100 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Comentario para el administrador <span className="text-slate-400 font-normal">(Opcional)</span>
                  </label>
                  <input
                    type="text"
                    value={comentario}
                    onChange={(e) => setComentario(e.target.value)}
                    placeholder="Ej. Actualicé mi número telefónico y vencimiento de licencia"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-primary"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      populateEditForm(socorrista);
                      setIsEditing(false);
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-primary hover:bg-emerald-800 text-white text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{submitting ? 'Enviando cambios...' : 'Enviar cambios para aprobación'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </form>

      {/* SECCIÓN 3: CURSOS Y MÉRITOS (SOLO LECTURA) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-bold text-slate-900">Mis Cursos y Capacitaciones</h2>
            </div>
            <span className="text-xs text-slate-400 tabular-nums">{cursos.length}</span>
          </div>
          <div className="p-5">
            {cursos.length === 0 ? (
              <p className="text-xs text-slate-400">No hay cursos registrados en tu expediente.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {cursos.map((c) => (
                  <li key={c.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{c.curso_nombre}</span>
                    <span className="text-slate-400 font-mono tabular-nums shrink-0">
                      {c.fecha_aprobacion ? formatFechaSV(c.fecha_aprobacion) : c.estado || 'Aprobado'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-bold text-slate-900">Méritos y Reconocimientos</h2>
            </div>
            <span className="text-xs text-slate-400 tabular-nums">{meritos.length}</span>
          </div>
          <div className="p-5">
            {meritos.length === 0 ? (
              <p className="text-xs text-slate-400">Aún no tienes reconocimientos registrados.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {meritos.map((m) => (
                  <li key={m.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 truncate">{m.titulo}</p>
                      {m.categoria && <p className="text-slate-400">{m.categoria}</p>}
                    </div>
                    <span className="text-slate-400 font-mono tabular-nums shrink-0">
                      {m.fecha_otorgamiento ? formatFechaSV(m.fecha_otorgamiento) : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* SECCIÓN 4: HISTORIAL DE SOLICITUDES DE CAMBIO DE PERFIL */}
      <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Historial de Actualizaciones Solicitadas</h2>
          <span className="text-xs text-slate-400 tabular-nums">{solicitudesCambio.length} registros</span>
        </div>
        <div className="divide-y divide-slate-100">
          {solicitudesCambio.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-slate-400">
              No has enviado solicitudes de actualización de perfil todavía.
            </div>
          ) : (
            solicitudesCambio.map((sol) => (
              <div key={sol.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {sol.estado === 'aprobado' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : sol.estado === 'rechazado' ? (
                      <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    )}
                    <span
                      className={`font-semibold capitalize ${
                        sol.estado === 'aprobado'
                          ? 'text-emerald-700'
                          : sol.estado === 'rechazado'
                          ? 'text-rose-700'
                          : sol.estado === 'cancelado'
                          ? 'text-slate-500'
                          : 'text-amber-700'
                      }`}
                    >
                      {sol.estado}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-slate-700">
                      {(sol.campos_modificados || [])
                        .map((k) => EDITABLE_PERFIL_FIELD_LABELS[k] || k)
                        .join(', ')}
                    </span>
                  </div>
                  {sol.motivo_rechazo && (
                    <p className="text-rose-700 pl-5">Observación: {sol.motivo_rechazo}</p>
                  )}
                  {sol.revisado_por_nombre && (
                    <p className="text-slate-400 pl-5">
                      Revisado por {sol.revisado_por_nombre}
                      {sol.fecha_revision ? ` · ${formatFechaHoraSV(sol.fecha_revision)}` : ''}
                    </p>
                  )}
                </div>
                <span className="text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                  {formatFechaHoraSV(sol.fecha_solicitud)}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
