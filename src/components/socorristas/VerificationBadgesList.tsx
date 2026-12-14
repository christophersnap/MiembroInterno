import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BadgeIconKey,
  BadgeId,
  BadgeStyleVariant,
  VerificationBadgeDefinition,
  sanitizeHexColor,
} from '../../lib/perfilSocialConfig';

function hexToRgba(hex: string, alpha: number): string {
  const clean = sanitizeHexColor(hex).replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function shiftHex(hex: string, delta: number): string {
  const clean = sanitizeHexColor(hex).replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 255) + delta));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 255) + delta));
  const b = Math.min(255, Math.max(0, (num & 255) + delta));
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Renderiza únicamente el ícono de la insignia (sin círculo contenedor),
 * aplicando el color y estilo visual directamente sobre la silueta del ícono.
 */
export function BadgeGlyph({
  icono,
  className = 'w-5 h-5',
  color,
  estilo = 'outline',
}: {
  icono: BadgeIconKey;
  className?: string;
  color?: string;
  estilo?: BadgeStyleVariant;
}) {
  const uid = useId().replace(/:/g, '');
  const safeColor = color ? sanitizeHexColor(color) : 'currentColor';
  const isFilled = estilo === 'solid' || estilo === 'gradient' || estilo === 'glow';
  const isSoft = estilo === 'soft';
  const gradId = `badge-grad-${uid}`;

  const mainFill =
    estilo === 'gradient' && color
      ? `url(#${gradId})`
      : isFilled
      ? safeColor
      : isSoft && color
      ? hexToRgba(safeColor, 0.2)
      : 'none';

  const mainStroke = isFilled ? 'none' : safeColor;
  const innerCheckStroke = isFilled ? '#ffffff' : safeColor;
  const glowStyle: React.CSSProperties | undefined =
    estilo === 'glow' && color
      ? { filter: `drop-shadow(0 0 5px ${hexToRgba(safeColor, 0.65)})` }
      : estilo === 'gradient' && color
      ? { filter: `drop-shadow(0 1px 2px ${hexToRgba(safeColor, 0.3)})` }
      : undefined;

  const defs =
    estilo === 'gradient' && color ? (
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={shiftHex(safeColor, 36)} />
          <stop offset="55%" stopColor={safeColor} />
          <stop offset="100%" stopColor={shiftHex(safeColor, -42)} />
        </linearGradient>
      </defs>
    ) : null;

  switch (icono) {
    case 'shield_check':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          style={glowStyle}
          aria-hidden="true"
          fill="none"
        >
          {defs}
          <path
            d="M12 2.25 4.5 5.4v5.85c0 4.95 3.18 9.48 7.5 10.95 4.32-1.47 7.5-6 7.5-10.95V5.4L12 2.25Z"
            fill={mainFill}
            stroke={mainStroke}
            strokeWidth={isFilled ? 0 : 1.9}
            strokeLinejoin="round"
          />
          <path
            d="M8.75 12.25 10.95 14.45 15.5 9.85"
            fill="none"
            stroke={innerCheckStroke}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'crown':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          style={glowStyle}
          aria-hidden="true"
          fill="none"
        >
          {defs}
          <path
            d="M3.2 7.5 7.5 11.4 12 4.8l4.5 6.6 4.3-3.9-1.6 10.2a1.6 1.6 0 0 1-1.58 1.35H6.38A1.6 1.6 0 0 1 4.8 17.7L3.2 7.5Z"
            fill={mainFill}
            stroke={mainStroke}
            strokeWidth={isFilled ? 0 : 1.9}
            strokeLinejoin="round"
          />
          {isFilled && (
            <path
              d="M6.6 16.4h10.8"
              stroke="#ffffff"
              strokeOpacity="0.55"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          )}
        </svg>
      );

    case 'award':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          style={glowStyle}
          aria-hidden="true"
          fill="none"
        >
          {defs}
          <path
            d="M8.2 13.8 6.8 21.2 12 18.7l5.2 2.5-1.4-7.4"
            fill={isFilled ? (estilo === 'gradient' && color ? `url(#${gradId})` : safeColor) : mainFill}
            fillOpacity={isFilled ? 0.82 : 1}
            stroke={mainStroke}
            strokeWidth={isFilled ? 0 : 1.9}
            strokeLinejoin="round"
          />
          <circle
            cx="12"
            cy="9.2"
            r="6.2"
            fill={mainFill}
            stroke={mainStroke}
            strokeWidth={isFilled ? 0 : 1.9}
          />
          <path
            d="M9.6 9.3 11.2 10.9 14.6 7.5"
            fill="none"
            stroke={innerCheckStroke}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'star':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          style={glowStyle}
          aria-hidden="true"
          fill="none"
        >
          {defs}
          <path
            d="M12 2.4 14.95 8.38 21.55 9.34 16.78 14 17.9 20.58 12 17.47 6.1 20.58 7.22 14 2.45 9.34 9.05 8.38 12 2.4Z"
            fill={mainFill}
            stroke={mainStroke}
            strokeWidth={isFilled ? 0 : 1.9}
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'badge_check':
    default:
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          style={glowStyle}
          aria-hidden="true"
          fill="none"
        >
          {defs}
          <path
            d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"
            fill={mainFill}
            stroke={mainStroke}
            strokeWidth={isFilled ? 0 : 1.9}
            strokeLinejoin="round"
          />
          <path
            d="m9 12 2 2 4-4"
            fill="none"
            stroke={innerCheckStroke}
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

export function VerificationBadgeItem({
  badge,
  size = 'md',
}: {
  badge: VerificationBadgeDefinition;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
  } | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const color = sanitizeHexColor(badge.color);

  const iconSize =
    size === 'sm' ? 'w-[18px] h-[18px]' : size === 'lg' ? 'w-6 h-6' : 'w-[22px] h-[22px]';

  const updatePosition = () => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const halfWidth = 120;
    const clampedLeft = Math.min(
      Math.max(centerX, halfWidth + 12),
      window.innerWidth - halfWidth - 12
    );
    const placement: 'top' | 'bottom' = rect.top >= 96 ? 'top' : 'bottom';
    const top = placement === 'top' ? rect.top - 8 : rect.bottom + 8;
    setCoords({ top, left: clampedLeft, placement });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleScrollOrResize = () => setOpen(false);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const handleOpen = () => {
    updatePosition();
    setOpen(true);
  };

  return (
    <span
      ref={triggerRef}
      className="relative inline-flex items-center justify-center align-middle"
      onMouseEnter={handleOpen}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            handleOpen();
          }
        }}
        onBlur={() => setOpen(false)}
        aria-label={`${badge.nombre}: ${badge.tooltip}`}
        className="inline-flex items-center justify-center p-0 bg-transparent border-0 transition-transform duration-150 hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-slate-900 rounded cursor-pointer shrink-0"
      >
        <BadgeGlyph
          icono={badge.icono}
          color={color}
          estilo={badge.estilo}
          className={iconSize}
        />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <span
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform:
                coords.placement === 'top'
                  ? 'translate(-50%, -100%)'
                  : 'translate(-50%, 0)',
              zIndex: 9999,
            }}
            className="pointer-events-none w-max max-w-[235px] rounded-xl bg-slate-900/95 backdrop-blur-md text-white px-3 py-2 text-left shadow-xl border border-white/10"
          >
            <span className="flex items-center gap-1.5 text-[11px] font-bold leading-tight text-white">
              <BadgeGlyph
                icono={badge.icono}
                color={color}
                estilo={badge.estilo === 'outline' ? 'solid' : badge.estilo}
                className="w-3.5 h-3.5 shrink-0"
              />
              <span className="truncate">{badge.nombre}</span>
            </span>
            {badge.tooltip && (
              <span className="mt-0.5 block text-[11px] font-normal leading-snug text-slate-200 whitespace-normal">
                {badge.tooltip}
              </span>
            )}
          </span>,
          document.body
        )}
    </span>
  );
}

export default function VerificationBadgesList({
  assignedIds,
  catalog,
  size = 'md',
}: {
  assignedIds: BadgeId[] | string[];
  catalog: VerificationBadgeDefinition[];
  size?: 'sm' | 'md' | 'lg';
}) {
  if (!Array.isArray(assignedIds) || assignedIds.length === 0) return null;

  const visibleBadges = assignedIds
    .map((id) => catalog.find((b) => b.id === id && b.enabled))
    .filter((b): b is VerificationBadgeDefinition => Boolean(b));

  if (visibleBadges.length === 0) return null;

  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      {visibleBadges.map((badge) => (
        <VerificationBadgeItem key={badge.id} badge={badge} size={size} />
      ))}
    </span>
  );
}
