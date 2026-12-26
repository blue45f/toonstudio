/**
 * 원고 배경 맞춤 패널 — 백플레이트 원천(컷 · 이미지 · 실시간 창), 보기(켜기 · 불투명도 · 윤곽만),
 * 투시 맞춤(소실선 · 수평선 → 카메라)과 발 위치 지정을 한 곳에 둔다.
 *
 * 카메라는 뷰포트 API(`readCamera` / `restoreCamera`)로만 바꾼다. 캐릭터 문서 · 장면 문서는 바꾸지 않는다.
 * 투시선은 배경이 놓인 사각형(레이어와 같은 `resolveBackplateDisplayRect`)에 기대 창 크기 · 방향이 바뀌어도 그림 위
 * 같은 자리를 가리키고, 카메라 계산에는 그때의 표면 픽셀로 바꿔 넘긴다.
 */
import { Footprints, ImagePlus, Images, MonitorUp, ScanLine, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Vector3 } from "three";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { applyBackplatePerspectiveToCamera, placeBackplateCharacterOnGround } from "./backplate-camera";
import { resolveBackplateDisplayRect } from "./backplate-frame";
import {
  backplateFovToLensMm,
  solveOnePointBackplatePerspective,
  solveTwoPointBackplatePerspective,
} from "./backplate-perspective";
import { useBackplateSurface } from "./backplate-surface";
import { DEFAULT_PERSPECTIVE_LINES, perspectiveLinesInPixels, perspectiveMarksFromPixels } from "./backplate-perspective-lines";
import { CharacterPerspectiveOverlay } from "./CharacterPerspectiveOverlay";

import type { BackplatePoint, BackplateSurfaceSize } from "./backplate-perspective";
import type { PerspectiveLineKey, PerspectiveLines, PerspectiveMode, PerspectiveSolvedMarks } from "./backplate-perspective-lines";
import type { CharacterOutputFraming } from "./character-sculpt-framing";
import type { CharacterBackplateCameraHost, CharacterBackplateController } from "./useCharacterBackplate";
import type { ChangeEvent, DragEvent } from "react";

import { SwitchIndicator } from "@/shared/components/ui/switch";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const BUTTON = cn(
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2",
  "hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40",
  STUDIO_FOCUS_RING,
);
const ACTIVE = "border-accent/60 bg-accent-soft text-accent";

function firstImage(list: DataTransferItemList | null | undefined, files: FileList | null | undefined): File | null {
  for (const file of Array.from(files ?? [])) if (file.type.startsWith("image/")) return file;
  for (const item of Array.from(list ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}

export function CharacterBackplateControls({ backplate, h, framing, hidden = false, suspendGuides = false }: {
  readonly backplate: CharacterBackplateController;
  readonly h: CharacterBackplateCameraHost;
  /** 배경 레이어와 같은 출력 구도. 투시선이 기대는 배경 사각형을 같은 계산으로 얻는다. */
  readonly framing: CharacterOutputFraming;
  readonly hidden?: boolean;
  readonly suspendGuides?: boolean;
}) {
  const bt = useBilingual("CharacterBackplateControls");
  const anchorRef = useRef<HTMLDivElement>(null);
  const surface = useBackplateSurface(anchorRef);
  const panelId = useId();
  const fileId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const { panelOpen: open, setPanelOpen: setOpen } = backplate;
  const wasOpenRef = useRef(false);
  const [mode, setMode] = useState<PerspectiveMode>("two-point");
  const [lines, setLines] = useState<PerspectiveLines>(DEFAULT_PERSPECTIVE_LINES);
  const [lensMm, setLensMm] = useState(35);
  const [editing, setEditing] = useState(false);
  const [footPick, setFootPick] = useState(false);
  const [solved, setSolved] = useState<PerspectiveSolvedMarks | null>(null);
  const [message, setMessage] = useState<{ readonly tone: "good" | "bad"; readonly text: string } | null>(null);
  const { source, visible, opacity, outline, notice, windowStatus, loadImage, cutAspect, sourceSize } = backplate;
  const anchor = surface ? resolveBackplateDisplayRect({
    surfaceWidth: surface.width, surfaceHeight: surface.height, cutAspect, aspect: framing.aspect, pixels: framing.pixels, sourceSize,
  }) : null;
  const cameraBusy = Boolean(h.isCapturing || h.isSharingPose || h.isThumbnailCapturing) || h.status !== "ready";

  // 셰이퍼의 Esc 가 패널을 닫으면(패널이 사라져 포커스를 잃으면) 여는 버튼으로 포커스를 돌려준다.
  useEffect(() => {
    if (wasOpenRef.current && !open && (document.activeElement === document.body || document.activeElement === null)) {
      toggleRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open]);

  // 패널이 열린 동안에만 붙여넣기(Ctrl/⌘+V)를 백플레이트 이미지로 받는다.
  useEffect(() => {
    if (!open) return;
    const onPaste = (event: ClipboardEvent) => {
      const file = firstImage(event.clipboardData?.items, event.clipboardData?.files);
      if (!file) return;
      event.preventDefault();
      void loadImage(file, "붙여 넣은 이미지");
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open, loadImage]);

  const size = (): BackplateSurfaceSize | null => surface ? { width: surface.width, height: surface.height } : null;

  const applyCamera = () => {
    const api = h.viewportApiRef?.current;
    const current = api?.readCamera() ?? null;
    const surfaceSize = size();
    if (!api || !current || !surfaceSize || !anchor) {
      setMessage({ tone: "bad", text: "3D 카메라가 아직 준비되지 않았어요." });
      return;
    }
    const pixel = perspectiveLinesInPixels(lines, surfaceSize, anchor);
    const solve = mode === "two-point"
      ? solveTwoPointBackplatePerspective({ size: surfaceSize, first: [pixel.a0, pixel.a1], second: [pixel.b0, pixel.b1] })
      : solveOnePointBackplatePerspective({ size: surfaceSize, horizon: pixel.horizon, lensMm });
    if (!solve.ok) {
      setSolved(null);
      setMessage({ tone: "bad", text: solve.message });
      return;
    }
    api.restoreCamera(applyBackplatePerspectiveToCamera(current, solve));
    setSolved(perspectiveMarksFromPixels(solve, anchor, surfaceSize));
    const lens = Math.round(backplateFovToLensMm(solve.fovDeg));
    setMessage({
      tone: "good",
      text: `카메라를 맞췄어요 · 화각 ${solve.fovDeg.toFixed(1)}°(약 ${lens} mm) · 피치 ${solve.pitchDeg.toFixed(1)}° · 롤 ${solve.rollDeg.toFixed(1)}°`
        + (solve.mode === "two-point" ? ` · 초점거리 ${Math.round(solve.focalPx)} px` : ""),
    });
  };

  const placeFoot = (point: BackplatePoint, surfaceSize: BackplateSurfaceSize) => {
    setFootPick(false);
    const api = h.viewportApiRef?.current;
    const current = api?.readCamera() ?? null;
    const root = h.vrm?.scene?.getWorldPosition(new Vector3());
    if (!api || !current || !root) {
      setMessage({ tone: "bad", text: "캐릭터가 준비되지 않아 발 위치를 맞추지 못했어요." });
      return;
    }
    const placed = placeBackplateCharacterOnGround({ camera: current, size: surfaceSize, point, characterRoot: [root.x, root.y, root.z] });
    if (!placed.ok) {
      setMessage({ tone: "bad", text: placed.message });
      return;
    }
    api.restoreCamera(placed.camera);
    setMessage({ tone: "good", text: "누른 자리에 캐릭터가 서도록 카메라를 옮겼어요." });
  };

  const moveHandle = (key: PerspectiveLineKey, end: "a" | "b", point: BackplatePoint) => {
    setLines((current) => ({ ...current, [key]: { ...current[key], [end]: point } }));
  };

  const pickMode = (next: PerspectiveMode) => {
    setMode(next);
    setSolved(null);
    if (next === "one-point") {
      const fov = h.viewportApiRef?.current?.readCamera()?.fovDegrees;
      if (typeof fov === "number" && fov > 0) setLensMm(Math.round(backplateFovToLensMm(fov)));
    }
  };

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) void backplate.loadImage(file, file.name);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const file = firstImage(event.dataTransfer?.items, event.dataTransfer?.files);
    if (file) void backplate.loadImage(file, file.name || "끌어다 놓은 이미지");
    else backplate.setNotice({ tone: "bad", text: "이미지 파일만 배경으로 쓸 수 있어요." });
  };

  const sourceLabel = source?.kind === "cut" ? "컷 배경" : source?.kind === "image" ? `이미지 · ${source.name}`
    : source?.kind === "window" ? "작업 창(실시간)" : "없음";

  return (
    <div ref={anchorRef} className="contents" data-character-backplate-controls="true">
      {surface && anchor && !hidden && !suspendGuides ? (
        <CharacterPerspectiveOverlay surface={surface} anchor={anchor} lines={lines} mode={mode} editing={editing}
          footPick={footPick} solved={open || editing ? solved : null} onMove={moveHandle} onFoot={placeFoot} />
      ) : null}
      {hidden ? null : (
        <button ref={toggleRef} type="button" aria-expanded={open} aria-controls={panelId}
          data-character-backplate-toggle="true"
          onClick={() => setOpen(!open)}
          className={cn(BUTTON, "absolute left-2 top-2 z-[25] bg-panel shadow-sm", !suspendGuides && (open || editing || (source && visible)) && "border-accent/70 text-accent")}>
          <Images size={16} aria-hidden />원고 배경
        </button>
      )}
      {open && !hidden ? (
        <section id={panelId} aria-label="원고 배경 맞춤" data-character-backplate-panel="true"
          className="absolute left-2 top-16 z-[25] flex max-h-[calc(100%-4.5rem)] w-[min(22rem,calc(100%-1rem))] flex-col gap-2 overflow-y-auto rounded-2xl border border-line bg-panel/95 p-3 text-xs text-fg-2 shadow-lg [word-break:keep-all]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-fg">원고 배경 맞춤</h3>
            <button type="button" aria-label="원고 배경 패널 닫기" className={cn(BUTTON, "px-2")}
              onClick={() => { setOpen(false); toggleRef.current?.focus(); }}><X size={16} aria-hidden /></button>
          </div>
          <p>지금 배경: <strong className="text-fg">{sourceLabel}</strong></p>
          <div role="group" aria-label="배경 가져오기" className="flex flex-wrap gap-1.5">
            {backplate.cutAvailable ? (
              <button type="button" className={cn(BUTTON, source?.kind === "cut" && ACTIVE)} onClick={() => void backplate.loadCut()}>
                <ScanLine size={16} aria-hidden />컷 배경 다시 읽기
              </button>
            ) : null}
            <label htmlFor={fileId} className={cn(BUTTON, "cursor-pointer")}><ImagePlus size={16} aria-hidden />이미지 고르기</label>
            <input id={fileId} type="file" accept="image/*" className="sr-only" onChange={onFile} />
            {windowStatus === "previewing" ? (
              <button type="button" className={cn(BUTTON, ACTIVE)} onClick={backplate.stopWindow}>
                <MonitorUp size={16} aria-hidden />창 보기 멈추기
              </button>
            ) : (
              <button type="button" className={BUTTON} disabled={windowStatus === "requesting"} onClick={() => void backplate.startWindow()}>
                <MonitorUp size={16} aria-hidden />{windowStatus === "requesting" ? "창을 고르는 중" : "작업 창 실시간 보기"}
              </button>
            )}
          </div>
          <div data-character-backplate-dropzone="true" onDragOver={(event) => event.preventDefault()} onDrop={onDrop}
            className="rounded-xl border border-dashed border-line-strong/70 px-3 py-2 text-center">
            이미지를 여기에 끌어다 놓거나, 이 패널이 열린 동안 붙여 넣어도(Ctrl/⌘+V) 돼요.
          </div>
          <p className="text-fg-3">
            {bt(
              "고른 창은 이 화면 뒤에만 보여요. 녹화·저장·전송하지 않고, 멈추거나 3D 캐릭터 창을 닫으면 바로 공유가 끝나요.",
              "The selected window only appears behind this view. It isn’t recorded, saved or sent. Sharing ends when you stop it or close 3D Character.",
            )}
            배경은 PNG·PSD·컷에 들어가지 않아요.
          </p>
          {notice ? <p role={notice.tone === "bad" ? "alert" : "status"} className={notice.tone === "bad" ? "text-bad" : "text-fg"}>{notice.text}</p> : null}
          <fieldset className="flex flex-col gap-1.5 border-t border-line pt-2" disabled={!source}>
            <legend className="sr-only">배경 보기</legend>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" role="switch" aria-checked={visible} className={cn(BUTTON, "justify-between gap-2", visible && ACTIVE)}
                onClick={() => backplate.setVisible(!visible)}><span>배경 보이기</span><SwitchIndicator checked={visible} /></button>
              <label className="inline-flex min-h-11 items-center gap-1.5">
                <input type="checkbox" checked={outline} onChange={(event) => backplate.setOutline(event.currentTarget.checked)}
                  className={cn("size-4 accent-accent", STUDIO_FOCUS_RING)} />
                윤곽만
              </label>
              <button type="button" className={BUTTON} onClick={backplate.clear}>배경 지우기</button>
            </div>
            <label className="flex min-h-11 items-center gap-2">
              불투명도
              <input type="range" min={10} max={100} step={5} value={Math.round(opacity * 100)}
                aria-valuetext={`${Math.round(opacity * 100)}%`}
                onChange={(event) => backplate.setOpacity(Number(event.currentTarget.value) / 100)} className="min-w-0 flex-1" />
              <span className="w-9 text-end tabular-nums">{Math.round(opacity * 100)}%</span>
            </label>
          </fieldset>
          <fieldset className="flex flex-col gap-1.5 border-t border-line pt-2">
            <legend className="pt-1 text-xs font-semibold text-fg">투시 맞춤</legend>
            <div role="radiogroup" aria-label="투시 방식" className="flex flex-wrap gap-1.5">
              {(["two-point", "one-point"] as const).map((value) => (
                <button key={value} type="button" role="radio" aria-checked={mode === value} className={cn(BUTTON, mode === value && ACTIVE)}
                  onClick={() => pickMode(value)}>{value === "two-point" ? "2점 투시(소실선 두 쌍)" : "1점 투시(수평선 + 렌즈)"}</button>
              ))}
            </div>
            <p className="text-fg-3">{mode === "two-point"
              ? "파란 두 선은 바닥의 한 방향 모서리, 주황 두 선은 그와 직각인 방향 모서리에 맞춰요. 수평선은 두 소실점에서 자동으로 정해져요."
              : "분홍 선을 원고의 수평선(눈높이)에 맞추고 렌즈값을 넣어요. 피치·롤만 맞춰요."} 패널을 닫아도 선 편집은 이어져요.</p>
            {mode === "one-point" ? (
              <label className="flex min-h-11 items-center gap-2">
                렌즈(35mm 환산)
                <input type="number" min={8} max={400} step={1} value={lensMm} inputMode="numeric"
                  onChange={(event) => setLensMm(Number(event.currentTarget.value))}
                  className={cn("min-h-11 w-20 rounded-lg border border-line bg-card px-2 text-fg", STUDIO_FOCUS_RING)} />
                mm
              </label>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={editing} className={cn(BUTTON, editing && ACTIVE)} onClick={() => setEditing((value) => !value)}>
                {editing ? "선 편집 끝내기" : "선 긋기"}
              </button>
              <button type="button" className={BUTTON} onClick={() => { setLines(DEFAULT_PERSPECTIVE_LINES); setSolved(null); }}>선 처음 자리</button>
              <button type="button" className={cn(BUTTON, "border-accent/60 text-accent")} disabled={cameraBusy} onClick={applyCamera}>카메라에 맞추기</button>
              <button type="button" aria-pressed={footPick} className={cn(BUTTON, footPick && ACTIVE)} disabled={cameraBusy}
                onClick={() => setFootPick((value) => !value)}>
                <Footprints size={16} aria-hidden />{footPick ? "발 위치를 눌러 주세요" : "발 위치 지정"}
              </button>
            </div>
            {message ? <p role={message.tone === "bad" ? "alert" : "status"} data-character-perspective-result={message.tone}
              className={message.tone === "bad" ? "text-bad" : "text-fg"}>{message.text}</p> : null}
          </fieldset>
        </section>
      ) : null}
    </div>
  );
}
