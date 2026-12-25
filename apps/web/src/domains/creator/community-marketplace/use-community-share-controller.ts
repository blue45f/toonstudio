/**
 * Studio 커뮤니티 마켓 패널의 "공유하기" 탭 상태와 게시 오케스트레이션을 캡슐화한다.
 * `StudioCommunityMarketplacePanel.tsx`의 줄 수 예산을 유지하면서 제목·태그·브러시 리샘플링 안내를 일관되게 관리한다.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { publishCreatorMarketplaceResource } from "@/platform/creator-marketplace-client";
import type {
  CreatorMarketplaceResourceLicense,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { isCreatorMarketplaceSemver } from "@/shared/lib/creator-marketplace-semver";
import type { MarketplacePortableBrushSanitizeReport } from "@/shared/lib/creator-marketplace-studio-draft-handoff";
import { useT } from "@/shared/lib/i18n";

import type { StudioSavedBrush } from "../brush/studio-brush-library";
import { STUDIO_BRUSH_LIBRARY_CHANGED_EVENT } from "../brush/studio-brush-library-events";
import {
  openProductBrushLibraryRepository,
  readAllBrushesFromRepository,
} from "../brush/studio-brush-library-sqlite-repository";
import type { StudioNamedPalette } from "../color/palette-library";
import { getProductStudioPaletteSqliteRepository } from "../color/palette-sqlite-repository";
import { frozenStatus2Text } from "../status-i18n/studio-collaboration-publish-status-i18n";
import {
  createStudioCommunityPublishManifest,
  listStudioCommunityShareCandidates,
  studioCommunityShareCandidateIdentity,
  studioCommunityShareCandidateLegacyIdentity,
  type StudioCommunityShareCandidate,
} from "../workspace/community-marketplace";
import {
  parseStudioPublishTagsInput,
  sliceCodePoints,
} from "../workspace/community-marketplace-publish-manifest";
import { errorText, tText } from "./marketplace-constants";
import { useOwnedCandidateHead, useShareFilterPresets } from "./use-owned-candidate-head";

export function formatBrushSanitizeNotice(
  report: MarketplacePortableBrushSanitizeReport | null,
): string | null {
  if (!report) return null;
  const notices: string[] = [];
  if (report.downsampled) {
    notices.push("대용량 펜촉·질감 이미지를 마켓 규격(900자 이하)에 맞게 자동 축소했어요.");
  }
  if (report.dropped) {
    notices.push("규격을 초과한 일부 사용자 질감 이미지는 기본 질감으로 대체됐어요.");
  }
  if (report.strippedLocalGrainSource) {
    notices.push("로컬 저장소 전용 질감 파일 참조는 이식 가능한 형태로 정리했어요.");
  }
  return notices.length > 0 ? notices.join(" ") : null;
}

export function useCommunityShareController(
  onPublished: (record: CreatorMarketplaceResourceRecord, successMessage: string) => void,
) {
  const t = useT();
  const releaseVersionInputId = useId();
  const titleInputId = useId();
  const tagsInputId = useId();
  const mountedRef = useRef(false);
  const submissionGenerationRef = useRef(0);
  const versionTouchedRef = useRef(false);
  const titleTouchedRef = useRef(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const { filterPresets, filterLoadError } = useShareFilterPresets(refreshToken);
  const [brushes, setBrushes] = useState<readonly StudioSavedBrush[]>([]);
  const [palettes, setPalettes] = useState<readonly StudioNamedPalette[]>([]);
  const [creativeLoadError, setCreativeLoadError] = useState<string | null>(null);

  const { ready: sessionReady, status: sessionStatus } = useSession();
  const isAuthenticated = sessionReady && sessionStatus === "authenticated";

  useEffect(() => {
    let active = true;
    const paletteRepository = getProductStudioPaletteSqliteRepository();
    async function loadCreativeLibraries(): Promise<void> {
      const errors: string[] = [];
      let storedBrushes: readonly StudioSavedBrush[] = [];
      let storedPalettes: readonly StudioNamedPalette[] = [];
      try {
        const brushProduct = await openProductBrushLibraryRepository();
        if (brushProduct.authority !== "sqlite") {
          throw new Error(frozenStatus2Text("studio.frozenStatus2.community.brushAuthorityUnavailable", "브러시 SQLite/OPFS 권위를 사용할 수 없어요."));
        }
        storedBrushes = await readAllBrushesFromRepository(brushProduct.repository);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
      try {
        storedPalettes = await paletteRepository.list();
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
      if (active) {
        setBrushes(storedBrushes);
        setPalettes(storedPalettes);
        setCreativeLoadError(errors.length > 0 ? errors.join(" · ") : null);
      }
    }
    void loadCreativeLibraries();
    const reload = () => { void loadCreativeLibraries(); };
    const unsubscribe = paletteRepository.subscribe(reload);
    if (typeof window !== "undefined") window.addEventListener(STUDIO_BRUSH_LIBRARY_CHANGED_EVENT, reload);
    return () => {
      active = false;
      unsubscribe();
      if (typeof window !== "undefined") window.removeEventListener(STUDIO_BRUSH_LIBRARY_CHANGED_EVENT, reload);
    };
  }, [refreshToken]);

  const candidates = listStudioCommunityShareCandidates({
    brushes,
    filters: filterPresets,
    palettes,
  });
  const candidateKey = (item: StudioCommunityShareCandidate) => `${item.kind}:${item.id}`;
  const [selectedCandidateKey, setSelectedCandidateKey] = useState(candidates[0] ? candidateKey(candidates[0]) : "");
  const [publishTitle, setPublishTitle] = useState(candidates[0]?.name ?? "");
  const [tagsInput, setTagsInput] = useState("");
  const [description, setDescription] = useState("");
  const [releaseNotes, setReleaseNotes] = useState("");
  const [resourceVersion, setResourceVersion] = useState("1.0.0");
  const [license, setLicense] = useState<CreatorMarketplaceResourceLicense>("toonstudio-standard");
  const [attributionText, setAttributionText] = useState("");
  const [containsAi, setContainsAi] = useState(false);
  const [ownsRights, setOwnsRights] = useState(false);
  const [notMarketplaceDerivative, setNotMarketplaceDerivative] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [status, setStatus] = useState<{ message: string; error: boolean } | null>(null);
  const [ownedHeadRetryToken, setOwnedHeadRetryToken] = useState(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      submissionGenerationRef.current += 1;
    };
  }, []);

  const candidate = candidates.find((item) => candidateKey(item) === selectedCandidateKey) ?? candidates[0] ?? null;

  useEffect(() => {
    if (!titleTouchedRef.current) {
      setPublishTitle(candidate?.name ?? "");
    }
  }, [candidate?.id, candidate?.kind, candidate?.name]);

  const candidateV2 = candidate ? studioCommunityShareCandidateIdentity({ id: candidate.id, kind: candidate.kind }) : null;
  const candidateLegacy = candidate ? studioCommunityShareCandidateLegacyIdentity({ id: candidate.id, kind: candidate.kind }) : null;
  const { ownedHead, ownedHeadStatus, ownedHeadError, resolvedIdentity } = useOwnedCandidateHead({
    candidatePackageId: isAuthenticated ? (candidateV2?.packageId ?? null) : null,
    candidateEntryId: isAuthenticated ? (candidateV2?.entryId ?? null) : null,
    candidateLegacyPackageId: isAuthenticated ? (candidateLegacy?.packageId ?? null) : null,
    candidateLegacyEntryId: isAuthenticated ? (candidateLegacy?.entryId ?? null) : null,
    ownedHeadRetryToken,
    versionTouchedRef,
    setResourceVersion,
    messages: {
      headConflict: frozenStatus2Text("studio.frozenStatus2.community.headConflict", "이 후보에 v2와 legacy package 이력이 모두 있어 안전한 후속 릴리스를 결정할 수 없어요. 두 패키지 이력을 확인해 주세요."),
      headLoadFailed: (caught) => errorText(caught, frozenStatus2Text("studio.frozenStatus2.community.headLoadFailed", "현재 패키지 릴리스를 확인하지 못했어요.")),
    },
  });

  const attributionRequired = license === "cc-by-4.0" || license === "cc-by-nc-4.0";
  const normalizedTitle = sliceCodePoints(publishTitle, 80);
  const titleValid = normalizedTitle.length > 0;
  const normalizedResourceVersion = resourceVersion.trim();
  const resourceVersionValid = isCreatorMarketplaceSemver(normalizedResourceVersion);
  const ready = Boolean(candidate)
    && isAuthenticated
    && ownedHeadStatus === "ready"
    && resolvedIdentity !== null
    && !ownedHead?.hidden
    && titleValid
    && resourceVersionValid
    && ownsRights
    && notMarketplaceDerivative
    && (!attributionRequired || attributionText.trim().length > 0)
    && !publishing;

  async function handlePublish(event: FormEvent) {
    event.preventDefault();
    if (!candidate || !resolvedIdentity || !ready) return;
    const submissionGeneration = submissionGenerationRef.current + 1;
    submissionGenerationRef.current = submissionGeneration;
    const canApplySubmissionResult = () => mountedRef.current && submissionGenerationRef.current === submissionGeneration;
    setPublishing(true);
    setStatus(null);
    let sanitizeReport: MarketplacePortableBrushSanitizeReport | null = null;
    try {
      const parsedTags = parseStudioPublishTagsInput(tagsInput);
      const manifest = await createStudioCommunityPublishManifest(candidate, {
        title: normalizedTitle,
        tags: parsedTags.length > 0 ? parsedTags : undefined,
        resourceVersion: normalizedResourceVersion,
        description,
        releaseNotes,
        license,
        attributionText,
        containsAi,
        creatorOwnsRights: ownsRights,
        recognizableMarketplaceDerivative: !notMarketplaceDerivative,
        resolvedIdentity,
        onBrushSanitizeReport: (report) => {
          sanitizeReport = report;
        },
      });
      const published = await publishCreatorMarketplaceResource(manifest);
      if (!canApplySubmissionResult()) return;
      const baseMessage = tText(t, '"{resourceName}"을(를) 마켓에 게시했어요.', "studio.community.share.publishSuccess", { resourceName: published.name });
      const sanitizeNote = formatBrushSanitizeNotice(sanitizeReport);
      const successMessage = sanitizeNote ? `${baseMessage} ${sanitizeNote}` : baseMessage;
      setStatus({ message: successMessage, error: false });
      onPublished(published, successMessage);
    } catch (caught) {
      if (!canApplySubmissionResult()) return;
      setStatus({ message: errorText(caught, t("studio.community.share.publishError")), error: true });
    } finally {
      if (canApplySubmissionResult()) setPublishing(false);
    }
  }

  function handleSelectCandidate(key: string) {
    versionTouchedRef.current = false;
    titleTouchedRef.current = false;
    setSelectedCandidateKey(key);
    const next = candidates.find((item) => candidateKey(item) === key) ?? null;
    setPublishTitle(next?.name ?? "");
    setResourceVersion("1.0.0");
  }

  return {
    t,
    isAuthenticated,
    releaseVersionInputId,
    titleInputId,
    tagsInputId,
    refreshToken,
    filterLoadError,
    creativeLoadError,
    candidates,
    selectedCandidate: candidate,
    candidateKey,
    ownedHeadStatus,
    ownedHeadError,
    ownedHead,
    publishTitle,
    titleValid,
    tagsInput,
    resourceVersion,
    resourceVersionValid,
    description,
    releaseNotes,
    license,
    containsAi,
    attributionRequired,
    attributionText,
    ownsRights,
    notMarketplaceDerivative,
    ready,
    publishing,
    status,
    aiIncludedLabel: t("studio.community.share.aiIncludedLabel"),
    ownershipStatement: t("studio.community.share.ownershipStatement"),
    derivativeStatement: t("studio.community.share.derivativeStatement"),
    onSubmit: handlePublish,
    onSelectCandidate: handleSelectCandidate,
    onRefreshCandidates: () => setRefreshToken((value) => value + 1),
    onRetryOwnedHead: () => setOwnedHeadRetryToken((value) => value + 1),
    onPublishTitleChange: (value: string) => {
      titleTouchedRef.current = true;
      setPublishTitle(Array.from(value).slice(0, 80).join(""));
    },
    onTagsInputChange: (value: string) => setTagsInput(Array.from(value).slice(0, 240).join("")),
    onResourceVersionChange: (value: string) => {
      versionTouchedRef.current = true;
      setResourceVersion(value);
    },
    onDescriptionChange: (value: string) => setDescription(Array.from(value).slice(0, 1_000).join("")),
    onReleaseNotesChange: setReleaseNotes,
    onLicenseChange: setLicense,
    onContainsAiChange: setContainsAi,
    onAttributionTextChange: (value: string) => setAttributionText(Array.from(value).slice(0, 240).join("")),
    onOwnsRightsChange: setOwnsRights,
    onNotDerivativeChange: setNotMarketplaceDerivative,
  };
}
