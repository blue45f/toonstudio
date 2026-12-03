import { useEffect, useRef, useState } from "react";

import type { StudioSavedBrush } from "./studio-brush-library";
import { planStudioMaterialBrush, renderStudioMaterialBrushMarks } from "./studio-material-brush-runtime";

const SWATCH_WIDTH = 96;
const SWATCH_HEIGHT = 72;
const SWATCH_GROUNDS = ["#f7f5ef", "#222321"] as const;
const SAMPLE = Array.from({ length: 32 }, (_, index) => {
  const progress = index / 31;
  const pressure = Math.sin(progress * Math.PI);
  return {
    x: 14 + progress * (SWATCH_WIDTH - 28),
    y: SWATCH_HEIGHT / 2 - Math.sin(progress * Math.PI * 2) * 10,
    pressure: 0.2 + pressure * 0.7,
    tiltX: 12 + pressure * 32,
  };
});
const SAMPLE_POINTS = SAMPLE.flatMap(({ x, y }) => [x, y]);
const SAMPLE_PRESSURES = SAMPLE.map(({ pressure }) => pressure);
const SAMPLE_TILTS = SAMPLE.map(({ tiltX }) => tiltX);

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
    context.clearRect(0, 0, canvas.width, canvas.height);
    const marks = planStudioMaterialBrush({
      points: SAMPLE_POINTS,
      pressures: SAMPLE_PRESSURES,
      tiltXs: SAMPLE_TILTS,
      stroke: brush.color,
      strokeWidth: Math.min(15, Math.max(5, brush.strokeWidth)),
      opacity: brush.brushOpacity,
      brushEnginePrograms: brush.enginePrograms ?? undefined,
    });

    // 두 바탕에 같은 필압·기울기 획을 그려 바탕 차이만 비교한다.
    SWATCH_GROUNDS.forEach((ground, index) => {
      context.save();
      context.translate(index * SWATCH_WIDTH, 0);
      context.beginPath();
      context.rect(0, 0, SWATCH_WIDTH, SWATCH_HEIGHT);
      context.clip();
      context.fillStyle = ground;
      context.fillRect(0, 0, SWATCH_WIDTH, SWATCH_HEIGHT);
      renderStudioMaterialBrushMarks(context, marks);
      context.restore();
    });
  }, [brush, inView]);

  return (
    <canvas
      ref={canvasRef}
      width={inView ? SWATCH_WIDTH * SWATCH_GROUNDS.length : 1}
      height={inView ? SWATCH_HEIGHT : 1}
      aria-hidden="true"
      data-studio-saved-brush-preview="material"
      className={`object-contain ${className}`}
    />
  );
}
