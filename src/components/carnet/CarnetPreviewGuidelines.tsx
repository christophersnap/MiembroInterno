import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Ruler,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';

export type GuidelineOrientation = 'horizontal' | 'vertical';

export interface CarnetGuideline {
  id: string;
  orientation: GuidelineOrientation;
  /** Position in percentage from 0 to 100 matching carnet X/Y (%) controls */
  position: number;
}

export interface CarnetGuidelinesState {
  guides: CarnetGuideline[];
  color: string;
  locked: boolean;
}

export const CARNET_GUIDELINES_STORAGE_KEY = 'carnet_preview_guidelines_v1';

const GUIDELINE_COLORS = [
  { label: 'Cian', value: '#06b6d4' },
  { label: 'Magenta', value: '#ec4899' },
  { label: 'Verde', value: '#22c55e' },
  { label: 'Rojo', value: '#ef4444' },
  { label: 'Ámbar', value: '#f59e0b' },
];

const DEFAULT_GUIDES: CarnetGuideline[] = [
  { id: 'guide-v-center', orientation: 'vertical', position: 50 },
  { id: 'guide-h-center', orientation: 'horizontal', position: 50 },
];

export function loadSavedGuidelinesState(): CarnetGuidelinesState {
  try {
    const raw = localStorage.getItem(CARNET_GUIDELINES_STORAGE_KEY);
    if (!raw) {
      return { guides: DEFAULT_GUIDES, color: '#06b6d4', locked: false };
    }
    const parsed = JSON.parse(raw);
    const guides: CarnetGuideline[] = Array.isArray(parsed?.guides)
      ? parsed.guides
          .filter(
            (g: any) =>
              g &&
              (g.orientation === 'horizontal' || g.orientation === 'vertical') &&
              Number.isFinite(Number(g.position))
          )
          .map((g: any, idx: number) => ({
            id: typeof g.id === 'string' && g.id ? g.id : `guide-${idx}-${Date.now()}`,
            orientation: g.orientation as GuidelineOrientation,
            position: Math.max(0, Math.min(100, Math.round(Number(g.position) * 10) / 10)),
          }))
      : DEFAULT_GUIDES;
    const color =
      typeof parsed?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.color)
        ? parsed.color
        : '#06b6d4';
    const locked = Boolean(parsed?.locked);
    return { guides, color, locked };
  } catch {
    return { guides: DEFAULT_GUIDES, color: '#06b6d4', locked: false };
  }
}

export function saveGuidelinesState(state: CarnetGuidelinesState) {
  try {
    localStorage.setItem(CARNET_GUIDELINES_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function getNextSmartPosition(guides: CarnetGuideline[], orientation: GuidelineOrientation): number {
  const existing = guides
    .filter((g) => g.orientation === orientation)
    .map((g) => g.position);
  const candidates = [50, 25, 75, 15, 85, 33.3, 66.7, 10, 90, 40, 60, 20, 80];
  for (const c of candidates) {
    if (!existing.some((pos) => Math.abs(pos - c) < 2)) {
      return c;
    }
  }
  return Math.round((15 + ((existing.length * 13) % 70)) * 10) / 10;
}

interface CarnetGuidelinesToolbarProps {
  visible: boolean;
  state: CarnetGuidelinesState;
  selectedId: string | null;
  onChangeState: (next: CarnetGuidelinesState) => void;
  onSelectId: (id: string | null) => void;
  onToggleVisible: () => void;
}

export const CarnetGuidelinesToolbar: React.FC<CarnetGuidelinesToolbarProps> = ({
  visible,
  state,
  selectedId,
  onChangeState,
  onSelectId,
  onToggleVisible,
}) => {
  if (!visible) return null;

  const selectedGuide = state.guides.find((g) => g.id === selectedId) || null;
  const hCount = state.guides.filter((g) => g.orientation === 'horizontal').length;
  const vCount = state.guides.filter((g) => g.orientation === 'vertical').length;

  const addGuide = (orientation: GuidelineOrientation) => {
    const pos = getNextSmartPosition(state.guides, orientation);
    const id = `guide-${orientation[0]}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    onChangeState({
      ...state,
      locked: false,
      guides: [...state.guides, { id, orientation, position: pos }],
    });
    onSelectId(id);
  };

  const applyCenterPreset = () => {
    const nextGuides: CarnetGuideline[] = [
      { id: `guide-v-50-${Date.now()}`, orientation: 'vertical', position: 50 },
      { id: `guide-h-50-${Date.now() + 1}`, orientation: 'horizontal', position: 50 },
    ];
    onChangeState({ ...state, guides: nextGuides });
    onSelectId(null);
  };

  const applyMarginPreset = () => {
    const ts = Date.now();
    const nextGuides: CarnetGuideline[] = [
      { id: `guide-v-50-${ts}`, orientation: 'vertical', position: 50 },
      { id: `guide-v-8-${ts + 1}`, orientation: 'vertical', position: 8 },
      { id: `guide-v-92-${ts + 2}`, orientation: 'vertical', position: 92 },
      { id: `guide-h-50-${ts + 3}`, orientation: 'horizontal', position: 50 },
      { id: `guide-h-6-${ts + 4}`, orientation: 'horizontal', position: 6 },
      { id: `guide-h-94-${ts + 5}`, orientation: 'horizontal', position: 94 },
    ];
    onChangeState({ ...state, guides: nextGuides });
    onSelectId(null);
  };

  const clearGuides = () => {
    onChangeState({ ...state, guides: [] });
    onSelectId(null);
  };

  const updateSelectedPosition = (val: number) => {
    if (!selectedGuide || Number.isNaN(val)) return;
    const clamped = Math.max(0, Math.min(100, Math.round(val * 10) / 10));
    onChangeState({
      ...state,
      guides: state.guides.map((g) =>
        g.id === selectedGuide.id ? { ...g, position: clamped } : g
      ),
    });
  };

  const removeGuide = (id: string) => {
    onChangeState({
      ...state,
      guides: state.guides.filter((g) => g.id !== id),
    });
    if (selectedId === id) onSelectId(null);
  };

  return (
    <div className="w-full mb-3 rounded-lg border border-cyan-200 bg-cyan-50/70 p-2.5 text-xs text-slate-700 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 font-semibold text-cyan-900 mr-1">
            <Ruler className="h-3.5 w-3.5 text-cyan-600" />
            Guidelines
            <span className="text-[11px] font-normal text-cyan-700">
              ({hCount}H · {vCount}V)
            </span>
          </span>

          <button
            type="button"
            onClick={() => addGuide('horizontal')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 hover:border-cyan-300 shadow-2xs cursor-pointer"
            title="Agregar línea guía horizontal"
          >
            <Plus className="h-3 w-3 text-cyan-600" />
            Horizontal
          </button>

          <button
            type="button"
            onClick={() => addGuide('vertical')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 hover:border-cyan-300 shadow-2xs cursor-pointer"
            title="Agregar línea guía vertical"
          >
            <Plus className="h-3 w-3 text-cyan-600" />
            Vertical
          </button>

          <button
            type="button"
            onClick={applyCenterPreset}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 shadow-2xs cursor-pointer"
            title="Colocar guías al centro (50% X / 50% Y)"
          >
            <Crosshair className="h-3 w-3 text-slate-500" />
            Centro
          </button>

          <button
            type="button"
            onClick={applyMarginPreset}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 shadow-2xs cursor-pointer"
            title="Colocar guías de centro y márgenes de seguridad"
          >
            Márgenes
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Color swatches */}
          <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-md px-1.5 py-1">
            {GUIDELINE_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => onChangeState({ ...state, color: c.value })}
                className={`h-3.5 w-3.5 rounded-full transition-transform cursor-pointer ${
                  state.color === c.value
                    ? 'ring-2 ring-offset-1 ring-slate-700 scale-110'
                    : 'opacity-75 hover:opacity-100'
                }`}
                style={{ backgroundColor: c.value }}
                title={`Color de guía: ${c.label}`}
                aria-label={`Color ${c.label}`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => onChangeState({ ...state, locked: !state.locked })}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-medium cursor-pointer ${
              state.locked
                ? 'bg-amber-100 border-amber-300 text-amber-800'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title={state.locked ? 'Desbloquear movimiento de guías' : 'Bloquear guías en su posición'}
          >
            {state.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
            {state.locked ? 'Bloqueadas' : 'Mover'}
          </button>

          {state.guides.length > 0 && (
            <button
              type="button"
              onClick={clearGuides}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 text-red-600 hover:bg-red-50 hover:border-red-200 font-medium cursor-pointer"
              title="Eliminar todas las líneas guía"
            >
              <Trash2 className="h-3 w-3" />
              Limpiar
            </button>
          )}

          <button
            type="button"
            onClick={onToggleVisible}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 text-white hover:bg-slate-700 font-medium cursor-pointer"
            title="Ocultar líneas guía (conservando su posición)"
          >
            <EyeOff className="h-3 w-3" />
            Ocultar
          </button>
        </div>
      </div>

      {/* Selected guide precision bar OR subtle hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-cyan-200/70">
        {selectedGuide ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-800">
              Guía seleccionada:{' '}
              <span className="text-cyan-700">
                {selectedGuide.orientation === 'vertical' ? 'Vertical (X)' : 'Horizontal (Y)'}
              </span>
            </span>
            <label className="inline-flex items-center gap-1">
              <span className="text-slate-500">Posición:</span>
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={selectedGuide.position}
                disabled={state.locked}
                onChange={(e) => updateSelectedPosition(Number(e.target.value))}
                className="w-16 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-slate-900 text-xs font-mono focus:ring-cyan-500 focus:border-cyan-500 disabled:opacity-50"
              />
              <span className="text-slate-500">%</span>
            </label>
            <button
              type="button"
              onClick={() => updateSelectedPosition(50)}
              disabled={state.locked}
              className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              50%
            </button>
            <button
              type="button"
              onClick={() => removeGuide(selectedGuide.id)}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 cursor-pointer"
            >
              <X className="h-3 w-3" />
              Quitar guía
            </button>
          </div>
        ) : (
          <p className="text-[11px] text-slate-600">
            Arrastra cualquier línea sobre la vista previa para ubicar elementos (las coordenadas % coinciden con Posición X / Y). Estas guías no se imprimen en el carnet final.
          </p>
        )}
      </div>
    </div>
  );
};

interface CarnetGuidelinesOverlayProps {
  visible: boolean;
  state: CarnetGuidelinesState;
  selectedId: string | null;
  onChangeState: (next: CarnetGuidelinesState) => void;
  onSelectId: (id: string | null) => void;
}

export const CarnetGuidelinesOverlay: React.FC<CarnetGuidelinesOverlayProps> = ({
  visible,
  state,
  selectedId,
  onChangeState,
  onSelectId,
}) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  // Keyboard nudge & delete support when a guideline is selected
  useEffect(() => {
    if (!visible || !selectedId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const guide = state.guides.find((g) => g.id === selectedId);
      if (!guide) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onChangeState({
          ...state,
          guides: state.guides.filter((g) => g.id !== selectedId),
        });
        onSelectId(null);
        return;
      }

      if (state.locked) return;
      const step = e.shiftKey ? 1 : 0.2;
      let delta = 0;
      if (guide.orientation === 'vertical') {
        if (e.key === 'ArrowLeft') delta = -step;
        if (e.key === 'ArrowRight') delta = step;
      } else {
        if (e.key === 'ArrowUp') delta = -step;
        if (e.key === 'ArrowDown') delta = step;
      }
      if (delta !== 0) {
        e.preventDefault();
        const nextPos = Math.max(0, Math.min(100, Math.round((guide.position + delta) * 10) / 10));
        onChangeState({
          ...state,
          guides: state.guides.map((g) =>
            g.id === selectedId ? { ...g, position: nextPos } : g
          ),
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, selectedId, state, onChangeState, onSelectId]);

  if (!visible) return null;

  const updatePositionFromPointer = (
    guide: CarnetGuideline,
    clientX: number,
    clientY: number,
    disableCenterSnap: boolean
  ) => {
    const container = overlayRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const rawPct =
      guide.orientation === 'vertical'
        ? ((clientX - rect.left) / rect.width) * 100
        : ((clientY - rect.top) / rect.height) * 100;

    let clamped = Math.max(0, Math.min(100, rawPct));
    // Gentle magnetic snap to exact 50% center unless Shift is held
    if (!disableCenterSnap && Math.abs(clamped - 50) <= 0.6) {
      clamped = 50;
    }
    const rounded = Math.round(clamped * 10) / 10;

    onChangeState({
      ...state,
      guides: state.guides.map((g) =>
        g.id === guide.id ? { ...g, position: rounded } : g
      ),
    });
  };

  const handlePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    guide: CarnetGuideline
  ) => {
    e.stopPropagation();
    onSelectId(guide.id);
    if (state.locked) return;

    e.preventDefault();
    setDraggingId(guide.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    updatePositionFromPointer(guide, e.clientX, e.clientY, e.shiftKey);
  };

  const handlePointerMove = (
    e: React.PointerEvent<HTMLDivElement>,
    guide: CarnetGuideline
  ) => {
    if (draggingId !== guide.id || state.locked) return;
    e.preventDefault();
    updatePositionFromPointer(guide, e.clientX, e.clientY, e.shiftKey);
  };

  const handlePointerUp = (
    e: React.PointerEvent<HTMLDivElement>,
    guide: CarnetGuideline
  ) => {
    if (draggingId !== guide.id) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDraggingId(null);
  };

  const handleDeleteGuide = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    onChangeState({
      ...state,
      guides: state.guides.filter((g) => g.id !== id),
    });
    if (selectedId === id) onSelectId(null);
  };

  return (
    <div
      ref={overlayRef}
      className="absolute inset-0 z-20 pointer-events-none select-none overflow-hidden"
      aria-label="Guías de alineación de vista previa"
    >
      {/* Subtle ruler tick borders along top and left edges */}
      <div
        className="absolute top-0 left-0 right-0 h-1.5 opacity-60 pointer-events-none"
        style={{
          backgroundImage: `repeating-linear-gradient(to right, ${state.color} 0, ${state.color} 1px, transparent 1px, transparent 10%)`,
        }}
      />
      <div
        className="absolute top-0 bottom-0 left-0 w-1.5 opacity-60 pointer-events-none"
        style={{
          backgroundImage: `repeating-linear-gradient(to bottom, ${state.color} 0, ${state.color} 1px, transparent 1px, transparent 10%)`,
        }}
      />

      {state.guides.map((guide) => {
        const isVertical = guide.orientation === 'vertical';
        const isSelected = selectedId === guide.id;
        const isDragging = draggingId === guide.id;
        const posLabel = `${isVertical ? 'X' : 'Y'}: ${guide.position.toFixed(1)}%`;

        return (
          <div
            key={guide.id}
            role="slider"
            aria-label={
              isVertical
                ? `Guía vertical en ${guide.position.toFixed(1)}%`
                : `Guía horizontal en ${guide.position.toFixed(1)}%`
            }
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={guide.position}
            onPointerDown={(e) => handlePointerDown(e, guide)}
            onPointerMove={(e) => handlePointerMove(e, guide)}
            onPointerUp={(e) => handlePointerUp(e, guide)}
            onPointerCancel={(e) => handlePointerUp(e, guide)}
            className={`group absolute pointer-events-auto touch-none ${
              state.locked
                ? 'cursor-pointer'
                : isVertical
                  ? 'cursor-ew-resize'
                  : 'cursor-ns-resize'
            }`}
            style={
              isVertical
                ? {
                    left: `${guide.position}%`,
                    top: 0,
                    bottom: 0,
                    width: '14px',
                    transform: 'translateX(-50%)',
                  }
                : {
                    top: `${guide.position}%`,
                    left: 0,
                    right: 0,
                    height: '14px',
                    transform: 'translateY(-50%)',
                  }
            }
          >
            {/* Crisp visual guideline */}
            <div
              className="absolute transition-opacity"
              style={
                isVertical
                  ? {
                      left: '50%',
                      top: 0,
                      bottom: 0,
                      width: isDragging || isSelected ? '2px' : '1.5px',
                      transform: 'translateX(-50%)',
                      backgroundColor: state.color,
                      boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.35)',
                    }
                  : {
                      top: '50%',
                      left: 0,
                      right: 0,
                      height: isDragging || isSelected ? '2px' : '1.5px',
                      transform: 'translateY(-50%)',
                      backgroundColor: state.color,
                      boxShadow: '0 0 0 1px rgba(15, 23, 42, 0.35)',
                    }
              }
            />

            {/* Floating coordinate handle badge */}
            <div
              className={`absolute flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold text-white shadow-md whitespace-nowrap transition-opacity ${
                isDragging || isSelected
                  ? 'opacity-100 scale-105'
                  : 'opacity-85 group-hover:opacity-100'
              }`}
              style={{
                backgroundColor: isDragging || isSelected ? '#0f172a' : state.color,
                border: `1px solid ${state.color}`,
                ...(isVertical
                  ? {
                      top: '6px',
                      left: '50%',
                      transform:
                        guide.position > 82
                          ? 'translateX(-100%)'
                          : guide.position < 18
                            ? 'translateX(0%)'
                            : 'translateX(-50%)',
                    }
                  : {
                      left: '6px',
                      top: '50%',
                      transform:
                        guide.position > 88
                          ? 'translateY(-100%)'
                          : guide.position < 12
                            ? 'translateY(0%)'
                            : 'translateY(-50%)',
                    }),
              }}
            >
              <span>{posLabel}</span>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => handleDeleteGuide(e, guide.id)}
                className="ml-0.5 rounded-full hover:bg-white/25 p-0.5 cursor-pointer"
                title="Eliminar esta guía"
                aria-label="Eliminar guía"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

interface CarnetGuidelinesToggleButtonProps {
  visible: boolean;
  count: number;
  onClick: () => void;
}

export const CarnetGuidelinesToggleButton: React.FC<CarnetGuidelinesToggleButtonProps> = ({
  visible,
  count,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold border transition-colors cursor-pointer ${
      visible
        ? 'bg-cyan-600 text-white border-cyan-600 hover:bg-cyan-700 shadow-sm'
        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hover:border-cyan-400'
    }`}
    title={visible ? 'Ocultar líneas de guía (Guidelines)' : 'Mostrar líneas de guía (Guidelines)'}
  >
    <Ruler className="h-4 w-4" />
    <span>Guidelines</span>
    {visible ? (
      <Eye className="h-3.5 w-3.5 opacity-90" />
    ) : (
      <EyeOff className="h-3.5 w-3.5 text-slate-400" />
    )}
    {count > 0 && (
      <span
        className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[11px] font-bold ${
          visible ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
        }`}
      >
        {count}
      </span>
    )}
  </button>
);
