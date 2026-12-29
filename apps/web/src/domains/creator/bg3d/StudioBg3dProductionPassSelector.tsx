import { CheckSquare, Eye, RefreshCw, Square, X } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioBg3dClassNames as cx } from "./studio-bg3d-editor-ui";
import { paintStudioBg3dLtPreview } from "./studio-bg3d-lt-style-preview-canvas";
import { useStudioBg3dProSuiteRuntime, type StudioBg3dProductionBatchRuntime } from "./studio-bg3d-suite-runtime-context";
import type { StudioBg3dOutputPreviewPass, StudioBg3dOutputPreviewUnavailable } from "./studio-bg3d-output-preview";
import type { StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-pass-catalog";

function OutputPreviewCanvas({ width, height, pass, label }: {
  readonly width: number; readonly height: number; readonly pass: StudioBg3dOutputPreviewPass; readonly label: string;
}) {
  const copy = useBilingual("scene3d-output-preview");
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = canvas.current;
    if (!element || !pass.layers) return;
    try { paintStudioBg3dLtPreview(element, { width, height, layers: pass.layers }); setFailed(false); }
    catch { element.width = 1; element.height = 1; setFailed(true); }
    return () => { element.width = 1; element.height = 1; };
  }, [width, height, pass]);
  if (!pass.layers) return <p role="status" className="px-3 py-5 text-xs leading-relaxed text-fg-2">
    {pass.reason === "disabled"
      ? copy("현재 선·톤 설정에서 이 패스가 꺼져 있어요.", "This pass is disabled by the current line and tone settings.")
      : copy("현재 렌더러나 장면 설정에서 이 패스를 만들 수 없어요.", "This renderer or scene cannot produce this pass.")}
  </p>;
  return <>
    <canvas ref={canvas} aria-label={label} role="img" width={width} height={height}
      className="block h-auto w-full" style={{ aspectRatio: `${width} / ${height}` }} hidden={failed} />
    {failed ? <p role="status" className="px-3 py-5 text-xs text-fg-2">
      {copy("이 브라우저에서 미리보기 그림을 표시하지 못했어요.", "This browser could not display the preview image.")}
    </p> : null}
  </>;
}

function UnavailableNotice({ reason }: { readonly reason: StudioBg3dOutputPreviewUnavailable }) {
  const copy = useBilingual("scene3d-output-preview");
  const messages = {
    closed: copy("편집기를 열면 미리볼 수 있어요.", "Open the editor to preview the output."),
    busy: copy("다른 장면 작업이 끝나면 미리볼 수 있어요.", "Finish the current scene operation to preview the output."),
    engine: copy("출력 미리보기는 Three WebGL2에서 사용할 수 있어요.", "Output previews require Three WebGL2."),
    quad: copy("단일 뷰포트로 바꾸면 미리볼 수 있어요.", "Switch to a single viewport to preview the output."),
    immersive: copy("몰입 보기에서 나오면 미리볼 수 있어요.", "Leave immersive mode to preview the output."),
    waiting: copy("장면의 모델·캐릭터와 카메라·렌더러를 준비하는 중이에요.", "The scene models, characters, camera and renderer are being prepared."),
  };
  return <p role="status" className="text-xs leading-relaxed text-fg-2">{messages[reason]}</p>;
}

/** 출력 선택과 임시 보기의 명령을 분리한다. hover·focus는 checkbox 값을 바꾸지 않는다. */
export function StudioBg3dProductionPassSelector({ batch, locked: externallyLocked }: {
  readonly batch: StudioBg3dProductionBatchRuntime; readonly locked: boolean;
}) {
  const copy = useBilingual("scene3d-output-preview");
  const runtime = useStudioBg3dProSuiteRuntime();
  const preview = runtime?.outputPreview;
  const locked = externallyLocked || preview?.isCaptureOwner?.() === true;
  const previewActive = runtime?.outputPreviewActive !== false;
  const id = useId(), touch = useRef(false);
  const trigger = useRef<HTMLElement | null>(null), returningFocus = useRef(false);
  const [hovered, setHovered] = useState<StudioBg3dShotBatchPass | null>(null);
  const [focused, setFocused] = useState<StudioBg3dShotBatchPass | null>(null);
  const [pinned, setPinned] = useState<StudioBg3dShotBatchPass | null>(null);
  const activePass = previewActive ? hovered ?? focused ?? pinned : null;
  const styles = preview?.snapshot.styleRequest;
  const readyStyleComparison = styles && preview.snapshot.phase === "ready";
  const phase = styles && preview.snapshot.phase !== "pending" ? "idle" : preview?.snapshot.phase;
  const reason = preview?.unavailable;
  const request = useEffectEvent(() => preview?.request());
  const cancel = useEffectEvent(() => { if (!preview?.snapshot.styleRequest) preview?.cancel(); });
  const clear = useEffectEvent(() => { if (!preview?.snapshot.styleRequest) preview?.clear(); });
  useEffect(() => {
    if (previewActive) return;
    setHovered(null); setFocused(null); setPinned(null); clear();
  }, [previewActive]);
  useEffect(() => {
    if (!activePass) { cancel(); return; }
    // 자동 hover/focus는 완성된 작화 카드를 교체하지 않는다. 눈 버튼이나 다시 촬영은 명시 요청이다.
    if (readyStyleComparison || reason || phase !== "idle") return;
    const timer = setTimeout(request, 350);
    return () => clearTimeout(timer);
  }, [activePass, reason, phase, readyStyleComparison]);
  useEffect(() => () => clear(), []);
  const dismiss = () => {
    setHovered(null); setFocused(null); setPinned(null);
    if (!styles) preview?.cancel();
    if (trigger.current && document.activeElement !== trigger.current) {
      returningFocus.current = true; trigger.current.focus({ preventScroll: true }); returningFocus.current = false;
    }
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    touch.current = false;
    if (event.key === "Escape" && activePass) { event.preventDefault(); event.stopPropagation(); dismiss(); }
  };
  const result = styles ? null : preview?.snapshot.result;
  const pass = activePass ? result?.passes.get(activePass) : undefined;
  const ownCapture = !styles && phase === "pending";

  return <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0 [word-break:keep-all]"
    data-studio-escape-scope={activePass ? true : undefined}
    data-bg3d-output-preview-interactive={ownCapture && previewActive || undefined}
    aria-label={copy("출력 패스와 미리보기", "Output passes and preview")}
    onPointerLeave={() => setHovered(null)}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null); }}>
    <div className="grid grid-cols-2 gap-1.5">
      {batch.availablePasses.map(value => {
        const checked = batch.selectedPasses.includes(value);
        return <div key={value} className="flex min-w-0 rounded-lg border border-line focus-within:ring-2 focus-within:ring-accent"
          onPointerDown={event => { touch.current = event.pointerType === "touch"; }}
          onPointerEnter={event => { if (event.pointerType !== "touch") setHovered(value); }}
          onFocusCapture={event => {
            if (event.target instanceof HTMLElement) trigger.current = event.target;
            if (!returningFocus.current && (!touch.current || event.target.matches(":focus-visible"))) { setHovered(null); setFocused(value); }
          }}>
          <label className={cx("flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-l-lg px-2 text-xs font-semibold transition-colors",
            checked ? "bg-accent-soft text-accent" : "bg-panel text-fg hover:bg-raised", locked && "cursor-not-allowed opacity-60")}>
            <input type="checkbox" checked={checked} disabled={locked && !ownCapture} aria-disabled={locked || undefined}
              onKeyDown={handleKeyDown}
              aria-describedby={preview && activePass === value ? id : undefined}
              onChange={event => { if (!locked) batch.setPassSelected(value, event.target.checked); }} className="sr-only" />
            {checked ? <CheckSquare className="size-3.5 shrink-0" aria-hidden /> : <Square className="size-3.5 shrink-0" aria-hidden />}
            <span>{batch.passLabels[value]}</span>
          </label>
          {preview ? <button type="button" className="grid size-11 shrink-0 place-items-center rounded-r-lg border-l border-line bg-panel text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            aria-label={`${batch.passLabels[value]} ${copy("미리보기", "preview")}`} aria-pressed={pinned === value} aria-controls={id}
            onKeyDown={handleKeyDown}
            onClick={event => { trigger.current = event.currentTarget; setPinned(value); setHovered(null); setFocused(null); preview.request(); }}>
            <Eye className="size-4" aria-hidden />
          </button> : null}
        </div>;
      })}
    </div>
    {preview ? <p className="text-xs leading-relaxed text-fg-2">
      {copy("패스에 마우스를 올리거나 키보드로 이동해 확인하세요. 터치 화면에서는 눈 모양 버튼을 누르세요.",
        "Hover or focus a pass to preview it. On a touch screen, use its eye button.")}
    </p> : null}
    {preview && activePass ? <section id={id} aria-label={copy("현재 장면 출력 미리보기", "Current scene output preview")}
      className="grid gap-2 rounded-xl border border-accent/40 bg-panel p-2.5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-fg">{batch.passLabels[activePass]}</h4>
        <button type="button" className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg hover:bg-raised"
          aria-label={copy("출력 미리보기 닫기", "Close output preview")} onKeyDown={handleKeyDown} onClick={dismiss}><X className="size-4" aria-hidden /></button>
      </div>
      <p className="text-xs leading-relaxed text-fg-2">{copy("현재 구도의 256px 미리보기예요. 저장된 컷이나 출력 설정을 바꾸지 않아요.",
        "A 256px preview of the current view. It does not change saved shots or output settings.")}</p>
      {reason ? <UnavailableNotice reason={reason} /> : null}
      {result && pass ? <div className="overflow-hidden rounded-lg border border-line bg-panel [background-image:repeating-conic-gradient(var(--color-raised)_0%_25%,transparent_0%_50%)] [background-size:16px_16px]">
        <OutputPreviewCanvas key={activePass} width={result.width} height={result.height} pass={pass}
          label={`${batch.passLabels[activePass]} ${copy("현재 장면 미리보기", "current scene preview")}`} />
      </div> : <p role="status" aria-live="polite" className="text-xs leading-relaxed text-fg-2">
        {phase === "pending" ? copy("실제 렌더 결과를 준비하는 중이에요…", "Preparing the rendered output…")
          : phase === "error" ? preview.snapshot.error ?? copy("미리보기를 준비하지 못했어요.", "The preview could not be prepared.")
            : phase === "stale" ? copy("장면이나 카메라가 바뀌었어요. 다시 촬영해 주세요.", "The scene or camera changed. Refresh the preview.")
              : copy("장면을 한 번 촬영하면 패스 사이를 바로 비교할 수 있어요.", "Capture the scene once to compare its passes instantly.")}
      </p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-fg-2">{result ? `${result.width} × ${result.height}px` : ""}</span>
        <button type="button" disabled={Boolean(reason)} aria-disabled={Boolean(reason) || ownCapture || undefined}
          onKeyDown={handleKeyDown}
          className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised aria-disabled:opacity-60"
          onClick={() => { if (!reason && !ownCapture) preview.request(true); }}><RefreshCw className="size-3.5" aria-hidden />{copy("다시 촬영", "Refresh preview")}</button>
      </div>
    </section> : null}
  </fieldset>;
}
