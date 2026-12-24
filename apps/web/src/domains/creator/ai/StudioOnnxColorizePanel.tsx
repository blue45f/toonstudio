// 기기 채색 패널 — 클라우드 AI를 쓸 수 없을 때(오프라인·키 미설정)의 폴백.
// Tag2Pix 선화 채색 GAN을 기기에서 직접 실행한다. 코드는 MIT지만 배포 가중치는
// 비상업·재배포 제한이 있어 별도 권리 해결 또는 검증된 동등 대체가 필요하다.
// 클라우드 경로가 가능하면 그쪽이 우선이며, 이 패널은 ① AI 미설정 시 제안
// 자리에서, ② 사용자가 "기기에서 채색"을 명시적으로 고를 때만 쓰인다.
// 모델·런타임은 실행 버튼을 눌렀을 때만 동적 import로 지연 로딩된다.
import { Layers, Loader2, Palette, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { chooseExportSaveTarget, writeExportBlobToTarget } from "../export/studio-export";
import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { causeText } from "../workspace/cause-text";
import type { StudioOnnxColorizeLayeredResult } from "../wasm64/onnx-colorize";
import type { StudioTag2pixTagName } from "../studio-onnx-tag2pix";

import { cn } from "@/shared/lib/utils";
import {
  buildColorizeLayerGuarantee,
  validateColorizeLayerSplit,
} from "./colorize-layer-guarantee";
import { colorizeWord } from "./colorize-words";
import { buildGenerationSafetyNotice } from "./generation-safety";
import { StudioAiConnectionBadge } from "./StudioAiConnectionBadge";
import {
  StudioColorizeLayerGuaranteeStrip,
  StudioGenerationSafetyNoticePanel,
} from "./StudioGenerationWiringPanels";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface ColorizeTagGroup {
  readonly id: string;
  readonly label: string;
  readonly options: readonly {
    readonly tag: StudioTag2pixTagName;
    readonly label: string;
  }[];
}

/** 제품 큐레이션: 전체 어휘 115종 중 그림 지정에 자주 쓰는 색 태그만. */
const TAG_GROUPS: readonly ColorizeTagGroup[] = [
  {
    id: "hair",
    label: "머리색",
    options: [
      { tag: "black_hair", label: "검정" },
      { tag: "brown_hair", label: "갈색" },
      { tag: "light_brown_hair", label: "밝은 갈색" },
      { tag: "blonde_hair", label: "금발" },
      { tag: "silver_hair", label: "은색" },
      { tag: "white_hair", label: "백발" },
      { tag: "grey_hair", label: "회색" },
      { tag: "red_hair", label: "빨강" },
      { tag: "orange_hair", label: "주황" },
      { tag: "pink_hair", label: "분홍" },
      { tag: "purple_hair", label: "보라" },
      { tag: "lavender_hair", label: "라벤더" },
      { tag: "blue_hair", label: "파랑" },
      { tag: "aqua_hair", label: "하늘" },
      { tag: "green_hair", label: "초록" },
    ],
  },
  {
    id: "eyes",
    label: "눈색",
    options: [
      { tag: "black_eyes", label: "검정" },
      { tag: "brown_eyes", label: "갈색" },
      { tag: "red_eyes", label: "빨강" },
      { tag: "orange_eyes", label: "주황" },
      { tag: "yellow_eyes", label: "노랑" },
      { tag: "green_eyes", label: "초록" },
      { tag: "blue_eyes", label: "파랑" },
      { tag: "aqua_eyes", label: "하늘" },
      { tag: "purple_eyes", label: "보라" },
      { tag: "pink_eyes", label: "분홍" },
      { tag: "grey_eyes", label: "회색" },
      { tag: "silver_eyes", label: "은색" },
    ],
  },
  {
    id: "skin",
    label: "피부",
    options: [
      { tag: "white_skin", label: "밝은 피부" },
      { tag: "pale_skin", label: "창백한 피부" },
      { tag: "dark_skin", label: "어두운 피부" },
      { tag: "shiny_skin", label: "윤기 피부" },
    ],
  },
  {
    id: "top",
    label: "상의",
    options: [
      { tag: "white_shirt", label: "흰색" },
      { tag: "black_shirt", label: "검정" },
      { tag: "red_shirt", label: "빨강" },
      { tag: "blue_shirt", label: "파랑" },
      { tag: "pink_shirt", label: "분홍" },
    ],
  },
  {
    id: "bottom",
    label: "하의(치마)",
    options: [
      { tag: "black_skirt", label: "검정" },
      { tag: "blue_skirt", label: "파랑" },
      { tag: "red_skirt", label: "빨강" },
      { tag: "green_skirt", label: "초록" },
      { tag: "white_skirt", label: "흰색" },
      { tag: "pink_skirt", label: "분홍" },
      { tag: "brown_skirt", label: "갈색" },
      { tag: "grey_skirt", label: "회색" },
      { tag: "orange_skirt", label: "주황" },
    ],
  },
  {
    id: "dress",
    label: "드레스",
    options: [
      { tag: "white_dress", label: "흰색" },
      { tag: "black_dress", label: "검정" },
      { tag: "blue_dress", label: "파랑" },
      { tag: "red_dress", label: "빨강" },
      { tag: "pink_dress", label: "분홍" },
      { tag: "purple_dress", label: "보라" },
      { tag: "green_dress", label: "초록" },
    ],
  },
  {
    id: "background",
    label: "배경",
    options: [
      { tag: "white_background", label: "흰색" },
      { tag: "grey_background", label: "회색" },
      { tag: "black_background", label: "검정" },
      { tag: "blue_background", label: "파랑" },
      { tag: "pink_background", label: "분홍" },
      { tag: "yellow_background", label: "노랑" },
      { tag: "green_background", label: "초록" },
      { tag: "red_background", label: "빨강" },
      { tag: "purple_background", label: "보라" },
      { tag: "orange_background", label: "주황" },
      { tag: "brown_background", label: "갈색" },
      { tag: "beige_background", label: "베이지" },
      { tag: "gradient_background", label: "그라데이션" },
    ],
  },
];

export function StudioOnnxColorizePanel({
  src,
  cloudConfigured,
  onResult,
}: {
  src: string;
  /** True when the BYOK cloud colorize route is ready (this is the alt). */
  cloudConfigured: boolean;
  onResult: (dataUrl: string) => void;
}) {
  const bt = useBilingual("studio.deviceColorize");
  const [selections, setSelections] = useState<
    Readonly<Record<string, StudioTag2pixTagName | null>>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [layered, setLayered] = useState<StudioOnnxColorizeLayeredResult | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setBusy(false);
    setPreviewSrc(null);
    setError(null);
    setLayered(null);
    setExportNote(null);
    setExportError(null);
    return () => {
      const controller = abortRef.current;
      abortRef.current = null;
      controller?.abort();
    };
  }, [src]);

  const selectedTags = TAG_GROUPS
    .map((group) => selections[group.id])
    .filter((tag): tag is StudioTag2pixTagName => Boolean(tag));

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setLayered(null);
    setExportNote(null);
    setExportError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const service = await import("../wasm64/onnx-colorize");
      const result = await service.colorizeLineArtOnDeviceWithLayers(src, {
        tags: selectedTags,
        signal: controller.signal,
      });
      if (abortRef.current !== controller || controller.signal.aborted) return;
      setPreviewSrc(result.dataUrl);
      setLayered(result);
      onResult(result.dataUrl);
    } catch (cause) {
      if (abortRef.current !== controller) return;
      if (controller.signal.aborted || (cause instanceof Error && cause.name === "AbortError")) {
        setError(bt("채색을 취소했어요.", "Coloring canceled."));
      } else {
        setError(causeText(cause, bt("기기 채색에 실패했어요.", "Couldn't color it on this device. Try a smaller image, and check your connection, since the model is downloaded the first time.")));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  };

  const exportLayeredPsd = async () => {
    if (!layered || exporting) return;
    setExporting(true);
    setExportNote(null);
    setExportError(null);
    try {
      // 저장 대상은 PSD 조립보다 먼저 확정한다 — 선택기는 클릭 제스처 안에서만 열린다.
      const saveTarget = await chooseExportSaveTarget("toonstudio-colorize-layers.psd", {
        handleKey: "colorize-layers-psd",
        pickerTypes: [{
          description: "Photoshop document",
          accept: { "image/vnd.adobe.photoshop": [".psd"] },
        }],
      });
      if (saveTarget.kind === "cancelled") {
        setExportNote(bt("저장을 취소했어요.", "Saving canceled."));
        return;
      }
      // 분리·PSD 조립 모듈(ag-psd 포함)은 저장 버튼을 눌렀을 때만 불러온다.
      const layersModule = await import("./studio-onnx-colorize-layers");
      const split = layersModule.splitStudioColorizeLayers({
        colorPlane: layered.colorPlane,
        sourceRgba: layered.sourceRgba,
        sourceWidth: layered.width,
        sourceHeight: layered.height,
      });
      const validation = validateColorizeLayerSplit({
        width: split.width,
        height: split.height,
        layers: split.layers,
        skipped: split.skipped,
      });
      if (!validation.ok) {
        throw new Error(
          `층 분리 검증을 통과하지 못했어요. ${validation.issuesKo.join(" ")}`,
        );
      }
      const { blob, receipt } = layersModule.buildStudioColorizeLayerPsd({
        title: bt("기기 채색 레이어", "On-device coloring"),
        width: layered.width,
        height: layered.height,
        layers: split.layers,
        skipped: split.skipped,
        flattened: layered.compositedRgba,
      });
      const saveOutcome = await writeExportBlobToTarget(
        blob,
        "toonstudio-colorize-layers.psd",
        saveTarget,
        { handleKey: "colorize-layers-psd" },
      );
      if (!mountedRef.current) return;
      const skippedReason = receipt.skipped[0]?.reason;
      setExportNote(
        bt(
          layersModule.studioColorizeLayerPsdMessage(receipt),
          `Saved the PSD · layers: ${receipt.layerNames.length}${receipt.skipped.length > 0 ? ` · skipped: ${receipt.skipped.length}` : ""}`,
        )
        + (skippedReason ? ` ${skippedReason}` : "")
        + (saveOutcome === "file-handle" ? ` ${bt("선택한 파일에 저장했어요.", "Saved to the file you picked.")}` : ""),
      );
    } catch (cause) {
      if (!mountedRef.current) return;
      setExportError(causeText(cause, bt("레이어 PSD를 만들지 못했어요. 이미지가 너무 크면 줄여서 다시 시도해 주세요.", "Couldn't make the layered PSD. If the image is very large, make it smaller and try again.")));
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  };

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-line bg-panel/50 p-3"
      data-studio-onnx-colorize-panel="true"
    >
      <div className="flex items-center gap-1.5 text-sm font-bold text-fg">
        <Palette size={14} className="text-accent" aria-hidden />
        {bt("기기에서 채색", "Color on this device")} <StudioAiConnectionBadge kind="local" /></div>

      <p className="text-xs leading-relaxed text-fg-2">
        {cloudConfigured
          ? bt("서버 AI 대신 이 기기에서 바로 채색해요. 오프라인에서도 돼요.", "Colors right here instead of on an AI server. It also works offline.")
          : bt("AI 키가 없어도 괜찮아요. 이 기기에서 바로 채색할 수 있어요.", "No AI key needed. It colors right on this device.")}
      </p>

      {previewSrc && (
        <div className="overflow-hidden rounded-lg border border-line bg-card">
          <img
            src={previewSrc}
            alt={bt("기기 채색 결과 미리보기", "Preview of the coloring")}
            className="max-h-32 w-full object-contain"
          />
        </div>
      )}

      {previewSrc && layered && (
        <StudioColorizeLayerGuaranteeStrip
          guarantee={buildColorizeLayerGuarantee({
            source: "on-device-split",
            separatedKinds: ["line", "shading", "flat-color"],
          })}
        />
      )}

      <StudioGenerationSafetyNoticePanel
        notice={buildGenerationSafetyNotice({
          phase: previewSrc ? "after" : busy ? "during" : "before",
          privacy: "local",
        })}
      />

      {previewSrc && layered && (
        <div className="flex flex-col gap-1.5 border-t border-line pt-2">
          <button
            type="button"
            onClick={() => void exportLayeredPsd()}
            disabled={exporting || busy}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg-2",
              STUDIO_EASE,
              "hover:border-accent/40 hover:text-fg disabled:cursor-not-allowed disabled:opacity-60",
            )}
          >
            {exporting
              ? <Loader2 size={14} className="animate-spin" aria-hidden />
              : <Layers size={14} aria-hidden />}
            {exporting ? bt("PSD 만드는 중…", "Making the PSD…") : bt("레이어를 나눠 PSD로 저장", "Save as a layered PSD")}
          </button>
          <p className="text-xs leading-relaxed text-fg-3">
            {bt("선화, 음영, 밑색 레이어로 나눈 PSD예요. 포토샵·클립스튜디오에서 이어서 편집할 수 있어요.", "The PSD has separate layers for line art, shading, and base color, so you can keep editing it in other drawing apps.")}
          </p>
          {exportNote && (
            <p className="text-xs leading-relaxed text-fg-2">{exportNote}</p>
          )}
          {exportError && (
            <p role="alert" className="text-xs leading-relaxed text-bad">
              {exportError}
            </p>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        {TAG_GROUPS.map((group) => (
          <div key={group.id} className="flex flex-wrap items-center gap-1">
            <span className="min-w-14 shrink-0 text-xs font-semibold text-fg-3">
              {colorizeWord(bt, group.label)}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setSelections((prev) => ({ ...prev, [group.id]: null }))}
              className={cn(
                "rounded-full border px-2 py-0.5 text-xs font-semibold",
                STUDIO_FOCUS_RING,
                selections[group.id] == null
                  ? "border-accent/60 bg-accent/10 text-fg"
                  : "border-line bg-card text-fg-3 hover:border-accent/40 hover:text-fg",
                "disabled:opacity-50",
              )}
            >
              {bt("자동", "Auto")}
            </button>
            {group.options.map((option) => (
              <button
                key={option.tag}
                type="button"
                disabled={busy}
                onClick={() =>
                  setSelections((prev) => ({ ...prev, [group.id]: option.tag }))}
                className={cn(
                  "rounded-full border px-2 py-0.5 text-xs font-semibold",
                  STUDIO_FOCUS_RING,
                  selections[group.id] === option.tag
                    ? "border-accent/60 bg-accent/10 text-fg"
                    : "border-line bg-card text-fg-3 hover:border-accent/40 hover:text-fg",
                  "disabled:opacity-50",
                )}
              >
                {colorizeWord(bt, option.label)}
              </button>
            ))}
          </div>
        ))}
      </div>

      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          className={cn(
            "inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-sm font-bold text-on-accent",
            STUDIO_EASE,
            "hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60",
          )}
        >
          {busy
            ? <Loader2 size={14} className="animate-spin" aria-hidden />
            : <Palette size={14} aria-hidden />}
          {busy ? bt("채색하는 중…", "Coloring…") : bt("기기에서 채색하기", "Color on this device")}
        </button>
        {busy && (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className={cn(
              "inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg-2",
              STUDIO_EASE,
              "hover:text-fg",
            )}
          >
            <X size={14} aria-hidden />
            {bt("취소", "Cancel")}
          </button>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-xs leading-relaxed text-bad">
          {error}
        </p>
      ) : (
        <p className="text-xs leading-relaxed text-fg-3">
          {bt("서버 AI 채색보다 색이 옅고 단순해요. 선화를 512px로 줄여 채색한 뒤 원본 선을 합성해요. 기기에 따라 10~30초쯤 걸리고, 처음 한 번은 모델(약 79MB)을 내려받아요.", "Colors are lighter and simpler than AI server coloring. The line art is colored at 512px, then your original lines are put back on top. It takes about 10 to 30 seconds, and downloads a model (about 79 MB) the first time.")}
        </p>
      )}
    </div>
  );
}
