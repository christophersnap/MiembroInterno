import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  X,
  FileText,
  Download,
  CheckCircle2,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { formatFechaHoraSV, getElSalvadorDateString } from '../../utils/dateUtils';
import {
  ExecutiveEmergenciasSummary,
  EmergenciasFilterState,
  NormalizedEmergencia,
  describeActiveFilters,
  formatGeneroLabel,
} from '../../lib/emergenciasStats';

interface EmergenciasPdfReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  records: NormalizedEmergencia[];
  summary: ExecutiveEmergenciasSummary;
  filters: EmergenciasFilterState;
  issuedBy: string;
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

async function loadImageAsDataUrl(src: string): Promise<string | null> {
  if (!src) return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 3500);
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
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 160;
    canvas.height = img.naturalHeight || 160;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export default function EmergenciasPdfReportModal({
  isOpen,
  onClose,
  records,
  summary,
  filters,
  issuedBy,
}: EmergenciasPdfReportModalProps) {
  const { logos } = useSettings();

  const [reportTitle, setReportTitle] = useState(
    'Informe Estadístico de Emergencias Atendidas'
  );
  const [observations, setObservations] = useState('');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [anonymizeAnnex, setAnonymizeAnnex] = useState(true);
  const [sections, setSections] = useState<PdfSectionOptions>(DEFAULT_SECTIONS);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const filterLines = useMemo(() => describeActiveFilters(filters), [filters]);

  if (!isOpen) return null;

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
      const contentW = pageW - marginX * 2;
      const issuedAtText = formatFechaHoraSV(new Date());

      const GREEN_DARK: [number, number, number] = [4, 120, 87]; // #047857
      const GREEN_SOFT: [number, number, number] = [236, 253, 245];
      const SLATE_900: [number, number, number] = [15, 23, 42];
      const SLATE_600: [number, number, number] = [71, 85, 105];
      const SLATE_200: [number, number, number] = [226, 232, 240];
      const TEAL_700: [number, number, number] = [15, 118, 110];
      const RED_700: [number, number, number] = [185, 28, 28];

      let y = 14;

      const ensureSpace = (neededMm: number) => {
        if (y + neededMm > pageH - 18) {
          doc.addPage();
          y = 16;
        }
      };

      const drawSectionTitle = (num: string, title: string, subtitle?: string) => {
        ensureSpace(16);
        doc.setFillColor(...GREEN_DARK);
        doc.rect(marginX, y, 2.2, 5.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(...SLATE_900);
        doc.text(`${num}. ${title}`, marginX + 4.5, y + 4.2);
        y += 6.5;
        if (subtitle) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.setTextColor(...SLATE_600);
          doc.text(subtitle, marginX + 4.5, y + 1.5);
          y += 4.5;
        } else {
          y += 1.5;
        }
      };

      const getLastAutoTableY = (): number => {
        const last = (doc as any).lastAutoTable;
        return last && typeof last.finalY === 'number' ? last.finalY : y;
      };

      // --- ENCABEZADO INSTITUCIONAL ---
      doc.setFillColor(...GREEN_DARK);
      doc.roundedRect(marginX, y, contentW, 28, 2.5, 2.5, 'F');

      const logoDataUrl = await loadImageAsDataUrl(logos?.dashboard || '/logo.png');
      if (logoDataUrl) {
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(marginX + 4, y + 4, 20, 20, 2, 2, 'F');
        try {
          doc.addImage(logoDataUrl, 'PNG', marginX + 5.5, y + 5.5, 17, 17);
        } catch {
          // Si falla incrustación de PNG, continúa con emblema limpio
        }
      } else {
        // Emblema vectorial Cruz Verde de respaldo
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(marginX + 4, y + 4, 20, 20, 2, 2, 'F');
        doc.setFillColor(...GREEN_DARK);
        doc.rect(marginX + 11.5, y + 7.5, 5, 13, 'F');
        doc.rect(marginX + 7.5, y + 11.5, 13, 5, 'F');
      }

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('CRUZ VERDE SALVADOREÑA · CENTRO ESTADÍSTICO DE EMERGENCIAS', marginX + 28, y + 8.5);

      doc.setFontSize(13.5);
      const safeTitle = (reportTitle.trim() || 'Informe Estadístico de Emergencias').slice(0, 72);
      doc.text(safeTitle, marginX + 28, y + 15.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const periodText =
        summary.dateMin && summary.dateMax
          ? `Rango real de datos: ${summary.dateMin} al ${summary.dateMax} (${fmtInt(summary.activeDays)} días activos)`
          : 'Rango de datos según filtros aplicados';
      doc.text(periodText, marginX + 28, y + 21.2);
      doc.text(`Emitido: ${issuedAtText} (El Salvador) · Por: ${issuedBy || 'Sistema'}`, marginX + 28, y + 25.5);

      y += 32;

      // Caja de Alcance / Filtros Aplicados
      const filterSummaryText = filterLines.join('   |   ');
      const wrappedFilters = doc.splitTextToSize(`Alcance del reporte: ${filterSummaryText}`, contentW - 8);
      const filterBoxH = Math.max(10, wrappedFilters.length * 4 + 4.5);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(...SLATE_200);
      doc.roundedRect(marginX, y, contentW, filterBoxH, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...SLATE_600);
      doc.text(wrappedFilters, marginX + 4, y + 5.2);
      y += filterBoxH + 5;

      let secIdx = 1;

      // --- 1. RESUMEN EJECUTIVO & KPIs ---
      if (sections.resumenKpis) {
        drawSectionTitle(
          String(secIdx++),
          'Resumen Ejecutivo e Indicadores Clave',
          'Métricas operativas consolidadas sobre el total de emergencias filtradas'
        );

        const kpiCards = [
          {
            label: 'TOTAL EMERGENCIAS',
            value: fmtInt(summary.total),
            sub: `${summary.avgPerDay.toFixed(1)} prom./día · ${fmtInt(summary.activeDays)} días`,
            accent: GREEN_DARK,
          },
          {
            label: 'ATENCIONES EFECTIVAS',
            value: fmtInt(summary.atencionesEfectivas),
            sub: `${fmtPct(summary.tasaEfectividadPct)} efectividad · ${fmtInt(summary.noAtendidos + summary.falsasAlarmas)} no atend./falsa`,
            accent: TEAL_700,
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
        const cardH = 21;
        ensureSpace(cardH + 6);

        kpiCards.forEach((c, idx) => {
          const cx = marginX + idx * (cardW + gap);
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(...SLATE_200);
          doc.roundedRect(cx, y, cardW, cardH, 1.8, 1.8, 'FD');

          doc.setFillColor(...c.accent);
          doc.rect(cx, y, cardW, 1.4, 'F');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.8);
          doc.setTextColor(...SLATE_600);
          doc.text(c.label, cx + 3, y + 6);

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(13);
          doc.setTextColor(...SLATE_900);
          doc.text(c.value, cx + 3, y + 13);

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.8);
          doc.setTextColor(...SLATE_600);
          const subCut = doc.splitTextToSize(c.sub, cardW - 6);
          doc.text(subCut[0] || '', cx + 3, y + 18);
        });

        y += cardH + 5;

        // Hallazgos destacados en 2 columnas limpias
        const highlights = [
          `Tipo principal: ${summary.topTipo?.label || 'N/D'} (${fmtInt(summary.topTipo?.count || 0)} casos · ${fmtPct(summary.topTipo?.percentage || 0)})`,
          `Seccional líder: ${summary.topSeccional?.label || 'N/D'} (${fmtInt(summary.topSeccional?.count || 0)} servicios · ${fmtPct(summary.topSeccional?.percentage || 0)})`,
          `Departamento principal: ${summary.topDepartamento?.label || 'N/D'} (${fmtInt(summary.topDepartamento?.count || 0)} · ${fmtPct(summary.topDepartamento?.percentage || 0)})`,
          `Pico horario y día: ${summary.peakHour?.hora || 'N/D'} (${fmtInt(summary.peakHour?.total || 0)}) · Día pico: ${summary.peakDay?.label || 'N/D'}`,
          `Perfil demográfico: Hombre ${fmtPct(summary.hombrePct)} · Mujer ${fmtPct(summary.mujerPct)} · ND ${fmtPct(summary.ndGeneroPct)} · Edad prom.: ${summary.edadPromedio !== null ? `${summary.edadPromedio.toFixed(1)} años` : 'N/D'}`,
        ];

        ensureSpace(26);
        doc.setFillColor(...GREEN_SOFT);
        doc.setDrawColor(167, 243, 208);
        doc.roundedRect(marginX, y, contentW, highlights.length * 4.4 + 5, 1.8, 1.8, 'FD');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...SLATE_900);
        highlights.forEach((line, i) => {
          doc.text(`•  ${line}`, marginX + 4, y + 5 + i * 4.4);
        });
        y += highlights.length * 4.4 + 9;
      }

      // --- 2. EVOLUCIÓN MENSUAL (GRÁFICO VECTORIAL EN PDF) ---
      if (sections.evolucionMensual && summary.byMes.length > 0) {
        drawSectionTitle(
          String(secIdx++),
          'Comportamiento Mensual de Emergencias',
          'Volumen mensual de atenciones registradas en el período seleccionado'
        );
        const chartH = 34;
        ensureSpace(chartH + 14);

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

          doc.setFillColor(...GREEN_DARK);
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
        drawSectionTitle(
          String(secIdx++),
          'Desglose por Categoría Operativa y Tipo de Emergencia',
          `${summary.byTipo.length} tipos distintos clasificados en ${summary.byCategoria.length} categorías operativas`
        );

        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          head: [['Categoría Operativa', 'Emergencias', '% Total', 'Atenc. Efectivas', 'Fallecidos']],
          body: summary.byCategoria.map((c) => [
            c.label,
            fmtInt(c.count),
            fmtPct(c.percentage),
            fmtInt(c.pacientes),
            fmtInt(c.fallecidos),
          ]),
          styles: { fontSize: 8, cellPadding: 2.2, textColor: SLATE_900 },
          headStyles: { fillColor: GREEN_DARK, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 5;

        const topTiposTable = summary.byTipo.slice(0, 20);
        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          head: [['#', 'Tipo de Emergencia (Top 20)', 'Eventos', '% Total', 'Efectivas', 'Fallecidos']],
          body: topTiposTable.map((t, i) => [
            String(i + 1),
            t.label,
            fmtInt(t.count),
            fmtPct(t.percentage),
            fmtInt(t.pacientes),
            fmtInt(t.fallecidos),
          ]),
          styles: { fontSize: 7.6, cellPadding: 2, textColor: SLATE_900 },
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
        drawSectionTitle(
          String(secIdx++),
          'Volumen Operativo por Seccional',
          `${summary.bySeccional.length} seccionales con actividad en el período`
        );

        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          head: [['#', 'Seccional', 'Emergencias', '% Total', 'Atenc. Efectivas', 'Fallecidos']],
          body: summary.bySeccional.map((s, i) => [
            String(i + 1),
            s.label,
            fmtInt(s.count),
            fmtPct(s.percentage),
            fmtInt(s.pacientes),
            fmtInt(s.fallecidos),
          ]),
          styles: { fontSize: 7.8, cellPadding: 2, textColor: SLATE_900 },
          headStyles: { fillColor: GREEN_DARK, textColor: [255, 255, 255], fontStyle: 'bold' },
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
        drawSectionTitle(
          String(secIdx++),
          'Cobertura Geográfica: Departamentos y Principales Distritos',
          'Distribución territorial extraída del campo oficial DISTRITO/DEPTO'
        );

        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          head: [['Departamento', 'Emergencias', '% Total', 'Atenc. Efectivas', 'Fallecidos']],
          body: summary.byDepartamento.map((d) => [
            d.label,
            fmtInt(d.count),
            fmtPct(d.percentage),
            fmtInt(d.pacientes),
            fmtInt(d.fallecidos),
          ]),
          styles: { fontSize: 7.8, cellPadding: 2, textColor: SLATE_900 },
          headStyles: { fillColor: TEAL_700, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 5;

        const topDistritos = summary.byDistrito
          .filter((d) => !d.label.startsWith('Otros ('))
          .slice(0, 15);
        if (topDistritos.length > 0) {
          autoTable(doc, {
            startY: y,
            margin: { left: marginX, right: marginX },
            head: [['#', 'Distrito (Departamento) — Top 15', 'Emergencias', '% Total']],
            body: topDistritos.map((d, i) => [
              String(i + 1),
              d.label,
              fmtInt(d.count),
              fmtPct(d.percentage),
            ]),
            styles: { fontSize: 7.6, cellPadding: 2, textColor: SLATE_900 },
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
        drawSectionTitle(
          String(secIdx++),
          'Perfil Demográfico de Personas Atendidas',
          `Edad promedio válida: ${
            summary.edadPromedio !== null
              ? `${summary.edadPromedio.toFixed(1)} años (n=${fmtInt(summary.edadValidosCount)})`
              : 'Sin dato válido'
          }`
        );

        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          head: [['Género', 'Registros', '% Participación', 'Atenc. Efectivas', 'Fallecidos']],
          body: summary.byGenero.map((g) => [
            g.label,
            fmtInt(g.count),
            fmtPct(g.percentage),
            fmtInt(g.pacientes),
            fmtInt(g.fallecidos),
          ]),
          styles: { fontSize: 8, cellPadding: 2.2, textColor: SLATE_900 },
          headStyles: { fillColor: GREEN_DARK, textColor: [255, 255, 255], fontStyle: 'bold' },
          columnStyles: {
            1: { halign: 'right' },
            2: { halign: 'right' },
            3: { halign: 'right' },
            4: { halign: 'right' },
          },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
        y = getLastAutoTableY() + 5;

        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          head: [['Grupo Etario', 'Registros', '% Participación', 'Fallecidos']],
          body: summary.byGrupoEtario.map((g) => [
            g.label,
            fmtInt(g.count),
            fmtPct(g.percentage),
            fmtInt(g.fallecidos),
          ]),
          styles: { fontSize: 7.8, cellPadding: 2, textColor: SLATE_900 },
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
        drawSectionTitle(
          String(secIdx++),
          'Distribución Horaria (24h), Turnos y Días de la Semana',
          'Hora oficial de El Salvador (UTC-06:00) según FECHA DE SALIDA'
        );

        // Gráfico vectorial de 24 horas
        const chartH = 32;
        ensureSpace(chartH + 14);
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
            doc.setFillColor(...GREEN_DARK);
          } else {
            doc.setFillColor(...TEAL_700);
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

        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          head: [['Franja Horaria / Turno', 'Emergencias', '% Total', 'Día de la Semana', 'Emergencias', '% Total']],
          body: Array.from(
            { length: Math.max(summary.byFranja.length, summary.byDiaSemana.length) },
            (_, i) => {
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
            }
          ),
          styles: { fontSize: 7.6, cellPadding: 2, textColor: SLATE_900 },
          headStyles: { fillColor: GREEN_DARK, textColor: [255, 255, 255], fontStyle: 'bold' },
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
          drawSectionTitle(
            String(secIdx++),
            'Top 15 Equipos / Unidades con Mayor Despliegue',
            `${summary.equiposActivos} equipos/unidades registrados en el período`
          );

          autoTable(doc, {
            startY: y,
            margin: { left: marginX, right: marginX },
            head: [['#', 'Equipo / Unidad', 'Despachos', '% Total', 'Atenc. Efectivas']],
            body: topEquipos.map((e, i) => [
              String(i + 1),
              e.label,
              fmtInt(e.count),
              fmtPct(e.percentage),
              fmtInt(e.pacientes),
            ]),
            styles: { fontSize: 7.8, cellPadding: 2, textColor: SLATE_900 },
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

      // --- OBSERVACIONES INSTITUCIONALES ---
      if (observations.trim()) {
        drawSectionTitle(String(secIdx++), 'Observaciones y Conclusiones');
        const obsLines = doc.splitTextToSize(observations.trim(), contentW - 8);
        const obsH = obsLines.length * 4.5 + 6;
        ensureSpace(obsH + 4);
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
            : 'Incluye nombre del paciente según registro oficial'
        );

        const sample = records.slice(0, 100);
        const headRow = anonymizeAnnex
          ? ['Fecha / Hora', 'Tipo de Emergencia', 'Seccional', 'Depto / Distrito', 'Equipo', 'Gén. / Edad']
          : ['Fecha / Hora', 'Paciente', 'Tipo de Emergencia', 'Seccional', 'Depto / Distrito', 'Gén. / Edad'];

        const bodyRows = sample.map((r) => {
          const dtStr = `${r.fechaISO || '-'} ${r.hora24 || ''}`.trim();
          const locStr = r.distrito ? `${r.departamento} - ${r.distrito}` : r.departamento;
          const demoStr = `${formatGeneroLabel(r.genero).slice(0, 1)} / ${r.edadNum !== null ? r.edadNum : 'ND'}`;
          if (anonymizeAnnex) {
            return [dtStr, r.tipo, r.seccional, locStr, r.equipo || '-', demoStr];
          }
          return [dtStr, r.nombrePaciente || '-', r.tipo, r.seccional, locStr, demoStr];
        });

        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          head: [headRow],
          body: bodyRows,
          styles: { fontSize: 6.8, cellPadding: 1.6, textColor: SLATE_900 },
          headStyles: { fillColor: SLATE_900, textColor: [255, 255, 255], fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [248, 250, 252] },
        });
      }

      // --- PIE DE PÁGINA INSTITUCIONAL EN TODAS LAS PÁGINAS ---
      const totalPages = doc.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(...SLATE_200);
        doc.line(marginX, pageH - 12, pageW - marginX, pageH - 12);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...SLATE_600);
        doc.text(
          `Cruz Verde Salvadoreña · Centro Estadístico de Emergencias · Emitido ${issuedAtText}`,
          marginX,
          pageH - 7.8
        );
        doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 7.8, {
          align: 'right',
        });
      }

      const stamp = getElSalvadorDateString(new Date());
      doc.save(`reporte_emergencias_cruz_verde_${stamp}.pdf`);
      setDoneMsg(`Reporte PDF generado con éxito (${totalPages} páginas · ${fmtInt(summary.total)} registros analizados).`);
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
              <p className="text-xs text-slate-500 tabular-nums">
                Basado en {fmtInt(summary.total)} emergencias filtradas ({summary.dateMin || '—'} a {summary.dateMax || '—'})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            aria-label="Cerrar generador de PDF"
          >
            <X className="w-4 h-4" />
          </button>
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
                  maxLength={90}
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
                    onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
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
              <p className="text-xs font-semibold text-slate-800">
                Secciones incluidas en el documento PDF
              </p>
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

          {/* Columna derecha: Previsualización estructurada de portada */}
          <div className="lg:col-span-5">
            <div className="border border-slate-200 rounded-xl bg-slate-50 p-4 space-y-3 h-full">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Vista previa de portada
              </p>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
                <div className="bg-emerald-700 text-white p-4 space-y-1">
                  <p className="text-[9px] font-semibold tracking-wider uppercase text-emerald-100">
                    Cruz Verde Salvadoreña · Centro Estadístico
                  </p>
                  <p className="text-sm font-bold leading-snug">
                    {reportTitle.trim() || 'Informe Estadístico de Emergencias'}
                  </p>
                  <p className="text-[10px] text-emerald-100 tabular-nums">
                    {summary.dateMin || '—'} al {summary.dateMax || '—'} · Emitido por {issuedBy || 'Sistema'}
                  </p>
                </div>

                <div className="p-3.5 space-y-3">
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
            Descarga directa en formato vectorial (.pdf) lista para junta directiva o auditoría.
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
