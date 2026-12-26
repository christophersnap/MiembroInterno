import React, { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  X,
  FileText,
  Download,
  CheckCircle2,
  ShieldCheck,
  Loader2,
  Sliders,
  Megaphone,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { formatFechaHoraSV, getElSalvadorDateString } from '../../utils/dateUtils';
import {
  ExecutiveEmergenciasSummary,
  EmergenciasFilterState,
  NormalizedEmergencia,
  describeActiveFilters,
  formatGeneroLabel,
  formatRawFieldLabel,
  summarizeExtraApiField,
} from '../../lib/emergenciasStats';
import {
  EmergenciasReportConfig,
  PdfOrientation,
  formatReportDateTimeRange,
  hexToRgbTuple,
} from '../../lib/emergenciasReportConfig';
import { generateMediaBriefing } from '../../lib/emergenciasMediaBriefing';

interface EmergenciasPdfReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  records: NormalizedEmergencia[];
  summary: ExecutiveEmergenciasSummary;
  filters: EmergenciasFilterState;
  issuedBy: string;
  reportConfig: EmergenciasReportConfig;
  onOpenConfigTab?: () => void;
}

interface PdfSectionOptions {
  resumenKpis: boolean;
  evolucionMensual: boolean;
  tiposEmergencia: boolean;
  seccionales: boolean;
  geografia: boolean;
  demografia: boolean;
  horarioYTurnos: boolean;
  equipos: boolean;
  anexoRegistros: boolean;
}

const DEFAULT_SECTIONS: PdfSectionOptions = {
  resumenKpis: true,
  evolucionMensual: true,
  tiposEmergencia: true,
  seccionales: true,
  geografia: true,
  demografia: true,
  horarioYTurnos: true,
  equipos: true,
  anexoRegistros: false,
};

function fmtInt(n: number): string {
  return new Intl.NumberFormat('es-SV').format(Math.round(n));
}

function fmtPct(n: number): string {
  return `${n.toFixed(1)}%`;
}

interface LoadedLogoInfo {
  dataUrl: string;
  width: number;
  height: number;
}

async function loadImageInfo(src: string): Promise<LoadedLogoInfo | null> {
  if (!src) return null;
  try {
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 4000);
      img.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error('load_error'));
      };
      img.src = src;
    });
    const w = img.naturalWidth || 200;
    const h = img.naturalHeight || 200;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
  } catch {
    return null;
  }
}

function drawFittedLogo(
  doc: jsPDF,
  logo: LoadedLogoInfo,
  boxX: number,
  boxY: number,
  boxSize: number,
  pad = 1.6
) {
  const inner = boxSize - pad * 2;
  const ratio = Math.min(inner / Math.max(1, logo.width), inner / Math.max(1, logo.height));
  const drawW = logo.width * ratio;
  const drawH = logo.height * ratio;
  const dx = boxX + (boxSize - drawW) / 2;
  const dy = boxY + (boxSize - drawH) / 2;
  try {
    doc.addImage(logo.dataUrl, 'PNG', dx, dy, drawW, drawH);
  } catch {
    // ignore invalid image
  }
}

export default function EmergenciasPdfReportModal({
  isOpen,
  onClose,
  records,
  summary,
  filters,
  issuedBy,
  reportConfig,
  onOpenConfigTab,
}: EmergenciasPdfReportModalProps) {
  const { logos } = useSettings();

  const [reportTitle, setReportTitle] = useState(reportConfig.pdfTitulo);
  const [reportSubtitle, setReportSubtitle] = useState(reportConfig.pdfSubtitulo);
  const [observations, setObservations] = useState('');
  const [orientation, setOrientation] = useState<PdfOrientation>(reportConfig.pdfOrientacionDefault);
  const [anonymizeAnnex, setAnonymizeAnnex] = useState(true);
  const [sections, setSections] = useState<PdfSectionOptions>(DEFAULT_SECTIONS);
  const [includeMediaBriefing, setIncludeMediaBriefing] = useState<boolean>(
    reportConfig.pdfIncluirPunteoMediosDefault ?? true
  );
  const [showBriefingPreview, setShowBriefingPreview] = useState<boolean>(false);
  const [extraBriefingNote, setExtraBriefingNote] = useState<string>('');
  const [copiedBriefing, setCopiedBriefing] = useState<boolean>(false);
  const [includeExtraFields, setIncludeExtraFields] = useState<boolean>(true);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setReportTitle(reportConfig.pdfTitulo);
      setReportSubtitle(reportConfig.pdfSubtitulo);
      setOrientation(reportConfig.pdfOrientacionDefault);
      setIncludeMediaBriefing(reportConfig.pdfIncluirPunteoMediosDefault ?? true);
      setShowBriefingPreview(false);
      setCopiedBriefing(false);
      setIncludeExtraFields(true);
      setErrorMsg(null);
      setDoneMsg(null);
    }
  }, [
    isOpen,
    reportConfig.pdfTitulo,
    reportConfig.pdfSubtitulo,
    reportConfig.pdfOrientacionDefault,
    reportConfig.pdfIncluirPunteoMediosDefault,
  ]);

  const filterLines = useMemo(() => describeActiveFilters(filters), [filters]);
  const dateTimeRange = useMemo(
    () => formatReportDateTimeRange(records, filters),
    [records, filters]
  );

  const mediaBriefing = useMemo(
    () =>
      generateMediaBriefing({
        records,
        summary,
        filters,
        dateTimeRange,
        reportConfig,
      }),
    [records, summary, filters, dateTimeRange, reportConfig]
  );

  const configuredExtraPdfKeys = useMemo(
    () => (Array.isArray(reportConfig.extraFieldsPdf) ? reportConfig.extraFieldsPdf : []).filter(Boolean),
    [reportConfig.extraFieldsPdf]
  );

  const handleCopyBriefing = async () => {
    try {
      const fullText = extraBriefingNote.trim()
        ? `${mediaBriefing.textoPlanoCopiar}\n\nNOTAS ADICIONALES DE VOCERÍA:\n${extraBriefingNote.trim()}`
        : mediaBriefing.textoPlanoCopiar;
      await navigator.clipboard.writeText(fullText);
      setCopiedBriefing(true);
      setTimeout(() => setCopiedBriefing(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!isOpen) return null;

  const effectiveLeftLogo = reportConfig.logoIzquierdoUrl || logos?.dashboard || '/logo.png';
  const hasRightLogo = Boolean(reportConfig.mostrarLogoDerecho && reportConfig.logoDerechoUrl);

  const toggleSection = (key: keyof PdfSectionOptions) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleGeneratePdf = async () => {
    setGenerating(true);
    setErrorMsg(null);
    setDoneMsg(null);

    try {
      const doc = new jsPDF({
        orientation,
        unit: 'mm',
        format: 'letter',
      });

      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const marginX = 14;
      const marginTop = 15;
      const footerReserve = 17;
      const usableBottom = pageH - footerReserve;
      const usablePageH = usableBottom - marginTop;
      const contentW = pageW - marginX * 2;
      const issuedAtText = formatFechaHoraSV(new Date());

      const PRIMARY = hexToRgbTuple(reportConfig.pdfColorPrimario, [4, 120, 87]);
      const SECONDARY = hexToRgbTuple(reportConfig.pdfColorSecundario, [15, 118, 110]);
      const PRIMARY_SOFT: [number, number, number] = [
        Math.round(PRIMARY[0] * 0.08 + 255 * 0.92),
        Math.round(PRIMARY[1] * 0.08 + 255 * 0.92),
        Math.round(PRIMARY[2] * 0.08 + 255 * 0.92),
      ];
      const PRIMARY_BORDER: [number, number, number] = [
        Math.round(PRIMARY[0] * 0.3 + 255 * 0.7),
        Math.round(PRIMARY[1] * 0.3 + 255 * 0.7),
        Math.round(PRIMARY[2] * 0.3 + 255 * 0.7),
      ];
      const SLATE_900: [number, number, number] = [15, 23, 42];
      const SLATE_600: [number, number, number] = [71, 85, 105];
      const SLATE_200: [number, number, number] = [226, 232, 240];
      const RED_700: [number, number, number] = [185, 28, 28];

      let y = 13;

      // Garantiza que un bloque completo no se corte entre páginas; si no cabe en el espacio restante, salta limpio a la siguiente página
      const ensureSpace = (neededMm: number) => {
        if (y + neededMm > usableBottom && y > marginTop + 2) {
          doc.addPage();
          y = marginTop;
        }
      };

      // Estima altura de una tabla para decidir si conviene pasarla entera a la página siguiente sin partirla
      const estimateTableMm = (rows: number, rowH = 6.2, headH = 8) => headH + rows * rowH + 4;

      const ensureTableWholeOrCleanStart = (rows: number, rowH = 6.2) => {
        const est = estimateTableMm(rows, rowH);
        if (est <= usablePageH) {
          ensureSpace(est);
        } else {
          // Tabla multipágina: asegurar al menos encabezado + 5 filas antes de saltar
          ensureSpace(Math.min(44, est));
        }
      };

      // Dibuja título de sección reservando espacio para el título + su contenido inmediato (evita títulos huérfanos o bloques partidos)
      const drawSectionTitle = (
        num: string,
        title: string,
        subtitle?: string,
        followingContentMm = 38
      ) => {
        const headerMm = subtitle ? 11.5 : 8;
        const totalReserve =
          headerMm + followingContentMm <= usablePageH
            ? headerMm + followingContentMm
            : headerMm + Math.min(42, followingContentMm);
        ensureSpace(totalReserve);

        doc.setFillColor(...PRIMARY);
        doc.rect(marginX, y, 2.2, 5.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.8);
        doc.setTextColor(...SLATE_900);
        doc.text(`${num}. ${title}`, marginX + 4.5, y + 4.1);
        y += 6.4;
        if (subtitle) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.8);
          doc.setTextColor(...SLATE_600);
          doc.text(subtitle, marginX + 4.5, y + 1.5);
          y += 4.6;
        } else {
          y += 1.6;
        }
      };

      const getLastAutoTableY = (): number => {
        const last = (doc as any).lastAutoTable;
        return last && typeof last.finalY === 'number' ? last.finalY : y;
      };

      const sharedTableMargins = {
        top: marginTop,
        bottom: footerReserve,
        left: marginX,
        right: marginX,
      };

      // --- ENCABEZADO INSTITUCIONAL CON DOBLE LOGO Y RANGO DE FECHA + HORAS ---
      const [leftLogoInfo, rightLogoInfo] = await Promise.all([
        reportConfig.mostrarLogoIzquierdo ? loadImageInfo(effectiveLeftLogo) : Promise.resolve(null),
        hasRightLogo ? loadImageInfo(reportConfig.logoDerechoUrl) : Promise.resolve(null),
      ]);

      const bannerH = reportSubtitle.trim() ? 33 : 30;
      doc.setFillColor(...PRIMARY);
      doc.roundedRect(marginX, y, contentW, bannerH, 2.5, 2.5, 'F');

      const logoBoxSize = 21;
      const logoY = y + (bannerH - logoBoxSize) / 2;
      let textLeftX = marginX + 5;
      let textRightX = marginX + contentW - 5;

      // Logo Izquierdo
      if (reportConfig.mostrarLogoIzquierdo) {
        const lx = marginX + 4;
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(lx, logoY, logoBoxSize, logoBoxSize, 2.2, 2.2, 'F');
        if (leftLogoInfo) {
          drawFittedLogo(doc, leftLogoInfo, lx, logoY, logoBoxSize, 1.5);
        } else {
          // Emblema vectorial Cruz Verde de respaldo
          doc.setFillColor(...PRIMARY);
          doc.rect(lx + 8, logoY + 4, 5, 13, 'F');
          doc.rect(lx + 4, logoY + 8, 13, 5, 'F');
        }
        textLeftX = lx + logoBoxSize + 5;
      }

      // Logo Derecho
      if (rightLogoInfo) {
        const rx = marginX + contentW - 4 - logoBoxSize;
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(rx, logoY, logoBoxSize, logoBoxSize, 2.2, 2.2, 'F');
        drawFittedLogo(doc, rightLogoInfo, rx, logoY, logoBoxSize, 1.5);
        textRightX = rx - 5;
      }

      const textMaxW = Math.max(60, textRightX - textLeftX);
      const instLine = [
        reportConfig.institucionNombre.trim() || 'CRUZ VERDE SALVADOREÑA',
        reportConfig.subtituloInstitucional.trim(),
      ]
        .filter(Boolean)
        .join(' · ');

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      const instCut = doc.splitTextToSize(instLine.toUpperCase(), textMaxW);
      doc.text(instCut[0] || '', textLeftX, y + 7.2);

      doc.setFontSize(13);
      const safeTitle = reportTitle.trim() || reportConfig.pdfTitulo || 'Informe Estadístico de Emergencias';
      const titleCut = doc.splitTextToSize(safeTitle, textMaxW);
      doc.text(titleCut[0] || '', textLeftX, y + 13.8);

      let metaY = y + 19.2;
      if (reportSubtitle.trim()) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.4);
        const subCut = doc.splitTextToSize(reportSubtitle.trim(), textMaxW);
        doc.text(subCut[0] || '', textLeftX, metaY);
        metaY += 4.4;
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      const rangeHeaderLine = `Rango: ${dateTimeRange.shortLabel} (${fmtInt(summary.activeDays)} días activos)`;
      const rangeCut = doc.splitTextToSize(rangeHeaderLine, textMaxW);
      doc.text(rangeCut[0] || '', textLeftX, metaY);

      doc.text(
        `Emitido: ${issuedAtText} (El Salvador) · Por: ${issuedBy || 'Sistema'}`,
        textLeftX,
        metaY + 4.1
      );

      y += bannerH + 4;

      // Caja de Alcance / Rango exacto con fechas, horas y filtros aplicados
      const scopeLinesRaw = [
        `Período exacto: ${dateTimeRange.formalNote}${dateTimeRange.hourFilterNote ? ` · ${dateTimeRange.hourFilterNote}` : ''}`,
        `Filtros aplicados: ${filterLines.join('  |  ')}`,
      ];
      const wrappedScope: string[] = [];
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.7);
      for (const rawLine of scopeLinesRaw) {
        const split = doc.splitTextToSize(rawLine, contentW - 8);
        wrappedScope.push(...split);
      }
      const filterBoxH = Math.max(12, wrappedScope.length * 3.9 + 4.5);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(...SLATE_200);
      doc.roundedRect(marginX, y, contentW, filterBoxH, 1.5, 1.5, 'FD');
      doc.setTextColor(...SLATE_600);
      doc.text(wrappedScope, marginX + 4, y + 4.8);
      y += filterBoxH + 5;

      let secIdx = 1;

      // --- 1. RESUMEN EJECUTIVO & KPIs ---
      if (sections.resumenKpis) {
        const cardH = 21;
        const highlightsH = 5 * 4.4 + 6;
        drawSectionTitle(
          String(secIdx++),
          'Resumen Ejecutivo e Indicadores Clave',
          'Métricas operativas consolidadas sobre el total de emergencias filtradas',
          cardH + highlightsH + 8
        );

        const kpiCards = [
          {
            label: 'TOTAL EMERGENCIAS',
            value: fmtInt(summary.total),
            sub: `${summary.avgPerDay.toFixed(1)} prom./día · ${fmtInt(summary.activeDays)} días`,
            accent: PRIMARY,
          },
          {
            label: 'ATENCIONES EFECTIVAS',
            value: fmtInt(summary.atencionesEfectivas),
            sub: `${fmtPct(summary.tasaEfectividadPct)} efectiv. · ${fmtInt(summary.noAtendidos + summary.falsasAlarmas)} no atend./falsa`,
            accent: SECONDARY,
          },
          {
            label: 'FALLECIDOS / RECUP.',
            value: fmtInt(summary.fallecidos),
            sub: `${fmtPct(summary.total > 0 ? (summary.fallecidos / summary.total) * 100 : 0)} del total registrado`,
            accent: RED_700,
          },
          {
            label: 'COBERTURA OPERATIVA',
            value: `${summary.seccionalesActivas} secc.`,
            sub: `${summary.departamentosActivos} deptos. · ${summary.equiposActivos} equipos activos`,
            accent: SLATE_900,
          },
        ];

        const gap = 3;
        const cardW = (contentW - gap * 3) / 4;
        ensureSpace(cardH + 5);

        kpiCards.forEach((c, idx) => {
          const cx = marginX + idx * (cardW + gap);
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(...SLATE_200);
          doc.roundedRect(cx, y, cardW, cardH, 1.8, 1.8, 'FD');

          doc.setFillColor(...c.accent);
          doc.rect(cx, y, cardW, 1.4, 'F');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.7);
          doc.setTextColor(...SLATE_600);
          doc.text(c.label, cx + 3, y + 6);

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(13);
          doc.setTextColor(...SLATE_900);
          doc.text(c.value, cx + 3, y + 13);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.7);
          doc.setTextColor(...SLATE_600);
          const subCut = doc.splitTextToSize(c.sub, cardW - 6);
          doc.text(subCut[0] || '', cx + 3, y + 18);
        });

        y += cardH + 5;

        const highlights = [
          `Tipo principal: ${summary.topTipo?.label || 'N/D'} (${fmtInt(summary.topTipo?.count || 0)} casos · ${fmtPct(summary.topTipo?.percentage || 0)})`,
          `Seccional líder: ${summary.topSeccional?.label || 'N/D'} (${fmtInt(summary.topSeccional?.count || 0)} servicios · ${fmtPct(summary.topSeccional?.percentage || 0)})`,
          `Departamento principal: ${summary.topDepartamento?.label || 'N/D'} (${fmtInt(summary.topDepartamento?.count || 0)} · ${fmtPct(summary.topDepartamento?.percentage || 0)})`,
          `Pico horario y día: ${summary.peakHour?.hora || 'N/D'} (${fmtInt(summary.peakHour?.total || 0)}) · Día pico: ${summary.peakDay?.label || 'N/D'}`,
          `Perfil demográfico: Hombre ${fmtPct(summary.hombrePct)} · Mujer ${fmtPct(summary.mujerPct)} · ND ${fmtPct(summary.ndGeneroPct)} · Edad prom.: ${summary.edadPromedio !== null ? `${summary.edadPromedio.toFixed(1)} años` : 'N/D'}`,
        ];

        const hBoxH = highlights.length * 4.4 + 5;
        ensureSpace(hBoxH + 4);
        doc.setFillColor(...PRIMARY_SOFT);
        doc.setDrawColor(...PRIMARY_BORDER);
        doc.roundedRect(marginX, y, contentW, hBoxH, 1.8, 1.8, 'FD');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.9);
        doc.setTextColor(...SLATE_900);
        highlights.forEach((line, i) => {
          const cut = doc.splitTextToSize(`•  ${line}`, contentW - 8);
          doc.text(cut[0] || '', marginX + 4, y + 5 + i * 4.4);
        });
        y += hBoxH + 6;
      }

      // --- 2. EVOLUCIÓN MENSUAL (GRÁFICO VECTORIAL COMPLETO SIN CORTES) ---
      if (sections.evolucionMensual && summary.byMes.length > 0) {
        const chartH = 36;
        drawSectionTitle(
          String(secIdx++),
          'Comportamiento Mensual de Emergencias',
          'Volumen mensual de atenciones registradas en el período seleccionado',
          chartH + 10
        );

        const maxVal = Math.max(1, ...summary.byMes.map((m) => m.count));
        const barAreaW = contentW - 8;
        const slotW = barAreaW / summary.byMes.length;
        const barW = Math.min(12, slotW * 0.62);
        const chartTop = y + 4;
        const chartBottom = chartTop + chartH - 8;

        doc.setDrawColor(...SLATE_200);
        doc.line(marginX + 4, chartBottom, marginX + contentW - 4, chartBottom);

        summary.byMes.forEach((m, i) => {
          const ratio = m.count / maxVal;
          const bh = Math.max(1, ratio * (chartBottom - chartTop - 5));
          const bx = marginX + 4 + i * slotW + (slotW - barW) / 2;
          const by = chartBottom - bh;

          doc.setFillColor(...PRIMARY);
          doc.roundedRect(bx, by, barW, bh, 0.8, 0.8, 'F');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          doc.setTextColor(...SLATE_900);
          doc.text(fmtInt(m.count), bx + barW / 2, by - 1.2, { align: 'center' });

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.8);
          doc.setTextColor(...SLATE_600);
          const shortLbl = m.label.includes('·') ? m.label.split('·')[1].trim() : m.label;
          doc.text(shortLbl, bx + barW / 2, chartBottom + 4, { align: 'center' });
        });

        y = chartBottom + 10;
      }

      // --- 3. TIPOS DE EMERGENCIA Y CATEGORÍAS OPERATIVAS ---
      if (sections.tiposEmergencia && summary.byTipo.length > 0) {
        const catEst = estimateTableMm(summary.byCategoria.length, 6.2);
        drawSectionTitle(
          String(secIdx++),
          'Desglose por Categoría Operativa y Tipo de Emergencia',
          `${summary.byTipo.length} tipos distintos clasificados en ${summary.byCategoria.length} categorías operativas`,
          catEst
        );

        autoTable(doc, {
          startY: y,
          margin: sharedTableMargins,
          rowPageBreak: 'avoid',
          showHead: 'everyPage',
          head: [['Categoría Operativa', 'Emergencias', '% Total', 'Atenc. Efectivas', 'Fallecidos']],
          body: summary.byCategoria.map((c) => [
            c.label,
            fmtInt(c.count),
            fmtPct(c.percentage),
            fmtInt(c.pacientes),
            fmtInt(c.fallecidos),
          ]),
          styles: { fontSize: 8, cellPadding: 2.1, textColor: SLATE_900 },
          headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 6;

        const topTiposTable = summary.byTipo.slice(0, 20);
        ensureTableWholeOrCleanStart(topTiposTable.length, 5.9);
        autoTable(doc, {
          startY: y,
          margin: sharedTableMargins,
          rowPageBreak: 'avoid',
          showHead: 'everyPage',
          head: [['#', 'Tipo de Emergencia (Top 20)', 'Eventos', '% Total', 'Efectivas', 'Fallecidos']],
          body: topTiposTable.map((t, i) => [
            String(i + 1),
            t.label,
            fmtInt(t.count),
            fmtPct(t.percentage),
            fmtInt(t.pacientes),
            fmtInt(t.fallecidos),
          ]),
          styles: { fontSize: 7.6, cellPadding: 1.9, textColor: SLATE_900 },
          headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            0: { halign: 'center', cellWidth: 9 },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 7;
      }

      // --- 4. SECCIONALES ---
      if (sections.seccionales && summary.bySeccional.length > 0) {
        const seccEst = estimateTableMm(summary.bySeccional.length, 6.0);
        drawSectionTitle(
          String(secIdx++),
          'Volumen Operativo por Seccional',
          `${summary.bySeccional.length} seccionales con actividad en el período`,
          seccEst
        );

        autoTable(doc, {
          startY: y,
          margin: sharedTableMargins,
          rowPageBreak: 'avoid',
          showHead: 'everyPage',
          head: [['#', 'Seccional', 'Emergencias', '% Total', 'Atenc. Efectivas', 'Fallecidos']],
          body: summary.bySeccional.map((s, i) => [
            String(i + 1),
            s.label,
            fmtInt(s.count),
            fmtPct(s.percentage),
            fmtInt(s.pacientes),
            fmtInt(s.fallecidos),
          ]),
          styles: { fontSize: 7.7, cellPadding: 1.9, textColor: SLATE_900 },
          headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            0: { halign: 'center', cellWidth: 9 },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 7;
      }

      // --- 5. COBERTURA GEOGRÁFICA (DEPARTAMENTOS Y DISTRITOS) ---
      if (sections.geografia && summary.byDepartamento.length > 0) {
        const deptoEst = estimateTableMm(summary.byDepartamento.length, 6.0);
        drawSectionTitle(
          String(secIdx++),
          'Cobertura Geográfica: Departamentos y Principales Distritos',
          'Distribución territorial extraída del campo oficial DISTRITO/DEPTO',
          deptoEst
        );

        autoTable(doc, {
          startY: y,
          margin: sharedTableMargins,
          rowPageBreak: 'avoid',
          showHead: 'everyPage',
          head: [['Departamento', 'Emergencias', '% Total', 'Atenc. Efectivas', 'Fallecidos']],
          body: summary.byDepartamento.map((d) => [
            d.label,
            fmtInt(d.count),
            fmtPct(d.percentage),
            fmtInt(d.pacientes),
            fmtInt(d.fallecidos),
          ]),
          styles: { fontSize: 7.8, cellPadding: 1.9, textColor: SLATE_900 },
          headStyles: { fillColor: SECONDARY, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 6;

        const topDistritos = summary.byDistrito
          .filter((d) => !d.label.startsWith('Otros ('))
          .slice(0, 15);
        if (topDistritos.length > 0) {
          ensureTableWholeOrCleanStart(topDistritos.length, 5.9);
          autoTable(doc, {
            startY: y,
            margin: sharedTableMargins,
            rowPageBreak: 'avoid',
            showHead: 'everyPage',
            head: [['#', 'Distrito (Departamento) — Top 15', 'Emergencias', '% Total']],
            body: topDistritos.map((d, i) => [
              String(i + 1),
              d.label,
              fmtInt(d.count),
              fmtPct(d.percentage),
            ]),
            styles: { fontSize: 7.6, cellPadding: 1.9, textColor: SLATE_900 },
            headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
            columnStyles: {
              0: { halign: 'center', cellWidth: 9 },
              2: { halign: 'right' },
              3: { halign: 'right' },
            },
            alternateRowStyles: { fillColor: [248, 250, 252] },
          });
          y = getLastAutoTableY() + 7;
        }
      }

      // --- 6. PERFIL DEMOGRÁFICO (GÉNERO Y GRUPOS ETARIOS) ---
      if (sections.demografia) {
        const genEst = estimateTableMm(summary.byGenero.length, 6.2);
        const ageEst = estimateTableMm(summary.byGrupoEtario.length, 6.0);
        const combinedDemoH = genEst + ageEst + 5;
        drawSectionTitle(
          String(secIdx++),
          'Perfil Demográfico de Personas Atendidas',
          `Edad promedio válida: ${
            summary.edadPromedio !== null
              ? `${summary.edadPromedio.toFixed(1)} años (n=${fmtInt(summary.edadValidosCount)})`
              : 'Sin dato válido'
          }`,
          combinedDemoH <= usablePageH ? combinedDemoH : genEst
        );

        autoTable(doc, {
          startY: y,
          margin: sharedTableMargins,
          rowPageBreak: 'avoid',
          showHead: 'everyPage',
          head: [['Género', 'Registros', '% Participación', 'Atenc. Efectivas', 'Fallecidos']],
          body: summary.byGenero.map((g) => [
            g.label,
            fmtInt(g.count),
            fmtPct(g.percentage),
            fmtInt(g.pacientes),
            fmtInt(g.fallecidos),
          ]),
          styles: { fontSize: 8, cellPadding: 2.1, textColor: SLATE_900 },
          headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 5;

        ensureTableWholeOrCleanStart(summary.byGrupoEtario.length, 6.0);
        autoTable(doc, {
          startY: y,
          margin: sharedTableMargins,
          rowPageBreak: 'avoid',
          showHead: 'everyPage',
          head: [['Grupo Etario', 'Registros', '% Participación', 'Fallecidos']],
          body: summary.byGrupoEtario.map((g) => [
            g.label,
            fmtInt(g.count),
            fmtPct(g.percentage),
            fmtInt(g.fallecidos),
          ]),
          styles: { fontSize: 7.8, cellPadding: 1.9, textColor: SLATE_900 },
          headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 7;
      }

      // --- 7. COMPORTAMIENTO HORARIO 24H, TURNOS Y DÍAS ---
      if (sections.horarioYTurnos) {
        const chartH = 33;
        const turnRows = Math.max(summary.byFranja.length, summary.byDiaSemana.length);
        const turnEst = estimateTableMm(turnRows, 6.0);
        const fullBlockH = chartH + turnEst + 12;

        drawSectionTitle(
          String(secIdx++),
          'Distribución Horaria (24h), Turnos y Días de la Semana',
          'Hora oficial de El Salvador (UTC-06:00) según FECHA DE SALIDA',
          fullBlockH <= usablePageH ? fullBlockH : chartH + 10
        );

        const maxH = Math.max(1, ...summary.hourly.map((h) => h.total));
        const slotW = (contentW - 4) / 24;
        const barW = Math.max(2.2, slotW * 0.65);
        const chartTop = y + 3;
        const chartBottom = chartTop + chartH - 7;

        doc.setDrawColor(...SLATE_200);
        doc.line(marginX + 2, chartBottom, marginX + contentW - 2, chartBottom);

        summary.hourly.forEach((h, i) => {
          const ratio = h.total / maxH;
          const bh = Math.max(0.8, ratio * (chartBottom - chartTop - 4));
          const bx = marginX + 2 + i * slotW + (slotW - barW) / 2;
          const by = chartBottom - bh;

          const isPeak = h.horaNum === summary.peakHour?.horaNum && h.total > 0;
          if (isPeak) {
            doc.setFillColor(...PRIMARY);
          } else {
            doc.setFillColor(...SECONDARY);
          }
          doc.rect(bx, by, barW, bh, 'F');

          if (i % 2 === 0 || isPeak) {
            doc.setFont('helvetica', isPeak ? 'bold' : 'normal');
            doc.setFontSize(6.2);
            doc.setTextColor(...(isPeak ? SLATE_900 : SLATE_600));
            doc.text(String(h.horaNum).padStart(2, '0'), bx + barW / 2, chartBottom + 3.6, {
              align: 'center',
            });
          }
        });

        y = chartBottom + 8;

        ensureTableWholeOrCleanStart(turnRows, 6.0);
        autoTable(doc, {
          startY: y,
          margin: sharedTableMargins,
          rowPageBreak: 'avoid',
          showHead: 'everyPage',
          head: [['Franja Horaria / Turno', 'Emergencias', '% Total', 'Día de la Semana', 'Emergencias', '% Total']],
          body: Array.from({ length: turnRows }, (_, i) => {
            const f = summary.byFranja[i];
            const d = summary.byDiaSemana[i];
            return [
              f ? f.label : '',
              f ? fmtInt(f.count) : '',
              f ? fmtPct(f.percentage) : '',
              d ? d.label : '',
              d ? fmtInt(d.count) : '',
              d ? fmtPct(d.percentage) : '',
            ];
          }),
          styles: { fontSize: 7.6, cellPadding: 1.9, textColor: SLATE_900 },
          headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 7;
      }

      // --- 8. EQUIPOS Y UNIDADES ---
      if (sections.equipos && summary.byEquipo.length > 0) {
        const topEquipos = summary.byEquipo
          .filter((e) => !e.label.startsWith('Otros ('))
          .slice(0, 15);
        if (topEquipos.length > 0) {
          const eqEst = estimateTableMm(topEquipos.length, 5.9);
          drawSectionTitle(
            String(secIdx++),
            'Top 15 Equipos / Unidades con Mayor Despliegue',
            `${summary.equiposActivos} equipos/unidades registrados en el período`,
            eqEst
          );

          autoTable(doc, {
            startY: y,
            margin: sharedTableMargins,
            rowPageBreak: 'avoid',
            showHead: 'everyPage',
            head: [['#', 'Equipo / Unidad', 'Despachos', '% Total', 'Atenc. Efectivas']],
            body: topEquipos.map((e, i) => [
              String(i + 1),
              e.label,
              fmtInt(e.count),
              fmtPct(e.percentage),
              fmtInt(e.pacientes),
            ]),
            styles: { fontSize: 7.8, cellPadding: 1.9, textColor: SLATE_900 },
            headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
            columnStyles: {
              0: { halign: 'center', cellWidth: 9 },
              2: { halign: 'right' },
              3: { halign: 'right' },
              4: { halign: 'right' },
            },
            alternateRowStyles: { fillColor: [248, 250, 252] },
          });
          y = getLastAutoTableY() + 7;
        }
      }

      // --- GUÍA DE VOCERÍA Y PUNTEO PARA MEDIOS (0 TOKENS / DETERMINÍSTICO) ---
      if (includeMediaBriefing) {
        drawSectionTitle(
          String(secIdx++),
          'Guía de Vocería y Punteo para Medios de Comunicación',
          'Síntesis estructurada automática sin IA para brindar declaraciones oficiales a nombre de la institución',
          62
        );

        // Titular sugerido en caja destacada
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        const headlineLines = doc.splitTextToSize(mediaBriefing.titularSugerido, contentW - 10);
        const headlineBoxH = headlineLines.length * 4.2 + 9.5;
        ensureSpace(headlineBoxH + 4);
        doc.setFillColor(...PRIMARY_SOFT);
        doc.setDrawColor(...PRIMARY_BORDER);
        doc.roundedRect(marginX, y, contentW, headlineBoxH, 1.8, 1.8, 'FD');
        doc.setFillColor(...PRIMARY);
        doc.rect(marginX, y, 2.2, headlineBoxH, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(...PRIMARY);
        doc.text('TITULAR SUGERIDO PARA DECLARACIÓN INICIAL', marginX + 5.5, y + 4.8);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(...SLATE_900);
        doc.text(headlineLines, marginX + 5.5, y + 9.2);
        y += headlineBoxH + 4;

        // Tabla estructurada de puntos clave (con salto limpio por fila)
        autoTable(doc, {
          startY: y,
          margin: sharedTableMargins,
          rowPageBreak: 'avoid',
          showHead: 'everyPage',
          head: [['#', 'Eje de Vocería', 'Punteo clave para medios de comunicación']],
          body: mediaBriefing.puntosClave.map((pt, idx) => [
            String(idx + 1),
            `${pt.categoria}\n${pt.titulo}`,
            pt.texto,
          ]),
          styles: { fontSize: 7.5, cellPadding: 2.2, textColor: SLATE_900, valign: 'top' },
          headStyles: { fillColor: PRIMARY, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            0: { halign: 'center', cellWidth: 8 },
            1: { fontStyle: 'bold', cellWidth: orientation === 'landscape' ? 56 : 42 },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 4.5;

        // Mensajes preventivos + Cierre institucional
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.6);
        const prevWrapped: string[] = [];
        for (const msg of mediaBriefing.mensajesPreventivos) {
          const split = doc.splitTextToSize(`• ${msg}`, contentW - 10);
          prevWrapped.push(...split);
        }
        const extraNoteClean = extraBriefingNote.trim();
        const extraNoteLines = extraNoteClean
          ? doc.splitTextToSize(`Nota de vocería: ${extraNoteClean}`, contentW - 10)
          : [];
        const closingLines = doc.splitTextToSize(mediaBriefing.cierreInstitucional, contentW - 10);

        const prevBoxH =
          8 +
          prevWrapped.length * 3.8 +
          (extraNoteLines.length > 0 ? extraNoteLines.length * 3.8 + 3 : 0) +
          closingLines.length * 3.8 +
          6;
        ensureSpace(prevBoxH + 2);
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(...SLATE_200);
        doc.roundedRect(marginX, y, contentW, prevBoxH, 1.8, 1.8, 'FD');

        let py = y + 5.2;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...PRIMARY);
        doc.text('MENSAJES PREVENTIVOS RECOMENDADOS', marginX + 4.5, py);
        py += 4.3;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(...SLATE_900);
        doc.text(prevWrapped, marginX + 4.5, py);
        py += prevWrapped.length * 3.8 + 2.5;

        if (extraNoteLines.length > 0) {
          doc.setFont('helvetica', 'italic');
          doc.setTextColor(...SLATE_600);
          doc.text(extraNoteLines, marginX + 4.5, py);
          py += extraNoteLines.length * 3.8 + 2.5;
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...SLATE_900);
        doc.text(closingLines, marginX + 4.5, py);
        y += prevBoxH + 6;
      }

      // --- CAMPOS ADICIONALES CONFIGURADOS DESDE LA API ---
      if (includeExtraFields && configuredExtraPdfKeys.length > 0 && records.length > 0) {
        const extraSummaries = configuredExtraPdfKeys
          .map((key) => summarizeExtraApiField(records, key, 10))
          .filter((s) => s.nonEmptyCount > 0);

        if (extraSummaries.length > 0) {
          drawSectionTitle(
            String(secIdx++),
            'Desglose de Campos Adicionales de la API',
            `${extraSummaries.length} columna(s) seleccionada(s) en Campos de la API`,
            54
          );

          // Bloques resumen visuales (2 tarjetas por fila) para lectura rápida
          const blockCols = orientation === 'landscape' ? 3 : 2;
          const blockGap = 3.5;
          const blockW = (contentW - blockGap * (blockCols - 1)) / blockCols;
          const blockH = 22;

          for (let i = 0; i < extraSummaries.length; i += blockCols) {
            ensureSpace(blockH + 4);
            const rowItems = extraSummaries.slice(i, i + blockCols);
            rowItems.forEach((es, idx) => {
              const bx = marginX + idx * (blockW + blockGap);
              doc.setFillColor(...PRIMARY_SOFT);
              doc.setDrawColor(...PRIMARY_BORDER);
              doc.roundedRect(bx, y, blockW, blockH, 1.8, 1.8, 'FD');

              doc.setFillColor(...PRIMARY);
              doc.roundedRect(bx, y, blockW, 1.4, 0.7, 0.7, 'F');

              doc.setFont('helvetica', 'bold');
              doc.setFontSize(7.6);
              doc.setTextColor(...PRIMARY);
              const titleText = doc.splitTextToSize(es.label.toUpperCase(), blockW - 5)[0] || es.label;
              doc.text(titleText, bx + 2.5, y + 5.5);

              doc.setFont('helvetica', 'bold');
              doc.setFontSize(10.2);
              doc.setTextColor(...SLATE_900);
              const mainStat = es.isNumeric
                ? `Suma: ${fmtInt(es.numericSum || 0)}`
                : es.topValues[0]
                ? `${es.topValues[0].label.slice(0, 28)} (${fmtInt(es.topValues[0].count)})`
                : 'Sin datos';
              doc.text(doc.splitTextToSize(mainStat, blockW - 5)[0] || mainStat, bx + 2.5, y + 11.2);

              doc.setFont('helvetica', 'normal');
              doc.setFontSize(6.8);
              doc.setTextColor(...SLATE_600);
              const metaLine = es.isNumeric
                ? `${fmtInt(es.nonEmptyCount)} datos (${es.coveragePct.toFixed(0)}%) · Prom: ${(es.numericAvg || 0).toFixed(1)}`
                : `${fmtInt(es.nonEmptyCount)} datos (${es.coveragePct.toFixed(0)}%) · ${fmtInt(es.uniqueCount)} únicos`;
              doc.text(metaLine, bx + 2.5, y + 15.8);

              if (!es.isNumeric && es.topValues.length > 1) {
                const subTop = es.topValues
                  .slice(1, 3)
                  .map((v) => `${v.label.slice(0, 14)}: ${fmtInt(v.count)}`)
                  .join('  ·  ');
                doc.setFontSize(6.3);
                doc.text(doc.splitTextToSize(subTop, blockW - 5)[0] || subTop, bx + 2.5, y + 19.6);
              }
            });
            y += blockH + 4;
          }
          y += 1.5;

          for (const extraSum of extraSummaries) {
            const subLabel = extraSum.isNumeric
              ? `${extraSum.label} (${extraSum.key}) — ${fmtInt(extraSum.nonEmptyCount)} datos (${extraSum.coveragePct.toFixed(0)}%) · Suma: ${fmtInt(extraSum.numericSum || 0)} · Prom.: ${(extraSum.numericAvg || 0).toFixed(1)}`
              : `${extraSum.label} (${extraSum.key}) — ${fmtInt(extraSum.nonEmptyCount)} datos (${extraSum.coveragePct.toFixed(0)}%) · ${fmtInt(extraSum.uniqueCount)} valores únicos`;

            const estH = estimateTableMm(extraSum.topValues.length, 5.6, 12);
            ensureSpace(Math.min(estH, 52));
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8.2);
            doc.setTextColor(...SLATE_900);
            doc.text(subLabel, marginX, y + 3.5);
            y += 5.5;

            autoTable(doc, {
              startY: y,
              margin: sharedTableMargins,
              rowPageBreak: 'avoid',
              showHead: 'everyPage',
              head: [['Valor reportado', 'Registros', '% sobre datos válidos']],
              body: extraSum.topValues.map((v) => [
                v.label.slice(0, 72),
                fmtInt(v.count),
                fmtPct(v.percentage),
              ]),
              styles: { fontSize: 7.4, cellPadding: 1.7, textColor: SLATE_900 },
              headStyles: { fillColor: SECONDARY, textColor: [255, 255, 255], fontStyle: 'bold' },
              columnStyles: {
                1: { halign: 'right', cellWidth: 22 },
                2: { halign: 'right', cellWidth: 32 },
              },
              alternateRowStyles: { fillColor: [248, 250, 252] },
            });
            y = getLastAutoTableY() + 6;
          }
        }
      }

      // --- OBSERVACIONES INSTITUCIONALES ---
      if (observations.trim()) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        const obsLines = doc.splitTextToSize(observations.trim(), contentW - 8);
        const obsH = obsLines.length * 4.5 + 6;
        drawSectionTitle(String(secIdx++), 'Observaciones y Conclusiones', undefined, obsH + 4);
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(...SLATE_200);
        doc.roundedRect(marginX, y, contentW, obsH, 1.5, 1.5, 'FD');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...SLATE_900);
        doc.text(obsLines, marginX + 4, y + 5.5);
        y += obsH + 6;
      }

      // --- 9. ANEXO OPCIONAL DE REGISTROS RECIENTES ---
      if (sections.anexoRegistros && records.length > 0) {
        drawSectionTitle(
          String(secIdx++),
          'Anexo: Muestra de Registros Más Recientes (máx. 100)',
          anonymizeAnnex
            ? 'Modo ejecutivo anonimizado activo (sin nombres personales de pacientes)'
            : 'Incluye nombre del paciente según registro oficial',
          42
        );

        const sample = records.slice(0, 100);
        const annexExtraCols = includeExtraFields ? configuredExtraPdfKeys.slice(0, 3) : [];
        const baseHead = anonymizeAnnex
          ? ['Fecha / Hora', 'Tipo de Emergencia', 'Seccional', 'Depto / Distrito', 'Equipo', 'Gén. / Edad']
          : ['Fecha / Hora', 'Paciente', 'Tipo de Emergencia', 'Seccional', 'Depto / Distrito', 'Gén. / Edad'];
        const headRow = [...baseHead, ...annexExtraCols.map((k) => formatRawFieldLabel(k))];

        const bodyRows = sample.map((r) => {
          const dtStr = `${r.fechaISO || '-'} ${r.hora24 || ''}`.trim();
          const locStr = r.distrito ? `${r.departamento} - ${r.distrito}` : r.departamento;
          const demoStr = `${formatGeneroLabel(r.genero).slice(0, 1)} / ${r.edadNum !== null ? r.edadNum : 'ND'}`;
          const base = anonymizeAnnex
            ? [dtStr, r.tipo, r.seccional, locStr, r.equipo || '-', demoStr]
            : [dtStr, r.nombrePaciente || '-', r.tipo, r.seccional, locStr, demoStr];
          const extras = annexExtraCols.map((k) => {
            const v = r.raw?.[k];
            if (v === undefined || v === null || v === '') return '-';
            return String(v).slice(0, 28);
          });
          return [...base, ...extras];
        });

        autoTable(doc, {
          startY: y,
          margin: sharedTableMargins,
          rowPageBreak: 'avoid',
          showHead: 'everyPage',
          head: [headRow],
          body: bodyRows,
          styles: { fontSize: annexExtraCols.length > 0 ? 6.2 : 6.8, cellPadding: 1.5, textColor: SLATE_900 },
          headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
      }

      // --- PIE DE PÁGINA INSTITUCIONAL EN TODAS LAS PÁGINAS ---
      const totalPages = doc.getNumberOfPages();
      const footerLeft = `${reportConfig.pdfPiePagina.trim() || 'Cruz Verde Salvadoreña · Centro Estadístico de Emergencias'} · Emitido ${issuedAtText}`;
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(...SLATE_200);
        doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...SLATE_600);
        doc.text(footerLeft, marginX, pageH - 7.8);
        doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 7.8, {
          align: 'right',
        });
      }

      const stamp = getElSalvadorDateString(new Date());
      const orientTag = orientation === 'landscape' ? 'horizontal' : 'vertical';
      doc.save(`reporte_emergencias_${orientTag}_${stamp}.pdf`);
      setDoneMsg(
        `Reporte PDF generado con éxito (${totalPages} páginas · ${orientTag} · ${fmtInt(summary.total)} registros analizados).`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo generar el archivo PDF.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="em-pdf-modal-title"
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Cabecera */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="em-pdf-modal-title" className="text-base font-semibold text-slate-900 truncate">
                Emitir Reporte Ejecutivo en PDF
              </h2>
              <p className="text-xs text-slate-500 tabular-nums truncate">
                {fmtInt(summary.total)} emergencias · {dateTimeRange.shortLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenConfigTab && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenConfigTab();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Sliders className="w-3.5 h-3.5" />
                Logos y encabezados
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
              aria-label="Cerrar generador de PDF"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Cuerpo en 2 columnas: Configuración + Vista previa ejecutiva */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Columna izquierda: Opciones del reporte */}
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Título del informe institucional
                </label>
                <input
                  type="text"
                  value={reportTitle}
                  onChange={(e) => setReportTitle(e.target.value)}
                  maxLength={95}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Subtítulo / Plan Operativo (opcional)
                </label>
                <input
                  type="text"
                  value={reportSubtitle}
                  onChange={(e) => setReportSubtitle(e.target.value)}
                  placeholder="Ej. PLAN OPERATIVO — CONSOLIDADO POR TURNO"
                  maxLength={95}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Orientación (Carta)
                  </label>
                  <select
                    value={orientation}
                    onChange={(e) => setOrientation(e.target.value as PdfOrientation)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="portrait">Vertical (Ejecutivo estándar)</option>
                    <option value="landscape">Horizontal (Tablas amplias)</option>
                  </select>
                </div>

                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={anonymizeAnnex}
                      onChange={(e) => setAnonymizeAnnex(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                      Anonimizar nombres
                    </span>
                  </label>
                </div>
              </div>
            </div>

            {/* Secciones a incluir */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800">
                  Secciones incluidas en el documento PDF
                </p>
                <span className="text-[11px] text-emerald-700 font-medium">
                  Paginación inteligente sin cortes
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    ['resumenKpis', 'Resumen Ejecutivo e Indicadores'],
                    ['evolucionMensual', 'Gráfico de Evolución Mensual'],
                    ['tiposEmergencia', 'Categorías y Top 20 Tipos'],
                    ['seccionales', 'Desempeño por Seccional'],
                    ['geografia', 'Departamentos y Top Distritos'],
                    ['demografia', 'Demografía (Género y Edades)'],
                    ['horarioYTurnos', 'Gráfico 24h, Turnos y Días'],
                    ['equipos', 'Top 15 Equipos / Unidades'],
                    ['anexoRegistros', 'Anexo: Muestra 100 registros'],
                  ] as Array<[keyof PdfSectionOptions, string]>
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-800"
                  >
                    <input
                      type="checkbox"
                      checked={sections[key]}
                      onChange={() => toggleSection(key)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Pregunta destacada: Punteo para Medios de Comunicación (sin IA / 0 tokens) */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 mt-0.5">
                    <Megaphone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      ¿Deseas incluir el Punteo y Guía para Medios de Comunicación?
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Genera automáticamente un punteo ejecutivo con cifras exactas, horarios críticos,
                      mensajes preventivos y cierre oficial para declaraciones (100% local, sin IA).
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-900 shrink-0 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={includeMediaBriefing}
                    onChange={(e) => setIncludeMediaBriefing(e.target.checked)}
                    className="rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600"
                  />
                  <span>{includeMediaBriefing ? 'Sí, incluir' : 'No incluir'}</span>
                </label>
              </div>

              {includeMediaBriefing && (
                <div className="space-y-2.5 pt-2 border-t border-emerald-200/70">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBriefingPreview((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:text-emerald-950 cursor-pointer"
                    >
                      {showBriefingPreview ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      {showBriefingPreview
                        ? 'Ocultar vista previa del punteo'
                        : `Ver punteo generado (${mediaBriefing.puntosClave.length} puntos)`}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyBriefing()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 rounded-md cursor-pointer"
                    >
                      {copiedBriefing ? (
                        <>
                          <Check className="w-3 h-3" />
                          Copiado para prensa
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copiar punteo
                        </>
                      )}
                    </button>
                  </div>

                  {showBriefingPreview && (
                    <div className="bg-white border border-emerald-200/80 rounded-lg p-3 space-y-2 max-h-52 overflow-y-auto text-[11px] text-slate-700 leading-relaxed">
                      <p className="font-semibold text-slate-900">{mediaBriefing.titularSugerido}</p>
                      <ul className="space-y-1.5 list-decimal pl-4">
                        {mediaBriefing.puntosClave.map((pt, idx) => (
                          <li key={idx}>
                            <strong className="text-slate-900">{pt.titulo}:</strong> {pt.texto}
                          </li>
                        ))}
                      </ul>
                      <p className="text-slate-600 pt-1 border-t border-slate-100">
                        {mediaBriefing.cierreInstitucional}
                      </p>
                    </div>
                  )}

                  <input
                    type="text"
                    value={extraBriefingNote}
                    onChange={(e) => setExtraBriefingNote(e.target.value)}
                    placeholder="Nota adicional opcional para el vocero (ej. nombre de operativo o mensaje especial)..."
                    className="w-full px-2.5 py-1.5 text-[11px] bg-white border border-emerald-200 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>
              )}
            </div>

            {configuredExtraPdfKeys.length > 0 && (
              <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer text-xs text-slate-800">
                <span>
                  Incluir <strong>{configuredExtraPdfKeys.length}</strong> campo(s) adicional(es) de
                  la API configurados en <em>Campos</em>
                </span>
                <input
                  type="checkbox"
                  checked={includeExtraFields}
                  onChange={(e) => setIncludeExtraFields(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
              </label>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Observaciones o conclusiones del analista (opcional)
              </label>
              <textarea
                rows={3}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Agrega comentarios operativos, recomendaciones o contexto del período para imprimirlos al final del informe..."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600 resize-none"
              />
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {errorMsg}
              </div>
            )}
            {doneMsg && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>{doneMsg}</span>
              </div>
            )}
          </div>

          {/* Columna derecha: Previsualización estructurada de portada con doble logo y horas */}
          <div className="lg:col-span-5">
            <div className="border border-slate-200 rounded-xl bg-slate-50 p-4 space-y-3 h-full">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Vista previa de portada
                </p>
                <span className="text-[11px] text-slate-500 font-medium">
                  {orientation === 'landscape' ? 'Horizontal' : 'Vertical'}
                </span>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
                <div
                  className="text-white p-3.5 flex items-center gap-3"
                  style={{ backgroundColor: reportConfig.pdfColorPrimario }}
                >
                  {reportConfig.mostrarLogoIzquierdo && (
                    <div className="w-10 h-10 rounded-md bg-white p-1 flex items-center justify-center shrink-0">
                      <img
                        src={effectiveLeftLogo}
                        alt="Logo izq"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                  )}
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <p className="text-[8.5px] font-semibold tracking-wider uppercase text-white/85 truncate">
                      {reportConfig.institucionNombre} · {reportConfig.subtituloInstitucional}
                    </p>
                    <p className="text-xs font-bold leading-snug truncate">
                      {reportTitle.trim() || reportConfig.pdfTitulo}
                    </p>
                    {reportSubtitle.trim() && (
                      <p className="text-[10px] text-white/90 truncate">{reportSubtitle.trim()}</p>
                    )}
                    <p className="text-[9.5px] text-white/80 tabular-nums truncate">
                      {dateTimeRange.shortLabel}
                    </p>
                  </div>
                  {hasRightLogo && (
                    <div className="w-10 h-10 rounded-md bg-white p-1 flex items-center justify-center shrink-0">
                      <img
                        src={reportConfig.logoDerechoUrl}
                        alt="Logo der"
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                  )}
                </div>

                <div className="p-3.5 space-y-3">
                  <div className="p-2 rounded-md bg-slate-50 border border-slate-200 text-[10px] text-slate-600 leading-relaxed">
                    {dateTimeRange.formalNote}
                    {dateTimeRange.hourFilterNote ? ` (${dateTimeRange.hourFilterNote})` : ''}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200">
                      <p className="text-[10px] text-slate-500">Total emergencias</p>
                      <p className="text-base font-bold text-slate-900 tabular-nums">
                        {fmtInt(summary.total)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200">
                      <p className="text-[10px] text-slate-500">Efectividad</p>
                      <p className="text-base font-bold text-emerald-700 tabular-nums">
                        {fmtPct(summary.tasaEfectividadPct)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200">
                      <p className="text-[10px] text-slate-500">Fallecidos / Recup.</p>
                      <p className="text-base font-bold text-rose-700 tabular-nums">
                        {fmtInt(summary.fallecidos)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200">
                      <p className="text-[10px] text-slate-500">Edad promedio</p>
                      <p className="text-base font-bold text-slate-900 tabular-nums">
                        {summary.edadPromedio !== null ? `${summary.edadPromedio.toFixed(1)} a.` : '—'}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-1">
                    <p className="text-[10px] font-semibold text-slate-700">Filtros aplicados:</p>
                    <ul className="space-y-0.5 text-[10px] text-slate-600">
                      {filterLines.slice(0, 6).map((line, i) => (
                        <li key={i} className="truncate">
                          • {line}
                        </li>
                      ))}
                      {filterLines.length > 6 && (
                        <li className="text-slate-400">+ {filterLines.length - 6} filtros adicionales</li>
                      )}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Pie del modal */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Los bloques y tablas se ajustan automáticamente a la siguiente página para evitar cortes.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={() => void handleGeneratePdf()}
              disabled={generating || summary.total === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {generating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Generando PDF...
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  Descargar Reporte PDF
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
