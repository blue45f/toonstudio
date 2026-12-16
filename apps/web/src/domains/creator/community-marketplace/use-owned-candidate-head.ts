import { useEffect, useRef, useState, type MutableRefObject } from "react";

import type { CreatorMarketplaceOwnedRelease } from "@/shared/lib/creator-marketplace-resource-contract";
import { suggestNextCreatorMarketplaceSemver } from "@/shared/lib/creator-marketplace-semver";
import { listCreatorMarketplaceOwnedHistory } from "@/platform/creator-marketplace-client";
import { NotFoundError } from "@/platform/use-api-resource";
import type { StudioCommunityShareCandidateIdentity } from "../workspace/community-marketplace";
import {
  acquireProductFilterLibraryRepository,
  readAllFilterPresetsFromRepository,
  subscribeStudioFilterLibraryChanges,
  type StudioFilterLibraryPreset,
} from "../filter/studio-filter-library-sqlite-repository";

export type OwnedHeadStatus = "idle" | "loading" | "ready" | "error" | "conflict";

export interface UseOwnedCandidateHeadInput {
  readonly candidatePackageId: string | null;
  readonly candidateEntryId: string | null;
  readonly candidateLegacyPackageId: string | null;
  readonly candidateLegacyEntryId: string | null;
  readonly ownedHeadRetryToken: number;
  readonly versionTouchedRef: MutableRefObject<boolean>;
  readonly setResourceVersion: (version: string) => void;
  readonly messages: {
    readonly headConflict: string;
    readonly headLoadFailed: (caught: unknown) => string;
  };
}

export function useOwnedCandidateHead({
  candidatePackageId,
  candidateEntryId,
  candidateLegacyPackageId,
  candidateLegacyEntryId,
  ownedHeadRetryToken,
  versionTouchedRef,
  setResourceVersion,
  messages,
}: UseOwnedCandidateHeadInput) {
  const ownedHeadGenerationRef = useRef(0);
  const ownedHeadControllerRef = useRef<AbortController | null>(null);
  const [ownedHead, setOwnedHead] = useState<CreatorMarketplaceOwnedRelease | null>(null);
  const [ownedHeadStatus, setOwnedHeadStatus] = useState<OwnedHeadStatus>("idle");
  const [ownedHeadError, setOwnedHeadError] = useState<string | null>(null);
  const [resolvedIdentity, setResolvedIdentity] =
    useState<StudioCommunityShareCandidateIdentity | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  useEffect(() => () => {
    ownedHeadGenerationRef.current += 1;
    ownedHeadControllerRef.current?.abort();
  }, []);

  useEffect(() => {
    ownedHeadControllerRef.current?.abort();
    ownedHeadControllerRef.current = null;
    const generation = ownedHeadGenerationRef.current + 1;
    ownedHeadGenerationRef.current = generation;
    setOwnedHead(null);
    setResolvedIdentity(null);
    setOwnedHeadError(null);
    if (!candidatePackageId || !candidateLegacyPackageId || !candidateEntryId || !candidateLegacyEntryId) {
      setOwnedHeadStatus("idle");
      return undefined;
    }

    const controller = new AbortController();
    ownedHeadControllerRef.current = controller;
    setOwnedHeadStatus("loading");
    const loadExactHead = async (packageId: string) => {
      try {
        const page = await listCreatorMarketplaceOwnedHistory({ packageId, limit: 1 }, controller.signal);
        return page.items[0] ?? null;
      } catch (caught) {
        if (caught instanceof NotFoundError) return null;
        throw caught;
      }
    };
    void Promise.all([
      loadExactHead(candidatePackageId),
      loadExactHead(candidateLegacyPackageId),
    ]).then(([v2Head, legacyHead]) => {
      if (controller.signal.aborted || ownedHeadGenerationRef.current !== generation) return;
      if (v2Head && legacyHead) {
        setOwnedHeadStatus("conflict");
        setOwnedHeadError(messagesRef.current.headConflict);
        return;
      }
      const exactHead = v2Head ?? legacyHead;
      setResolvedIdentity(legacyHead
        ? { scheme: "legacy", packageId: candidateLegacyPackageId, entryId: candidateLegacyEntryId }
        : { scheme: "v2", packageId: candidatePackageId, entryId: candidateEntryId });
      setOwnedHead(exactHead);
      setOwnedHeadStatus("ready");
      if (!versionTouchedRef.current) {
        setResourceVersion(exactHead
          ? suggestNextCreatorMarketplaceSemver(exactHead.resource.resourceVersion) ?? ""
          : "1.0.0");
      }
    }).catch((caught: unknown) => {
      if (controller.signal.aborted || ownedHeadGenerationRef.current !== generation) return;
      setOwnedHeadStatus("error");
      setOwnedHeadError(messagesRef.current.headLoadFailed(caught));
    });

    return () => controller.abort();
  }, [
    candidateEntryId,
    candidateLegacyEntryId,
    candidateLegacyPackageId,
    candidatePackageId,
    ownedHeadRetryToken,
    setResourceVersion,
    versionTouchedRef,
  ]);

  return { ownedHead, ownedHeadStatus, ownedHeadError, resolvedIdentity };
}

export function useShareFilterPresets(refreshToken: number) {
  const [filterPresets, setFilterPresets] = useState<readonly StudioFilterLibraryPreset[]>([]);
  const [filterLoadError, setFilterLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadFilters(): Promise<void> {
      try {
        const product = await acquireProductFilterLibraryRepository();
        const filters = await readAllFilterPresetsFromRepository(product.repository);
        if (active) {
          setFilterPresets(filters);
          setFilterLoadError(null);
        }
      } catch (error) {
        if (active) {
          setFilterPresets([]);
          setFilterLoadError(error instanceof Error ? error.message : String(error));
        }
      }
    }
    void loadFilters();
    const unsubscribe = subscribeStudioFilterLibraryChanges(() => void loadFilters());
    return () => {
      active = false;
      unsubscribe();
    };
  }, [refreshToken]);

  return { filterPresets, filterLoadError };
}
