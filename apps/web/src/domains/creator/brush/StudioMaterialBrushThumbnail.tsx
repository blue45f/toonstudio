import { useEffect, useRef, useState } from "react";

import { renderBrushStudioV6MaterialMarks } from "../brush-lab/brush-studio-v6-material-engine";

import type { StudioSavedBrush } from "./studio-brush-library";
import { planStudioMaterialBrush } from "./studio-material-brush-runtime";

const THUMB_WIDTH = 168;
const THUMB_HEIGHT = 56;

/**
 * A bounded sample of the saved material itself, shared by the library and quick shelf.
 * Off-screen thumbnails keep a 1x1 backing store until entering the scroll viewport so
 * dozens of saved brushes never allocate redundant 2D/GPU backing buffers simultaneously.
 */
export function StudioMaterialBrushThumbnail({ brush, className }: {
  brush: StudioSavedBrush;
  className: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [inView, setInView] = useState<boolean>(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    const node = canvasRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setInView(entry.isIntersecting);
      },
      { rootMargin: "160px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !inView) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
    context.fillStyle = "#f8fafc";
    context.fillRect(0, 0, THUMB_WIDTH / 2, THUMB_HEIGHT);
    context.fillStyle = "#242936";
    context.fillRect(THUMB_WIDTH / 2, 0, THUMB_WIDTH / 2, THUMB_HEIGHT);
    const points: number[] = [];
    const pressures: number[] = [];
    for (let index = 0; index < 32; index += 1) {
      const progress = index / 31;
      points.push(14 + progress * 140, 28 - Math.sin(progress * Math.PI * 2) * 9);
      pressures.push(0.25 + Math.sin(progress * Math.PI) * 0.65);
    }
    const marks = planStudioMaterialBrush({
      points,
      pressures,
      stroke: brush.color,
      strokeWidth: Math.min(15, Math.max(5, brush.strokeWidth)),
      opacity: brush.brushOpacity,
      brushEnginePrograms: brush.enginePrograms ?? undefined,
    });
    renderBrushStudioV6MaterialMarks(context, marks);
  }, [brush, inView]);

  return (
    <canvas
      ref={canvasRef}
      width={inView ? THUMB_WIDTH : 1}
      height={inView ? THUMB_HEIGHT : 1}
      aria-hidden="true"
      data-studio-saved-brush-preview="material"
      className={className}
    />
  );
}
