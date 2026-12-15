import { useEffect, useState } from "react";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { buttonClass } from "@/shared/components/ui/button-utils";
import type { GeneratedVideoProjectScope } from "../generative/generated-video-project";
import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import { PERSONAL_CLOUD_PROVIDER_IDS, type PersonalCloudProviderId } from "./personal-cloud-client";
import { usePersonalCloudBackup, type PersonalCloudBackupDependencies } from "./use-personal-cloud-backup";

export interface StudioPersonalCloudBackupPanelProps {
  readonly projects?: readonly Pick<StudioProjectLibraryEntry, "id" | "title">[];
  readonly scope?: GeneratedVideoProjectScope | null;
  readonly beforeBackup?: () => Promise<boolean>; readonly disabled?: boolean; readonly onBusyChange?: (busy: boolean) => void;
  readonly dependencies?: PersonalCloudBackupDependencies;
}
const labels: Readonly<Record<PersonalCloudProviderId, string>> = { "google-drive": "Google Drive", dropbox: "Dropbox", onedrive: "OneDrive" };
const fieldClass = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg";

/** 신규 기기에서도 프로젝트 선택 없이 원격 목록을 열고 새 프로젝트로 복원할 수 있다. */
export function StudioPersonalCloudBackupPanel({ projects = [], scope: fixedScope, beforeBackup, disabled, dependencies, onBusyChange }: StudioPersonalCloudBackupPanelProps) {
  const bt = useBilingual("studio.personalCloudBackup.panel");
  const ownerId = getAuthUserId() ?? "local";
  const [provider, setProvider] = useState<PersonalCloudProviderId>("google-drive");
  const [selected, setSelected] = useState({ ownerId, projectId: "" });
  const selectedProject = selected.ownerId === ownerId ? projects.find((project) => project.id === selected.projectId) : undefined;
  const scope = fixedScope !== undefined ? fixedScope : selectedProject ? { ownerId, projectId: selectedProject.id } : null;
  const cloud = usePersonalCloudBackup({ provider, scope, beforeBackup, disabled }, dependencies);
  useEffect(() => { onBusyChange?.(cloud.busy); return () => { onBusyChange?.(false); }; }, [cloud.busy, onBusyChange]);
  const button = buttonClass({ variant: "outline", size: "sm", className: "min-h-11 min-w-11 whitespace-normal [word-break:keep-all]" });
  const manifest = cloud.inspection?.manifest;
  const phase = cloud.progress?.phase;
  const progressLabel = phase === "preparing" ? bt("기기 원본 확인 중", "Checking device originals")
    : phase === "uploading" ? bt("원본 업로드 중", "Uploading originals")
      : phase === "verifying" ? bt("원격 파일 검증 중", "Verifying remote files")
        : phase === "publishing" ? bt("백업 목록 저장 중", "Saving the backup manifest")
          : phase === "downloading" ? bt("백업 내려받는 중", "Downloading the backup")
            : phase === "restoring" ? bt("새 프로젝트 복원 중", "Restoring a new project")
              : cloud.operation === "loading-connections" ? bt("연결 확인 중", "Checking connections")
                : cloud.operation === "connecting" ? bt("계정 연결 준비 중", "Preparing account connection")
                  : cloud.operation === "listing" ? bt("백업 목록 읽는 중", "Loading backup list")
                    : cloud.operation === "inspecting" ? bt("선택한 백업 확인 중", "Inspecting the selected backup") : "";
  return <section aria-label={bt("콘티·영상 개인 클라우드 백업", "Storyboard and video personal cloud backup")}
    className="min-w-0 space-y-4 rounded-2xl border border-line bg-card p-4 text-fg [overflow-wrap:anywhere] [word-break:keep-all] sm:p-5" data-testid="personal-cloud-backup-panel">
    <div className="space-y-2">
      <h2 className="text-lg font-bold">{bt("콘티·영상 원본 백업과 복원", "Back up and restore storyboard and video originals")}</h2>
      <p className="text-sm leading-6 text-fg-2">{bt("기기에 저장한 콘티, 이미지 원본, 완료된 채색·레이어, 영상 편집·자막·오디오와 기존 캔버스 원고를 개인 드라이브에 보관해요. 복원할 때는 새 프로젝트를 만들어요.", "Keep saved storyboards, original images, completed coloring and layers, video edits, captions, audio and existing canvas documents in your personal drive. Restore creates a new project.")}</p>
      <p className="text-sm leading-6 text-fg-2">{bt("직접 백업 버튼을 누를 때만 전송해요. 완료될 때까지 탭을 열어 두세요. API 키·앱 설정·진행 중인 AI 작업은 포함하지 않아요.", "Files are sent only when you press Back up. Keep this tab open until completion. API keys, app settings and in-progress AI jobs are excluded.")}</p>
    </div>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label className="min-w-0 space-y-1 text-sm font-semibold">{bt("개인 클라우드", "Personal cloud")}
        <select className={fieldClass} value={provider} disabled={cloud.busy} onChange={(event) => {
          const next = PERSONAL_CLOUD_PROVIDER_IDS.find((item) => item === event.target.value); if (next) setProvider(next);
        }}>{PERSONAL_CLOUD_PROVIDER_IDS.map((id) => <option key={id} value={id}>{labels[id]}</option>)}</select>
      </label>
      {fixedScope === undefined ? <label className="min-w-0 space-y-1 text-sm font-semibold">{bt("백업할 기기 프로젝트", "Device project to back up")}
        <select className={fieldClass} disabled={cloud.busy} value={selectedProject?.id ?? ""} onChange={(event) => setSelected({ ownerId, projectId: event.target.value })}>
          <option value="">{bt("프로젝트 선택 · 복원만 할 때는 생략", "Select a project · optional for restore")}</option>
          {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
        </select>
      </label> : <div className="min-w-0 rounded-xl border border-line p-3 text-sm leading-6">
        {bt("이 영상 편집 프로젝트를 백업해요. 최신 편집을 기기에 저장한 뒤 원본을 수집해요.", "Back up this video editing project. The latest edit is saved to the device before originals are collected.")}
      </div>}
    </div>
    <p className="text-sm leading-6 text-fg-2">{cloud.connection?.connected
      ? `${labels[provider]} · ${cloud.connection.accountLabel ?? bt("연결됨", "Connected")}`
      : cloud.connection?.reason ?? bt("계정 연결 상태를 확인해 주세요.", "Check the account connection.")}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={cloud.busy || disabled} onClick={() => { void cloud.reloadConnections(); }}>{bt("연결 다시 확인", "Refresh connection")}</button>
      {!cloud.connection?.connected ? <button type="button" className={button} disabled={cloud.busy || disabled || !cloud.connection?.configured} onClick={() => { void cloud.connect(); }}>{bt("개인 드라이브 연결", "Connect personal drive")}</button> : null}
      <button type="button" className={button} disabled={!cloud.canBackup} onClick={() => { void cloud.backup(); }}>{bt("원본 포함 새 백업 만들기", "Create a backup with originals")}</button>
      <button type="button" className={button} disabled={cloud.busy || disabled || !cloud.connection?.connected} onClick={() => { void cloud.list(); }}>{bt("백업 목록 새로 읽기", "Refresh backup list")}</button>
      {cloud.busy ? <button type="button" className={button} onClick={cloud.cancel}>{bt("중단", "Stop")}</button> : null}
    </div>
    {cloud.busy ? <p role="status" aria-live="polite" className="rounded-xl bg-panel p-3 text-sm leading-6">{progressLabel}{cloud.progress && cloud.progress.totalFiles > 0 ? ` · ${cloud.progress.completedFiles}/${cloud.progress.totalFiles}` : ""}</p> : null}
    {cloud.error ? <div role="alert" className="space-y-2 rounded-xl border border-danger/40 bg-danger-soft/15 p-3 text-sm leading-6 text-danger">
      <p>{cloud.error}</p><p>{bt("원본을 유지했어요. 연결·용량을 확인한 뒤 같은 작업 버튼으로 다시 시도할 수 있어요.", "Originals were retained. Check the connection and capacity, then retry with the same action button.")}</p>
    </div> : null}
    {cloud.message ? <p role="status" className="rounded-xl border border-line bg-panel p-3 text-sm leading-6">{cloud.message}</p> : null}
    {cloud.listedAccountId ? <div className="min-w-0 space-y-3 border-t border-line pt-4">
      <p className="text-sm font-semibold">{bt("백업 목록", "Backup list")} · {cloud.listedAccountLabel ?? labels[provider]}</p>
      {cloud.files.length ? <>
        <label className="block min-w-0 space-y-1 text-sm font-semibold">{bt("복원할 백업", "Backup to restore")}
          <select className={fieldClass} value={cloud.selectedId} disabled={cloud.busy} onChange={(event) => cloud.selectFile(event.target.value)}>
            <option value="">{bt("백업 선택", "Select a backup")}</option>
            {cloud.files.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}
          </select>
        </label>
        {cloud.selectedFile ? <p className="text-sm leading-6 text-fg-2">{cloud.selectedFile.name}<br />{cloud.selectedFile.modifiedAt}</p> : null}
        <button type="button" className={button} disabled={!cloud.selectedFile || cloud.busy || disabled} onClick={() => { void cloud.inspect(); }}>{bt("선택한 백업 내용 확인", "Inspect selected backup")}</button>
      </> : <p className="text-sm leading-6 text-fg-2">{bt("완성된 백업이 없어요. 이 기기의 프로젝트가 없어도 다른 기기에서 만든 백업이 있으면 여기에 표시돼요.", "No completed backups were found. Backups from other devices appear here even when this device has no projects.")}</p>}
    </div> : null}
    {manifest ? <div className="space-y-3 rounded-xl border border-line bg-panel p-3" data-testid="personal-cloud-backup-inspection">
      <h3 className="font-semibold">{manifest.projectTitle}</h3>
      <dl className="grid min-w-0 gap-2 text-sm leading-6 sm:grid-cols-2">
        <div><dt className="font-semibold">{bt("백업 시각", "Backup time")}</dt><dd>{manifest.createdAtIso}</dd></div>
        <div><dt className="font-semibold">{bt("검증할 원본", "Originals to verify")}</dt><dd>{manifest.assets.length} · {Math.ceil(manifest.assets.reduce((sum, part) => sum + part.bytes, 0) / 1024 / 1024)} MiB</dd></div>
        <div><dt className="font-semibold">{bt("추가 제작 데이터", "Production data")}</dt><dd>{[manifest.story !== null ? bt("콘티·이미지", "Storyboard and images") : null, manifest.video !== null ? bt("영상 편집·입력 미디어", "Video edits and source media") : null, manifest.completedColor?.records.length ? bt(`완료 채색 ${manifest.completedColor.records.length}개·원본과 레이어`, `${manifest.completedColor.records.length} completed coloring results, originals and layers`) : null].filter(Boolean).join(" · ") || bt("기존 캔버스 원고", "Existing canvas documents")}</dd></div>
      </dl>
      <p className="text-sm leading-6">{bt("모든 원본을 내려받아 검증한 뒤 새 프로젝트로 복원해요. 현재 프로젝트는 자동으로 덮어쓰지 않아요.", "All originals are downloaded and verified before restoring a new project. The current project is never automatically overwritten.")}</p>
      <button type="button" className={button} disabled={!cloud.canRestore} onClick={() => { void cloud.restore(); }}>{bt("새 프로젝트로 복원", "Restore as a new project")}</button>
    </div> : null}
    {cloud.restored ? <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-3">
      <p className="w-full text-sm leading-6">{cloud.restored.result.project.title}</p>
      <Link href={cloud.restored.result.href} className={button}>{bt("복원한 프로젝트 열기", "Open restored project")}</Link>
      {cloud.restored.storyHref ? <Link href={cloud.restored.storyHref} className={button}>{bt("복원한 콘티 열기", "Open restored storyboard")}</Link> : null}
      {cloud.restored.videoHref ? <Link href={cloud.restored.videoHref} className={button}>{bt("복원한 영상 편집 열기", "Open restored video edit")}</Link> : null}
      {cloud.restored.colorHref ? <Link href={cloud.restored.colorHref} className={button}>{bt("채색 기록이 있는 원고 열기", "Open the story with restored coloring")}</Link> : null}
    </div> : null}
    <p className="text-xs leading-5 text-fg-2">{bt("원본 합계 2 GiB · 편집 정보 16 MiB · 파일별 520 MB 한도예요. 백업은 원본 검증 후 목록에 추가되며, 자동 동기화는 하지 않아요.", "Limits: 2 GiB total originals, 16 MiB editing metadata and 520 MB per file. Backups are listed after original-file verification. This does not synchronize automatically.")}</p>
  </section>;
}
