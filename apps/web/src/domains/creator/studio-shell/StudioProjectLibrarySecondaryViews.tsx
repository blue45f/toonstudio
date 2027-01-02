import { ChevronDown, ExternalLink, FileArchive, HardDrive, Plus, Send, Upload } from "lucide-react";
import { Suspense } from "react";

import Link from "@/shared/navigation/router-link";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import type { PersonalCloudProviderId } from "../save-first/personal-cloud-client";
import type { PersonalCloudUploadProgress } from "../save-first/personal-cloud-upload";
import { STUDIO_EXPORT_PRESETS } from "../save-first/studio-export-presets";
import type { StudioSubmission } from "../save-first/studio-submission-store";
import { studioSaveSafetySummary, type StudioSaveProfile } from "../save-first/studio-save-profile";
import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import { PersonalCloudConnectionPanel } from "./PersonalCloudConnectionPanel";
import { PersonalCloudUploadActions } from "./PersonalCloudUploadActions";
import type { usePersonalCloudConnections } from "./usePersonalCloudConnections";

const StudioPersonalCloudBackupPanel = lazyRetry(
  () =>
    import("../save-first/StudioPersonalCloudBackupPanel").then((module) => ({
      default: module.StudioPersonalCloudBackupPanel,
    })),
  "StudioProjectLibraryCloudBackupPanel",
);

interface ActiveCloudUpload extends PersonalCloudUploadProgress {
  readonly projectId: string;
  readonly provider: PersonalCloudProviderId;
}

export interface StudioProjectLibrarySecondaryViewsProps {
  readonly view: "storage" | "exports" | "publications";
  readonly legacyLocale: "ko" | "en";
  readonly activeProjects: readonly StudioProjectLibraryEntry[];
  readonly submissions: readonly StudioSubmission[];
  readonly cloud: ReturnType<typeof usePersonalCloudConnections>;
  readonly cloudUpload: ActiveCloudUpload | null;
  readonly busyProjectId: string | null;
  readonly profileFor: (projectId: string) => StudioSaveProfile;
  readonly dateLabel: (value: string | null) => string;
  readonly distributionLabel: (profile: StudioSaveProfile) => string;
  readonly onSavePackage: (project: StudioProjectLibraryEntry) => void;
  readonly onConnectOrUpload: (project: StudioProjectLibraryEntry, provider: PersonalCloudProviderId) => void;
  readonly bt: (ko: string, en: string) => string;
}

export function StudioProjectLibrarySecondaryViews({
  view,
  legacyLocale,
  activeProjects,
  submissions,
  cloud,
  cloudUpload,
  busyProjectId,
  profileFor,
  dateLabel,
  distributionLabel,
  onSavePackage,
  onConnectOrUpload,
  bt,
}: StudioProjectLibrarySecondaryViewsProps) {
  if (view === "storage") {
    return (
      <div className="mt-7 space-y-5 [word-break:keep-all]">
        <PersonalCloudConnectionPanel locale={legacyLocale} controller={cloud} />

        <details className="group rounded-2xl border border-line bg-card px-4 py-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
            <span>{bt("원본 파일 백업 도구", "Original-file backup tools")}</span>
            <ChevronDown size={16} className="pointer-events-none shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="border-t border-line/70 py-4">
            <Suspense fallback={<p role="status" className="text-sm text-fg">{bt("원본 백업 도구 준비 중", "Preparing original-file backup tools")}</p>}>
              <StudioPersonalCloudBackupPanel projects={activeProjects} />
            </Suspense>
          </div>
        </details>

        <section className="rounded-2xl border border-line bg-card p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <HardDrive size={18} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-fg">{bt("프로젝트 저장 위치", "Project storage locations")}</h2>
              <details className="group mt-1">
                <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
                  <span>{bt("저장 위치 안내", "Storage location details")}</span>
                  <ChevronDown size={14} className="pointer-events-none shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                </summary>
                <p className="m-0 pb-2 text-xs leading-5 text-fg-3">
                  {bt("로컬 파일 백업과 연결한 개인 드라이브 업로드를 프로젝트별로 관리해요.", "Manage local file backups and connected personal-drive uploads per project.")}
                </p>
              </details>
            </div>
          </div>

          {activeProjects.length === 0 ? (
            <div className="mt-4 rounded-xl bg-panel/60 px-4 py-6 text-center">
              <span className="block text-sm font-semibold text-fg-2">{bt("저장할 비공개 작업이 없어요.", "There are no private projects to save.")}</span>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Link href="/studio/new" className={buttonClass({ size: "sm", className: "min-h-11 gap-1.5" })}>
                  <Plus size={15} aria-hidden="true" />
                  {bt("새 작품 만들기", "Create new work")}
                </Link>
                <Link href="/studio/import" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                  {bt(".toonstudio 파일 열기", "Open .toonstudio file")}
                </Link>
                <Link href="/studio" className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11" })}>
                  {bt("내 작업으로 이동", "Go to My work")}
                </Link>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {activeProjects.map((project) => {
                const profile = profileFor(project.id);
                const summary = studioSaveSafetySummary(profile);
                return (
                  <article key={project.id} className="rounded-xl border border-line bg-panel/45 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <h3 className="font-bold text-fg">{project.title}</h3>
                        <span className={cn("mt-1 block text-xs font-semibold", summary.needsBackup ? "text-warning" : "text-success")}>{summary.headline}</span>
                        <span className="mt-1 block text-xs tabular-nums text-fg-3">
                          {bt("마지막 수동 저장", "Last manual save")} {dateLabel(profile.lastManualSaveAt)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSavePackage(project)}
                        disabled={busyProjectId === project.id}
                        className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-2" })}
                      >
                        <FileArchive size={15} aria-hidden="true" />
                        {bt(".toonstudio 파일 저장", "Save .toonstudio file")}
                      </button>
                    </div>
                    <div className="mt-4 border-t border-line pt-3">
                      <PersonalCloudUploadActions
                        locale={legacyLocale}
                        connections={cloud.connections}
                        busyProvider={cloudUpload?.projectId === project.id ? cloudUpload.provider : cloud.busyProvider}
                        progress={cloudUpload?.projectId === project.id ? cloudUpload : null}
                        disabled={Boolean(busyProjectId && busyProjectId !== project.id)}
                        onAction={(provider) => onConnectOrUpload(project, provider)}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  if (view === "exports") {
    return (
      <section className="mt-7 grid gap-5 lg:grid-cols-[1.3fr_0.7fr] [word-break:keep-all]">
        <div className="rounded-2xl border border-line bg-card p-5">
          <h2 className="text-lg font-bold text-fg">{bt("플랫폼별 내보내기", "Platform exports")}</h2>
          {activeProjects.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-line bg-panel/60 p-4">
              <div className="flex flex-wrap gap-2">
                <Link href="/studio/new" className={buttonClass({ size: "sm", className: "min-h-11 gap-1.5" })}>
                  <Plus size={15} aria-hidden="true" />
                  {bt("새 작품 만들기", "Create new work")}
                </Link>
                <Link href="/studio/import" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                  {bt("파일 가져오기", "Import files")}
                </Link>
                <Link href="/studio" className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11" })}>
                  {bt("내 작업으로 이동", "Go to My work")}
                </Link>
              </div>
              <details className="group mt-3 border-t border-line/70 pt-1">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
                  <span>{bt("내보내기 시작 안내", "Export setup note")}</span>
                  <ChevronDown size={14} className="pointer-events-none shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                </summary>
                <p className="m-0 pb-2 text-xs leading-5 text-fg-2">
                  {bt("내보낼 진행 중 작품이 없어요. 새 작품을 시작하거나 .toonstudio 파일을 가져오면 각 플랫폼 규격으로 바로 내보낼 수 있어요.", "There are no active projects to export. Start new work or import a .toonstudio file to export directly in each platform preset.")}
                </p>
              </details>
            </div>
          ) : null}
          <div className="mt-4 space-y-3">
            {STUDIO_EXPORT_PRESETS.map((preset) => (
              <article key={preset.id} className="flex flex-col gap-3 rounded-xl border border-line bg-panel/55 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-bold text-fg">{preset.labelKo}</h3>
                  <span className="mt-1 block text-xs tabular-nums text-fg-3">
                    {preset.exactWidth ? `${preset.exactWidth}px` : `max ${preset.maxWidth ?? "—"}px`} · {preset.formats.join("/").toUpperCase()}
                  </span>
                </div>
                {activeProjects[0] ? (
                  <Link
                    href={`/studio/p/${encodeURIComponent(activeProjects[0].id)}/export?preset=${encodeURIComponent(preset.id)}`}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
                  >
                    <Upload size={14} aria-hidden="true" />
                    {bt("내보내기 열기", "Open export")}
                  </Link>
                ) : null}
              </article>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-card p-5">
          <h2 className="text-lg font-bold text-fg">{bt("외부 제출 기록", "External submissions")}</h2>
          {submissions.length === 0 ? (
            <span className="mt-3 block text-sm leading-6 text-fg-3">{bt("아직 제출 기록이 없어요.", "No submissions yet.")}</span>
          ) : (
            <div className="mt-3 space-y-2">
              {submissions.slice().reverse().map((submission) => (
                <article key={submission.id} className="rounded-xl bg-panel/60 p-3">
                  <strong className="block text-xs font-bold text-fg">{submission.platform}</strong>
                  <span className="mt-1 block text-xs tabular-nums text-fg-3">{submission.status} · revision {submission.sourceRevision}</span>
                  {submission.externalUrl ? (
                    <a href={submission.externalUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1 text-xs font-bold text-accent">
                      {bt("외부 작품 열기", "Open external work")}
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="mt-7 rounded-2xl border border-line bg-card p-5 [word-break:keep-all]">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-panel text-fg-2">
          <Send size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-fg">{bt("게시는 선택 사항이에요", "Publishing is optional")}</h2>
          <details className="group mt-1">
            <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
              <span>{bt("원본·게시 분리 원칙", "Original vs. publication")}</span>
              <ChevronDown size={14} className="pointer-events-none shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <p className="m-0 max-w-2xl pb-2 text-xs leading-5 text-fg-2">
              {bt("저장된 원본과 게시물은 별개예요. 게시를 중단해도 비공개 원본은 유지돼요.", "Saved originals and publications are separate. Unpublishing keeps the private original.")}
            </p>
          </details>
        </div>
      </div>
      {activeProjects.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-line bg-panel/50 p-5 text-center">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link href="/studio/new" className={buttonClass({ size: "sm", className: "min-h-11 gap-1.5" })}>
              <Plus size={15} aria-hidden="true" />
              {bt("새 작품 만들기", "Create new work")}
            </Link>
            <Link href="/studio/import" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
              {bt("파일 가져오기", "Import files")}
            </Link>
            <Link href="/studio" className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11" })}>
              {bt("내 작업으로 이동", "Go to My work")}
            </Link>
          </div>
          <details className="group mx-auto mt-3 max-w-xl border-t border-line/70 pt-1 text-left">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
              <span>{bt("게시 시작 안내", "Publishing setup note")}</span>
              <ChevronDown size={14} className="pointer-events-none shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <p className="m-0 pb-2 text-xs leading-5 text-fg-2">
              {bt("게시할 진행 중 작품이 없어요. 새 작품을 만들거나 저장한 프로젝트 파일을 열어 작업을 시작한 뒤 원하는 시점에 게시하세요.", "There are no active projects to publish. Create new work or open a saved project file first, then publish whenever you are ready.")}
            </p>
          </details>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {activeProjects.map((project) => {
            const profile = profileFor(project.id);
            return (
              <article key={project.id} className="flex flex-col gap-3 rounded-xl border border-line bg-panel/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-bold text-fg">{project.title}</h3>
                  <span className="mt-1 block text-xs text-fg-3">
                    {distributionLabel(profile)} · {profile.accessMode === "public" ? bt("공개", "Public") : bt("나만 보기", "Owner only")}
                  </span>
                </div>
                <Link
                  href={`/studio/p/${encodeURIComponent(project.id)}/export?intent=publish`}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                >
                  {bt("배포 옵션 열기", "Open distribution options")}
                </Link>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
