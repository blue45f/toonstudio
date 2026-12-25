import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { useState, type ReactElement } from "react";

import { findStoredBrushSnapshotForMarketplace } from "./assets/marketplace-brush-publish-snapshot";

import {
  CREATOR_MARKETPLACE_AUTHORING_HANDOFF_KEY,
  createCreatorMarketplaceDraftFromBrushStudio,
  loadCreatorMarketplaceAuthoringDraft,
  normalizeCreatorMarketplaceAuthoringDraft,
  saveCreatorMarketplaceAuthoringDraft,
  serializeCreatorMarketplaceAuthoringDraft,
  stageCreatorMarketplaceAuthoringHandoff,
  type CreatorMarketplaceAuthoringDraft,
} from "@/shared/lib/creator-marketplace-authoring-workshop";
import { sanitizeReturnTo } from "@/shared/navigation/return-context";

export const MARKETPLACE_BRUSH_SNAPSHOT_REQUEST_EVENT =
  "toonspectrum:brush-studio-market-snapshot-request";
export const MARKETPLACE_BRUSH_SNAPSHOT_RESPONSE_EVENT =
  "toonspectrum:brush-studio-market-snapshot-response";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readSourceEngineNodes(
  existing: CreatorMarketplaceAuthoringDraft,
  fresh: CreatorMarketplaceAuthoringDraft,
  sourceSnapshot: unknown,
): {
  readonly engineNodes: CreatorMarketplaceAuthoringDraft["brush"]["engineNodes"];
  readonly originalEnginePrograms: CreatorMarketplaceAuthoringDraft["brush"]["originalEnginePrograms"];
} {
  if (fresh.brush.originalEnginePrograms.length > 0) {
    return {
      engineNodes: fresh.brush.engineNodes,
      originalEnginePrograms: fresh.brush.originalEnginePrograms,
    };
  }
  if (
    isRecord(sourceSnapshot)
    && Array.isArray(sourceSnapshot.engineNodes)
    && sourceSnapshot.engineNodes.length > 0
  ) {
    const normalized = normalizeCreatorMarketplaceAuthoringDraft({
      ...existing,
      brush: {
        ...existing.brush,
        engineNodes: sourceSnapshot.engineNodes,
      },
    });
    if (normalized.brush.engineNodes.length > 0) {
      return {
        engineNodes: normalized.brush.engineNodes,
        originalEnginePrograms: existing.brush.originalEnginePrograms,
      };
    }
  }
  return {
    engineNodes: existing.brush.engineNodes.length > 0
      ? existing.brush.engineNodes
      : fresh.brush.engineNodes,
    originalEnginePrograms: existing.brush.originalEnginePrograms,
  };
}

function mergeBrushSnapshotIntoExistingDraft(
  existing: CreatorMarketplaceAuthoringDraft,
  fresh: CreatorMarketplaceAuthoringDraft,
  sourceSnapshot: unknown,
): CreatorMarketplaceAuthoringDraft {
  const { engineNodes, originalEnginePrograms } = readSourceEngineNodes(
    existing,
    fresh,
    sourceSnapshot,
  );
  const deterministicSeed =
    typeof existing.brush.deterministicSeed === "number"
    && Number.isFinite(existing.brush.deterministicSeed)
      ? existing.brush.deterministicSeed
      : fresh.brush.deterministicSeed;
  return {
    ...existing,
    updatedAt: fresh.updatedAt,
    kind: "brush",
    title: existing.title.trim() ? existing.title : fresh.title,
    description: existing.description.trim() ? existing.description : fresh.description,
    tags: existing.tags.length > 0 ? existing.tags : fresh.tags,
    source: {
      ...existing.source,
      mode: existing.source.mode === "marketplace-update" ? "marketplace-update" : "brush-studio",
      name: fresh.source.name || existing.source.name,
      studioSnapshot: sourceSnapshot,
    },
    brush: {
      ...existing.brush,
      engineNodes,
      originalEnginePrograms,
      originalSnapshot: sourceSnapshot,
      deterministicSeed,
    },
  };
}

function buildPublishReturnHref(resumeToken: string): string {
  const currentParams = new URLSearchParams(window.location.search);
  const incomingReturnTo = sanitizeReturnTo(currentParams.get("returnTo"));
  if (incomingReturnTo) {
    const target = new URL(incomingReturnTo, "https://toonstudio.local");
    if (target.pathname === "/market/publish") {
      target.searchParams.delete("returnTo");
      target.searchParams.set("source", "brush-studio");
      target.searchParams.set("resume", resumeToken);
      return `${target.pathname}${target.search}`;
    }
  }
  const cleanSelfParams = new URLSearchParams(window.location.search);
  cleanSelfParams.delete("returnTo");
  const selfSearch = cleanSelfParams.toString();
  const cleanSelfPath = `${window.location.pathname}${selfSearch ? `?${selfSearch}` : ""}`;
  const safeSelfReturn = sanitizeReturnTo(cleanSelfPath);
  const target = new URL("/market/publish", "https://toonstudio.local");
  target.searchParams.set("section", "workshop");
  target.searchParams.set("source", "brush-studio");
  target.searchParams.set("resume", resumeToken);
  if (safeSelfReturn) {
    target.searchParams.set("returnTo", safeSelfReturn);
  }
  return `${target.pathname}${target.search}`;
}

function findStoredBrushSnapshot(): unknown {
  if (typeof window === "undefined") return null;
  try {
    return findStoredBrushSnapshotForMarketplace(window.localStorage);
  } catch {
    return null;
  }
}

async function requestLiveSnapshot(): Promise<unknown> {
  if (typeof window === "undefined") return null;
  const requestId = `market-brush-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return await new Promise((resolve) => {
    const timeout = window.setTimeout(() => {
      window.removeEventListener(
        MARKETPLACE_BRUSH_SNAPSHOT_RESPONSE_EVENT,
        listener as EventListener,
      );
      resolve(null);
    }, 450);
    const listener = (event: Event): void => {
      if (!(event instanceof CustomEvent) || !isRecord(event.detail)) return;
      if (event.detail.requestId !== requestId) return;
      window.clearTimeout(timeout);
      window.removeEventListener(
        MARKETPLACE_BRUSH_SNAPSHOT_RESPONSE_EVENT,
        listener as EventListener,
      );
      resolve(event.detail.snapshot ?? null);
    };
    window.addEventListener(
      MARKETPLACE_BRUSH_SNAPSHOT_RESPONSE_EVENT,
      listener as EventListener,
    );
    window.dispatchEvent(
      new CustomEvent(MARKETPLACE_BRUSH_SNAPSHOT_REQUEST_EVENT, {
        detail: { requestId },
      }),
    );
  });
}

export function MarketplaceBrushPublishShortcut({
  snapshot,
  snapshotProvider,
}: {
  snapshot?: unknown;
  snapshotProvider?: () => unknown | Promise<unknown>;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("현재 브러시 원본을 그대로 보존해 등록해요.");

  const publish = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setMessage("현재 브러시 원본을 확인하고 있어요.");
    try {
      const live = snapshotProvider ? await snapshotProvider() : await requestLiveSnapshot();
      const source = live ?? snapshot ?? findStoredBrushSnapshot() ?? {
        name: "Brush Studio brush",
      };
      const freshDraft = createCreatorMarketplaceDraftFromBrushStudio(source);
      const marketAuthoring = new URLSearchParams(window.location.search)
        .get("marketAuthoring")
        ?.trim() ?? "";
      const existingDraft = loadCreatorMarketplaceAuthoringDraft();
      const shouldMergeIntoExisting = Boolean(
        marketAuthoring
        && existingDraft
        && existingDraft.kind === "brush"
        && (existingDraft.resumeToken === marketAuthoring || existingDraft.id === marketAuthoring),
      );
      const draft = shouldMergeIntoExisting && existingDraft
        ? mergeBrushSnapshotIntoExistingDraft(existingDraft, freshDraft, source)
        : freshDraft;
      if (shouldMergeIntoExisting || !existingDraft) {
        saveCreatorMarketplaceAuthoringDraft(draft);
        stageCreatorMarketplaceAuthoringHandoff(draft);
      } else {
        window.sessionStorage.setItem(
          CREATOR_MARKETPLACE_AUTHORING_HANDOFF_KEY,
          serializeCreatorMarketplaceAuthoringDraft(draft),
        );
      }
      window.location.assign(buildPublishReturnHref(draft.resumeToken));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : r3c07StatusText("studio.panelStatus.r3c07.marketplaceBrushShortcut.draftFailed", "마켓 게시 초안을 만들지 못했어요."));
      setBusy(false);
    }
  };

  return (
    <aside
      data-testid="brush-studio-marketplace-shortcut"
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] right-4 z-[195] max-w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-line bg-card/95 p-3 shadow-xl sm:bottom-5 sm:right-5"
      aria-label="브러시 마켓 등록"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <strong className="block truncate text-sm text-fg">마켓에 브러시 등록</strong>
          <p
            role="status"
            aria-atomic="true"
            aria-live="polite"
            className="mt-0.5 line-clamp-2 text-xs leading-4 text-fg-2"
          >
            {message}
          </p>
        </div>
        <button
          type="button"
          data-testid="brush-studio-marketplace-publish"
          aria-busy={busy}
          onClick={() => void publish()}
          disabled={busy}
          className="min-h-11 shrink-0 rounded-xl bg-accent px-4 text-xs font-bold text-on-accent disabled:cursor-wait disabled:opacity-60"
        >
          {busy ? r3c07StatusText("studio.panelStatus.r3c07.marketplaceBrushShortcut.preparing", "준비 중") : "등록 준비"}
        </button>
      </div>
    </aside>
  );
}
