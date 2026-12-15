import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { STUDIO_PHOTO_DEVELOP_PRESETS, resolveStudioPhotoDevelopPreset } from "./workspace/photo-develop";
import { STUDIO_Z_CLASS } from "./workspace/z-index";
import { useStudioModalSheet } from "./workspace/useStudioModalSheet";
import type { SceneRasterAlgorithm, StudioLineExtractMaterial, StudioLineExtractPreview } from "./lt-convert/studio-manuscript-line-extract";

import { useT } from "@/shared/lib/i18n";
import { studioWorkspaceDocumentIdentity } from "./project/workspace-route";
import { uid } from "./workspace/studio-id";
import type { StudioInspectorAsideModel } from "./useStudioInspectorAsideModel";
import { buildManuscriptLineLayerInsertion, resolveManuscriptLineMaterial } from "./lt-convert/studio-manuscript-line-target";
import "./lt-convert/studio-manuscript-line-labels";
import "./lt-convert/studio-lt-convert-i18n";

interface StudioLineExtractProps {
  readonly src: string;
  readonly material: StudioLineExtractMaterial;
  readonly onResult: (dataUrl: string) => boolean | void;
}

export function StudioManuscriptLineExtractLauncher(props: StudioLineExtractProps) {
  const [open, setOpen] = useState(false);
  const t = useT();
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="min-h-11 rounded-lg border border-line bg-panel px-3 text-sm font-medium text-fg">
      {t("studio.lineExtract.title", "선화 추출")}
    </button>
    {open && <StudioManuscriptLineExtractDialog {...props} key={props.src} onClose={() => setOpen(false)} />}
  </>;
}

function StudioManuscriptLineExtractDialog({ src, material, onResult, onClose }: StudioLineExtractProps & { onClose: () => void }) {
  const t = useT();
  const titleId = useId();
  const rootRef = useRef<HTMLElement>(document.body);
  const dialogRef = useRef<HTMLElement>(null);
  const active = useRef<AbortController | null>(null);
  const [sensitivity, setSensitivity] = useState(material.kind === "bg3d-lt" ? material.output.line.strength : 0.5);
  const [widthPx, setWidthPx] = useState(material.kind === "bg3d-lt" ? material.output.line.widthPx : 2);
  const [algorithm, setAlgorithm] = useState<SceneRasterAlgorithm>("sobel");
  const [developId, setDevelopId] = useState("none");
  const [preview, setPreview] = useState<StudioLineExtractPreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const photo = material.kind === "colorize-photo";
  const materialLabel = photo ? t("studio.lineExtract.photo", "사진") : material.kind === "bg3d-lt" ? t("studio.lineExtract.bg", "3D 배경 캡처") : t("studio.lineExtract.scene", "3D 장면 캡처");
  const develop = resolveStudioPhotoDevelopPreset(developId);
  useStudioModalSheet({ activeKey: titleId, dialogRef, rootRef, onDismiss: onClose });
  useEffect(() => () => active.current?.abort(), []);

  function changeSettings(update: () => void) {
    setError("");
    setPreview(null);
    update();
  }

  async function run() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      const { previewStudioManuscriptLines } = await import("./lt-convert/studio-manuscript-line-extract");
      const result = await previewStudioManuscriptLines({ src, material, sensitivity, widthPx, algorithm, develop, signal: controller.signal });
      if (!controller.signal.aborted) setPreview(result);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : r3c07StatusText("studio.panelStatus.r3c07.onnxLineExtract.extractFailed", "선 추출에 실패했어요."));
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  const button = "min-h-11 rounded-lg border border-line bg-card px-3 text-sm text-fg disabled:opacity-50";
  return createPortal(<div className={`fixed inset-0 flex items-center justify-center bg-scrim/55 p-3 ${STUDIO_Z_CLASS.modal}`}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-studio-shortcut-boundary="true" data-studio-onnx-line-extract-panel="true"
      className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-line bg-panel p-4 text-fg">
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-base font-bold">{t("studio.lineExtract.title", "선화 추출")} · {materialLabel}</h2>
        <button type="button" onClick={onClose} className={button}>{t("studio.ltConvert.close", "닫기")}</button>
      </div>
      <fieldset disabled={busy} className="space-y-3 text-sm">
        {photo && <label className="flex items-center justify-between gap-2">
          {t("studio.lineExtract.develop", "전처리 (사진 현상)")}
          <select value={developId} title={develop.tip} onChange={(e) => changeSettings(() => setDevelopId(e.target.value))}>
            {STUDIO_PHOTO_DEVELOP_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{t("studio.lineExtract.preset." + preset.id, preset.label)}</option>)}
          </select>
        </label>}
        {material.kind === "scene-3d" && <label className="flex items-center justify-between gap-2">
          {t("studio.lineExtract.algorithm", "윤곽 검출 방식")}
          <select value={algorithm} onChange={(e) => {
            const next = e.target.value;
            if (next === "sobel" || next === "canny" || next === "dog") changeSettings(() => setAlgorithm(next));
          }}><option value="sobel">Sobel</option><option value="canny">Canny</option><option value="dog">DoG</option></select>
        </label>}
        {!photo && <label className="flex items-center justify-between gap-2">
          {t("studio.lineExtract.width", "선 굵기")} <input type="range" min="1" max="8" step="1" value={widthPx}
            onChange={(e) => changeSettings(() => setWidthPx(Number(e.target.value)))} /> <output>{widthPx}px</output>
        </label>}
        <label className="flex items-center justify-between gap-2">
          {material.kind === "bg3d-lt" ? t("studio.lineExtract.strength", "선 강도") : t("studio.lineExtract.sensitivity", "선 민감도")}
          <input type="range" min="0" max="1" step="0.05" value={sensitivity}
            onChange={(e) => changeSettings(() => setSensitivity(Number(e.target.value)))} /> <output>{sensitivity.toFixed(2)}</output>
        </label>
      </fieldset>
      {preview && <div className="flex gap-2">
        {preview.original && <figure className="min-w-0 flex-1"><img src={preview.original} alt={t("studio.lineExtract.original", "원본 사진에서 추출한 선화")} className="max-h-52 w-full object-contain" /><figcaption>{t("studio.ltConvert.tabOriginal", "원본")}</figcaption></figure>}
        <figure className="min-w-0 flex-1 rounded bg-card"><img src={preview.dataUrl} alt={t("studio.lineExtract.result", "적용할 선화")} className="max-h-52 w-full object-contain" /></figure>
      </div>}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void run()} disabled={busy} className={button}>
          {busy ? t("studio.lineExtract.busy", "선 추출 중…") : t("studio.ltConvert.preview", "미리보기")}
        </button>
        <button type="button" disabled={!preview || busy} className={button} onClick={() => {
          if (!preview) return;
          if (onResult(preview.dataUrl) !== false) onClose();
          else setError(t("studio.lineExtract.applyFailed", "원고에 적용하지 못했어요. 선택한 레이어를 확인해 주세요."));
        }}>{photo ? t("studio.lineExtract.apply", "사진에 적용") : t("studio.lineExtract.add", "선화 레이어 추가")}</button>
      </div>
    </section>
  </div>, document.body);
}

export function StudioOnnxLineExtractPanel({ model }: { model: StudioInspectorAsideModel }) {
  const { selected, selectedReadableImageSource: src, elements, commit, patchEl, setSelectedId } = model;
  if (selected?.type !== "image" || !src || selected.locked) return null;
  const material = resolveManuscriptLineMaterial(selected, elements);
  if (material.kind === "colorize-photo" && model.selectedWorkAssetDestructiveEditReason) return null;
  const target = JSON.stringify([
    model.studioRoute && studioWorkspaceDocumentIdentity(model.studioRoute), model.masterEditMode,
    model.currentPageId, selected.id, material.kind, material.kind === "bg3d-lt" && material.output.line,
  ]);
  return <StudioManuscriptLineExtractLauncher key={target} src={src} material={material} onResult={(dataUrl) => {
    if (material.kind === "colorize-photo") return patchEl(selected.id, { src: dataUrl });
    const id = uid();
    const next = buildManuscriptLineLayerInsertion(selected, elements, id, dataUrl);
    if (!next || !commit(next)) return false;
    setSelectedId(id);
    return true;
  }} />;
}
