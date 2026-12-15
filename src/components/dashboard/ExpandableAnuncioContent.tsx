import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface ExpandableAnuncioContentProps {
  /** Clave única del anuncio actual (reinicia medición al cambiar de slide) */
  contentKey: string | number;
  /** Altura fija/máxima en píxeles cuando está contraído */
  collapsedHeightPx?: number;
  /** Si true, mantiene exactamente la misma altura mínima y máxima cuando está contraído */
  uniformHeight?: boolean;
  /** Estado controlado opcional */
  expanded?: boolean;
  onToggleExpand?: (nextExpanded: boolean) => void;
  /** Clases del degradado inferior cuando el contenido sobresale */
  fadeGradientClass?: string;
  children: React.ReactNode;
}

export default function ExpandableAnuncioContent({
  contentKey,
  collapsedHeightPx = 140,
  uniformHeight = true,
  expanded: controlledExpanded,
  onToggleExpand,
  fadeGradientClass = 'from-white/95 via-white/70 to-transparent',
  children,
}: ExpandableAnuncioContentProps) {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const innerRef = useRef<HTMLDivElement>(null);

  const isControlled = typeof controlledExpanded === 'boolean';
  const isExpanded = isControlled ? controlledExpanded : internalExpanded;

  const setExpanded = (next: boolean) => {
    if (!isControlled) setInternalExpanded(next);
    onToggleExpand?.(next);
  };

  // Reiniciar colapso interno si cambia el anuncio
  useEffect(() => {
    if (!isControlled) {
      setInternalExpanded(false);
    }
  }, [contentKey, isControlled]);

  // Medir si el contenido sobresale de collapsedHeightPx (incluyendo cambios de tamaño e imágenes)
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;

    const measure = () => {
      const naturalHeight = el.scrollHeight;
      setIsOverflowing(naturalHeight > collapsedHeightPx + 4);
    };

    measure();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }

    const imgs = Array.from(el.querySelectorAll('img'));
    imgs.forEach((img) => img.addEventListener('load', measure));
    window.addEventListener('resize', measure);

    return () => {
      ro?.disconnect();
      imgs.forEach((img) => img.removeEventListener('load', measure));
      window.removeEventListener('resize', measure);
    };
  }, [contentKey, collapsedHeightPx, children]);

  return (
    <div>
      <div
        className="relative overflow-hidden transition-all duration-300"
        style={
          isExpanded
            ? undefined
            : uniformHeight
            ? { height: `${collapsedHeightPx}px` }
            : { maxHeight: `${collapsedHeightPx}px` }
        }
      >
        <div ref={innerRef}>{children}</div>

        {!isExpanded && isOverflowing && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 bottom-0 h-11 bg-gradient-to-t ${fadeGradientClass}`}
          />
        )}
      </div>

      {uniformHeight ? (
        <div className="mt-2 min-h-[28px] flex items-center">
          {isOverflowing && (
            <button
              type="button"
              onClick={() => setExpanded(!isExpanded)}
              aria-expanded={isExpanded}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-emerald-800 bg-white/90 hover:bg-emerald-50 border border-emerald-200/90 shadow-2xs transition-colors cursor-pointer"
            >
              {isExpanded ? (
                <>
                  <span>Contraer mensaje</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  <span>Expandir mensaje</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      ) : (
        isOverflowing && (
          <div className="mt-2 flex items-center">
            <button
              type="button"
              onClick={() => setExpanded(!isExpanded)}
              aria-expanded={isExpanded}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-emerald-800 bg-emerald-50/80 hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer"
            >
              {isExpanded ? (
                <>
                  <span>Contraer mensaje</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  <span>Expandir mensaje</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        )
      )}
    </div>
  );
}
