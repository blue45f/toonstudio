/**
 * 채색 패널 부분 재시도용 인라인 마스크 편집 + 실물 영역 수리 드로어.
 * `StudioAiColorizeExtras.tsx`에서 사용자가 마스크 그리기를 열 때만 지연 로드된다.
 */
import { useMemo, useRef, useState, type JSX } from "react";

import { cn } from "@/shared/lib/utils";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { causeText } from "../workspace/cause-text";
import {
  useStudioServerFreeImageStatus,
} from "../workspace/server-ai-client";
import { repairStudioAiComicImageRegion } from "./studio-ai-comic-director-media";
import { loadEffectiveStudioAiSettings } from "./studio-ai-settings";
import { StudioDirectorMaskEditor } from "./StudioDirectorMaskEditor";
import type { StudioAiPartialRetryRegion } from "./studio-ai-partial-retry";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioColorizeMaskRetryDrawerProps {
  readonly selectedSrc: string;
  readonly prompt: string;
  readonly busy: boolean;
  readonly onSyncRegion: (region: StudioAiPartialRetryRegion) => void;
}

async function computeMaskNormalizedBoundingBox(
  maskDataUrl: string,
): Promise<StudioAiPartialRetryRegion | null> {
  if (!maskDataUrl || typeof document === "undefined") return null;
  return new Promise((resolve) => {
    const img = new globalThis.Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!w || !h) {
        resolve(null);
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      let minX = w;
      let minY = h;
      let maxX = -1;
      let maxY = -1;
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const offset = (y * w + x) * 4;
          if ((data[offset] ?? 0) > 40 && (data[offset + 3] ?? 0) > 40) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < minX || maxY < minY) {
        resolve(null);
        return;
      }
      resolve({
        x: Math.round((minX / w) * 100) / 100,
        y: Math.round((minY / h) * 100) / 100,
        width: Math.max(0.05, Math.round(((maxX - minX + 1) / w) * 100) / 100),
        height: Math.max(0.05, Math.round(((maxY - minY + 1) / h) * 100) / 100),
      });
    };
    img.onerror = () => resolve(null);
    img.src = maskDataUrl;
  });
}

export function StudioColorizeMaskRetryDrawer({
  selectedSrc,
  prompt,
  busy,
  onSyncRegion,
}: StudioColorizeMaskRetryDrawerProps): JSX.Element {
  const bt = useBilingual("studio.recolorArea");
  const serverFreeImage = useStudioServerFreeImageStatus();
  const freeRepair = useMemo(
    () => (serverFreeImage?.configured && serverFreeImage.references?.configured ? serverFreeImage.references : null),
    [serverFreeImage],
  );
  const [maskDataUrl, setMaskDataUrl] = useState("");
  const [repairBusy, setRepairBusy] = useState(false);
  const [repairedUrl, setRepairedUrl] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleMaskChange = (nextMaskDataUrl: string) => {
    setMaskDataUrl(nextMaskDataUrl);
    void computeMaskNormalizedBoundingBox(nextMaskDataUrl).then((region) => {
      if (region) {
        onSyncRegion({
          x: Math.min(0.95, Math.max(0, region.x)),
          y: Math.min(0.95, Math.max(0, region.y)),
          width: Math.min(1 - Math.min(0.95, Math.max(0, region.x)), Math.max(0.05, region.width)),
          height: Math.min(1 - Math.min(0.95, Math.max(0, region.y)), Math.max(0.05, region.height)),
        });
      }
    });
  };

  const handleExecuteMaskRepair = async () => {
    if (!maskDataUrl || !selectedSrc || repairBusy || busy) return;
    let settings: ReturnType<typeof loadEffectiveStudioAiSettings>["settings"] | null = null;
    try {
      settings = loadEffectiveStudioAiSettings(globalThis.sessionStorage).settings;
    } catch {
      /* sessionStorage unavailable */
    }
    const hasPersonalKey = Boolean(settings?.apiKey && settings?.baseUrl);
    if (!hasPersonalKey && !freeRepair) {
      setStatusMessage(bt("부분 영역 AI 인페인팅을 쓰려면 AI 설정에서 개인 키나 서버 무료 이미지 연결이 필요해요.", "To recolor an area with AI, add your own key or set up the free image AI in AI settings."));
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRepairBusy(true);
    setStatusMessage(null);
    try {
      const repairInput = {
        sourceImageDataUrl: selectedSrc,
        maskDataUrl,
        prompt: prompt.trim() || bt("칠한 마스크 영역만 자연스럽게 다시 채색", "Recolor only the painted area so it blends in naturally"),
        target: "composition" as const,
        parentCandidateId: "colorize-selected",
        signal: controller.signal,
      };
      const result = hasPersonalKey && settings
        ? await repairStudioAiComicImageRegion({ settings, ...repairInput })
        : freeRepair
          ? await (
              await import("./studio-ai-free-image-repair")
            ).repairStudioAiComicImageRegionWithFreeImage({
              ...repairInput,
              referenceMaxEdge: freeRepair.maxEdge,
              referenceModel: freeRepair.model,
            })
          : null;
      if (!result || controller.signal.aborted) {
        setStatusMessage(bt("마스크 부분 다시 채색을 취소했어요.", "Recoloring canceled."));
        return;
      }
      if (!result.ok) {
        setStatusMessage(result.error);
        return;
      }
      setRepairedUrl(result.data.imageDataUrl);
      setStatusMessage(bt("마스크 영역만 다시 채색한 결과를 만들었어요.", "Recolored only the painted area."));
    } catch (error) {
      setStatusMessage(causeText(error, bt("마스크 부분 채색에 실패했어요.", "Couldn't recolor the area. Try again in a moment.")));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRepairBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-line bg-card p-2.5" data-testid="colorize-mask-retry-drawer">
      <StudioDirectorMaskEditor
        source={selectedSrc}
        onChange={handleMaskChange}
        imageAlt={bt("부분 다시 채색할 선택 이미지", "The selected image to recolor")}
        maskLabel={bt("다시 채색할 영역 마스크", "Area to recolor")}
      />
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          className={cn(
            "inline-flex min-h-11 items-center justify-center gap-1 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent disabled:opacity-50",
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
          )}
          disabled={busy || repairBusy || !maskDataUrl || !selectedSrc}
          onClick={() => void handleExecuteMaskRepair()}
        >
          {repairBusy ? bt("마스크 영역 채색 중…", "Recoloring the area…") : bt("칠한 영역만 AI로 다시 채색", "Recolor the painted area with AI")}
        </button>
        {repairBusy ? (
          <button
            type="button"
            className="min-h-11 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg"
            onClick={() => abortRef.current?.abort()}
          >
            {bt("취소", "Cancel")}
          </button>
        ) : null}
      </div>
      {statusMessage ? (
        <p className="text-xs text-fg-2" role="status">
          {statusMessage}
        </p>
      ) : null}
      {repairedUrl ? (
        <div className="space-y-1.5 rounded-lg border border-line bg-panel p-2">
          <p className="text-xs font-semibold text-fg">{bt("부분 재채색 결과 미리보기", "Preview")}</p>
          <img src={repairedUrl} alt={bt("부분 재채색 결과", "The recolored image")} className="max-h-48 w-full rounded object-contain" />
          <a
            href={repairedUrl}
            download="colorize-retake.png"
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-accent"
          >
            {bt("PNG로 저장", "Save as PNG")}
          </a>
        </div>
      ) : null}
    </div>
  );
}
