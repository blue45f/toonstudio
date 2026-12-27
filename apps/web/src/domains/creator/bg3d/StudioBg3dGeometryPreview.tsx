import { useEffect, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import "./studio-bg3d-panels-i18n";

type Preview = ReturnType<typeof import("./studio-bg3d-architecture-preview").createArchitecturePreview>;

export function StudioBg3dGeometryPreview({ parts, openInterior }: {
  readonly parts: readonly BgPrimitive[];
  readonly openInterior?: (parts: readonly BgPrimitive[], degrees: number, top: boolean) => readonly BgPrimitive[];
}) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<Preview | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "unavailable">("loading");
  const [angle, setAngle] = useState(openInterior ? 24 : 32);
  const [top, setTop] = useState(false);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    if (typeof WebGL2RenderingContext === "undefined") { setPhase("unavailable"); return; }
    let active = true;
    const unavailable = () => {
      if (!active) return;
      preview.current?.dispose();
      preview.current = null;
      setPhase("unavailable");
    };
    target.addEventListener("webglcontextlost", unavailable);
    void import("./studio-bg3d-architecture-preview").then(({ createArchitecturePreview }) => {
      if (!active) return;
      preview.current = createArchitecturePreview(target);
      setPhase("ready");
    }).catch(unavailable);
    return () => {
      active = false;
      target.removeEventListener("webglcontextlost", unavailable);
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);
  useEffect(() => {
    if (phase !== "ready") return;
    const frame = requestAnimationFrame(() => {
      try {
        const visible = openInterior?.(parts, angle, top);
        preview.current?.draw(parts, angle, top, visible && new Set(visible));
      } catch {
        preview.current?.dispose();
        preview.current = null;
        setPhase("unavailable");
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [parts, angle, top, phase, openInterior]);
  const title = t("studio.bg3d.architecture.preview", "배치 전 미리보기");
  return (
    <div className="space-y-1 text-xs text-fg-2" role="group" aria-label={title}>
      <div className="flex items-center justify-between gap-1">
        <span className="font-semibold">{title}</span>
        {phase === "ready" ? <button type="button" aria-pressed={top} onClick={() => setTop(!top)}
          className="min-h-11 min-w-11 rounded-lg border border-line px-3 font-semibold hover:bg-raised aria-pressed:border-accent aria-pressed:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          {t("studio.bg3d.architecture.top", "평면 보기")}
        </button> : null}
      </div>
      <canvas ref={canvas} hidden={phase !== "ready"} role="img" aria-label={title}
        className="aspect-[5/3] w-full rounded-lg border border-line bg-[#edf2f7]" />
      {phase === "ready" ? (
        <label className="flex items-center gap-2">
          <span className="shrink-0">{t("studio.bg3d.architecture.angle", "시점 회전")}</span>
          <input type="range" value={angle} min={-180} max={180} aria-valuetext={angle + "°"}
            onChange={(event) => setAngle(Number(event.target.value))}
            className="min-h-11 min-w-0 flex-1 accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" />
          <span aria-hidden className="w-10 text-right tabular-nums">{angle}°</span>
        </label>
      ) : <p>{phase === "loading" ? t("studio.bg3d.architecture.previewLoading", "미리보기를 준비하고 있어요.")
        : t("studio.bg3d.architecture.unavailable", "미리보기를 열 수 없어요. 치수 입력과 배치는 계속할 수 있어요.")}</p>}
    </div>
  );
}
