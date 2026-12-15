import React, { useRef } from 'react';
import { X, Printer, Eye } from 'lucide-react';
import {
  CompraConfig,
  DEFAULT_COMPRA_BLOCKS,
  resolveCompraVisibleFields,
  formatSolicitudMantenimientoFechaHoraSV,
} from '../../types/compra';
import { SolicitudCompra } from '../../pages/SolicitudesCompra';
import { getElSalvadorDateString, formatFechaHoraSV } from '../../utils/dateUtils';
import { isSolicitudFinalizada } from '../../utils/solicitudLimite';
import { buildSolicitudTimeline, extractSolicitudMilestoneDates } from '../../utils/solicitudHistorial';
import PdfWatermarkOverlay from '../common/PdfWatermarkOverlay';
import SmartStorageImage from '../common/SmartStorageImage';

interface CompraPdfPreviewModalProps {
  solicitud?: SolicitudCompra;
  config: CompraConfig;
  onClose: () => void;
}

export default function CompraPdfPreviewModal({
  solicitud: propSolicitud,
  config,
  onClose,
}: CompraPdfPreviewModalProps) {
  const printAreaRef = useRef<HTMLDivElement>(null);

  const solicitud: SolicitudCompra = propSolicitud || {
    id: 999,
    folio: 'SC-2026-DEMO',
    seccional_id: 1,
    seccional_nombre: 'Santa Anita',
    solicitado_por: 'Lic. Roberto Gómez',
    cargo: 'Director Seccional',
    user_email: 'santaanita@cruzverdesv.org',
    tipo_solicitud: 'Repuestos para Vehículo',
    es_para_vehiculo: true,
    vehiculo_id: 1,
    vehiculo_placa: 'CVS-014',
    vehiculo_descripcion: 'Toyota Land Cruiser HZJ78 (Ambulancia)',
    descripcion:
      'Solicitud urgente de pastillas de freno delanteras y cambio de filtro de aceite para la unidad asignada a turnos nocturnos y traslados de emergencia.',
    monto_estimado: 145.5,
    proveedor_sugerido: 'Auto Repuestos El Salvador S.A.',
    prioridad: 'Urgente',
    lugar_fecha: 'San Salvador, 15 de agosto de 2026',
    fecha_solicitud: getElSalvadorDateString(),
    hora_solicitud: '10:30 AM',
    estado: 'Aprobada',
    autorizado_por: 'Jefatura de Operaciones / Mantenimiento',
  };

  const visible = resolveCompraVisibleFields(config);
  const fechaHoraSV = formatSolicitudMantenimientoFechaHoraSV(solicitud);
  const esFinalizada = isSolicitudFinalizada(solicitud.estado);
  const estadoDisplay = esFinalizada ? 'Finalizado' : solicitud.estado;
  const milestones = extractSolicitudMilestoneDates(solicitud);
  const timeline = buildSolicitudTimeline({
    estado: solicitud.estado,
    historial_estados: solicitud.historial_estados,
    created_at: solicitud.created_at,
    fecha_solicitud: solicitud.fecha_solicitud,
    hora_solicitud: solicitud.hora_solicitud,
    fecha_aprobacion: solicitud.fecha_aprobacion,
    aprobado_por: solicitud.aprobado_por,
    fecha_finalizacion: solicitud.fecha_finalizacion,
    finalizado_por: solicitud.finalizado_por,
    fecha_autorizacion: solicitud.fecha_autorizacion,
    autorizado_por: solicitud.autorizado_por,
    motivo_rechazo: solicitud.motivo_rechazo,
    updated_at: solicitud.updated_at,
    solicitante_nombre: solicitud.solicitado_por,
    solicitante_email: solicitud.user_email,
  });

  const fechaResolucionRaw =
    milestones.fechaFinalizacionIso ||
    solicitud.fecha_autorizacion ||
    (esFinalizada ? solicitud.updated_at : null);
  const fechaResolucionTexto = fechaResolucionRaw ? formatFechaHoraSV(fechaResolucionRaw) : null;
  const nombreAdminFirma = (
    solicitud.finalizado_por ||
    solicitud.aprobado_por ||
    solicitud.autorizado_por ||
    ''
  ).trim();

  const getFontFamilyClass = () => {
    switch (config.pdfFontFamily) {
      case 'serif':
        return 'font-serif';
      case 'mono':
        return 'font-mono';
      default:
        return 'font-sans';
    }
  };

  const getFontSizeClass = () => {
    switch (config.pdfFontSize) {
      case 'small':
        return 'text-xs';
      case 'large':
        return 'text-base';
      default:
        return 'text-sm';
    }
  };

  const logoSizeClass =
    config.pdfLogoSize === 'small'
      ? 'w-12 h-12'
      : config.pdfLogoSize === 'large'
        ? 'w-20 h-20'
        : 'w-16 h-16';

  const handlePrint = () => {
    window.print();
  };

  const activeBlocks =
    config.pdfBloquesOrden && config.pdfBloquesOrden.length > 0
      ? config.pdfBloquesOrden.filter((b) => b.enabled)
      : DEFAULT_COMPRA_BLOCKS.filter((b) => b.enabled);

  const hasHistorialBlock = activeBlocks.some((b) => b.id === 'historial_estados');

  const renderHistorialTable = (keyId: string) => {
    if (!visible.historialEstados || timeline.length === 0) return null;
    return (
      <div key={keyId} className="border border-gray-200 rounded-xl overflow-hidden bg-white">
        <div className="bg-gray-50 border-b border-gray-200 px-3.5 py-2 flex items-center justify-between">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-gray-800">
            Registro de Cambios de Estado y Trazabilidad (Hora de El Salvador)
          </span>
          <span className="text-[10px] font-semibold text-gray-500">
            {timeline.length} {timeline.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>
        <table className="w-full text-left text-[11px] border-collapse">
          <thead className="bg-gray-50/70 text-gray-600 uppercase text-[9px] font-bold border-b border-gray-200">
            <tr>
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">Fecha y Hora (SV)</th>
              <th className="px-3 py-2">Cambio de Estado</th>
              <th className="px-3 py-2">Responsable</th>
              <th className="px-3 py-2">Observación</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {timeline.map((item, idx) => (
              <tr key={`${item.fecha}-${idx}`} className={idx % 2 === 1 ? 'bg-gray-50/40' : 'bg-white'}>
                <td className="px-3 py-1.5 font-mono text-gray-500 font-semibold">{idx + 1}</td>
                <td className="px-3 py-1.5 font-mono font-semibold text-gray-900 whitespace-nowrap tabular-nums">
                  {formatFechaHoraSV(item.fecha)}
                </td>
                <td className="px-3 py-1.5 font-bold text-gray-900">
                  {item.estado_anterior ? `${item.estado_anterior} → ${item.estado_nuevo}` : item.estado_nuevo}
                </td>
                <td className="px-3 py-1.5 text-gray-700 font-medium">{item.usuario_nombre}</td>
                <td className="px-3 py-1.5 text-gray-600">{item.comentario || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const renderBlock = (blockId: string) => {
    switch (blockId) {
      case 'encabezado': {
        const showLogo1 = config.pdfMostrarLogo && config.pdfLogoPosicion !== 'none';
        const showLogo2 =
          config.pdfMostrarLogoSecundario &&
          Boolean(config.pdfLogoSecundarioUrl) &&
          config.pdfLogoSecundarioPosicion !== 'none';

        return (
          <div key={blockId} className="flex items-center justify-between border-b-2 border-black pb-4 gap-4">
            <div className="flex items-center space-x-4 min-w-0">
              {showLogo1 && (
                <SmartStorageImage
                  src={config.pdfLogoUrl}
                  alt="Logo Institucional Cruz Verde"
                  className={`object-contain shrink-0 ${logoSizeClass}`}
                  fallback={
                    <div className="w-16 h-16 rounded-full border-2 border-green-800 bg-white flex flex-col items-center justify-center text-center p-1 shrink-0 shadow-xs">
                      <span className="text-[7px] font-bold text-green-900 leading-none">CRUZ VERDE</span>
                      <span className="text-2xl font-black text-green-800 leading-none my-0.5">+</span>
                      <span className="text-[7px] font-bold text-green-900 leading-none">EL SALVADOR</span>
                    </div>
                  }
                />
              )}
              <div className="min-w-0">
                <h1 className="text-lg md:text-xl font-black text-gray-900 tracking-wider uppercase leading-tight">
                  {config.pdfTitulo || 'CRUZ VERDE SALVADOREÑA'}
                </h1>
                <h2 className="text-sm md:text-base font-extrabold text-gray-800 tracking-wide uppercase mt-0.5 leading-tight">
                  {config.pdfSubtitulo || 'HOJA DE SOLICITUD DE MANTENIMIENTO.'}
                </h2>
                <p className="text-xs font-semibold text-gray-600 mt-0.5 uppercase">
                  {config.pdfDepartamento || 'DEPARTAMENTO ADMINISTRATIVO.'}
                </p>
                <span className="text-xs text-gray-600 block mt-1">
                  Folio: <strong className="text-black font-mono">{solicitud.folio}</strong>
                </span>
              </div>
            </div>

            <div className="flex items-center space-x-3 shrink-0">
              {showLogo2 && (
                <SmartStorageImage
                  src={config.pdfLogoSecundarioUrl}
                  alt="Logo Secundario"
                  className={`object-contain ${
                    config.pdfLogoSecundarioSize === 'small'
                      ? 'w-10 h-10'
                      : config.pdfLogoSecundarioSize === 'large'
                        ? 'w-18 h-18'
                        : 'w-14 h-14'
                  }`}
                />
              )}

              <div className="text-right text-[11px] bg-gray-50/90 border border-gray-200 rounded-lg px-3 py-2 space-y-1 min-w-[220px] font-sans">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-gray-500 text-[9px] uppercase tracking-wider font-bold">Solicitud:</span>
                  <span className="font-bold text-gray-900 font-mono tabular-nums text-[10px]">
                    {fechaHoraSV.completa}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-blue-700 text-[9px] uppercase tracking-wider font-bold">Aprobación:</span>
                  <span className="font-bold text-gray-900 font-mono tabular-nums text-[10px]">
                    {milestones.fechaAprobacionTexto || 'Pendiente'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-emerald-700 text-[9px] uppercase tracking-wider font-bold">Finalización:</span>
                  <span className="font-bold text-emerald-950 font-mono tabular-nums text-[10px]">
                    {milestones.fechaFinalizacionTexto ||
                      (esFinalizada && fechaResolucionTexto ? fechaResolucionTexto : 'Pendiente')}
                  </span>
                </div>
                <div className="pt-1 mt-1 border-t border-gray-200 flex items-center justify-between gap-2">
                  <span className="text-[9px] text-gray-500">Hora SV</span>
                  <span
                    className={`inline-block px-2 py-0.5 rounded font-bold border text-[9px] uppercase tracking-wide ${
                      esFinalizada
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-400'
                        : 'bg-white text-gray-800 border-gray-300'
                    }`}
                  >
                    Estado: {estadoDisplay}
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      }

      case 'subtitulo_folio': {
        return (
          <div
            key={blockId}
            className={`rounded-xl border px-4 py-3 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs font-sans ${
              esFinalizada
                ? 'border-emerald-300 bg-emerald-50/70'
                : 'border-gray-200 bg-gray-50/70'
            }`}
          >
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-600 block">
                Hora de Solicitud
              </span>
              <span className="font-bold font-mono text-gray-900 block mt-0.5 text-[11px]">
                {fechaHoraSV.completa}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-800 block">
                Registro de Aprobado
              </span>
              <span className="font-bold font-mono text-gray-900 block mt-0.5 text-[11px]">
                {milestones.fechaAprobacionTexto || 'Pendiente'}
              </span>
              {milestones.aprobadoPor && (
                <span className="text-[10px] text-blue-800 block truncate">Por: {milestones.aprobadoPor}</span>
              )}
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">
                Registro de Finalizado
              </span>
              <span className="font-bold font-mono text-emerald-950 block mt-0.5 text-[11px]">
                {milestones.fechaFinalizacionTexto ||
                  (esFinalizada && fechaResolucionTexto ? fechaResolucionTexto : 'Pendiente')}
              </span>
              {milestones.finalizadoPor && (
                <span className="text-[10px] text-emerald-800 block truncate">Por: {milestones.finalizadoPor}</span>
              )}
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-600 block">
                Estado Oficial
              </span>
              <span className="font-extrabold uppercase tracking-wide text-gray-950 block mt-0.5">
                {estadoDisplay}
              </span>
            </div>
          </div>
        );
      }

      case 'datos_solicitante':
      case 'datos_seccional': {
        return (
          <div key={blockId} className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="bg-[#f3f4f6] rounded-xl p-3 border border-gray-200">
              <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                {config.pdfLabelSeccional || 'Seccional'}:
              </span>
              <span className="font-bold text-gray-900 block">{solicitud.seccional_nombre}</span>
            </div>

            <div className="bg-[#f3f4f6] rounded-xl p-3 border border-gray-200">
              <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                {config.pdfLabelSolicitante || 'Solicitado por'}:
              </span>
              <span className="font-bold text-gray-900 block">{solicitud.solicitado_por}</span>
            </div>

            {solicitud.director_nombre && (
              <div className="bg-[#f3f4f6] rounded-xl p-3 border border-gray-200">
                <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                  Director(a) Aval:
                </span>
                <span className="font-semibold text-gray-900 block">{solicitud.director_nombre}</span>
                {solicitud.subdirector_nombre && (
                  <span className="text-[11px] text-gray-700 block mt-1">
                    <strong>Subdirector(a):</strong> {solicitud.subdirector_nombre}
                  </span>
                )}
              </div>
            )}

            {visible.cargo && solicitud.cargo && (
              <div className="bg-[#f3f4f6] rounded-xl p-3 border border-gray-200">
                <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                  {config.pdfLabelCargo || 'Cargo'}:
                </span>
                <span className="font-semibold text-gray-900 block">{solicitud.cargo}</span>
              </div>
            )}

            <div className="bg-[#f3f4f6] rounded-xl p-3 border border-gray-200">
              <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                {config.pdfLabelTipo || 'Tipo de Solicitud'}:
              </span>
              <span className="font-bold text-gray-900 block">{solicitud.tipo_solicitud}</span>
            </div>

            {visible.urgencia && solicitud.prioridad && (
              <div className="bg-[#f3f4f6] rounded-xl p-3 border border-gray-200">
                <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                  {config.pdfLabelPrioridad || 'Prioridad'}:
                </span>
                <span className="font-bold text-gray-900 block">{solicitud.prioridad}</span>
              </div>
            )}

            {visible.vehiculo && (solicitud.vehiculo_placa || solicitud.vehiculo_descripcion || solicitud.equipo_nombre) && (
              <div className="md:col-span-2 bg-[#f3f4f6] rounded-xl p-3 border border-gray-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-0.5">
                    {config.pdfLabelVehiculo || 'Equipo / Vehículo'}:
                  </span>
                  <span className="font-semibold text-gray-900">
                    {solicitud.vehiculo_descripcion || solicitud.equipo_nombre || 'Unidad Institucional'}
                  </span>
                </div>
                {solicitud.vehiculo_placa && (
                  <div>
                    <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-0.5">
                      {config.pdfLabelPlaca || 'Placa'}:
                    </span>
                    <span className="font-bold font-mono text-gray-900">{solicitud.vehiculo_placa}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      }

      case 'rubro_vehiculo':
        return null;

      case 'detalle_compra':
      case 'descripcion_cuerpo': {
        return (
          <div key={blockId} className="bg-[#f3f4f6] rounded-xl p-3.5 border border-gray-200 space-y-1.5">
            <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block">
              {config.pdfLabelDescripcion || 'Descripción del Mantenimiento / Requerimiento'}:
            </span>
            <div className="bg-white rounded-lg p-3.5 border border-gray-200 text-xs leading-relaxed min-h-[100px] whitespace-pre-wrap text-gray-900">
              {solicitud.descripcion || 'Sin descripción ingresada.'}
            </div>
          </div>
        );
      }

      case 'costos_proveedor':
      case 'costo_urgencia': {
        const showCostoVal = visible.costo;
        const showProvVal = visible.proveedor && Boolean(solicitud.proveedor_sugerido);
        const showCotizVal =
          visible.cotizaciones &&
          Array.isArray(solicitud.cotizaciones_archivos) &&
          solicitud.cotizaciones_archivos.length > 0;

        if (!showCostoVal && !showProvVal && !showCotizVal) return null;

        return (
          <div key={blockId} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {showCostoVal && (
              <div className="bg-[#f3f4f6] rounded-xl p-3 border border-gray-200">
                <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                  {config.pdfLabelMonto || 'Costo Estimado'}:
                </span>
                <span className="font-black text-emerald-800 text-sm font-mono">
                  {solicitud.monto_estimado !== undefined && solicitud.monto_estimado !== null
                    ? `$${Number(solicitud.monto_estimado).toFixed(2)} USD`
                    : 'Por cotizar'}
                </span>
              </div>
            )}
            {showProvVal && (
              <div className="bg-[#f3f4f6] rounded-xl p-3 border border-gray-200">
                <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-1">
                  {config.pdfLabelProveedor || 'Proveedor o Taller Sugerido'}:
                </span>
                <span className="font-semibold text-gray-900">{solicitud.proveedor_sugerido}</span>
              </div>
            )}
            {showCotizVal && (
              <div className="sm:col-span-2 bg-[#f3f4f6] rounded-xl p-3 border border-gray-200">
                <span className="text-[11px] font-bold text-gray-600 uppercase tracking-wider block mb-0.5">
                  Cotizaciones / Respaldos Adjuntos:
                </span>
                <span className="font-semibold text-emerald-800">
                  {solicitud.cotizaciones_archivos!.length} documento(s) adjunto(s) registrados en la plataforma
                </span>
              </div>
            )}
          </div>
        );
      }

      case 'proveedor_taller':
        return null;

      case 'historial_estados':
        return renderHistorialTable(blockId);

      case 'firmas_sello': {
        const showSelloImg =
          config.pdfMostrarSelloImg && Boolean(config.pdfSelloImgUrl) && config.pdfSelloImgPosicion !== 'none';

        return (
          <div key={blockId} className="pt-8 grid grid-cols-3 gap-5 items-end text-center font-sans">
            <div className="flex flex-col items-center justify-end px-2">
              <div className="w-full flex items-end gap-1.5 mb-2">
                <span className="text-sm font-bold text-gray-900 leading-none shrink-0">F.</span>
                <div className="flex-1 border-b border-gray-900 h-7"></div>
              </div>
              <p className="text-xs font-bold text-gray-900 leading-tight">{solicitud.solicitado_por}</p>
              <p className="text-[10px] font-semibold text-gray-600 uppercase tracking-wide mt-0.5">
                {config.pdfFirma1Titulo || 'Firma del Solicitante'}
              </p>
            </div>

            <div className="flex flex-col items-center justify-center px-1">
              {showSelloImg ? (
                <div className="w-36 h-24 rounded-md border border-dashed border-gray-300/60 flex flex-col items-center justify-center p-2">
                  <SmartStorageImage
                    src={config.pdfSelloImgUrl}
                    alt="Sello Institucional Oficial"
                    className="max-h-16 max-w-full object-contain opacity-85"
                  />
                  <span className="text-[9px] text-gray-400/80 uppercase tracking-wider mt-1">
                    Sello Institucional Oficial
                  </span>
                </div>
              ) : (
                <div className="w-36 h-24 rounded-md border border-dashed border-gray-300/60 flex items-center justify-center p-2">
                  <span className="text-[10px] text-gray-400/75 font-medium uppercase tracking-wider text-center leading-tight">
                    Sello Institucional Oficial
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col items-center justify-end px-2">
              <div className="w-full flex items-end gap-1.5 mb-2">
                <span className="text-sm font-bold text-gray-900 leading-none shrink-0">F.</span>
                <div className="flex-1 border-b border-gray-900 h-7"></div>
              </div>
              <div className="w-full text-left text-[11px] text-gray-900 leading-tight mb-1 flex items-end gap-1">
                <span className="font-semibold shrink-0">Nombre y Apellido:</span>
                {nombreAdminFirma ? (
                  <span className="font-bold border-b border-gray-400 flex-1 truncate pb-0.5 text-center">
                    {nombreAdminFirma}
                  </span>
                ) : (
                  <span className="border-b border-gray-400 flex-1 h-3.5"></span>
                )}
              </div>
              <p className="text-[10px] font-bold text-gray-700 uppercase tracking-wide mt-0.5 text-center leading-tight">
                Oficina Central de Cruz Verde Salvadoreña
              </p>
            </div>
          </div>
        );
      }

      case 'pie_pagina': {
        const showFooterImg =
          config.pdfMostrarFooterImg && Boolean(config.pdfFooterImgUrl) && config.pdfFooterImgPosicion !== 'none';

        return (
          <div key={blockId} className="pt-4 mt-4 border-t border-gray-300 space-y-2">
            {showFooterImg && (
              <div
                className={`flex w-full ${
                  config.pdfFooterImgPosicion === 'center'
                    ? 'justify-center'
                    : config.pdfFooterImgPosicion === 'right'
                      ? 'justify-end'
                      : 'justify-start'
                }`}
              >
                <SmartStorageImage
                  src={config.pdfFooterImgUrl}
                  alt="Cintillo Pie de Página"
                  className={`object-contain ${
                    config.pdfFooterImgSize === 'small'
                      ? 'h-8'
                      : config.pdfFooterImgSize === 'large'
                        ? 'h-16'
                        : 'h-11'
                  }`}
                />
              </div>
            )}
            <div className="flex flex-col sm:flex-row items-center justify-between text-[10px] text-gray-500 uppercase gap-1 font-mono">
              <span>{config.pdfPiePagina}</span>
              <span className="font-bold text-gray-700 shrink-0">Folio: {solicitud.folio} • Tamaño Carta</span>
            </div>
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-xs flex flex-col items-center justify-start p-4 md:p-8 animate-in fade-in">
      {/* Barra de control superior (oculta al imprimir) */}
      <div className="w-full max-w-4xl bg-white rounded-xl shadow-lg p-4 mb-4 flex items-center justify-between print:hidden">
        <div className="flex items-center space-x-2">
          <Eye className="w-5 h-5 text-emerald-600" />
          <span className="font-bold text-gray-900 text-sm">
            Vista Previa de Solicitud de Mantenimiento PDF (Tamaño Carta / Letter)
          </span>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={handlePrint}
            className="inline-flex items-center px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition cursor-pointer"
          >
            <Printer className="w-4 h-4 mr-2" />
            Imprimir / Guardar como PDF
          </button>
          <button
            onClick={onClose}
            className="p-2 text-gray-500 hover:text-gray-800 rounded-lg hover:bg-gray-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* LIENZO DEL DOCUMENTO PDF TAMAÑO CARTA */}
      <div
        ref={printAreaRef}
        id="hoja-solicitud-print"
        className={`w-full max-w-[816px] min-h-[1056px] bg-white text-black p-8 md:p-12 shadow-2xl relative flex flex-col justify-between border border-gray-300 leading-relaxed ${getFontFamilyClass()} ${getFontSizeClass()} print:m-0 print:p-6 print:shadow-none print:border-none print:w-full`}
        style={{ boxSizing: 'border-box' }}
      >
        <PdfWatermarkOverlay
          enabled={config.pdfWatermark}
          imageUrl={config.pdfWatermarkImgUrl}
          text={config.pdfWatermarkText}
          opacity={config.pdfWatermarkOpacity}
          scale={config.pdfWatermarkScale}
          position={config.pdfWatermarkPosition}
        />

        <div className="relative z-10 space-y-5">
          {activeBlocks.map((block) => renderBlock(block.id))}
          {!hasHistorialBlock && renderHistorialTable('historial_estados_auto')}
        </div>
      </div>
    </div>
  );
}
