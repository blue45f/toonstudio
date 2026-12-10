import { useEffect, useId, useRef, useState } from "react";

import { readStoryCover } from "./story-workspace-cover";
import { assertStoryWorkspaceBudget, type StoryWorkspaceDocument } from "./story-workspace-document";
import { STORY_BUTTON_CLASS, STORY_FIELD_CLASS } from "./story-workspace-ui";

import { useT } from "@/shared/lib/i18n";

export function StudioStoryCover({ story, onUpdate }: {
  readonly story: StoryWorkspaceDocument;
  readonly onUpdate: (patch: Partial<StoryWorkspaceDocument>) => void;
}) {
  const t = useT();
  const id = useId();
  const sequence = useRef(0);
  const active = useRef(true);
  const latest = useRef(story);
  latest.current = story;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; sequence.current += 1; };
  }, []);
  const select = async (file: File | undefined) => {
    if (!file) return;
    const token = ++sequence.current;
    const previousCover = story.cover;
    setBusy(true);
    setError("");
    try {
      const result = await readStoryCover(file);
      if (!active.current || token !== sequence.current) return;
      if (latest.current.cover !== previousCover) throw new Error(t("studio.story.coverChanged", "표지를 읽는 동안 표지나 설명이 바뀌었습니다. 현재 편집을 보존했습니다. 이미지를 다시 선택해 주세요."));
      const cover = { ...result, altText: previousCover?.altText ?? "" };
      assertStoryWorkspaceBudget({ ...latest.current, cover });
      onUpdate({ cover });
    } catch (caught) {
      if (active.current && token === sequence.current) setError(caught instanceof Error ? caught.message : String(caught));
    } finally { if (active.current && token === sequence.current) setBusy(false); }
  };
  return <section aria-label={t("studio.story.cover", "스토리 표지")} className="flex min-w-0 flex-col gap-2 rounded-lg border border-line p-2">
    <strong>{t("studio.story.cover", "스토리 표지")}</strong>
    {story.cover && <img src={story.cover.source} alt={story.cover.altText || t("studio.story.coverPreview", "작품 표지")} className="max-h-48 w-full rounded object-contain" />}
    <div className="flex flex-wrap gap-2">
      <label className={`${STORY_BUTTON_CLASS} cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-accent`}>
        {t("studio.story.selectCover", "표지 이미지 선택")}
        <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={t("studio.story.selectCover", "표지 이미지 선택")} onChange={(event) => {
          const file = event.target.files?.[0]; event.target.value = ""; void select(file);
        }} />
      </label>
      {(story.cover || busy) && <button type="button" className={STORY_BUTTON_CLASS} onClick={() => {
        sequence.current += 1; setBusy(false); setError(""); onUpdate({ cover: null });
      }}>{t("studio.story.removeCover", "표지 제거")}</button>}
    </div>
    <p className="text-xs text-fg-3">{t("studio.story.coverLimits", "PNG·JPG·WebP, 2MB 이하. 최대 2,048px로 정리해 백업과 서버 저장에 함께 보관합니다.")}</p>
    {story.cover && <label htmlFor={`${id}-cover-description`}>{t("studio.story.coverDescription", "표지 설명")}
      <textarea id={`${id}-cover-description`} className={STORY_FIELD_CLASS} rows={2} maxLength={1000} value={story.cover.altText} onChange={(event) => {
        if (story.cover) onUpdate({ cover: { ...story.cover, altText: event.target.value } });
      }} />
    </label>}
    {busy && <p role="status">{t("studio.story.coverLoading", "표지를 읽고 크기를 확인하는 중…")}</p>}
    {error && <p role="alert" className="text-danger">{error}</p>}
  </section>;
}
