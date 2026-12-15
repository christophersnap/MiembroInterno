import React, { useState, useMemo, useEffect } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  AlertTriangle,
  AlertCircle,
  ArrowRight,
  UserCheck,
  X,
  ZoomIn,
  Crop,
  ImagePlus,
  ScanFace,
  Camera,
  Check,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { logActivity } from '../../lib/logger';
import { formatFechaHoraSV } from '../../utils/dateUtils';
import {
  EDITABLE_PERFIL_FIELD_LABELS,
  SolicitudCambioPerfil,
  formatPerfilFieldDisplay,
  getCampoDecisionEstado,
} from '../../utils/socorristaPerfilCambios';
import SmartStorageImage from '../common/SmartStorageImage';
import CarnetPhotoCaptureModal, { CarnetPhotoReadyMeta } from '../common/CarnetPhotoCaptureModal';
import { uploadCarnetPhotoWithFallback } from '../../utils/solicitudesCarnet';
import {
  analyzeCarnetPhoto,
  loadImageSafelyAsDataUrl,
  CarnetPhotoAnalysis,
} from '../../utils/carnetPhotoAnalyzer';

interface CambiosPerfilTabProps {
  cambios: SolicitudCambioPerfil[];
  tableMissing: boolean;
  onRefresh: () => void;
  onNotify: (text: string, type?: 'success' | 'error') => void;
}

interface EditedPhotoDraft {
  file: File;
  previewUrl: string;
  meta?: CarnetPhotoReadyMeta | null;
}

interface RejectModalState {
  item: SolicitudCambioPerfil;
  fields: string[] | null; // null = todos los campos pendientes
}

interface PhotoModalState {
  item: SolicitudCambioPerfil;
  mode: 'crop' | 'new';
}

export default function CambiosPerfilTab({
  cambios,
  tableMissing,
  onRefresh,
  onNotify,
}: CambiosPerfilTabProps) {
  const [filterEstado, setFilterEstado] = useState<
    'pendiente' | 'aprobado' | 'parcial' | 'rechazado' | 'todas'
  >('pendiente');
  const [search, setSearch] = useState('');
  const [processingKey, setProcessingKey] = useState<string | null>(null);
  const [rejectState, setRejectState] = useState<RejectModalState | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Herramientas de fotografía tipo Carnet Oficial
  const [editedPhotos, setEditedPhotos] = useState<Record<string, EditedPhotoDraft>>({});
  const [photoAnalyses, setPhotoAnalyses] = useState<Record<string, CarnetPhotoAnalysis | null>>({});
  const [analyzingPhotoIds, setAnalyzingPhotoIds] = useState<Record<string, boolean>>({});
  const [photoReviewItem, setPhotoReviewItem] = useState<SolicitudCambioPerfil | null>(null);
  const [photoCaptureModal, setPhotoCaptureModal] = useState<PhotoModalState | null>(null);
  const [zoomPhotoInfo, setZoomPhotoInfo] = useState<{
    src: string | null;
    fallbackSrc?: string | null;
    nombre: string;
    carnet: string;
    label?: string;
  } | null>(null);

  const counts = useMemo(
    () => ({
      pendiente: cambios.filter((c) => c.estado === 'pendiente').length,
      aprobado: cambios.filter((c) => c.estado === 'aprobado').length,
      parcial: cambios.filter((c) => c.estado === 'parcial').length,
      rechazado: cambios.filter((c) => c.estado === 'rechazado').length,
      todas: cambios.length,
    }),
    [cambios]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cambios.filter((item) => {
      if (filterEstado !== 'todas' && item.estado !== filterEstado) return false;
      if (!q) return true;
      return (
        String(item.socorrista_nombre || '').toLowerCase().includes(q) ||
        String(item.carnet || '').toLowerCase().includes(q) ||
        String(item.seccional_nombre || '').toLowerCase().includes(q)
      );
    });
  }, [cambios, filterEstado, search]);

  // Ejecutar análisis automático local sobre la foto propuesta abierta en el modal de revisión
  const runPhotoAnalysis = async (itemId: string, src?: string | null, fallbackSrc?: string | null) => {
    if (!src && !fallbackSrc) return;
    setAnalyzingPhotoIds((prev) => ({ ...prev, [itemId]: true }));
    try {
      const safeUrl = await loadImageSafelyAsDataUrl(src, fallbackSrc);
      const res = safeUrl ? await analyzeCarnetPhoto(safeUrl) : null;
      setPhotoAnalyses((prev) => ({ ...prev, [itemId]: res }));
    } catch {
      setPhotoAnalyses((prev) => ({ ...prev, [itemId]: null }));
    } finally {
      setAnalyzingPhotoIds((prev) => ({ ...prev, [itemId]: false }));
    }
  };

  useEffect(() => {
    if (!photoReviewItem) return;
    const draft = editedPhotos[photoReviewItem.id];
    if (draft?.meta?.analysis) {
      setPhotoAnalyses((prev) => ({ ...prev, [photoReviewItem.id]: draft.meta!.analysis! }));
      return;
    }
    const targetSrc = draft?.previewUrl || photoReviewItem.foto_propuesta_url;
    if (targetSrc && photoAnalyses[photoReviewItem.id] === undefined) {
      runPhotoAnalysis(photoReviewItem.id, targetSrc, photoReviewItem.foto_anterior_url);
    }
  }, [photoReviewItem?.id, editedPhotos]);

  const getPendingFieldsForItem = (item: SolicitudCambioPerfil): string[] => {
    const allFields = Array.from(
      new Set([
        ...(item.campos_modificados || []),
        ...(item.foto_propuesta_url ? ['foto_url'] : []),
      ])
    );
    return allFields.filter((f) => getCampoDecisionEstado(item, f) === 'pendiente');
  };

  const isMissingPartialRpcError = (err: any): boolean => {
    const msg = String(err?.message || '').toLowerCase();
    return (
      err?.code === '42883' ||
      err?.code === 'PGRST202' ||
      msg.includes('could not find the function') ||
      msg.includes('does not exist')
    );
  };

  const handleApproveFields = async (
    item: SolicitudCambioPerfil,
    fields: string[] | null // null = todos los campos pendientes
  ) => {
    const pendingFields = getPendingFieldsForItem(item);
    const targetFields = fields ?? pendingFields;
    if (targetFields.length === 0) {
      onNotify('No hay campos pendientes por aprobar en esta solicitud.', 'error');
      return;
    }

    const busyId = fields && fields.length === 1 ? `${item.id}:${fields[0]}` : `${item.id}:all`;
    setProcessingKey(busyId);

    try {
      // Si se va a aprobar la foto y el administrador la recortó/editó/reemplazó, subir la versión editada
      let fotoUrlOverride: string | null = null;
      const includesPhoto = targetFields.includes('foto_url');
      const editedDraft = editedPhotos[item.id];
      if (includesPhoto && editedDraft?.file) {
        fotoUrlOverride = await uploadCarnetPhotoWithFallback(
          editedDraft.file,
          `perfil_carnet_${item.carnet || item.socorrista_id}`
        );
      }

      const { data, error } = await supabase.rpc('resolver_campos_cambio_perfil_socorrista', {
        p_solicitud_id: item.id,
        p_accion: 'aprobar',
        p_campos: fields, // null aprueba todos los pendientes
        p_motivo: null,
        p_foto_url_override: fotoUrlOverride,
      });

      if (error) {
        if (isMissingPartialRpcError(error)) {
          // Respaldo para instalaciones antes de Migración 76 (solo cuando se aprueba la solicitud completa)
          if (fields === null) {
            if (fotoUrlOverride) {
              await supabase
                .from('solicitudes_cambio_perfil')
                .update({
                  foto_propuesta_url: fotoUrlOverride,
                  datos_propuestos: { ...(item.datos_propuestos || {}), foto_url: fotoUrlOverride },
                })
                .eq('id', item.id);
            }
            const { data: legacyData, error: legacyErr } = await supabase.rpc(
              'aprobar_cambio_perfil_socorrista',
              {
                p_solicitud_id: item.id,
                p_accion: 'aprobar',
                p_motivo: null,
              }
            );
            if (legacyErr) throw legacyErr;
            if (legacyData && legacyData.ok === false) {
              throw new Error(legacyData.error || 'No se pudieron aplicar los cambios.');
            }
          } else {
            throw new Error(
              'La aprobación por campo individual requiere ejecutar la migración SQL 76_cambios_perfil_parcial_cargos_y_carnet.sql en Supabase.'
            );
          }
        } else {
          throw error;
        }
      } else if (data && data.ok === false) {
        throw new Error(data.error || 'No se pudieron aplicar los cambios.');
      }

      await logActivity(
        fields && fields.length === 1
          ? `Aprobó campo individual (${EDITABLE_PERFIL_FIELD_LABELS[fields[0]] || fields[0]}) de perfil`
          : 'Aprobó cambios de perfil de socorrista',
        'Socorristas',
        String(item.socorrista_id),
        {
          carnet: item.carnet,
          nombre: item.socorrista_nombre,
          campos: targetFields,
          foto_editada_admin: Boolean(fotoUrlOverride),
        }
      );

      if (includesPhoto) {
        setEditedPhotos((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
        if (photoReviewItem?.id === item.id) {
          setPhotoReviewItem(null);
        }
      }

      const labelMsg =
        fields && fields.length === 1
          ? `Campo "${EDITABLE_PERFIL_FIELD_LABELS[fields[0]] || fields[0]}" aprobado y aplicado al expediente de ${
              item.socorrista_nombre || item.carnet
            }.`
          : `Cambios aprobados y aplicados al expediente de ${item.socorrista_nombre || item.carnet}.`;

      onNotify(labelMsg, 'success');
      window.dispatchEvent(new Event('solicitudes_updated'));
      onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Error al aprobar cambios de perfil.', 'error');
    } finally {
      setProcessingKey(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectState) return;
    const { item, fields } = rejectState;
    const motivo = rejectReason.trim() || 'Solicitud rechazada por administración.';
    const busyId = fields && fields.length === 1 ? `${item.id}:${fields[0]}` : `${item.id}:all`;
    setProcessingKey(busyId);

    try {
      const { data, error } = await supabase.rpc('resolver_campos_cambio_perfil_socorrista', {
        p_solicitud_id: item.id,
        p_accion: 'rechazar',
        p_campos: fields,
        p_motivo: motivo,
        p_foto_url_override: null,
      });

      if (error) {
        if (isMissingPartialRpcError(error)) {
          if (fields === null) {
            const { data: legacyData, error: legacyErr } = await supabase.rpc(
              'aprobar_cambio_perfil_socorrista',
              {
                p_solicitud_id: item.id,
                p_accion: 'rechazar',
                p_motivo: motivo,
              }
            );
            if (legacyErr) throw legacyErr;
            if (legacyData && legacyData.ok === false) {
              throw new Error(legacyData.error || 'No se pudo rechazar la solicitud.');
            }
          } else {
            throw new Error(
              'El rechazo por campo individual requiere ejecutar la migración SQL 76_cambios_perfil_parcial_cargos_y_carnet.sql en Supabase.'
            );
          }
        } else {
          throw error;
        }
      } else if (data && data.ok === false) {
        throw new Error(data.error || 'No se pudo rechazar la solicitud.');
      }

      await logActivity(
        fields && fields.length === 1
          ? `Rechazó campo individual (${EDITABLE_PERFIL_FIELD_LABELS[fields[0]] || fields[0]}) de perfil`
          : 'Rechazó cambios de perfil de socorrista',
        'Socorristas',
        String(item.socorrista_id),
        {
          carnet: item.carnet,
          campos: fields || getPendingFieldsForItem(item),
          motivo,
        }
      );

      setRejectState(null);
      setRejectReason('');
      if (fields?.includes('foto_url') && photoReviewItem?.id === item.id) {
        setPhotoReviewItem(null);
      }
      onNotify(
        fields && fields.length === 1
          ? `Campo "${EDITABLE_PERFIL_FIELD_LABELS[fields[0]] || fields[0]}" rechazado.`
          : 'Solicitud de cambio rechazada correctamente.',
        'success'
      );
      window.dispatchEvent(new Event('solicitudes_updated'));
      onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Error al rechazar la solicitud.', 'error');
    } finally {
      setProcessingKey(null);
    }
  };

  const handlePhotoEditedReady = (
    file: File,
    previewUrl: string,
    meta?: CarnetPhotoReadyMeta
  ) => {
    if (!photoCaptureModal) return;
    const itemId = photoCaptureModal.item.id;
    setEditedPhotos((prev) => ({
      ...prev,
      [itemId]: { file, previewUrl, meta: meta || null },
    }));
    if (meta?.analysis) {
      setPhotoAnalyses((prev) => ({ ...prev, [itemId]: meta.analysis! }));
    } else {
      runPhotoAnalysis(itemId, previewUrl, photoCaptureModal.item.foto_anterior_url);
    }
    setPhotoCaptureModal(null);
    onNotify(
      'Fotografía ajustada localmente. Confirma la aprobación para aplicarla al perfil y carnet.',
      'success'
    );
  };

  return (
    <div className="space-y-4">
      {tableMissing && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3 text-xs text-amber-950">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Migración SQL 64/76 pendiente en Supabase</p>
            <p className="mt-0.5 text-amber-900">
              Ejecuta <strong className="font-mono">64_registro_socorristas_carnet_y_cambios_perfil.sql</strong> y{' '}
              <strong className="font-mono">76_cambios_perfil_parcial_cargos_y_carnet.sql</strong> en el SQL Editor de Supabase para habilitar las solicitudes y aprobaciones por campo.
            </p>
          </div>
        </div>
      )}

      {/* Barra de filtros y búsqueda */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
          {(
            [
              { id: 'pendiente', label: `Pendientes (${counts.pendiente})` },
              { id: 'aprobado', label: `Aprobados (${counts.aprobado})` },
              { id: 'parcial', label: `Parciales (${counts.parcial})` },
              { id: 'rechazado', label: `Rechazados (${counts.rechazado})` },
              { id: 'todas', label: `Todas (${counts.todas})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterEstado(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                filterEstado === tab.id
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, carnet..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-100/80 border border-transparent focus:bg-white focus:border-slate-300 rounded-xl outline-none"
          />
        </div>
      </div>

      {/* Lista de solicitudes */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 py-14 px-6 text-center">
          <UserCheck className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
          <p className="text-sm font-semibold text-slate-700">
            {filterEstado === 'pendiente'
              ? 'No hay cambios de perfil pendientes de revisión'
              : 'No se encontraron solicitudes en esta categoría'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Cuando un socorrista solicite actualizar su fotografía, cargo institucional, especialidades, teléfono, licencia o datos editables aparecerá aquí para aprobación general o por campo individual.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const fieldsToCompare = (item.campos_modificados || []).filter((k) => k !== 'foto_url');
            const hasPhotoChange = Boolean(item.foto_propuesta_url);
            const pendingFields = getPendingFieldsForItem(item);
            const totalFieldsCount = fieldsToCompare.length + (hasPhotoChange ? 1 : 0);
            const resolvedCount = Math.max(0, totalFieldsCount - pendingFields.length);
            const isAnyBusy = Boolean(processingKey && processingKey.startsWith(`${item.id}:`));
            const isAllBusy = processingKey === `${item.id}:all`;

            const fotoDecision = getCampoDecisionEstado(item, 'foto_url');
            const fotoMotivo = item.decisiones_campos?.foto_url?.motivo;
            const editedDraft = editedPhotos[item.id];
            const displayedProposedPhoto = editedDraft?.previewUrl || item.foto_propuesta_url || null;
            const itemAnalysis = photoAnalyses[item.id] ?? null;
            const isAnalyzingThis = Boolean(analyzingPhotoIds[item.id]);

            return (
              <article
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden"
              >
                {/* Encabezado */}
                <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h3 className="text-sm font-bold text-slate-900 truncate">
                        {item.socorrista_nombre || 'Socorrista'}
                      </h3>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
                        {item.carnet || `ID #${item.socorrista_id}`}
                      </span>
                      {item.seccional_nombre && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-xs text-slate-500">{item.seccional_nombre}</span>
                        </>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                      Solicitado el {formatFechaHoraSV(item.fecha_solicitud)}
                      {item.estado === 'pendiente' && resolvedCount > 0
                        ? ` · ${resolvedCount}/${totalFieldsCount} campos revisados`
                        : ''}
                      {item.revisado_por_nombre
                        ? ` · Revisado por ${item.revisado_por_nombre}${
                            item.fecha_revision ? ` (${formatFechaHoraSV(item.fecha_revision)})` : ''
                          }`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {item.estado === 'pendiente' ? (
                      <>
                        <button
                          type="button"
                          disabled={isAnyBusy}
                          onClick={() => handleApproveFields(item, null)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {isAllBusy
                              ? 'Aplicando...'
                              : resolvedCount > 0
                              ? `Aprobar restantes (${pendingFields.length})`
                              : 'Aprobar todo'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={isAnyBusy}
                          onClick={() => {
                            setRejectState({ item, fields: null });
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{resolvedCount > 0 ? 'Rechazar restantes' : 'Rechazar todo'}</span>
                        </button>
                      </>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                          item.estado === 'aprobado'
                            ? 'text-emerald-700'
                            : item.estado === 'parcial'
                            ? 'text-sky-700'
                            : item.estado === 'rechazado'
                            ? 'text-rose-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {item.estado === 'aprobado' || item.estado === 'parcial' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : item.estado === 'rechazado' ? (
                          <XCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {item.estado === 'parcial'
                            ? 'Aprobación parcial'
                            : item.estado.charAt(0).toUpperCase() + item.estado.slice(1)}
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Detalle comparativo Antes -> Después */}
                <div className="p-5 space-y-4">
                  {item.comentario_socorrista && (
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/70 rounded-xl px-3.5 py-2.5">
                      <span className="font-semibold text-slate-800">Nota del socorrista:</span>{' '}
                      {item.comentario_socorrista}
                    </p>
                  )}

                  {item.motivo_rechazo && (item.estado === 'rechazado' || item.estado === 'parcial') && (
                    <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
                      <span className="font-semibold">Motivo de rechazo:</span> {item.motivo_rechazo}
                    </p>
                  )}

                  {/* Bloque de fotografía propuesta con herramientas completas de Carnet Oficial */}
                  {hasPhotoChange && (
                    <div className="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-4 space-y-3">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-4">
                          <div className="text-center">
                            <p className="text-[11px] font-medium text-slate-400 mb-1.5">Foto actual</p>
                            {item.foto_anterior_url ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setZoomPhotoInfo({
                                    src: item.foto_anterior_url || null,
                                    nombre: item.socorrista_nombre || 'Socorrista',
                                    carnet: item.carnet || '',
                                    label: 'Fotografía actual en perfil',
                                  })
                                }
                                className="group relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 bg-white cursor-zoom-in block"
                                title="Clic para ampliar"
                              >
                                <SmartStorageImage
                                  src={item.foto_anterior_url}
                                  alt="Foto actual"
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute bottom-1 right-1 p-1 rounded-md bg-slate-900/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                  <ZoomIn className="w-3 h-3" />
                                </span>
                              </button>
                            ) : (
                              <div className="w-20 h-20 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[11px] text-slate-400">
                                Sin foto
                              </div>
                            )}
                          </div>

                          <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />

                          <div className="text-center">
                            <p className="text-[11px] font-semibold text-emerald-700 mb-1.5">
                              {editedDraft ? 'Foto ajustada' : 'Foto propuesta'}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setZoomPhotoInfo({
                                  src: displayedProposedPhoto,
                                  fallbackSrc: item.foto_propuesta_url,
                                  nombre: item.socorrista_nombre || 'Socorrista',
                                  carnet: item.carnet || '',
                                  label: editedDraft
                                    ? 'Fotografía ajustada para perfil y carnet'
                                    : 'Fotografía propuesta para perfil y carnet',
                                })
                              }
                              className="group relative w-20 h-20 rounded-xl overflow-hidden border-2 border-emerald-500 bg-white shadow-2xs cursor-zoom-in block"
                              title="Clic para ampliar en tamaño completo"
                            >
                              <SmartStorageImage
                                src={displayedProposedPhoto}
                                fallbackSrc={item.foto_propuesta_url}
                                alt="Foto propuesta"
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute bottom-1 right-1 p-1 rounded-md bg-slate-900/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                <ZoomIn className="w-3 h-3" />
                              </span>
                            </button>
                          </div>

                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-800">
                                Fotografía de Perfil y Carnet
                              </span>
                              {fotoDecision === 'aprobado' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Aprobada
                                </span>
                              )}
                              {fotoDecision === 'rechazado' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                                  <XCircle className="w-3 h-3" />
                                  Rechazada
                                </span>
                              )}
                              {editedDraft && fotoDecision === 'pendiente' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800">
                                  Editada lista para aplicar
                                </span>
                              )}
                            </div>

                            {/* Herramientas idénticas a Solicitud de Carnet */}
                            {item.estado === 'pendiente' && fotoDecision === 'pendiente' && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPhotoCaptureModal({ item, mode: 'crop' })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-black text-white text-[11px] font-semibold cursor-pointer transition-colors"
                                >
                                  <Crop className="w-3 h-3" />
                                  <span>Recortar / Fondo</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPhotoCaptureModal({ item, mode: 'new' })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-semibold cursor-pointer transition-colors"
                                >
                                  <ImagePlus className="w-3 h-3 text-emerald-700" />
                                  <span>Subir / Tomar Nueva</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isAnalyzingThis}
                                  onClick={() =>
                                    runPhotoAnalysis(
                                      item.id,
                                      displayedProposedPhoto,
                                      item.foto_anterior_url
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-50"
                                >
                                  <ScanFace className="w-3 h-3" />
                                  <span>{isAnalyzingThis ? 'Analizando...' : 'Analizar'}</span>
                                </button>
                                {editedDraft && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditedPhotos((prev) => {
                                        const next = { ...prev };
                                        delete next[item.id];
                                        return next;
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Original</span>
                                  </button>
                                )}
                              </div>
                            )}

                            {fotoMotivo && fotoDecision === 'rechazado' && (
                              <p className="text-[11px] text-rose-700">
                                Motivo: {fotoMotivo}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Acciones individuales para aprobar/rechazar SOLO la foto */}
                        {item.estado === 'pendiente' && fotoDecision === 'pendiente' && (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={isAnyBusy}
                              onClick={() => setPhotoReviewItem(item)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Revisar y aprobar foto</span>
                            </button>
                            <button
                              type="button"
                              disabled={isAnyBusy}
                              onClick={() => {
                                setRejectState({ item, fields: ['foto_url'] });
                                setRejectReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Rechazar foto</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Resultado del análisis local inline cuando el admin lo ejecuta */}
                      {itemAnalysis && (
                        <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                              <ScanFace className="w-3.5 h-3.5 text-emerald-700" />
                              Análisis automático de fotografía (Carnet)
                            </span>
                            <span
                              className={`text-xs font-bold tabular-nums ${
                                itemAnalysis.status === 'aceptable'
                                  ? 'text-emerald-700'
                                  : itemAnalysis.status === 'observaciones'
                                  ? 'text-amber-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {itemAnalysis.status === 'aceptable'
                                ? 'Aceptable'
                                : itemAnalysis.status === 'observaciones'
                                ? 'Con observaciones'
                                : 'No recomendable'}{' '}
                              · {itemAnalysis.score}%
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600">{itemAnalysis.summary}</p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 pt-1">
                            {itemAnalysis.checks.map((chk) => (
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
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tabla de campos con aprobación/rechazo INDIVIDUAL por fila */}
                  {fieldsToCompare.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-slate-100 text-xs">
                        <thead>
                          <tr className="text-[11px] font-semibold text-slate-400">
                            <th className="py-2 pr-4 text-left">Campo</th>
                            <th className="py-2 px-4 text-left">Valor actual</th>
                            <th className="py-2 px-4 text-left text-emerald-700">Valor propuesto</th>
                            <th className="py-2 pl-4 text-right">Acción / Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {fieldsToCompare.map((fieldKey) => {
                            const prevDisplay = formatPerfilFieldDisplay(
                              fieldKey,
                              item.datos_anteriores?.[fieldKey]
                            );
                            const nextDisplay = formatPerfilFieldDisplay(
                              fieldKey,
                              item.datos_propuestos?.[fieldKey]
                            );
                            const decision = getCampoDecisionEstado(item, fieldKey);
                            const fieldMotivo = item.decisiones_campos?.[fieldKey]?.motivo;
                            const isThisFieldBusy = processingKey === `${item.id}:${fieldKey}`;

                            return (
                              <tr key={fieldKey} className="align-top">
                                <td className="py-2.5 pr-4 font-semibold text-slate-700 whitespace-nowrap">
                                  {EDITABLE_PERFIL_FIELD_LABELS[fieldKey] || fieldKey}
                                </td>
                                <td className="py-2.5 px-4 text-slate-500">
                                  {prevDisplay ? (
                                    prevDisplay
                                  ) : (
                                    <span className="italic text-slate-300">Vacío</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-4 font-semibold text-slate-900">
                                  <div>
                                    {nextDisplay ? (
                                      nextDisplay
                                    ) : (
                                      <span className="italic text-slate-400">Eliminar valor</span>
                                    )}
                                  </div>
                                  {fieldMotivo && decision === 'rechazado' && (
                                    <p className="mt-0.5 text-[11px] font-normal text-rose-700">
                                      Motivo: {fieldMotivo}
                                    </p>
                                  )}
                                </td>
                                <td className="py-2.5 pl-4 text-right whitespace-nowrap">
                                  {item.estado === 'pendiente' && decision === 'pendiente' ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isAnyBusy}
                                        onClick={() => handleApproveFields(item, [fieldKey])}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white border border-emerald-200 text-[11px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                                        title={`Aprobar solo ${EDITABLE_PERFIL_FIELD_LABELS[fieldKey] || fieldKey}`}
                                      >
                                        <Check className="w-3 h-3" />
                                        <span>{isThisFieldBusy ? '...' : 'Aprobar'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isAnyBusy}
                                        onClick={() => {
                                          setRejectState({ item, fields: [fieldKey] });
                                          setRejectReason('');
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 hover:border-rose-200 text-[11px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                                        title={`Rechazar solo ${EDITABLE_PERFIL_FIELD_LABELS[fieldKey] || fieldKey}`}
                                      >
                                        <X className="w-3 h-3" />
                                        <span>Rechazar</span>
                                      </button>
                                    </div>
                                  ) : decision === 'aprobado' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                                      <CheckCircle2 className="w-3 h-3" />
                                      Aprobado
                                    </span>
                                  ) : decision === 'rechazado' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800">
                                      <XCircle className="w-3 h-3" />
                                      Rechazado
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-slate-400">Pendiente</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL DE REVISIÓN Y APROBACIÓN DE FOTOGRAFÍA (MISMO KIT QUE CARNET)   */}
      {/* ===================================================================== */}
      {photoReviewItem && (() => {
        const draft = editedPhotos[photoReviewItem.id];
        const previewSrc = draft?.previewUrl || photoReviewItem.foto_propuesta_url || null;
        const analysis = photoAnalyses[photoReviewItem.id] ?? null;
        const analyzing = Boolean(analyzingPhotoIds[photoReviewItem.id]);
        const isBusy = processingKey === `${photoReviewItem.id}:foto_url`;

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => !isBusy && setPhotoReviewItem(null)}
          >
            <div
              className="bg-white rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Revisar y Aprobar Fotografía (Perfil y Carnet)
                  </h3>
                  <p className="text-xs text-slate-500">
                    {photoReviewItem.socorrista_nombre} ({photoReviewItem.carnet || `ID #${photoReviewItem.socorrista_id}`})
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setPhotoReviewItem(null)}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
                {/* Tarjeta con foto y herramientas idénticas a Solicitud de Carnet */}
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() =>
                      setZoomPhotoInfo({
                        src: previewSrc,
                        fallbackSrc: photoReviewItem.foto_propuesta_url,
                        nombre: photoReviewItem.socorrista_nombre || 'Socorrista',
                        carnet: photoReviewItem.carnet || '',
                        label: draft ? 'Fotografía editada' : 'Fotografía propuesta',
                      })
                    }
                    className="group relative w-24 h-24 rounded-2xl bg-slate-200/80 border-2 border-emerald-500 overflow-hidden flex items-center justify-center shrink-0 cursor-zoom-in"
                    title="Clic para ver en tamaño completo"
                  >
                    <SmartStorageImage
                      src={previewSrc}
                      fallbackSrc={photoReviewItem.foto_propuesta_url}
                      alt={photoReviewItem.socorrista_nombre || 'Foto propuesta'}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-1 right-1 p-1 rounded-lg bg-slate-900/70 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                      <ZoomIn className="w-3.5 h-3.5" />
                    </span>
                  </button>

                  <div className="flex-1 min-w-0 space-y-2">
                    <p className="text-xs font-bold text-slate-900">
                      {draft
                        ? 'Fotografía ajustada (recorte / fondo / reemplazo)'
                        : 'Fotografía propuesta por el socorrista'}
                    </p>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      Esta fotografía se aplicará al perfil y quedará disponible para el Carnet Oficial. Puedes recortarla, ajustar el fondo o reemplazarla antes de aprobar.
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setPhotoCaptureModal({ item: photoReviewItem, mode: 'crop' })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold shadow-2xs cursor-pointer transition-colors"
                      >
                        <Crop className="w-3.5 h-3.5" />
                        Recortar / Fondo
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPhotoCaptureModal({ item: photoReviewItem, mode: 'new' })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-[11px] font-bold shadow-2xs cursor-pointer transition-colors"
                      >
                        <ImagePlus className="w-3.5 h-3.5 text-emerald-700" />
                        Subir / Tomar Nueva
                      </button>
                    </div>
                  </div>
                </div>

                {/* Evaluación automática local de lineamientos de carnet */}
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <ScanFace className="w-3.5 h-3.5 text-emerald-700" />
                      Análisis de Fotografía
                    </span>
                    <div className="flex items-center gap-2">
                      {analysis && (
                        <span
                          className={`text-xs font-bold tabular-nums ${
                            analysis.status === 'aceptable'
                              ? 'text-emerald-700'
                              : analysis.status === 'observaciones'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {analysis.status === 'aceptable'
                            ? 'Aceptable'
                            : analysis.status === 'observaciones'
                            ? 'Con observaciones'
                            : 'No recomendable'}{' '}
                          · {analysis.score}%
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={analyzing}
                        onClick={() =>
                          runPhotoAnalysis(
                            photoReviewItem.id,
                            previewSrc,
                            photoReviewItem.foto_anterior_url
                          )
                        }
                        className="p-1 rounded-lg text-slate-500 hover:bg-slate-200/70 cursor-pointer"
                        title="Volver a analizar"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {analyzing ? (
                    <p className="text-[11px] text-slate-500">Evaluando lineamientos de carnet...</p>
                  ) : analysis ? (
                    <>
                      <p className="text-[11px] text-slate-600">{analysis.summary}</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {analysis.checks.map((chk) => (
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
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      No se pudo analizar automáticamente la imagen. Puedes ampliarla o usar Recortar / Fondo.
                    </p>
                  )}
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    const target = photoReviewItem;
                    setPhotoReviewItem(null);
                    setRejectState({ item: target, fields: ['foto_url'] });
                    setRejectReason('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Rechazar foto
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setPhotoReviewItem(null)}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cerrar
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleApproveFields(photoReviewItem, ['foto_url'])}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {isBusy ? 'Aplicando foto...' : 'Aprobar y aplicar foto'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal limpio de rechazo (general o campo individual) */}
      {rejectState && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-slate-200 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                {rejectState.fields && rejectState.fields.length === 1
                  ? `Rechazar: ${EDITABLE_PERFIL_FIELD_LABELS[rejectState.fields[0]] || rejectState.fields[0]}`
                  : 'Rechazar actualización de perfil'}
              </h3>
              <button
                type="button"
                onClick={() => setRejectState(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmReject} className="mt-4 space-y-4">
              <p className="text-xs text-slate-600">
                Indica el motivo del rechazo para{' '}
                <strong>{rejectState.item.socorrista_nombre || rejectState.item.carnet}</strong>.
                {rejectState.fields && rejectState.fields.length === 1
                  ? ' Los demás campos pendientes de la solicitud podrán seguir evaluándose de forma independiente.'
                  : ' El socorrista verá esta observación en su historial.'}
              </p>
              <textarea
                rows={3}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ej. La fotografía debe tener fondo claro y rostro visible."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:border-primary"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectState(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={Boolean(processingKey)}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {processingKey ? 'Rechazando...' : 'Confirmar rechazo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lightbox de fotografía en pantalla completa */}
      {zoomPhotoInfo && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomPhotoInfo(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-slate-900">{zoomPhotoInfo.nombre}</h4>
                <p className="text-[11px] font-mono text-slate-500">
                  {zoomPhotoInfo.carnet}
                  {zoomPhotoInfo.label ? ` · ${zoomPhotoInfo.label}` : ''}
                </p>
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
                    <p className="text-xs font-semibold">
                      La fotografía no está disponible o está dañada.
                    </p>
                  </div>
                }
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal de Recorte / Reemplazo de Fondo / Captura Nueva (mismo componente que Carnet Oficial) */}
      <CarnetPhotoCaptureModal
        isOpen={Boolean(photoCaptureModal)}
        onClose={() => setPhotoCaptureModal(null)}
        onPhotoReady={handlePhotoEditedReady}
        initialStep={photoCaptureModal?.mode === 'crop' ? 'crop' : 'guidelines'}
        initialImageSrc={
          photoCaptureModal?.mode === 'crop'
            ? editedPhotos[photoCaptureModal.item.id]?.previewUrl ||
              photoCaptureModal.item.foto_propuesta_url ||
              null
            : null
        }
        initialFallbackSrc={
          photoCaptureModal?.mode === 'crop'
            ? photoCaptureModal.item.foto_propuesta_url ||
              photoCaptureModal.item.foto_anterior_url ||
              null
            : null
        }
        title={
          photoCaptureModal
            ? `${
                photoCaptureModal.mode === 'crop'
                  ? 'Recortar y Editar Fondo'
                  : 'Nueva Fotografía de Perfil y Carnet'
              } — ${photoCaptureModal.item.socorrista_nombre || photoCaptureModal.item.carnet}`
            : 'Editar Fotografía'
        }
        purposeNotice="Esta fotografía también se utilizará para la emisión del Carnet Oficial. Ajusta el encuadre, fondo y calidad antes de confirmar la aprobación."
      />
    </div>
  );
}
