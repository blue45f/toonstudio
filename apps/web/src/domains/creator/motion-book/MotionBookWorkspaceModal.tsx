/**
 * MotionWebtoonEditor에서 지연 로드(lazyRetry)되는 모션북 · 역자산 2.5D 통합 모달.
 */

import { BookOpen, Layers, X } from "lucide-react";
import type { JSX } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/shared/lib/utils";
import {
  canonicalizeStudioAssetContentHash,
  listAssets,
  type StudioAsset,
} from "../assets/asset-library";
import { listSerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import type { MotionEpisode } from "../motion-webtoon/motion-webtoon-model";
import { MotionBookGuidedReader } from "./MotionBookGuidedReader";
import { MotionBookParallaxBridge } from "./MotionBookParallaxBridge";
import {
  adaptPageToMotionBook,
  motionEpisodeToPageState,
  type MotionBookSerialAssetInput,
} from "./page-to-motion-adapter";

export interface MotionBookWorkspaceModalProps {
  readonly episode: MotionEpisode;
  readonly onClose: () => void;
}

type MotionBookTab = "reader" | "parallax";

export function MotionBookWorkspaceModal({
  episode,
  onClose,
}: MotionBookWorkspaceModalProps): JSX.Element {
  const [tab, setTab] = useState<MotionBookTab>("reader");
  const [activePanelId, setActivePanelId] = useState<string | null>(null);
  const [serialAssets, setSerialAssets] = useState<readonly MotionBookSerialAssetInput[]>([]);
  const [assetNotice, setAssetNotice] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([listSerialReverseAssetMetadata(), listAssets()]).then(
      ([recordsResult, assetsResult]) => {
        if (!active) return;
        if (recordsResult.status === "rejected") {
          setAssetNotice("로컬 역자산 목록을 불러오지 못해 빈 슬롯으로 열었어요.");
          return;
        }
        const records = recordsResult.value;
        const assets: readonly StudioAsset[] =
          assetsResult.status === "fulfilled" ? assetsResult.value : [];
        if (assetsResult.status === "rejected" && records.length > 0) {
          setAssetNotice("역자산 원본 이미지를 불러오지 못해 색상 미리보기로 열었어요.");
        }

        const dataUrlById = new Map<string, string>();
        const dataUrlByHash = new Map<string, string>();
        for (const asset of assets) {
          const dataUrl = asset.dataUrl.trim();
          if (!dataUrl) continue;
          if (!dataUrlById.has(asset.id)) dataUrlById.set(asset.id, dataUrl);
          const canonicalHash = canonicalizeStudioAssetContentHash(asset.contentHash);
          if (canonicalHash && !dataUrlByHash.has(canonicalHash)) {
            dataUrlByHash.set(canonicalHash, dataUrl);
          }
        }

        setSerialAssets(
          records.map((rec) => {
            const canonicalHash =
              canonicalizeStudioAssetContentHash(rec.contentHash) ?? rec.contentHash.toLowerCase();
            const imageDataUrl =
              dataUrlById.get(rec.assetId) ?? dataUrlByHash.get(canonicalHash);
            return {
              assetId: rec.assetId,
              name: rec.name,
              role: rec.role,
              contentHash: rec.contentHash,
              palette: rec.palette,
              episode: rec.episode,
              ...(imageDataUrl ? { imageDataUrl, imageUrl: imageDataUrl } : {}),
            };
          }),
        );
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const adapted = useMemo(() => {
    const page = motionEpisodeToPageState(episode);
    return adaptPageToMotionBook({
      page,
      serialAssets,
      titleKo: episode.titleKo || "모션북 회차",
      titleEn: episode.titleEn || "Motion Book Episode",
    });
  }, [episode, serialAssets]);

  const activeScene = useMemo(() => {
    if (!activePanelId) return adapted.scenes[0];
    const index = adapted.regions.findIndex((region) => region.panelId === activePanelId);
    return (index >= 0 ? adapted.scenes[index] : undefined) ?? adapted.scenes[0];
  }, [adapted.regions, adapted.scenes, activePanelId]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="모션북 · 역자산 2.5D"
      data-testid="motion-book-workspace-modal"
      className="fixed inset-0 z-50 flex flex-col bg-canvas text-fg"
    >
      <header className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-3 py-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={tab === "reader"}
            onClick={() => setTab("reader")}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              tab === "reader" ? "bg-accent text-on-accent" : "text-fg hover:bg-raised",
            )}
          >
            <BookOpen size={15} aria-hidden="true" />
            <span>가이드 뷰 리더</span>
          </button>
          <button
            type="button"
            aria-pressed={tab === "parallax"}
            onClick={() => setTab("parallax")}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
              tab === "parallax" ? "bg-accent text-on-accent" : "text-fg hover:bg-raised",
            )}
          >
            <Layers size={15} aria-hidden="true" />
            <span>역자산 2.5D</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {assetNotice ? (
            <span className="text-xs text-fg-2 [word-break:keep-all]">{assetNotice}</span>
          ) : null}
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="모션북 닫기"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "reader" ? (
          <MotionBookGuidedReader
            title={adapted.motionEpisode.titleKo}
            imageUrl={adapted.pageImageUrl}
            cutImageUrls={adapted.cutImageUrls}
            viewportWidthPx={adapted.pageWidthPx}
            viewportHeightPx={adapted.pageHeightPx}
            panels={adapted.rawPanels}
            progressionDirection={adapted.progressionDirection}
            onOpenParallax={(panelId) => {
              setActivePanelId(panelId);
              setTab("parallax");
            }}
            onClose={onClose}
          />
        ) : (
          <MotionBookParallaxBridge
            scene={activeScene}
            serialAssets={serialAssets}
            onClose={onClose}
          />
        )}
      </div>
    </div>
  );
}

export default MotionBookWorkspaceModal;
