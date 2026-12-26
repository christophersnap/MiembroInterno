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
  ExtraApiFieldSummary,
  NormalizedEmergencia,
  summarizeExtraApiField,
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

function getCardBorder(bgHex: string, canvasDark: boolean): string {
  if (isDarkHex(bgHex)) return 'rgba(255,255,255,0.14)';
  return canvasDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)';
}

function getMutedColorForSurface(surfaceHex: string, fallbackLight: string): string {
  return isDarkHex(surfaceHex) ? 'rgba(226,232,240,0.82)' : fallbackLight;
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
  ctx.shadowColor = darkMode ? 'rgba(0,0,0,0.34)' : 'rgba(15,23,42,0.06)';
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
  if (!clean || maxW <= 8) return '';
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

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxFont: number,
  minFont: number,
  weight: string | number = 700
): number {
  const clean = String(text || '').trim();
  if (!clean || maxW <= 8) return minFont;
  for (let size = maxFont; size >= minFont; size -= 0.5) {
    ctx.font = `${weight} ${size}px ${FONT_STACK}`;
    if (ctx.measureText(clean).width <= maxW) return size;
  }
  return minFont;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxLines = 2
): string[] {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return [];
  if (ctx.measureText(clean).width <= maxW || maxLines <= 1) {
    return [truncateText(ctx, clean, maxW)];
  }
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxW) {
      current = candidate;
    } else {
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i)].filter(Boolean).join(' ');
        lines.push(truncateText(ctx, rest, maxW));
        current = '';
        break;
      }
      if (current) {
        lines.push(current);
        current = word;
      } else {
        lines.push(truncateText(ctx, word, maxW));
        current = '';
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(truncateText(ctx, current, maxW));
  }
  return lines;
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
    const ratio = Math.min(
      inner / Math.max(1, img.naturalWidth),
      inner / Math.max(1, img.naturalHeight)
    );
    const dw = img.naturalWidth * ratio;
    const dh = img.naturalHeight * ratio;
    ctx.drawImage(img, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
  } else if (isLeftFallback) {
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
  const lineW = Math.max(10, Math.round(radius * 0.2));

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

  // Etiqueta, número y porcentaje con separación limpia sin traslapes
  const countStr = fmtInt(count);
  const countSize =
    countStr.length >= 6
      ? Math.round(radius * 0.31)
      : countStr.length >= 5
      ? Math.round(radius * 0.35)
      : Math.round(radius * 0.39);

  ctx.textAlign = 'center';
  ctx.fillStyle = subTextColor;
  ctx.font = `700 ${Math.max(10, Math.round(radius * 0.18))}px ${FONT_STACK}`;
  ctx.fillText(label, cx, cy - radius * 0.45);

  ctx.fillStyle = textColor;
  ctx.font = `800 ${countSize}px ${FONT_STACK}`;
  ctx.fillText(countStr, cx, cy + 1);

  ctx.fillStyle = color;
  ctx.font = `700 ${Math.max(11, Math.round(radius * 0.2))}px ${FONT_STACK}`;
  ctx.fillText(`${clamped.toFixed(1)}%`, cx, cy + Math.round(radius * 0.38));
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
    barColor: string;
    cardBg: string;
    titleColor: string;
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
    barColor,
    cardBg,
    titleColor,
    textColor,
    subTextColor,
    darkMode,
    compact = false,
  } = opts;

  const cardDark = isDarkHex(cardBg);
  const cardBorder = getCardBorder(cardBg, darkMode);
  drawCard(ctx, x, y, w, h, 22, cardBg, cardBorder, darkMode);

  const padX = compact ? 16 : 20;
  const padTop = compact ? 16 : 18;

  ctx.save();
  ctx.fillStyle = barColor;
  ctx.beginPath();
  ctx.arc(x + padX + 5, y + padTop + 7, 5, 0, Math.PI * 2);
  ctx.fill();

  const titleMaxW = w - padX * 2 - 72;
  const titleText = title;
  const titleFont = fitFontSize(ctx, titleText, titleMaxW, compact ? 13.5 : 14.5, 10.5, 700);
  ctx.fillStyle = titleColor;
  ctx.font = `700 ${titleFont}px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText(truncateText(ctx, titleText, titleMaxW), x + padX + 18, y + padTop + 12);

  ctx.fillStyle = getMutedColorForSurface(cardBg, subTextColor);
  ctx.font = `600 10.5px ${FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.fillText('CASOS', x + w - padX, y + padTop + 11);

  const listTop = y + padTop + 28;
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + padX, listTop - 5);
  ctx.lineTo(x + w - padX, listTop - 5);
  ctx.stroke();

  const availH = Math.max(28, h - (listTop - y) - 12);
  const minRowH = compact ? 27 : 29;
  const effectiveMax = Math.max(1, Math.min(maxRows, Math.floor(availH / minRowH)));
  const slice = rows.slice(0, effectiveMax);
  const rowH = slice.length > 0 ? Math.min(34, availH / slice.length) : 28;
  const maxVal = Math.max(1, ...slice.map((r) => r.count));

  slice.forEach((item, idx) => {
    const ry = listTop + idx * rowH;
    const ratio = item.count / maxVal;
    const barW = Math.max(10, (w - padX * 2) * ratio);

    roundedRectPath(ctx, x + padX, ry + 2.5, barW, rowH - 5, 8);
    ctx.fillStyle = hexToRgba(barColor, cardDark ? 0.2 + ratio * 0.2 : 0.08 + ratio * 0.14);
    ctx.fill();

    const countStr = fmtInt(item.count);
    ctx.font = `800 ${compact ? 12.5 : 13.5}px ${FONT_STACK}`;
    const countW = ctx.measureText(countStr).width + 24;
    const labelMaxW = Math.max(40, w - padX * 2 - countW - 8);
    const labelFont = fitFontSize(ctx, item.label, labelMaxW, compact ? 12 : 12.5, 9.5, 600);

    ctx.fillStyle = textColor;
    ctx.font = `600 ${labelFont}px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    const labelText = truncateText(ctx, item.label, labelMaxW);
    ctx.fillText(labelText, x + padX + 9, ry + rowH * 0.66);

    ctx.fillStyle = textColor;
    ctx.font = `800 ${compact ? 12.5 : 13.5}px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillText(countStr, x + w - padX - 8, ry + rowH * 0.66);
  });

  if (slice.length === 0) {
    ctx.fillStyle = getMutedColorForSurface(cardBg, subTextColor);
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
    cardBg: string;
    innerBg: string;
    titleColor: string;
    accent: string;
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
    cardBg,
    innerBg,
    titleColor,
    accent,
    textColor,
    subTextColor,
    darkMode,
    subCols,
  } = opts;

  const cardDark = isDarkHex(cardBg);
  const innerDark = isDarkHex(innerBg);
  const cardBorder = getCardBorder(cardBg, darkMode);
  drawCard(ctx, x, y, w, h, 24, cardBg, cardBorder, darkMode);

  ctx.save();
  // Barra superior de acento
  roundedRectPath(ctx, x + 20, y + 14, 42, 4.5, 2.5);
  ctx.fillStyle = accent;
  ctx.fill();

  // Título con ajuste automático
  const heroTitleText = title.toUpperCase();
  const heroTitleFont = fitFontSize(ctx, heroTitleText, w - 40, 13, 10, 700);
  ctx.textAlign = 'left';
  ctx.fillStyle = titleColor;
  ctx.font = `700 ${heroTitleFont}px ${FONT_STACK}`;
  ctx.fillText(truncateText(ctx, heroTitleText, w - 40), x + 20, y + 36);

  // Total principal responsive
  const totalStr = fmtInt(total);
  const totalFont = fitFontSize(ctx, totalStr, w - 40, h < 230 ? 38 : 44, 24, 800);
  ctx.fillStyle = accent;
  ctx.font = `800 ${totalFont}px ${FONT_STACK}`;
  const totalY = h < 230 ? y + 74 : y + 81;
  ctx.fillText(totalStr, x + 20, totalY);

  // Grilla de sub-cuadros internos con texto envuelto hasta 2 líneas
  const cols = subCols || Math.min(subs.length, 4);
  const rowsCount = Math.ceil(subs.length / cols);
  const gridTop = h < 230 ? y + 86 : y + 96;
  const gridH = Math.max(54, h - (gridTop - y) - 14);
  const gap = 8;
  const tileW = (w - 40 - gap * (cols - 1)) / cols;
  const tileH = (gridH - gap * (rowsCount - 1)) / rowsCount;

  const innerBorder = innerDark
    ? 'rgba(255,255,255,0.14)'
    : cardDark
    ? 'rgba(255,255,255,0.16)'
    : hexToRgba(accent, 0.2);

  subs.forEach((s, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const tx = x + 20 + col * (tileW + gap);
    const ty = gridTop + row * (tileH + gap);

    roundedRectPath(ctx, tx, ty, tileW, tileH, 14);
    ctx.fillStyle = innerBg;
    ctx.fill();

    ctx.strokeStyle = innerBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    const innerTextW = Math.max(24, tileW - 16);
    const baseLabelFont = rowsCount === 1 ? 11.5 : 10.5;
    ctx.textAlign = 'left';
    ctx.fillStyle = innerDark
      ? titleColor === cardBg
        ? 'rgba(241,245,249,0.85)'
        : titleColor
      : subTextColor;
    ctx.font = `600 ${baseLabelFont}px ${FONT_STACK}`;
    let lines = wrapTextLines(ctx, s.label, innerTextW, 2);
    if (lines.length === 2 && (lines[1].endsWith('…') || lines[1].length > 16)) {
      ctx.font = `600 9.5px ${FONT_STACK}`;
      lines = wrapTextLines(ctx, s.label, innerTextW, 2);
    }
    const lineStep = 11.5;
    const firstLineY = rowsCount === 1 ? ty + Math.min(28, tileH * 0.28) : ty + 16;
    lines.forEach((ln, li) => {
      ctx.fillText(ln, tx + 9, firstLineY + li * lineStep);
    });

    const valStr = fmtInt(s.count);
    const maxValFont = rowsCount === 1 ? 28 : tileH < 56 ? 18 : 21;
    const valFont = fitFontSize(ctx, valStr, innerTextW, maxValFont, 13, 800);
    const valY = rowsCount === 1 ? ty + tileH - 20 : ty + tileH - 10;
    ctx.fillStyle = textColor;
    ctx.font = `800 ${valFont}px ${FONT_STACK}`;
    ctx.fillText(valStr, tx + 9, valY);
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
    showCaption: boolean;
    cardBg: string;
    titleColor: string;
    accent: string;
    textColor: string;
    subTextColor: string;
    darkMode: boolean;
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
    showCaption,
    cardBg,
    titleColor,
    accent,
    textColor,
    subTextColor,
    darkMode,
  } = opts;

  const cardDark = isDarkHex(cardBg);
  const cardBorder = getCardBorder(cardBg, darkMode);
  drawCard(ctx, x, y, w, h, 20, cardBg, cardBorder, darkMode);

  ctx.save();
  roundedRectPath(ctx, x + 16, y + 14, 30, 4.5, 2.5);
  ctx.fillStyle = accent;
  ctx.fill();

  const innerW = Math.max(40, w - 28);
  ctx.textAlign = 'left';
  ctx.fillStyle = titleColor;
  const titleUpper = title.toUpperCase();
  let titleFont = fitFontSize(ctx, titleUpper, innerW, 11.5, 9.2, 700);
  ctx.font = `700 ${titleFont}px ${FONT_STACK}`;
  let titleLines =
    ctx.measureText(titleUpper).width <= innerW
      ? [titleUpper]
      : wrapTextLines(ctx, titleUpper, innerW, 2);
  if (titleLines.length > 1) {
    titleFont = Math.min(titleFont, 10);
    ctx.font = `700 ${titleFont}px ${FONT_STACK}`;
    titleLines = wrapTextLines(ctx, titleUpper, innerW, 2);
  }
  const titleStartY = y + 32;
  titleLines.forEach((ln, li) => {
    ctx.fillText(ln, x + 14, titleStartY + li * 11.5);
  });

  const valStr = fmtInt(value);
  const maxBaseFont = h < 140 ? 31 : 36;
  const valFont = fitFontSize(ctx, valStr, innerW, showCaption ? maxBaseFont : maxBaseFont + 6, 20, 800);
  ctx.fillStyle = textColor;
  if (showCaption && caption.trim()) {
    ctx.font = `800 ${valFont}px ${FONT_STACK}`;
    const numY = titleLines.length > 1 ? Math.max(y + 78, y + Math.round(h * 0.62)) : y + Math.round(h * 0.60);
    ctx.fillText(valStr, x + 14, numY);

    ctx.fillStyle = cardDark ? 'rgba(241,245,249,0.78)' : subTextColor;
    const capFont = fitFontSize(ctx, caption, innerW, 10.2, 8.6, 600);
    ctx.font = `600 ${capFont}px ${FONT_STACK}`;
    const capLines =
      ctx.measureText(caption).width <= innerW
        ? [caption]
        : wrapTextLines(ctx, caption, innerW, 2);
    const capStartY = capLines.length > 1 ? y + h - 22 : y + h - 12;
    capLines.forEach((cl, ci) => {
      ctx.fillText(cl, x + 14, capStartY + ci * 10.5);
    });
  } else {
    ctx.font = `800 ${valFont}px ${FONT_STACK}`;
    ctx.fillText(valStr, x + 14, y + Math.round(h * 0.72));
  }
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
    innerBg: string;
    titleColor: string;
    accentColor: string;
    textColor: string;
    showSubtext: boolean;
    darkMode: boolean;
  }
) {
  const {
    x,
    y,
    w,
    h,
    total,
    subs,
    bgColor,
    innerBg,
    titleColor,
    accentColor,
    textColor,
    showSubtext,
    darkMode,
  } = opts;

  const isBgDark = isDarkHex(bgColor);
  const border = isBgDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)';
  drawCard(ctx, x, y, w, h, 24, bgColor, border, darkMode);

  ctx.save();
  const leftW = Math.min(232, w * 0.25);
  roundedRectPath(ctx, x + 22, y + 16, 38, 4.5, 2.5);
  ctx.fillStyle = accentColor;
  ctx.fill();

  const fTitleFont = fitFontSize(ctx, 'FALLECIDOS TOTAL', leftW - 28, 12.5, 9.5, 700);
  ctx.fillStyle = titleColor;
  ctx.font = `700 ${fTitleFont}px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('FALLECIDOS TOTAL', x + 22, y + 36);

  const fTotalStr = fmtInt(total);
  const fTotalFont = fitFontSize(ctx, fTotalStr, leftW - 28, h < 130 ? 38 : 46, 24, 800);
  ctx.fillStyle = textColor;
  if (showSubtext) {
    ctx.font = `800 ${fTotalFont}px ${FONT_STACK}`;
    ctx.fillText(fTotalStr, x + 22, y + Math.round(h * 0.66));

    ctx.fillStyle = isBgDark ? 'rgba(203,213,225,0.82)' : 'rgba(71,85,105,0.9)';
    const subFont = fitFontSize(ctx, 'Incluye recuperaciones', leftW - 28, 11.2, 9, 500);
    ctx.font = `500 ${subFont}px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, 'Incluye recuperaciones', leftW - 28), x + 22, y + h - 14);
  } else {
    ctx.font = `800 ${Math.min(52, fTotalFont + 4)}px ${FONT_STACK}`;
    ctx.fillText(fTotalStr, x + 22, y + Math.round(h * 0.74));
  }

  // Sub-cuadros internos estilizados
  const rightX = x + leftW + 8;
  const rightW = w - leftW - 28;
  const gap = 10;
  const boxW = (rightW - gap * (subs.length - 1)) / Math.max(1, subs.length);
  const boxH = h - 28;
  const boxY = y + 14;
  const innerBorder = isDarkHex(innerBg) ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)';

  subs.forEach((s, idx) => {
    const bx = rightX + idx * (boxW + gap);
    roundedRectPath(ctx, bx, boxY, boxW, boxH, 16);
    ctx.fillStyle = innerBg;
    ctx.fill();
    ctx.strokeStyle = innerBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    const lblMaxW = Math.max(24, boxW - 14);
    const lblText = s.label.toUpperCase();
    ctx.textAlign = 'center';
    ctx.fillStyle = titleColor;
    const lblFont = fitFontSize(ctx, lblText, lblMaxW, 11, 8.8, 700);
    ctx.font = `700 ${lblFont}px ${FONT_STACK}`;
    const lblLines =
      ctx.measureText(lblText).width <= lblMaxW
        ? [lblText]
        : wrapTextLines(ctx, lblText, lblMaxW, 2);
    lblLines.forEach((ln, li) => {
      ctx.fillText(ln, bx + boxW / 2, boxY + (lblLines.length > 1 ? 22 : 28) + li * 11);
    });

    const bValStr = fmtInt(s.count);
    const bValFont = fitFontSize(ctx, bValStr, lblMaxW, h < 130 ? 26 : 31, 16, 800);
    ctx.fillStyle = textColor;
    ctx.font = `800 ${bValFont}px ${FONT_STACK}`;
    ctx.fillText(bValStr, bx + boxW / 2, boxY + boxH - (h < 130 ? 16 : 22));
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
  bgColor: string,
  textColor: string,
  showSubtext: boolean,
  darkMode: boolean
) {
  ctx.save();
  ctx.shadowColor = hexToRgba(bgColor, darkMode ? 0.36 : 0.24);
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 6;
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, bgColor);
  grad.addColorStop(1, darkenHex(bgColor, 0.2));
  roundedRectPath(ctx, x, y, w, h, 24);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'center';
  const totalStr = fmtInt(total);
  const softText = hexToRgba(textColor, 0.88);

  if (showSubtext) {
    ctx.fillStyle = softText;
    ctx.font = `700 12.5px ${FONT_STACK}`;
    ctx.fillText('CASOS ATENDIDOS', x + w / 2, y + (h > 130 ? 34 : 26));

    const numSize = h > 130 ? (totalStr.length >= 6 ? 48 : 56) : totalStr.length >= 6 ? 38 : 44;
    ctx.fillStyle = textColor;
    ctx.font = `800 ${numSize}px ${FONT_STACK}`;
    ctx.fillText(totalStr, x + w / 2, y + (h > 130 ? 102 : 74));

    ctx.fillStyle = softText;
    ctx.font = `600 11.5px ${FONT_STACK}`;
    ctx.fillText(`${efectividadPct.toFixed(1)}% atención efectiva`, x + w / 2, y + h - 15);
  } else {
    ctx.fillStyle = softText;
    ctx.font = `700 13px ${FONT_STACK}`;
    ctx.fillText('CASOS ATENDIDOS', x + w / 2, y + (h > 130 ? 44 : 32));

    const numSize = h > 130 ? (totalStr.length >= 6 ? 54 : 64) : totalStr.length >= 6 ? 44 : 52;
    ctx.fillStyle = textColor;
    ctx.font = `800 ${numSize}px ${FONT_STACK}`;
    ctx.fillText(totalStr, x + w / 2, y + (h > 130 ? 118 : 85));
  }
  ctx.restore();
}

function drawSocialRow(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    tag: string;
    label: string;
    img: HTMLImageElement | null;
    maxTextW: number;
    accentColor: string;
    textColor: string;
    surfaceDark: boolean;
    fontSize: number;
  }
) {
  const { x, y, tag, label, img, maxTextW, accentColor, textColor, surfaceDark, fontSize } = opts;
  const iconBoxW = img ? 20 : 28;
  const iconBoxH = 20;
  const iconTop = y - 14;

  if (img) {
    ctx.save();
    roundedRectPath(ctx, x, iconTop, iconBoxW, iconBoxH, 5);
    ctx.fillStyle = surfaceDark ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.85)';
    ctx.fill();
    const pad = 2;
    const inner = iconBoxW - pad * 2;
    const ratio = Math.min(
      inner / Math.max(1, img.naturalWidth),
      inner / Math.max(1, img.naturalHeight)
    );
    const dw = img.naturalWidth * ratio;
    const dh = img.naturalHeight * ratio;
    ctx.drawImage(img, x + (iconBoxW - dw) / 2, iconTop + (iconBoxH - dh) / 2, dw, dh);
    ctx.restore();
  } else {
    ctx.save();
    roundedRectPath(ctx, x, iconTop + 1, iconBoxW, iconBoxH - 2, 5);
    ctx.fillStyle = hexToRgba(accentColor, surfaceDark ? 0.28 : 0.14);
    ctx.fill();
    ctx.fillStyle = accentColor;
    ctx.font = `800 9.5px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText(tag, x + iconBoxW / 2, y - 1);
    ctx.restore();
  }

  ctx.save();
  ctx.textAlign = 'left';
  ctx.fillStyle = textColor;
  ctx.font = `600 ${fontSize}px ${FONT_STACK}`;
  ctx.fillText(truncateText(ctx, label, maxTextW), x + iconBoxW + 10, y);
  ctx.restore();
}

function drawExtraFieldsStrip(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    fields: ExtraApiFieldSummary[];
    cardBg: string;
    accentColor: string;
    textColor: string;
    subTextColor: string;
    darkMode: boolean;
  }
) {
  const { x, y, w, h, fields, cardBg, accentColor, textColor, subTextColor, darkMode } = opts;
  if (fields.length === 0) return;

  drawCard(ctx, x, y, w, h, 16, cardBg, getCardBorder(cardBg, darkMode), darkMode);
  ctx.save();
  const visible = fields.slice(0, 6);
  const cols = visible.length;
  const gap = 12;
  const padX = 16;
  const colW = (w - padX * 2 - gap * (cols - 1)) / cols;
  const cardDark = isDarkHex(cardBg);
  const muted = cardDark ? 'rgba(203,213,225,0.84)' : subTextColor;
  const innerBg = cardDark ? 'rgba(255,255,255,0.06)' : hexToRgba(accentColor, 0.055);
  const innerBorder = cardDark ? 'rgba(255,255,255,0.12)' : hexToRgba(accentColor, 0.18);
  const isTall = h >= 82;

  visible.forEach((f, idx) => {
    const cx = x + padX + idx * (colW + gap);
    const cy = y + (isTall ? 10 : 6);
    const ch = h - (isTall ? 20 : 12);

    if (isTall) {
      roundedRectPath(ctx, cx, cy, colW, ch, 12);
      ctx.fillStyle = innerBg;
      ctx.fill();
      ctx.strokeStyle = innerBorder;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Franja lateral de acento
      roundedRectPath(ctx, cx + 10, cy + 9, 28, 3.5, 2);
      ctx.fillStyle = accentColor;
      ctx.fill();
    } else if (idx > 0) {
      ctx.strokeStyle = cardDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - gap / 2, y + 8);
      ctx.lineTo(cx - gap / 2, y + h - 8);
      ctx.stroke();
    }

    const tx = isTall ? cx + 10 : cx;
    const textW = Math.max(40, colW - (isTall ? 20 : 6));
    const valStr = f.isNumeric
      ? `Suma: ${fmtInt(f.numericSum || 0)}`
      : f.topValues[0]
      ? `${f.topValues[0].label} (${fmtInt(f.topValues[0].count)})`
      : 'Sin datos';

    ctx.textAlign = 'left';
    ctx.fillStyle = accentColor;
    const lblText = f.label.toUpperCase();
    const lblFont = fitFontSize(ctx, lblText, textW, isTall ? 11 : 10, 8.8, 700);
    ctx.font = `700 ${lblFont}px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, lblText, textW), tx, isTall ? cy + 26 : y + 18);

    ctx.fillStyle = textColor;
    const valFont = fitFontSize(ctx, valStr, textW, isTall ? 14 : 12, 10, 800);
    ctx.font = `800 ${valFont}px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, valStr, textW), tx, isTall ? cy + 46 : y + 35);

    if (isTall) {
      ctx.fillStyle = muted;
      const metaStr = f.isNumeric
        ? `Prom: ${(f.numericAvg || 0).toFixed(1)} · ${fmtInt(f.nonEmptyCount)} datos (${f.coveragePct.toFixed(0)}%)`
        : f.topValues.length > 1
        ? f.topValues
            .slice(1, 3)
            .map((v) => `${v.label}: ${fmtInt(v.count)}`)
            .join(' · ')
        : `${fmtInt(f.nonEmptyCount)} datos (${f.coveragePct.toFixed(0)}%)`;
      const metaFont = fitFontSize(ctx, metaStr, textW, 10.5, 8.5, 500);
      ctx.font = `500 ${metaFont}px ${FONT_STACK}`;
      const metaLines = wrapTextLines(ctx, metaStr, textW, 2);
      metaLines.forEach((ln, li) => {
        ctx.fillText(ln, tx, cy + 64 + li * 11.5);
      });
    } else if (f.topValues.length > 1 && !f.isNumeric) {
      ctx.fillStyle = muted;
      const secondary = f.topValues
        .slice(1, 3)
        .map((v) => `${v.label}: ${fmtInt(v.count)}`)
        .join(' · ');
      const secFont = fitFontSize(ctx, secondary, textW, 10, 8.5, 500);
      ctx.font = `500 ${secFont}px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, secondary, textW), tx, y + 49);
    }
  });
  ctx.restore();
}

async function renderConsolidadoCanvas(
  canvas: HTMLCanvasElement,
  params: {
    orientation: RedesOrientation;
    scale?: 1 | 2 | 3;
    data: ConsolidadoRedesData;
    extraFields: ExtraApiFieldSummary[];
    config: EmergenciasReportConfig;
    title: string;
    subtitle: string;
    periodNote: string;
    leftLogoSrc: string;
    rightLogoSrc: string;
  }
) {
  const {
    orientation,
    scale = 1,
    data,
    extraFields,
    config,
    title,
    subtitle,
    periodNote,
    leftLogoSrc,
    rightLogoSrc,
  } = params;
  const W = orientation === 'horizontal' ? 1920 : 1080;
  const H = orientation === 'horizontal' ? 1080 : 1920;

  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const darkMode = isDarkHex(config.redesColorFondo);
  const updatedText = `Actualización: ${formatFechaHoraSV(new Date())} (El Salvador)`;

  // Flags efectivos de subtextos debajo de las cifras
  const showSubHero = config.redesMostrarSubtextos && config.redesMostrarSubtextoHero;
  const showSubRescates = config.redesMostrarSubtextos && config.redesMostrarSubtextoRescates;
  const showSubMicro = config.redesMostrarSubtextos && config.redesMostrarSubtextoMicro;
  const showSubFallecidos = config.redesMostrarSubtextos && config.redesMostrarSubtextoFallecidos;

  const [leftImg, rightImg, twitterImg, facebookImg, instagramImg] = await Promise.all([
    config.mostrarLogoIzquierdo ? loadCanvasImage(leftLogoSrc) : Promise.resolve(null),
    config.mostrarLogoDerecho && rightLogoSrc ? loadCanvasImage(rightLogoSrc) : Promise.resolve(null),
    config.redesTwitterLogoUrl ? loadCanvasImage(config.redesTwitterLogoUrl) : Promise.resolve(null),
    config.redesFacebookLogoUrl ? loadCanvasImage(config.redesFacebookLogoUrl) : Promise.resolve(null),
    config.redesInstagramLogoUrl ? loadCanvasImage(config.redesInstagramLogoUrl) : Promise.resolve(null),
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
  const genderSurfaceDark = isDarkHex(config.redesGeneroBg);
  const genderTrackColor = genderSurfaceDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)';
  const footerSurfaceDark = isDarkHex(config.redesFooterBg);
  const footerTextColor = footerSurfaceDark ? '#F8FAFC' : config.redesColorTexto;
  const footerSubColor = footerSurfaceDark ? 'rgba(203,213,225,0.85)' : config.redesColorTextoSecundario;

  const socials = [
    { tag: 'X', val: config.redesTwitter, img: twitterImg },
    { tag: 'FB', val: config.redesFacebook, img: facebookImg },
    { tag: 'IG', val: config.redesInstagram, img: instagramImg },
  ].filter((s) => s.val.trim());

  if (orientation === 'horizontal') {
    // =========================================================================
    // LAYOUT HORIZONTAL 1920 x 1080 (16:9 · Facebook, X, Web, Pantalla)
    // =========================================================================
    const pad = 24;
    const gap = 16;

    // --- HEADER (y=18, h=124) ---
    const headY = 18;
    const headH = 124;
    const logoSize = 104;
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

    // Hero pill CASOS ATENDIDOS
    const heroW = 290;
    const heroH = 112;
    const heroX = hasRight ? W - pad - logoSize - 20 - heroW : W - pad - heroW;
    drawCasosHeroPill(
      ctx,
      heroX,
      headY + (headH - heroH) / 2,
      heroW,
      heroH,
      data.totalCasos,
      data.efectividadPct,
      config.redesHeroBg || config.redesColorAcentoHero,
      config.redesHeroText || '#FFFFFF',
      showSubHero,
      darkMode
    );

    // Títulos institucionales (auto-escalado responsive para no cortar textos largos)
    const titleStartX = config.mostrarLogoIzquierdo ? pad + logoSize + 24 : pad;
    const titleMaxW = Math.max(360, heroX - titleStartX - 24);

    ctx.save();
    ctx.textAlign = 'left';
    const instLine = `${config.institucionNombre || 'CRUZ VERDE SALVADOREÑA'} · ${config.subtituloInstitucional || 'CENTRO ESTADÍSTICO DE EMERGENCIAS'}`.toUpperCase();
    const instFont = fitFontSize(ctx, instLine, titleMaxW, 13.5, 10, 800);
    ctx.fillStyle = config.redesColorPrimario;
    ctx.font = `800 ${instFont}px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, instLine, titleMaxW), titleStartX, headY + 26);

    const mainTitleStr = title || config.redesTitulo;
    const mainTitleFont = fitFontSize(ctx, mainTitleStr, titleMaxW, 33, 20, 800);
    ctx.fillStyle = config.redesColorTitulos || config.redesColorTexto;
    ctx.font = `800 ${mainTitleFont}px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, mainTitleStr, titleMaxW), titleStartX, headY + 67);

    const subStr = subtitle.trim() || config.redesSubtitulo;
    let chipEndX = titleStartX;
    if (subStr) {
      const subUpper = subStr.toUpperCase();
      const chipFont = fitFontSize(ctx, subUpper, titleMaxW * 0.48, 12.2, 9.5, 700);
      ctx.font = `700 ${chipFont}px ${FONT_STACK}`;
      const chipText = truncateText(ctx, subUpper, titleMaxW * 0.48);
      const chipW = ctx.measureText(chipText).width + 24;
      roundedRectPath(ctx, titleStartX, headY + 84, chipW, 28, 14);
      ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.24 : 0.12);
      ctx.fill();
      ctx.fillStyle = config.redesColorPrimario;
      ctx.fillText(chipText, titleStartX + 12, headY + 102);
      chipEndX = titleStartX + chipW + 14;
    }

    const metaStr = `${data.dateRange.shortLabel}  ·  ${updatedText}`;
    const remainingW = Math.max(120, titleStartX + titleMaxW - chipEndX);
    const metaFont = fitFontSize(ctx, metaStr, remainingW, 12.2, 9.2, 600);
    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `600 ${metaFont}px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, metaStr, remainingW), chipEndX, headY + 102);
    ctx.restore();

    // --- CUERPO PRINCIPAL (se ajusta si hay bloques de campos extra visibles) ---
    const hasExtraFields = extraFields.length > 0;
    const bodyY = 152;
    const bodyH = hasExtraFields ? 696 : 786;
    const leftColW = 424;
    const rightColW = 468;
    const centerColX = pad + leftColW + gap;
    const centerColW = W - pad * 2 - leftColW - rightColW - gap * 2;
    const rightColX = centerColX + centerColW + gap;

    // 1) COLUMNA IZQUIERDA: Género + Seccionales + Departamentos
    let ly = bodyY;
    if (config.redesMostrarGenero) {
      const genH = 190;
      drawCard(
        ctx,
        pad,
        ly,
        leftColW,
        genH,
        22,
        config.redesGeneroBg,
        getCardBorder(config.redesGeneroBg, darkMode),
        darkMode
      );
      ctx.save();
      ctx.fillStyle = genderSurfaceDark ? '#F8FAFC' : config.redesColorTitulos;
      ctx.font = `700 13.5px ${FONT_STACK}`;
      ctx.textAlign = 'left';
      ctx.fillText('CASOS POR GÉNERO', pad + 20, ly + 30);
      if (data.ndGenero > 0) {
        ctx.fillStyle = getMutedColorForSurface(config.redesGeneroBg, config.redesColorTextoSecundario);
        ctx.font = `600 11.5px ${FONT_STACK}`;
        ctx.textAlign = 'right';
        ctx.fillText(`ND: ${fmtInt(data.ndGenero)}`, pad + leftColW - 20, ly + 29);
      }
      ctx.restore();

      drawSemiGauge(
        ctx,
        pad + leftColW * 0.27,
        ly + 136,
        62,
        data.mujeresPct,
        config.redesMujeresAccent,
        genderTrackColor,
        'MUJERES',
        data.mujeres,
        config.redesGeneroText,
        getMutedColorForSurface(config.redesGeneroBg, config.redesColorTextoSecundario)
      );
      drawSemiGauge(
        ctx,
        pad + leftColW * 0.73,
        ly + 136,
        62,
        data.hombresPct,
        config.redesHombresAccent,
        genderTrackColor,
        'HOMBRES',
        data.hombres,
        config.redesGeneroText,
        getMutedColorForSurface(config.redesGeneroBg, config.redesColorTextoSecundario)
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
        barColor: config.redesRankingsBarColor,
        cardBg: config.redesRankingsBg,
        titleColor: config.redesRankingsTitleColor,
        textColor: config.redesRankingsText,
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
        barColor: config.redesRankingsBarColor,
        cardBg: config.redesRankingsBg,
        titleColor: config.redesRankingsTitleColor,
        textColor: config.redesRankingsText,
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
        barColor: config.redesRankingsBarColor,
        cardBg: config.redesRankingsBg,
        titleColor: config.redesRankingsTitleColor,
        textColor: config.redesRankingsText,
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
        barColor: config.redesRankingsBarColor,
        cardBg: config.redesRankingsBg,
        titleColor: config.redesRankingsTitleColor,
        textColor: config.redesRankingsText,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    }

    // 2) COLUMNA CENTRAL: Bento Principal (alturas proporcionales según si hay campos extra)
    const halfCenterW = (centerColW - gap) / 2;
    const row1H = hasExtraFields
      ? config.redesMostrarFallecidos
        ? 226
        : 256
      : config.redesMostrarFallecidos
      ? 256
      : 286;
    const row2H = hasExtraFields
      ? config.redesMostrarFallecidos
        ? 148
        : 184
      : config.redesMostrarFallecidos
      ? 170
      : 204;
    const row3H = hasExtraFields
      ? config.redesMostrarFallecidos
        ? 138
        : 168
      : config.redesMostrarFallecidos
      ? 152
      : 184;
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
      cardBg: config.redesTransitoBg,
      innerBg: config.redesTransitoInnerBg,
      titleColor: config.redesTransitoTitleColor,
      accent: config.redesTransitoAccent,
      textColor: config.redesTransitoText,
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
      cardBg: config.redesMedicasBg,
      innerBg: config.redesMedicasInnerBg,
      titleColor: config.redesMedicasTitleColor,
      accent: config.redesMedicasAccent,
      textColor: config.redesMedicasText,
      subTextColor: config.redesColorTextoSecundario,
      darkMode,
      subCols: 2,
    });

    // Fila 2: Rescates (panorámico)
    const row2Y = bodyY + row1H + gap;
    const resCardDark = isDarkHex(config.redesRescatesBg);
    const resInnerDark = isDarkHex(config.redesRescatesInnerBg);
    drawCard(
      ctx,
      centerColX,
      row2Y,
      centerColW,
      row2H,
      24,
      config.redesRescatesBg,
      getCardBorder(config.redesRescatesBg, darkMode),
      darkMode
    );
    ctx.save();
    const resLeftW = 208;
    roundedRectPath(ctx, centerColX + 20, row2Y + 15, 42, 4.5, 2.5);
    ctx.fillStyle = config.redesRescatesAccent;
    ctx.fill();

    ctx.fillStyle = config.redesRescatesTitleColor;
    ctx.font = `700 13.5px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.fillText('RESCATES', centerColX + 20, row2Y + 41);

    ctx.fillStyle = config.redesRescatesAccent;
    if (showSubRescates) {
      ctx.font = `800 50px ${FONT_STACK}`;
      ctx.fillText(fmtInt(data.rescatesTotal), centerColX + 20, row2Y + 101);
      ctx.fillStyle = resCardDark ? 'rgba(241,245,249,0.78)' : config.redesColorTextoSecundario;
      ctx.font = `600 11.5px ${FONT_STACK}`;
      ctx.fillText('Operaciones técnicas', centerColX + 20, row2Y + row2H - 20);
    } else {
      ctx.font = `800 56px ${FONT_STACK}`;
      ctx.fillText(fmtInt(data.rescatesTotal), centerColX + 20, row2Y + Math.round(row2H * 0.72));
    }

    const resGridX = centerColX + resLeftW;
    const resGridW = centerColW - resLeftW - 20;
    const resGap = 10;
    const resTileW = (resGridW - resGap * (data.rescatesSubs.length - 1)) / data.rescatesSubs.length;
    const resTileH = row2H - 34;
    const resInnerBorder = resInnerDark
      ? 'rgba(255,255,255,0.14)'
      : hexToRgba(config.redesRescatesAccent, 0.2);

    data.rescatesSubs.forEach((s, i) => {
      const rx = resGridX + i * (resTileW + resGap);
      const ry = row2Y + 17;
      roundedRectPath(ctx, rx, ry, resTileW, resTileH, 16);
      ctx.fillStyle = config.redesRescatesInnerBg;
      ctx.fill();
      ctx.strokeStyle = resInnerBorder;
      ctx.lineWidth = 1;
      ctx.stroke();

      const resLblW = Math.max(24, resTileW - 14);
      const resLblText = s.label.toUpperCase();
      ctx.textAlign = 'center';
      ctx.fillStyle = resInnerDark ? config.redesRescatesTitleColor : config.redesColorTextoSecundario;
      const resLblFont = fitFontSize(ctx, resLblText, resLblW, 11.2, 8.8, 700);
      ctx.font = `700 ${resLblFont}px ${FONT_STACK}`;
      const resLblLines =
        ctx.measureText(resLblText).width <= resLblW
          ? [resLblText]
          : wrapTextLines(ctx, resLblText, resLblW, 2);
      resLblLines.forEach((ln, li) => {
        ctx.fillText(ln, rx + resTileW / 2, ry + (resLblLines.length > 1 ? 24 : 30) + li * 11.5);
      });

      const resValStr = fmtInt(s.count);
      const resValFont = fitFontSize(ctx, resValStr, resLblW, row2H < 160 ? 29 : 35, 18, 800);
      ctx.fillStyle = config.redesRescatesText;
      ctx.font = `800 ${resValFont}px ${FONT_STACK}`;
      ctx.fillText(resValStr, rx + resTileW / 2, ry + resTileH - (row2H < 160 ? 18 : 24));
    });
    ctx.restore();

    // Fila 3: 5 Micro-tarjetas Operativas con colores individuales
    const row3Y = row2Y + row2H + gap;
    const microGap = 12;
    const microW = (centerColW - microGap * 4) / 5;
    const microItems = [
      {
        title: 'Ginecoobstétrico',
        value: data.ginecoobstetrico,
        caption: 'Atención materna',
        cardBg: config.redesGinecoBg,
        titleColor: config.redesGinecoTitleColor,
        accent: config.redesGinecoAccent,
        textColor: config.redesGinecoText,
      },
      {
        title: 'Serv. Social / Amb.',
        value: data.servicioSocialYAmbulancia,
        caption: `Amb ${fmtInt(data.ambulanciasCount)} · Soc ${fmtInt(data.servicioSocialCount)}`,
        cardBg: config.redesServicioBg,
        titleColor: config.redesServicioTitleColor,
        accent: config.redesServicioAccent,
        textColor: config.redesServicioText,
      },
      {
        title: 'Incendios',
        value: data.incendiosTotal,
        caption: `Est ${data.incendiosSubs[0].count} · For ${data.incendiosSubs[1].count} · Veh ${data.incendiosSubs[2].count}`,
        cardBg: config.redesIncendiosBg,
        titleColor: config.redesIncendiosTitleColor,
        accent: config.redesIncendiosAccent,
        textColor: config.redesIncendiosText,
      },
      {
        title: 'Monitoreo / Riesgos',
        value: data.monitoreoYRiesgos,
        caption: 'Lluvias, árboles, evac.',
        cardBg: config.redesMonitoreoBg,
        titleColor: config.redesMonitoreoTitleColor,
        accent: config.redesMonitoreoAccent,
        textColor: config.redesMonitoreoText,
      },
      {
        title: 'Falsa Alarma',
        value: data.falsaAlarma,
        caption: 'Llamadas sin incidente',
        cardBg: config.redesFalsaBg,
        titleColor: config.redesFalsaTitleColor,
        accent: config.redesFalsaAccent,
        textColor: config.redesFalsaText,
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
        showCaption: showSubMicro,
        cardBg: m.cardBg,
        titleColor: m.titleColor,
        accent: m.accent,
        textColor: m.textColor,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    });

    // Fila 4: Barra FALLECIDOS TOTAL con sub-cuadros internos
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
        innerBg: config.redesFallecidosInnerBg,
        titleColor: config.redesFallecidosTitleColor,
        accentColor: config.redesFallecidosAccent,
        textColor: config.redesFallecidosText,
        showSubtext: showSubFallecidos,
        darkMode,
      });
    }

    // 3) COLUMNA DERECHA: Top Equipos / Ambulancias + Top Tipos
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
        barColor: config.redesRankingsBarColor,
        cardBg: config.redesRankingsBg,
        titleColor: config.redesRankingsTitleColor,
        textColor: config.redesRankingsText,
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
        barColor: config.redesRankingsBarColor,
        cardBg: config.redesRankingsBg,
        titleColor: config.redesRankingsTitleColor,
        textColor: config.redesRankingsText,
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
        barColor: config.redesRankingsBarColor,
        cardBg: config.redesRankingsBg,
        titleColor: config.redesRankingsTitleColor,
        textColor: config.redesRankingsText,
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
        barColor: config.redesRankingsBarColor,
        cardBg: config.redesRankingsBg,
        titleColor: config.redesRankingsTitleColor,
        textColor: config.redesRankingsText,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    }

    // --- BLOQUES VISIBLES DE CAMPOS ADICIONALES DE LA API ---
    if (hasExtraFields) {
      drawExtraFieldsStrip(ctx, {
        x: pad,
        y: bodyY + bodyH + 12,
        w: W - pad * 2,
        h: 106,
        fields: extraFields,
        cardBg: config.redesRankingsBg,
        accentColor: config.redesColorPrimario,
        textColor: config.redesRankingsText,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    }

    // --- PIE INSTITUCIONAL (sin traslapes entre columnas) ---
    const footY = hasExtraFields ? 978 : 954;
    const footH = hasExtraFields ? 82 : 106;
    drawCard(
      ctx,
      pad,
      footY,
      W - pad * 2,
      footH,
      22,
      config.redesFooterBg,
      getCardBorder(config.redesFooterBg, darkMode),
      darkMode
    );

    ctx.save();
    if (hasExtraFields) {
      // Pie limpio de 4 zonas con límites estrictos (cero solapamiento)
      const phoneX = pad + 20;
      const phoneW = 180;
      const phoneText = config.redesTelefonoEmergencia || '2284-5792';
      roundedRectPath(ctx, phoneX, footY + 21, phoneW, 40, 12);
      ctx.fillStyle = config.redesFooterPhoneBg;
      ctx.fill();
      ctx.fillStyle = config.redesFooterPhoneText;
      const phoneFont = fitFontSize(ctx, phoneText, phoneW - 18, 21, 14, 800);
      ctx.font = `800 ${phoneFont}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(phoneText, phoneX + phoneW / 2, footY + 48);

      const webX = phoneX + phoneW + 18;
      const webW = 240;
      ctx.textAlign = 'left';
      ctx.fillStyle = footerTextColor;
      const webText = config.redesSitioWeb || 'www.cruzverdesv.org';
      ctx.font = `700 ${fitFontSize(ctx, webText, webW, 13, 10, 700)}px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, webText, webW), webX, footY + 36);
      ctx.fillStyle = footerSubColor;
      const srcText = config.redesFuente || 'Fuente: Cruz Verde Salvadoreña';
      ctx.font = `500 ${fitFontSize(ctx, srcText, webW, 11.2, 9, 500)}px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, srcText, webW), webX, footY + 55);

      const rightSocW = 430;
      const noteX = webX + webW + 20;
      const noteW = Math.max(220, W - pad - 20 - rightSocW - 20 - noteX);
      const noteSurfaceDark = isDarkHex(config.redesFooterNoteBg);
      roundedRectPath(ctx, noteX, footY + 11, noteW, footH - 22, 14);
      ctx.fillStyle = config.redesFooterNoteBg;
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = noteSurfaceDark ? '#F8FAFC' : config.redesColorTexto;
      ctx.font = `700 12px ${FONT_STACK}`;
      const noteLines = wrapTextLines(ctx, `NOTA: ${periodNote}`, noteW - 28, 2);
      if (noteLines.length === 1) {
        ctx.fillText(noteLines[0], noteX + noteW / 2, footY + 36);
        ctx.fillStyle = noteSurfaceDark ? 'rgba(203,213,225,0.85)' : config.redesColorTextoSecundario;
        ctx.font = `600 10.5px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, updatedText, noteW - 28), noteX + noteW / 2, footY + 56);
      } else {
        ctx.fillText(noteLines[0], noteX + noteW / 2, footY + 31);
        ctx.fillText(noteLines[1], noteX + noteW / 2, footY + 47);
        ctx.fillStyle = noteSurfaceDark ? 'rgba(203,213,225,0.85)' : config.redesColorTextoSecundario;
        ctx.font = `600 10px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, updatedText, noteW - 28), noteX + noteW / 2, footY + 63);
      }

      const socX = W - pad - 20 - rightSocW;
      ctx.textAlign = 'left';
      socials.forEach((s, idx) => {
        const sy = footY + 24 + idx * 21;
        drawSocialRow(ctx, {
          x: socX,
          y: sy,
          tag: s.tag,
          label: s.val,
          img: s.img,
          maxTextW: rightSocW - 36,
          accentColor: config.redesColorPrimario,
          textColor: footerTextColor,
          surfaceDark: footerSurfaceDark,
          fontSize: 11.5,
        });
      });
    } else {
      // Izquierda: Teléfono + Web + Fuente
      ctx.textAlign = 'left';
      ctx.fillStyle = config.redesColorPrimario;
      ctx.font = `800 12px ${FONT_STACK}`;
      ctx.fillText('EMERGENCIAS 24/7', pad + 24, footY + 28);

      const phoneText = config.redesTelefonoEmergencia || '2284-5792';
      roundedRectPath(ctx, pad + 24, footY + 36, 198, 42, 12);
      ctx.fillStyle = config.redesFooterPhoneBg;
      ctx.fill();
      ctx.fillStyle = config.redesFooterPhoneText;
      ctx.font = `800 24px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(phoneText, pad + 24 + 99, footY + 65);

      ctx.textAlign = 'left';
      ctx.fillStyle = footerTextColor;
      ctx.font = `700 13px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, config.redesSitioWeb || 'www.cruzverdesv.org', 216), pad + 236, footY + 54);
      ctx.fillStyle = footerSubColor;
      ctx.font = `500 11.5px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, config.redesFuente || 'Fuente: Cruz Verde Salvadoreña', 216), pad + 236, footY + 74);

      // Centro: Nota oficial de período (soporta 1 o 2 líneas limpias sin apretar)
      const noteBoxX = pad + 468;
      const noteBoxW = W - pad * 2 - 468 - 442;
      const noteSurfaceDark = isDarkHex(config.redesFooterNoteBg);
      roundedRectPath(ctx, noteBoxX, footY + 14, noteBoxW, footH - 28, 16);
      ctx.fillStyle = config.redesFooterNoteBg;
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = noteSurfaceDark ? '#F8FAFC' : config.redesColorTexto;
      ctx.font = `700 13px ${FONT_STACK}`;
      const noteLines = wrapTextLines(ctx, `NOTA: ${periodNote}`, noteBoxW - 36, 2);
      if (noteLines.length === 1) {
        ctx.fillText(noteLines[0], noteBoxX + noteBoxW / 2, footY + 46);
        ctx.fillStyle = noteSurfaceDark ? 'rgba(203,213,225,0.85)' : config.redesColorTextoSecundario;
        ctx.font = `600 11.5px ${FONT_STACK}`;
        const subNote = data.dateRange.hourFilterNote
          ? `${data.dateRange.hourFilterNote}  ·  ${updatedText}`
          : updatedText;
        ctx.fillText(truncateText(ctx, subNote, noteBoxW - 36), noteBoxX + noteBoxW / 2, footY + 70);
      } else {
        ctx.fillText(noteLines[0], noteBoxX + noteBoxW / 2, footY + 37);
        ctx.fillText(noteLines[1], noteBoxX + noteBoxW / 2, footY + 56);
        ctx.fillStyle = noteSurfaceDark ? 'rgba(203,213,225,0.85)' : config.redesColorTextoSecundario;
        ctx.font = `600 11px ${FONT_STACK}`;
        const subNote = data.dateRange.hourFilterNote
          ? `${data.dateRange.hourFilterNote}  ·  ${updatedText}`
          : updatedText;
        ctx.fillText(truncateText(ctx, subNote, noteBoxW - 36), noteBoxX + noteBoxW / 2, footY + 78);
      }

      // Derecha: Redes Sociales con logos subidos o badges
      const socX = W - pad - 414;
      ctx.textAlign = 'left';
      ctx.fillStyle = config.redesColorPrimario;
      ctx.font = `800 11.5px ${FONT_STACK}`;
      ctx.fillText('SÍGUENOS EN REDES OFICIALES', socX, footY + 25);

      socials.forEach((s, idx) => {
        const sy = footY + 47 + idx * 23;
        drawSocialRow(ctx, {
          x: socX,
          y: sy,
          tag: s.tag,
          label: s.val,
          img: s.img,
          maxTextW: 356,
          accentColor: config.redesColorPrimario,
          textColor: footerTextColor,
          surfaceDark: footerSurfaceDark,
          fontSize: 12.5,
        });
      });
    }
    ctx.restore();
  } else {
    // =========================================================================
    // LAYOUT VERTICAL 1080 x 1920 (9:16 · Stories, Reels, WhatsApp, TikTok)
    // =========================================================================
    const pad = 28;
    const gap = 16;
    const cw = W - pad * 2; // 1024px

    // --- HEADER (y=20, h=162) ---
    const headY = 20;
    const headH = 162;
    const logoSize = 110;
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

    const centerTextW =
      cw - (config.mostrarLogoIzquierdo ? logoSize + 24 : 0) - (hasRight ? logoSize + 24 : 0);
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

    ctx.fillStyle = config.redesColorTitulos || config.redesColorTexto;
    ctx.font = `800 30px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, title || config.redesTitulo, centerTextW), centerTextX, headY + 75);

    const subStr = subtitle.trim() || config.redesSubtitulo;
    if (subStr) {
      ctx.font = `700 12.5px ${FONT_STACK}`;
      const chipText = truncateText(ctx, subStr.toUpperCase(), centerTextW - 30);
      const chipW = ctx.measureText(chipText).width + 28;
      roundedRectPath(ctx, centerTextX - chipW / 2, headY + 90, chipW, 28, 14);
      ctx.fillStyle = hexToRgba(config.redesColorPrimario, darkMode ? 0.24 : 0.12);
      ctx.fill();
      ctx.fillStyle = config.redesColorPrimario;
      ctx.fillText(chipText, centerTextX, headY + 109);
    }

    ctx.fillStyle = config.redesColorTextoSecundario;
    ctx.font = `600 12.5px ${FONT_STACK}`;
    ctx.fillText(
      truncateText(ctx, `${data.dateRange.shortLabel}  ·  ${updatedText}`, cw),
      W / 2,
      headY + 150
    );
    ctx.restore();

    // --- FILA HERO: CASOS ATENDIDOS + CASOS POR GÉNERO (h=178) ---
    let cy = headY + headH + gap;
    const heroRowH = 178;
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
        config.redesHeroBg || config.redesColorAcentoHero,
        config.redesHeroText || '#FFFFFF',
        showSubHero,
        darkMode
      );

      drawCard(
        ctx,
        pad + heroW + gap,
        cy,
        genW,
        heroRowH,
        24,
        config.redesGeneroBg,
        getCardBorder(config.redesGeneroBg, darkMode),
        darkMode
      );
      ctx.save();
      ctx.fillStyle = genderSurfaceDark ? '#F8FAFC' : config.redesColorTitulos;
      ctx.font = `700 13.5px ${FONT_STACK}`;
      ctx.textAlign = 'left';
      ctx.fillText('CASOS POR GÉNERO', pad + heroW + gap + 20, cy + 28);
      if (data.ndGenero > 0) {
        ctx.fillStyle = getMutedColorForSurface(config.redesGeneroBg, config.redesColorTextoSecundario);
        ctx.font = `600 11.5px ${FONT_STACK}`;
        ctx.textAlign = 'right';
        ctx.fillText(`ND: ${fmtInt(data.ndGenero)}`, pad + cw - 20, cy + 28);
      }
      ctx.restore();

      drawSemiGauge(
        ctx,
        pad + heroW + gap + genW * 0.27,
        cy + 128,
        60,
        data.mujeresPct,
        config.redesMujeresAccent,
        genderTrackColor,
        'MUJERES',
        data.mujeres,
        config.redesGeneroText,
        getMutedColorForSurface(config.redesGeneroBg, config.redesColorTextoSecundario)
      );
      drawSemiGauge(
        ctx,
        pad + heroW + gap + genW * 0.73,
        cy + 128,
        60,
        data.hombresPct,
        config.redesHombresAccent,
        genderTrackColor,
        'HOMBRES',
        data.hombres,
        config.redesGeneroText,
        getMutedColorForSurface(config.redesGeneroBg, config.redesColorTextoSecundario)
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
        config.redesHeroBg || config.redesColorAcentoHero,
        config.redesHeroText || '#FFFFFF',
        showSubHero,
        darkMode
      );
    }
    cy += heroRowH + gap;

    // --- FILA 2: Accidentes de Tránsito + Emergencias Médicas (h=256) ---
    const halfW = (cw - gap) / 2;
    const mainRowH = 256;
    drawHeroMetricCard(ctx, {
      x: pad,
      y: cy,
      w: halfW,
      h: mainRowH,
      title: 'Accidentes de Tránsito',
      total: data.transitoTotal,
      subs: data.transitoSubs,
      cardBg: config.redesTransitoBg,
      innerBg: config.redesTransitoInnerBg,
      titleColor: config.redesTransitoTitleColor,
      accent: config.redesTransitoAccent,
      textColor: config.redesTransitoText,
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
      cardBg: config.redesMedicasBg,
      innerBg: config.redesMedicasInnerBg,
      titleColor: config.redesMedicasTitleColor,
      accent: config.redesMedicasAccent,
      textColor: config.redesMedicasText,
      subTextColor: config.redesColorTextoSecundario,
      darkMode,
      subCols: 2,
    });
    cy += mainRowH + gap;

    // --- FILA 3: Rescates (h=168) ---
    const resH = 168;
    const resCardDark = isDarkHex(config.redesRescatesBg);
    const resInnerDark = isDarkHex(config.redesRescatesInnerBg);
    drawCard(
      ctx,
      pad,
      cy,
      cw,
      resH,
      24,
      config.redesRescatesBg,
      getCardBorder(config.redesRescatesBg, darkMode),
      darkMode
    );
    ctx.save();
    const resLeftW = 216;
    roundedRectPath(ctx, pad + 20, cy + 16, 42, 4.5, 2.5);
    ctx.fillStyle = config.redesRescatesAccent;
    ctx.fill();
    ctx.fillStyle = config.redesRescatesTitleColor;
    ctx.font = `700 13.5px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.fillText('RESCATES', pad + 20, cy + 42);

    ctx.fillStyle = config.redesRescatesAccent;
    if (showSubRescates) {
      ctx.font = `800 50px ${FONT_STACK}`;
      ctx.fillText(fmtInt(data.rescatesTotal), pad + 20, cy + 100);
      ctx.fillStyle = resCardDark ? 'rgba(241,245,249,0.78)' : config.redesColorTextoSecundario;
      ctx.font = `600 11.5px ${FONT_STACK}`;
      ctx.fillText('Operaciones técnicas', pad + 20, cy + resH - 20);
    } else {
      ctx.font = `800 56px ${FONT_STACK}`;
      ctx.fillText(fmtInt(data.rescatesTotal), pad + 20, cy + Math.round(resH * 0.72));
    }

    const resGridX = pad + resLeftW;
    const resGridW = cw - resLeftW - 20;
    const resGap = 10;
    const resTileW = (resGridW - resGap * (data.rescatesSubs.length - 1)) / data.rescatesSubs.length;
    const resTileH = resH - 34;
    const resInnerBorder = resInnerDark
      ? 'rgba(255,255,255,0.14)'
      : hexToRgba(config.redesRescatesAccent, 0.2);

    data.rescatesSubs.forEach((s, i) => {
      const rx = resGridX + i * (resTileW + resGap);
      const ry = cy + 17;
      roundedRectPath(ctx, rx, ry, resTileW, resTileH, 16);
      ctx.fillStyle = config.redesRescatesInnerBg;
      ctx.fill();
      ctx.strokeStyle = resInnerBorder;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = resInnerDark ? config.redesRescatesTitleColor : config.redesColorTextoSecundario;
      ctx.font = `700 11.5px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, s.label.toUpperCase(), resTileW - 12), rx + resTileW / 2, ry + 36);

      ctx.fillStyle = config.redesRescatesText;
      ctx.font = `800 35px ${FONT_STACK}`;
      ctx.fillText(fmtInt(s.count), rx + resTileW / 2, ry + resTileH - 28);
    });
    ctx.restore();
    cy += resH + gap;

    // --- FILA 4: 5 Micro-tarjetas Operativas (h=152) ---
    const microH = 152;
    const microGap = 12;
    const microW = (cw - microGap * 4) / 5;
    const microItems = [
      {
        title: 'Ginecoobst.',
        value: data.ginecoobstetrico,
        caption: 'Atención materna',
        cardBg: config.redesGinecoBg,
        titleColor: config.redesGinecoTitleColor,
        accent: config.redesGinecoAccent,
        textColor: config.redesGinecoText,
      },
      {
        title: 'Serv. Social',
        value: data.servicioSocialYAmbulancia,
        caption: `Amb ${fmtInt(data.ambulanciasCount)} · Soc ${fmtInt(data.servicioSocialCount)}`,
        cardBg: config.redesServicioBg,
        titleColor: config.redesServicioTitleColor,
        accent: config.redesServicioAccent,
        textColor: config.redesServicioText,
      },
      {
        title: 'Incendios',
        value: data.incendiosTotal,
        caption: `E ${data.incendiosSubs[0].count} · F ${data.incendiosSubs[1].count} · V ${data.incendiosSubs[2].count}`,
        cardBg: config.redesIncendiosBg,
        titleColor: config.redesIncendiosTitleColor,
        accent: config.redesIncendiosAccent,
        textColor: config.redesIncendiosText,
      },
      {
        title: 'Monitoreo',
        value: data.monitoreoYRiesgos,
        caption: 'Riesgos y lluvias',
        cardBg: config.redesMonitoreoBg,
        titleColor: config.redesMonitoreoTitleColor,
        accent: config.redesMonitoreoAccent,
        textColor: config.redesMonitoreoText,
      },
      {
        title: 'Falsa Alarma',
        value: data.falsaAlarma,
        caption: 'Sin incidente',
        cardBg: config.redesFalsaBg,
        titleColor: config.redesFalsaTitleColor,
        accent: config.redesFalsaAccent,
        textColor: config.redesFalsaText,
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
        showCaption: showSubMicro,
        cardBg: m.cardBg,
        titleColor: m.titleColor,
        accent: m.accent,
        textColor: m.textColor,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    });
    cy += microH + gap;

    // --- FILA 5: FALLECIDOS TOTAL (h=148) ---
    if (config.redesMostrarFallecidos) {
      const fallH = 148;
      drawFallecidosBar(ctx, {
        x: pad,
        y: cy,
        w: cw,
        h: fallH,
        total: data.fallecidosTotal,
        subs: data.fallecidosSubs,
        bgColor: config.redesColorFallecidosBg,
        innerBg: config.redesFallecidosInnerBg,
        titleColor: config.redesFallecidosTitleColor,
        accentColor: config.redesFallecidosAccent,
        textColor: config.redesFallecidosText,
        showSubtext: showSubFallecidos,
        darkMode,
      });
      cy += fallH + gap;
    }

    // --- FILA 6: RANKINGS BENTO GRID ---
    const footH = 190;
    const footY = H - pad - footH;
    const hasExtraV = extraFields.length > 0;
    const extraStripH = hasExtraV ? 112 : 0;
    const rankingsAvailH = footY - cy - gap - (hasExtraV ? extraStripH + gap : 0);

    const visibleRankings: Array<{ title: string; rows: Array<{ label: string; count: number }> }> = [];
    if (config.redesMostrarSeccionales) {
      visibleRankings.push({ title: 'SECCIONALES', rows: data.topSeccionales });
    }
    if (config.redesMostrarDepartamentos) {
      visibleRankings.push({ title: 'DEPARTAMENTOS', rows: data.topDepartamentos });
    }
    if (config.redesMostrarEquipos) {
      visibleRankings.push({ title: 'EQUIPOS / AMBULANCIAS', rows: data.topEquipos });
    }
    if (config.redesMostrarTipos) {
      visibleRankings.push({ title: 'TIPOS DE EMERGENCIA (TOP)', rows: data.topTipos });
    }

    if (visibleRankings.length > 0 && rankingsAvailH > 140) {
      const cols = visibleRankings.length === 1 ? 1 : 2;
      const rowsCnt = Math.ceil(visibleRankings.length / cols);
      const cellW = (cw - gap * (cols - 1)) / cols;
      const cellH = (rankingsAvailH - gap * (rowsCnt - 1)) / rowsCnt;
      const maxListRows = Math.max(4, Math.min(12, Math.floor((cellH - 58) / 29)));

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
          barColor: config.redesRankingsBarColor,
          cardBg: config.redesRankingsBg,
          titleColor: config.redesRankingsTitleColor,
          textColor: config.redesRankingsText,
          subTextColor: config.redesColorTextoSecundario,
          darkMode,
          compact: true,
        });
      });
    }

    if (hasExtraV) {
      drawExtraFieldsStrip(ctx, {
        x: pad,
        y: footY - extraStripH - gap,
        w: cw,
        h: extraStripH,
        fields: extraFields,
        cardBg: config.redesRankingsBg,
        accentColor: config.redesColorPrimario,
        textColor: config.redesRankingsText,
        subTextColor: config.redesColorTextoSecundario,
        darkMode,
      });
    }

    // --- PIE INSTITUCIONAL VERTICAL (h=190) ---
    drawCard(
      ctx,
      pad,
      footY,
      cw,
      footH,
      24,
      config.redesFooterBg,
      getCardBorder(config.redesFooterBg, darkMode),
      darkMode
    );

    ctx.save();
    // Banda superior de nota con fecha y horas exactas
    const noteSurfaceDark = isDarkHex(config.redesFooterNoteBg);
    roundedRectPath(ctx, pad + 20, footY + 15, cw - 40, 68, 14);
    ctx.fillStyle = config.redesFooterNoteBg;
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = noteSurfaceDark ? '#F8FAFC' : config.redesColorTexto;
    ctx.font = `700 13px ${FONT_STACK}`;
    const vNoteLines = wrapTextLines(ctx, `NOTA: ${periodNote}`, cw - 76, 2);
    if (vNoteLines.length === 1) {
      ctx.fillText(vNoteLines[0], W / 2, footY + 42);
      ctx.fillStyle = noteSurfaceDark ? 'rgba(203,213,225,0.85)' : config.redesColorTextoSecundario;
      ctx.font = `600 11.5px ${FONT_STACK}`;
      const subNote = data.dateRange.hourFilterNote
        ? `${data.dateRange.hourFilterNote}  ·  ${config.redesFuente}`
        : `${config.redesFuente}  ·  ${updatedText}`;
      ctx.fillText(truncateText(ctx, subNote, cw - 76), W / 2, footY + 66);
    } else {
      ctx.fillText(vNoteLines[0], W / 2, footY + 35);
      ctx.fillText(vNoteLines[1], W / 2, footY + 53);
      ctx.fillStyle = noteSurfaceDark ? 'rgba(203,213,225,0.85)' : config.redesColorTextoSecundario;
      ctx.font = `600 11px ${FONT_STACK}`;
      const subNote = data.dateRange.hourFilterNote
        ? `${data.dateRange.hourFilterNote}  ·  ${config.redesFuente}`
        : `${config.redesFuente}  ·  ${updatedText}`;
      ctx.fillText(truncateText(ctx, subNote, cw - 76), W / 2, footY + 73);
    }

    // Banda inferior: Teléfono + Web (izq) y Redes Sociales (der)
    const botY = footY + 100;
    ctx.textAlign = 'left';
    ctx.fillStyle = config.redesColorPrimario;
    ctx.font = `800 12px ${FONT_STACK}`;
    ctx.fillText('EMERGENCIAS 24/7', pad + 24, botY + 12);

    roundedRectPath(ctx, pad + 24, botY + 21, 212, 46, 13);
    ctx.fillStyle = config.redesFooterPhoneBg;
    ctx.fill();
    ctx.fillStyle = config.redesFooterPhoneText;
    ctx.font = `800 26px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText(config.redesTelefonoEmergencia || '2284-5792', pad + 24 + 106, botY + 53);

    ctx.textAlign = 'left';
    ctx.fillStyle = footerTextColor;
    ctx.font = `700 14px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, config.redesSitioWeb || 'www.cruzverdesv.org', 360), pad + 252, botY + 43);
    ctx.fillStyle = footerSubColor;
    ctx.font = `500 12px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, config.redesFuente || 'Fuente: Cruz Verde Salvadoreña', 360), pad + 252, botY + 63);

    // Redes a la derecha con logos subidos o badges
    const socX = pad + cw - 344;
    socials.forEach((s, idx) => {
      const sy = botY + 17 + idx * 24;
      drawSocialRow(ctx, {
        x: socX,
        y: sy,
        tag: s.tag,
        label: s.val,
        img: s.img,
        maxTextW: 292,
        accentColor: config.redesColorPrimario,
        textColor: footerTextColor,
        surfaceDark: footerSurfaceDark,
        fontSize: 13.5,
      });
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
  const [exportScale, setExportScale] = useState<1 | 2 | 3>(
    reportConfig.redesEscalaDefault || 2
  );
  const [title, setTitle] = useState(reportConfig.redesTitulo);
  const [subtitle, setSubtitle] = useState(reportConfig.redesSubtitulo);
  const [customPeriodNote, setCustomPeriodNote] = useState('');
  const [activePresetId, setActivePresetId] = useState(reportConfig.redesTemaPreset);
  const [showSubtextsQuick, setShowSubtextsQuick] = useState(reportConfig.redesMostrarSubtextos);
  const [rendering, setRendering] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const consolidadoData = useMemo(
    () => computeConsolidadoRedesData(records, summary, filters),
    [records, summary, filters]
  );

  const extraFieldsForRedes = useMemo(() => {
    const keys = Array.isArray(reportConfig.extraFieldsRedes) ? reportConfig.extraFieldsRedes : [];
    return keys
      .map((k) => summarizeExtraApiField(records, k, 3))
      .filter((s) => s.nonEmptyCount > 0)
      .slice(0, 6);
  }, [reportConfig.extraFieldsRedes, records]);

  const baseW = orientation === 'horizontal' ? 1920 : 1080;
  const baseH = orientation === 'horizontal' ? 1080 : 1920;
  const outputW = baseW * exportScale;
  const outputH = baseH * exportScale;
  const outputDimsLabel = `${outputW}×${outputH}`;

  // Al abrir el modal, sincronizar defaults con Configuración de Reporte y período actual
  useEffect(() => {
    if (isOpen) {
      setOrientation(reportConfig.redesOrientacionDefault);
      setFormat(reportConfig.redesFormatoDefault);
      setExportScale(reportConfig.redesEscalaDefault || 2);
      setTitle(reportConfig.redesTitulo);
      setSubtitle(reportConfig.redesSubtitulo);
      setCustomPeriodNote(consolidadoData.dateRange.formalNote);
      setActivePresetId(reportConfig.redesTemaPreset);
      setShowSubtextsQuick(reportConfig.redesMostrarSubtextos);
      setDoneMsg(null);
    }
  }, [
    isOpen,
    reportConfig.redesOrientacionDefault,
    reportConfig.redesFormatoDefault,
    reportConfig.redesEscalaDefault,
    reportConfig.redesTitulo,
    reportConfig.redesSubtitulo,
    reportConfig.redesTemaPreset,
    reportConfig.redesMostrarSubtextos,
    consolidadoData.dateRange.formalNote,
  ]);

  // Permite cambiar rápidamente de paleta iOS o alternar subtextos sin perder la configuración guardada
  const effectiveConfig = useMemo<EmergenciasReportConfig>(() => {
    const base =
      activePresetId === reportConfig.redesTemaPreset
        ? reportConfig
        : (() => {
            const preset = REDES_COLOR_PRESETS.find((p) => p.id === activePresetId);
            return preset ? { ...reportConfig, redesTemaPreset: preset.id, ...preset.colors } : reportConfig;
          })();
    return {
      ...base,
      redesMostrarSubtextos: showSubtextsQuick,
    };
  }, [reportConfig, activePresetId, showSubtextsQuick]);

  const effectiveLeftLogo = effectiveConfig.logoIzquierdoUrl || logos?.dashboard || '/logo.png';

  const redraw = useCallback(async () => {
    if (!isOpen || !canvasRef.current) return;
    setRendering(true);
    try {
      await renderConsolidadoCanvas(canvasRef.current, {
        orientation,
        scale: 1, // Vista previa rápida a 1x (la exportación usa el escalado HD 1x/2x/3x)
        data: consolidadoData,
        extraFields: extraFieldsForRedes,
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
    extraFieldsForRedes,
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
    setDownloading(true);
    setDoneMsg(null);
    try {
      const exportCanvas = document.createElement('canvas');
      let appliedScale: 1 | 2 | 3 = exportScale;

      await renderConsolidadoCanvas(exportCanvas, {
        orientation,
        scale: appliedScale,
        data: consolidadoData,
        extraFields: extraFieldsForRedes,
        config: effectiveConfig,
        title: title.trim() || effectiveConfig.redesTitulo,
        subtitle: subtitle.trim(),
        periodNote: customPeriodNote.trim() || consolidadoData.dateRange.formalNote,
        leftLogoSrc: effectiveLeftLogo,
        rightLogoSrc: effectiveConfig.logoDerechoUrl,
      });

      const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
      const quality = format === 'jpg' ? 0.96 : undefined;

      let blob: Blob | null = await new Promise((resolve) =>
        exportCanvas.toBlob((b) => resolve(b), mime, quality)
      );

      // Si el navegador/móvil alcanzó su límite de memoria con 300%, reintentar en 200% automáticamente
      if (!blob && appliedScale === 3) {
        appliedScale = 2;
        await renderConsolidadoCanvas(exportCanvas, {
          orientation,
          scale: appliedScale,
          data: consolidadoData,
          extraFields: extraFieldsForRedes,
          config: effectiveConfig,
          title: title.trim() || effectiveConfig.redesTitulo,
          subtitle: subtitle.trim(),
          periodNote: customPeriodNote.trim() || consolidadoData.dateRange.formalNote,
          leftLogoSrc: effectiveLeftLogo,
          rightLogoSrc: effectiveConfig.logoDerechoUrl,
        });
        blob = await new Promise((resolve) =>
          exportCanvas.toBlob((b) => resolve(b), mime, quality)
        );
      }

      if (!blob) {
        setDoneMsg('No se pudo generar la imagen en esta resolución. Intenta con escala 100% o 200%.');
        return;
      }

      const finalDims = `${baseW * appliedScale}x${baseH * appliedScale}`;
      const stamp = getElSalvadorDateString(new Date());
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `consolidado_emergencias_${finalDims}_${appliedScale * 100}pct_${stamp}.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

      const mb = (blob.size / (1024 * 1024)).toFixed(2);
      setDoneMsg(
        `Consolidado HD descargado en ${finalDims} px (${appliedScale * 100}% · ${format.toUpperCase()} · ${mb} MB). Listo para WhatsApp HD y redes sociales.`
      );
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

            {/* 2. Formato y Escala HD / WhatsApp */}
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-slate-800">
                2. Formato y escala HD (redes y WhatsApp)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'png', label: 'PNG', desc: 'Máxima nitidez' },
                    { id: 'jpg', label: 'JPG (96%)', desc: 'Alta calidad liviana' },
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

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                {(
                  [
                    { scale: 1, label: '100%', tag: 'Full HD' },
                    { scale: 2, label: '200%', tag: 'Ultra HD' },
                    { scale: 3, label: '300%', tag: 'Máx. HD' },
                  ] as Array<{ scale: 1 | 2 | 3; label: string; tag: string }>
                ).map((opt) => {
                  const active = exportScale === opt.scale;
                  return (
                    <button
                      key={opt.scale}
                      type="button"
                      onClick={() => setExportScale(opt.scale)}
                      className={`px-2 py-2 rounded-lg border text-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-xs font-bold tabular-nums">{opt.label}</p>
                      <p className={`text-[10px] ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                        {opt.tag}
                      </p>
                    </button>
                  );
                })}
              </div>

              <p className="text-[11px] text-slate-500 bg-white border border-slate-200 rounded-lg px-2.5 py-2 leading-snug tabular-nums">
                Salida real: <strong className="text-slate-900 font-mono">{outputDimsLabel} px</strong>
                {exportScale >= 2
                  ? ' · Compatible con envío en HD en WhatsApp e Instagram sin pixelarse.'
                  : ' · Resolución base Full HD. Usa 200% o 300% para activar calidad HD en WhatsApp.'}
              </p>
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
                          style={{ backgroundColor: p.colors.redesTransitoBg }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-slate-300"
                          style={{ backgroundColor: p.colors.redesColorPrimario }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showSubtextsQuick}
                  onChange={(e) => setShowSubtextsQuick(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Mostrar textos debajo de cifras</span>
              </label>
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
            Renderizado vectorial nítido a{' '}
            <span className="font-mono font-semibold text-slate-700">
              {outputDimsLabel} px ({exportScale * 100}%)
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
                  Exportando HD...
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  Descargar {format.toUpperCase()} HD ({outputDimsLabel})
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
