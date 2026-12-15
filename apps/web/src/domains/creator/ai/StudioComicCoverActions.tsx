import { useEffect, useRef, useState } from "react";

import { useApp } from "@/shared/lib/store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { approveScenarioImageCandidate, scenarioCandidateReviewStatus, scenarioImageCandidates } from "./studio-scenario-candidate-workflow";
import { renderStudioComicProjectCover, validateStudioComicCoverText } from "./studio-comic-cover-export";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";
import type { ScenarioPreviewItem } from "../workspace/scenario-layout";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";

const BUTTON = "min-h-11 rounded-lg border border-line bg-card px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
interface Preview {
  readonly key: string;
  readonly dataUrl: string;
  readonly project?: { readonly id: string; readonly revision: number; readonly mutationId: string };
}

export function StudioComicCoverActions({ session, scene, referenceSignature, disabled, onChange }: {
  readonly session: StudioAiComicDirectorSessionDocument;
  readonly scene: ScenarioPreviewItem;
  readonly referenceSignature: string;
  readonly disabled?: boolean;
  readonly onChange: (patch: Partial<ScenarioPreviewItem>) => void;
}) {
  const bt = useBilingual("StudioComicCoverActions");
  const actorId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const authScope = captureStudioComicAuthScope();
  const [title, setTitle] = useState(scene.coverText?.title ?? session.title);
  const [subtitle, setSubtitle] = useState(scene.coverText?.subtitle ?? "");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const live = useRef(false);
  const pending = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const key = JSON.stringify([actorId, authGeneration, session.id, session.workId, scene.imageDataUrl, scene.imagePrompt, scene.selectedImageCandidateId, scene.coverText, referenceSignature]);
  const current = useRef(key); current.current = key;
  const status = scenarioCandidateReviewStatus(scene, referenceSignature);
  const isCurrent = () => live.current && current.current === key && studioComicAuthScopeIsCurrent(authScope);
  const candidate = scenarioImageCandidates(scene).find(item => item.id === scene.selectedImageCandidateId || item.imageDataUrl === scene.imageDataUrl);
  const edited = title !== scene.coverText?.title || subtitle !== scene.coverText?.subtitle;

  function applyText() {
    try {
      validateStudioComicCoverText({ ...scene, coverText: { title, subtitle } });
      onChange({ coverText: { title, subtitle } }); setError(null); setSaved(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("표지 글자를 확인해 주세요.", "Check the cover text.")); }
  }

  async function prepare() {
    if (pending.current || disabled || status !== "approved" || edited) return;
    pending.current = true; setBusy(true); setError(null); setSaved(false);
    try {
      const rendered = await renderStudioComicProjectCover(scene);
      if (!isCurrent()) return;
      const { saveAsset } = await import("../assets/asset-library");
      if (!isCurrent()) return;
      await saveAsset({ ...rendered, name: scene.coverText?.title ?? session.title, kind: "ai" });
      if (!isCurrent()) return;
      setPreview({ key, dataUrl: rendered.dataUrl });
      if (!session.workId || actorId === null) return;
      const api = await import("../production-hub/production-api");
      const project = await api.getProductionProjectByWork(session.workId);
      if (!isCurrent()) return;
      if (project.aggregate.workId !== session.workId || !project.access.edit) throw new Error(bt("이 프로젝트의 표지를 편집할 권한이 없어요.", "You cannot edit this project's cover."));
      setPreview({ key, dataUrl: rendered.dataUrl, project: {
        id: project.aggregate.projectId, revision: project.aggregate.revision, mutationId: createSecureRandomUuid(),
      } });
    } catch (cause) {
      if (isCurrent()) setError(cause instanceof Error ? cause.message : bt("표지를 준비하지 못했어요. 다시 시도해 주세요.", "Could not prepare the cover. Please try again."));
    } finally { pending.current = false; if (live.current) setBusy(false); }
  }

  async function apply() {
    if (!preview?.project || preview.key !== key || disabled || pending.current || edited || status !== "approved") return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const api = await import("../production-hub/production-api");
      if (!isCurrent()) return;
      const result = await api.executeProductionCommand(preview.project.id, preview.project.revision,
        { type: "set-project-cover", coverImageUrl: preview.dataUrl }, preview.project.mutationId);
      if (!isCurrent()) return;
      if (result.aggregate.coverImageUrl !== preview.dataUrl) throw new Error(bt("저장한 표지를 확인하지 못했어요.", "Could not verify the saved cover."));
      setSaved(true);
    } catch (cause) {
      if (isCurrent()) setError(cause instanceof Error ? cause.message : bt("표지 적용에 실패했어요. 다시 시도하거나 미리보기를 다시 준비해 최신 버전을 확인해 주세요.", "Applying the cover failed. Retry or prepare the preview again to refresh the project revision."));
    } finally { pending.current = false; if (live.current) setBusy(false); }
  }

  return <section aria-label={bt("표지 검토와 적용", "Review and apply cover")} className="mb-4 space-y-3 rounded-xl border border-line bg-panel p-4 [word-break:keep-all]">
    <h3 className="text-sm font-bold">{bt("표지 검토와 적용", "Review and apply cover")}</h3>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm">{bt("편집 가능한 표지 제목", "Editable cover title")}<input className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3" value={title} disabled={disabled || busy} onChange={event => setTitle(event.target.value)} /></label>
      <label className="block text-sm">{bt("편집 가능한 표지 부제", "Editable cover subtitle")}<input className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3" value={subtitle} disabled={disabled || busy} onChange={event => setSubtitle(event.target.value)} /></label>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled || busy || !edited} onClick={applyText}>{bt("표지 글자 반영", "Update cover text")}</button>
      <button type="button" className={BUTTON} disabled={disabled || busy || !candidate || status === "stale" || status === "approved"} onClick={() => {
        if (candidate) onChange(approveScenarioImageCandidate(scene, candidate.id));
      }}>{bt("선택한 표지 후보 승인", "Approve selected cover candidate")}</button>
      <button type="button" className={BUTTON} disabled={disabled || busy || edited || status !== "approved"} onClick={() => void prepare()}>
        {busy ? bt("표지 처리 중…", "Processing cover…") : bt("표지 미리보기 만들고 소재로 저장", "Preview cover and save as asset")}
      </button>
    </div>
    {status === "stale" && <p role="alert" className="text-sm text-warn">{bt("후보 생성 뒤 참조나 구도가 바뀌었어요. 현재 기준으로 다시 생성해 주세요.", "References or composition changed. Generate a new candidate using the current inputs.")}</p>}
    {preview?.key === key && <div className="flex flex-wrap items-start gap-3">
      <img src={preview.dataUrl} alt={bt("프로젝트 표지 미리보기", "Project cover preview")} className="w-40 max-w-full rounded-lg border border-line" width={800} height={1200} />
      <div className="space-y-2">
        <p className="text-sm text-fg-2">{bt("800×1200 대표 이미지예요. 원고에는 제목·부제가 편집 가능한 텍스트로 들어가요.", "An 800×1200 cover preview. Titles remain editable text in the manuscript.")}</p>
        <a className={`${BUTTON} inline-flex items-center`} href={preview.dataUrl} download="comic-cover.jpg">{bt("표지 다운로드", "Download cover")}</a>
        {preview.project && <button type="button" className={`${BUTTON} ml-2`} disabled={disabled || busy || saved || edited} onClick={() => void apply()}>{bt("이 표지를 프로젝트에 적용", "Apply this cover to the project")}</button>}
        {!session.workId && <p className="text-sm text-fg-2">{bt("이 기기의 소재로 저장했어요. 작품에 연결된 초안에서는 프로젝트 표지로도 적용할 수 있어요.", "Saved to your device assets. A draft linked to a work can also update its project cover.")}</p>}
      </div>
    </div>}
    {saved && <p role="status" className="text-sm text-good">{bt("프로젝트 표지를 저장했어요.", "Project cover saved.")}</p>}
    {error && <p role="alert" className="break-words text-sm text-bad">{error}</p>}
  </section>;
}
