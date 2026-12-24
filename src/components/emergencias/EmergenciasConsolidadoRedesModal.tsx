import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Download,
  Monitor,
  Smartphone,
  Sliders,
  CheckCircle2,
  Loader2,
  Sparkles,
  Image as ImageIcon,
} from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { formatFechaHoraSV, getElSalvadorDateString } from '../../utils/dateUtils';
import {
  EmergenciasFilterState,
  ExecutiveEmergenciasSummary,
  NormalizedEmergencia,
} from '../../lib/emergenciasStats';
import {
  ConsolidadoRedesData,
  EmergenciasReportConfig,
  REDES_COLOR_PRESETS,
  RedesImageFormat,
  RedesOrientation,
  computeConsolidadoRedesData,
  hexToRgba,
  hexToRgbTuple,
  isDarkHex,
} from '../../lib/emergenciasReportConfig';

interface EmergenciasConsolidadoRedesModalProps {
  isOpen: boolean;
  onClose: () => void;
  records: NormalizedEmergencia[];
  summary: ExecutiveEmergenciasSummary;
  filters: EmergenciasFilterState;
  reportConfig: EmergenciasReportConfig;
  onOpenConfigTab?: () => void;
}

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Plus Jakarta Sans", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

function fmtInt(n: number): string {
  return new Intl.NumberFormat('es-SV').format(Math.round(n));
}

function darkenHex(hex: string, amount = 0.22): string {
  const [r, g, b] = hexToRgbTuple(hex, [220, 38, 38]);
  const f = Math.max(0, 1 - amount);
  return `rgb(${Math.round(r * f)}, ${Math.round(g * f)}, ${Math.round(b * f)})`;
}

function loadCanvasImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = setTimeout(() => resolve(null), 4000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  fill: string,
  border: string,
  darkMode: boolean
) {
  ctx.save();
  ctx.shadowColor = darkMode ? 'rgba(0,0,0,0.32)' : 'rgba(15,23,42,0.05)';
  ctx.shadowBlur = darkMode ? 18 : 16;
  ctx.shadowOffsetY = 4;
  roundedRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundedRectPath(ctx, x, y, w, h, radius);
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  const clean = String(text || '').trim();
  if (!clean) return '';
  if (ctx.measureText(clean).width <= maxW) return clean;
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(clean.slice(0, mid) + '…').width <= maxW) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? clean.slice(0, lo) + '…' : '…';
}

function drawLogoBadge(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  fallbackColor: string,
  isLeftFallback: boolean,
  darkMode: boolean
) {
  ctx.save();
  ctx.shadowColor = darkMode ? 'rgba(0,0,0,0.35)' : 'rgba(15,23,42,0.08)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  roundedRectPath(ctx, x, y, size, size, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundedRectPath(ctx, x, y, size, size, 24);
  ctx.strokeStyle = darkMode ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.08)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  if (img) {
    const pad = size * 0.1;
    const inner = size - pad * 2;
    const ratio = Math.min(inner / Math.max(1, img.naturalWidth), inner / Math.max(1, img.naturalHeight));
    const dw = img.naturalWidth * ratio;
    const dh = img.naturalHeight * ratio;
    ctx.drawImage(img, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
  } else if (isLeftFallback) {
    // Emblema vectorial Cruz Verde de respaldo
    const cx = x + size / 2;
    const cy = y + size / 2;
    const arm = size * 0.22;
    const len = size * 0.62;
    ctx.save();
    ctx.fillStyle = fallbackColor;
    roundedRectPath(ctx, cx - arm / 2, cy - len / 2, arm, len, 6);
    ctx.fill();
    roundedRectPath(ctx, cx - len / 2, cy - arm / 2, len, arm, 6);
    ctx.fill();
    ctx.restore();
  }
}

function drawSemiGauge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  pct: number,
  color: string,
  trackColor: string,
  label: string,
  count: number,
  textColor: string,
  subTextColor: string
) {
  const clamped = Math.max(0, Math.min(100, pct));
  const lineW = Math.max(11, Math.round(radius * 0.24));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = lineW;

  // Track
  ctx.beginPath();
  ctx.arc(cx, cy, radius, Math.PI, Math.PI * 2, false);
  ctx.strokeStyle = trackColor;
  ctx.stroke();

  // Fill
  if (clamped > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI, Math.PI + (Math.PI * clamped) / 100, false);
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  // Value inside gauge
  ctx.textAlign = 'center';
  ctx.fillStyle = subTextColor;
  ctx.font = `700 ${Math.round(radius * 0.22)}px ${FONT_STACK}`;
  ctx.fillText(label, cx, cy - radius * 0.34);

  ctx.fillStyle = textColor;
  ctx.font = `800 ${Math.round(radius * 0.48)}px ${FONT_STACK}`;
  ctx.fillText(fmtInt(count), cx, cy + 4);

  ctx.fillStyle = color;
  ctx.font = `700 ${Math.round(radius * 0.22)}px ${FONT_STACK}`;
  ctx.fillText(`${clamped.toFixed(1)}%`, cx, cy + radius * 0.32);
  ctx.restore();
}

function drawRankingCard(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    title: string;
    rows: Array<{ label: string; count: number }>;
    maxRows: number;
    accent: string;
    cardBg: string;
    borderColor: string;
    textColor: string;
    subTextColor: string;
    darkMode: boolean;
    compact?: boolean;
  }
) {
  const {
    x,
    y,
    w,
    h,
    title,
    rows,
    maxRows,
    accent,
    cardBg,
    borderColor,
    textColor,
    subTextColor,
    darkMode,
    compact = false,
  } = opts;

  drawCard(ctx, x, y, w, h, 22, cardBg, borderColor, darkMode);

  const padX = compact ? 16 : 20;
  const padTop = compact ? 16 : 18;

  // Header dot + title
  ctx.save();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(x + padX + 5, y + padTop + 7, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.font = `700 ${compact ? 14 : 15}px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText(title, x + padX + 18, y + padTop + 12);

  ctx.fillStyle = subTextColor;
  ctx.font = `600 11px ${FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.fillText('CASOS', x + w - padX, y + padTop + 11);

  // Subtle divider
  const listTop = y + padTop + 26;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + padX, listTop - 4);
  ctx.lineTo(x + w - padX, listTop - 4);
  ctx.stroke();

  const slice = rows.slice(0, maxRows);
  const availH = h - (listTop - y) - 12;
  const rowH = slice.length > 0 ? Math.min(compact ? 30 : 32, availH / slice.length) : 28;
  const maxVal = Math.max(1, ...slice.map((r) => r.count));

  slice.forEach((item, idx) => {
    const ry = listTop + idx * rowH;
    const ratio = item.count / maxVal;
    const barW = Math.max(8, (w - padX * 2) * ratio);

    // Proportional soft heat bar
    roundedRectPath(ctx, x + padX, ry + 2, barW, rowH - 5, 8);
    ctx.fillStyle = hexToRgba(accent, darkMode ? 0.16 + ratio * 0.16 : 0.06 + ratio * 0.12);
    ctx.fill();

    // Label
    ctx.fillStyle = textColor;
    ctx.font = `600 ${compact ? 12.5 : 13}px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    const countStr = fmtInt(item.count);
    const countW = ctx.measureText(countStr).width + 16;
    const labelText = truncateText(ctx, item.label, w - padX * 2 - countW - 8);
    ctx.fillText(labelText, x + padX + 8, ry + rowH * 0.65);

    // Count
    ctx.fillStyle = textColor;
    ctx.font = `800 ${compact ? 13 : 13.5}px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillText(countStr, x + w - padX - 6, ry + rowH * 0.65);
  });

  if (slice.length === 0) {
    ctx.fillStyle = subTextColor;
    ctx.font = `500 13px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('Sin registros en este filtro', x + w / 2, listTop + availH / 2);
  }
  ctx.restore();
}

function drawHeroMetricCard(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    title: string;
    total: number;
    subs: Array<{ label: string; count: number }>;
    accent: string;
    cardBg: string;
    borderColor: string;
    textColor: string;
    subTextColor: string;
    darkMode: boolean;
    subCols?: number;
  }
) {
  const {
    x,
    y,
    w,
    h,
    title,
    total,
    subs,
    accent,
    cardBg,
    borderColor,
    textColor,
    subTextColor,
    darkMode,
    subCols,
  } = opts;

  drawCard(ctx, x, y, w, h, 24, cardBg, borderColor, darkMode);

  // Subtle colored accent strip at top
  ctx.save();
  roundedRectPath(ctx, x + 20, y + 14, 42, 5, 3);
  ctx.fillStyle = accent;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = subTextColor;
  ctx.font = `700 14px ${FONT_STACK}`;
  ctx.fillText(title.toUpperCase(), x + 20, y + 40);

  ctx.fillStyle = accent;
  ctx.font = `800 50px ${FONT_STACK}`;
  ctx.fillText(fmtInt(total), x + 20, y + 94);

  // Sub-tiles grid
  const cols = subCols || Math.min(subs.length, 4);
  const rowsCount = Math.ceil(subs.length / cols);
  const gridTop = y + 110;
  const gridH = h - 126;
  const gap = 10;
  const tileW = (w - 40 - gap * (cols - 1)) / cols;
  const tileH = (gridH - gap * (rowsCount - 1)) / rowsCount;

  subs.forEach((s, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const tx = x + 20 + col * (tileW + gap);
    const ty = gridTop + row * (tileH + gap);

    roundedRectPath(ctx, tx, ty, tileW, tileH, 14);
    ctx.fillStyle = hexToRgba(accent, darkMode ? 0.14 : 0.08);
    ctx.fill();

    ctx.strokeStyle = hexToRgba(accent, darkMode ? 0.25 : 0.16);
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = subTextColor;
    ctx.font = `600 11.5px ${FONT_STACK}`;
    const lbl = truncateText(ctx, s.label, tileW - 18);
    ctx.fillText(lbl, tx + 11, ty + Math.min(22, tileH * 0.42));

    ctx.fillStyle = textColor;
    ctx.font = `800 ${tileH < 52 ? 19 : 23}px ${FONT_STACK}`;
    ctx.fillText(fmtInt(s.count), tx + 11, ty + tileH - (tileH < 52 ? 10 : 12));
  });

  ctx.restore();
}

function drawMicroTile(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    title: string;
    value: number;
    caption: string;
    accent: string;
    cardBg: string;
    borderColor: string;
    textColor: string;
    subTextColor: string;
    darkMode: boolean;
    tinted?: boolean;
  }
) {
  const {
    x,
    y,
    w,
    h,
    title,
    value,
    caption,
    accent,
    cardBg,
    borderColor,
    textColor,
    subTextColor,
    darkMode,
    tinted = false,
  } = opts;

  const bg = tinted ? hexToRgba(accent, darkMode ? 0.22 : 0.12) : cardBg;
  const brd = tinted ? hexToRgba(accent, darkMode ? 0.45 : 0.35) : borderColor;
  drawCard(ctx, x, y, w, h, 20, bg, brd, darkMode);

  ctx.save();
  roundedRectPath(ctx, x + 16, y + 14, 30, 4.5, 2.5);
  ctx.fillStyle = accent;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = tinted ? accent : subTextColor;
  ctx.font = `700 12px ${FONT_STACK}`;
  ctx.fillText(truncateText(ctx, title.toUpperCase(), w - 32), x + 16, y + 39);

  ctx.fillStyle = tinted && !darkMode ? darkenHex(accent, 0.25) : textColor;
  ctx.font = `800 40px ${FONT_STACK}`;
  ctx.fillText(fmtInt(value), x + 16, y + 92);

  ctx.fillStyle = subTextColor;
  ctx.font = `600 11px ${FONT_STACK}`;
  ctx.fillText(truncateText(ctx, caption, w - 32), x + 16, y + h - 16);
  ctx.restore();
}

function drawFallecidosBar(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    total: number;
    subs: Array<{ label: string; count: number }>;
    bgColor: string;
    accentHero: string;
    darkMode: boolean;
  }
) {
  const { x, y, w, h, total, subs, bgColor, accentHero, darkMode } = opts;
  drawCard(ctx, x, y, w, h, 24, bgColor, 'rgba(255,255,255,0.12)', darkMode);

  ctx.save();
  // Left total block
  const leftW = Math.min(235, w * 0.25);
  roundedRectPath(ctx, x + 22, y + 18, 38, 4.5, 2.5);
  ctx.fillStyle = accentHero;
  ctx.fill();

  ctx.fillStyle = 'rgba(248,250,252,0.75)';
  ctx.font = `700 13px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('FALLECIDOS TOTAL', x + 22, y + 44);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 52px ${FONT_STACK}`;
  ctx.fillText(fmtInt(total), x + 22, y + 104);

  ctx.fillStyle = 'rgba(148,163,184,0.9)';
  ctx.font = `500 11.5px ${FONT_STACK}`;
  ctx.fillText('Incluye recuperaciones', x + 22, y + h - 18);

  // Vertical divider
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x + leftW, y + 22);
  ctx.lineTo(x + leftW, y + h - 22);
  ctx.stroke();

  // Right sub-metrics
  const rightX = x + leftW + 18;
  const rightW = w - leftW - 36;
  const colW = rightW / Math.max(1, subs.length);

  subs.forEach((s, idx) => {
    const sx = rightX + idx * colW;
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, y + 32);
      ctx.lineTo(sx, y + h - 32);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(203,213,225,0.85)';
    ctx.font = `600 12px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, s.label.toUpperCase(), colW - 14), sx + colW / 2, y + h * 0.42);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 32px ${FONT_STACK}`;
    ctx.fillText(fmtInt(s.count), sx + colW / 2, y + h * 0.74);
  });

  ctx.restore();
}

function drawCasosHeroPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  total: number,
  efectividadPct: number,
  accentHero: string,
  darkMode: boolean
) {
  ctx.save();
  ctx.shadowColor = hexToRgba(accentHero, darkMode ? 0.35 : 0.25);
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 6;
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, accentHero);
  grad.addColorStop(1, darkenHex(accentHero, 0.22));
  roundedRectPath(ctx, x, y, w, h, 24);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = `700 13px ${FONT_STACK}`;
  ctx.fillText('CASOS ATENDIDOS', x + w / 2, y + 30);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${h > 130 ? 58 : 48}px ${FONT_STACK}`;
  ctx.fillText(fmtInt(total), x + w / 2, y + (h > 130 ? 96 : 80));

  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `600 12px ${FONT_STACK}`;
  ctx.fillText(`${efectividadPct.toFixed(1)}% atención efectiva`, x + w / 2, y + h - 16);
  ctx.restore();
}

async function renderConsolidadoCanvas(
  canvas: HTMLCanvasElement,
  params: {
    orientation: RedesOrientation;
    data: ConsolidadoRedesData;
    config: EmergenciasReportConfig;
    title: string;
    subtitle: string;
    periodNote: string;
    leftLogoSrc: string;
    rightLogoSrc: string;
  }
) {
  const { orientation, data, config, title, subtitle, periodNote, leftLogoSrc, rightLogoSrc } = params;
  const W = orientation === 'horizontal' ? 1920 : 1080;
  const H = orientation === 'horizontal' ? 1080 : 1920;

  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const darkMode = isDarkHex(config.redesColorFondo);
  const borderColor = darkMode ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.08)';
  const trackColor = darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)';
  const updatedText = `Actualización: ${formatFechaHoraSV(new Date())} (El Salvador)`;

  const [leftImg, rightImg] = await Promise.all([
    config.mostrarLogoIzquierdo ? loadCanvasImage(leftLogoSrc) : Promise.resolve(null),
    config.mostrarLogoDerecho && rightLogoSrc ? loadCanvasImage(rightLogoSrc) : Promise.resolve(null),
  ]);

  // Fondo limpio tipo iOS
  ctx.fillStyle = config.redesColorFondo;
  ctx.fillRect(0, 0, W, H);

  // Detalle ambiental superior muy sutil
  const topWash = ctx.createLinearGradient(0, 0, 0, 260);
  topWash.addColorStop(0, hexToRgba(config.redesColorPrimario, darkMode ? 0.14 : 0.06));
  topWash.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topWash;
  ctx.fillRect(0, 0, W, 260);

  const hasRight = Boolean(config.mostrarLogoDerecho && rightImg);

  if (orientation === 'horizontal') {
    // =========================================================================
    // LAYOUT HORIZONTAL 1920 x 1080 (16:9 · Facebook, X, Web, Pantalla)
    // =========================================================================
    const pad = 24;
    const gap = 16;

    // --- HEADER (y=20, h=122) ---
    const headY = 20;
    const headH = 122;
    const logoSize = 108;
    const logoY = headY + (headH - logoSize) / 2;

    if (config.mostrarLogoIzquierdo) {
      drawLogoBadge(ctx, leftImg, pad, logoY, logoSize, config.redesColorPrimario, true, darkMode);
    }

    if (hasRight) {
      drawLogoBadge(
        ctx,
        rightImg,
        W - pad - logoSize,
        logoY,
        logoSize,
        config.redesColorSecundario,
        false,
        darkMode
      );
    }

    // Hero pill CASOS ATENDIDOS a la derecha del centro (antes del logo derecho)
    const heroW = 286;
    const heroH = 108;
    const heroX = hasRight ? W - pad - logoSize - 20 - heroW : W - pad - heroW;
    drawCasosHeroPill(
      ctx,
      heroX,
      logoY,
      heroW,
      heroH,
      data.totalCasos,
      data.efectividadPct,
      config.redesColorAcentoHero,
      darkMode
    );

    // Títulos institucionales en zona centro-izquierda
    const titleStartX = config.mostrarLogoIzquierdo ? pad + logoSize + 24 : pad;
    const titleMaxW = Math.max(360, heroX - titleStartX - 24);

    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = config.redesColorPrimario;
    ctx.font = `800 14px ${FONT_STACK}`;
    ctx.fillText(
      truncateText(
        ctx,
        `${config.institucionNombre || 'CRUZ VERDE SALVADOREÑA'} · ${config.subtituloInstitucional || 'CENTRO ESTADÍSTICO DE EMERGENCIAS'}`.toUpperCase(),
        titleMaxW
      ),
      titleStartX,
      headY + 26
    );

    ctx.fillStyle = config.redesColorTexto;
    ctx.font = `800 34px ${FONT_STACK}`;
    ctx.fillText(
      truncateText(ctx, title || config.redesTitulo, titleMaxW),
      titleStartX,
      headY + 67
    );

    // Pill de Plan Operativo + Rango de fecha/horas
    const subStr = subtitle.trim() || config.redesSubtitulo;
    let chipEndX = titleStartX;
    if (subStr) {
      ctx.font = `700 13px ${FONT_STACK}`;
      const chipText = truncateText(ctx, subStr.toUpperCase(), titleMaxW * 0.55);
      const chipW = ctx.measureText(chipText).width + 24;
      roundedRectPath(ctx, titleStartX, headY + 80, chipW, 28, 14);
      ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.22 : 0.12);
      ctx.fill();
      ctx.fillStyle = config.redesColorPrimario;
      ctx.fillText(chipText, titleStartX + 12, headY + 99);
      chipEndX = titleStartX + chipW + 14;
    }

    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `600 13px ${FONT_STACK}`;
    const remainingW = Math.max(120, titleStartX + titleMaxW - chipEndX);
    ctx.fillText(
      truncateText(ctx, `${data.dateRange.shortLabel}  ·  ${updatedText}`, remainingW),
      chipEndX,
      headY + 99
    );
    ctx.restore();

    // --- CUERPO PRINCIPAL (y=156, h=784) ---
    const bodyY = 156;
    const bodyH = 784;
    const leftColW = 424;
    const rightColW = 468;
    const centerColX = pad + leftColW + gap;
    const centerColW = W - pad * 2 - leftColW - rightColW - gap * 2;
    const rightColX = centerColX + centerColW + gap;

    // 1) COLUMNA IZQUIERDA: Género + Seccionales + Departamentos
    let ly = bodyY;
    if (config.redesMostrarGenero) {
      const genH = 186;
      drawCard(ctx, pad, ly, leftColW, genH, 22, config.redesColorTarjeta, borderColor, darkMode);
      ctx.save();
      ctx.fillStyle = config.redesColorTexto;
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.textAlign = 'left';
      ctx.fillText('CASOS POR GÉNERO', pad + 20, ly + 30);
      if (data.ndGenero > 0) {
        ctx.fillStyle = config.redesColorTextoSecundario;
        ctx.font = `600 11.5px ${FONT_STACK}`;
        ctx.textAlign = 'right';
        ctx.fillText(`ND: ${fmtInt(data.ndGenero)}`, pad + leftColW - 20, ly + 29);
      }
      ctx.restore();

      drawSemiGauge(
        ctx,
        pad + leftColW * 0.27,
        ly + 132,
        64,
        data.mujeresPct,
        config.redesColorSecundario,
        trackColor,
        'MUJERES',
        data.mujeres,
        config.redesColorTexto,
        config.redesColorTextoSecundario
      );
      drawSemiGauge(
        ctx,
        pad + leftColW * 0.73,
        ly + 132,
        64,
        data.hombresPct,
        config.redesColorPrimario,
        trackColor,
        'HOMBRES',
        data.hombres,
        config.redesColorTexto,
        config.redesColorTextoSecundario
      );
      ly += genH + gap;
    }

    const leftRemH = bodyY + bodyH - ly;
    if (config.redesMostrarSeccionales && config.redesMostrarDepartamentos) {
      const seccH = Math.round((leftRemH - gap) * 0.54);
      const deptoH = leftRemH - gap - seccH;
      drawRankingCard(ctx, {
        x: pad,
        y: ly,
        w: leftColW,
        h: seccH,
        title: 'SECCIONALES',
        rows: data.topSeccionales,
        maxRows: 9,
        accent: config.redesColorPrimario,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
      drawRankingCard(ctx, {
        x: pad,
        y: ly + seccH + gap,
        w: leftColW,
        h: deptoH,
        title: 'DEPARTAMENTOS',
        rows: data.topDepartamentos,
        maxRows: 7,
        accent: config.redesColorSecundario,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    } else if (config.redesMostrarSeccionales) {
      drawRankingCard(ctx, {
        x: pad,
        y: ly,
        w: leftColW,
        h: leftRemH,
        title: 'SECCIONALES',
        rows: data.topSeccionales,
        maxRows: 14,
        accent: config.redesColorPrimario,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    } else if (config.redesMostrarDepartamentos) {
      drawRankingCard(ctx, {
        x: pad,
        y: ly,
        w: leftColW,
        h: leftRemH,
        title: 'DEPARTAMENTOS',
        rows: data.topDepartamentos,
        maxRows: 14,
        accent: config.redesColorSecundario,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    }

    // 2) COLUMNA CENTRAL: Bento Principal
    const halfCenterW = (centerColW - gap) / 2;
    const row1H = config.redesMostrarFallecidos ? 242 : 274;
    const row2H = config.redesMostrarFallecidos ? 176 : 210;
    const row3H = config.redesMostrarFallecidos ? 156 : 186;
    const row4H = config.redesMostrarFallecidos ? bodyH - row1H - row2H - row3H - gap * 3 : 0;

    // Fila 1: Accidentes de Tránsito + Emergencias Médicas
    drawHeroMetricCard(ctx, {
      x: centerColX,
      y: bodyY,
      w: halfCenterW,
      h: row1H,
      title: 'Accidentes de Tránsito',
      total: data.transitoTotal,
      subs: data.transitoSubs,
      accent: config.redesColorPrimario,
      cardBg: config.redesColorTarjeta,
      borderColor,
      textColor: config.redesColorTexto,
      subTextColor: config.redesColorTextoSecundario,
      darkMode,
      subCols: 3,
    });

    drawHeroMetricCard(ctx, {
      x: centerColX + halfCenterW + gap,
      y: bodyY,
      w: halfCenterW,
      h: row1H,
      title: 'Emergencias Médicas',
      total: data.medicasTotal,
      subs: data.medicasSubs,
      accent: config.redesColorSecundario,
      cardBg: config.redesColorTarjeta,
      borderColor,
      textColor: config.redesColorTexto,
      subTextColor: config.redesColorTextoSecundario,
      darkMode,
      subCols: 2,
    });

    // Fila 2: Rescates (horizontal panorámico con total + 5 sub-tiles)
    const row2Y = bodyY + row1H + gap;
    drawCard(ctx, centerColX, row2Y, centerColW, row2H, 24, config.redesColorTarjeta, borderColor, darkMode);
    ctx.save();
    const resLeftW = 210;
    roundedRectPath(ctx, centerColX + 20, row2Y + 16, 42, 5, 3);
    ctx.fillStyle = config.redesColorPrimario;
    ctx.fill();
    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `700 14px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.fillText('RESCATES', centerColX + 20, row2Y + 44);
    ctx.fillStyle = config.redesColorPrimario;
    ctx.font = `800 54px ${FONT_STACK}`;
    ctx.fillText(fmtInt(data.rescatesTotal), centerColX + 20, row2Y + 106);
    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `600 11.5px ${FONT_STACK}`;
    ctx.fillText('Operaciones técnicas', centerColX + 20, row2Y + row2H - 22);

    const resGridX = centerColX + resLeftW;
    const resGridW = centerColW - resLeftW - 20;
    const resGap = 10;
    const resTileW = (resGridW - resGap * (data.rescatesSubs.length - 1)) / data.rescatesSubs.length;
    const resTileH = row2H - 36;

    data.rescatesSubs.forEach((s, i) => {
      const rx = resGridX + i * (resTileW + resGap);
      const ry = row2Y + 18;
      roundedRectPath(ctx, rx, ry, resTileW, resTileH, 16);
      ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.14 : 0.08);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.25 : 0.15);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = config.redesColorTextoSecundario;
      ctx.font = `700 12px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, s.label.toUpperCase(), resTileW - 14), rx + resTileW / 2, ry + 42);

      ctx.fillStyle = config.redesColorTexto;
      ctx.font = `800 38px ${FONT_STACK}`;
      ctx.fillText(fmtInt(s.count), rx + resTileW / 2, ry + resTileH - 34);
    });
    ctx.restore();

    // Fila 3: 5 Micro-tarjetas Operativas (Ginecoobstétrico, Servicio Social/Amb, Incendios, Monitoreo, Falsa Alarma)
    const row3Y = row2Y + row2H + gap;
    const microGap = 12;
    const microW = (centerColW - microGap * 4) / 5;
    const microItems = [
      {
        title: 'Ginecoobstétrico',
        value: data.ginecoobstetrico,
        caption: 'Atención materna',
        accent: config.redesColorSecundario,
        tinted: false,
      },
      {
        title: 'Serv. Social / Amb.',
        value: data.servicioSocialYAmbulancia,
        caption: `Amb ${fmtInt(data.ambulanciasCount)} · Soc ${fmtInt(data.servicioSocialCount)}`,
        accent: config.redesColorPrimario,
        tinted: false,
      },
      {
        title: 'Incendios',
        value: data.incendiosTotal,
        caption: `Est ${data.incendiosSubs[0].count} · For ${data.incendiosSubs[1].count} · Veh ${data.incendiosSubs[2].count}`,
        accent: config.redesColorAcentoHero,
        tinted: false,
      },
      {
        title: 'Monitoreo / Riesgos',
        value: data.monitoreoYRiesgos,
        caption: 'Lluvias, árboles, evac.',
        accent: config.redesColorPrimario,
        tinted: false,
      },
      {
        title: 'Falsa Alarma',
        value: data.falsaAlarma,
        caption: 'Llamadas sin incidente',
        accent: config.redesColorAlerta,
        tinted: true,
      },
    ];

    microItems.forEach((m, idx) => {
      drawMicroTile(ctx, {
        x: centerColX + idx * (microW + microGap),
        y: row3Y,
        w: microW,
        h: row3H,
        title: m.title,
        value: m.value,
        caption: m.caption,
        accent: m.accent,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
        tinted: m.tinted,
      });
    });

    // Fila 4: Barra Oscura FALLECIDOS TOTAL
    if (config.redesMostrarFallecidos && row4H > 90) {
      const row4Y = row3Y + row3H + gap;
      drawFallecidosBar(ctx, {
        x: centerColX,
        y: row4Y,
        w: centerColW,
        h: row4H,
        total: data.fallecidosTotal,
        subs: data.fallecidosSubs,
        bgColor: config.redesColorFallecidosBg,
        accentHero: config.redesColorAcentoHero,
        darkMode,
      });
    }

    // 3) COLUMNA DERECHA: Top Equipos / Ambulancias + Top Tipos de Emergencia
    if (config.redesMostrarEquipos && config.redesMostrarTipos) {
      const halfRightH = (bodyH - gap) / 2;
      drawRankingCard(ctx, {
        x: rightColX,
        y: bodyY,
        w: rightColW,
        h: halfRightH,
        title: 'EQUIPOS / AMBULANCIAS',
        rows: data.topEquipos,
        maxRows: 10,
        accent: config.redesColorPrimario,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
      drawRankingCard(ctx, {
        x: rightColX,
        y: bodyY + halfRightH + gap,
        w: rightColW,
        h: halfRightH,
        title: 'TIPOS DE EMERGENCIA (TOP)',
        rows: data.topTipos,
        maxRows: 10,
        accent: config.redesColorSecundario,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    } else if (config.redesMostrarEquipos) {
      drawRankingCard(ctx, {
        x: rightColX,
        y: bodyY,
        w: rightColW,
        h: bodyH,
        title: 'EQUIPOS / AMBULANCIAS',
        rows: data.topEquipos,
        maxRows: 15,
        accent: config.redesColorPrimario,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    } else if (config.redesMostrarTipos) {
      drawRankingCard(ctx, {
        x: rightColX,
        y: bodyY,
        w: rightColW,
        h: bodyH,
        title: 'TIPOS DE EMERGENCIA (TOP)',
        rows: data.topTipos,
        maxRows: 15,
        accent: config.redesColorSecundario,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    }

    // --- PIE INSTITUCIONAL (y=956, h=104) ---
    const footY = 956;
    const footH = 104;
    drawCard(ctx, pad, footY, W - pad * 2, footH, 22, config.redesColorTarjeta, borderColor, darkMode);

    // Izquierda: Línea de Emergencias + Web + Fuente
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = config.redesColorPrimario;
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillText('EMERGENCIAS 24/7', pad + 24, footY + 28);

    const phoneText = config.redesTelefonoEmergencia || '2284-5792';
    roundedRectPath(ctx, pad + 24, footY + 35, 198, 40, 12);
    ctx.fillStyle = config.redesColorAcentoHero;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 24px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText(phoneText, pad + 24 + 99, footY + 63);

    ctx.textAlign = 'left';
    ctx.fillStyle = config.redesColorTexto;
    ctx.font = `700 13px ${FONT_STACK}`;
    ctx.fillText(config.redesSitioWeb || 'www.cruzverdesv.org', pad + 236, footY + 53);
    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `500 11.5px ${FONT_STACK}`;
    ctx.fillText(config.redesFuente || 'Fuente: Cruz Verde Salvadoreña', pad + 236, footY + 72);

    // Centro: Nota oficial de período (con fechas y horas exactas)
    const noteBoxX = pad + 470;
    const noteBoxW = W - pad * 2 - 470 - 440;
    roundedRectPath(ctx, noteBoxX, footY + 18, noteBoxW, footH - 36, 16);
    ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.14 : 0.06);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = config.redesColorTexto;
    ctx.font = `700 13.5px ${FONT_STACK}`;
    ctx.fillText(
      truncateText(ctx, `NOTA: ${periodNote}`, noteBoxW - 36),
      noteBoxX + noteBoxW / 2,
      footY + 47
    );
    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `600 12px ${FONT_STACK}`;
    const subNote = data.dateRange.hourFilterNote
      ? `${data.dateRange.hourFilterNote}  ·  ${updatedText}`
      : updatedText;
    ctx.fillText(truncateText(ctx, subNote, noteBoxW - 36), noteBoxX + noteBoxW / 2, footY + 70);

    // Derecha: Redes Sociales
    const socX = W - pad - 410;
    ctx.textAlign = 'left';
    ctx.fillStyle = config.redesColorPrimario;
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillText('SÍGUENOS EN REDES OFICIALES', socX, footY + 28);

    const socials = [
      { tag: 'X', val: config.redesTwitter },
      { tag: 'FB', val: config.redesFacebook },
      { tag: 'IG', val: config.redesInstagram },
    ].filter((s) => s.val.trim());

    socials.forEach((s, idx) => {
      const sy = footY + 46 + idx * 20;
      roundedRectPath(ctx, socX, sy - 12, 26, 16, 5);
      ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.25 : 0.14);
      ctx.fill();
      ctx.fillStyle = config.redesColorPrimario;
      ctx.font = `800 9.5px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(s.tag, socX + 13, sy - 1);

      ctx.textAlign = 'left';
      ctx.fillStyle = config.redesColorTexto;
      ctx.font = `600 12.5px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, s.val, 350), socX + 34, sy);
    });
    ctx.restore();
  } else {
    // =========================================================================
    // LAYOUT VERTICAL 1080 x 1920 (9:16 · Stories, Reels, WhatsApp, TikTok)
    // =========================================================================
    const pad = 28;
    const gap = 16;
    const cw = W - pad * 2; // 1024px

    // --- HEADER (y=24, h=158) ---
    const headY = 24;
    const headH = 158;
    const logoSize = 114;
    const logoY = headY + 14;

    if (config.mostrarLogoIzquierdo) {
      drawLogoBadge(ctx, leftImg, pad, logoY, logoSize, config.redesColorPrimario, true, darkMode);
    }
    if (hasRight) {
      drawLogoBadge(
        ctx,
        rightImg,
        W - pad - logoSize,
        logoY,
        logoSize,
        config.redesColorSecundario,
        false,
        darkMode
      );
    }

    const centerTextW = cw - (config.mostrarLogoIzquierdo ? logoSize + 24 : 0) - (hasRight ? logoSize + 24 : 0);
    const centerTextX =
      config.mostrarLogoIzquierdo && hasRight
        ? W / 2
        : config.mostrarLogoIzquierdo
        ? pad + logoSize + 24 + centerTextW / 2
        : W / 2;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = config.redesColorPrimario;
    ctx.font = `800 13.5px ${FONT_STACK}`;
    ctx.fillText(
      truncateText(ctx, (config.institucionNombre || 'CRUZ VERDE SALVADOREÑA').toUpperCase(), centerTextW),
      centerTextX,
      headY + 34
    );

    ctx.fillStyle = config.redesColorTexto;
    ctx.font = `800 31px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, title || config.redesTitulo, centerTextW), centerTextX, headY + 76);

    const subStr = subtitle.trim() || config.redesSubtitulo;
    if (subStr) {
      ctx.font = `700 13px ${FONT_STACK}`;
      const chipText = truncateText(ctx, subStr.toUpperCase(), centerTextW - 30);
      const chipW = ctx.measureText(chipText).width + 28;
      roundedRectPath(ctx, centerTextX - chipW / 2, headY + 90, chipW, 28, 14);
      ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.24 : 0.12);
      ctx.fill();
      ctx.fillStyle = config.redesColorPrimario;
      ctx.fillText(chipText, centerTextX, headY + 109);
    }

    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `600 13px ${FONT_STACK}`;
    ctx.fillText(
      truncateText(ctx, `${data.dateRange.shortLabel}  ·  ${updatedText}`, cw),
      W / 2,
      headY + 148
    );
    ctx.restore();

    // --- FILA HERO: CASOS ATENDIDOS + CASOS POR GÉNERO (y=198, h=172) ---
    let cy = headY + headH + gap;
    const heroRowH = 172;
    if (config.redesMostrarGenero) {
      const heroW = 420;
      const genW = cw - heroW - gap;
      drawCasosHeroPill(
        ctx,
        pad,
        cy,
        heroW,
        heroRowH,
        data.totalCasos,
        data.efectividadPct,
        config.redesColorAcentoHero,
        darkMode
      );

      drawCard(ctx, pad + heroW + gap, cy, genW, heroRowH, 24, config.redesColorTarjeta, borderColor, darkMode);
      ctx.save();
      ctx.fillStyle = config.redesColorTexto;
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.textAlign = 'left';
      ctx.fillText('CASOS POR GÉNERO', pad + heroW + gap + 20, cy + 28);
      if (data.ndGenero > 0) {
        ctx.fillStyle = config.redesColorTextoSecundario;
        ctx.font = `600 11.5px ${FONT_STACK}`;
        ctx.textAlign = 'right';
        ctx.fillText(`ND: ${fmtInt(data.ndGenero)}`, pad + cw - 20, cy + 28);
      }
      ctx.restore();

      drawSemiGauge(
        ctx,
        pad + heroW + gap + genW * 0.27,
        cy + 124,
        62,
        data.mujeresPct,
        config.redesColorSecundario,
        trackColor,
        'MUJERES',
        data.mujeres,
        config.redesColorTexto,
        config.redesColorTextoSecundario
      );
      drawSemiGauge(
        ctx,
        pad + heroW + gap + genW * 0.73,
        cy + 124,
        62,
        data.hombresPct,
        config.redesColorPrimario,
        trackColor,
        'HOMBRES',
        data.hombres,
        config.redesColorTexto,
        config.redesColorTextoSecundario
      );
    } else {
      drawCasosHeroPill(
        ctx,
        pad,
        cy,
        cw,
        heroRowH,
        data.totalCasos,
        data.efectividadPct,
        config.redesColorAcentoHero,
        darkMode
      );
    }
    cy += heroRowH + gap;

    // --- FILA 2: Accidentes de Tránsito + Emergencias Médicas (h=242) ---
    const halfW = (cw - gap) / 2;
    const mainRowH = 242;
    drawHeroMetricCard(ctx, {
      x: pad,
      y: cy,
      w: halfW,
      h: mainRowH,
      title: 'Accidentes de Tránsito',
      total: data.transitoTotal,
      subs: data.transitoSubs,
      accent: config.redesColorPrimario,
      cardBg: config.redesColorTarjeta,
      borderColor,
      textColor: config.redesColorTexto,
      subTextColor: config.redesColorTextoSecundario,
      darkMode,
      subCols: 3,
    });
    drawHeroMetricCard(ctx, {
      x: pad + halfW + gap,
      y: cy,
      w: halfW,
      h: mainRowH,
      title: 'Emergencias Médicas',
      total: data.medicasTotal,
      subs: data.medicasSubs,
      accent: config.redesColorSecundario,
      cardBg: config.redesColorTarjeta,
      borderColor,
      textColor: config.redesColorTexto,
      subTextColor: config.redesColorTextoSecundario,
      darkMode,
      subCols: 2,
    });
    cy += mainRowH + gap;

    // --- FILA 3: Rescates (h=168) ---
    const resH = 168;
    drawCard(ctx, pad, cy, cw, resH, 24, config.redesColorTarjeta, borderColor, darkMode);
    ctx.save();
    const resLeftW = 216;
    roundedRectPath(ctx, pad + 20, cy + 16, 42, 5, 3);
    ctx.fillStyle = config.redesColorPrimario;
    ctx.fill();
    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `700 14px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.fillText('RESCATES', pad + 20, cy + 44);
    ctx.fillStyle = config.redesColorPrimario;
    ctx.font = `800 54px ${FONT_STACK}`;
    ctx.fillText(fmtInt(data.rescatesTotal), pad + 20, cy + 104);
    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `600 11.5px ${FONT_STACK}`;
    ctx.fillText('Operaciones técnicas', pad + 20, cy + resH - 22);

    const resGridX = pad + resLeftW;
    const resGridW = cw - resLeftW - 20;
    const resGap = 10;
    const resTileW = (resGridW - resGap * (data.rescatesSubs.length - 1)) / data.rescatesSubs.length;
    const resTileH = resH - 36;

    data.rescatesSubs.forEach((s, i) => {
      const rx = resGridX + i * (resTileW + resGap);
      const ry = cy + 18;
      roundedRectPath(ctx, rx, ry, resTileW, resTileH, 16);
      ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.14 : 0.08);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.25 : 0.15);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = config.redesColorTextoSecundario;
      ctx.font = `700 12px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, s.label.toUpperCase(), resTileW - 12), rx + resTileW / 2, ry + 40);

      ctx.fillStyle = config.redesColorTexto;
      ctx.font = `800 36px ${FONT_STACK}`;
      ctx.fillText(fmtInt(s.count), rx + resTileW / 2, ry + resTileH - 32);
    });
    ctx.restore();
    cy += resH + gap;

    // --- FILA 4: 5 Micro-tarjetas Operativas (h=158) ---
    const microH = 158;
    const microGap = 12;
    const microW = (cw - microGap * 4) / 5;
    const microItems = [
      {
        title: 'Ginecoobst.',
        value: data.ginecoobstetrico,
        caption: 'Atención materna',
        accent: config.redesColorSecundario,
        tinted: false,
      },
      {
        title: 'Serv. Social',
        value: data.servicioSocialYAmbulancia,
        caption: `Amb ${fmtInt(data.ambulanciasCount)} · Soc ${fmtInt(data.servicioSocialCount)}`,
        accent: config.redesColorPrimario,
        tinted: false,
      },
      {
        title: 'Incendios',
        value: data.incendiosTotal,
        caption: `E ${data.incendiosSubs[0].count} · F ${data.incendiosSubs[1].count} · V ${data.incendiosSubs[2].count}`,
        accent: config.redesColorAcentoHero,
        tinted: false,
      },
      {
        title: 'Monitoreo',
        value: data.monitoreoYRiesgos,
        caption: 'Riesgos y lluvias',
        accent: config.redesColorPrimario,
        tinted: false,
      },
      {
        title: 'Falsa Alarma',
        value: data.falsaAlarma,
        caption: 'Sin incidente',
        accent: config.redesColorAlerta,
        tinted: true,
      },
    ];

    microItems.forEach((m, idx) => {
      drawMicroTile(ctx, {
        x: pad + idx * (microW + microGap),
        y: cy,
        w: microW,
        h: microH,
        title: m.title,
        value: m.value,
        caption: m.caption,
        accent: m.accent,
        cardBg: config.redesColorTarjeta,
        borderColor,
        textColor: config.redesColorTexto,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
        tinted: m.tinted,
      });
    });
    cy += microH + gap;

    // --- FILA 5: FALLECIDOS TOTAL (h=144) ---
    if (config.redesMostrarFallecidos) {
      const fallH = 144;
      drawFallecidosBar(ctx, {
        x: pad,
        y: cy,
        w: cw,
        h: fallH,
        total: data.fallecidosTotal,
        subs: data.fallecidosSubs,
        bgColor: config.redesColorFallecidosBg,
        accentHero: config.redesColorAcentoHero,
        darkMode,
      });
      cy += fallH + gap;
    }

    // --- FILA 6: RANKINGS BENTO GRID (hasta el pie) ---
    const footH = 176;
    const footY = H - pad - footH;
    const rankingsAvailH = footY - cy - gap;

    const visibleRankings: Array<{ title: string; rows: Array<{ label: string; count: number }>; accent: string }> = [];
    if (config.redesMostrarSeccionales) {
      visibleRankings.push({ title: 'SECCIONALES', rows: data.topSeccionales, accent: config.redesColorPrimario });
    }
    if (config.redesMostrarDepartamentos) {
      visibleRankings.push({ title: 'DEPARTAMENTOS', rows: data.topDepartamentos, accent: config.redesColorSecundario });
    }
    if (config.redesMostrarEquipos) {
      visibleRankings.push({ title: 'EQUIPOS / AMBULANCIAS', rows: data.topEquipos, accent: config.redesColorPrimario });
    }
    if (config.redesMostrarTipos) {
      visibleRankings.push({ title: 'TIPOS DE EMERGENCIA (TOP)', rows: data.topTipos, accent: config.redesColorSecundario });
    }

    if (visibleRankings.length > 0 && rankingsAvailH > 140) {
      const cols = visibleRankings.length === 1 ? 1 : 2;
      const rowsCnt = Math.ceil(visibleRankings.length / cols);
      const cellW = (cw - gap * (cols - 1)) / cols;
      const cellH = (rankingsAvailH - gap * (rowsCnt - 1)) / rowsCnt;
      const maxListRows = Math.max(5, Math.min(12, Math.floor((cellH - 54) / 31)));

      visibleRankings.forEach((rk, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        drawRankingCard(ctx, {
          x: pad + col * (cellW + gap),
          y: cy + row * (cellH + gap),
          w: cellW,
          h: cellH,
          title: rk.title,
          rows: rk.rows,
          maxRows: maxListRows,
          accent: rk.accent,
          cardBg: config.redesColorTarjeta,
          borderColor,
          textColor: config.redesColorTexto,
          subTextColor: config.redesColorTextoSecundario,
          darkMode,
          compact: true,
        });
      });
    }

    // --- PIE INSTITUCIONAL VERTICAL (h=176) ---
    drawCard(ctx, pad, footY, cw, footH, 24, config.redesColorTarjeta, borderColor, darkMode);

    ctx.save();
    // Banda superior de nota con fecha y horas exactas
    roundedRectPath(ctx, pad + 20, footY + 16, cw - 40, 56, 14);
    ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.16 : 0.07);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = config.redesColorTexto;
    ctx.font = `700 13.5px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, `NOTA: ${periodNote}`, cw - 72), W / 2, footY + 41);

    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `600 12px ${FONT_STACK}`;
    const subNote = data.dateRange.hourFilterNote
      ? `${data.dateRange.hourFilterNote}  ·  ${config.redesFuente}`
      : `${config.redesFuente}  ·  ${updatedText}`;
    ctx.fillText(truncateText(ctx, subNote, cw - 72), W / 2, footY + 61);

    // Banda inferior: Teléfono + Web (izq) y Redes Sociales (der)
    const botY = footY + 90;
    ctx.textAlign = 'left';
    ctx.fillStyle = config.redesColorPrimario;
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillText('EMERGENCIAS 24/7', pad + 24, botY + 12);

    roundedRectPath(ctx, pad + 24, botY + 20, 210, 44, 13);
    ctx.fillStyle = config.redesColorAcentoHero;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 26px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText(config.redesTelefonoEmergencia || '2284-5792', pad + 24 + 105, botY + 51);

    ctx.textAlign = 'left';
    ctx.fillStyle = config.redesColorTexto;
    ctx.font = `700 14px ${FONT_STACK}`;
    ctx.fillText(config.redesSitioWeb || 'www.cruzverdesv.org', pad + 250, botY + 46);

    // Redes a la derecha
    const socX = pad + cw - 340;
    const socials = [
      { tag: 'X', val: config.redesTwitter },
      { tag: 'FB', val: config.redesFacebook },
      { tag: 'IG', val: config.redesInstagram },
    ].filter((s) => s.val.trim());

    socials.forEach((s, idx) => {
      const sy = botY + 16 + idx * 23;
      roundedRectPath(ctx, socX, sy - 13, 28, 18, 5);
      ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.25 : 0.14);
      ctx.fill();
      ctx.fillStyle = config.redesColorPrimario;
      ctx.font = `800 10px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(s.tag, socX + 14, sy - 1);

      ctx.textAlign = 'left';
      ctx.fillStyle = config.redesColorTexto;
      ctx.font = `600 13.5px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, s.val, 290), socX + 36, sy);
    });
    ctx.restore();
  }
}

export default function EmergenciasConsolidadoRedesModal({
  isOpen,
  onClose,
  records,
  summary,
  filters,
  reportConfig,
  onOpenConfigTab,
}: EmergenciasConsolidadoRedesModalProps) {
  const { logos } = useSettings();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [orientation, setOrientation] = useState<RedesOrientation>(
    reportConfig.redesOrientacionDefault
  );
  const [format, setFormat] = useState<RedesImageFormat>(reportConfig.redesFormatoDefault);
  const [title, setTitle] = useState(reportConfig.redesTitulo);
  const [subtitle, setSubtitle] = useState(reportConfig.redesSubtitulo);
  const [customPeriodNote, setCustomPeriodNote] = useState('');
  const [activePresetId, setActivePresetId] = useState(reportConfig.redesTemaPreset);
  const [rendering, setRendering] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const consolidadoData = useMemo(
    () => computeConsolidadoRedesData(records, summary, filters),
    [records, summary, filters]
  );

  // Al abrir el modal, sincronizar defaults con Configuración de Reporte y período actual
  useEffect(() => {
    if (isOpen) {
      setOrientation(reportConfig.redesOrientacionDefault);
      setFormat(reportConfig.redesFormatoDefault);
      setTitle(reportConfig.redesTitulo);
      setSubtitle(reportConfig.redesSubtitulo);
      setCustomPeriodNote(consolidadoData.dateRange.formalNote);
      setActivePresetId(reportConfig.redesTemaPreset);
      setDoneMsg(null);
    }
  }, [
    isOpen,
    reportConfig.redesOrientacionDefault,
    reportConfig.redesFormatoDefault,
    reportConfig.redesTitulo,
    reportConfig.redesSubtitulo,
    reportConfig.redesTemaPreset,
    consolidadoData.dateRange.formalNote,
  ]);

  // Permite cambiar rápidamente de paleta iOS en el modal sin perder la configuración guardada
  const effectiveConfig = useMemo<EmergenciasReportConfig>(() => {
    if (activePresetId === reportConfig.redesTemaPreset) return reportConfig;
    const preset = REDES_COLOR_PRESETS.find((p) => p.id === activePresetId);
    if (!preset) return reportConfig;
    return { ...reportConfig, redesTemaPreset: preset.id, ...preset.colors };
  }, [reportConfig, activePresetId]);

  const effectiveLeftLogo = effectiveConfig.logoIzquierdoUrl || logos?.dashboard || '/logo.png';

  const redraw = useCallback(async () => {
    if (!isOpen || !canvasRef.current) return;
    setRendering(true);
    try {
      await renderConsolidadoCanvas(canvasRef.current, {
        orientation,
        data: consolidadoData,
        config: effectiveConfig,
        title: title.trim() || effectiveConfig.redesTitulo,
        subtitle: subtitle.trim(),
        periodNote: customPeriodNote.trim() || consolidadoData.dateRange.formalNote,
        leftLogoSrc: effectiveLeftLogo,
        rightLogoSrc: effectiveConfig.logoDerechoUrl,
      });
    } finally {
      setRendering(false);
    }
  }, [
    isOpen,
    orientation,
    consolidadoData,
    effectiveConfig,
    title,
    subtitle,
    customPeriodNote,
    effectiveLeftLogo,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      void redraw();
    }, 60);
    return () => clearTimeout(timer);
  }, [isOpen, redraw]);

  if (!isOpen) return null;

  const handleDownload = async () => {
    if (!canvasRef.current) return;
    setDownloading(true);
    setDoneMsg(null);
    try {
      await redraw();
      const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
      const dataUrl =
        format === 'jpg'
          ? canvasRef.current.toDataURL('image/jpeg', 0.94)
          : canvasRef.current.toDataURL('image/png');

      const dims = orientation === 'horizontal' ? '1920x1080' : '1080x1920';
      const stamp = getElSalvadorDateString(new Date());
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `consolidado_emergencias_${dims}_${stamp}.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setDoneMsg(
        `Consolidado descargado en ${dims} px (${format.toUpperCase()}) listo para publicar en redes.`
      );
      void mime;
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="em-redes-modal-title"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl overflow-hidden flex flex-col max-h-[93vh]">
        {/* Cabecera */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="em-redes-modal-title" className="text-base font-semibold text-slate-900 truncate">
                Emitir Consolidado Digital para Redes
              </h2>
              <p className="text-xs text-slate-500 tabular-nums truncate">
                Diseño estilo iOS en alta resolución · {fmtInt(consolidadoData.totalCasos)} casos ·{' '}
                {consolidadoData.dateRange.shortLabel}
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
                Logos y colores
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Cerrar consolidado digital"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Contenido 2 columnas: Controles + Previsualización Live Canvas */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* Panel de Opciones (izquierda) */}
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 p-5 space-y-5 bg-slate-50/50">
            {/* 1. Orientación y Resolución */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-800">
                1. Orientación y dimensiones
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setOrientation('horizontal')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                    orientation === 'horizontal'
                      ? 'bg-white border-emerald-600 ring-1 ring-emerald-600'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <Monitor className="w-3.5 h-3.5 text-emerald-700" />
                    Horizontal
                  </div>
                  <p className="text-[11px] font-mono text-slate-600">1920 × 1080 px</p>
                  <p className="text-[10px] text-slate-400">Facebook, X, Web, TV</p>
                </button>

                <button
                  type="button"
                  onClick={() => setOrientation('vertical')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                    orientation === 'vertical'
                      ? 'bg-white border-emerald-600 ring-1 ring-emerald-600'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <Smartphone className="w-3.5 h-3.5 text-emerald-700" />
                    Vertical
                  </div>
                  <p className="text-[11px] font-mono text-slate-600">1080 × 1920 px</p>
                  <p className="text-[10px] text-slate-400">Stories, Reels, WhatsApp</p>
                </button>
              </div>
            </div>

            {/* 2. Formato de imagen */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-800">
                2. Formato de exportación
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'png', label: 'PNG', desc: 'Máxima nitidez' },
                    { id: 'jpg', label: 'JPG', desc: 'Liviano para redes' },
                  ] as Array<{ id: RedesImageFormat; label: string; desc: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id)}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      format === opt.id
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-xs font-bold">{opt.label}</p>
                    <p
                      className={`text-[10px] ${
                        format === opt.id ? 'text-emerald-100' : 'text-slate-400'
                      }`}
                    >
                      {opt.desc}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Tema rápido iOS */}
            <div className="space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                3. Estilo visual iOS
              </label>
              <div className="grid grid-cols-2 gap-2">
                {REDES_COLOR_PRESETS.map((p) => {
                  const active = activePresetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setActivePresetId(p.id)}
                      className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-1.5 ${
                        active
                          ? 'bg-white border-emerald-600 ring-1 ring-emerald-600'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span className="text-[11px] font-medium text-slate-800 truncate">{p.name}</span>
                      <span className="flex items-center gap-0.5 shrink-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-slate-300"
                          style={{ backgroundColor: p.colors.redesColorPrimario }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-slate-300"
                          style={{ backgroundColor: p.colors.redesColorFondo }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Textos editables al vuelo */}
            <div className="space-y-3 pt-1 border-t border-slate-200">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Título en la lámina
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={80}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Plan Operativo / Subtítulo
                </label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  maxLength={80}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Nota de rango de fechas y horas
                </label>
                <textarea
                  rows={2}
                  value={customPeriodNote}
                  onChange={(e) => setCustomPeriodNote(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600 resize-none"
                />
              </div>
            </div>

            {doneMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{doneMsg}</span>
              </div>
            )}
          </div>

          {/* Escenario de Previsualización Live (derecha) */}
          <div className="lg:col-span-8 p-5 bg-slate-100 flex flex-col items-center justify-center min-h-[420px] relative">
            <div className="w-full flex items-center justify-between gap-2 mb-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Vista previa en tiempo real ({orientation === 'horizontal' ? '1920×1080' : '1080×1920'})
              </span>
              {rendering && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Actualizando vista...
                </span>
              )}
            </div>

            <div className="w-full flex-1 flex items-center justify-center overflow-hidden">
              <canvas
                ref={canvasRef}
                className={`rounded-xl shadow-lg border border-slate-300/80 bg-white ${
                  orientation === 'horizontal'
                    ? 'w-full max-w-[740px] h-auto'
                    : 'h-[560px] max-h-[64vh] w-auto'
                }`}
              />
            </div>
          </div>
        </div>

        {/* Pie del modal */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Imagen generada directamente en resolución nativa{' '}
            <span className="font-mono font-semibold text-slate-700">
              {orientation === 'horizontal' ? '1920×1080' : '1080×1920'}
            </span>{' '}
            con los datos reales filtrados.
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
              onClick={() => void handleDownload()}
              disabled={downloading || summary.total === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {downloading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Exportando...
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  Descargar {format.toUpperCase()} ({orientation === 'horizontal' ? '1920×1080' : '1080×1920'})
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
