import "../studio-shell/creator-workflow-surfaces.css";
import { productionChecklistState } from "./studio-production-checklist";
import { frozenStatus3Text } from "../studio-authoring-tools-status-i18n";
import { resolveStudioProductionWorkspaceErrorFromCause } from "../status-i18n/studio-producer-error-i18n-production";
import { StudioWorkSessionEntry } from "../work-session/StudioWorkSessionEntry";
import {
  formatI18nTemplate,
  useBilingual,
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import {
  AlertTriangle,
  ArrowLeft,
  FileClock,
  FolderKanban,
  HardDrive,
  Info,
  MessageSquareCheck,
  Plus,
  Presentation,
  RotateCcw,
  Save,
  Server,
  Share2,
  ShieldCheck,
  UserRound,
  Users,
  WifiOff,
} from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
  resolveStudioProductionScope,
  type StudioProductionScope as ProductionScope,
} from "./studio-production-scope";
import { productionLocalDay } from "./studio-production-smart-views";
import { MAX_SLIDES, MAX_TITLE_LENGTH } from "./studio-production-workspace-runtime";
import {
  buildProductionVersionSnapshot,
  commitStudioProductionWorkspace,
  createDemoProductionWorkspace,
  createEmptyProductionWorkspace,
  createStudioProductionClientId,
  createStudioProductionWorkspaceInvalidation,
  loadStudioProductionWorkspace,
  parseStudioProductionWorkspaceInvalidation,
  prependProductionVersionSnapshot,
  productionWorkspaceHasContent,
  resolveStudioProductionWorkspaceMode,
  studioProductionWorkspaceCapabilities,
  type ProductionTask,
  type ProductionVersionSnapshot,
  type ProductionWorkspace,
  type StudioProductionWorkspaceMode,
} from "./studio-production-workspace";
import { creatorProfileProductionRoleRecommendations } from "./creator-role-production-bridge";
import { StudioPitchDocumentCard } from "./StudioPitchDocumentCard";
import { StudioPitchPptxCard } from "./StudioPitchPptxCard";
import {
  applyPitchDocumentToSlides,
  pitchDocumentFromSlides,
  type ProductionPitchDocument,
} from "./studio-pitch-document";
import {
  StudioProductionOperationsPanel,
  type StudioProductionRoleCandidate,
} from "./StudioProductionOperationsPanel";
import { CreatorRoleTaskInbox } from "./CreatorRoleTaskInbox";
import { getProductionProjectByWork } from "../production-hub/production-api";
import { productionEpisodeRoomPath, productionSurfacePath } from "../production-hub/production-project-surfaces";
import { StudioProductionReviewBoard } from "./StudioProductionReviewBoard";
import { StudioProductionTaskBoard } from "./StudioProductionTaskBoard";
import {
  loadStudioServerProductionWorkspace,
  saveStudioServerProductionWorkspace,
  StudioProductionServerConflictError,
  type StudioServerProductionCapabilities,
} from "./studio-production-server-client";
import { StudioReviewLinkManager } from "./StudioReviewLinkManager";
import { StudioServerVersionsCard } from "./StudioServerVersionsCard";
import { getStudioTeam, type StudioTeamSnapshot } from "../workspace/team-client";

import { getMyProfile, type MeProfile } from "@/platform/me-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { StudioProductionOverview } from "./StudioProductionOverview";
import {
  GLOBAL_CREATOR_ROLE_WORKSPACE_KEY,
  creatorCollaborationUiEnabled,
  resolveCreatorCollaborationLevel,
} from "@/shared/lib/creator-role-workspace-contract";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useCreatorRoleWorkspace } from "@/shared/lib/use-creator-role-workspace";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const StudioHandoffEnvelopeInbox = lazyRetry(() => import("../handoff-envelope/StudioHandoffEnvelope").then((module) => ({ default: module.StudioHandoffEnvelopeInbox })), "StudioHandoffEnvelopeInbox");

const STUDIO_PRODUCTION_SURFACES = [
  "projects",
  "review",
  "versions",
  "present",
  "share",
  "join",
] as const;

export type StudioProductionSurface = (typeof STUDIO_PRODUCTION_SURFACES)[number];

type PersistenceState = "loading" | "saved" | "saving" | "error" | "demo";

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeStyle: "short",
});
let fallbackSequence = 0;

function createId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.().replaceAll("-", "").slice(0, 12);
  if (random) return `${prefix}-${random}`;
  fallbackSequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackSequence.toString(36)}`;
}

function surfaceHref(surface: StudioProductionSurface, scope: ProductionScope): string {
  const scopedSurface = surface === "review" || surface === "versions" || surface === "present";
  if (scopedSurface && scope.key.startsWith("work:")) {
    return `/studio/work/${encodeURIComponent(scope.key.slice(5))}/${surface}`;
  }
  if (scopedSurface && scope.key.startsWith("remix:")) {
    return `/studio/remix/${encodeURIComponent(scope.key.slice(6))}/${surface}`;
  }
  const search = scope.key === "draft" ? "" : `?scope=${encodeURIComponent(scope.key)}`;
  return `/studio/${surface}${search}`;
}

function persistenceLabel(
  state: PersistenceState,
  mode: StudioProductionWorkspaceMode,
): string {
  switch (state) {
    case "loading":
      return frozenStatus3Text("studio.frozenStatus3.hub.persistenceLoading", "저장 상태 확인 중");
    case "saving":
      return frozenStatus3Text("studio.frozenStatus3.hub.persistenceSaving", "저장 중");
    case "saved":
      return mode === "server-work" ? frozenStatus3Text("studio.frozenStatus3.hub.persistenceSavedTeam", "팀에 저장됨") : frozenStatus3Text("studio.frozenStatus3.hub.persistenceSavedDevice", "이 기기에 저장됨");
    case "demo":
      return frozenStatus3Text("studio.frozenStatus3.hub.persistenceDemo", "샘플 · 저장 안 함");
    case "error":
      return frozenStatus3Text("studio.frozenStatus3.hub.persistenceError", "저장을 확인해 주세요");
  }
}

function Card({
  title,
  description,
  children,
  action,
}: {
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <section className="creator-workflow-panel rounded-2xl border border-line bg-card p-3 sm:p-4">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-[1_1_10rem] [word-break:keep-all]">
          <h2 className="text-base font-bold tracking-tight text-fg">{title}</h2>
          {description ? (
            <p className="mt-1 text-sm leading-relaxed text-fg-2">{description}</p>
          ) : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function EmptyState({
  title,
  description,
  action,
}: {
  readonly title: string;
  readonly description: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className="rounded-xl bg-raised/65 p-6 text-center">
      <p className="text-sm font-bold text-fg">{title}</p>
      <p className="mx-auto mt-1 max-w-xl text-xs leading-relaxed text-fg-2">{description}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

const SURFACE_META: Readonly<
  Record<StudioProductionSurface, { readonly label: string; readonly en: string; readonly icon: typeof FolderKanban }>
> = {
  projects: { label: "할 일", en: "Tasks", icon: FolderKanban },
  review: { label: "검토", en: "Review", icon: MessageSquareCheck },
  versions: { label: "변경 기록", en: "History", icon: FileClock },
  present: { label: "발표", en: "Pitch", icon: Presentation },
  share: { label: "공유", en: "Share", icon: Share2 },
  join: { label: "참여", en: "Join", icon: Users },
};

function ModeNotice({ mode }: { readonly mode: StudioProductionWorkspaceMode }) {
  const bt = useBilingual("StudioProductionMode");
  const sharedClass = "rounded-xl border px-3 py-2.5 text-xs leading-relaxed";
  if (mode === "demo") {
    return (
      <div className={cn(sharedClass, "border-cool/30 bg-cool/10 text-fg")} role="status">
        <Info className="mr-2 inline size-4 text-cool" aria-hidden="true" />
        {bt("샘플에서는 변경 내용을 저장하거나 공유·승인할 수 없어요.", "Changes to this sample cannot be saved, shared, or approved.")}</div>
    );
  }
  if (mode === "server-work") {
    return (
      <div className={cn(sharedClass, "border-success/30 bg-success/10 text-fg")} role="status">
        <Server className="mr-2 inline size-4 text-success" aria-hidden="true" />
        {bt("팀과 함께 작업하고 있어요. 역할에 따라 편집·승인 권한이 달라요.", "Your team role determines what you can edit or approve.")}</div>
    );
  }
  if (mode === "read-only-cache") {
    return (
      <div className={cn(sharedClass, "border-warn/30 bg-warn/10 text-fg")} role="status">
        <WifiOff className="mr-2 inline size-4 text-warn" aria-hidden="true" />
        {bt("오프라인이라 마지막으로 확인한 내용만 보여요. 다시 연결한 뒤 편집하거나 공유하세요.", "You are offline. Reconnect to edit or share this copy.")}</div>
    );
  }
  return (
    <div className={cn(sharedClass, "border-warn/30 bg-warn/10 text-fg")} role="status">
      <HardDrive className="mr-2 inline size-4 text-warn" aria-hidden="true" />
      {bt("할 일과 검토 의견은 이 기기에만 저장돼요. 다른 기기에서 이어가려면 백업 파일을 만드세요.", "Tasks and feedback are saved on this device only. Make a backup to continue on another device.")}</div>
  );
}

export function StudioProductionHubPage({
  surface,
  onOpenStudio,
  hasOuterHeading = false,
}: {
  readonly surface: StudioProductionSurface;
  readonly onOpenStudio: () => void;
  readonly hasOuterHeading?: boolean;
}) {
  const location = useLocation();
  const resolution = resolveStudioProductionScope(location);
  if (!resolution.valid) {
    return (
      <section className="m-4 rounded-xl border border-line p-4" role="alert">
        <h1 className="font-bold">{translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "프로젝트 범위를 확인할 수 없어요")}</h1>
        <p className="my-3 text-sm">{translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "잘못되거나 서로 충돌하는 작품 정보예요. 저장된 내용은 변경하지 않았어요.")}</p>
        <button type="button" className={buttonClass()} onClick={onOpenStudio}>
          {translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "Studio 편집기로 돌아가기")}</button>
      </section>
    );
  }
  const mode = resolveStudioProductionWorkspaceMode({
    scopeKey: resolution.scope.key,
    search: location.search,
    serverBacked: resolution.scope.key.startsWith("work:"),
  });
  return (
    <StudioProductionHubWorkspace
      key={`${resolution.scope.key}:${mode}`}
      surface={surface}
      scope={resolution.scope}
      onOpenStudio={onOpenStudio}
      hasOuterHeading={hasOuterHeading}
    />
  );
}

function StudioProductionHubWorkspace({
  surface,
  scope,
  onOpenStudio,
  hasOuterHeading,
}: {
  readonly surface: StudioProductionSurface;
  readonly scope: ProductionScope;
  readonly onOpenStudio: () => void;
  readonly hasOuterHeading: boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const bt = useBilingual("StudioProductionHub");
  const surfaceTitle = bt(SURFACE_META[surface].label, SURFACE_META[surface].en);
  const serverWorkId = useMemo(
    () => scope.key.startsWith("work:") ? scope.key.slice(5) : null,
    [scope.key],
  );
  const mode = useMemo(() => resolveStudioProductionWorkspaceMode({
    scopeKey: scope.key,
    search: location.search,
    serverBacked: serverWorkId !== null,
  }), [location.search, scope.key, serverWorkId]);
  const [serverCapabilities, setServerCapabilities] = useState<
    StudioServerProductionCapabilities | null
  >(null);
  const [teamSnapshot, setTeamSnapshot] = useState<StudioTeamSnapshot | null>(null);
  const [myProfile, setMyProfile] = useState<MeProfile | null>(null);
  const roleWorkspace = useCreatorRoleWorkspace(
    GLOBAL_CREATOR_ROLE_WORKSPACE_KEY,
    myProfile?.creatorRoleProfile,
    myProfile !== null,
  );
  const capabilities = useMemo(() => {
    const base = studioProductionWorkspaceCapabilities(mode);
    if (mode !== "server-work" || !serverCapabilities) return base;
    return {
      ...base,
      canEdit: serverCapabilities.edit,
      canInvite: serverCapabilities.manageLinks,
      canManageRoles: serverCapabilities.manageRoles,
      canApprove: serverCapabilities.approve,
      canPublish: serverCapabilities.publish,
    };
  }, [mode, serverCapabilities]);
  const initial = useMemo(
    () => mode === "demo"
      ? createDemoProductionWorkspace()
      : createEmptyProductionWorkspace(scope.key),
    [mode, scope.key],
  );
  const [workspace, setWorkspace] = useState<ProductionWorkspace>(initial);
  const collaborationLevel = useMemo(() => resolveCreatorCollaborationLevel({
    collaborationMode: roleWorkspace.snapshot.document.collaborationMode,
    workspaceMode: roleWorkspace.snapshot.document.workspaceMode,
    serverBacked: mode === "server-work",
    memberCount: Math.max(
      workspace.members.length,
      teamSnapshot?.members.filter((member) => member.status === "active").length ?? 0,
    ),
  }), [
    mode,
    roleWorkspace.snapshot.document.collaborationMode,
    roleWorkspace.snapshot.document.workspaceMode,
    teamSnapshot,
    workspace.members.length,
  ]);
  const showCollaborationUi =
    mode === "demo" || creatorCollaborationUiEnabled(collaborationLevel);
  const navigationSurfaces = useMemo(
    () => showCollaborationUi
      ? STUDIO_PRODUCTION_SURFACES
      : STUDIO_PRODUCTION_SURFACES.filter((item) => item !== "join"),
    [showCollaborationUi],
  );
  const [persistence, setPersistence] = useState<PersistenceState>(
    mode === "demo" ? "demo" : "loading",
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const workspaceRef = useRef(workspace);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const clientIdRef = useRef<string>(createStudioProductionClientId());
  const loadEpochRef = useRef(0);
  const mountedRef = useRef(true);
  const inviteParameter = useMemo(() => new URLSearchParams(location.search).get("invite"), [location.search]);

  const adoptWorkspace = useCallback((next: ProductionWorkspace) => {
    workspaceRef.current = next;
    setWorkspace(next);
  }, []);

  const reloadWorkspace = useCallback(async (showLoading: boolean, signal?: AbortSignal) => {
    const epoch = ++loadEpochRef.current;
    const stale = () => !mountedRef.current || Boolean(signal?.aborted) || epoch !== loadEpochRef.current;
    if (mode === "demo") {
      adoptWorkspace(createDemoProductionWorkspace());
      setServerCapabilities(null);
      setPersistence("demo");
      setLoadError(null);
      return;
    }
    if (showLoading) setPersistence("loading");
    try {
      if (mode === "server-work" && serverWorkId) {
        const loaded = await loadStudioServerProductionWorkspace(serverWorkId);
        if (stale()) return;
        adoptWorkspace(loaded.document);
        setServerCapabilities(loaded.capabilities);
      } else {
        const loaded = await loadStudioProductionWorkspace(scope.key);
        if (stale()) return;
        adoptWorkspace(loaded ?? createEmptyProductionWorkspace(scope.key));
        setServerCapabilities(null);
      }
      setPersistence("saved");
      setLoadError(null);
    } catch (cause) {
      if (stale()) return;
      adoptWorkspace(createEmptyProductionWorkspace(scope.key));
      setServerCapabilities(null);
      setPersistence("error");
      setLoadError(resolveStudioProductionWorkspaceErrorFromCause(cause) ?? (cause instanceof Error ? cause.message : frozenStatus3Text("studio.frozenStatus3.hub.loadFailed", "제작 운영 데이터를 불러오지 못했어요.")));
    }
  }, [adoptWorkspace, mode, scope.key, serverWorkId]);

  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    void reloadWorkspace(true, controller.signal);
    return () => { mountedRef.current = false; controller.abort(); loadEpochRef.current += 1; };
  }, [reloadWorkspace]);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    getMyProfile(controller.signal)
      .then((profile) => {
        if (alive) setMyProfile(profile);
      })
      .catch(() => {
        if (alive && !controller.signal.aborted) setMyProfile(null);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (mode !== "server-work" || !serverWorkId) {
      setTeamSnapshot(null);
      return;
    }
    let alive = true;
    const controller = new AbortController();
    getStudioTeam(serverWorkId, controller.signal)
      .then((snapshot) => {
        if (alive) setTeamSnapshot(snapshot);
      })
      .catch(() => {
        if (alive && !controller.signal.aborted) setTeamSnapshot(null);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [mode, serverWorkId]);

  const roleCandidates = useMemo<readonly StudioProductionRoleCandidate[]>(() => {
    const recommendations = creatorProfileProductionRoleRecommendations(
      myProfile?.creatorRoleProfile,
    );
    if (teamSnapshot) {
      const candidates = teamSnapshot.members
        .filter((member) => member.status === "active")
        .map((member): StudioProductionRoleCandidate => ({
          memberId: member.userId,
          displayName: member.name,
          accessRole: member.role,
          isCurrentUser: member.userId === myProfile?.id,
          recommendedRoles: member.userId === myProfile?.id ? recommendations : [],
        }));
      if (
        myProfile
        && teamSnapshot.viewer.status === "active"
        && !candidates.some((candidate) => candidate.memberId === myProfile.id)
      ) {
        candidates.unshift({
          memberId: myProfile.id,
          displayName: myProfile.name ?? myProfile.email ?? "나",
          accessRole: teamSnapshot.viewer.role,
          isCurrentUser: true,
          recommendedRoles: recommendations,
        });
      }
      return candidates;
    }
    if (mode !== "server-work" && myProfile) {
      return [{
        memberId: myProfile.id,
        displayName: myProfile.name ?? myProfile.email ?? "나",
        accessRole: "local",
        isCurrentUser: true,
        recommendedRoles: recommendations,
      }];
    }
    return [];
  }, [mode, myProfile, teamSnapshot]);

  useEffect(() => {
    if (!capabilities.canPersistLocally || typeof BroadcastChannel === "undefined") return;
    try {
      const channel = new BroadcastChannel(`studio-production-command-center-v1:${scope.key}`);
      channel.onmessage = (event: MessageEvent<unknown>) => {
        const invalidation = parseStudioProductionWorkspaceInvalidation(event.data);
        if (
          !invalidation
          || invalidation.scopeKey !== scope.key
          || invalidation.sourceClientId === clientIdRef.current
          || invalidation.revision <= workspaceRef.current.revision
        ) {
          return;
        }
        void reloadWorkspace(false);
      };
      channelRef.current = channel;
      return () => { channel.close(); channelRef.current = null; };
    } catch {
      channelRef.current = null;
      return undefined;
    }
  }, [capabilities.canPersistLocally, reloadWorkspace, scope.key]);

  const mutationPending = useRef(false);
  const commit = useCallback(async (
    update: (current: ProductionWorkspace) => ProductionWorkspace,
    message: string,
  ) => {
    if (persistence === "loading" || mutationPending.current) {
      setNotice(frozenStatus3Text("studio.frozenStatus3.hub.waitForSave", "저장 상태 확인 또는 이전 변경 저장이 끝난 뒤 다시 시도해 주세요."));
      return;
    }
    if (!capabilities.canEdit || loadError) {
      setNotice(loadError ?? frozenStatus3Text("studio.frozenStatus3.hub.cannotChangeInMode", "현재 모드에서는 변경할 수 없어요."));
      return;
    }
    if (mode === "demo") {
      const next = {
        ...update(workspaceRef.current),
        revision: workspaceRef.current.revision + 1,
        updatedAt: new Date().toISOString(),
      } as ProductionWorkspace;
      adoptWorkspace(next);
      setNotice(frozenStatus3Text("studio.frozenStatus3.hub.demoNotSaved", { message }, "{message} 데모 변경은 저장되지 않아요."));
      return;
    }
    mutationPending.current = true;
    setPersistence("saving");
    try {
      if (mode === "server-work" && serverWorkId) {
        const current = workspaceRef.current;
        const saved = await saveStudioServerProductionWorkspace(serverWorkId, current.revision, update(current));
        if (!mountedRef.current) return;
        adoptWorkspace(saved.document);
        setServerCapabilities(saved.capabilities);
      } else if (capabilities.canPersistLocally) {
        const next = await commitStudioProductionWorkspace(scope.key, workspaceRef.current, update);
        if (!mountedRef.current) return;
        adoptWorkspace(next);
        channelRef.current?.postMessage(createStudioProductionWorkspaceInvalidation({ scopeKey: scope.key, revision: next.revision, sourceClientId: clientIdRef.current }));
      } else {
        setNotice(frozenStatus3Text("studio.frozenStatus3.hub.cannotSaveInMode", "현재 모드에서는 제작 운영 데이터를 저장할 수 없어요."));
        setPersistence("error");
        return;
      }
      setPersistence("saved");
      setNotice(message);
    } catch (cause) {
      if (!mountedRef.current) return;
      if (cause instanceof StudioProductionServerConflictError) {
        setNotice(cause.message);
        await reloadWorkspace(false);
        return;
      }
      setPersistence("error");
      setNotice(resolveStudioProductionWorkspaceErrorFromCause(cause) ?? (cause instanceof Error ? cause.message : frozenStatus3Text("studio.frozenStatus3.hub.saveFailed", "제작 운영 데이터를 저장하지 못했어요.")));
    } finally {
      mutationPending.current = false;
    }
  }, [persistence, adoptWorkspace, capabilities.canEdit, capabilities.canPersistLocally, loadError, mode, reloadWorkspace, scope.key, serverWorkId]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat) return;
      const target = event.target;
      if (
        target instanceof Element
        && target.closest("input, textarea, select, [contenteditable='true'], [role='textbox']")
      ) {
        return;
      }
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const next = navigationSurfaces[Number(event.key) - 1];
      if (!next) return;
      event.preventDefault();
      void navigate(surfaceHref(next, scope));
    };
    globalThis.addEventListener("keydown", handler);
    return () => globalThis.removeEventListener("keydown", handler);
  }, [navigate, navigationSurfaces, scope]);

  useEffect(() => {
    const previous = document.title;
    document.title = `${surfaceTitle} · ${workspace.title} · ToonStudio`;
    return () => {
      document.title = previous;
    };
  }, [surfaceTitle, workspace.title]);

  const blocked = workspace.tasks.filter((task) => task.status === "blocked").length;
  const openBlockers = workspace.reviews.filter(
    (issue) => issue.status === "open" && issue.severity === "blocker",
  ).length;
  const openMajor = workspace.reviews.filter(
    (issue) => issue.status === "open" && issue.severity === "major",
  ).length;
  const configured = productionWorkspaceHasContent(workspace);
  const workspaceVerified = (persistence === "saved" || persistence === "demo") && !loadError;
  const checklist = productionChecklistState(workspace, workspaceVerified);
  const releaseReady = checklist.state === "clear";
  // 역할 과제 인박스의 "내 역할" — 워크스페이스 역할 배정 중 내 계정에 걸린 역할들.
  const myActiveRoles = useMemo(
    () => (workspace.roleAssignments ?? [])
      .filter((assignment) => myProfile !== null && assignment.memberId === myProfile.id)
      .flatMap((assignment) => assignment.roles),
    [workspace.roleAssignments, myProfile],
  );

  // 핀 할 일 클릭 — 동기화가 기록한 회차(pinEpisodeId)가 있으면 그 회차 룸으로,
  // 없으면(기록 도입 전 핀) 같은 작품의 회차 목록으로 이동한다. 작품→제작 프로젝트
  // 해석은 서버 조회가 필요해 실패하면 공지로 남긴다.
  const openPinTask = useCallback((task: ProductionTask) => {
    if (mode === "demo" || !serverWorkId) {
      setNotice(frozenStatus3Text("studio.frozenStatus3.hub.pinNeedsSavedWork", "검수 핀이 있는 회차로 이동하려면 저장된 작품에서 열어 주세요."));
      return;
    }
    void (async () => {
      try {
        const record = await getProductionProjectByWork(serverWorkId);
        const projectId = record.aggregate.projectId;
        navigate(task.pinEpisodeId
          ? productionEpisodeRoomPath(projectId, task.pinEpisodeId)
          : productionSurfacePath(projectId, "episodes"));
      } catch {
        setNotice(frozenStatus3Text("studio.frozenStatus3.hub.projectNotFound", "연결된 제작 프로젝트를 찾지 못해 회차 룸으로 이동하지 못했어요."));
      }
    })();
  }, [mode, navigate, serverWorkId]);

  const addTask = () => void commit((current) => ({
    ...current,
    tasks: [
      ...current.tasks,
      {
        id: createId("task"),
        title: "새 제작 작업",
        owner: "미배정",
        due: productionLocalDay(new Date()),
        progress: 0,
        status: "todo",
        stage: "planning",
        priority: "normal",
        role: null,
        hierarchyNodeId: null,
        dependencyIds: [],
        assigneeIds: [],
        reviewerIds: [],
        blockedReason: "",
      },
    ],
  }), "새 제작 작업을 추가했어요.");

  const addReview = () => void commit((current) => ({
    ...current,
    reviews: [
      ...current.reviews,
      {
        id: createId("review"),
        title: mode === "server-work" ? "새 검수 항목" : "새 로컬 검수 항목",
        assignee: "미배정",
        severity: "minor",
        status: "open",
        hierarchyNodeId: null,
        pageId: null,
        requestedByRole: null,
        approvalRequired: false,
      },
    ],
  }), "검수 항목을 추가했어요.");

  const createSnapshot = () => void commit((current) => ({
    ...current,
    versions: prependProductionVersionSnapshot(
      current.versions,
      buildProductionVersionSnapshot({
        id: createId("version"),
        name: `${mode === "server-work" ? "운영" : "로컬"} 체크포인트 ${current.versions.length + 1}`,
        createdAt: new Date().toISOString(),
        workspace: current,
      }),
    ),
  }), "작업, 검수, 역할, 인계 체크포인트를 저장했어요. 최근 200개까지 보관하고 오래된 체크포인트는 자동 정리돼요.");

  const restoreSnapshot = (snapshot: ProductionVersionSnapshot) => {
    const accepted = globalThis.confirm(
      `${snapshot.name} 상태로 프로젝트를 복원할까요? 복원 전 현재 상태는 자동 백업 체크포인트로 먼저 저장돼요.`,
    );
    if (!accepted) return;
    void commit((current) => ({
      ...current,
      versions: prependProductionVersionSnapshot(
        current.versions,
        buildProductionVersionSnapshot({
          id: createId("version"),
          name: `복원 전 자동 백업 · ${snapshot.name}`,
          createdAt: new Date().toISOString(),
          workspace: current,
        }),
        snapshot,
      ),
      tasks: snapshot.tasks,
      reviews: snapshot.reviews,
      hierarchy: snapshot.hierarchy ?? [],
      roleAssignments: snapshot.roleAssignments ?? [],
      handoffs: snapshot.handoffs ?? [],
    }), `${snapshot.name} 상태를 복원했어요. 복원 전 상태는 자동 백업 체크포인트로 저장했어요.`);
  };

  const addSlide = () => {
    if (workspaceRef.current.slides.length >= MAX_SLIDES) {
      setNotice(formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "피치 슬라이드는 최대 {v0}장까지 추가할 수 있어요."), { v0: String(MAX_SLIDES) }));
      return;
    }
    void commit((current) => ({
      ...current,
      slides: [...current.slides, { id: createId("slide"), title: "새 슬라이드", body: "핵심 메시지를 입력하세요." }],
    }), "피치 슬라이드를 추가했어요.");
  };

  const savePitchDocument = (document: ProductionPitchDocument) => void commit((current) => ({
    ...current,
    pitchDocument: document,
  }), "기획서를 저장했어요.");

  const applyPitchDocument = (document: ProductionPitchDocument) => void commit((current) => ({
    ...current,
    pitchDocument: document,
    slides: applyPitchDocumentToSlides(current.slides, document),
  }), "기획서를 피치 슬라이드에 반영했어요. 아래 PowerPoint 편집본에서 PPTX로 저장할 수 있어요.");

  const effectivePitchDocument = workspace.pitchDocument ?? pitchDocumentFromSlides(workspace.slides);
  const SurfaceHeadingTag = hasOuterHeading ? "p" : "h1";

  return (
    <div
      className="min-h-dvh bg-bg text-fg"
      data-creator-workflow="studio-production"
      data-studio-production-command-center
      data-scope-key={scope.key}
      data-workspace-mode={mode}
      data-collaboration-level={collaborationLevel}
    >
      <header className="creator-workflow-topbar border-b border-line md:sticky md:top-0 md:z-40">
        <div className="mx-auto flex max-w-[1920px] items-center gap-1.5 px-2 py-2 sm:gap-3 sm:px-5">
          <button
            type="button"
            className={buttonClass({ variant: "quiet", size: "icon", className: "size-11 shrink-0" })}
            onClick={onOpenStudio}
            aria-label={bt("Studio 편집기로 돌아가기", "Back to Studio")}
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <SurfaceHeadingTag className="sr-only">{surfaceTitle}</SurfaceHeadingTag>
            <input
              key={`${workspace.scopeKey}:${workspace.title}`}
              defaultValue={workspace.title}
              maxLength={MAX_TITLE_LENGTH}
              aria-label={bt("프로젝트 제목", "Project title")}
              disabled={!capabilities.canEdit || Boolean(loadError) || persistence === "loading" || persistence === "saving"}
              className="min-h-11 w-full max-w-3xl rounded-lg border border-transparent bg-transparent px-1.5 text-base font-bold tracking-tight hover:border-line focus:border-accent focus:bg-card focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-lg"
              onBlur={(event) => {
                const title = event.currentTarget.value.trim().slice(0, MAX_TITLE_LENGTH).trim();
                if (!title) { event.currentTarget.value = workspaceRef.current.title; return; }
                event.currentTarget.value = title;
                if (title === workspaceRef.current.title) return;
                void commit((current) => ({ ...current, title }), "프로젝트 제목을 변경했어요.");
              }}
            />
          </div>
          <Link
            href={scope.editorHref}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
          >
            {bt("원고 열기", "Draft")}</Link>
        </div>
        <nav
          className="mx-auto max-w-[1920px] px-2 pb-2 sm:px-5"
          aria-label={bt("프로젝트 메뉴", "Project menu")}
        >
          <div className="grid auto-cols-fr grid-flow-col gap-0.5 sm:flex sm:flex-wrap sm:gap-1">
            {navigationSurfaces.map((item, index) => {
              const meta = SURFACE_META[item];
              const Icon = meta.icon;
              const label = bt(meta.label, meta.en);
              const active = item === surface;
              return (
                <Link
                  key={item}
                  href={surfaceHref(item, scope)}
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  aria-keyshortcuts={`Alt+${index + 1}`}
                  className={cn(
                    "inline-flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none sm:flex-row sm:gap-2 sm:px-3",
                    active
                      ? "bg-accent text-on-accent"
                      : "text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                  title={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "en", "{v0} · Alt+{v1}"), { v0: label, v1: String(index + 1) })}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  <span className="min-w-0 [word-break:keep-all]">{item === "versions" ? bt("기록", "History") : label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </header>

      <div className="mx-auto max-w-[1920px] space-y-4 px-3 py-4 sm:px-5 sm:py-5">
        {mode === "demo" || mode === "read-only-cache" ? <ModeNotice mode={mode} /> : null}
        {mode === "server-work" && serverWorkId ? <Suspense fallback={null}><StudioHandoffEnvelopeInbox workId={serverWorkId} /></Suspense> : null}
        {mode === "server-work" && serverWorkId ? <StudioWorkSessionEntry key={serverWorkId} workId={serverWorkId} /> : null}

        {loadError ? (
          <div className="rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm" role="alert">
            <p className="font-bold">{translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "저장된 제작 운영 데이터를 안전하게 열지 못했어요.")}</p>
            <p className="mt-1 text-xs text-fg-2">{loadError}</p>
            <p className="mt-2 text-xs text-fg-2">{translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "손상된 값을 빈 데이터로 덮어쓰지 않았어요.")}</p>
            <button
              type="button"
              className={cn(buttonClass({ variant: "outline", size: "sm" }), "mt-3")}
              onClick={() => void reloadWorkspace(true)}
            >
              {translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "다시 확인")}</button>
          </div>
        ) : null}

        {notice ? (
          <div
            className="flex items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-fg"
            role="status"
          >
            <span>{notice}</span>
            <button type="button" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2.5 font-semibold text-accent hover:bg-raised" onClick={() => setNotice(null)}>
              {translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "닫기")}</button>
          </div>
        ) : null}

        <StudioProductionOverview
          surface={surface} workspace={workspace} checklist={checklist} blocked={blocked}
          openBlockers={openBlockers} openMajor={openMajor} showCollaborationUi={showCollaborationUi}
          serverAuthoritative={capabilities.serverAuthoritative}
          saveStatus={<span className="inline-flex items-center gap-1 text-xs text-fg-2" role="status">
            <Save className="size-4 shrink-0" aria-hidden />
            {persistenceLabel(persistence, mode)}
          </span>}
        >
          {mode !== "demo" && mode !== "read-only-cache" ? <ModeNotice mode={mode} /> : null}
          {!showCollaborationUi && (
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]" data-solo-workspace-notice>
              <UserRound className="me-1 inline size-4 text-accent" aria-hidden />
              {bt("혼자 작업해도 공유할 수 있어요. 팀에 참여하면 역할과 협업 도구가 열려요.", "You can share a solo project. Join a team to use roles and collaboration tools.")}
            </p>
          )}
        </StudioProductionOverview>

        {surface === "projects" ? (
          <div className="space-y-4">
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <Card
              title={bt("다음 할 일", "Next task")}
              description={mode === "server-work"
                ? bt("팀의 할 일과 진행 상황을 확인하세요.", "Track tasks with your team.")
                : bt("이어서 할 일을 적어 두세요.", "Plan your next step.")}
              action={(
                <button
                  type="button"
                  className={buttonClass({ size: "sm", className: "min-h-11" })}
                  onClick={addTask}
                  disabled={!capabilities.canEdit || Boolean(loadError) || persistence === "loading" || persistence === "saving"}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  {bt("작업 추가", "Add task")}</button>
              )}
            >
              <StudioProductionTaskBoard
                workspace={workspace}
                canEdit={capabilities.canEdit && !loadError && persistence !== "loading" && persistence !== "saving"}
                canApprove={capabilities.canApprove}
                canPublish={capabilities.canPublish}
                onCommit={commit}
              />
            </Card>
            <Card
              title={bt("내보내기 전 확인", "Before export")}
              description={mode === "server-work"
                ? bt("남은 작업과 필수 검토를 확인하세요. 최종 승인과 전달본 생성은 별도예요.", "Review unfinished tasks and required feedback. Final approval and delivery are separate steps.")
                : bt("이 기기에서만 확인해요. 최종 승인과 팀 전달은 따로 진행하세요.", "This checklist is local. Final approval and delivery are separate steps.")}
            >
              <div className={cn(
                "rounded-2xl p-4 text-center",
                releaseReady
                  ? "bg-success/10"
                  : "bg-warn/10",
              )}>
                {releaseReady ? (
                  <ShieldCheck className="mx-auto size-9 text-success" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="mx-auto size-9 text-warn" aria-hidden="true" />
                )}
                <p className="mt-2 text-sm font-semibold">
                  {releaseReady
                    ? bt("제작 체크리스트를 확인했어요", "Checklist complete")
                    : configured ? bt("확인할 내용이 있어요", "Needs attention") : bt("할 일을 먼저 추가하세요", "Add a task first")}
                </p>
                <p className="mt-1 text-xs tabular-nums text-fg-2">
                  {bt("먼저 해결할 항목 ", "Blocked ")}{blocked} {bt("· 확인할 의견 ", "· Feedback ")}{openBlockers + openMajor}
                </p>
              </div>
            </Card>
            </div>
            <CreatorRoleTaskInbox
              workspace={workspace}
              currentUserId={myProfile?.id ?? null}
              activeRoles={myActiveRoles}
              onOpenPinTask={openPinTask}
            />
            <StudioProductionOperationsPanel
              workspace={workspace}
              canEdit={capabilities.canEdit && !loadError && persistence !== "loading" && persistence !== "saving"}
              canManageRoles={capabilities.canManageRoles && !loadError}
              roleCandidates={roleCandidates}
              onCommit={(update, message) => { void commit(update, message); }}
            />
          </div>
        ) : null}

        {surface === "review" ? (
          <Card
            title={mode === "server-work" ? bt("검토 의견", "Review notes") : bt("내 검토 메모", "My review notes")}
            description={mode === "server-work"
              ? bt("장면이나 작업에 메모를 남기세요.", "Attach a note to a scene or task.")
              : bt("이 기기에만 저장돼요.", "Saved on this device only.")}
            action={(
              <button
                type="button"
                className={buttonClass({ size: "sm", className: "min-h-11" })}
                onClick={addReview}
                disabled={!capabilities.canEdit || Boolean(loadError) || persistence === "loading" || persistence === "saving"}
              >
                <Plus className="size-4" aria-hidden="true" />
                {bt("의견 추가", "Add note")}</button>
            )}
          >
            <StudioProductionReviewBoard
              workspace={workspace}
              canEdit={capabilities.canEdit && !loadError && persistence !== "loading" && persistence !== "saving"}
              canApprove={capabilities.canApprove}
              onCommit={(update, message) => { void commit(update, message); }}
            />
          </Card>
        ) : null}

        {surface === "versions" ? (
          <div className="space-y-4">
            <Card
              title={mode === "server-work" ? bt("제작 운영 체크포인트", "Project checkpoints") : bt("로컬 작업·검수 체크포인트", "Local checkpoints")}
              description={mode === "server-work"
                ? bt("할 일, 검토, 역할과 인계 상태를 서버에 저장해요. 컷과 레이어는 바뀌지 않아요. 프로젝트마다 최근 200개를 보관해요.", "Save tasks, reviews, roles and handoffs on the server. Panels and layers stay unchanged. Each project keeps its latest 200 checkpoints.")
                : bt("이 기기에서 할 일과 검토 기록만 복원해요. 원고와 서버 버전은 바뀌지 않아요. 프로젝트마다 최근 200개를 보관해요.", "Restore tasks and reviews on this device. Drafts and server versions stay unchanged. Each project keeps its latest 200 checkpoints.")}
              action={(
                <button
                  type="button"
                  className={buttonClass({ size: "sm", className: "min-h-11" })}
                  onClick={createSnapshot}
                  disabled={!capabilities.canEdit || Boolean(loadError) || persistence === "loading" || persistence === "saving"}
                >
                  <FileClock className="size-4" aria-hidden="true" />
                  {bt("체크포인트 만들기", "Create checkpoint")}</button>
              )}
            >
              {workspace.versions.length === 0 ? (
                <EmptyState
                  title={mode === "server-work" ? bt("제작 운영 체크포인트가 없어요", "No project checkpoints") : bt("로컬 체크포인트가 없어요", "No local checkpoints")}
                  description={bt("체크포인트를 만들면 지금 상태로 돌아올 수 있어요.", "Create a checkpoint to return to the current task and review state.")}
                />
              ) : (
                <div className="space-y-2">
                  {workspace.versions.map((version) => (
                    <article
                      key={version.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-raised/65 p-3"
                    >
                      <div>
                        <h3 className="text-sm font-semibold">{version.name}</h3>
                        <p className="mt-1 text-xs tabular-nums text-fg-2">
                          {DATE_TIME_FORMATTER.format(new Date(version.createdAt))} {translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "· 작업 ")}{version.tasks.length} {translateCurrentStaticSourceText("domains.creator.studio.production.StudioProductionHubPageV2", "ko", "· 검수 ")}{version.reviews.length}
                        </p>
                      </div>
                      <button
                        type="button"
                        className={buttonClass({ variant: "outline", size: "sm" })}
                        onClick={() => restoreSnapshot(version)}
                        disabled={!capabilities.canEdit || Boolean(loadError) || persistence === "loading" || persistence === "saving"}
                      >
                        <RotateCcw className="size-4" aria-hidden="true" />
                        {mode === "server-work" ? bt("운영 상태 복원", "Restore project status") : bt("로컬 복원", "Restore locally")}
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </Card>
            <StudioServerVersionsCard scopeKey={scope.key} />
          </div>
        ) : null}

        {surface === "present" ? (
          <div className="space-y-4">
            <StudioPitchDocumentCard
              document={effectivePitchDocument}
              disabled={!capabilities.canEdit || Boolean(loadError) || persistence === "loading" || persistence === "saving"}
              onSave={savePitchDocument}
              onApplyToSlides={applyPitchDocument}
              onNotice={setNotice}
            />
            <StudioPitchPptxCard
              title={workspace.title}
              slides={workspace.slides}
              onAddSlide={addSlide}
              onNotice={setNotice}
              onChangeSlide={(id, patch) => void commit((current) => ({
                ...current,
                slides: current.slides.map((slide) => slide.id === id ? { ...slide, ...patch } : slide),
              }), "피치 슬라이드를 수정했어요.")}
            />
          </div>
        ) : null}

        {surface === "share" ? (
          mode === "server-work" && serverWorkId ? (
            <StudioReviewLinkManager
              workId={serverWorkId}
              workspace={workspace}
              canManage={capabilities.canInvite && !loadError}
              onNotice={setNotice}
            />
          ) : (
            <Card
              title={bt("프로젝트 공유", "Share project")}
              description={bt("팀 프로젝트에서 권한이 있는 사람이 검토 링크를 만들 수 있어요.", "Team members with access can create review links from the team project.")}
            >
              <p className="flex items-center gap-2 font-semibold [word-break:keep-all]">
                <Info className="size-5 shrink-0 text-accent" aria-hidden />
                {bt("이 모드에서는 초대 링크를 만들 수 없어요", "Invitations are unavailable in this mode")}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
                {bt("이 화면의 주소를 보내도 다른 사람에게 원고를 볼 권한이 생기지 않아요.", "Sharing this page's address does not give anyone access to the draft.")}
              </p>
              <Link className={buttonClass({ variant: "outline", className: "mt-4 min-h-11" })} href={surfaceHref("review", scope)}>
                <MessageSquareCheck size={16} aria-hidden />{bt("검토 메모 열기", "Open review notes")}
              </Link>
            </Card>
          )
        ) : null}

        {surface === "join" ? (
          <Card title={bt("팀 참여", "Join the team")}>
            <p className="flex items-center gap-2 font-semibold [word-break:keep-all]" role="status">
              <AlertTriangle className="size-5 shrink-0 text-warn" aria-hidden />
              {inviteParameter
                ? bt("이 링크는 서버에서 검증되지 않았어요", "The server has not verified this invitation")
                : bt("참여하려면 초대 링크가 필요해요", "You need an invitation to join")}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
              {bt("팀에 추가되지 않았어요. 프로젝트 담당자에게 새 초대 링크를 요청하세요.", "You haven't been added. Ask the project owner for a new invitation.")}
            </p>
            <Link className={buttonClass({ variant: "outline", className: "mt-4 min-h-11" })} href={surfaceHref("projects", scope)}>
              <FolderKanban size={16} aria-hidden />{bt("할 일 보기", "View tasks")}
            </Link>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
