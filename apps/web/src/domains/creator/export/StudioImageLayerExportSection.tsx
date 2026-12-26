import { useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { isStudioDraftElement } from "../layer/studio-draft-layers";
import type { LayerGroup } from "../layer/layers";
import type { El } from "../studio-element-model";
import { downloadBlob } from "./studio-export";
import { StudioColorizePsdBridgeSection } from "./StudioColorizePsdBridgeSection";
import { StudioExportSection } from "./StudioExportSection";
import type { StudioExportMenuPackageContext } from "./StudioExportMenuPanel";
import {
  studioImageLayerExportIssue, type StudioImageAssetExportHandlers,
  type StudioImageLayerExportIssue, type StudioImageLayerExportKind,
} from "./studio-image-layer-export-contract";
import { useStudioDraftExportChoice } from "./use-studio-draft-export";

interface StudioImageLayerExportSectionProps {
  readonly context: StudioExportMenuPackageContext;
  readonly pageId: string;
  readonly elements: readonly El[];
  readonly groups?: readonly LayerGroup[];
  readonly selectedId: string | null;
  readonly masterEditMode: boolean;
  readonly exportImages: StudioImageAssetExportHandlers["exportCurrentPageImageAssets"];
  readonly onBusyChange: (busy: boolean) => void;
}

const BUTTON = "flex min-h-11 w-full min-w-0 items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-xs font-semibold hover:bg-card/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

export function StudioImageLayerExportSection({
  context, pageId, elements, groups = [], selectedId, masterEditMode, exportImages, onBusyChange,
}: StudioImageLayerExportSectionProps) {
  const bt = useBilingual("studio.imageLayerExport");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [issues, setIssues] = useState<readonly StudioImageLayerExportIssue[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const busyChangeRef = useRef(onBusyChange);
  useEffect(() => { busyChangeRef.current = onBusyChange; }, [onBusyChange]);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; abortRef.current?.abort(); busyChangeRef.current(false); };
  }, []);
  useEffect(() => {
    abortRef.current?.abort();
    setStatus(""); setIssues([]);
  }, [pageId]);
  useEffect(() => {
    const signal = context.cancelSignal;
    const abort = () => abortRef.current?.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort, { once: true });
    return () => signal?.removeEventListener("abort", abort);
  }, [context.cancelSignal]);
  const leavesDraftsOut = useStudioDraftExportChoice() === "exclude";
  const imageCount = elements.filter(element => element.type === "image" && !(leavesDraftsOut && isStudioDraftElement(element, groups))).length;
  const selectedImage = elements.find(element => element.id === selectedId && element.type === "image");
  const selectedLighting = selectedImage?.type === "image" && Boolean(selectedImage.normalLighting || selectedImage.normalLightingAttachment);
  const selectedAutoColor = selectedImage?.type === "image" && Boolean(selectedImage.autoColorLayerPair);
  const [confirmedElements, setConfirmedElements] = useState<readonly El[] | null>(null);
  const needsConfirmation = !context.canExport && context.canConfirmEditingCopy === true;
  const confirmed = needsConfirmation && confirmedElements === elements;
  const locked = busy || context.busy || !(context.canExport || confirmed) || !exportImages || masterEditMode;

  const run = async (kind: StudioImageLayerExportKind) => {
    if (locked || abortRef.current || !exportImages) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true); busyChangeRef.current(true); setIssues([]);
    setStatus(bt("이미지 원본을 준비하는 중이에요.", "Preparing image sources."));
    try {
      const result = await exportImages({
        kind, selectedId, signal: controller.signal,
        onProgress: (done, total) => {
          if (mountedRef.current && !controller.signal.aborted) setStatus(bt(`이미지 ${done}/${total} 처리 중`, `Processing image ${done}/${total}`));
        },
      });
      if (!mountedRef.current) return;
      if (controller.signal.aborted) { setStatus(bt("이미지 내보내기를 취소했어요.", "Image export cancelled.")); return; }
      downloadBlob(result.blob, result.fileName);
      setIssues(result.issues);
      setStatus(result.issues.length
        ? bt(`${result.totalCount}개 중 ${result.exportedCount}개를 저장했어요. 제외된 레이어와 사유를 확인해 주세요.`, `Saved ${result.exportedCount} of ${result.totalCount} images. Review the excluded layers below.`)
        : bt(`이미지 ${result.exportedCount}개를 저장했어요.`, `Saved ${result.exportedCount} image(s).`));
    } catch (error) {
      if (mountedRef.current) setStatus(controller.signal.aborted
        ? bt("이미지 내보내기를 취소했어요.", "Image export cancelled.")
        : studioImageLayerExportIssue(error));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (mountedRef.current) { setBusy(false); busyChangeRef.current(false); }
    }
  };

  return <StudioExportSection id="image-layers" title={bt("이미지 레이어", "Image layers")}
    description={bt("현재 페이지 · 숨김 이미지 포함", "Current page · includes hidden images")}>
    <div className="space-y-2 [word-break:keep-all] [overflow-wrap:anywhere]">
      <p className="text-xs leading-relaxed text-fg-3">{bt(
        `이미지 ${imageCount}개를 문서 크기의 투명 PNG로 각각 저장해 ZIP으로 묶어요. 레이어 변형·불투명도·프레임 클립을 유지하며, 제외된 항목은 목록에 남겨요.`,
        `Save ${imageCount} images as separate document-size transparent PNGs in one ZIP. Transforms, opacity and frame clips are retained; excluded items are listed.`,
      )}</p>
      {needsConfirmation ? (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg">
          <input type="checkbox" checked={confirmed}
            onChange={event => setConfirmedElements(event.target.checked ? elements : null)} />
          {bt("이 이미지들을 편집용으로 저장할 권한이 있어요. 상업 출고는 별도 확인이 필요해요.",
            "I have permission to save these images for editing. Commercial use requires separate clearance.")}
        </label>
      ) : null}
      <button type="button" className={BUTTON} disabled={locked || imageCount === 0} onClick={() => { void run("layers"); }}>
        <Download size={14} aria-hidden />{bt("모든 이미지 레이어 PNG ZIP", "All image layers as PNG ZIP")}
      </button>
      <button type="button" className={BUTTON} disabled={locked || !selectedImage} onClick={() => { void run("native"); }}>
        <Download size={14} aria-hidden />{bt("선택 이미지 원본 크기 PNG", "Selected image at native size")}
      </button>
      <button type="button" className={BUTTON} disabled={locked || !selectedLighting} onClick={() => { void run("lighting"); }}>
        <Download size={14} aria-hidden />{bt("선택한 조명 결과 묶음", "Selected lighting result bundle")}
      </button>
      <p className="text-xs leading-relaxed text-fg-3">{bt("조명 묶음은 저장된 원본·합성 또는 색상·노멀맵·그림자·빛 중 연결된 파일만 담아요. 원본 픽셀을 유지하고 불투명도와 배치는 설정 파일에 기록해요.", "Lighting bundles include only linked source, composite or color, normal, shadow and light files. Source pixels are retained; opacity and placement are recorded in the manifest.")}</p>
      <StudioColorizePsdBridgeSection autoColorRoles={elements.flatMap(element =>
        element.type === "image" && element.autoColorLayerPair ? [element.autoColorLayerPair.role] : [])} />
      <button type="button" className={BUTTON} disabled={locked || !selectedAutoColor} onClick={() => { void run("autocolor"); }}>
        <Download size={14} aria-hidden />{bt("선택한 채색 결과 묶음", "Selected color result bundle")}
      </button>
      <p className="text-xs leading-relaxed text-fg-3">{bt("밑색·투명 선화·배경 중 결과 레이어를 선택하면 연결된 원본과 채색 PNG를 저장해요. 분리한 배경이 있으면 함께 담고, 투명도·원본 픽셀과 배치 정보를 보존해요.", "Select a base-color, line-art or background result to save its linked source and color PNGs. A separated background is included when present. Alpha, source pixels and placement metadata are retained.")}</p>
      <p className="text-xs leading-relaxed text-fg-3">{bt("원본 크기 PNG는 원본 픽셀과 레이어 불투명도를 사용해요. 문서 위치·변형·클립·효과는 적용하지 않아요.", "Native PNG uses source pixels and layer opacity, without document transforms, clips or effects.")}</p>
      {masterEditMode && <p className="text-xs text-fg-3">{bt("페이지 편집으로 돌아오면 출력할 수 있어요.", "Return to page editing to export.")}</p>}
      {status && <p role="status" aria-live="polite" className="text-xs leading-relaxed text-fg-2">{status}</p>}
      {issues.length > 0 && <ul className="max-h-40 space-y-1 overflow-auto text-xs text-fg-3" aria-label={bt("제외된 이미지 레이어", "Excluded image layers")}>
        {issues.map(issue => <li key={issue.layerId}><strong>{issue.name}</strong>: {issue.reason}</li>)}
      </ul>}
      {busy && <button type="button" className={BUTTON} onClick={() => { abortRef.current?.abort(); setStatus(bt("취소하는 중이에요.", "Cancelling.")); }}>
        <X size={14} aria-hidden />{bt("이미지 내보내기 취소", "Cancel image export")}
      </button>}
    </div>
  </StudioExportSection>;
}
