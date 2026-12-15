import { useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import { inspectStudioComicPageVersions, restoreStudioComicPageVersion, StudioComicPageVersionError, type StudioComicPageVersion } from "./studio-comic-page-versions";

import type { ScenarioPreviewItem } from "../workspace/scenario-layout";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";

type Session = StudioAiComicDirectorSessionDocument;
const BUTTON = "min-h-11 rounded-lg border border-line bg-card px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export interface StudioComicPageVersionsProps {
  readonly session: Session;
  readonly disabled?: boolean;
  readonly onGenerate: (indexes: readonly number[]) => void;
  readonly onApply: (issuedSession: Session, scenes: readonly ScenarioPreviewItem[]) => boolean;
}

/** 제작은 기존 편집기의 동의·참조·비용 검토로 연결한다. 여기서는 완료된 그림만 선택한다. */
export function StudioComicPageVersions({ session, disabled = false, onGenerate, onApply }: StudioComicPageVersionsProps) {
  const bt = useBilingual("StudioComicPageVersions");
  const userId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const sessionToken = useApp(state => state.sessionToken);
  const [preview, setPreview] = useState<{
    readonly issued: Session;
    readonly pageIndex: number;
    readonly version: StudioComicPageVersion;
    readonly auth: { readonly userId: string | null; readonly authGeneration: number; readonly sessionToken: string | null };
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const renderedAuth = { userId, authGeneration, sessionToken };
  const groups = useMemo(() => inspectStudioComicPageVersions(session), [session]);
  const visible = preview && preview.auth.userId === userId && preview.auth.authGeneration === authGeneration
    && preview.auth.sessionToken === sessionToken ? preview : null;
  const stale = visible !== null && visible.issued !== session;
  function apply() {
    if (!visible || stale || disabled || !studioComicAuthScopeIsCurrent(visible.auth)) return;
    try {
      const scenes = restoreStudioComicPageVersion(session, visible.issued, visible.pageIndex, visible.version.generationBatchId);
      if (!onApply(visible.issued, scenes)) throw new Error(bt("원고가 바뀌었어요. 현재 페이지의 버전을 다시 검토해 주세요.", "The manuscript changed. Review this page version again."));
      setPreview(null); setError(null);
      setMessage(bt("이전 페이지 버전을 초안에 반영했어요. 각 컷을 다시 검수하고 승인해 주세요.", "The previous page version is now in the draft. Review and approve its panels again."));
    } catch (cause) {
      setError(cause instanceof StudioComicPageVersionError ? bt(cause.message, cause.englishMessage)
        : cause instanceof Error ? cause.message : bt("버전을 반영하지 못했어요. 기존 그림은 보존했어요.", "Could not apply this version. The existing artwork is preserved."));
    }
  }
  if (!groups.length) return null;
  return <section aria-label={bt("페이지 제작 버전", "Page artwork versions")} className="min-w-0 space-y-4 rounded-2xl border border-line bg-panel p-4 [overflow-wrap:anywhere]">
    <header className="space-y-1"><h2 className="text-base font-bold">{bt("페이지 제작 버전", "Page artwork versions")}</h2>
      <p className="text-sm text-fg-2">{bt("같은 제작에서 모든 컷이 완성된 페이지를 비교하고 복귀할 수 있어요. 다시 제작할 때는 편집기에서 비용과 참조를 확인한 뒤 실행해요.", "Compare and restore pages whose panels all completed in the same production run. Regeneration opens the editor to review costs and references before execution.")}</p>
      <p className="text-xs text-fg-2">{bt("묶음 기록이 없는 이전 그림과 일부만 완성된 결과는 기존 컷별 검수에서 확인해 주세요. 보관 중인 컷별 후보 최대 12개에서 완성 버전을 찾아요.", "Review older artwork without batch records and incomplete results in the existing panel review. Complete versions use up to 12 retained candidates per panel.")}</p>
    </header>
    {groups.map(group => <section key={group.pageIndex} aria-label={bt(`페이지 ${group.pageIndex + 1}`, `Page ${group.pageIndex + 1}`)} className="space-y-3 rounded-xl border border-line bg-card p-3">
      <h3 className="text-sm font-bold">{bt(`페이지 ${group.pageIndex + 1}`, `Page ${group.pageIndex + 1}`)}{group.sourcePage !== null ? bt(` · 원문 ${group.sourcePage}페이지`, ` · source page ${group.sourcePage}`) : bt(" · 세로 원고", " · vertical manuscript")} · {group.indexes.length}{bt("컷", " panels")}</h3>
      <button type="button" className={BUTTON} disabled={disabled} aria-label={bt(`페이지 ${group.pageIndex + 1} 다시 제작 검토`, `Review regeneration for page ${group.pageIndex + 1}`)}
        onClick={() => { if (!disabled && studioComicAuthScopeIsCurrent(renderedAuth)) onGenerate(group.indexes); }}>{bt("이 페이지 다시 제작 검토", "Review this page for regeneration")}</button>
      {!group.versions.length && <p className="text-sm text-fg-2">{bt("현재 제작 기준과 맞는 완성된 페이지 버전이 아직 없어요.", "No complete page version matches the current production settings yet.")}</p>}
      <ol className="space-y-2">{group.versions.map((version, versionIndex) => <li key={version.generationBatchId} className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} disabled={disabled} aria-label={bt(`페이지 ${group.pageIndex + 1} 버전 ${versionIndex + 1} 검토`, `Review page ${group.pageIndex + 1} version ${versionIndex + 1}`)}
          onClick={() => { if (disabled || !studioComicAuthScopeIsCurrent(renderedAuth)) return; setPreview({ issued: session, pageIndex: group.pageIndex, version, auth: renderedAuth }); setError(null); setMessage(null); }}>
          {bt(`완성 버전 ${versionIndex + 1} 검토`, `Review completed version ${versionIndex + 1}`)}</button>
        <time className="text-xs text-fg-2" dateTime={version.createdAt}>{new Date(version.createdAt).toLocaleString()}</time>
        {version.selected && <span className="text-xs font-semibold">{bt("현재 선택", "Currently selected")}</span>}
      </li>)}</ol>
    </section>)}
    {visible && <section aria-label={bt("이전 페이지 버전 검토", "Review previous page version")} className="space-y-3 rounded-xl border border-line p-3">
      <h3 className="text-sm font-bold">{bt(`페이지 ${visible.pageIndex + 1}의 모든 컷 미리보기`, `All panels in page ${visible.pageIndex + 1}`)}</h3>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">{visible.version.panels.map(({ index, candidate }) => <figure key={index} className="min-w-0 space-y-1">
        <img src={candidate.imageDataUrl} alt={bt(`복귀할 ${index + 1}번 컷`, `Panel ${index + 1} to restore`)} className="aspect-[3/4] w-full rounded-lg bg-card object-contain" loading="lazy" />
        <figcaption className="text-xs text-fg-2">{bt(`${index + 1}번 컷`, `Panel ${index + 1}`)}</figcaption>
      </figure>)}</div>
      <p className="text-sm text-fg-2">{bt("이 페이지의 그림만 함께 바꾸고 원문·대사·다른 페이지는 유지해요. 적용 후 다시 검수해야 해요.", "Only this page's artwork changes together. The manuscript, dialogue and other pages stay intact. Review is required again after applying.")}</p>
      {stale && <p role="status" className="text-sm">{bt("미리보기 뒤 원고가 바뀌었어요. 현재 페이지에서 버전을 다시 선택해 주세요.", "The manuscript changed after the preview. Select a version again from the current page.")}</p>}
      <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={disabled || stale || visible.version.selected} onClick={apply}>{bt("이 페이지 버전으로 복귀", "Restore this page version")}</button>
        <button type="button" className={BUTTON} onClick={() => { setPreview(null); setError(null); }}>{bt("버전 검토 취소", "Cancel version review")}</button></div>
    </section>}
    {error && <p role="alert" className="text-sm">{error}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
