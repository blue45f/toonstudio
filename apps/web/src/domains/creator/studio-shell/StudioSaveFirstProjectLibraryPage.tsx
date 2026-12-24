import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CheckCircle2, ChevronDown, CloudOff, Copy, Download, ExternalLink, FolderOpen, Plus, RotateCcw, Search, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import Link from "@/shared/navigation/router-link";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { FirstRunChecklist } from "@/shared/components/feedback/first-run-checklist";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer, type BilingualText } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";

import { PERSONAL_CLOUD_PROVIDER_IDS, getPersonalCloudAccessToken, type PersonalCloudProviderId } from "../save-first/personal-cloud-client";
import { PersonalCloudUploadError, uploadPersonalCloudProjectPackage, type PersonalCloudUploadProgress } from "../save-first/personal-cloud-upload";
import { resolvePersonalCloudUploadErrorFromCause } from "../status-i18n/studio-producer-error-i18n-personal-cloud";
import { chooseStudioProjectPackageSaveTarget, studioProjectPackageFileName, writeStudioProjectPackageToTarget } from "../save-first/studio-project-package";
import { buildStudioProjectPackageWithWorkspace } from "../save-first/studio-project-package-with-workspace";
import { studioSaveSafetySummary, type StudioSaveProfile } from "../save-first/studio-save-profile";
import { readStudioSubmissions } from "../save-first/studio-submission-store";
import { removeStudioExactResumeContext } from "../workspace/exact-resume-context";
import { ensureInitialStudioProjectDocument, readStudioProjectDocuments, studioProjectDocumentStorageKey } from "../project/project-document-store";
import { resolveStudioProjectResumeTarget } from "../project/project-resume-target";
import type { StudioProjectLibraryEntry, StudioProjectStatus } from "../project/project-library-store";
import { PersonalCloudUploadActions } from "./PersonalCloudUploadActions";
import { StudioProjectCardThumbnail } from "./StudioProjectCardThumbnail";
import { StudioProjectLibraryEmptyVisual } from "./StudioProjectLibraryEmptyVisual";
import { StudioProjectLibrarySecondaryViews } from "./StudioProjectLibrarySecondaryViews";
import { StudioQuickStart } from "./StudioQuickStart";
import { buildFirstRunChecklistSteps } from "./first-run-checklist-steps";
import { usePersonalCloudConnections } from "./usePersonalCloudConnections";
import { useStudioProjectLibrary } from "./useStudioProjectLibrary";
import { useStudioSaveProfiles } from "./useStudioSaveProfiles";
import "./studio-illustrated-project-surfaces.css";

type Locale = string;
type LibraryView = "active" | "storage" | "exports" | "publications" | "archived" | "trash";
type InitialLibraryView = "active" | "archived" | "trash";

const VIEW_LABELS: Readonly<Record<LibraryView, BilingualText>> = {
  active: { ko: "내 작업", en: "My work" },
  storage: { ko: "저장·백업", en: "Save and backup" },
  exports: { ko: "내보내기", en: "Export" },
  publications: { ko: "게시", en: "Publishing" },
  archived: { ko: "보관함", en: "Archive" },
  trash: { ko: "휴지통", en: "Trash" },
};

const VIEW_DESCRIPTIONS: Readonly<Record<LibraryView, BilingualText>> = {
  active: { ko: "최근 작업을 이어가세요 · 이 기기 자동 저장", en: "Continue recent work · Auto-saved on this device" },
  storage: { ko: "로컬 파일과 개인 드라이브 백업", en: "Local files and personal drive backups" },
  exports: { ko: "플랫폼 규격 내보내기와 제출 기록", en: "Platform presets and export history" },
  publications: { ko: "게시 작품과 공개 범위 관리", en: "Published work and visibility" },
  archived: { ko: "보관한 작업 복원", en: "Restore archived work" },
  trash: { ko: "삭제한 작업 복원 또는 영구 삭제", en: "Restore or permanently delete" },
};

const VIEW_HERO_TITLES: Readonly<Record<LibraryView, BilingualText>> = {
  active: { ko: "이 기기에 바로 저장되는 작업 서재", en: "Local-first studio library" },
  storage: { ko: "로컬 파일과 드라이브 이중 백업", en: "Local and drive backups" },
  exports: { ko: "플랫폼 규격별 원고 내보내기", en: "Platform-ready manuscript exports" },
  publications: { ko: "비공개 원본과 분리된 게시 관리", en: "Separate private originals and releases" },
  archived: { ko: "정리해 둔 작품 보관함", en: "Archived work collection" },
  trash: { ko: "복원 가능한 삭제 작업함", en: "Recoverable trash collection" },
};

function localeFromLanguage(language: string): "ko" | "en" {
  return language.toLowerCase().split(/[-_]/u)[0] === "ko" ? "ko" : "en";
}

function resolveView(value: string | null, initialView?: InitialLibraryView): LibraryView {
  if (value && Object.hasOwn(VIEW_LABELS, value)) return value as LibraryView;
  return initialView ?? "active";
}

function viewHref(view: LibraryView): string {
  return view === "active" ? "/studio" : `/studio?view=${view}`;
}

function dateLabel(
  value: string | null,
  locale: Locale,
  bt: (ko: string, en: string) => string,
): string {
  if (!value || !Number.isFinite(Date.parse(value))) return bt("아직 없음", "Not yet");
  return new Intl.DateTimeFormat(locale || "en", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function distributionLabel(
  profile: StudioSaveProfile,
  bt: (ko: string, en: string) => string,
): string {
  const labels = {
    none: { ko: "미배포", en: "Not distributed" },
    exported: { ko: "내보냄", en: "Exported" },
    submitted: { ko: "외부 제출", en: "Submitted externally" },
    published: { ko: "게시됨", en: "Published" },
  } as const;
  const label = labels[profile.distributionState];
  return bt(label.ko, label.en);
}

function SaveBadge({ profile }: { readonly profile: StudioSaveProfile }) {
  const bt = useBilingual("StudioSaveFirstProjectLibraryPage.badge");
  const summary = studioSaveSafetySummary(profile);
  const Icon = summary.needsBackup ? CloudOff : CheckCircle2;
  return (
    <span className={cn(
      "inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold",
      summary.needsBackup
        ? "border-warning/35 bg-warning-soft/20 text-warning"
        : "border-success/35 bg-success-soft/20 text-success",
    )}>
      <Icon size={13} aria-hidden="true" />
      {bt(summary.headline, summary.needsBackup ? "Backup needs attention" : "Backup ready")}
    </span>
  );
}

interface ActiveCloudUpload extends PersonalCloudUploadProgress {
  readonly projectId: string;
  readonly provider: PersonalCloudProviderId;
}

function personalCloudProviderLabel(provider: PersonalCloudProviderId): string {
  if (provider === "google-drive") return "Google Drive";
  if (provider === "dropbox") return "Dropbox";
  return "OneDrive";
}

function uploadFailureMessage(error: unknown, bt: (ko: string, en: string) => string): string {
  const resolved = resolvePersonalCloudUploadErrorFromCause(error);
  if (resolved) return resolved.slice(0, 500);
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim().slice(0, 500);
  }
  return bt("개인 저장소 업로드를 완료하지 못했어요.", "The personal storage upload could not be completed.");
}

export function StudioSaveFirstProjectLibraryPage({
  initialView,
}: {
  readonly initialView?: InitialLibraryView;
}) {
  const bt = useBilingual("StudioSaveFirstProjectLibraryPage");
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: session } = useSession();
  const l = useBilingualLocalizer("studioProjectLibrary");
  const language = useI18n((state) => state.lang);
  const legacyLocale = localeFromLanguage(language);
  const locale = legacyLocale;
  const authUserId = session?.user?.id ?? null;
  const view = resolveView(searchParams.get("view"), initialView);
  const status: StudioProjectStatus | undefined = view === "archived"
    ? "archived"
    : view === "trash"
      ? "trashed"
      : undefined;
  const library = useStudioProjectLibrary(legacyLocale, status);
  const profiles = useStudioSaveProfiles();
  // storage·exports·publications 진입 시 연결 상태 조회 계약을 유지한다.
  const cloud = usePersonalCloudConnections();
  const reloadCloudConnections = cloud.reload;
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [messageAction, setMessageAction] = useState<{
    readonly label: string;
    readonly onClick?: () => void;
    readonly href?: string;
  } | null>(null);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);
  const [cloudUpload, setCloudUpload] = useState<ActiveCloudUpload | null>(null);

  useEffect(() => {
    const result = searchParams.get("cloud");
    if (result !== "connected" && result !== "error") return;
    const rawProvider = searchParams.get("provider");
    const provider = PERSONAL_CLOUD_PROVIDER_IDS.find((value) => value === rawProvider);
    const label = provider ? personalCloudProviderLabel(provider) : "개인 저장소";
    setMessageAction(null);
    if (result === "connected") {
      setMessage(bt(`${label} 개인 계정을 연결했어요. 이제 프로젝트를 직접 저장할 수 있어요.`, `${label} is connected. Projects can now be saved directly.`));
      void reloadCloudConnections();
    } else {
      const reason = searchParams.get("cloudError");
      setMessage(bt(
        `${label} 연결을 완료하지 못했어요.${reason ? ` (${reason})` : ""}`,
        `${label} connection could not be completed.${reason ? ` (${reason})` : ""}`,
      ));
    }
    const next = new URLSearchParams(searchParams);
    next.delete("cloud");
    next.delete("provider");
    next.delete("cloudError");
    if (result === "error") next.delete("sync");
    setSearchParams(next, { replace: true });
  }, [bt, l, reloadCloudConnections, searchParams, setSearchParams]);

  const allProjects = library.state?.projects ?? [];
  const activeProjects = allProjects.filter((project) => project.status === "active");
  const listedProjects = status ? library.projects : activeProjects;
  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return normalized
      ? listedProjects.filter((project) => (
        project.title.toLocaleLowerCase().includes(normalized)
      ))
      : listedProjects;
  }, [listedProjects, query]);
  const submissions = typeof window === "undefined"
    ? []
    : readStudioSubmissions(window.localStorage).submissions;
  const firstRunSteps = buildFirstRunChecklistSteps(bt, {
    projectCount: allProjects.length,
    maxPageCount: Math.max(0, ...allProjects.flatMap((project) =>
      typeof window === "undefined"
        ? []
        : readStudioProjectDocuments(window.localStorage, project.id).documents.map((doc) => doc.pageCount))),
    maxDocumentCount: Math.max(0, ...allProjects.map((project) =>
      typeof window === "undefined"
        ? 0
        : readStudioProjectDocuments(window.localStorage, project.id).documents.length)),
    submissionStatuses: submissions.map((submission) => submission.status),
    distributionStates: allProjects.map((project) => profiles.profileFor(project.id).distributionState),
  }, typeof window !== "undefined" && activeProjects[0]
    ? resolveStudioProjectResumeTarget(window.localStorage, activeProjects[0], locale).href
    : undefined);

  const createPackage = async (
    project: StudioProjectLibraryEntry,
    profile: StudioSaveProfile,
  ) => {
    const documents = readStudioProjectDocuments(window.localStorage, project.id).documents;
    return (await buildStudioProjectPackageWithWorkspace({
      storage: window.localStorage,
      project,
      documents,
      profile,
      submissions: submissions.filter((submission) => submission.projectId === project.id),
      authUserId,
    })).packageResult;
  };

  const savePackage = async (project: StudioProjectLibraryEntry) => {
    if (typeof window === "undefined" || busyProjectId) return;
    setBusyProjectId(project.id);
    try {
      const target = await chooseStudioProjectPackageSaveTarget(
        studioProjectPackageFileName(project.title),
        window,
        `project-package:${project.id}`,
      );
      const profile = profiles.ensure(project.id) ?? profiles.profileFor(project.id);
      const result = await createPackage(project, profile);
      const method = await writeStudioProjectPackageToTarget(result, target);
      profiles.addProvider(project.id, "local-file");
      const saved = profiles.recordSave(project.id) ?? profile;
      profiles.markSynced(project.id, "local-file:backup", {
        remotePath: result.fileName,
        byteLength: result.blob.size,
        revision: saved.revision,
      });
      setMessage(method === "file-picker"
        ? bt(resolveJosa(`“${project.title}”을(를) 선택한 파일·동기화 폴더에 저장했어요.`), `Saved “${project.title}” to the selected file or synced folder.`)
        : bt(`“${project.title}” 프로젝트 파일을 다운로드했어요.`, `Downloaded the “${project.title}” project file.`));
      setMessageAction({
        label: bt("저장한 파일 열기·복원", "Open or restore saved file"),
        href: "/studio/import",
      });
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setMessage(bt("프로젝트 파일을 저장하지 못했어요. 임시 자동저장본은 그대로 유지돼요.", "The project file could not be saved. The temporary autosave remains intact."));
        setMessageAction({
          label: bt("다시 시도", "Try again"),
          onClick: () => { void savePackage(project); },
        });
      }
    } finally {
      setBusyProjectId(null);
    }
  };

  const connectOrUpload = async (
    project: StudioProjectLibraryEntry,
    provider: PersonalCloudProviderId,
  ) => {
    const connection = cloud.statusFor(provider);
    if (!connection?.configured) {
      setMessageAction(null);
      setMessage(bt(`${personalCloudProviderLabel(provider)} OAuth 서버 설정이 필요해요.`, `${personalCloudProviderLabel(provider)} OAuth server configuration is required.`));
      return;
    }
    if (!connection.connected) {
      await cloud.connect(
        provider,
        `/studio?view=storage&project=${encodeURIComponent(project.id)}&sync=${provider}`,
      );
      return;
    }
    if (typeof window === "undefined" || busyProjectId) return;

    setBusyProjectId(project.id);
    setCloudUpload({
      projectId: project.id,
      provider,
      phase: "preparing",
      uploadedBytes: 0,
      totalBytes: 0,
    });
    const bindingId = `${provider}:backup`;
    try {
      const baseProfile = profiles.ensure(project.id) ?? profiles.profileFor(project.id);
      const prepared = profiles.addProvider(project.id, provider) ?? baseProfile;
      const syncing = profiles.updateBindingStatus(project.id, bindingId, {
        syncState: "syncing",
        connectionRequired: false,
        error: null,
      }) ?? prepared;
      const binding = syncing.bindings.find((entry) => entry.id === bindingId) ?? null;
      const packageResult = await createPackage(project, syncing);
      const credential = await getPersonalCloudAccessToken(provider);
      const uploaded = await uploadPersonalCloudProjectPackage(provider, {
        projectId: project.id,
        result: packageResult,
        binding,
        credential,
        onProgress: (progress) => {
          setCloudUpload({ projectId: project.id, provider, ...progress });
        },
      });
      const saved = profiles.recordSave(project.id) ?? syncing;
      profiles.markSynced(project.id, bindingId, {
        remotePath: uploaded.remotePath,
        remoteId: uploaded.remoteId,
        remoteVersion: uploaded.remoteVersion,
        contentHash: uploaded.contentHash,
        remoteModifiedAt: uploaded.modifiedAt,
        webUrl: uploaded.webUrl,
        byteLength: uploaded.byteLength,
        revision: saved.revision,
      });
      setMessageAction(null);
      setMessage(bt(resolveJosa(`“${project.title}”을(를) ${personalCloudProviderLabel(provider)}에 저장했어요.`), `Saved “${project.title}” to ${personalCloudProviderLabel(provider)}.`));
    } catch (cause) {
      const detail = uploadFailureMessage(cause, bt);
      const uploadError = cause instanceof PersonalCloudUploadError ? cause : null;
      const unauthorized = uploadError?.code === "unauthorized";
      profiles.updateBindingStatus(project.id, bindingId, {
        syncState: uploadError?.code === "conflict"
          ? "conflict"
          : unauthorized
            ? "pending"
            : "error",
        connectionRequired: unauthorized,
        error: detail,
      });
      if (unauthorized) void cloud.reload();
      setMessageAction(null);
      setMessage(detail);
    } finally {
      setCloudUpload(null);
      setBusyProjectId(null);
    }
  };

  const connectOrUploadRef = useRef(connectOrUpload);
  connectOrUploadRef.current = connectOrUpload;
  const handledSyncRequestRef = useRef<string | null>(null);

  useEffect(() => {
    if (searchParams.has("cloud") || cloud.loading) return;
    const rawProvider = searchParams.get("sync");
    const provider = PERSONAL_CLOUD_PROVIDER_IDS.find((value) => value === rawProvider);
    const projectId = searchParams.get("project");
    if (!provider || !projectId) return;
    const project = activeProjects.find((entry) => entry.id === projectId);
    if (!project) return;
    const requestKey = `${projectId}:${provider}`;
    if (handledSyncRequestRef.current === requestKey) return;
    handledSyncRequestRef.current = requestKey;
    const next = new URLSearchParams(searchParams);
    next.delete("sync");
    setSearchParams(next, { replace: true });
    void connectOrUploadRef.current(project, provider);
  }, [activeProjects, cloud.loading, searchParams, setSearchParams]);

  const duplicateProject = (project: StudioProjectLibraryEntry) => {
    if (typeof window === "undefined") return;
    try {
      const duplicate = library.duplicate(project.id);
      if (!duplicate) {
        setMessage(bt("프로젝트 복사본을 만들지 못했어요. 저장 공간을 확인한 뒤 다시 시도하세요.", "Could not create a project copy. Check storage availability and try again."));
        setMessageAction({
          label: bt("다시 시도", "Try again"),
          onClick: () => duplicateProject(project),
        });
        return;
      }
      ensureInitialStudioProjectDocument(window.localStorage, {
        projectId: duplicate.id,
        projectTitle: duplicate.title,
        projectKind: duplicate.kind,
        templateId: duplicate.templateId,
        target: window,
      });
      profiles.ensure(duplicate.id, {
        provider: "browser",
        autoSave: true,
        createVersions: true,
      });
      setMessageAction(null);
      setMessage(bt(`“${project.title}”의 새 비공개 복사본을 만들었어요.`, `Created a new private copy of “${project.title}”.`));
    } catch {
      setMessage(bt("프로젝트 복사본을 만들지 못했어요. 저장 공간을 확인한 뒤 다시 시도하세요.", "Could not create a project copy. Check storage availability and try again."));
      setMessageAction({
        label: bt("다시 시도", "Try again"),
        onClick: () => duplicateProject(project),
      });
    }
  };

  const primaryNavigation: readonly LibraryView[] = ["active", "archived", "trash"];
  const secondaryNavigation: readonly LibraryView[] = ["storage", "exports", "publications"];
  const formatDate = (value: string | null) => dateLabel(value, locale, bt);
  const formatDistribution = (profile: StudioSaveProfile) => distributionLabel(profile, bt);

  return (
    <div data-studio-illustrated-surface="library-secondary" data-route-ready="studio-project-library-secondary" className="min-h-[calc(100dvh-4rem)] bg-canvas [word-break:keep-all]">
      <Container size="wide" className="py-7 sm:py-10">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold tracking-tight text-fg sm:text-4xl">
            {bt(VIEW_LABELS[view].ko, VIEW_LABELS[view].en)}
          </h1>
          <div className="flex flex-wrap gap-2">
            <Link href="/studio/import" className={buttonClass({ variant: "outline", className: "min-h-11" })}>
              {bt("파일 가져오기", "Import files")}
            </Link>
            <Link href="/studio/new" className={buttonClass({ className: "min-h-11 gap-2" })}>
              <Plus size={16} aria-hidden="true" />
              {bt("새 작품 만들기", "Create new work")}
            </Link>
          </div>
        </header>

        <AtelierPageVisualHero
          imageSrc="/brand/atelier-page-heroes/hero-project-library.webp"
          imageAlt={bt("아치형 창가 아래 원고 파일함과 롤 보관함, 초록색 안락의자가 놓인 아뜰리에 서재 일러스트", "Illustration of a sunlit atelier archive library with manuscript binders, rolled drawings, and a green armchair")}
          eyebrow={bt("내 작업 공간", "Workspace")}
          title={bt(VIEW_HERO_TITLES[view].ko, VIEW_HERO_TITLES[view].en)}
          subtitle={bt(VIEW_DESCRIPTIONS[view].ko, VIEW_DESCRIPTIONS[view].en)}
          chips={[
            { label: bt("진행 작품", "Active"), value: String(activeProjects.length) },
            { label: bt("제출 기록", "Submissions"), value: String(submissions.length) },
            { label: bt("보관 원칙", "Storage"), value: bt("로컬 우선", "Local first") },
          ]}
          disclosureLabel={bt("안내 · 저장·게시 독립 원칙", "Details · Independent storage and publishing")}
        >
          <p className="m-0">
            {bt("저장, 백업, 내보내기, 외부 제출, ToonStudio 게시는 서로 독립적으로 관리돼요.", "Saving, backup, export, external submission and ToonStudio publishing are managed independently.")}
          </p>
        </AtelierPageVisualHero>

        <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <nav className="overflow-x-auto" aria-label={bt("내 작업 보기", "My work views")}>
            <div className="flex min-w-max gap-1 rounded-2xl border border-line bg-card p-1">
              {primaryNavigation.map((candidate) => (
                <Link
                  key={candidate}
                  href={viewHref(candidate)}
                  aria-current={candidate === view ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-xl px-3 text-xs font-bold",
                    candidate === view ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  {bt(VIEW_LABELS[candidate].ko, VIEW_LABELS[candidate].en)}
                </Link>
              ))}
            </div>
          </nav>
          <nav className="flex flex-wrap items-center gap-1" aria-label={bt("저장과 배포", "Storage and distribution")}>
            {secondaryNavigation.map((candidate) => (
              <Link
                key={candidate}
                href={viewHref(candidate)}
                aria-current={candidate === view ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-xl px-3 text-xs font-semibold",
                  candidate === view ? "bg-raised text-accent" : "text-fg-3 hover:bg-card hover:text-fg",
                )}
              >
                {bt(VIEW_LABELS[candidate].ko, VIEW_LABELS[candidate].en)}
              </Link>
            ))}
          </nav>
        </div>

        {message ? (
          <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft/20 px-3 py-2 text-sm font-semibold text-fg">
            <span>{message}</span>
            <div className="flex flex-wrap items-center gap-3">
              {messageAction?.onClick ? (
                <button type="button" onClick={messageAction.onClick} className="min-h-11 text-xs font-bold text-accent underline underline-offset-4">{messageAction.label}</button>
              ) : messageAction?.href ? (
                <Link href={messageAction.href} className="inline-flex min-h-11 items-center text-xs font-bold text-accent underline underline-offset-4">{messageAction.label}</Link>
              ) : null}
              <button type="button" onClick={() => { setMessage(null); setMessageAction(null); }} className="min-h-11 text-xs underline">{bt("닫기", "Dismiss")}</button>
            </div>
          </div>
        ) : null}
        {library.error || profiles.error ? (
          <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/35 bg-danger-soft/15 px-3 py-2 text-sm font-semibold text-danger">
            <span className="min-w-0 break-words">{library.error ?? profiles.error}</span>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => { library.reload(); profiles.reload(); void cloud.reload(); }} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-danger/40 px-3 text-xs font-bold text-danger hover:bg-danger-soft/20">
                <RotateCcw size={14} aria-hidden="true" />
                {bt("다시 시도", "Try again")}
              </button>
              <Link href="/studio" className="inline-flex min-h-11 items-center text-xs font-bold text-danger underline underline-offset-4">{bt("내 작업으로 이동", "Go to My work")}</Link>
              <Link href="/studio/import" className="inline-flex min-h-11 items-center text-xs font-bold text-danger underline underline-offset-4">{bt("파일에서 복원", "Restore from file")}</Link>
            </div>
          </div>
        ) : null}

        {view === "active" ? (
          <details className="group mt-5 rounded-2xl border border-line bg-card px-4 py-1">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
              <span>{bt("빠른 시작 · 처음 시작 순서", "Quick start · Getting started")}</span>
              <ChevronDown size={16} className="pointer-events-none shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <div className="border-t border-line/70 pb-4">
              <StudioQuickStart locale={legacyLocale} />
              {activeProjects.length > 0 ? (
                <FirstRunChecklist
                  title={bt("처음 시작 순서", "Getting started")}
                  skipLabel={bt("건너뛰기", "Skip")}
                  autoLabel={bt("자동 확인", "Auto-checked")}
                  manualLabel={bt("직접 체크", "Check yourself")}
                  storageKey="toonstudio:first-run-checklist:project-library"
                  steps={firstRunSteps}
                  className="mt-5"
                />
              ) : null}
            </div>
          </details>
        ) : null}

        {(view === "active" || view === "archived" || view === "trash") ? (
          <section className="mt-7">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative block min-w-0 max-w-md flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" size={16} aria-hidden="true" />
                <span className="sr-only">{bt("프로젝트 검색", "Search projects")}</span>
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={bt("내 작업 검색", "Search my work")} className="min-h-11 w-full rounded-xl border border-line bg-card pl-10 pr-3 text-sm text-fg outline-none focus:border-accent" />
              </label>
              {query.trim().length > 0 ? (
                <button type="button" onClick={() => setQuery("")} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{bt("검색어 지우기", "Clear search")}</button>
              ) : null}
            </div>
            {filteredProjects.length === 0 ? (
              view === "active" && query.trim().length === 0 ? (
                <div className="mt-5">
                  <StudioProjectLibraryEmptyVisual locale={legacyLocale} checklistSteps={firstRunSteps} />
                </div>
              ) : (
                <div className="mt-5 rounded-3xl border border-dashed border-line bg-card/60 px-5 py-14 text-center">
                  <FolderOpen size={24} className="mx-auto text-fg-3" aria-hidden="true" />
                  <h2 className="mt-3 text-xl font-bold text-fg">{bt("표시할 작업이 없어요", "No work to show")}</h2>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                    {query.trim().length > 0 ? (
                      <button type="button" onClick={() => setQuery("")} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{bt("검색어 지우기", "Clear search")}</button>
                    ) : null}
                    {view === "active" ? (
                      <Link href="/studio/new" className={buttonClass({ className: "min-h-11 gap-2" })}><Plus size={16} aria-hidden="true" />{bt("새 작품 만들기", "Create new work")}</Link>
                    ) : (
                      <Link href="/studio" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>{bt("내 작업으로 돌아가기", "Back to My work")}</Link>
                    )}
                  </div>
                </div>
              )
            ) : view === "active" ? (
              <div className="mt-5 grid gap-3.5 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredProjects.map((project) => {
                  const profile = profiles.profileFor(project.id);
                  const resumeTarget = resolveStudioProjectResumeTarget(window.localStorage, project, locale);
                  return (
                    <article key={project.id} className="min-w-0 overflow-hidden rounded-2xl border border-line bg-card p-3.5 shadow-sm sm:p-4">
                      <StudioProjectCardThumbnail authUserId={authUserId} locale={legacyLocale} project={project} />
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex min-h-7 items-center gap-1 rounded-full bg-accent-soft px-2.5 text-xs font-bold text-accent"><ShieldCheck size={13} aria-hidden="true" />{bt("나만 보기", "Owner only")}</span>
                        <SaveBadge profile={profile} />
                      </div>
                      <h2
                        title={project.title}
                        data-studio-project-title="true"
                        className="mt-3 line-clamp-2 break-words text-base font-bold leading-snug text-fg [overflow-wrap:anywhere] sm:text-lg"
                      >
                        {project.title}
                      </h2>
                      <span className="mt-1 block text-xs tabular-nums text-fg-3">{bt("마지막 작업", "Last opened")} {formatDate(project.lastOpenedAt)}</span>
                      {resumeTarget.summary ? (
                        <details className={cn("mt-2 rounded-xl border px-3 py-1 text-xs leading-5", resumeTarget.exact ? "border-accent/30 bg-accent-soft/20 text-fg-2" : "border-line bg-panel/55 text-fg-3")}>
                          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-bold text-fg [&::-webkit-details-marker]:hidden">
                            <span>{resumeTarget.exact ? bt("최근 위치 기억됨", "Recent position remembered") : bt("최근 문서로 이동", "Continue in recent document")}</span>
                            <ChevronDown size={14} className="pointer-events-none shrink-0" aria-hidden="true" />
                          </summary>
                          <p className="m-0 break-words pb-2">{resumeTarget.summary}</p>
                        </details>
                      ) : null}
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs tabular-nums text-fg-2">
                        <span className="rounded-full bg-panel px-2.5 py-1">
                          {bt("저장", "Save")} · <strong className="font-semibold text-fg">{formatDate(profile.lastManualSaveAt)}</strong>
                        </span>
                        <span className="rounded-full bg-panel px-2.5 py-1">
                          {bt("배포", "Dist")} · <strong className="font-semibold text-fg">{formatDistribution(profile)}</strong>
                        </span>
                      </div>
                      <details className="mt-3 border-t border-line/70 pt-2">
                        <summary className="flex min-h-11 cursor-pointer list-none items-center py-1.5 text-xs font-bold text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">{bt("저장 위치 관리", "Manage storage")}</summary>
                        <div className="mt-2 space-y-2.5">
                          <div className="divide-y divide-line/60">
                            {profile.bindings.map((binding) => (
                              <div key={binding.id} className="py-2 first:pt-0 last:pb-0">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <strong className="block truncate text-xs font-bold text-fg-2">{binding.label}</strong>
                                    <span className="mt-0.5 block text-xs tabular-nums text-fg-3">
                                      {binding.lastSyncedAt ? `${bt("마지막 저장", "Last saved")} ${formatDate(binding.lastSyncedAt)}` : binding.connectionRequired ? bt("계정 연결 필요", "Account connection required") : bt("작업 사본", "Working copy")}
                                    </span>
                                  </div>
                                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-bold", binding.syncState === "synced" ? "bg-success-soft/20 text-success" : binding.syncState === "error" || binding.syncState === "conflict" ? "bg-danger-soft/20 text-danger" : "bg-warning-soft/20 text-warning")}>
                                    {binding.syncState === "synced" ? bt("저장됨", "Saved") : binding.syncState === "syncing" ? bt("저장 중", "Saving") : binding.syncState === "conflict" ? bt("충돌", "Conflict") : binding.syncState === "error" ? bt("오류", "Error") : bt("대기", "Pending")}
                                  </span>
                                </div>
                                {binding.error ? <p className="mt-1.5 text-xs leading-4 text-danger">{binding.error}</p> : null}
                                {binding.webUrl ? <a href={binding.webUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex min-h-11 items-center gap-1 text-xs font-bold text-accent">{bt("원격 파일 열기", "Open remote file")}<ExternalLink size={11} aria-hidden="true" /></a> : null}
                              </div>
                            ))}
                          </div>
                          <div className="border-t border-line/60 pt-2.5">
                            <PersonalCloudUploadActions locale={legacyLocale} connections={cloud.connections} busyProvider={cloudUpload?.projectId === project.id ? cloudUpload.provider : cloud.busyProvider} progress={cloudUpload?.projectId === project.id ? cloudUpload : null} disabled={Boolean(busyProjectId && busyProjectId !== project.id)} onAction={(provider) => { void connectOrUpload(project, provider); }} />
                          </div>
                        </div>
                      </details>
                      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
                        <Link href={resumeTarget.href} onClick={() => { library.touch(project.id, resumeTarget.documentId); }} className={buttonClass({ size: "sm", className: "min-h-11 flex-1 gap-1.5" })}><FolderOpen size={15} aria-hidden="true" />{bt("이어서 작업", "Continue")}</Link>
                        <button type="button" onClick={() => { void savePackage(project); }} disabled={busyProjectId === project.id} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}><Download size={15} aria-hidden="true" />{bt("저장", "Save")}</button>
                        <button type="button" onClick={() => duplicateProject(project)} aria-label={bt("프로젝트 복제", "Duplicate project")} className={buttonClass({ variant: "quiet", size: "icon", className: "size-11" })}><Copy size={15} aria-hidden="true" /></button>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                        <button type="button" onClick={() => { library.archive(project.id); }} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold text-fg-3 hover:bg-raised hover:text-fg">{bt("보관", "Archive")}</button>
                        <button type="button" onClick={() => { library.trash(project.id); }} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold text-danger hover:bg-danger-soft/20">{bt("휴지통", "Trash")}</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="mt-5 space-y-3">
                {filteredProjects.map((project) => (
                  <article key={project.id} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <h2 title={project.title} className="line-clamp-2 break-words font-bold text-fg [overflow-wrap:anywhere]">{project.title}</h2>
                      <span className="mt-1 block text-xs tabular-nums text-fg-3">{formatDate(project.updatedAt)}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => { if (view === "archived") library.activate(project.id); else library.restore(project.id); }} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}><RotateCcw size={14} aria-hidden="true" />{bt("복원", "Restore")}</button>
                      {view === "trash" ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!library.removePermanently(project.id)) return;
                            profiles.remove(project.id);
                            if (typeof window !== "undefined") {
                              for (const document of readStudioProjectDocuments(window.localStorage, project.id).documents) {
                                removeStudioExactResumeContext(window.localStorage, project.id, document.id);
                              }
                              window.localStorage.removeItem(studioProjectDocumentStorageKey(project.id));
                            }
                            setMessageAction(null);
                            setMessage(bt("프로젝트를 완전히 삭제했어요.", "Permanently deleted the project."));
                          }}
                          className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 text-danger" })}
                        >
                          <Trash2 size={14} aria-hidden="true" />{bt("완전 삭제", "Delete")}
                        </button>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : (
          <StudioProjectLibrarySecondaryViews
            view={view}
            legacyLocale={legacyLocale}
            activeProjects={activeProjects}
            submissions={submissions}
            cloud={cloud}
            cloudUpload={cloudUpload}
            busyProjectId={busyProjectId}
            profileFor={profiles.profileFor}
            dateLabel={formatDate}
            distributionLabel={formatDistribution}
            onSavePackage={(project) => { void savePackage(project); }}
            onConnectOrUpload={(project, provider) => { void connectOrUpload(project, provider); }}
            bt={bt}
          />
        )}

        <footer className="mt-10 border-t border-line pt-5 text-xs leading-5 text-fg-3">
          <details className="group rounded-xl border border-line bg-panel/55 px-3 py-1">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
              <span>{bt("저장·게시 독립 안내", "Storage & publishing notice")}</span>
              <ChevronDown size={14} className="pointer-events-none shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <p className="m-0 border-t border-line/70 py-2.5">
              {bt("저장, 백업, 내보내기, 외부 제출, ToonStudio 게시는 서로 독립적으로 관리돼요.", "Saving, backup, export, external submission and ToonStudio publishing are managed independently.")}
            </p>
          </details>
        </footer>
      </Container>
    </div>
  );
}
