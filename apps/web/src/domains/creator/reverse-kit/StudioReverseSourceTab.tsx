import { FolderPlus, Loader2, PersonStanding } from "lucide-react";
import { useCallback, useId, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";

import type { StudioSlimSamContour } from "../onnx-slimsam/studio-onnx-slimsam";
import { PANEL_IMPORT_RIGHTS_STATEMENT_KO } from "../panel-detect/panel-import-rights";
import {
  extract3dPoseFromCutImage,
  toExtractedPoseMetadata,
  type Extract3dPoseFromCutDeps,
} from "./reverse-cut-pose-extractor";
import {
  SLIMSAM_MODEL_APPROX_MB,
  buildConfirmedPanelImportRightsForDataUrl,
  extractPropWithSlimSam,
  validateSourceDimensions,
  type ExtractPropDeps,
  type ExtractedPropResult,
  type ExtractedPropRole,
} from "./slimsam-prop-extractor";
import { StudioReversePropLift } from "./StudioReversePropLift";
import { StudioReversePropOutlines, type PropOutlineSelection } from "./StudioReversePropOutlines";
import { StudioReversePropTarget } from "./StudioReversePropTarget";
import { REF_POSE_LIMITATION_NOTICE_KO, stageRefPoseOverlay } from "./user-pose-preset-store";
import type { PlaceReverseProp } from "./reverse-prop-lift";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";

interface Props {
  readonly active: boolean;
  readonly propsOnly?: boolean;
  readonly selectionOnly?: boolean;
  readonly onPlaceProp?: PlaceReverseProp;
  readonly onSaveStamp?: (stamp: ExtractedPropResult) => Promise<void>;
  readonly initialSourceDataUrl?: string;
  readonly onOpenPoserHref?: (href: string) => void;
  readonly extractDeps?: ExtractPropDeps;
  readonly poseExtractDeps?: Extract3dPoseFromCutDeps;
}

const PROGRESS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  validating: "원본 형식과 권리 확인 상태를 점검하고 있어요…",
  "loading-model": `최초 1회 약 ${SLIMSAM_MODEL_APPROX_MB}MB 모델을 기기 안으로 내려받고 있어요(외부 전송 없음 · ₩0)…`,
  segmenting: "클릭한 위치의 물체 마스크를 계산하고 있어요…",
  cropping: "배경을 지우고 소품을 오리고 있어요…",
  done: "추출이 끝났어요. 저장하거나 포저 참고 이미지로 보내 보세요.",
});

const DEFAULT_SIZE = { width: 512, height: 512 };

export function StudioReverseSourceTab({
  active, propsOnly, selectionOnly, initialSourceDataUrl = "", extractDeps, poseExtractDeps, onSaveStamp, onOpenPoserHref, onPlaceProp,
}: Props) {
  const t = useBilingual("creator.reverseKit.source");
  const user = useApp((state) => state.userId);
  const authGeneration = useApp((state) => state.authGeneration);
  const ownsRequest = () => user === useApp.getState().userId && authGeneration === useApp.getState().authGeneration;
  const rightsId = useId();
  const sourceGenerationRef = useRef(0);
  const activeExtractionRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 소품 추출 상태
  const [sourceDataUrl, setSourceDataUrl] = useState(initialSourceDataUrl);
  const [sourceFileName, setSourceFileName] = useState("scene-source.png");
  const [sourceSize, setSourceSize] = useState<typeof DEFAULT_SIZE>(DEFAULT_SIZE);
  const [propName, setPropName] = useState("추출 소품");
  const [propRole, setPropRole] = useState<ExtractedPropRole>("serial-prop");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [extractBusy, setExtractBusy] = useState(false);
  const [poseExtractBusy, setPoseExtractBusy] = useState(false);
  const [extractStage, setExtractStage] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractedPropResult | null>(null);

  const [outlines, setOutlines] = useState<PropOutlineSelection | null>(null);
  const busy = extractBusy || poseExtractBusy;
  const readerRef = useRef<FileReader | null>(null);
  const interrupt = useCallback(() => {
    sourceGenerationRef.current += 1;
    activeExtractionRef.current?.abort();
    activeExtractionRef.current = null;
    readerRef.current?.abort();
    readerRef.current = null;
  }, []);
  const cancel = useCallback(() => {
    interrupt();
    setStatus(null);
    setErrorMsg(null);
    setExtractStage(null);
    setExtractBusy(false);
    setPoseExtractBusy(false);
  }, [interrupt]);
  const clearResult = useCallback(() => {
    cancel();
    setExtracted(null);
    setOutlines(null);
  }, [cancel]);
  const reset = useCallback((src: string) => {
    clearResult();
    setSourceSize(DEFAULT_SIZE);
    setSourceDataUrl(src);
    setSourceFileName("scene-source.png");
    setRightsConfirmed(false);
  }, [clearResult]);
  useLayoutEffect(() => {
    reset(initialSourceDataUrl);
    return interrupt;
  }, [initialSourceDataUrl, reset, interrupt]);
  useLayoutEffect(() => {
    if (!active) cancel();
  }, [active, cancel]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    reset("");
    const generation = sourceGenerationRef.current;
    if (file.size === 0 || file.size > 16 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/iu.test(file.type)) {
      setErrorMsg(t("16MB 이하의 PNG, JPEG, WebP를 골라 주세요.", "Choose a PNG, JPEG or WebP file up to 16 MB."));
      return;
    }
    setStatus("원본 그림을 불러오고 있어요.");
    const fail = () => {
      if (sourceGenerationRef.current !== generation) return;
      setStatus(null);
      setErrorMsg("원본 그림을 불러오지 못했어요.");
    };
    const reader = new FileReader();
    readerRef.current = reader;
    reader.onerror = fail;
    reader.onload = () => {
      if (sourceGenerationRef.current !== generation) return;
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result || typeof Image === "undefined") { fail(); return; }
      const img = new Image();
      img.onerror = fail;
      img.onload = () => {
        if (sourceGenerationRef.current !== generation) return;
        try {
          validateSourceDimensions(img.naturalWidth, img.naturalHeight);
        } catch (cause) {
          setStatus(null);
          setErrorMsg(cause instanceof Error ? cause.message : "그림의 크기를 확인해 주세요.");
          return;
        }
        setSourceDataUrl(result);
        setSourceFileName(file.name);
        setSourceSize({ width: img.naturalWidth, height: img.naturalHeight });
        setStatus("원본 그림을 불러왔어요. 권리 확인 후 추출할 물체를 클릭해 주세요.");
      };
      img.src = result;
    };
    reader.onloadend = () => { if (readerRef.current === reader) readerRef.current = null; };
    try {
      reader.readAsDataURL(file);
    } catch {
      fail();
    }
  }

  async function runExtraction(point: PropOutlineSelection["point"] | null, choice?: StudioSlimSamContour) {
    if (!sourceDataUrl || extractBusy || poseExtractBusy || activeExtractionRef.current) return;
    setErrorMsg(null);
    if (!rightsConfirmed) {
      setErrorMsg("직접 권리를 보유하거나 이용 허락을 받은 원고인지 먼저 체크해 주세요.");
      return;
    }
    if (!point) {
      setStatus("이미지 바깥 여백을 눌렀어요. 그림 안의 물체 위를 눌러 주세요.");
      return;
    }
    const generation = sourceGenerationRef.current;
    const controller = new AbortController();
    activeExtractionRef.current = controller;
    const isCurrent = () => ownsRequest() && sourceGenerationRef.current === generation && activeExtractionRef.current === controller;
    setExtractBusy(true);
    setExtractStage("validating");
    setStatus(null);
    let next: PropOutlineSelection | null = null;
    let deps = extractDeps;
    if (choice && outlines && extracted) {
      // 같은 원고에서 윤곽만 바꾸면 원본 크기의 마스크 하나만 복원한다.
      next = { ...outlines, selected: choice.index };
      deps = {
        ...extractDeps,
        segmentPoint: async () => ({
          ...sourceSize,
          mask: outlines.group.readMask(choice.index),
          score: choice.score,
          executionProvider: extracted.executionProvider,
        }),
      };
    } else {
      setExtracted(null);
      setOutlines(null);
    }
    try {
      const sourceRights = choice && extracted ? extracted.sourceRights : await buildConfirmedPanelImportRightsForDataUrl({
        confirmed: rightsConfirmed,
        dataUrl: sourceDataUrl,
        fileName: sourceFileName,
        width: sourceSize.width,
        height: sourceSize.height,
        note: "SlimSAM 온디바이스 역추출 자기 확인",
      });
      if (!isCurrent()) return;
      const result = await extractPropWithSlimSam(
        {
          sourceDataUrl,
          fileName: sourceFileName,
          name: propName,
          role: propRole,
          point,
          sourceRights,
          signal: controller.signal,
          onProgress: (stage) => { if (isCurrent()) setExtractStage(stage); },
          onContours: (group) => {
            const best = group.options[0];
            if (best && group.options.length > 1) next = { group, selected: best.index, point };
          },
        },
        deps,
      );
      if (!isCurrent()) return;
      setExtracted(result);
      setOutlines(next);
      setStatus(propsOnly ? t("윤곽을 확인하고 소품을 입체화해 보세요.", "Check the outline and turn your prop into a 3D model.") : PROGRESS_LABELS.done ?? null);
    } catch (cause) {
      if (isCurrent()) {
        setErrorMsg(cause instanceof Error ? cause.message : "소품을 추출하지 못했어요.");
        setExtractStage(null);
      }
    } finally {
      if (isCurrent()) {
        activeExtractionRef.current = null;
        setExtractBusy(false);
      }
    }
  }

  async function handleAutoExtract3dPoseToPoser(): Promise<void> {
    if (poseExtractBusy || extractBusy || activeExtractionRef.current || typeof window === "undefined") return;
    const targetDataUrl = extracted?.dataUrl ?? sourceDataUrl;
    if (!targetDataUrl) return;
    setErrorMsg(null);
    if (!extracted && !rightsConfirmed) {
      setErrorMsg("직접 권리를 보유하거나 이용 허락을 받은 원고인지 먼저 체크해 주세요.");
      return;
    }
    const generation = sourceGenerationRef.current;
    const controller = new AbortController();
    activeExtractionRef.current = controller;
    const isCurrent = () => ownsRequest() && sourceGenerationRef.current === generation && activeExtractionRef.current === controller;
    setPoseExtractBusy(true);
    setStatus("기기 안에서 MediaPipe로 3D 포즈·손·표정을 추출하고 있어요…");
    try {
      const sourceRights = extracted?.sourceRights ?? await buildConfirmedPanelImportRightsForDataUrl({
        confirmed: rightsConfirmed,
        dataUrl: targetDataUrl,
        fileName: sourceFileName,
        width: sourceSize.width,
        height: sourceSize.height,
        note: "온디바이스 3D 포즈 자동 추출 자기 확인",
      });
      if (!isCurrent()) return;
      const poseResult = await extract3dPoseFromCutImage(
        { sourceDataUrl: targetDataUrl, sourceRights, signal: controller.signal },
        poseExtractDeps,
      );
      if (!isCurrent()) return;
      const extractedPose = toExtractedPoseMetadata(poseResult);
      const staged = stageRefPoseOverlay({
        name: extracted?.name ?? (propName.trim() || "자동 추출 포즈"),
        pngDataUrl: targetDataUrl,
        width: extracted?.width ?? sourceSize.width,
        height: extracted?.height ?? sourceSize.height,
        contentHash: extracted?.contentHash ?? `sha256:${sourceRights.source.sha256}`,
        sourceRights,
        extractedPose,
      });
      setStatus(poseResult.reasonKo);
      if (onOpenPoserHref) onOpenPoserHref(staged.href);
      else window.location.assign(staged.href);
    } catch (cause) {
      if (isCurrent()) setErrorMsg(cause instanceof Error ? cause.message : "3D 포즈를 추출하지 못했어요.");
    } finally {
      if (isCurrent()) {
        activeExtractionRef.current = null;
        setPoseExtractBusy(false);
      }
    }
  }

  function handleSendToPoser(): void {
    if (!extracted || typeof window === "undefined") return;
    setErrorMsg(null);
    try {
      const staged = stageRefPoseOverlay({
        name: extracted.name,
        pngDataUrl: extracted.dataUrl,
        width: extracted.width,
        height: extracted.height,
        contentHash: extracted.contentHash,
        sourceRights: extracted.sourceRights,
      });
      setStatus("5분 동안 유효한 배경 참고 오버레이를 준비했어요.");
      if (onOpenPoserHref) onOpenPoserHref(staged.href);
      else window.location.assign(staged.href);
    } catch (cause) {
      setErrorMsg(cause instanceof Error ? cause.message : "포저 참고 오버레이를 만들지 못했어요.");
    }
  }

  if (!active) return null;
  const hasPng = /^data:image\/png;base64,/iu.test(sourceDataUrl);
  return (
    <div role={propsOnly ? "group" : "tabpanel"} aria-label={t("소품 추출", "Extract a prop")}
      className="min-w-0 space-y-3 text-xs leading-relaxed text-fg [word-break:keep-all]">
      <p className="rounded-lg border border-line bg-card px-2.5 py-2 text-fg-2">
        {t("그림에서 소품을 누르면 이 기기에서 배경을 지워요. AI를 처음 쓸 때만 약 " + SLIMSAM_MODEL_APPROX_MB + "MB 모델을 받아요.",
          "Tap a prop to remove its background on this device. The first AI selection downloads about " + SLIMSAM_MODEL_APPROX_MB + " MB.")}
      </p>
      {!propsOnly && (
          <p data-testid="poser-ref-limitation-notice" className="rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-2 text-xs leading-relaxed text-fg">
            {REF_POSE_LIMITATION_NOTICE_KO}
          </p>
      )}
      <div className={propsOnly ? "" : "grid gap-2 sm:grid-cols-2"}>
            <label className="block space-y-1">
              <span className="font-semibold text-fg-2">{t("소품 이름", "Prop name")}</span>
              <input type="text" maxLength={80} value={propName} onChange={(e) => setPropName(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
            </label>
        {!propsOnly && (
            <label className="block space-y-1">
              <span className="font-semibold text-fg-2">추출 역할</span>
              <select value={propRole} onChange={(e) => { clearResult(); setPropRole(e.target.value as ExtractedPropRole); }}
                className="min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none">
                <option value="serial-prop">소품 스탬프</option>
                <option value="pose-ref">포저 참고 이미지</option>
              </select>
            </label>
        )}
          </div>
      {!(propsOnly && selectionOnly && initialSourceDataUrl) && (
        <label className="block space-y-1">
          <span className="font-semibold text-fg-2">{t("원고 또는 투명 PNG 선택", "Select a panel or a transparent PNG")}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" data-testid="reverse-kit-source-file-input" onChange={(e) => void handleFileChange(e)}
            className="min-h-11 min-w-0 max-w-full w-full rounded-lg border border-line bg-card px-2 py-2 text-xs text-fg-2" />
        </label>
      )}
          <label htmlFor={rightsId} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs font-medium text-fg">
            <input id={rightsId} type="checkbox" checked={rightsConfirmed} onChange={(e) => { if (!e.target.checked) clearResult(); setRightsConfirmed(e.target.checked); }}
              className="h-4 w-4 shrink-0 accent-accent" />
            <span>{t(PANEL_IMPORT_RIGHTS_STATEMENT_KO, "I own this artwork or have permission to use it.")}</span>
          </label>
          {sourceDataUrl ? (
            <>
          <StudioReversePropTarget dataUrl={sourceDataUrl} size={sourceSize} disabled={busy}
            onLoad={setSourceSize} onPick={(point) => void runExtraction(point)}
            progress={extractBusy ? PROGRESS_LABELS[extractStage ?? "segmenting"] : null} />
          {busy && <button type="button" onClick={cancel}
            className="min-h-11 w-full rounded-lg border border-line bg-card px-3 font-semibold text-fg">
            {t("분석 취소", "Cancel analysis")}
          </button>}
          {outlines && <StudioReversePropOutlines busy={busy} selection={outlines}
            onSelect={(choice) => void runExtraction(outlines.point, choice)} />}
          {!propsOnly && (
              <button
                type="button"
                data-testid="reverse-kit-auto-extract-pose"
                disabled={poseExtractBusy || extractBusy}
                onClick={() => void handleAutoExtract3dPoseToPoser()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-accent/50 bg-accent-soft px-3 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent disabled:opacity-50"
              >
                {poseExtractBusy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <PersonStanding size={14} aria-hidden />}
                3D 포즈 자동 추출 → 포저 열기
              </button>
          )}
            </>
          ) : (
            <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-fg-3">
              {t("배경을 지운 PNG는 분석 없이 바로 입체화할 수 있어요.", "A transparent PNG can become a 3D prop without AI.")}
            </p>
          )}
          {extracted && !busy ? (
            <div className="space-y-2 border-t border-line pt-3">
              <div className="flex items-start gap-3">
                <img src={extracted.dataUrl} alt={propsOnly ? t("추출한 소품", "Extracted prop") : `${extracted.name} 추출 미리보기`} className="size-20 shrink-0 rounded-lg border border-line bg-canvas object-contain" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-bold text-fg [overflow-wrap:anywhere]">{propName.trim() || extracted.name} ({extracted.width}×{extracted.height}px)</p>
                  {propsOnly ? (
                    <div role="group" className="flex flex-wrap gap-1" aria-label={t("소품 색상", "Prop colors")}>
                      {extracted.palette.map(swatch => (
                        <span key={swatch.hex} className="size-4 rounded-full border border-line" title={swatch.hex}
                          style={{ backgroundColor: swatch.hex }} />
                      ))}
                    </div>
                  ) : <>
                    <p className="truncate font-mono text-xs text-fg-3">{extracted.contentHash.slice(0, 22)}…</p>
                    <div role="group" className="flex flex-wrap gap-1" aria-label="추출 대표 색상">
                      {extracted.palette.map((swatch) => (
                        <span key={swatch.hex} className="inline-flex items-center gap-1 rounded border border-line bg-card px-1.5 py-0.5 text-xs text-fg-2">
                          <span className="size-2.5 rounded-full border border-line" style={{ backgroundColor: swatch.hex }} aria-hidden />
                          {swatch.hex}
                        </span>
                      ))}
                    </div>
                  </>}
                </div>
              </div>
          {!propsOnly && (
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => void onSaveStamp?.({ ...extracted, name: propName.trim() || extracted.name })} disabled={!onSaveStamp}
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2">
                  <FolderPlus size={14} aria-hidden />스탬프로 저장
                </button>
                <button type="button" onClick={handleSendToPoser}
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised">
                  포저 참고로 보내기
                </button>
              </div>
          )}
            </div>
          ) : null}
      {status && <p role="status" className="text-fg-2">{status}</p>}
      {errorMsg && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-2.5 py-2 text-fg">{errorMsg}</p>}
      {rightsConfirmed && !busy && propRole === "serial-prop" && (extracted || hasPng) && (
        <StudioReversePropLift
          key={extracted?.contentHash ?? "png"}
          sourceDataUrl={sourceDataUrl} sourceFileName={sourceFileName} confirmed={rightsConfirmed}
          extracted={extracted} name={propName} onPlaceProp={onPlaceProp} />
      )}
    </div>
  );
}
