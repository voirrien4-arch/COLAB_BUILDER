import { useEffect, useRef, useState, useCallback } from 'react';
import { Pencil, Eraser, Trash2, Undo, X, Send, Palette } from 'lucide-react';
import { cn } from '@/lib/utils';
interface Props {
  open: boolean;
  onClose: () => void;
  onTransmit: (imageDataUrl: string, width: number, height: number) => void;
}
type Tool = 'pencil' | 'eraser';
const COLORS = ['#000000', '#EF4444', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6', '#EC4899', '#6B7280'];
const STROKE_WIDTHS = [2, 4, 8, 12, 20];
interface Point {
  x: number;
  y: number;
}
interface Stroke {
  points: Point[];
  color: string;
  width: number;
  tool: Tool;
}
export function DrawingCanvas({ open, onClose, onTransmit }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [tool, setTool] = useState<Tool>('pencil');
  const [color, setColor] = useState('#000000');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [currentStroke, setCurrentStroke] = useState<Stroke | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const CANVAS_WIDTH = 800;
  const CANVAS_HEIGHT = 500;

  // Définie avant l'effet qui l'utilise (règle immutability des hooks).
  const drawStroke = useCallback((ctx: CanvasRenderingContext2D, stroke: Stroke) => {
    if (stroke.points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.strokeStyle = stroke.tool === 'eraser' ? '#ffffff' : stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }, []);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Fond blanc
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    // Redessiner tous les strokes
    for (const stroke of strokes) {
      drawStroke(ctx, stroke);
    }
  }, [open, strokes, drawStroke]);

  const handleClose = useCallback(() => {
    setStrokes([]);
    setCurrentStroke(null);
    onClose();
  }, [onClose]);

  // Échap ferme le dessin (aucun piégeage sans issue) ; focus initial sur la
  // fermeture au niveau du clavier.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handleClose(); };
    document.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, handleClose]);

  const getPoint = (e: React.MouseEvent | React.TouchEvent): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_WIDTH / rect.width;
    const scaleY = CANVAS_HEIGHT / rect.height;
    let clientX: number, clientY: number;
    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };
  const handleStart = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    const point = getPoint(e);
    setIsDrawing(true);
    setCurrentStroke({
      points: [point],
      color,
      width: strokeWidth,
      tool,
    });
  }, [color, strokeWidth, tool]);
  const handleMove = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    if (!isDrawing || !currentStroke) return;
    const point = getPoint(e);
    const updated = { ...currentStroke, points: [...currentStroke.points, point] };
    setCurrentStroke(updated);
    // Dessiner en temps réel
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawStroke(ctx, updated);
  }, [isDrawing, currentStroke, drawStroke]);
  const handleEnd = useCallback(() => {
    if (!isDrawing || !currentStroke) return;
    setIsDrawing(false);
    if (currentStroke.points.length > 1) {
      setStrokes(prev => [...prev, currentStroke]);
    }
    setCurrentStroke(null);
  }, [isDrawing, currentStroke]);
  const handleUndo = () => {
    setStrokes(prev => {
      const remaining = prev.slice(0, -1);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        for (const stroke of remaining) drawStroke(ctx, stroke);
      }
      return remaining;
    });
  };
  const handleClear = () => {
    setStrokes([]);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  };
  const handleTransmit = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    onTransmit(dataUrl, CANVAS_WIDTH, CANVAS_HEIGHT);
    setStrokes([]);
    setCurrentStroke(null);
    onClose();
  };
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" role="presentation" onClick={handleClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawing-dialog-title"
        className="relative w-full max-w-[900px] bg-card rounded-xl border border-border shadow-2xl flex flex-col overflow-hidden"
        style={{ maxHeight: '90vh' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-primary" aria-hidden="true" />
            <span id="drawing-dialog-title" className="text-[14px] font-semibold">Dessiner</span>
          </div>
          <button
            ref={closeRef}
            onClick={handleClose}
            aria-label="Fermer le dessin"
            className="min-h-[40px] min-w-[40px] p-1.5 rounded-md text-muted-foreground hover:bg-accent transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-border bg-muted/30">
          {/* Outils */}
          <div className="flex items-center gap-1 rounded-md border border-border p-0.5 bg-card" role="group" aria-label="Outils de dessin">
            <button
              onClick={() => setTool('pencil')}
              aria-label="Crayon"
              aria-pressed={tool === 'pencil'}
              className={cn('min-h-[36px] min-w-[36px] p-1.5 rounded transition-colors focus-visible:ring-2 focus-visible:ring-ring/40', tool === 'pencil' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}
            >
              <Pencil className="h-3.5 w-3.5 mx-auto" />
            </button>
            <button
              onClick={() => setTool('eraser')}
              aria-label="Gomme"
              aria-pressed={tool === 'eraser'}
              className={cn('min-h-[36px] min-w-[36px] p-1.5 rounded transition-colors focus-visible:ring-2 focus-visible:ring-ring/40', tool === 'eraser' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}
            >
              <Eraser className="h-3.5 w-3.5 mx-auto" />
            </button>
          </div>
          {/* Couleurs */}
          <div className="flex items-center gap-1" role="group" aria-label="Couleurs">
            {COLORS.map(c => (
              <button
                key={c}
                onClick={() => { setColor(c); setTool('pencil'); }}
                aria-label={`Couleur ${c}`}
                aria-pressed={color === c && tool === 'pencil'}
                className={cn(
                  'w-7 h-7 rounded-full border-2 transition-all focus-visible:ring-2 focus-visible:ring-ring/40',
                  color === c && tool === 'pencil' ? 'border-foreground scale-110' : 'border-transparent hover:scale-105'
                )}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          {/* Épaisseur */}
          <div className="flex items-center gap-1 rounded-md border border-border p-0.5 bg-card" role="group" aria-label="Épaisseur du trait">
            {STROKE_WIDTHS.map(w => (
              <button
                key={w}
                onClick={() => setStrokeWidth(w)}
                aria-label={`Trait ${w} pixels`}
                aria-pressed={strokeWidth === w}
                className={cn(
                  'flex items-center justify-center w-8 h-8 rounded transition-colors focus-visible:ring-2 focus-visible:ring-ring/40',
                  strokeWidth === w ? 'bg-accent' : 'hover:bg-accent/50'
                )}
              >
                <div
                  className="rounded-full bg-foreground"
                  style={{ width: Math.min(w, 14), height: Math.min(w, 14) }}
                />
              </button>
            ))}
          </div>
          <div className="flex-1" />
          {/* Actions */}
          <div className="flex items-center gap-1">
            <button
              onClick={handleUndo}
              disabled={strokes.length === 0}
              aria-label="Annuler le dernier trait"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md px-2 text-[11.5px] text-muted-foreground hover:bg-accent transition-colors disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <Undo className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={handleClear}
              aria-label="Effacer tout le dessin"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md px-2 text-[11.5px] text-destructive hover:bg-destructive/10 transition-colors focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {/* Canvas */}
        <div className="flex-1 overflow-auto bg-[#f8f9fa] p-4 flex items-center justify-center">
          <canvas
            ref={canvasRef}
            width={CANVAS_WIDTH}
            height={CANVAS_HEIGHT}
            onMouseDown={handleStart}
            onMouseMove={handleMove}
            onMouseUp={handleEnd}
            onMouseLeave={handleEnd}
            onTouchStart={handleStart}
            onTouchMove={handleMove}
            onTouchEnd={handleEnd}
            onTouchCancel={handleEnd}
            aria-label="Zone de dessin. Utilisez la souris ou le doigt pour tracer."
            className="border border-border rounded-lg shadow-sm bg-white cursor-crosshair touch-none"
            style={{ maxWidth: '100%', height: 'auto' }}
          />
        </div>
        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-border gap-2">
          <button
            onClick={handleClose}
            className="rounded-md border border-border px-4 py-2.5 text-[12.5px] font-medium hover:bg-accent transition-colors min-h-[44px] focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            Reprendre
          </button>
          <button
            onClick={handleTransmit}
            className="flex items-center gap-2 rounded-md bg-primary text-primary-foreground px-4 py-2.5 text-[12.5px] font-medium hover:opacity-90 active:scale-95 transition-all min-h-[44px] focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <Send className="h-3.5 w-3.5" />
            Transmettre
          </button>
        </div>
      </div>
    </div>
  );
}
