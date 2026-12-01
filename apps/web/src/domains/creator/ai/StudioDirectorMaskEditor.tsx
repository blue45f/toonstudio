import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { mapStudioDirectorMaskPointer } from "./studio-director-mask-geometry";

import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export function StudioDirectorMaskEditor({
  source,
  onChange,
  imageAlt,
  maskLabel,
  initialMaskDataUrl,
}: {
  readonly source: string;
  readonly onChange: (maskDataUrl: string) => void;
  /** 그림의 대체 문구. 없으면 디렉터 후보 문구. */
  readonly imageAlt?: string;
  /** 마스크 캔버스의 접근 이름. 없으면 디렉터 마스크 문구. */
  readonly maskLabel?: string;
  /** 캔버스를 그림 크기에 맞춘 직후 한 번 그려 넣을 마스크(흰색 = 칠함). 그려 넣은 뒤 onChange로 알린다. */
  readonly initialMaskDataUrl?: string;
}): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const initialMaskPendingRef = useRef(Boolean(initialMaskDataUrl));
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const [brush, setBrush] = useState(48);
  // "add"·"erase": 클릭한 점의 물체를 기기 안 모델(SlimSAM)로 찾아 마스크에 더하거나 뺀다.
  const [tool, setTool] = useState<"brush" | "add" | "erase">("brush");
  const [smartBusy, setSmartBusy] = useState(false);
  const [smartStatus, setSmartStatus] = useState<string | null>(null);
  const smartAbortRef = useRef<AbortController | null>(null);
  // 클릭 도구는 이 캔버스에서 주 버튼으로 누른 포인터를 같은 포인터로 뗄 때만 실행한다(오른쪽 클릭·끌어 들여 떼기 제외).
  const smartPointerRef = useRef<number | null>(null);

  useEffect(() => () => smartAbortRef.current?.abort(), []);

  const emit = () => {
    const canvas = canvasRef.current;
    if (canvas?.width && canvas.height) onChange(canvas.toDataURL("image/png"));
  };

  const configure = () => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    if (!image || !canvas || !image.naturalWidth || !image.naturalHeight) return;
    const resized = canvas.width !== image.naturalWidth || canvas.height !== image.naturalHeight;
    if (resized) {
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
    }
    if (initialMaskDataUrl && initialMaskPendingRef.current) {
      // 미리 칠할 마스크는 한 번만 그린다. 읽지 못하면 빈 마스크를 알린다.
      initialMaskPendingRef.current = false;
      const mask = new globalThis.Image();
      mask.onload = () => {
        canvasRef.current?.getContext("2d")?.drawImage(mask, 0, 0, canvas.width, canvas.height);
        emit();
      };
      mask.onerror = emit;
      mask.src = initialMaskDataUrl;
    } else if (resized) emit();
  };

  // 캔버스는 그림과 같이 object-contain으로 그려진다. 포인터도 띠를 뺀 그림 사각형 기준으로 옮긴다.
  const point = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    return mapStudioDirectorMaskPointer(canvas.getBoundingClientRect(), canvas.width, canvas.height, event.clientX, event.clientY);
  };

  const stroke = (canvas: HTMLCanvasElement, from: { x: number; y: number }, to: { x: number; y: number }) => {
    const context = canvas.getContext("2d");
    if (!context) return;
    context.save();
    context.globalCompositeOperation = "source-over";
    context.strokeStyle = "white";
    context.fillStyle = "white";
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = brush;
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
    context.restore();
  };

  const selectObject = async (at: { x: number; y: number }, mode: "add" | "erase") => {
    if (smartBusy) return;
    const canvasAtClick = canvasRef.current;
    const image = imageRef.current;
    // 그림을 다 불러오기 전에는 캔버스가 기본 크기라 누른 자리를 그림 좌표로 옮길 수 없다.
    if (!canvasAtClick || !image?.naturalWidth || canvasAtClick.width !== image.naturalWidth || canvasAtClick.height !== image.naturalHeight) {
      setSmartStatus(translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "그림을 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요."));
      return;
    }
    const [clickWidth, clickHeight] = [canvasAtClick.width, canvasAtClick.height];
    const controller = new AbortController();
    smartAbortRef.current = controller;
    setSmartBusy(true);
    setSmartStatus(translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "클릭한 물체를 찾는 중이에요. 처음 한 번은 모델을 받고 그림을 살펴 몇 초 걸려요."));
    try {
      const runtime = await import("../onnx-slimsam/studio-onnx-slimsam-runtime");
      const result = await runtime.segmentStudioSlimSamPoint(source, at, controller.signal);
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (controller.signal.aborted) {
        setSmartStatus(translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "물체 찾기를 취소했어요."));
        return;
      }
      if (
        !canvas || !context || canvas.width !== clickWidth || canvas.height !== clickHeight
        || result.width !== clickWidth || result.height !== clickHeight
      ) {
        setSmartStatus(translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "그림과 마스크 크기가 달라 물체를 넣지 못했어요. 붓으로 칠해 주세요."));
        return;
      }
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const changed = runtime.applyStudioSlimSamMaskToPixels(pixels.data, result.mask, mode);
      context.putImageData(pixels, 0, 0);
      emit();
      setSmartStatus(changed === 0
        ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "바뀐 곳이 없어요. 물체의 다른 곳을 눌러 보세요.")
        : mode === "add"
          ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "클릭한 물체를 마스크에 더했어요.")
          : translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "클릭한 물체를 마스크에서 뺐어요."));
    } catch {
      // 이 요청을 취소한 경우에만 조용히 끝내고(닫힘·취소 단추), 그 밖의 실패는 붓을 권한다.
      setSmartStatus(controller.signal.aborted
        ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "물체 찾기를 취소했어요.")
        : translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "물체를 찾지 못했어요. 붓으로 칠해 주세요."));
    } finally {
      if (smartAbortRef.current === controller) smartAbortRef.current = null;
      setSmartBusy(false);
    }
  };

  const fillPreset = (preset: "center" | "lower" | "all" | "clear") => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (preset !== "clear") {
      context.fillStyle = "white";
      if (preset === "all") context.fillRect(0, 0, canvas.width, canvas.height);
      else if (preset === "center") {
        context.beginPath();
        context.ellipse(canvas.width / 2, canvas.height / 2, canvas.width * 0.2, canvas.height * 0.28, 0, 0, Math.PI * 2);
        context.fill();
      } else {
        context.fillRect(0, canvas.height * 0.52, canvas.width, canvas.height * 0.48);
      }
    }
    emit();
  };

  return (
    <div className="space-y-2">
      <div className="relative mx-auto aspect-video max-h-72 overflow-hidden rounded-xl border border-line bg-canvas">
        <img
          ref={imageRef}
          src={source}
          alt={imageAlt ?? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "수리 마스크를 그릴 현재 후보")}
          onLoad={configure}
          className="absolute inset-0 size-full object-contain"
        />
        <canvas
          ref={canvasRef}
          aria-label={maskLabel ?? translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "수리하거나 전경으로 분리할 영역을 칠하는 마스크")}
          onPointerDown={(event) => {
            if (tool !== "brush") {
              smartPointerRef.current = event.button === 0 ? event.pointerId : null;
              return;
            }
            drawingRef.current = true;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            const next = point(event);
            lastRef.current = next;
            stroke(event.currentTarget, next, next);
          }}
          onPointerMove={(event) => {
            if (!drawingRef.current || !lastRef.current) return;
            const next = point(event);
            stroke(event.currentTarget, lastRef.current, next);
            lastRef.current = next;
          }}
          onPointerUp={(event) => {
            if (tool !== "brush") {
              const pressed = smartPointerRef.current === event.pointerId;
              smartPointerRef.current = null;
              if (pressed) void selectObject(point(event), tool);
              return;
            }
            drawingRef.current = false;
            lastRef.current = null;
            event.currentTarget.releasePointerCapture?.(event.pointerId);
            emit();
          }}
          onPointerCancel={() => {
            drawingRef.current = false;
            lastRef.current = null;
            smartPointerRef.current = null;
          }}
          // 클릭 도구는 포인터를 잡지 않으므로, 누른 채 캔버스를 벗어나면 그 누름을 잊는다(밖에서 떼면 이 캔버스에
          // pointerup이 오지 않아, 나중에 밖에서 눌러 끌어 들여 뗀 클릭이 물체 선택으로 이어지지 않게).
          onPointerLeave={() => {
            if (tool !== "brush") smartPointerRef.current = null;
          }}
          className={cn(
            "absolute inset-0 size-full touch-none object-contain opacity-55",
            tool === "brush" ? "cursor-crosshair" : smartBusy ? "cursor-progress" : "cursor-pointer",
            STUDIO_FOCUS_RING,
          )}
        />
      </div>
      <div role="group" aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "마스크 칠하는 방법")} className="flex flex-wrap items-center gap-1.5">
        {([
          ["brush", translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "붓으로 칠하기")],
          ["add", translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "클릭으로 물체 칠하기")],
          ["erase", translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "클릭으로 물체 빼기")],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tool === id}
            data-testid={`director-mask-tool-${id}`}
            onClick={() => setTool(id)}
            className={cn("min-h-11 rounded-lg border px-2 text-[0.65rem]", tool === id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised")}
          >
            {label}
          </button>
        ))}
      </div>
      {tool !== "brush" ? (
        <p className="text-[0.6rem] leading-relaxed text-fg-3">
          {translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "누른 점이 속한 물체를 기기 안 모델(SlimSAM)이 찾아요. 그림은 기기 밖으로 나가지 않고, 처음 한 번 모델(약 14MB)을 받아요.")}
        </p>
      ) : null}
      {smartStatus || smartBusy ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {smartStatus ? <p role="status" aria-live="polite" data-testid="director-mask-smart-status" className="text-[0.62rem] text-fg-2">{smartStatus}</p> : null}
          {smartBusy ? (
            <button type="button" data-testid="director-mask-smart-cancel" onClick={() => smartAbortRef.current?.abort()} className="min-h-11 rounded-lg border border-line bg-card px-2 text-[0.65rem] text-fg-2 hover:bg-raised">
              {translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "찾기 취소")}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="text-[0.67rem] font-semibold text-fg-2">
          {translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "브러시")}<input
            type="range"
            min={12}
            max={180}
            value={brush}
            onChange={(event) => setBrush(Number(event.target.value))}
            className="ml-2 align-middle accent-accent"
          />
        </label>
        <button type="button" onClick={() => fillPreset("center")} className="min-h-11 rounded-lg border border-line bg-card px-2 text-[0.65rem] text-fg-2 hover:bg-raised">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "가운데 선택")}</button>
        <button type="button" onClick={() => fillPreset("lower")} className="min-h-11 rounded-lg border border-line bg-card px-2 text-[0.65rem] text-fg-2 hover:bg-raised">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "아래쪽 선택")}</button>
        <button type="button" onClick={() => fillPreset("all")} className="min-h-11 rounded-lg border border-line bg-card px-2 text-[0.65rem] text-fg-2 hover:bg-raised">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "전체 선택")}</button>
        <button type="button" onClick={() => fillPreset("clear")} className="min-h-11 rounded-lg border border-line bg-card px-2 text-[0.65rem] text-fg-2 hover:bg-raised">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiComicDirectorPanel", "ko", "마스크 지우기")}</button>
      </div>
    </div>
  );
}
