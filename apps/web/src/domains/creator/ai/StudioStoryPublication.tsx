import { useEffect, useId, useRef, useState } from "react";

import { buildCreatorPublicReaderPreviewHref } from "../workspace/creator-public-reader-preview";
import { creatorWorkHref } from "../publishing/showcase-links";
import { CREATOR_COMMUNITY_PROVENANCE_LABEL } from "../workspace/creator-community-labels";
import { StudioStorySelect } from "./StudioStorySelect";
import { storyEditorHref } from "./story-workspace-publication";
import { STORY_BUTTON_CLASS, STORY_FIELD_CLASS, STORY_PRIMARY_CLASS } from "./story-workspace-ui";
import type { useStoryPublication } from "./useStoryPublication";

import { useT } from "@/shared/lib/i18n";
import { CREATOR_COMMUNITY_PROVENANCES, type CreatorCommunityProvenance } from "@/shared/lib/creator-community-publication-contract";

export function StudioStoryPublication({ publication, actorId, authReady, provenance, onProvenanceChange }: {
  readonly publication: ReturnType<typeof useStoryPublication>;
  readonly actorId: string | null;
  readonly authReady: boolean;
  readonly provenance: CreatorCommunityProvenance;
  readonly onProvenanceChange: (value: CreatorCommunityProvenance) => void;
}) {
  const t = useT();
  const id = useId();
  const [visibility, setVisibility] = useState<"public" | "unlisted">("public");
  const [sourceId, setSourceId] = useState("");
  const [copyNotice, setCopyNotice] = useState<{ error: boolean; text: string } | null>(null);
  const active = useRef(true);
  const linkScope = useRef({ href: publication.publicHref, epoch: 0 });
  if (linkScope.current.href !== publication.publicHref) linkScope.current = { href: publication.publicHref, epoch: linkScope.current.epoch + 1 };
  useEffect(() => { active.current = true; return () => { active.current = false; linkScope.current.epoch += 1; }; }, []);
  const publicUrl = publication.publicHref && typeof window !== "undefined" ? new URL(publication.publicHref, window.location.origin).href : null;
  const canWrite = authReady && Boolean(actorId) && publication.entryState === "ready" && publication.storageReady && !publication.busy;
  const copyLink = async () => {
    if (!publicUrl) return;
    const epoch = linkScope.current.epoch;
    setCopyNotice(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error(t("studio.story.copyUnavailable", "이 브라우저에서는 자동 복사를 사용할 수 없습니다. 아래 링크를 직접 선택해 복사해 주세요."));
      await navigator.clipboard.writeText(publicUrl);
      if (active.current && linkScope.current.epoch === epoch) setCopyNotice({ error: false, text: t("studio.story.linkCopied", "게시된 링크를 복사했습니다.") });
    } catch (caught) {
      if (active.current && linkScope.current.epoch === epoch) setCopyNotice({ error: true, text: caught instanceof Error ? caught.message : String(caught) });
    }
  };
  return <section aria-label={t("studio.story.publication", "서버 저장과 게시")} className="flex min-w-0 flex-col gap-2 rounded-lg border border-line p-2">
    <strong>{t("studio.story.publication", "서버 저장과 게시")}</strong>
    <p className="text-xs text-fg-3">{t("studio.story.publicationPrivacy", "제목·본문·표지를 서버 작품으로 저장합니다. 개인 질문·수정 대화·본문 버전은 이 브라우저와 스토리 백업에만 남습니다.")}</p>
    <label htmlFor={`${id}-provenance`}>{t("studio.story.provenance", "제작 방식 공개")}
      <StudioStorySelect id={`${id}-provenance`} value={provenance} disabled={publication.busy || publication.entryState !== "ready"} onChange={(event) => {
        const value = CREATOR_COMMUNITY_PROVENANCES.find((item) => item === event.target.value);
        if (value) onProvenanceChange(value);
      }}>{CREATOR_COMMUNITY_PROVENANCES.map((value) => <option key={value} value={value}>{CREATOR_COMMUNITY_PROVENANCE_LABEL[value]}</option>)}</StudioStorySelect>
    </label>
    <p className="text-xs text-fg-3">{t("studio.story.provenanceHelp", "AI 수정안을 본문에 적용하면 AI 보조 제작으로 표시합니다. 실제 제작 방식에 맞게 확인한 뒤 게시해 주세요.")}</p>
    {!authReady ? <p role="status">{t("studio.story.checkingAccount", "로그인 상태를 확인하는 중입니다.")}</p>
      : !actorId && <p>{t("studio.story.cloudLogin", "로그인하면 내 스토리를 서버에 저장하고 게시할 수 있습니다. 지금은 로컬 작성과 백업을 이용할 수 있습니다.")}</p>}
    {publication.entryState === "loading" && <p role="status">{t("studio.story.loadingServerStory", "서버 스토리를 확인하는 중…")}</p>}
    {publication.entryError && <div role="alert"><p>{publication.entryError}</p>
      <button type="button" className={STORY_BUTTON_CLASS} disabled={publication.busy} onClick={publication.retryLoad}>{t("studio.story.retryServerStory", "서버 스토리 다시 확인")}</button>
    </div>}
    <div className="flex flex-wrap items-end gap-2">
      <button type="button" className={STORY_BUTTON_CLASS} disabled={!canWrite} onClick={() => { void publication.saveDraft(); }}>{t("studio.story.saveServerDraft", "서버에 초안 저장")}</button>
      <label className="min-w-0" htmlFor={`${id}-visibility`}>{t("studio.story.visibility", "게시 범위")}
        <StudioStorySelect id={`${id}-visibility`} value={visibility} disabled={publication.busy} onChange={(event) => setVisibility(event.target.value === "unlisted" ? "unlisted" : "public")}>
          <option value="public">{t("studio.story.public", "전체 공개")}</option>
          <option value="unlisted">{t("studio.story.unlisted", "링크가 있는 사람")}</option>
        </StudioStorySelect>
      </label>
      <button type="button" className={STORY_PRIMARY_CLASS} disabled={!canWrite} onClick={() => { void publication.publish(visibility); }}>{t("studio.story.publish", "현재 스토리 게시")}</button>
    </div>
    {publication.busy && <p role="status">{t("studio.story.serverWorking", "서버 응답을 확인하는 중…")}</p>}
    {publication.notice && <p role={publication.notice.error ? "alert" : "status"} className={publication.notice.error ? "text-danger" : "text-fg-2"}>{publication.notice.text}</p>}
    {publication.savedWorkId && !publication.busy && <div className="flex flex-wrap gap-2">
      <a className={STORY_BUTTON_CLASS} href={creatorWorkHref(publication.savedWorkId)}>{t("studio.story.manageWork", "서버 작품과 릴리스 관리")}</a>
      <a className={STORY_BUTTON_CLASS} href={storyEditorHref(publication.savedWorkId)}>{t("studio.story.reopenServerWork", "저장한 스토리 다시 열기")}</a>
    </div>}
    {publicUrl && publication.savedWorkId && <div className="flex min-w-0 flex-col gap-2 rounded border border-accent/40 p-2">
      <label htmlFor={`${id}-published-url`}>{t("studio.story.publishedLink", "게시된 링크")}
        <input id={`${id}-published-url`} className={STORY_FIELD_CLASS} readOnly value={publicUrl} onFocus={(event) => event.currentTarget.select()} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={STORY_BUTTON_CLASS} onClick={() => { void copyLink(); }}>{t("studio.story.copyPublishedLink", "게시된 링크 복사")}</button>
        <a className={STORY_BUTTON_CLASS} href={buildCreatorPublicReaderPreviewHref(publication.savedWorkId)}>{t("studio.story.openPublicWork", "현재 공개본 보기")}</a>
        <button type="button" className={STORY_BUTTON_CLASS} disabled={!canWrite} onClick={() => { void publication.unpublish(); }}>{t("studio.story.unpublish", "게시 취소")}</button>
      </div>
      {copyNotice && <p role={copyNotice.error ? "alert" : "status"}>{copyNotice.text}</p>}
    </div>}
    <details className="rounded border border-line p-2">
      <summary className="min-h-11 cursor-pointer font-semibold">{t("studio.story.remake", "공개 원작으로 리메이크 시작")}</summary>
      <p className="text-xs text-fg-3">{t("studio.story.remakeHelp", "리메이크가 허용된 공개 스토리를 확인한 뒤 별도 작업으로 엽니다. 원작 본문과 출처를 가져오며 표지는 새로 선택합니다. 이동 전에 현재 작업을 저장하거나 백업해 주세요.")}</p>
      <label htmlFor={`${id}-source`}>{t("studio.story.sourceWorkId", "원작 작품 ID")}
        <input id={`${id}-source`} className={STORY_FIELD_CLASS} maxLength={128} value={sourceId} disabled={publication.busy} onChange={(event) => setSourceId(event.target.value)} />
      </label>
      <button type="button" className={`${STORY_BUTTON_CLASS} mt-2`} disabled={publication.busy || !sourceId.trim()} onClick={() => { void publication.findRemix(sourceId); }}>{t("studio.story.checkOriginal", "원작과 리메이크 허용 확인")}</button>
      {publication.remixPreview && <div className="mt-2 flex flex-col gap-2">
        <p>{publication.remixPreview.title} · {publication.remixPreview.author.name}</p>
        <a className={STORY_BUTTON_CLASS} href={storyEditorHref(publication.remixPreview.id, true)}>{t("studio.story.openRemake", "이 원작으로 새 스토리 열기")}</a>
      </div>}
    </details>
  </section>;
}
