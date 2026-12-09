import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { hasActiveImageFilters } from "../render/studio-konva-filter-fields";
import { StudioDocumentRuntimeContext } from "../studio-router/studio-document-runtime-context";
import { StudioNormalLightingControls } from "./StudioNormalLightingControls";
import { DEFAULT_NORMAL_LIGHTING, sampleNormalLightingRaster, validateNormalLightingRaster } from "./studio-normal-lighting";
import { isStudioNormalLightingDocument } from "./studio-normal-lighting-document";
import { encodeNormalLightingImage, loadNormalLightingFile, loadNormalLightingImage, renderNormalLighting } from "./studio-normal-lighting-runtime";
import { getStudioShadingAssistRequestSnapshot, subscribeStudioShadingAssistRequest, takeStudioShadingAssistRequest } from "./studio-shading-assist-open-request";
import { useStudioNormalLightingHistory } from "./useStudioNormalLightingHistory";
import "./studio-normal-lighting-i18n";
import "./studio-depth-normal-map-i18n";
import { StudioNormalMapTransferContext } from "./studio-normal-map-transfer-context";

import type { El } from "../studio-element-model";
import type { StudioImageDataLike } from "../studio-filters";
import type { NormalLightingSettings } from "./studio-normal-lighting";
import type { StudioShadingCommitOutcome, StudioShadingCommitRequest } from "./studio-shading-layer-commit-plan";
import type { StudioShadingLayerContext } from "./studio-shading-lineart-reference";

import { useT } from "@/shared/lib/i18n";

interface Props {
  selected: Extract<El, { type: "image" }>;
  readableImageSrc?: string | null;
  destructiveEditDisabledReason?: string | null;
  shadingLayers?: StudioShadingLayerContext;
  onCommitShading: (request: StudioShadingCommitRequest) => StudioShadingCommitOutcome;
}
const button = "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const select = "min-h-11 w-full min-w-0 rounded border border-line bg-field px-2 text-xs text-fg";
function errorCode(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  return ["normal-file", "normal-size", "normal-empty", "normal-vector", "invalid-image", "render-budget", "worker", "changed", "references"].includes(code) ? code : "failed";
}
export function StudioNormalLightingPanel({ selected, readableImageSrc, destructiveEditDisabledReason, shadingLayers, onCommitShading }: Props) {
  const t = useT();
  const saved = isStudioNormalLightingDocument(selected.normalLighting) ? selected.normalLighting : null;
  const sourceReference = saved ? shadingLayers?.elements.find((element) => element.id === saved.sourceLayerId && element.type === "image") : undefined;
  const normalReference = saved?.normalLayerId ? shadingLayers?.elements.find((element) => element.id === saved.normalLayerId && element.type === "image") : undefined;
  const sourceSrc = sourceReference?.type === "image" ? sourceReference.src : selected.src;
  const normalSrc = normalReference?.type === "image" ? normalReference.src : null;
  const documentRuntime = useContext(StudioDocumentRuntimeContext);
  const transfer = useContext(StudioNormalMapTransferContext);
  const commit = useRef(onCommitShading);
  commit.current = onCommitShading;
  const documentKey = documentRuntime?.documentKey ?? null;
  const instanceId = documentRuntime?.instanceId ?? null;
  const lightingHistory = useStudioNormalLightingHistory([
    documentKey, instanceId, shadingLayers?.pageId ?? null, String(shadingLayers?.masterEditMode ?? false), selected.id, selected.src, sourceSrc, normalSrc,
    saved?.sourceLayerId ?? null, saved?.normalLayerId ?? null, JSON.stringify(saved?.settings ?? DEFAULT_NORMAL_LIGHTING),
  ], saved?.settings ?? DEFAULT_NORMAL_LIGHTING);
  const { settings, generation } = lightingHistory;
  const [source, setSource] = useState<StudioImageDataLike | null>(null);
  const [normal, setNormal] = useState<{ image: StudioImageDataLike; src: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ before: string; after: string } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const alive = useRef(true);
  const uploadJob = useRef<AbortController | null>(null);
  const applyJob = useRef<AbortController | null>(null);
  const current = useRef({ id: selected.id, src: selected.src, sourceSrc, normalSrc, documentKey, instanceId, generation });
  current.current = { id: selected.id, src: selected.src, sourceSrc, normalSrc, documentKey, instanceId, generation };
  function setSettings(next: NormalLightingSettings) {
    lightingHistory.change(next); setStatus(null); setError(null);
  }
  function moveSettings(direction: "undo" | "redo") {
    if (!source || busy || uploading) return;
    lightingHistory[direction](); setStatus(null); setError(null);
  }
  const pending = useSyncExternalStore(subscribeStudioShadingAssistRequest, getStudioShadingAssistRequestSnapshot, () => null);
  useEffect(() => {
    if (pending?.geometry !== "normal-map") return;
    takeStudioShadingAssistRequest();
    heading.current?.focus();
  }, [pending]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; uploadJob.current?.abort(); applyJob.current?.abort(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    uploadJob.current?.abort(); applyJob.current?.abort();
    setSource(null); setNormal(null); setLoading(true); setUploading(false); setBusy(false);
    setPreview(null); setPreviewBusy(false); setError(null); setStatus(null);
    const invalidReferences = selected.normalLighting !== undefined && (!saved || sourceReference?.type !== "image"
      || sourceReference.normalLightingAttachment?.ownerId !== selected.id || sourceReference.normalLightingAttachment.role !== "source"
      || (saved.normalLayerId !== null && (normalReference?.type !== "image"
        || normalReference.normalLightingAttachment?.ownerId !== selected.id || normalReference.normalLightingAttachment.role !== "normal")));
    if (invalidReferences || selected.normalLightingAttachment) {
      setLoading(false); setError("references");
      return () => controller.abort();
    }
    const readable = sourceSrc === selected.src ? readableImageSrc || sourceSrc : sourceSrc;
    void Promise.all([loadNormalLightingImage(readable, controller.signal), normalSrc ? loadNormalLightingImage(normalSrc, controller.signal) : null])
      .then(([pixels, map]) => {
        if (controller.signal.aborted || current.current.generation !== generation) return;
        if (map && (map.width !== pixels.width || map.height !== pixels.height)) throw new Error("normal-size");
        setSource(pixels); setNormal(map && normalSrc ? { image: map, src: normalSrc } : null);
      }).catch((cause: unknown) => { if (!controller.signal.aborted && current.current.generation === generation) setError(errorCode(cause)); })
      .finally(() => { if (!controller.signal.aborted && current.current.generation === generation) setLoading(false); });
    return () => { controller.abort(); uploadJob.current?.abort(); applyJob.current?.abort(); };
  }, [selected.id, selected.src, selected.normalLighting, selected.normalLightingAttachment, sourceSrc, normalSrc, readableImageSrc, retry, saved, sourceReference, normalReference, generation, documentKey, instanceId]);
  useEffect(() => {
    const pendingMap = transfer?.pending;
    if (!transfer || !pendingMap || !source || loading || busy || uploading) return;
    transfer.consume(pendingMap.id);
    if (pendingMap.generation !== transfer.generation) return;
    setStatus(null);
    try {
      validateNormalLightingRaster(pendingMap.map.image);
      if (pendingMap.map.image.width !== source.width || pendingMap.map.image.height !== source.height) throw new Error("normal-size");
      uploadJob.current?.abort();
      setNormal(pendingMap.map);
      lightingHistory.change({ ...settings, convention: pendingMap.map.convention });
      setError(null); setStatus("received");
      heading.current?.focus();
    } catch (cause) { setError(errorCode(cause)); }
  }, [transfer, source, loading, busy, uploading, lightingHistory, settings]);
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    setPreviewBusy(true);
    const timer = setTimeout(() => {
      const sampled = sampleNormalLightingRaster(source);
      const sampledNormal = normal ? sampleNormalLightingRaster(normal.image) : null;
      void renderNormalLighting(sampled, sampledNormal, settings, controller.signal).then((result) => {
        if (!controller.signal.aborted && current.current.generation === generation) {
          setPreview({ before: encodeNormalLightingImage(sampled), after: encodeNormalLightingImage(result.baked) });
        }
      }).catch((cause: unknown) => { if (!controller.signal.aborted && current.current.generation === generation) { setPreview(null); setError(errorCode(cause)); } })
        .finally(() => { if (!controller.signal.aborted && current.current.generation === generation) setPreviewBusy(false); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [source, normal, settings, retry, generation]);
  async function upload(file: File) {
    if (!source) return;
    transfer?.invalidate();
    uploadJob.current?.abort();
    const controller = new AbortController();
    uploadJob.current = controller;
    setUploading(true); setError(null); setStatus(null);
    try {
      const loaded = await loadNormalLightingFile(file, source, controller.signal);
      if (!controller.signal.aborted && alive.current && uploadJob.current === controller && current.current.generation === generation) setNormal(loaded);
    } catch (cause) { if (!controller.signal.aborted && alive.current && uploadJob.current === controller && current.current.generation === generation) setError(errorCode(cause)); }
    finally { if (!controller.signal.aborted && alive.current && uploadJob.current === controller && current.current.generation === generation) setUploading(false); }
  }
  const opaque = useMemo(() => source !== null && source.data.every((value, index) => index % 4 !== 3 || value === 0 || value === 255), [source]);
  const canSplit = opaque && !hasActiveImageFilters(selected) && (selected.opacity ?? 1) === 1 && !(selected.maskSrc && selected.maskEnabled !== false)
    && (!selected.blendMode || selected.blendMode === "source-over");
  async function apply(kind: "bake" | "layers") {
    if (!source || busy || uploading || (kind === "bake" && destructiveEditDisabledReason) || (kind === "layers" && !canSplit)) return;
    const snapshot = current.current;
    const controller = new AbortController(); applyJob.current = controller;
    setBusy(true); setError(null); setStatus(null);
    try {
      const result = await renderNormalLighting(source, normal?.image ?? null, settings, controller.signal);
      if (controller.signal.aborted || !alive.current || current.current.generation !== generation) return;
      const latest = current.current;
      if (snapshot.generation !== latest.generation || snapshot.documentKey !== latest.documentKey || snapshot.instanceId !== latest.instanceId
        || snapshot.id !== latest.id || snapshot.src !== latest.src || snapshot.sourceSrc !== latest.sourceSrc || snapshot.normalSrc !== latest.normalSrc) throw new Error("changed");
      if (kind === "layers" && !result.canSplit) throw new Error("changed");
      const normalLighting = {
        settings, normalSrc: normal?.src ?? null, sourceSrc,
        expectedSource: sourceReference?.type === "image" ? { id: sourceReference.id, src: sourceReference.src } : null,
        expectedNormal: normalReference?.type === "image" ? { id: normalReference.id, src: normalReference.src } : null,
      };
      const base = { targetId: snapshot.id, expectedSrc: snapshot.src, normalLighting };
      const request: StudioShadingCommitRequest = kind === "bake"
        ? { ...base, kind, bakedSrc: encodeNormalLightingImage(result.baked), backupName: t("studio.normalLighting.backup", "조명 적용 전 원본") }
        : { ...base, kind, shadow: { dataUrl: encodeNormalLightingImage(result.shadow), blendMode: "multiply", name: t("studio.normalLighting.shadowName", "노멀맵 조명 · 그림자") },
          light: { dataUrl: encodeNormalLightingImage(result.light), name: t("studio.normalLighting.lightName", "노멀맵 조명 · 빛") } };
      const outcome = commit.current(request);
      if (!outcome.ok) { setError(outcome.reason === "changed" ? "changed" : "refused"); return; }
      setStatus("saved");
    } catch (cause) { if (!controller.signal.aborted && alive.current && current.current.generation === generation) setError(errorCode(cause)); }
    finally { if (!controller.signal.aborted && alive.current && current.current.generation === generation) setBusy(false); }
  }
  return <div data-studio-normal-lighting="true" className="min-w-0 space-y-3 [word-break:keep-all]">
    <h3 ref={heading} tabIndex={-1} className="text-sm font-semibold text-fg outline-none">{t("studio.normalLighting.title", "노멀맵 · 다중 광원")}</h3>
    <p className="text-xs leading-relaxed text-fg-3">{t("studio.normalLighting.intro", "그림과 같은 픽셀 크기의 RGB 노멀맵으로 표면 방향을 읽어요. 회색 깊이맵과는 달라요. 노멀맵이 없으면 평면에 조명을 비춰요.")}</p>
    {saved ? <p className="text-xs text-fg-3">{t("studio.normalLighting.restored", "저장한 조명 설정과 편집 원본을 불러왔어요. 재적용하면 이전 조명 출력을 교체해요.")}</p> : null}
    {loading ? <p role="status" className="text-xs">{t("studio.normalLighting.loading", "원본과 노멀맵을 읽는 중…")}</p> : null}
    <fieldset disabled={!source || busy || uploading} className="min-w-0 space-y-3 disabled:opacity-70">
      <legend className="sr-only">{t("studio.normalLighting.settings", "노멀맵 조명 설정")}</legend>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={button + " min-w-11"} disabled={!lightingHistory.canUndo} onClick={() => moveSettings("undo")}>
          {t("studio.normalLighting.undoSettings", "조명 설정 실행 취소")}
        </button>
        <button type="button" className={button + " min-w-11"} disabled={!lightingHistory.canRedo} onClick={() => moveSettings("redo")}>
          {t("studio.normalLighting.redoSettings", "조명 설정 다시 실행")}
        </button>
      </div>
      <p className="text-xs leading-relaxed text-fg-3">{t("studio.normalLighting.historyHint", "적용 전 설정은 최대 50단계까지 되돌려요. 적용한 결과는 문서 실행 취소로 되돌려요.")}</p>
      <label className="grid min-w-0 gap-1 text-xs">{t("studio.normalLighting.file", "RGB 노멀맵 불러오기")}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="min-h-11 min-w-0 w-full text-xs"
          onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file); }} />
      </label>
      <p className="text-xs text-fg-3">{t("studio.normalLighting.limit", "PNG 권장 · 20MB · 최대 4,194,304픽셀. 크기를 자동으로 바꾸지 않아요.")}</p>
      {normal ? <button type="button" className={button} onClick={() => { transfer?.invalidate(); setNormal(null); setStatus(null); setError(null); }}>{t("studio.normalLighting.clearMap", "노멀맵 해제 · 평면 사용")}</button> : null}
      <label className="grid gap-1 text-xs">{t("studio.normalLighting.convention", "노멀맵 Y 방향")}
        <select className={select} value={settings.convention} onChange={(event) => {
          const convention = event.currentTarget.value; if (convention === "opengl" || convention === "directx") setSettings({ ...settings, convention });
        }}><option value="opengl">{t("studio.normalLighting.opengl", "OpenGL · Y 위")}</option><option value="directx">{t("studio.normalLighting.directx", "DirectX · Y 아래")}</option></select>
      </label>
      <StudioNormalLightingControls settings={settings} onChange={setSettings} />
      <button type="button" className={button} onClick={() => setSettings(DEFAULT_NORMAL_LIGHTING)}>{t("studio.normalLighting.reset", "광원 기본값으로")}</button>
    </fieldset>
    {uploading ? <p role="status" className="text-xs">{t("studio.normalLighting.uploading", "노멀맵을 확인하는 중…")}</p> : null}
    {preview ? <figure className="space-y-2">
      <img className="h-auto max-h-72 w-full rounded border border-line object-contain" src={showOriginal ? preview.before : preview.after}
        alt={t("studio.normalLighting.preview", "노멀맵 조명 미리보기")} />
      <figcaption className="text-xs text-fg-3">{t("studio.normalLighting.previewHint", "미리보기는 원본 픽셀 기준이에요. 적용한 레이어 필터·마스크는 캔버스에서 확인해 주세요.")}</figcaption>
      <button type="button" className={button} aria-pressed={showOriginal} onClick={() => setShowOriginal((value) => !value)}>
        {t("studio.normalLighting.compare", "원본 비교")}
      </button>
    </figure> : null}
    {previewBusy ? <p role="status" className="text-xs">{t("studio.normalLighting.previewBusy", "조명 미리보기 계산 중…")}</p> : null}
    {error ? <div role="alert" className="space-y-2 text-xs text-bad"><p>{t("studio.normalLighting.error." + error, "조명을 적용하지 못했어요. 원본과 설정을 확인해 주세요.")}</p>
      <button type="button" className={button} onClick={() => setRetry((value) => value + 1)}>{t("studio.normalLighting.retry", "다시 읽기")}</button>
    </div> : null}
    {status ? <p role="status" className="text-xs text-fg">{status === "received" ? t("studio.depthNormal.received", "읽은 형태의 RGB 노멀맵을 받았어요. OpenGL · Y 위로 조명을 미리 보고 있어요.") : t("studio.normalLighting.saved", "조명과 설정을 문서에 저장했어요. 되돌리기 한 번으로 복원할 수 있어요.")}</p> : null}
    {!canSplit && source ? <p className="text-xs text-fg-3">{t("studio.normalLighting.splitUnavailable", "반투명·마스크·혼합 효과가 있는 그림은 원본 보존 합성을 사용해요. 분리 레이어는 알파가 달라질 수 있어요.")}</p> : null}
    {destructiveEditDisabledReason ? <p className="text-xs text-fg-3">{destructiveEditDisabledReason}</p> : null}
    <div className="grid gap-2">
      <button type="button" className={button} disabled={!source || busy || uploading || Boolean(destructiveEditDisabledReason)} onClick={() => void apply("bake")}>
        {busy ? t("studio.normalLighting.applying", "조명 적용 중…") : t("studio.normalLighting.bake", "원본 보존 합성")}
      </button>
      <button type="button" className={button} disabled={!source || busy || uploading || !canSplit} onClick={() => void apply("layers")}>
        {t("studio.normalLighting.layers", "그림자 · 빛 레이어로 적용")}
      </button>
      {busy ? <button type="button" className={button} onClick={() => { applyJob.current?.abort(); setBusy(false); }}>{t("studio.normalLighting.cancel", "취소")}</button> : null}
    </div>
    <p className="text-xs text-fg-3">{t("studio.normalLighting.saveHint", "적용하면 노멀맵·원본 참조·광원 설정이 문서에 함께 저장돼요. 계산은 이 기기에서 실행해요.")}</p>
  </div>;
}
