import { Download, ImagePlus, Redo2, RotateCw, Undo2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  CREATIVE_RASTER_HISTORY_LIMIT, CreativeRasterError,
  encodeCreativeRaster, paintCreativeRaster, readCreativeRaster,
  type CreativeRaster,
} from "./creative-raster";
import { applyCreativeEdit, replayCreativeEdits, type CreativeEdit, type CreativeMarkup } from "./creative-markup";
import { CreativeMarkupPreview } from "./CreativeMarkupPreview";

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";

export interface CreativeEditedImage {
  readonly dataUrl: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
}
export interface CreativeImageEditorProps { readonly onSave?: (image: CreativeEditedImage) => void | Promise<void> }
interface EditingState {
  readonly original: CreativeRaster;
  readonly current: CreativeRaster;
  readonly operations: readonly CreativeEdit[];
  readonly cursor: number;
  readonly name: string;
}

/** 원본과 작은 명령 이력을 유지하고 픽셀 스냅숏은 원본·현재 두 장만 보관한다. */
export function CreativeImageEditor({ onSave }: CreativeImageEditorProps) {
  const bt = useBilingual("studio.creative.imageEditor"); const id = useId();
  const [editing, setEditing] = useState<EditingState | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  const [markup, setMarkup] = useState<CreativeMarkup | null>(null);
  const controlsLocked = busy || markup !== null;
  const [crop, setCrop] = useState({ x: 0, y: 0, width: 1, height: 1 });
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [adjustment, setAdjustment] = useState({ exposure: 0, contrast: 1, saturation: 1 });
  const [keyColor, setKeyColor] = useState("#ffffff"); const [tolerance, setTolerance] = useState(16); const [feather, setFeather] = useState(12);
  const canvas = useRef<HTMLCanvasElement>(null); const request = useRef(0); const saving = useRef(false);
  useEffect(() => () => { request.current += 1; }, []);

  const atLimit = (editing?.cursor ?? 0) >= CREATIVE_RASTER_HISTORY_LIMIT;
  const historyMessage = bt("편집은 24단계까지 보관해요. PNG로 저장한 뒤 다시 열어 계속할 수 있어요.", "Up to 24 edits are kept. Export a PNG and reopen it to continue.");
  const explainError = (cause: unknown) => {
    if (cause instanceof CreativeRasterError) {
      if (cause.code === "dimensions") return bt("가로·세로는 1~4096px, 전체는 4백만 픽셀 이하로 설정해 주세요.", "Use dimensions from 1 to 4096px and at most 4 megapixels.");
      if (cause.code === "crop") return bt("자르기 영역을 현재 이미지 안으로 맞춰 주세요.", "Keep the crop rectangle inside the current image.");
      if (cause.code === "history") return historyMessage;
      if (cause.code === "canvas") return bt("이 브라우저에서 이미지 작업 화면을 준비하지 못했어요.", "The browser could not prepare the image canvas.");
      if (cause.code === "operation") return bt("편집 설정값이 허용 범위를 벗어났어요.", "The editing settings are outside the allowed range.");
      return bt("이미지 형식이나 픽셀 데이터를 읽지 못했어요. 다른 PNG·JPEG·WebP로 다시 시도해 주세요.", "The image could not be read. Try another PNG, JPEG or WebP.");
    }
    return cause instanceof Error ? cause.message : bt("이미지를 처리하지 못했어요.", "The image could not be processed.");
  };

  const displayed = editing ? showOriginal ? editing.original : editing.current : null;
  useEffect(() => {
    if (!canvas.current || !displayed) return;
    try { paintCreativeRaster(canvas.current, displayed); }
    catch { setError(bt("미리보기를 그리지 못했어요. 이미지를 다시 열어 주세요.", "The preview could not be drawn. Reopen the image.")); }
  }, [displayed, bt]);

  const load = async (file: File) => {
    const token = ++request.current; setBusy(true); setError(""); setNotice("");
    try {
      const raster = await readCreativeRaster(file);
      if (token !== request.current) return;
      setMarkup(null);
      setEditing({ original: raster, current: raster, operations: [], cursor: 0, name: file.name });
      setCrop({ x: 0, y: 0, width: raster.width, height: raster.height }); setSize({ width: raster.width, height: raster.height });
      setAdjustment({ exposure: 0, contrast: 1, saturation: 1 }); setShowOriginal(false);
    } catch (cause) { if (token === request.current) setError(explainError(cause)); }
    finally { if (token === request.current) setBusy(false); }
  };
  const commit = (operation: CreativeEdit) => {
    if (!editing || busy) return;
    setError(""); setNotice("");
    try {
      if (editing.cursor >= CREATIVE_RASTER_HISTORY_LIMIT) throw new CreativeRasterError("history");
      const current = applyCreativeEdit(editing.current, operation);
      const operations = [...editing.operations.slice(0, editing.cursor), operation];
      setMarkup(null);
      setEditing({ ...editing, current, operations, cursor: operations.length }); setShowOriginal(false);
      setCrop({ x: 0, y: 0, width: current.width, height: current.height }); setSize({ width: current.width, height: current.height });
      if (operation.type === "adjust") setAdjustment({ exposure: 0, contrast: 1, saturation: 1 });
    } catch (cause) { setError(explainError(cause)); }
  };
  const moveHistory = (delta: number) => {
    if (!editing || busy) return;
    const cursor = editing.cursor + delta;
    if (cursor < 0 || cursor > editing.operations.length) return;
    try {
      const current = replayCreativeEdits(editing.original, editing.operations.slice(0, cursor));
      setEditing({ ...editing, current, cursor }); setShowOriginal(false); setError(""); setNotice("");
      setCrop({ x: 0, y: 0, width: current.width, height: current.height }); setSize({ width: current.width, height: current.height });
    } catch (cause) { setError(explainError(cause)); }
  };
  const output = (): CreativeEditedImage | null => {
    if (!editing || busy) return null;
    const name = (editing.name.replace(/\.[^.]+$/u, "").replace(/[/\\]/gu, "_").split("").filter((char) => char.charCodeAt(0) >= 32).join("").slice(0, 120) || "image") + "-edited.png";
    return { ...encodeCreativeRaster(editing.current), name };
  };
  const exportImage = () => {
    setError(""); setNotice("");
    try {
      const result = output(); if (!result) return;
      const anchor = document.createElement("a"); anchor.href = result.dataUrl; anchor.download = result.name; anchor.click();
      setNotice(bt("PNG 다운로드를 시작했어요.", "The PNG download has started."));
    } catch (cause) { setError(explainError(cause)); }
  };
  const save = async () => {
    if (!onSave || saving.current) return;
    const token = request.current;
    setError(""); setNotice("");
    let locked = false;
    try {
      const result = output(); if (!result) return;
      saving.current = true; locked = true; setBusy(true);
      await onSave(result);
      if (token === request.current) setNotice(bt("편집 결과를 보드에 저장했어요.", "The edited image was saved to the board."));
    } catch (cause) { if (token === request.current) setError(explainError(cause)); }
    finally { if (locked) { saving.current = false; if (token === request.current) setBusy(false); } }
  };

  return <section aria-label={bt("로컬 이미지 편집", "Local image editor")} aria-busy={busy} className="min-w-0 space-y-4 text-fg [word-break:keep-all]">
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h2 className="text-lg font-bold">{bt("이미지 다듬기", "Refine an image")}</h2><p className="mt-1 text-sm leading-6 text-fg-2">{bt("원본을 보존하고 이 기기에서 편집해요. PNG·JPEG·WebP, 12MB·4백만 픽셀까지.", "Edit on this device while preserving the original. PNG, JPEG or WebP, up to 12 MB and 4 megapixels.")}</p></div>
      <label className="min-w-0 max-w-full text-sm font-semibold" htmlFor={id + "-file"}><span className="mb-1 block">{bt("원본 이미지 열기", "Open source image")}</span><input id={id + "-file"} type="file" disabled={markup !== null} accept="image/png,image/jpeg,image/webp" className={FIELD + " max-w-full"} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void load(file); }} /></label>
    </div>
    {error ? <p role="alert" className="rounded-xl border border-line bg-card p-3 text-sm leading-6">{error}</p> : null}
    {busy ? <p role="status" className="text-sm">{bt("이미지를 확인하고 있어요…", "Checking the image…")}</p> : notice ? <p role="status" className="text-sm">{notice}</p> : null}
    {editing ? <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} disabled={controlsLocked || editing.cursor === 0} onClick={() => moveHistory(-1)}><Undo2 size={16} aria-hidden="true" />{bt("되돌리기", "Undo")}</button>
        <button type="button" className={BUTTON} disabled={controlsLocked || editing.cursor === editing.operations.length} onClick={() => moveHistory(1)}><Redo2 size={16} aria-hidden="true" />{bt("다시 실행", "Redo")}</button>
        <button type="button" className={BUTTON} disabled={controlsLocked} aria-pressed={showOriginal} onClick={() => setShowOriginal(!showOriginal)}>{showOriginal ? bt("편집 결과 보기", "Show edited image") : bt("원본 비교", "Compare original")}</button>
        <span className="text-sm tabular-nums text-fg-2">{displayed?.width}×{displayed?.height}px · {editing.cursor}/{CREATIVE_RASTER_HISTORY_LIMIT}</span>
      </div>
      {atLimit && <p className="text-sm text-fg-2">{historyMessage}</p>}
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <CreativeMarkupPreview size={editing.current} disabled={busy || showOriginal || atLimit} draft={markup} onChange={setMarkup} onApply={commit}>
          <canvas ref={canvas} role="img" aria-label={showOriginal ? bt("원본 이미지", "Original image") : bt("편집 결과 미리보기", "Edited image preview")} className="block h-auto max-h-[65dvh] max-w-full object-contain" />
        </CreativeMarkupPreview>
        <div className="min-w-0 space-y-3">
          <fieldset disabled={controlsLocked || atLimit} className="min-w-0 space-y-2 rounded-2xl border border-line p-3"><legend className="px-1 text-sm font-bold">{bt("회전·반전", "Rotate and flip")}</legend><div className="grid grid-cols-2 gap-2">
            <button type="button" className={BUTTON} onClick={() => commit({ type: "rotate", direction: "clockwise" })}><RotateCw size={16} aria-hidden="true" />{bt("90° 회전", "Rotate 90°")}</button>
            <button type="button" className={BUTTON} onClick={() => commit({ type: "rotate", direction: "counterclockwise" })}>{bt("−90° 회전", "Rotate −90°")}</button>
            <button type="button" className={BUTTON} onClick={() => commit({ type: "flip", axis: "horizontal" })}>{bt("좌우 반전", "Flip horizontal")}</button>
            <button type="button" className={BUTTON} onClick={() => commit({ type: "flip", axis: "vertical" })}>{bt("상하 반전", "Flip vertical")}</button>
          </div></fieldset>
          <fieldset disabled={controlsLocked || atLimit} className="min-w-0 space-y-2 rounded-2xl border border-line p-3"><legend className="px-1 text-sm font-bold">{bt("자르기", "Crop")}</legend><div className="grid grid-cols-2 gap-2">
            {([["x", bt("왼쪽 위치", "Left position")], ["y", bt("위쪽 위치", "Top position")], ["width", bt("자르기 너비", "Crop width")], ["height", bt("자르기 높이", "Crop height")]] as const).map(([key, label]) => <label className="min-w-0 text-xs" key={key}><span className="mb-1 block">{label}</span><input type="number" min={key === "x" || key === "y" ? 0 : 1} max={4096} step={1} value={Number.isFinite(crop[key]) ? crop[key] : ""} className={FIELD} onChange={(event) => setCrop({ ...crop, [key]: event.target.valueAsNumber })} /></label>)}
          </div><button type="button" className={BUTTON + " w-full"} onClick={() => commit({ type: "crop", ...crop })}>{bt("선택 영역 자르기", "Apply crop")}</button></fieldset>
          <fieldset disabled={controlsLocked || atLimit} className="min-w-0 space-y-2 rounded-2xl border border-line p-3"><legend className="px-1 text-sm font-bold">{bt("크기 변경", "Resize")}</legend><div className="grid grid-cols-2 gap-2">
            {([["width", bt("출력 너비", "Output width")], ["height", bt("출력 높이", "Output height")]] as const).map(([key, label]) => <label className="min-w-0 text-xs" key={key}><span className="mb-1 block">{label}</span><input type="number" min={1} max={4096} step={1} value={Number.isFinite(size[key]) ? size[key] : ""} className={FIELD} onChange={(event) => setSize({ ...size, [key]: event.target.valueAsNumber })} /></label>)}
          </div><button type="button" className={BUTTON + " w-full"} onClick={() => commit({ type: "resize", ...size })}>{bt("크기 적용", "Apply size")}</button><p className="text-xs leading-5 text-fg-2">{bt("보간 확대는 원본에 없는 세부를 만들지 않아요.", "Interpolated enlargement does not create new detail.")}</p></fieldset>
        </div>
      </div>
      <div className="grid min-w-0 gap-3 md:grid-cols-2">
        <fieldset disabled={controlsLocked || atLimit} className="min-w-0 space-y-3 rounded-2xl border border-line p-3"><legend className="px-1 text-sm font-bold">{bt("밝기·색상", "Light and color")}</legend>
          {([{ key: "exposure", label: bt("노출", "Exposure"), min: -3, max: 3 }, { key: "contrast", label: bt("대비", "Contrast"), min: 0, max: 2 }, { key: "saturation", label: bt("채도", "Saturation"), min: 0, max: 2 }] as const).map(({ key, label, min, max }) => <label key={key} className="block min-w-0 text-sm"><span>{label} <output className="tabular-nums">{adjustment[key].toFixed(1)}</output></span><input type="range" min={min} max={max} step={0.1} value={adjustment[key]} className="block min-h-11 w-full accent-accent" onChange={(event) => setAdjustment({ ...adjustment, [key]: event.target.valueAsNumber })} /></label>)}
          <button type="button" className={BUTTON} onClick={() => commit({ type: "adjust", ...adjustment })}>{bt("색 보정 적용", "Apply color adjustment")}</button>
        </fieldset>
        <fieldset disabled={controlsLocked || atLimit} className="min-w-0 space-y-3 rounded-2xl border border-line p-3"><legend className="px-1 text-sm font-bold">{bt("단색 투명화", "Color key transparency")}</legend>
          <p className="text-sm leading-6 text-fg-2">{bt("선택한 색과 가까운 픽셀을 투명하게 해요. 인물·배경을 자동 구분하는 기능은 아니에요.", "Make pixels near the selected color transparent. This does not automatically separate subjects from backgrounds.")}</p>
          <label className="flex min-h-11 items-center gap-3 text-sm"><span>{bt("지울 색", "Color to remove")}</span><input type="color" value={keyColor} className="h-11 w-16 rounded border border-line" onChange={(event) => setKeyColor(event.target.value)} /></label>
          <label className="block text-sm">{bt("색상 허용 차이", "Color tolerance")} <output>{tolerance}</output><input type="range" min={0} max={255} value={tolerance} className="block min-h-11 w-full accent-accent" onChange={(event) => setTolerance(event.target.valueAsNumber)} /></label>
          <label className="block text-sm">{bt("경계 부드럽게", "Edge feather")} <output>{feather}</output><input type="range" min={0} max={128} value={feather} className="block min-h-11 w-full accent-accent" onChange={(event) => setFeather(event.target.valueAsNumber)} /></label>
          <button type="button" className={BUTTON} onClick={() => commit({ type: "remove-color", color: [Number.parseInt(keyColor.slice(1, 3), 16), Number.parseInt(keyColor.slice(3, 5), 16), Number.parseInt(keyColor.slice(5, 7), 16)], tolerance, feather })}>{bt("단색 투명화 적용", "Apply color transparency")}</button>
        </fieldset>
      </div>
      <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={controlsLocked} onClick={exportImage}><Download size={16} aria-hidden="true" />{bt("PNG 다운로드", "Download PNG")}</button>{onSave ? <button type="button" className={BUTTON} disabled={controlsLocked} onClick={() => void save()}>{bt("보드에 추가", "Add to board")}</button> : null}</div>
    </> : <div className="grid min-h-64 place-content-center justify-items-center gap-3 rounded-2xl border border-dashed border-line bg-card p-6 text-center"><ImagePlus size={36} aria-hidden="true" className="text-accent" /><p className="max-w-md text-sm leading-6 text-fg-2">{bt("이미지를 열면 자르기·회전·색 보정과 원본 비교를 시작할 수 있어요.", "Open an image to crop, rotate, adjust color and compare the original.")}</p></div>}
  </section>;
}

