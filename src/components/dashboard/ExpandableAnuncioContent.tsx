import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Maximize2 } from 'lucide-react';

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
  /** Si se define, el botón abre el modal completo en lugar de expandir inline */
  onOpenModal?: () => void;
  /** Mostrar el botón de ver más siempre (aún si el texto es corto) cuando se usa modo modal */
  alwaysShowModalButton?: boolean;
  /** Etiqueta personalizada para el botón en modo modal */
  modalButtonLabel?: string;
  /** Elemento extra opcional a la derecha del botón (ej. indicadores de adjuntos/enlace) */
  footerExtra?: React.ReactNode;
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
  onOpenModal,
  alwaysShowModalButton = false,
  modalButtonLabel = 'Expandir / Ver más',
  footerExtra,
  fadeGradientClass = 'from-white/95 via-white/70 to-transparent',
  children,
}: ExpandableAnuncioContentProps) {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const innerRef = useRef<HTMLDivElement>(null);

  const isModalMode = typeof onOpenModal === 'function';
  const isControlled = typeof controlledExpanded === 'boolean';
  const isExpanded = isModalMode ? false : isControlled ? controlledExpanded : internalExpanded;

  const setExpanded = (next: boolean) => {
    if (isModalMode) {
      onOpenModal?.();
      return;
    }
    if (!isControlled) setInternalExpanded(next);
    onToggleExpand?.(next);
  };

  useEffect(() => {
    if (!isControlled && !isModalMode) {
      setInternalExpanded(false);
    }
  }, [contentKey, isControlled, isModalMode]);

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

  const showButton = isModalMode ? alwaysShowModalButton || isOverflowing : isOverflowing;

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
        <div className="mt-2.5 min-h-[30px] flex flex-wrap items-center justify-between gap-2">
          {showButton ? (
            <button
              type="button"
              onClick={() => (isModalMode ? onOpenModal?.() : setExpanded(!isExpanded))}
              aria-expanded={isModalMode ? undefined : isExpanded}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-emerald-800 bg-white/90 hover:bg-emerald-50 border border-emerald-200/90 shadow-2xs transition-colors cursor-pointer"
            >
              {isModalMode ? (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>{isOverflowing ? modalButtonLabel : 'Ver detalles'}</span>
                </>
              ) : isExpanded ? (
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
          ) : (
            <span />
          )}
          {footerExtra}
        </div>
      ) : (
        showButton && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => (isModalMode ? onOpenModal?.() : setExpanded(!isExpanded))}
              aria-expanded={isModalMode ? undefined : isExpanded}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-emerald-800 bg-emerald-50/80 hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer"
            >
              {isModalMode ? (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>{modalButtonLabel}</span>
                </>
              ) : isExpanded ? (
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
            {footerExtra}
          </div>
        )
      )}
    </div>
  );
}

