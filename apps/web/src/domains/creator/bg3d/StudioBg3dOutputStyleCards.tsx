import { Camera, Check, RefreshCw, X } from "lucide-react";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { paintStudioBg3dLtPreview } from "./studio-bg3d-lt-style-preview-canvas";
import type { StudioBg3dOutputPreviewPorts } from "./studio-bg3d-output-preview";
import {
  STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES,
  type StudioBg3dAssistantOutputStyle,
} from "./studio-bg3d-scene-assistant";
import { StudioBg3dStyleSample } from "./StudioBg3dStyleSample";

interface OutputStyleCardsProps {
  readonly preview?: StudioBg3dOutputPreviewPorts;
  readonly outputStyle: StudioBg3dAssistantOutputStyle | null;
  readonly onOutputStyle: (style: StudioBg3dAssistantOutputStyle) => void;
  readonly busy: boolean;
  readonly hasScene: boolean;
}

export function StudioBg3dOutputStyleCards({ preview, outputStyle, onOutputStyle, busy, hasScene }: OutputStyleCardsProps) {
  const bt = useBilingual("scene3d-output-styles");
  const id = useId();
  const canvases = useRef(new Map<StudioBg3dAssistantOutputStyle, HTMLCanvasElement>());
  const [paintFailed, setPaintFailed] = useState(false);
  const snapshot = preview?.snapshot.styleRequest ? preview.snapshot : undefined;
  const pending = snapshot?.phase === "pending";
  const result = snapshot?.phase === "ready" ? snapshot.result : null;
  const plates = !paintFailed && result?.stylePlates;
  const release = useEffectEvent(() => { if (preview?.snapshot.styleRequest) preview.clear(); });
  useEffect(() => () => release(), []);

  // 네 장을 한꺼번에 교체한다. 화면이 유실돼도 예시와 현재 구도가 섞이지 않는다.
  useLayoutEffect(() => {
    if (!plates || !result) return;
    const painted: HTMLCanvasElement[] = [];
    const fail = () => setPaintFailed(true);
    try {
      for (const { id: style } of STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES) {
        const canvas = canvases.current.get(style);
        if (!canvas) throw new Error("작화 비교 화면을 준비하지 못했어요.");
        painted.push(canvas);
        canvas.addEventListener("contextlost", fail);
        paintStudioBg3dLtPreview(canvas, { width: result.width, height: result.height, layers: plates[style] });
      }
    } catch {
      fail();
    }
    return () => {
      for (const canvas of painted) {
        canvas.removeEventListener("contextlost", fail);
        canvas.width = 1;
        canvas.height = 1;
      }
    };
  }, [plates, result]);

  const retry = paintFailed || snapshot?.phase === "error" || snapshot?.phase === "stale";
  const Icon = pending || plates ? X : retry ? RefreshCw : Camera;
  const reason = preview?.unavailable;
  function dismissComparison() {
    if (pending) preview?.cancel();
    else if (plates) preview?.clear();
  }
  function handleComparisonKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape" || (!pending && !plates)) return;
    event.preventDefault();
    event.stopPropagation();
    dismissComparison();
  }
  function description() {
    if (pending) return bt("현재 구도로 네 가지 작화를 만드는 중이에요.", "Preparing four styles from this view.");
    if (plates && result) {
      const mode = result.capturedDuringPlayback ? bt("재생 중 촬영한 한 장면", "Frame captured during playback")
        : bt("축소 미리보기", "Scaled preview");
      return mode + " · " + result.width + " × " + result.height;
    }
    if (reason === "engine") return bt("WebGL 모드에서 내 구도를 비교할 수 있어요.", "Switch to WebGL to compare this view.");
    if (reason === "quad") return bt("한 화면 보기에서 비교할 수 있어요.", "Use a single viewport to compare.");
    if (reason === "immersive") return bt("몰입 보기를 닫고 비교해 주세요.", "Exit immersive mode to compare.");
    if (snapshot?.phase === "stale") return bt("구도가 바뀌어 예시로 돌아왔어요.", "View changed. Showing samples.");
    if (retry) return bt("이 구도를 표시하지 못해 예시를 보여드려요.", "Could not show this view. Showing samples.");
    if (!hasScene) return bt("인물이나 배경을 놓고 비교해 보세요.", "Add a character or background to compare.");
    if (reason === "waiting") return bt("장면을 준비 중이에요.", "Preparing the scene.");
    return bt("예시 그림", "Sample scene");
  }

  return (
    <section aria-labelledby={id} className="scene-assistant__styles"
      data-studio-escape-scope={pending || Boolean(plates) || undefined}>
      <div className="scene-assistant__section-title compact">
        <h4 id={id}>{bt("작화 스타일", "Drawing style")}</h4>
        <span aria-live="polite">{outputStyle
          ? <>{bt("선택한 스타일", "Selected")} · {STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES.find(style => style.id === outputStyle)?.label}</>
          : bt("사용자 설정 유지", "Keeping custom settings")}</span>
      </div>
      <div className="scene-assistant__compare">
        <span role="status" id={id + "-status"}>{description()}</span>
        {preview?.requestStyles && <button type="button" onKeyDown={handleComparisonKey}
          data-bg3d-output-preview-interactive={pending || undefined}
          disabled={!pending && !plates && (busy || !hasScene || Boolean(reason) || preview.snapshot.phase === "pending")}
          aria-describedby={id + "-status"}
          onClick={() => {
            setPaintFailed(false);
            if (pending || plates) dismissComparison();
            else preview.requestStyles?.();
          }}>
          <Icon size={15} aria-hidden />
          {pending ? bt("비교 취소", "Cancel")
            : plates ? bt("예시로 돌아가기", "Show samples")
              : retry ? bt("다시 비교", "Try again") : bt("현재 구도 비교", "Compare this view")}
        </button>}
      </div>
      <div className="scene-assistant__output-grid" data-preview={plates ? "scene" : "sample"} aria-busy={pending}>
        {STUDIO_BG3D_ASSISTANT_OUTPUT_STYLES.map(style => (
          <button key={style.id} type="button" aria-pressed={outputStyle === style.id} disabled={busy || pending}
            onKeyDown={handleComparisonKey} onClick={() => onOutputStyle(style.id)}>
            <span className="scene-assistant__output-preview" aria-hidden>
              {plates ? <canvas ref={node => {
                if (node) canvases.current.set(style.id, node);
                else canvases.current.delete(style.id);
              }} /> : <StudioBg3dStyleSample style={style.id} />}
            </span>
            <span><strong>{style.label}</strong>
              <small>{plates && !plates[style.id].length
                ? style.id === "line" ? bt("축소본에 보이는 선이 없어요.", "No visible lines at this size.")
                  : bt("축소본에 보이는 그림이 없어요.", "Nothing visible at this size.")
                : style.description}</small>
            </span>
            {outputStyle === style.id ? <span className="scene-assistant__style-check"><Check size={14} aria-hidden /></span> : null}
          </button>
        ))}
      </div>
    </section>
  );
}
