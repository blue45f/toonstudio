import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n, useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "../studio-brush-canvas-status-i18n";

import {
  STUDIO_MYPAINT_CC0_LIBRARY_PROVENANCE, listStudioMypaintCc0Groups, studioMypaintCc0SurfaceBlockReason,
} from "./mypaint-library/studio-mypaint-cc0-library-catalog";
import { nativeBrushMessage } from "./native-brush-document-copy";
import { prepareStudioNativeBrushDocumentCommit } from "./studio-native-brush-document-commit";
import { planStudioNativeBrushDocument } from "./studio-native-brush-document-contract";
import { renderStudioNativeBrushDocument } from "./studio-native-brush-document-product";
import { StudioNativeBrushDocumentSession } from "./studio-native-brush-document-session";

import type { El } from "../studio-element-model";
import type { StudioNativeBrushDocumentResult } from "./studio-native-brush-document-contract";
import type { StudioNativeBrushDocumentCommit, StudioNativeBrushDocumentPrepare } from "./studio-native-brush-document-commit";
import type { NativeBrushProbeEngine, NativeBrushProbeStyle } from "./studio-native-brush-probe-contract";

export interface StudioNativeBrushDocumentInspectorProps {
  readonly selected: El | null;
  readonly documentWidth: number;
  readonly documentHeight: number;
  readonly pageId: string;
  readonly masterEditMode: boolean;
  readonly disabled: boolean;
  readonly onPrepare?: StudioNativeBrushDocumentPrepare;
}
const CONTROL = "min-h-11 rounded-lg border border-line bg-card px-3 text-sm text-fg disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";
/** 처음 고를 때 보여 줄 칠하기 브러시(David Revoy 연필). */
const DEFAULT_MYPAINT_BRUSH_ID = "deevad/2B_pencil";
export default function StudioNativeBrushDocumentInspector(props: StudioNativeBrushDocumentInspectorProps) {
  const t = useT();
  const bt = useBilingual("studio.nativeBrush");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const korean = useI18n((state) => state.lang).startsWith("ko");
  const shown = (message: string) => nativeBrushMessage(message, korean);
  const { selected, documentWidth, documentHeight, pageId, masterEditMode, disabled, onPrepare } = props;
  const [engine, setEngine] = useState<NativeBrushProbeEngine>("libmypaint");
  const [style, setStyle] = useState<NativeBrushProbeStyle>("ink");
  const [mypaintBrushId, setMypaintBrushId] = useState(DEFAULT_MYPAINT_BRUSH_ID);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const active = useRef<AbortController | null>(null);
  const session = useRef<StudioNativeBrushDocumentSession | null>(null);
  const previewRef = useRef<{ result: StudioNativeBrushDocumentResult; commit: StudioNativeBrushDocumentCommit } | null>(null);
  const [preview, setPreview] = useState<StudioNativeBrushDocumentResult | null>(null);
  const [reuseEnabled, setReuseEnabled] = useState(true);
  const clearPreview = () => { previewRef.current = null; setPreview(null); };
  const releaseSession = () => { session.current?.dispose(); session.current = null; };
  const prepared = useMemo(() => {
    try {
      return { plan: planStudioNativeBrushDocument(selected, { engine, style, documentWidth, documentHeight,
        ...(style === "mypaint-library" ? { mypaintBrushId } : {}) }), error: null };
    } catch (error) { return { plan: null, error: error instanceof Error ? error.message : String(error) }; }
  }, [selected, engine, style, mypaintBrushId, documentWidth, documentHeight]);
  useEffect(() => {
    active.current?.abort(); active.current = null; setBusy(false); setStatus("");
    previewRef.current = null; setPreview(null);
    return () => { active.current?.abort(); active.current = null; };
  }, [selected, pageId, masterEditMode, disabled, engine, style, mypaintBrushId, documentWidth, documentHeight]);
  useEffect(() => {
    session.current?.dispose(); session.current = null;
    return () => { session.current?.dispose(); session.current = null; };
  }, [pageId, masterEditMode, disabled, engine, documentWidth, documentHeight, reuseEnabled]);
  useEffect(() => {
    const leave = () => {
      active.current?.abort(); active.current = null;
      session.current?.dispose(); session.current = null;
      previewRef.current = null; setPreview(null); setBusy(false);
      setStatus(bt("화면을 벗어나 엔진 자원을 해제했어요. 원본은 유지돼요.", "You left the page, so the engine was closed. The original stroke is unchanged."));
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") leave(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leave);
    };
  }, [bt]);
  function cancel() {
    active.current?.abort(); active.current = null; setBusy(false);
    releaseSession(); clearPreview();
    setStatus(bt("변환을 취소했어요. 원본은 변경되지 않았어요.", "Conversion canceled. The original stroke is unchanged."));
  }
  async function convert(previewOnly = false) {
    const plan = prepared.plan;
    if (!plan || disabled || masterEditMode || busy || !onPrepare || active.current) return;
    const commit = onPrepare({ pageId, masterEditMode, sourceElementId: plan.sourceElementId, sourceRevision: plan.sourceRevision }, prepareStudioNativeBrushDocumentCommit);
    if (!commit) { setStatus(t("studio.brushCanvasStatus.brush.nativeCannotStart", "현재 문서 상태에서는 변환을 시작할 수 없어요.")); return; }
    clearPreview();
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setStatus(say("{engine} 엔진으로 선택 획을 변환하고 있어요.", "Converting the stroke with {engine}...", { engine }));
    try {
      const result = reuseEnabled
        ? await (session.current ??= new StudioNativeBrushDocumentSession()).render(plan, controller.signal)
        : await renderStudioNativeBrushDocument(plan, controller.signal);
      if (controller.signal.aborted || active.current !== controller) return;
      if (previewOnly) {
        previewRef.current = { result, commit }; setPreview(result);
        setStatus(say("{engine} 미리보기 완료. 원본은 아직 변경되지 않았어요.", "The {engine} preview is ready. The original stroke is still unchanged.", { engine }));
        return;
      }
      if (!commit(result)) throw new Error(bt("문서·원본·실행 취소 이력이 변경되어 결과를 적용하지 않았어요.", "The document changed in the meantime, so the result wasn't applied."));
      setStatus(say("{engine} 변환 완료. 원본은 숨김 보존되며 실행 취소로 되돌릴 수 있어요.", "Converted with {engine}. The original stroke is kept but hidden, and undo brings it back.", { engine }));
    } catch (error) {
      if (!controller.signal.aborted && active.current === controller) {
        releaseSession(); setStatus(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }
  function applyPreview() {
    if (busy || disabled || masterEditMode) return;
    const pending = previewRef.current;
    if (!pending) return;
    clearPreview(); // One click owns the receipt; double clicks cannot add a second image.
    try {
      if (!pending.commit(pending.result)) throw new Error(bt("문서·원본·실행 취소 이력이 변경되어 미리보기를 적용하지 않았어요.", "The document changed in the meantime, so the preview wasn't applied."));
      setStatus(bt("확인한 미리보기를 적용했어요. 원본 숨김 보존 · 실행 취소 가능", "Applied the preview. The original stroke is kept but hidden, and undo brings it back."));
    } catch (error) {
      releaseSession(); setStatus(error instanceof Error ? error.message : String(error));
    }
  }
  if (!onPrepare) return null;
  return <details className="rounded-lg border border-line p-3" onToggle={(event) => {
    if (!event.currentTarget.open) {
      if (active.current) cancel();
      else { releaseSession(); clearPreview(); }
    }
  }}>
    <summary className="min-h-11 cursor-pointer text-sm font-semibold text-fg">{bt("선택 획 · 네이티브 엔진 변환", "Redraw the stroke with another engine")}</summary>
    <section aria-label={bt("선택 획 네이티브 엔진 변환", "Redraw the stroke with another engine")} className="space-y-3 pt-2">
      <p className="text-xs leading-relaxed text-fg-3">{bt("완성된 획의 중심선·필압을 선택한 엔진으로 다시 그려요. 기존 브러시 질감을 복제하는 기능은 아니며, 성공한 PNG만 문서에 추가하고 원본은 숨김 보존해요.", "Redraws the stroke's path and pressure with the engine you pick. It doesn't copy the brush's texture. The result is added as an image, and the original stroke is kept but hidden.")}</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label={bt("문서 변환 엔진", "Engine")} className={CONTROL} value={engine} disabled={busy} onChange={(event) => {
          const next = event.target.value as NativeBrushProbeEngine;
          setEngine(next);
          if (next !== "libmypaint") setStyle("ink");
        }}>
          <option value="libmypaint">{bt("libmypaint · 자연매체", "libmypaint · natural media")}</option><option value="canvaskit">CanvasKit · WebGL2</option><option value="vello">Vello · WebGPU</option>
        </select>
        <select aria-label={bt("문서 변환 재질", "Material")} className={CONTROL} value={style} disabled={busy || engine !== "libmypaint"} onChange={(event) => setStyle(event.target.value as NativeBrushProbeStyle)}>
          <option value="ink">{bt("잉크", "Ink")}</option><option value="wash">{bt("워시", "Wash")}</option><option value="chalk">{bt("초크", "Chalk")}</option>
          <option value="mypaint-library">{say("MyPaint 브러시 라이브러리 ({count}종)", "MyPaint brush library ({count})", { count: STUDIO_MYPAINT_CC0_LIBRARY_PROVENANCE.brushCount })}</option>
        </select>
      </div>
      {engine === "libmypaint" && style === "mypaint-library" && <div className="space-y-1">
        <select aria-label={bt("MyPaint 라이브러리 브러시", "MyPaint library brush")} className={`${CONTROL} w-full`} value={mypaintBrushId} disabled={busy}
          onChange={(event) => setMypaintBrushId(event.target.value)}>
          {listStudioMypaintCc0Groups().map((group) => <optgroup key={group.id} label={shown(group.label)}>
            {group.brushes.map((brush) => {
              const blocked = studioMypaintCc0SurfaceBlockReason(brush);
              return <option key={brush.id} value={brush.id} disabled={blocked !== null} title={blocked === null ? undefined : shown(blocked)}>
                {blocked ? say("{name} · 기존 물감 필요", "{name} · needs existing paint", { name: brush.name }) : brush.name}
              </option>;
            })}
          </optgroup>)}
        </select>
        <p className="text-xs text-fg-3">{bt("mypaint-brushes(CC0) 원본 설정을 libmypaint 1.6.1 엔진에 그대로 프로그램해요. 색과 지름만 선택 획의 값으로 바꿔요. 지우개·문지르기 전용 브러시는 빈 표면에 칠할 물감이 없어 고를 수 없어요.", "Uses the original mypaint-brushes (CC0) settings in libmypaint 1.6.1, with your stroke's color and size. Eraser and smudge brushes can't be picked because an empty surface has no paint to work on.")}</p>
      </div>}
      {engine !== "libmypaint" && <p className="text-xs text-fg-3">{bt("CanvasKit·Vello는 같은 필압 윤곽선을 잉크로 렌더링해요. 워시·초크는 libmypaint에서 선택하세요.", "CanvasKit and Vello draw the same pressure outline in ink. For wash or chalk, pick libmypaint.")}</p>}
      <p className="text-xs text-fg-3">{bt("원본 크기 그대로 변환해요. 굵기 1–128px, 입력 8,192점, 획 영역 2048×2048 이내를 지원하며 초과하면 축소하지 않고 중단해요.", "Converts at the original size: width 1 to 128px, up to 8,192 points, and an area within 2048×2048. Larger strokes are refused, not shrunk.")}</p>
      {prepared.error && <p className="text-xs text-warn">{shown(prepared.error)}</p>}
      {prepared.plan?.warnings.map((message) => <p key={message} className="text-xs text-warn">{shown(message)}</p>)}
      {(disabled || masterEditMode) && <p className="text-xs text-warn">{bt("일반 페이지에서 문서·선택 레이어 잠금을 해제한 뒤 변환하세요.", "Convert on a normal page, with the document and the layer unlocked.")}</p>}
      <label className="flex min-h-11 items-center gap-2 text-xs text-fg-2">
        <input type="checkbox" checked={reuseEnabled} disabled={busy}
          onChange={(event) => setReuseEnabled(event.target.checked)} />
        {bt("연속 미리보기 가속", "Keep the engine ready between previews")}
      </label>
      <p className="text-xs text-fg-3">{bt("같은 엔진을 잠시 재사용해요. 첫 실행에서만 로드하며, 15초 동안 사용하지 않거나 패널·페이지를 벗어나면 자원을 해제해요.", "The engine loads once and stays ready. It closes after 15 seconds without use, or when you leave the panel or page.")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={CONTROL} disabled={!prepared.plan || disabled || masterEditMode || busy}
          onClick={() => { void convert(true); }}>{bt("결과 미리보기", "Preview the result")}</button>
        <button type="button" className={CONTROL} disabled={!prepared.plan || disabled || masterEditMode || busy} onClick={() => { void convert(); }}>{bt("선택 획 변환", "Convert the stroke")}</button>
        {busy && <button type="button" className={CONTROL} onClick={cancel}>{bt("변환 취소", "Cancel")}</button>}
      </div>
      {preview && <figure className="space-y-2 rounded-lg border border-line p-2">
        <img alt={say("{engine} 선택 획 미리보기", "{engine} preview of the stroke", { engine: preview.engine })} src={preview.src}
          width={preview.bounds.width} height={preview.bounds.height}
          style={{ maxWidth: "100%", maxHeight: 240, objectFit: "contain", opacity: selected?.opacity ?? 1 }} />
        <figcaption className="text-xs text-fg-3">{preview.engine} · {preview.mypaintBrushId ?? preview.style} · {preview.bounds.width}×{preview.bounds.height}px · {bt("문서 적용 전", "not applied yet")}</figcaption>
        <button type="button" className={CONTROL} disabled={busy || disabled || masterEditMode} onClick={applyPreview}>{bt("미리보기 적용", "Apply the preview")}</button>
      </figure>}
      <p role="status" className="text-xs leading-relaxed text-fg-2">{shown(status)}</p>
    </section>
  </details>;
}
