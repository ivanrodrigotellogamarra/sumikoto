import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../core/audio';

interface CardDrawingModalProps {
  wordLabel: string;
  initialImageDataUrl?: string;
  onSave: (dataUrl: string) => void;
  onClose: () => void;
}

const CANVAS_W = 360;
const CANVAS_H = 230;
const MAX_UNDO_STEPS = 25;

const SUMIE_INKS = [
  { hex: '#1c2024', label: 'Tinta' },
  { hex: '#9e2a20', label: 'Bermellón' },
  { hex: '#284f5c', label: 'Índigo' },
  { hex: '#3d5a34', label: 'Matcha' },
  { hex: '#9c6626', label: 'Ocre' },
  { hex: '#6e737b', label: 'Humo' },
] as const;

const BRUSH_SIZES = [
  { size: 3, label: 'Fino' },
  { size: 6, label: 'Medio' },
  { size: 11, label: 'Grueso' },
] as const;

export const CardDrawingModal: React.FC<CardDrawingModalProps> = ({
  wordLabel,
  initialImageDataUrl,
  onSave,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const historyRef = useRef<ImageData[]>([]);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const [color, setColor] = useState<string>(SUMIE_INKS[0].hex);
  const [brushSize, setBrushSize] = useState<number>(BRUSH_SIZES[1].size);
  const [isEraser, setIsEraser] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [hasInk, setHasInk] = useState(Boolean(initialImageDataUrl));

  const drawContainedImage = useCallback((ctx: CanvasRenderingContext2D, src: string) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(CANVAS_W / img.width, CANVAS_H / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (CANVAS_W - dw) / 2;
      const dy = (CANVAS_H - dh) / 2;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
      setHasInk(true);
    };
    img.src = src;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    historyRef.current = [];
    setCanUndo(false);
    if (initialImageDataUrl) {
      drawContainedImage(ctx, initialImageDataUrl);
    } else {
      setHasInk(false);
    }
  }, [drawContainedImage, initialImageDataUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        soundEngine.playCancel();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const pushHistory = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    try {
      const snap = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
      historyRef.current.push(snap);
      if (historyRef.current.length > MAX_UNDO_STEPS) {
        historyRef.current.shift();
      }
      setCanUndo(historyRef.current.length > 0);
    } catch {
      // Ignorar si no es posible leer el buffer
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * CANVAS_W,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * CANVAS_H,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    pushHistory();
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPointRef.current = pt;

    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.7;
    const radius = Math.max(1, (brushSize * (0.65 + pressure * 0.65)) / 2);

    ctx.save();
    ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (!isEraser) setHasInk(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const prev = lastPointRef.current;
    if (!canvas || !ctx || !prev) return;
    e.preventDefault();

    const pt = getCanvasPoint(e);
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.7;
    const width = Math.max(1.2, brushSize * (0.65 + pressure * 0.65));

    ctx.save();
    ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    ctx.restore();

    lastPointRef.current = pt;
    if (!isEraser) setHasInk(true);
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ya liberado
    }
  };

  const handleUndo = () => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || historyRef.current.length === 0) return;
    soundEngine.playHover();
    const prev = historyRef.current.pop();
    if (prev) ctx.putImageData(prev, 0, 0);
    setCanUndo(historyRef.current.length > 0);
  };

  const handleClear = () => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    soundEngine.playCancel();
    pushHistory();
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    setHasInk(false);
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      pushHistory();
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      drawContainedImage(ctx, reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Detectar si el lienzo quedó completamente vacío
    const data = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H).data;
    let nonEmpty = false;
    for (let i = 3; i < data.length; i += 16) {
      if (data[i] > 8) {
        nonEmpty = true;
        break;
      }
    }
    if (!nonEmpty) {
      soundEngine.playCancel();
      onSave('');
      return;
    }
    soundEngine.playConfirm();
    onSave(canvas.toDataURL('image/png'));
  };

  return (
    <div
      className="draw-studio-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Dibujar ilustración para ${wordLabel}`}
    >
      <div className="draw-studio-card">
        <header className="draw-studio-head">
          <div>
            <strong>Estudio de dibujo</strong>
            <span>{wordLabel || 'Ilustración de tarjeta'}</span>
          </div>
          <button
            type="button"
            className="manual-mini-btn"
            onClick={() => {
              soundEngine.playCancel();
              onClose();
            }}
          >
            ✕
          </button>
        </header>

        <div className="draw-studio-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className="draw-studio-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
          />
          {!hasInk ? (
            <span className="draw-studio-placeholder" aria-hidden="true">
              Dibuja con mouse o tableta gráfica
            </span>
          ) : null}
        </div>

        <div className="draw-studio-toolbar">
          <div className="draw-swatch-group" role="group" aria-label="Color de tinta">
            {SUMIE_INKS.map((ink) => (
              <button
                key={ink.hex}
                type="button"
                className={`draw-color-swatch ${!isEraser && color === ink.hex ? 'is-active' : ''}`}
                style={{ backgroundColor: ink.hex }}
                title={ink.label}
                aria-label={ink.label}
                onClick={() => {
                  setIsEraser(false);
                  setColor(ink.hex);
                }}
              />
            ))}
          </div>

          <div className="draw-size-group" role="group" aria-label="Grosor">
            {BRUSH_SIZES.map((b) => (
              <button
                key={b.size}
                type="button"
                className={`draw-tool-btn ${!isEraser && brushSize === b.size ? 'is-active' : ''}`}
                onClick={() => {
                  setIsEraser(false);
                  setBrushSize(b.size);
                }}
              >
                {b.label}
              </button>
            ))}
            <button
              type="button"
              className={`draw-tool-btn ${isEraser ? 'is-active' : ''}`}
              onClick={() => setIsEraser((v) => !v)}
            >
              Borrador
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".png,.jpg,.jpeg,.webp,.svg"
          style={{ display: 'none' }}
          onChange={handleUploadImage}
        />

        <footer className="draw-studio-footer">
          <div className="draw-studio-left-actions">
            <button
              type="button"
              className="manual-mini-btn"
              disabled={!canUndo}
              onClick={handleUndo}
            >
              ↶ Deshacer
            </button>
            <button type="button" className="manual-mini-btn" onClick={handleClear}>
              Limpiar
            </button>
            <button
              type="button"
              className="manual-mini-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              🖼 Imagen
            </button>
          </div>

          <div className="draw-studio-right-actions">
            <button
              type="button"
              className="kotobako-ink-btn is-mini"
              onClick={() => {
                soundEngine.playCancel();
                onClose();
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="kotobako-ink-btn is-mini is-primary-ink"
              onClick={handleSave}
            >
              Guardar dibujo ✓
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
