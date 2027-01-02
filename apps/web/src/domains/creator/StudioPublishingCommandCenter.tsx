import "./studio-shell/creator-workflow-surfaces.css";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CalendarClock, ChevronLeft, ChevronRight,
  Globe2, ImagePlus, Link2, LockKeyhole, PenLine, Plus, RefreshCw, Save, Send,
  ShieldCheck, Star, Trash2,
} from "lucide-react";
import { StudioPublishingHandoffReceived } from "./publishing/StudioPublishingHandoffReceived";
import { StudioPublishingPreflightPanel } from "./publishing/StudioPublishingPreflightPanel";
import {
  StudioPublishBusyBar,
  StudioPublishCoverFocalButtons,
  StudioPublishCoverFocalPreview,
  StudioPublishEmptyDropzone,
  StudioPublishSmartphonePreview,
  StudioPublishVisualStepper,
  type PublishCommandStep,
} from "./review/export/StudioPublishVisualStepper";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { buildStudioHref } from "./creator-studio-links";
import { frozenStatus2Text } from "./status-i18n/studio-collaboration-publish-status-i18n";
import {
  confirmStudioDestructiveAction, recordStudioDestructiveOutcome,
} from "./workspace/destructive-action-preview";
import { studioDiscardLocalChangesRequest } from "./workspace/destructive-command-catalog";
import { downscaleImageFile } from "./workspace/image-utils";
import {
  getStudioSharedDocument, getStudioSharedDocumentMeta, isStudioSharedDocumentAccessError,
  isStudioSharedDocumentRevisionConflictError, updateStudioSharedDocument, type StudioSharedDocumentMeta,
} from "./workspace/shared-document-client";
import {
  assertStudioUploadSourceBatch, inspectStudioUploadSourceImage, selectStudioUploadDecodedPixelLimit,
} from "./studio-upload-image-safety";
import {
  formatStudioUploadBytes, studioDataUrlByteLength, summarizeStudioUploadConversion,
  type StudioUploadImageSourceMetadata,
} from "./workspace/upload-conversion";
import {
  STUDIO_UPLOAD_ACTION_DOCK_CLASS, STUDIO_UPLOAD_CONTAINER_CLASS, STUDIO_UPLOAD_PAGE_CONTROL_CLASS,
  STUDIO_UPLOAD_PAGE_CONTROLS_CLASS, STUDIO_UPLOAD_PAGE_LIST_CLASS, STUDIO_UPLOAD_PAGE_ROW_CLASS,
} from "./workspace/upload-layout";
import {
  advanceStudioUploadSharedMetaAfterSave, assertStudioUploadJsonPayloadSize,
  assertStudioUploadPublishScope, assertStudioUploadSharedMetaUnchanged,
  canEditStudioUploadSharedDocument, canPublishStudioUploadSharedDocument,
  captureStudioUploadPublishScope, isStudioUploadHydrationScopeCurrent,
  isStudioUploadPublishScopeCurrent, isStudioUploadPublishScopeInvalidatedError,
  isStudioUploadSharedAccessChangedError, isStudioUploadWorkspaceLocked,
  resolveStudioUploadActionLocks, resolveStudioUploadSharedCrdtSaveFence,
  resolveStudioUploadUpdateRevision, runStudioUploadPublishStages,
  shouldResetStudioUploadDraft, validateStudioUploadHydratedSharedDocument,
  validateStudioUploadSavedWork, type StudioUploadCurrentScope,
  type StudioUploadHydrationStatus, type StudioUploadPublishScope,
} from "./workspace/upload-publish-safety";
import { resolveStudioUploadWorkId } from "./workspace/upload-route";
import {
  refreshStudioUpdateSafety, registerStudioUpdateSafetySource, type StudioUpdateSafetySourceSnapshot,
} from "./studio-update-safety";
import {
  extractRightsBomFromPublicationDocument,
  parseStudioPublicationTags,
  resolveStudioPublicationErrorStep,
  suggestStudioPublicationSocialMetadata,
  validateStudioPublicationPreflight,
} from "./workspace/publication-preflight";
import {
  episodeQcBlockedForPreflight,
  parseEpisodePublishQcSnapshot,
} from "./production-hub/production-publish-qc-link";
import {
  createStudioPublicationCoverDataUrl, normalizeStudioPublicationCover, readStudioPublicationCover,
  resolveStudioPublicationCoverPageIndex, writeStudioPublicationCover,
} from "./workspace/publication-cover";
import { StudioPublicationControls } from "./StudioPublicationControls";
import { CreatorAiTrainingBadgeFor } from "./ai-training-consent/CreatorAiTrainingBadge";
import { StudioPublicationRightsControls } from "./workspace/StudioPublicationRightsControls";
import {
  StudioPublishContextBanner,
  type PublishContext,
} from "./publishing/StudioPublishContextBanner";
import { StudioPublishAccountReviewCard } from "./publishing/StudioPublishAccountReviewCard";
import { StudioPublishResultReceipt } from "./StudioPublishResultReceipt";
import { projectStudioPublishReceiptCommunity } from "./publishing/publish-receipt-data";
import {
  resolveStudioPublishEnvironment,
  resolveStudioPublisherIdentity,
} from "./publishing/publish-review-safety";
import {
  buildStudioPublishResultHref,
  parseStudioPublishResultKind,
  resolveStudioPublishResultKind,
} from "./publishing/publish-result";
import type { PublishVerdictInput } from "./publishing/publish-verdict";
import {
  StudioPublishingHandoffDismissButton,
  StudioPublishingPersistenceDockStatus,
  StudioPublishingPersistenceSummaryStatus,
} from "./publishing/StudioPublishingPersistenceStatus";
import {
  deriveStudioPublishingPersistenceStatus,
  type StudioPublishingConfirmedSaveReceipt,
  type StudioPublishingFailedSaveAttempt,
} from "./publishing/studio-publishing-persistence-status";

import { Container } from "@/shared/components/section";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { buttonClass } from "@/shared/components/ui/button-utils";
import {
  createDefaultCreatorCommunityMetadata,
  readCreatorCommunityMetadata,
  writeCreatorCommunityMetadata,
  type CreatorCommunityMetadata,
} from "@/shared/lib/creator-community-publication-contract";
import {
  createDefaultCreatorPublicationDirective,
  markCreatorPublicationPublished,
  normalizeCreatorPublicationDirective,
  readCreatorPublicationDirective,
  resolveCreatorPublicationStatus,
  writeCreatorPublicationDirective,
  type CreatorPublicationDirective,
  type CreatorPublicationWorkStatus,
} from "@/shared/lib/creator-publication-contract";
import { readCreatorPublicationSource } from "@toonstudio/contracts/creator-publication-integrity";
import { cn } from "@/shared/lib/utils";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { PublishSurfaceGuide } from "@/shared/components/publish-surface-guide";
import {
  getChallenge,
  getSeries,
} from "@/platform/creator-client";

const MAX_PAGES = 40;

type UploadPage = {
  id: string;
  src: string;
  width: number;
  height: number;
  name: string;
  source: StudioUploadImageSourceMetadata | null;
  outputByteLength: number | null;
  outputFormat: "webp" | "stored";
};

type CommandStep = PublishCommandStep;
type SaveIntent = "draft" | "publish";
type PublishHandoffContext = {
  id: string;
  pageCount: number;
  draftChoice?: "include" | "exclude";
  sourceWorkId: string | null;
};

const COMMAND_STEPS: readonly { readonly id: CommandStep; readonly label: string }[] = [
  { id: "content", label: "원고" },
  { id: "distribution", label: "게시 설정" },
  { id: "review", label: "최종 확인" },
];

function uid() {
  return `publish-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function initialDirective(): CreatorPublicationDirective {
  return createDefaultCreatorPublicationDirective(browserTimeZone());
}

function initialCommunityMetadata(): CreatorCommunityMetadata {
  return createDefaultCreatorCommunityMetadata("upload");
}

function publicationActionLabel(
  directive: CreatorPublicationDirective,
  editing: boolean,
): string {
  if (directive.visibility === "private") return "비공개로 저장";
  if (directive.mode === "scheduled") return editing ? "게시 예약 변경" : "게시 예약";
  return editing ? "수정사항 게시" : "작품 게시";
}

function visibilityLabel(directive: CreatorPublicationDirective): string {
  if (directive.visibility === "unlisted") return "링크 공개";
  if (directive.visibility === "private") return "비공개";
  return "전체 공개";
}

function scheduleLabel(directive: CreatorPublicationDirective): string {
  if (directive.visibility === "private") return "게시하지 않고 초안 유지";
  if (directive.mode === "immediate") return "확인 즉시 공개";
  if (!directive.scheduledAt) return "예약 시각 미입력";
  try {
    return new Intl.DateTimeFormat("ko-KR", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: directive.timeZone,
    }).format(new Date(directive.scheduledAt));
  } catch {
    return directive.scheduledAt;
  }
}

export interface StudioPublishingCommandCenterProps {
  readonly workId?: string | null;
}

export function StudioPublishingCommandCenter({
  workId: routeWorkId,
}: StudioPublishingCommandCenterProps = {}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data: session } = useSession();
  const publisherIdentity = resolveStudioPublisherIdentity(session?.user);
  const authUserId = publisherIdentity.id;
  const loggedIn = authUserId !== null;
  const publishEnvironment = resolveStudioPublishEnvironment(
    typeof window === "undefined" ? null : window.location.hostname,
  );
  const workId = resolveStudioUploadWorkId(routeWorkId, params.get("id"));
  const handoffId = params.get("handoff");
  const chapterActor = handoffId?.startsWith("chapter-") ? authUserId : undefined;
  const publishResult = parseStudioPublishResultKind(params.get("result"));
  const routeSeriesId = params.get("seriesId");
  const routeChallengeId = params.get("challengeId");
  const routeTitleId = params.get("titleId");
  useDocumentTitle(workId ? "게시 설정 및 수정" : "회차 게시");

  const [step, setStep] = useState<CommandStep>("content");
  const [publisherConfirmed, setPublisherConfirmed] = useState(false);
  const [pages, setPages] = useState<UploadPage[]>([]);
  const [coverPageId, setCoverPageId] = useState<string | null>(null);
  const [coverFocalX, setCoverFocalX] = useState(0.5);
  const [coverFocalY, setCoverFocalY] = useState(0.5);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [directive, setDirective] = useState<CreatorPublicationDirective>(initialDirective);
  const [communityMetadata, setCommunityMetadata] = useState<CreatorCommunityMetadata>(
    initialCommunityMetadata,
  );
  const [baseDoc, setBaseDoc] = useState<Record<string, unknown>>({});
  const [linkedSeriesId, setLinkedSeriesId] = useState<string | null>(routeSeriesId);
  const [linkedChallengeId, setLinkedChallengeId] = useState<string | null>(routeChallengeId);
  const [linkedTitleId, setLinkedTitleId] = useState<string | null>(routeTitleId);
  const [saving, setSaving] = useState(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirmedSaveReceipt, setConfirmedSaveReceipt] = useState<StudioPublishingConfirmedSaveReceipt | null>(null);
  const [failedSaveAttempt, setFailedSaveAttempt] = useState<StudioPublishingFailedSaveAttempt | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [handoffLoading, setHandoffLoading] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [handoffContext, setHandoffContext] = useState<PublishHandoffContext | null>(null);
  const [publishContext, setPublishContext] = useState<PublishContext>({});
  const [hydrationStatus, setHydrationStatus] = useState<StudioUploadHydrationStatus>(
    workId ? "loading" : "ready",
  );
  const [hydrationError, setHydrationError] = useState<string | null>(null);
  const [hydrationAttempt, setHydrationAttempt] = useState(0);
  const [workRevision, setWorkRevision] = useState<number | undefined>();
  const [hydratedScope, setHydratedScope] = useState<StudioUploadPublishScope | null>(null);
  const [sharedMeta, setSharedMeta] = useState<StudioSharedDocumentMeta | null>(null);
  const pickInputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(false);
  const currentScopeRef = useRef<StudioUploadCurrentScope>({ authUserId, workId });
  const committedScopeRef = useRef<StudioUploadCurrentScope>({ authUserId, workId });
  const publishAbortRef = useRef<AbortController | null>(null);
  const recoveryAbortRef = useRef<AbortController | null>(null);
  const publishRequestIdRef = useRef(0);
  const handoffGenerationRef = useRef(0);
  const handoffQueryRef = useRef({ params, setParams });
  useLayoutEffect(() => { handoffQueryRef.current = { params, setParams }; }, [params, setParams]);
  const updateSafetyRef = useRef<StudioUpdateSafetySourceSnapshot>({ safe: true });
  currentScopeRef.current = { authUserId, workId };
  updateSafetyRef.current = saving || recoveryBusy
    ? {
        safe: false,
        reason: "save-in-progress",
        message: "게시 원고 저장 또는 복구 작업이 끝날 때까지 업데이트를 기다려 주세요.",
      }
    : dirty || loadingFiles || handoffLoading
      ? {
          safe: false,
          reason: "unsaved-work",
          message: loadingFiles || handoffLoading
            ? "게시 원고를 준비하고 있어요. 이미지 처리가 끝난 뒤 업데이트해 주세요."
            : "게시 화면에 아직 저장하지 않은 변경이 있어요. 초안을 저장하거나 게시한 뒤 업데이트해 주세요.",
        }
      : { safe: true };

  const currentScope = { authUserId, workId };
  const hydrationScopeCurrent = isStudioUploadHydrationScopeCurrent(
    hydratedScope,
    currentScope,
  );
  const hydrating = Boolean(
    workId &&
      (hydrationStatus === "loading" ||
        (hydrationStatus === "ready" && !hydrationScopeCurrent)),
  );
  const workspaceLocked = isStudioUploadWorkspaceLocked({
    workId,
    currentScope,
    hydratedScope,
    hydrationStatus,
    saving: saving || recoveryBusy,
    loadingFiles: loadingFiles || handoffLoading,
  });
  const { mutationLocked, publishLocked } = resolveStudioUploadActionLocks({
    workId,
    workspaceLocked,
    meta: sharedMeta,
  });
  const policyEditable = !workId || canPublishStudioUploadSharedDocument(sharedMeta);
  const tags = useMemo(() => parseStudioPublicationTags(tagsText), [tagsText]);
  const rightsBomData = useMemo(
    () => extractRightsBomFromPublicationDocument(baseDoc),
    [baseDoc],
  );
  const preflight = useMemo(
    () =>
      validateStudioPublicationPreflight({
        title,
        description,
        tags,
        pages,
        directive,
        community: communityMetadata,
        challengeLinked: Boolean(linkedChallengeId),
        seriesLinked: Boolean(linkedSeriesId),
        rightsBomItems: rightsBomData.rightsBomItems,
        rightsBomReceipts: rightsBomData.rightsBomReceipts,
        // 검수에서 인계된 막힌 항목은 게시 사전검사에서도 오류다.
        // 쿼리 스냅샷은 UX 차단이며 서버 권위 게이트를 대신하지 않는다.
        episodeQc: (() => {
          const snapshot = parseEpisodePublishQcSnapshot(params);
          return snapshot ? { blocked: episodeQcBlockedForPreflight(snapshot) } : null;
        })(),
      }),
    [
      communityMetadata,
      description,
      directive,
      linkedChallengeId,
      linkedSeriesId,
      pages,
      params,
      rightsBomData,
      tags,
      title,
    ],
  );
  const coverPage = useMemo(
    () => pages.find((page) => page.id === coverPageId) ?? pages[0] ?? null,
    [coverPageId, pages],
  );

  useEffect(() => {
    let active = true;
    if (!coverPage) {
      setCoverPreview(null);
      return () => { active = false; };
    }
    setCoverPreview(coverPage.src);
    void createStudioPublicationCoverDataUrl(coverPage.src, {
      focalX: coverFocalX,
      focalY: coverFocalY,
    }).then((preview) => {
      if (active) setCoverPreview(preview);
    });
    return () => { active = false; };
  }, [coverFocalX, coverFocalY, coverPage]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      publishRequestIdRef.current += 1;
      handoffGenerationRef.current += 1;
      publishAbortRef.current?.abort();
      publishAbortRef.current = null;
      recoveryAbortRef.current?.abort();
      recoveryAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    setPublisherConfirmed(false);
  }, [authUserId, workId]);
  useLayoutEffect(() => registerStudioUpdateSafetySource(
    "studio-publish-command-center",
    () => updateSafetyRef.current,
  ), []);
  useEffect(() => {
    refreshStudioUpdateSafety();
  }, [dirty, handoffLoading, loadingFiles, recoveryBusy, saving]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  useLayoutEffect(() => {
    const nextScope = { authUserId, workId };
    const previousScope = committedScopeRef.current;
    const resetDraft = shouldResetStudioUploadDraft(previousScope, nextScope);
    const adoptingGuestDraft =
      previousScope.authUserId === null &&
      previousScope.workId === null &&
      nextScope.authUserId !== null &&
      nextScope.workId === null;
    committedScopeRef.current = nextScope;
    publishRequestIdRef.current += 1;
    publishAbortRef.current?.abort();
    publishAbortRef.current = null;
    recoveryAbortRef.current?.abort();
    recoveryAbortRef.current = null;
    setSaving(false);
    setRecoveryBusy(false);
    setRecoveryError(null);
    setLoadingFiles(false);
    if (resetDraft) {
      setStep("content");
      setPages([]);
      setCoverPageId(null);
      setCoverFocalX(0.5);
      setCoverFocalY(0.5);
      setTitle("");
      setDescription("");
      setTagsText("");
      setDirective(initialDirective());
      setCommunityMetadata(initialCommunityMetadata());
      setBaseDoc({});
      setLinkedSeriesId(workId ? null : routeSeriesId);
      setLinkedChallengeId(workId ? null : routeChallengeId);
      setLinkedTitleId(workId ? null : routeTitleId);
      setError(null);
      setSuccessMessage(null);
      setDirty(false);
      setFailedSaveAttempt(null);
      setConfirmedSaveReceipt((prev) =>
        prev && prev.authUserId === authUserId && prev.savedWorkId === workId ? prev : null,
      );
      setHydrationError(null);
      setWorkRevision(undefined);
      setHydratedScope(null);
      setSharedMeta(null);
      setHydrationStatus(workId ? "loading" : "ready");
    } else if (adoptingGuestDraft) {
      setError(null);
      setFailedSaveAttempt(null);
    }
  }, [authUserId, routeChallengeId, routeSeriesId, routeTitleId, workId]);

  useEffect(() => {
    if (!workId) {
      setHydrationStatus("ready");
      setHydrationError(null);
      setWorkRevision(undefined);
      setHydratedScope(null);
      setSharedMeta(null);
      return;
    }
    setStep("content");
    setPublisherConfirmed(false);
    setPages([]);
    setCoverPageId(null);
    setCoverFocalX(0.5);
    setCoverFocalY(0.5);
    setTitle("");
    setDescription("");
    setTagsText("");
    setDirective(initialDirective());
    setCommunityMetadata(initialCommunityMetadata());
    setBaseDoc({});
    setWorkRevision(undefined);
    setHydratedScope(null);
    setSharedMeta(null);
    setHydrationStatus("loading");
    setHydrationError(null);
    setSuccessMessage(null);
    if (!authUserId) {
      setHydrationStatus("error");
      setHydrationError("기존 작품을 열려면 참여 권한이 있는 계정으로 로그인해 주세요.");
      return;
    }
    const controller = new AbortController();
    const scope = captureStudioUploadPublishScope(authUserId, workId);
    void getStudioSharedDocument(workId, controller.signal)
      .then((shared) => {
        if (
          controller.signal.aborted ||
          !isStudioUploadPublishScopeCurrent(
            scope,
            currentScopeRef.current,
            mountedRef.current,
          )
        ) {
          return;
        }
        const loadedRevision = validateStudioUploadHydratedSharedDocument(shared, scope);
        const loadedDoc = isRecord(shared.document.doc) ? shared.document.doc : {};
        const pageMeta = Array.isArray(loadedDoc.pageMeta)
          ? (loadedDoc.pageMeta as Array<{
              width?: unknown;
              height?: unknown;
              name?: unknown;
            }>)
          : [];
        const loadedCover = readStudioPublicationCover(loadedDoc);
        const loadedPages = shared.document.pages.map((src, index) => {
          const meta = pageMeta[index];
          return {
            id: uid(),
            src,
            width: Math.max(1, Number(meta?.width) || 1),
            height: Math.max(1, Number(meta?.height) || 1),
            name:
              typeof meta?.name === "string" && meta.name.trim()
                ? meta.name
                : `${index + 1}페이지`,
            source: null,
            outputByteLength: studioDataUrlByteLength(src),
            outputFormat: "stored" as const,
          };
        });
        const existingDirective = readCreatorPublicationDirective(loadedDoc);
        const suggested = suggestStudioPublicationSocialMetadata(
          shared.document.title,
          shared.document.description,
        );
        const loadedDirective = existingDirective ??
          normalizeCreatorPublicationDirective({
            ...initialDirective(),
            ...suggested,
          });
        const { document: _document, ...meta } = shared;
        const loadedCoverPageIndex = resolveStudioPublicationCoverPageIndex(
          loadedCover,
          loadedPages.length,
        );
        setPages(loadedPages);
        setCoverPageId(
          loadedCoverPageIndex === null
            ? null
            : loadedPages[loadedCoverPageIndex]?.id ?? loadedPages[0]?.id ?? null,
        );
        setCoverFocalX(loadedCover?.focalX ?? 0.5);
        setCoverFocalY(loadedCover?.focalY ?? 0.5);
        setTitle(shared.document.title);
        setDescription(shared.document.description);
        setTagsText(shared.document.tags.join(", "));
        setDirective(loadedDirective);
        setCommunityMetadata(readCreatorCommunityMetadata(loadedDoc, { format: "upload" }));
        setBaseDoc(loadedDoc);
        setLinkedSeriesId(shared.document.seriesId);
        setLinkedChallengeId(shared.document.challengeId);
        setLinkedTitleId(shared.document.titleId);
        setWorkRevision(loadedRevision);
        setHydratedScope(scope);
        setSharedMeta(meta);
        setDirty(false);
        setFailedSaveAttempt(null);
        setHydrationStatus("ready");
        setHydrationError(null);
      })
      .catch((cause) => {
        if (
          controller.signal.aborted ||
          !isStudioUploadPublishScopeCurrent(
            scope,
            currentScopeRef.current,
            mountedRef.current,
          )
        ) {
          return;
        }
        setHydrationStatus("error");
        setHydrationError(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.workLoadFailed", "작품을 불러오지 못했어요."));
      });
    return () => controller.abort();
  }, [authUserId, hydrationAttempt, workId]);

  useEffect(() => {
    const generation = handoffGenerationRef.current + 1;
    handoffGenerationRef.current = generation;
    if (!handoffId) {
      setHandoffLoading(false);
      setHandoffError(null);
      setHandoffContext(null);
      return;
    }
    if (workId && hydrationStatus === "error") { setHandoffLoading(false); return; }
    if (workId && (hydrationStatus !== "ready" || !hydrationScopeCurrent)) {
      setHandoffLoading(true);
      return;
    }

    if (!workId) {
      setStep("content");
      setPages([]);
      setCoverPageId(null);
      setCoverFocalX(0.5);
      setCoverFocalY(0.5);
      setTitle("");
      setDescription("");
      setTagsText("");
      setDirective(initialDirective());
      setCommunityMetadata(initialCommunityMetadata());
      setBaseDoc({});
      setLinkedSeriesId(routeSeriesId);
      setLinkedChallengeId(routeChallengeId);
      setLinkedTitleId(routeTitleId);
      setDirty(false);
      setError(null);
      setSuccessMessage(null);
    }
    setPublisherConfirmed(false);
    setHandoffLoading(true);
    setHandoffError(null);
    setHandoffContext(null);

    void import("./publishing/publish-handoff")
      .then(async ({ assertStudioPublishHandoffDraftSelection, loadStudioPublishHandoffAsUploadPages: load }) => {
        const loaded = chapterActor === undefined ? await load(handoffId) : await load(handoffId, undefined, chapterActor);
        if (loaded) assertStudioPublishHandoffDraftSelection(loaded, workId);
        return loaded;
      })
      .then((loaded) => {
        if (
          handoffGenerationRef.current !== generation ||
          !mountedRef.current ||
          currentScopeRef.current.workId !== workId
        ) return;
        if (!loaded || (loaded.chapter && (workId || loaded.chapter.ownerId !== currentScopeRef.current.authUserId))) {
          throw new Error(frozenStatus2Text("studio.frozenStatus2.pub.handoffNotFound", "전달받은 원고를 찾지 못했어요. 편집기에서 게시 화면으로 다시 보내 주세요."));
        }
        const handoffPages = loaded.pages.map((page) => ({
          id: uid(),
          src: page.src,
          width: page.width,
          height: page.height,
          name: page.name,
          source: null,
          outputByteLength: studioDataUrlByteLength(page.src),
          outputFormat: "stored" as const,
        }));
        setPages(handoffPages);
        setCoverPageId(handoffPages[0]?.id ?? null);
        setCoverFocalX(0.5);
        setCoverFocalY(0.5);
        setTitle(loaded.title);
        if (loaded.chapter) setDirective({ ...initialDirective(), visibility: "private", allowRemix: false, searchIndexing: false });
        if (loaded.chapter?.aiAssisted) setCommunityMetadata({ ...initialCommunityMetadata(), provenance: "ai_assisted" });
        setDirty(true);
        setError(null);
        setSuccessMessage(null);
        setHandoffContext({
          id: handoffId,
          pageCount: loaded.pages.length,
          draftChoice: loaded.draftChoice,
          sourceWorkId: loaded.sourceWorkId,
        });
        setHandoffError(null);
      })
      .catch((cause) => {
        if (
          handoffGenerationRef.current !== generation ||
          !mountedRef.current ||
          currentScopeRef.current.workId !== workId
        ) return;
        setHandoffError(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.handoffLoadFailed", "편집기에서 전달한 원고를 불러오지 못했어요."));
      })
      .finally(() => {
        if (
          handoffGenerationRef.current === generation &&
          mountedRef.current &&
          currentScopeRef.current.workId === workId
        ) {
          setHandoffLoading(false);
        }
      });

    return () => {
      if (handoffGenerationRef.current === generation) {
        handoffGenerationRef.current += 1;
      }
    };
  }, [
    handoffId, chapterActor,
    hydrationScopeCurrent,
    hydrationStatus,
    routeChallengeId,
    routeSeriesId,
    routeTitleId,
    workId,
  ]);

  useEffect(() => {
    if (
      !workId ||
      !authUserId ||
      hydrationStatus !== "ready" ||
      saving ||
      !sharedMeta ||
      !hydratedScope ||
      !isStudioUploadHydrationScopeCurrent(hydratedScope, currentScopeRef.current)
    ) {
      return;
    }
    const expectedMeta = sharedMeta;
    const scope = hydratedScope;
    let generation = 0;
    let activeController: AbortController | null = null;
    const failClosed = (message: string) => {
      setPublisherConfirmed(false);
      setWorkRevision(undefined);
      setHydratedScope(null);
      setSharedMeta(null);
      setHydrationStatus("error");
      setHydrationError(message);
    };
    const revalidate = async () => {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      const requestGeneration = generation + 1;
      generation = requestGeneration;
      try {
        const fresh = await getStudioSharedDocumentMeta(workId, controller.signal);
        if (
          controller.signal.aborted ||
          requestGeneration !== generation ||
          !isStudioUploadPublishScopeCurrent(
            scope,
            currentScopeRef.current,
            mountedRef.current,
          )
        ) {
          return;
        }
        assertStudioUploadSharedMetaUnchanged(expectedMeta, fresh);
      } catch (cause) {
        if (
          controller.signal.aborted ||
          requestGeneration !== generation ||
          !isStudioUploadPublishScopeCurrent(
            scope,
            currentScopeRef.current,
            mountedRef.current,
          )
        ) {
          return;
        }
        failClosed(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.permissionRecheckFailed", "공동 문서 권한을 다시 확인하지 못했어요. 작품을 다시 불러와 주세요."));
      }
    };
    const onFocus = () => void revalidate();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void revalidate();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      generation += 1;
      activeController?.abort();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [authUserId, hydratedScope, hydrationStatus, saving, sharedMeta, workId]);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    async function loadContext() {
      const next: PublishContext = {};
      if (linkedSeriesId) {
        try {
          const series = await getSeries(linkedSeriesId, controller.signal);
          if (!alive) return;
          const maxEpisode = series.episodeList.reduce(
            (maximum, episode) => Math.max(maximum, episode.episodeNo ?? 0),
            0,
          );
          next.series = {
            id: series.id,
            title: series.title,
            nextEpisodeNo: maxEpisode + 1,
          };
        } catch {
          // Context is informative; save remains available when the banner request fails.
        }
      }
      if (linkedChallengeId) {
        try {
          const challenge = await getChallenge(linkedChallengeId, controller.signal);
          if (!alive) return;
          next.challenge = {
            id: challenge.id,
            title: challenge.title,
            theme: challenge.theme,
            startsAt: challenge.startsAt,
            endsAt: challenge.endsAt,
          };
        } catch {
          // Context is informative; server validation remains authoritative.
        }
      }
      if (alive) setPublishContext(next);
    }
    void loadContext();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [linkedChallengeId, linkedSeriesId]);

  function clearHandoffQueryParam() {
    const current = handoffQueryRef.current;
    if (!handoffId || current.params.get("handoff") !== handoffId) return;
    handoffGenerationRef.current += 1;
    setHandoffLoading(false);
    setHandoffError(null);
    setHandoffContext(null);
    const next = new URLSearchParams(current.params);
    next.delete("handoff");
    current.setParams(next, { replace: true });
  }

  function markChanged() {
    setDirty(true);
    setFailedSaveAttempt(null);
    setPublisherConfirmed(false);
    setError(null);
    setRecoveryError(null);
    setSuccessMessage(null);
    if (workId && publishResult) {
      navigate(buildStudioPublishResultHref(workId), { replace: true });
    }
  }

  function leavePublishResult(nextStep: CommandStep) {
    setStep(nextStep);
    setFailedSaveAttempt(null);
    setError(null);
    setRecoveryError(null);
    setSuccessMessage(null);
    if (workId) {
      navigate(buildStudioPublishResultHref(workId), { replace: true });
    }
  }

  async function onPickImages(event: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (mutationLocked || files.length === 0) return;
    if (pages.length + files.length > MAX_PAGES) {
      setError(frozenStatus2Text("studio.frozenStatus2.pub.maxPages", { max: MAX_PAGES }, "이미지는 최대 {max}장까지 올릴 수 있어요."));
      return;
    }
    try {
      assertStudioUploadSourceBatch(files);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.imageSizeCheckFailed", "이미지 원본 크기를 확인하지 못했어요."));
      return;
    }
    setLoadingFiles(true);
    setError(null);
    setSuccessMessage(null);
    const fileScope = { authUserId, workId };
    const isFileScopeCurrent = () =>
      mountedRef.current &&
      currentScopeRef.current.authUserId === fileScope.authUserId &&
      currentScopeRef.current.workId === fileScope.workId;
    try {
      const next: UploadPage[] = [];
      const navigatorWithMemory = navigator as Navigator & { deviceMemory?: number };
      const maximumPixels = selectStudioUploadDecodedPixelLimit({
        coarsePointer: window.matchMedia?.("(pointer: coarse)").matches ?? false,
        deviceMemoryGb: navigatorWithMemory.deviceMemory,
      });
      for (const file of files) {
        const inspected = await inspectStudioUploadSourceImage(file, maximumPixels);
        if (!isFileScopeCurrent()) return;
        const scaled = await downscaleImageFile(file, 1600, 0.88);
        if (!isFileScopeCurrent()) return;
        next.push({
          id: uid(),
          src: scaled.src,
          width: scaled.width,
          height: scaled.height,
          name: file.name,
          source: {
            width: inspected.width,
            height: inspected.height,
            byteLength: file.size,
            format: inspected.format,
          },
          outputByteLength: studioDataUrlByteLength(scaled.src),
          outputFormat: "webp",
        });
      }
      if (!isFileScopeCurrent()) return;
      setPages((current) => [...current, ...next]);
      if (!coverPageId && pages.length === 0 && next[0]) {
        setCoverPageId(next[0].id);
        setCoverFocalX(0.5);
        setCoverFocalY(0.5);
      }
      if (handoffId && handoffContext?.id !== handoffId) clearHandoffQueryParam();
      markChanged();
      if (!title.trim() && next[0]) {
        const base = next[0].name.replace(/\.[^.]+$/u, "").trim();
        if (base) setTitle(base.slice(0, 80));
      }
    } catch (cause) {
      if (isFileScopeCurrent()) {
        setError(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.imageLoadFailed", "이미지를 불러오지 못했어요."));
      }
    } finally {
      if (isFileScopeCurrent()) setLoadingFiles(false);
    }
  }

  function movePage(id: string, direction: -1 | 1) {
    if (mutationLocked) return;
    setPages((current) => {
      const index = current.findIndex((page) => page.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const copy = [...current];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
    markChanged();
  }

  function removePage(id: string) {
    if (mutationLocked) return;
    const remainingPages = pages.filter((page) => page.id !== id);
    setPages(remainingPages);
    if (coverPageId === id) {
      setCoverPageId(remainingPages[0]?.id ?? null);
      setCoverFocalX(0.5);
      setCoverFocalY(0.5);
    }
    markChanged();
  }

  function selectCoverPage(id: string) {
    if (mutationLocked || coverPageId === id) return;
    setCoverPageId(id);
    setCoverFocalX(0.5);
    setCoverFocalY(0.5);
    markChanged();
  }

  function selectCoverFocalPoint(x: number, y: number) {
    if (mutationLocked || (coverFocalX === x && coverFocalY === y)) return;
    setCoverFocalX(x);
    setCoverFocalY(y);
    markChanged();
  }

  function completeSocialMetadata(
    source: CreatorPublicationDirective,
  ): CreatorPublicationDirective {
    const suggested = suggestStudioPublicationSocialMetadata(title, description);
    return normalizeCreatorPublicationDirective({
      ...source,
      socialTitle: source.socialTitle || suggested.socialTitle,
      socialDescription: source.socialDescription || suggested.socialDescription,
      canonicalSlug: source.canonicalSlug || suggested.canonicalSlug,
    });
  }

  function openDistribution() {
    if (policyEditable) {
      const completed = completeSocialMetadata(directive);
      if (JSON.stringify(completed) !== JSON.stringify(directive)) {
        setDirective(completed);
        markChanged();
      }
    }
    setStep("distribution");
  }

  function openReview() {
    if (policyEditable) {
      const completed = completeSocialMetadata(directive);
      if (JSON.stringify(completed) !== JSON.stringify(directive)) {
        setDirective(completed);
        markChanged();
      }
    }
    setStep("review");
  }

  async function handleSave(intent: SaveIntent) {
    if (publishAbortRef.current || saving || recoveryBusy || (handoffId && handoffContext?.id !== handoffId)) return;
    const handoffGeneration = handoffGenerationRef.current;
    if (intent === "publish" && !publisherConfirmed) {
      setError(frozenStatus2Text("studio.frozenStatus2.pub.confirmAccountFirst", "현재 로그인 계정과 공개 범위를 확인한 뒤 게시 확인란을 선택해 주세요."));
      setStep("review");
      return;
    }
    if (intent === "publish" && !preflight.canPublish) {
      setError(frozenStatus2Text("studio.frozenStatus2.pub.preflightFailed", "게시 사전검사의 오류를 해결한 뒤 다시 확인해 주세요."));
      setStep(resolveStudioPublicationErrorStep(preflight.errors));
      return;
    }
    const recordSaveFailure = (message: string) => {
      if (handoffGenerationRef.current !== handoffGeneration) return;
      setError(message);
      setFailedSaveAttempt({ authUserId, workId, message });
    };
    let publishScope: StudioUploadPublishScope;
    try {
      publishScope = captureStudioUploadPublishScope(authUserId, workId);
    } catch (cause) {
      recordSaveFailure(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.loginToSave", "로그인 후 저장할 수 있어요."));
      return;
    }
    let baseRevision: number | undefined;
    try {
      baseRevision = resolveStudioUploadUpdateRevision(
        publishScope,
        hydratedScope,
        hydrationStatus,
        workRevision,
      );
    } catch (cause) {
      recordSaveFailure(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.reloadWork", "기존 작품을 다시 불러와 주세요."));
      return;
    }
    const sharedMetaSnapshot = sharedMeta;
    if (publishScope.workId) {
      if (!sharedMetaSnapshot || !canEditStudioUploadSharedDocument(sharedMetaSnapshot)) {
        recordSaveFailure(frozenStatus2Text("studio.frozenStatus2.pub.cannotSaveShared", "현재 역할은 공동 원고를 저장할 수 없어요."));
        return;
      }
      if (intent === "publish" && !canPublishStudioUploadSharedDocument(sharedMetaSnapshot)) {
        recordSaveFailure(frozenStatus2Text("studio.frozenStatus2.pub.ownerOnlyVisibility", "공개 범위와 게시 상태는 작품 소유자만 변경할 수 있어요."));
        return;
      }
    }
    if (!title.trim() || pages.length === 0) {
      setError(!title.trim() ? frozenStatus2Text("studio.frozenStatus2.pub.titleRequired", "작품 제목을 입력해 주세요.") : frozenStatus2Text("studio.frozenStatus2.pub.imagesRequired", "이미지를 1장 이상 추가해 주세요."));
      setStep("content");
      return;
    }

    const pageSnapshot = pages.map((page) => ({ ...page }));
    const coverPageIndex = Math.max(0, pageSnapshot.findIndex((page) => page.id === coverPageId));
    const selectedCoverPage = pageSnapshot[coverPageIndex] ?? pageSnapshot[0];
    const coverMetadata = normalizeStudioPublicationCover({
      version: 1,
      pageIndex: coverPageIndex,
      focalX: coverFocalX,
      focalY: coverFocalY,
      aspectRatio: "3:4",
    });
    if (!selectedCoverPage || !coverMetadata) {
      setError(frozenStatus2Text("studio.frozenStatus2.pub.coverReselect", "표지 페이지와 초점 위치를 다시 선택해 주세요."));
      setStep("content");
      return;
    }
    const titleSnapshot = title.trim();
    const descriptionSnapshot = description.trim();
    const tagsSnapshot = parseStudioPublicationTags(tagsText);
    const storedDirective = readCreatorPublicationDirective(baseDoc);
    const storedCommunityMetadata = readCreatorCommunityMetadata(baseDoc, { format: "upload" });
    const ownerControlsPolicy = !publishScope.workId || sharedMetaSnapshot?.role === "owner";
    const communitySnapshot = ownerControlsPolicy
      ? communityMetadata
      : storedCommunityMetadata;
    let directiveSnapshot = ownerControlsPolicy ? directive : storedDirective;
    const requestedStatus: CreatorPublicationWorkStatus =
      intent === "draft" ? "draft" : "published";
    let effectiveStatus: CreatorPublicationWorkStatus = requestedStatus;
    if (directiveSnapshot) {
      effectiveStatus = resolveCreatorPublicationStatus(
        requestedStatus,
        directiveSnapshot,
      );
      if (
        intent === "publish" &&
        effectiveStatus === "published" &&
        directiveSnapshot.publishedAt === null
      ) {
        directiveSnapshot = markCreatorPublicationPublished(directiveSnapshot);
      }
    }
    const publishSeriesId = linkedSeriesId;
    const publishChallengeId = linkedChallengeId;
    const publishTitleId = linkedTitleId;
    const pageImages = pageSnapshot.map((page) => page.src);
    let integrityDocument: Record<string, unknown>;
    try {
      const { resolveStudioPublicationOrigin, writeStudioPublicationIntegrity } = await import(
        "./workspace/publication-integrity"
      );
      const communityDocument = writeCreatorCommunityMetadata(
        baseDoc,
        communitySnapshot,
        { format: "upload" },
      );
      const currentSource = readCreatorPublicationSource(communityDocument);
      const origin = resolveStudioPublicationOrigin({
        currentSourceKind: currentSource?.kind,
        studioHandoff: handoffContext !== null,
        sourceWorkId: handoffContext?.sourceWorkId,
      });
      if (handoffContext?.draftChoice && (baseDoc.pagesList !== undefined || baseDoc.master !== undefined)) {
        if (!Array.isArray(baseDoc.pagesList)) {
          throw new Error("편집 원본의 페이지 정보를 확인할 수 없어요. 작품을 다시 열고 원고를 보내 주세요.");
        }
        const { buildStudioPublicDraftProjection } = await import("@toonstudio/contracts/studio-public-draft-projection");
        communityDocument.publicDraftProjection = buildStudioPublicDraftProjection(
          { pagesList: baseDoc.pagesList, master: baseDoc.master },
          handoffContext.draftChoice,
          handoffContext.draftChoice === "exclude" ? { rasterOnly: true } : undefined,
        );
      }
      integrityDocument = await writeStudioPublicationIntegrity({
        document: communityDocument,
        sourceKind: origin.sourceKind,
        documentId: origin.documentId,
        disclosure: origin.disclosure,
        revisionId: publishScope.workId
          ? `upload-revision:${(baseRevision ?? 0) + 1}`
          : "upload-revision:1",
        pageImages,
        publisherActor: sharedMetaSnapshot && sharedMetaSnapshot.role !== "owner"
          ? "collaborator"
          : "owner",
        ownerApproved: intent === "publish",
        ownerUserId: authUserId,
        approvedAt: intent === "publish" ? new Date().toISOString() : null,
        toolIds: origin.toolIds,
      });
    } catch (cause) {
      recordSaveFailure(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.integrityFailed", "게시 원본의 무결성 정보를 만들지 못했어요."));
      return;
    }
    if (!isStudioUploadPublishScopeCurrent(
      publishScope,
      currentScopeRef.current,
      mountedRef.current,
    ) || handoffGenerationRef.current !== handoffGeneration) return;
    const baseDocument = writeStudioPublicationCover({
      ...integrityDocument,
      format: "upload",
      pageMeta: pageSnapshot.map((page) => ({
        width: page.width,
        height: page.height,
        name: page.name,
      })),
    }, coverMetadata);
    const documentSnapshot = directiveSnapshot
      ? writeCreatorPublicationDirective(baseDocument, directiveSnapshot)
      : baseDocument;
    const controller = new AbortController();
    const requestId = publishRequestIdRef.current + 1;
    publishRequestIdRef.current = requestId;
    publishAbortRef.current = controller;
    setSaving(true);
    setFailedSaveAttempt(null);
    setError(null);
    setSuccessMessage(null);
    try {
      const saved = await runStudioUploadPublishStages({
        scope: publishScope,
        currentScope: () => currentScopeRef.current,
        mounted: () => mountedRef.current,
        signal: controller.signal,
        downscale: () => createStudioPublicationCoverDataUrl(selectedCoverPage.src, {
          focalX: coverMetadata.focalX,
          focalY: coverMetadata.focalY,
        }),
        loadClient: async () =>
          publishScope.workId
            ? ({
                kind: "shared" as const,
                getMeta: getStudioSharedDocumentMeta,
                update: updateStudioSharedDocument,
              })
            : ({
                kind: "create" as const,
                module: await import("@/platform/creator-client"),
              }),
        mutate: async (client, cover, signal) => {
          const editableContent = {
            title: titleSnapshot,
            description: descriptionSnapshot,
            tags: tagsSnapshot,
            cover,
            pages: pageImages,
            doc: documentSnapshot,
          };
          if (publishScope.workId) {
            if (
              client.kind !== "shared" ||
              baseRevision === undefined ||
              !sharedMetaSnapshot
            ) {
              throw new Error(frozenStatus2Text("studio.frozenStatus2.pub.sharedScopeCheckFailed", "공동 문서 저장 범위를 확인하지 못했어요."));
            }
            const fresh = await client.getMeta(publishScope.workId, signal);
            assertStudioUploadPublishScope(
              publishScope,
              currentScopeRef.current,
              mountedRef.current,
              signal,
            );
            assertStudioUploadSharedMetaUnchanged(sharedMetaSnapshot, fresh);
            if (!canEditStudioUploadSharedDocument(fresh)) {
              throw new Error(frozenStatus2Text("studio.frozenStatus2.pub.permissionChanged", "공동 문서 편집 권한이 변경됐어요."));
            }
            if (intent === "publish" && !canPublishStudioUploadSharedDocument(fresh)) {
              throw new Error(frozenStatus2Text("studio.frozenStatus2.pub.ownerOnlyVisibility", "공개 범위와 게시 상태는 작품 소유자만 변경할 수 있어요."));
            }
            const patch = {
              baseRevision,
              crdtServerSequence: resolveStudioUploadSharedCrdtSaveFence(fresh),
              ...editableContent,
              ...(fresh.role === "owner"
                ? {
                    status: effectiveStatus,
                    ...(publishTitleId ? { titleId: publishTitleId } : {}),
                  }
                : {}),
            };
            assertStudioUploadJsonPayloadSize(patch);
            const response = await client.update(
              publishScope.workId,
              fresh.role,
              patch,
              signal,
            );
            return {
              workId: response.workId,
              revision: response.revision,
              updatedAt: response.updatedAt,
            };
          }
          if (client.kind !== "create") {
            throw new Error(frozenStatus2Text("studio.frozenStatus2.pub.createClientCheckFailed", "새 작품 게시 클라이언트를 확인하지 못했어요."));
          }
          const payload = {
            ...editableContent,
            format: "upload" as const,
            titleId: publishTitleId ?? undefined,
            status: requestedStatus,
            seriesId: publishSeriesId ?? undefined,
            challengeId: publishChallengeId ?? undefined,
          };
          assertStudioUploadJsonPayloadSize(payload);
          const work = await client.module.createWork(payload, signal);
          return {
            workId: work.id,
            revision: validateStudioUploadSavedWork(work, publishScope, undefined),
            updatedAt: undefined,
          };
        },
      });
      assertStudioUploadPublishScope(publishScope, currentScopeRef.current, mountedRef.current, controller.signal);
      const nextMeta = publishScope.workId && sharedMetaSnapshot && saved.updatedAt
        ? advanceStudioUploadSharedMetaAfterSave(sharedMetaSnapshot, {
            workId: saved.workId,
            revision: saved.revision ?? sharedMetaSnapshot.revision,
            updatedAt: saved.updatedAt,
          }) : null;
      if (saved.revision !== undefined) setWorkRevision(saved.revision);
      if (nextMeta) setSharedMeta(nextMeta);
      if (handoffGenerationRef.current !== handoffGeneration) return;
      setBaseDoc(documentSnapshot);
      if (ownerControlsPolicy) {
        setCommunityMetadata(communitySnapshot);
        if (directiveSnapshot) setDirective(directiveSnapshot);
      }
      setDirty(false);
      setFailedSaveAttempt(null);
      setConfirmedSaveReceipt({
        authUserId: publishScope.authUserId,
        savedWorkId: saved.workId,
        sourceWorkId: publishScope.workId,
        revision: saved.revision ?? sharedMetaSnapshot?.revision ?? null,
      });
      setPublisherConfirmed(false);
      if (handoffId) {
        try {
          const { acquireStudioPublishHandoffRepository } = await import("./publishing/publish-handoff");
          await acquireStudioPublishHandoffRepository().remove(handoffId);
        } catch {
          // 서버 저장은 이미 성공했다. 인계 원고는 24시간 만료 정리가 있으므로 게시 결과 이동을 막지 않는다.
        }
      }
      if (
        controller.signal.aborted || handoffGenerationRef.current !== handoffGeneration ||
        !isStudioUploadPublishScopeCurrent(publishScope, currentScopeRef.current, mountedRef.current)
      ) return;
      const resultKind = resolveStudioPublishResultKind(intent, effectiveStatus, directiveSnapshot);
      const resultHref = buildStudioPublishResultHref(saved.workId, resultKind);
      if (nextMeta) {
        if (nextMeta.role === "owner" && intent === "publish") {
          navigate(resultHref);
          return;
        }
        if (handoffId) clearHandoffQueryParam();
        setSuccessMessage(frozenStatus2Text("studio.frozenStatus2.pub.draftSaved", { revision: nextMeta.revision }, "초안을 버전 #{revision}(으)로 안전하게 저장했어요."));
      } else {
        navigate(resultHref, { replace: true });
      }
    } catch (cause) {
      if (
        !controller.signal.aborted &&
        !isStudioUploadPublishScopeInvalidatedError(cause) &&
        isStudioUploadPublishScopeCurrent(
          publishScope,
          currentScopeRef.current,
          mountedRef.current,
        )
      ) {
        if (
          publishScope.workId &&
          (isStudioUploadSharedAccessChangedError(cause) ||
            isStudioSharedDocumentAccessError(cause) ||
            isStudioSharedDocumentRevisionConflictError(cause))
        ) {
          setWorkRevision(undefined);
          setHydratedScope(null);
          setSharedMeta(null);
          setHydrationStatus("error");
          setHydrationError(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.sharedPermissionOrVersion", "공동 문서 권한 또는 버전이 변경됐어요. 다시 불러와 주세요."));
          setError(null);
        } else {
          recordSaveFailure(cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.saveFailed", "저장에 실패했어요."));
        }
      }
    } finally {
      if (publishAbortRef.current === controller) publishAbortRef.current = null;
      if (
        requestId === publishRequestIdRef.current &&
        isStudioUploadPublishScopeCurrent(
          publishScope,
          currentScopeRef.current,
          mountedRef.current,
        )
      ) {
        setSaving(false);
      }
    }
  }

  async function handleMakePrivate() {
    if (!workId || recoveryBusy || saving) return;
    let recovery: typeof import("./publishing/publish-recovery");
    try {
      recovery = await import("./publishing/publish-recovery");
    } catch {
      setRecoveryError(frozenStatus2Text("studio.frozenStatus2.pub.recoveryLoadFailed", "비공개 전환 기능을 불러오지 못했어요. 다시 시도해 주세요."));
      return;
    }
    const request = recovery.studioPublishRecoveryRequest({
      title,
      scheduled: publishResult === "scheduled",
    });
    if (!(await confirmStudioDestructiveAction(request))) return;

    recoveryAbortRef.current?.abort();
    const controller = new AbortController();
    recoveryAbortRef.current = controller;
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      const result = await recovery.makeStudioPublishedWorkPrivate({
        workId,
        signal: controller.signal,
      });
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        currentScopeRef.current.workId !== workId
      ) return;
      recordStudioDestructiveOutcome({
        request,
        outcome: "committed",
        detail: publishResult === "scheduled" ? frozenStatus2Text("studio.frozenStatus2.pub.cancelScheduled", "게시 예약을 취소하고 비공개 초안으로 전환했어요.") : frozenStatus2Text("studio.frozenStatus2.pub.recordMadePrivate", "공개 작품을 비공개 초안으로 전환했어요."),
      });
      setDirective(result.directive);
      setBaseDoc(result.doc);
      if (Number.isSafeInteger(result.work.revision)) {
        setWorkRevision(result.work.revision);
      }
      setDirty(false);
      setFailedSaveAttempt(null);
      if (authUserId) {
        setConfirmedSaveReceipt({
          authUserId,
          savedWorkId: workId,
          sourceWorkId: workId,
          revision: Number.isSafeInteger(result.work.revision) ? result.work.revision : (workRevision ?? null),
        });
      }
      setPublisherConfirmed(false);
      setSuccessMessage(publishResult === "scheduled" ? frozenStatus2Text("studio.frozenStatus2.pub.cancelScheduled", "게시 예약을 취소하고 비공개 초안으로 전환했어요.") : frozenStatus2Text("studio.frozenStatus2.pub.successMadePrivate", "작품을 비공개 초안으로 전환했어요."));
      navigate(buildStudioPublishResultHref(workId, "private"), { replace: true });
      setHydrationAttempt((attempt) => attempt + 1);
    } catch (cause) {
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        currentScopeRef.current.workId !== workId
      ) return;
      const message = cause instanceof Error ? cause.message : frozenStatus2Text("studio.frozenStatus2.pub.makePrivateFailed", "비공개 전환에 실패했어요.");
      recordStudioDestructiveOutcome({
        request,
        outcome: "failed",
        detail: message,
      });
      setRecoveryError(message);
      setFailedSaveAttempt({ authUserId, workId, message });
    } finally {
      if (recoveryAbortRef.current === controller) {
        recoveryAbortRef.current = null;
      }
      if (
        mountedRef.current &&
        currentScopeRef.current.workId === workId
      ) {
        setRecoveryBusy(false);
      }
    }
  }

  const currentStepIndex = COMMAND_STEPS.findIndex((candidate) => candidate.id === step);
  const savingBusyLabel = frozenStatus2Text("studio.frozenStatus2.pub.savingBusy", "저장 중…");
  const persistenceStatus = deriveStudioPublishingPersistenceStatus({
    authUserId, workId, pageCount: pages.length, title, description, tagsText,
    hasHandoffContext: handoffContext !== null, dirty, saving, recoveryBusy, hydrating,
    loadingFiles, handoffLoading, hydrationStatus, hydrationScopeCurrent,
    hasHydratedScope: hydratedScope !== null, handoffError, workRevision,
    confirmedSaveReceipt, failedSaveAttempt,
  });
  const primaryDisabled =
    !loggedIn ||
    publishLocked ||
    saving ||
    loadingFiles ||
    (step === "review" && (!preflight.canPublish || !publisherConfirmed));
  const cover = coverPreview ?? coverPage?.src ?? null;
  const conversionSummary = summarizeStudioUploadConversion(
    pages.map((page) => ({
      source: page.source,
      output: {
        width: page.width,
        height: page.height,
        byteLength: page.outputByteLength,
        format: page.outputFormat,
      },
    })),
  );
  const receiptDetails = useMemo(() => ({
    title: title.trim(),
    visibility: directive.visibility,
    publishedAt: directive.publishedAt ?? directive.scheduledAt,
    pages: pages.map((page) => ({
      name: page.name,
      width: page.width,
      height: page.height,
    })),
    source: readCreatorPublicationSource(baseDoc),
    community: projectStudioPublishReceiptCommunity(communityMetadata),
    rights: {
      comments: directive.comments,
      allowRemix: directive.allowRemix,
      searchIndexing: directive.searchIndexing,
      contentRating: directive.contentRating,
    },
    preflight: {
      errors: preflight.errors.length,
      warnings: preflight.warnings.length,
    },
  }), [
    baseDoc,
    communityMetadata,
    directive,
    pages,
    preflight.errors.length,
    preflight.warnings.length,
    title,
  ]);

  // 게시 후 판정 가시화 — 게시 직후에는 "검토 중"이 기본 상태이고, 다음
  // 피드백·판단 시점은 모델이 보장한다(챌린지는 기간 상한이 판정 시점).
  // 서버 판정 상태 API가 붙으면 status·nextFeedbackAt만 교체하면 된다.
  const publishVerdict = useMemo<PublishVerdictInput | null>(() => {
    if (publishResult !== "published" && publishResult !== "scheduled") return null;
    const challenge = publishContext.challenge ?? null;
    return {
      kind: challenge ? "challenge" : "publish",
      status: "in-review",
      submittedAt: receiptDetails.publishedAt ?? new Date().toISOString(),
      caps: challenge
        ? { periodStart: challenge.startsAt ?? null, periodEnd: challenge.endsAt ?? null }
        : null,
    };
  }, [publishContext.challenge, publishResult, receiptDetails.publishedAt]);

  /** 아직 손대지 않은 빈 화면. 이때 저장 상태는 하단 도크만 알린다. */
  const untouched = !workId && pages.length === 0 && !dirty && !saving;
  const chooseManuscript = () => {
    if (step === "content") pickInputRef.current?.click();
    else setStep("content");
  };

  return (
    <div data-creator-workflow="publish" data-route-ready="studio-publish">
      <Container size="wide" className={STUDIO_UPLOAD_CONTAINER_CLASS}>
      <SceneHead
        scene="printing"
        size="strip"
        title={workId ? "작품 수정" : "연재"}
        titleId="studio-publish-title"
        action={pages.length === 0 ? { label: "원고 고르기", icon: ImagePlus, disabled: mutationLocked, onSelect: chooseManuscript } : undefined}
        moreLabel="더보기"
        more={[
          ...(pages.length > 0 ? [{ label: "올리기", icon: Send, onSelect: () => setStep(COMMAND_STEPS[COMMAND_STEPS.length - 1]?.id ?? step) }] : []),
          { label: "작업실로 돌아가기", icon: ArrowLeft, to: "/studio" }, ...(pages.length === 0 ? [{ label: "새 작품 만들기", icon: Plus, to: "/create" }] : []),
          ...(!workId
            ? [{ label: "컷툰 스튜디오로 전환", icon: PenLine, to: buildStudioHref({ seriesId: linkedSeriesId, challengeId: linkedChallengeId, titleId: linkedTitleId }) }]
            : []),
        ]}
      />

      <PageExtra>
        <dl className="studio-publish-head-stats flex gap-3 text-sm">
          <div className="flex items-baseline gap-1">
            <dt>페이지</dt>
            <dd className="numeral font-semibold">{pages.length}</dd>
          </div>
          <div className="flex items-baseline gap-1">
            <dt>검사</dt>
            <dd className={cn("font-semibold", pages.length === 0 ? "" : preflight.errors.length ? "text-bad" : "text-good")}>
              {pages.length === 0 ? "준비 전" : `오류 ${preflight.errors.length}건`}
            </dd>
          </div>
        </dl>
        <PublishSurfaceGuide surface="studio" />
        {!loggedIn && <p className="m-0 text-sm text-fg-2">지금 준비하고, 저장·게시는 로그인 뒤에 해요.</p>}
        <p className="m-0 text-xs text-fg-2">PNG·JPG·WebP, 최대 {MAX_PAGES}장 · 표지 페이지와 3:4 초점을 직접 고를 수 있어요.</p>
      </PageExtra>

      <StudioPublishContextBanner context={publishContext} />
      {handoffLoading ? (
        <div
          className="mb-4 flex items-center gap-2 rounded-xl border border-accent/35 bg-accent/8 px-3 py-2 text-sm text-fg-2"
          role="status"
          aria-busy="true"
        >
          <StudioPublishBusyBar />
          {frozenStatus2Text("studio.frozenStatus2.pub.handoffChecking", "편집기에서 전달한 원고를 확인하고 있어요…")}
        </div>
      ) : null}
      {handoffError ? (
        <div
          className="mb-4 rounded-xl border border-bad/40 bg-bad/10 px-3 py-3"
          role="alert"
        >
          <p className="text-sm font-semibold text-fg">{frozenStatus2Text("studio.frozenStatus2.pub.handoffHeadingFailed", "게시 원고를 불러오지 못했어요")}</p>
          <p className="mt-1 text-sm leading-relaxed text-fg-2">{handoffError}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link
              href="/studio"
              className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
            >
              <PenLine size={14} aria-hidden /> 편집기로 돌아가기
            </Link>
            <StudioPublishingHandoffDismissButton onDismiss={clearHandoffQueryParam} />
          </div>
        </div>
      ) : null}
      {handoffContext && !handoffLoading ? (
        <StudioPublishingHandoffReceived handoff={handoffContext} loggedIn={loggedIn} />
      ) : null}

      {error && (
        <div className="mb-4 rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad" role="alert">
          {error}
        </div>
      )}
      {successMessage && (
        <div className="mb-4 rounded-xl border border-good/40 bg-good/10 px-3 py-2 text-sm text-good" role="status" aria-live="polite">
          {successMessage}
        </div>
      )}
      {workId && publishResult ? (
        <StudioPublishResultReceipt
          kind={publishResult}
          workId={workId}
          revision={workRevision}
          environment={publishEnvironment}
          details={receiptDetails}
          verdict={publishVerdict}
          onContinueEditing={() => leavePublishResult("content")}
          onReviewSettings={() => leavePublishResult("distribution")}
          onMakePrivate={() => void handleMakePrivate()}
          recoveryBusy={recoveryBusy}
          recoveryError={recoveryError}
        />
      ) : null}
      {hydrating && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-line bg-card/60 px-3 py-2 text-sm text-fg-2" role="status" aria-busy="true">
          <StudioPublishBusyBar />
          {frozenStatus2Text("studio.frozenStatus2.pub.hydratingExisting", "기존 작품과 게시 정책을 불러오는 중…")}
        </div>
      )}
      {workId && hydrationStatus === "error" && (
        <div className="mb-4 rounded-xl border border-bad/40 bg-bad/10 px-3 py-3" role="alert">
          <p className="text-sm font-semibold text-fg">{frozenStatus2Text("studio.frozenStatus2.pub.hydrationHeadingFailed", "게시 작업공간을 열지 못했어요")}</p>
          <p className="mt-1 text-sm leading-relaxed text-fg-2">
            {hydrationError ?? frozenStatus2Text("studio.frozenStatus2.pub.reloadFallback", "작품을 다시 불러와 주세요.")}
          </p>
          {dirty && (
            <p className="mt-2 text-xs leading-relaxed text-warn">{frozenStatus2Text("studio.frozenStatus2.pub.unsavedPreserved", "화면의 미저장 변경은 보존되어 있어요. 다시 불러오면 서버 원고로 교체돼요.")}</p>
          )}
          <button
            type="button"
            disabled={!loggedIn || saving}
            className={buttonClass({ size: "sm", variant: "outline", className: "mt-3 min-h-11 gap-1.5" })}
            onClick={() => {
              void (async () => {
                if (dirty && !(await confirmStudioDestructiveAction(studioDiscardLocalChangesRequest()))) return;
                setHydrationAttempt((attempt) => attempt + 1);
              })();
            }}
          >
            <RefreshCw size={14} /> 다시 불러오기
          </button>
        </div>
      )}

      {/* 단계·저장 상태의 원본은 스텝퍼와 하단 액션 도크가 쓰는 값(step·dirty·saving)이다. 같은 안내가 도크에도 있어 빈 화면에서는 감춘다. */}
      <div
        aria-label="게시 진행 요약"
        hidden={untouched}
        className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-line bg-card/35 px-3 py-2.5 text-xs"
      >
        <span className="font-semibold text-fg tabular-nums">
          {currentStepIndex + 1}/{COMMAND_STEPS.length} · {COMMAND_STEPS[currentStepIndex]?.label}
        </span>
        <StudioPublishingPersistenceSummaryStatus status={persistenceStatus} savingLabel={savingBusyLabel} />
      </div>

      <StudioPublishVisualStepper
        step={step}
        currentStepIndex={currentStepIndex}
        workspaceLocked={workspaceLocked}
        pageCount={pages.length}
        visibilityText={visibilityLabel(directive)}
        errorCount={preflight.errors.length}
        warningCount={preflight.warnings.length}
        onSelectStep={setStep}
      />

      {step === "content" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={pages.length === 0 ? "sr-only" : "text-base font-bold text-fg"}>원고 이미지</h2>
              <label hidden={pages.length === 0} className={cn(pages.length > 0 && buttonClass({ size: "sm", variant: "outline", className: "ml-auto min-h-11 gap-1.5" }), mutationLocked && "pointer-events-none opacity-60")}>
                {loadingFiles ? <StudioPublishBusyBar /> : <ImagePlus size={14} />}
                이미지 추가
                <input
                  ref={pickInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  className="sr-only"
                  disabled={mutationLocked}
                  onChange={onPickImages}
                />
              </label>
            </div>

            {pages.length === 0 ? (
              <StudioPublishEmptyDropzone mutationLocked={mutationLocked} onPickImages={onPickImages} />
            ) : (
              <ol aria-label="원고 이미지 목록" className={cn("mt-4", STUDIO_UPLOAD_PAGE_LIST_CLASS)}>
                {pages.map((page, index) => (
                  <li key={page.id} className={STUDIO_UPLOAD_PAGE_ROW_CLASS}>
                    <span className="numeral grid size-8 shrink-0 place-items-center rounded-lg bg-raised text-xs font-bold text-fg-2">{index + 1}</span>
                    <img src={page.src} alt="" className="h-20 w-14 shrink-0 rounded-lg border border-line object-cover" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-fg">{page.name}</span>
                      <span className="numeral mt-1 block text-xs text-fg-3">
                        {page.source
                          ? `${page.source.width} × ${page.source.height}px · ${formatStudioUploadBytes(page.source.byteLength)} → ${page.width} × ${page.height}px WebP · ${formatStudioUploadBytes(page.outputByteLength)}`
                          : `${page.width} × ${page.height}px · 저장된 게시본`}
                      </span>
                    </span>
                    <span className={cn(STUDIO_UPLOAD_PAGE_CONTROLS_CLASS, "grid-cols-4")}>
                      <button
                        type="button"
                        className={cn(
                          STUDIO_UPLOAD_PAGE_CONTROL_CLASS,
                          coverPage?.id === page.id && "border-accent/60 bg-accent/10 text-accent",
                        )}
                        disabled={mutationLocked}
                        aria-pressed={coverPage?.id === page.id}
                        onClick={() => selectCoverPage(page.id)}
                        aria-label={`${index + 1}번째 이미지를 표지로 선택`}
                        title="표지로 선택"
                      >
                        <Star size={14} className={cn(coverPage?.id === page.id && "fill-current")} aria-hidden />
                      </button>
                      <button type="button" className={STUDIO_UPLOAD_PAGE_CONTROL_CLASS} disabled={mutationLocked || index === 0} onClick={() => movePage(page.id, -1)} aria-label={`${index + 1}번째 이미지를 위로 이동`}><ArrowUp size={14} /></button>
                      <button type="button" className={STUDIO_UPLOAD_PAGE_CONTROL_CLASS} disabled={mutationLocked || index === pages.length - 1} onClick={() => movePage(page.id, 1)} aria-label={`${index + 1}번째 이미지를 아래로 이동`}><ArrowDown size={14} /></button>
                      <button type="button" className={cn(STUDIO_UPLOAD_PAGE_CONTROL_CLASS, "text-bad")} disabled={mutationLocked} onClick={() => removePage(page.id)} aria-label={`${index + 1}번째 이미지 삭제`}><Trash2 size={14} /></button>
                    </span>
                  </li>
                ))}
              </ol>
            )}

            {coverPage ? (
              <StudioPublishCoverFocalPreview
                coverSrc={coverPreview ?? coverPage.src}
                coverPageName={coverPage.name}
                title={title}
                focalX={coverFocalX}
                focalY={coverFocalY}
              >
                <div role="group" aria-label="표지 초점 위치" className="mt-3 grid w-fit grid-cols-3 gap-1.5">
                  <StudioPublishCoverFocalButtons
                    focalX={coverFocalX}
                    focalY={coverFocalY}
                    disabled={mutationLocked}
                    onSelect={selectCoverFocalPoint}
                  />
                </div>
              </StudioPublishCoverFocalPreview>
            ) : null}
          </section>

          <section className="min-w-0 lg:pl-4">
            <h2 className="text-base font-bold text-fg">작품 정보</h2>
            <div className="mt-4 space-y-3">
              <label className="block text-xs text-fg-2">
                제목 <span className="text-bad">*</span>
                <input
                  value={title}
                  maxLength={120}
                  disabled={mutationLocked}
                  onChange={(event) => { setTitle(event.target.value); markChanged(); }}
                  className="mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-fg outline-none focus:border-accent/55 focus-visible:ring-2 focus-visible:ring-accent/35 disabled:opacity-60"
                  placeholder="작품 제목"
                />
              </label>
              <SiteDisclosure title="소개·태그" bodyClassName="space-y-3">
                <label className="block text-xs text-fg-2">
                  작품 소개
                  <textarea
                    value={description}
                    maxLength={1000}
                    rows={5}
                    disabled={mutationLocked}
                    onChange={(event) => { setDescription(event.target.value); markChanged(); }}
                    className="mt-1 w-full resize-y rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm text-fg outline-none focus:border-accent/55 focus-visible:ring-2 focus-visible:ring-accent/35 disabled:opacity-60"
                    placeholder="장르, 분위기, 이번 화의 내용을 소개해 주세요."
                  />
                  <span className="numeral mt-1 block text-right text-xs text-fg-3">{description.length}/1000</span>
                </label>
                <label className="block text-xs text-fg-2">
                  태그 · 최대 8개
                  <input
                    value={tagsText}
                    disabled={mutationLocked}
                    onChange={(event) => { setTagsText(event.target.value); markChanged(); }}
                    className="mt-1 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-fg outline-none focus:border-accent/55 focus-visible:ring-2 focus-visible:ring-accent/35 disabled:opacity-60"
                    placeholder="일상, 코미디, 로맨스"
                  />
                </label>
              </SiteDisclosure>
            </div>
          </section>
        </div>
      )}

      {step === "distribution" && (
        <div>
          {!policyEditable && (
            <div className="mb-4 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-fg-2">
              공동 편집자는 원고를 저장할 수 있지만, 공개 범위와 예약, 독자 정책은 소유자만 바꿀 수 있어요.
            </div>
          )}
          <StudioPublicationControls
            directive={directive}
            title={title}
            description={description}
            cover={cover}
            preflight={preflight}
            disabled={mutationLocked || !policyEditable}
            onChange={(next) => { setDirective(next); markChanged(); }}
          />
          <StudioPublicationRightsControls
            metadata={communityMetadata}
            issues={preflight.issues}
            published={Boolean(workId)}
            disabled={mutationLocked || !policyEditable}
            onChange={(next) => {
              setCommunityMetadata(next);
              markChanged();
            }}
          />
        </div>
      )}

      {step === "review" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <StudioPublishSmartphonePreview
            readingModeLabel={
              directive.readingMode === "vertical"
                ? "세로 스크롤"
                : directive.readingDirection === "rtl"
                  ? "페이지 · 우→좌"
                  : "페이지 · 좌→우"
            }
            pageCount={pages.length}
            errorCount={preflight.errors.length}
            warningCount={preflight.warnings.length}
          >
            {pages.length === 0 ? (
              <div className="grid min-h-80 place-items-center text-sm text-fg-3">{frozenStatus2Text("studio.frozenStatus2.pub.noPagesToShow", "표시할 원고가 없어요.")}</div>
            ) : directive.readingMode === "vertical" ? (
              pages.map((page) => <img key={page.id} src={page.src} alt={`${title || "작품"} ${page.name}`} className="block h-auto w-full" />)
            ) : (
              <div className="relative">
                <img src={pages[0].src} alt={`${title || "작품"} 첫 페이지`} className="block h-auto w-full" />
                <span className="absolute bottom-3 right-3 rounded-full bg-canvas/85 px-2.5 py-1 text-xs font-semibold text-fg">1 / {pages.length}</span>
              </div>
            )}
          </StudioPublishSmartphonePreview>

          <aside className="grid gap-4 md:grid-cols-2 lg:grid-cols-1">
            <StudioPublishAccountReviewCard
              identity={publisherIdentity}
              environment={publishEnvironment}
              visibility={directive.visibility}
              confirmed={publisherConfirmed}
              onConfirmedChange={setPublisherConfirmed}
              disabled={workspaceLocked || saving || publishLocked}
            />
            <section className="rounded-2xl border border-line bg-panel/35 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-fg"><ShieldCheck size={15} className="text-accent" /> 게시 요약</h2>
              <dl className="mt-3 divide-y divide-line text-sm">
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">공개 범위</dt><dd className="flex items-center gap-1.5 font-medium text-fg">{directive.visibility === "public" ? <Globe2 size={13} /> : directive.visibility === "unlisted" ? <Link2 size={13} /> : <LockKeyhole size={13} />}{visibilityLabel(directive)}</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">공개 시점</dt><dd className="font-medium text-fg">{scheduleLabel(directive)}</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">댓글</dt><dd className="font-medium text-fg">{directive.comments === "open" ? "허용" : "새 댓글 차단"}</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">리믹스</dt><dd className="font-medium text-fg">{directive.allowRemix ? "허용" : "차단"}</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">독자 등급</dt><dd className="font-medium text-fg">{directive.contentRating === "all" ? "전체 이용" : directive.contentRating === "teen" ? "청소년 주의" : "성인 대상"}</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">제작 방식</dt><dd className="font-medium text-fg">{communityMetadata.provenance === "human" ? "직접 제작" : communityMetadata.provenance === "ai_assisted" ? "AI 보조 사용" : communityMetadata.provenance === "agent_assisted" ? "AI 에이전트 협업" : communityMetadata.provenance === "ai_generated" ? "AI 생성 중심" : "혼합 제작"}</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">다운로드</dt><dd className="font-medium text-fg">독자 다운로드 {communityMetadata.downloadAllowed ? "허용" : "비허용"}</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">AI 학습</dt><dd className="min-w-0"><CreatorAiTrainingBadgeFor community={communityMetadata} variant="detail" /></dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">표지</dt><dd className="font-medium text-fg">{coverPage?.name ?? "미선택"} · 3:4 크롭</dd></div>
              </dl>
            </section>
            <section className="rounded-2xl border border-line bg-panel/35 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-fg"><ImagePlus size={15} className="text-accent" /> 원본 → 게시본 변환</h2>
              <dl className="mt-3 divide-y divide-line text-sm">
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">페이지</dt><dd className="font-medium text-fg">{conversionSummary.pageCount}장 · 변환 {conversionSummary.transformedPageCount}장</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">원본 용량</dt><dd className="font-medium text-fg">{formatStudioUploadBytes(conversionSummary.sourceByteLength)}</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">게시본 용량</dt><dd className="font-medium text-fg">{formatStudioUploadBytes(conversionSummary.outputByteLength)}</dd></div>
                <div className="flex items-start gap-3 py-2.5"><dt className="w-20 shrink-0 text-fg-3">출력 규칙</dt><dd className="font-medium leading-relaxed text-fg">원고 최대 1600px · WebP 품질 88 · 원고 크롭 없음 · 표지만 3:4 크롭</dd></div>
              </dl>
              {conversionSummary.sourceByteLength === null ? (
                <p className="mt-2 text-xs leading-relaxed text-fg-3">기존 저장본은 원본 파일 용량을 다시 추정하지 않고 지금 게시본을 그대로 둬요.</p>
              ) : null}
            </section>
            <StudioPublishingPreflightPanel
              preflight={preflight}
              hasRightsBom={rightsBomData.rightsBomItems.length > 0 || rightsBomData.rightsBomReceipts.length > 0}
            />
          </aside>
        </div>
      )}
      <div className={cn("mt-5", STUDIO_UPLOAD_ACTION_DOCK_CLASS)}>
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-fg-3">
          <StudioPublishingPersistenceDockStatus status={persistenceStatus} savingLabel={savingBusyLabel} />
          {sharedMeta && <span className="hidden sm:inline">· 역할 {sharedMeta.role}</span>}
        </div>
        <button
          type="button"
          disabled={!loggedIn || mutationLocked || saving || pages.length === 0 || !title.trim()}
          title={!loggedIn ? "로그인하면 초안을 저장할 수 있어요." : pages.length === 0 ? "원고 이미지를 1장 이상 추가하면 저장할 수 있어요." : !title.trim() ? "작품 제목을 입력하면 저장할 수 있어요." : undefined}
          data-unavailable-reason={!loggedIn ? "로그인하면 초안을 저장할 수 있어요." : pages.length === 0 ? "원고 이미지를 1장 이상 추가하면 저장할 수 있어요." : !title.trim() ? "작품 제목을 입력하면 저장할 수 있어요." : undefined}
          className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
          onClick={() => void handleSave("draft")}
        >
          {saving ? <StudioPublishBusyBar /> : <Save size={14} />}
          초안 저장
        </button>
        {step !== "content" && (
          <button type="button" disabled={workspaceLocked} title={workspaceLocked ? "작품을 불러오는 중이에요." : undefined} data-unavailable-reason={workspaceLocked ? "작품을 불러오는 중이에요." : undefined} className={buttonClass({ size: "sm", variant: "ghost", className: "min-h-11 gap-1" })} onClick={() => setStep(step === "review" ? "distribution" : "content")}><ChevronLeft size={15} /> 이전</button>
        )}
        {step === "content" && (
          <button type="button" disabled={workspaceLocked} title={workspaceLocked ? "작품을 불러오는 중이에요." : undefined} data-unavailable-reason={workspaceLocked ? "작품을 불러오는 중이에요." : undefined} className={buttonClass({ size: "sm", variant: pages.length === 0 ? "outline" : "solid", className: "min-h-11 gap-1.5" })} onClick={openDistribution}>게시 설정 <ArrowRight size={15} /></button>
        )}
        {step === "distribution" && (
          <button type="button" disabled={workspaceLocked} title={workspaceLocked ? "작품을 불러오는 중이에요." : undefined} data-unavailable-reason={workspaceLocked ? "작품을 불러오는 중이에요." : undefined} className={buttonClass({ size: "sm", variant: "solid", className: "min-h-11 gap-1.5" })} onClick={openReview}>최종 확인 <ChevronRight size={15} /></button>
        )}
        {step === "review" && (
          <button type="button" disabled={primaryDisabled} title={primaryDisabled ? (!loggedIn ? "로그인하면 게시할 수 있어요." : preflight.errors.length > 0 ? "사전검사 오류를 해결하면 게시할 수 있어요." : !publisherConfirmed ? "게시 계정 확인에 체크하면 게시할 수 있어요." : "필수 입력과 저장 상태를 확인해 주세요.") : undefined} data-unavailable-reason={primaryDisabled ? (!loggedIn ? "로그인하면 게시할 수 있어요." : preflight.errors.length > 0 ? "사전검사 오류를 해결하면 게시할 수 있어요." : !publisherConfirmed ? "게시 계정 확인에 체크하면 게시할 수 있어요." : "필수 입력과 저장 상태를 확인해 주세요.") : undefined} className={buttonClass({ size: "sm", variant: "solid", className: "min-h-11 gap-1.5" })} onClick={() => void handleSave("publish")}>
            {saving ? <StudioPublishBusyBar tone="current" /> : directive.mode === "scheduled" ? <CalendarClock size={14} /> : <Send size={14} />}
            {publicationActionLabel(directive, Boolean(workId))}
          </button>
        )}
      </div>
      </Container>
    </div>
  );
}
