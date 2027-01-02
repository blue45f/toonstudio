import "../ai/studio-story-i18n";
import type { CreatorStoryDocument } from "@toonstudio/contracts/creator-story-document";
import { CoverImage } from "@/shared/components/cover-image";
import { useT } from "@/shared/lib/i18n";

/** 공개 snapshot의 일반 텍스트만 표시한다. 본문을 HTML로 해석하지 않는다. */
export function PublishedStoryBody({ story, cover, title }: {
  readonly story: CreatorStoryDocument; readonly cover?: string; readonly title: string;
}) {
  const t = useT();
  return <article aria-label={t("studio.story.reader.body", "스토리 본문")}
    className="mx-auto mb-8 max-w-3xl overflow-hidden rounded-2xl border border-line bg-panel text-fg [word-break:keep-all]">
    {cover ? <CoverImage src={cover} alt={story.coverAltText || title}
      className="max-h-[60dvh] w-full object-contain" sizes="(max-width: 768px) 100vw, 768px" priority /> : null}
    <div className="whitespace-pre-wrap break-words px-5 py-8 text-base leading-8 sm:px-10"
      style={{ fontFamily: `"${story.font}", sans-serif`, overflowWrap: "anywhere" }}>{story.body}</div>
  </article>;
}
