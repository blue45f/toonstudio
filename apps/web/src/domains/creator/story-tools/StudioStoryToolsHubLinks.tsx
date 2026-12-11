import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { STORY_TOOL_PRESETS } from "./story-tool-catalog";

/** AI 허브에서 실제 집필·제작 화면으로 이어지는 공용 진입 카드. */
export function StudioStoryToolsHubLinks() {
  const bt = useBilingual("StudioStoryToolsHubLinks");
  return <section aria-labelledby="story-tools-hub-heading" className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-4 sm:p-5">
    <h2 id="story-tools-hub-heading" className="text-lg font-bold text-fg">{bt("집필에서 코믹 제작까지", "From writing to comic creation")}</h2>
    <p className="text-sm leading-relaxed text-fg-2">{bt("아이디어·인물·장소·대사를 작성하고 새 코믹에서 컷과 페이지를 만드세요.", "Draft ideas, characters, places and dialogue, then create panels and pages in a new comic.")}</p>
    <div className="flex flex-wrap gap-2">
      <Link href="/studio/story-tools" className={buttonClass({ className: "h-auto min-h-11 whitespace-normal px-4 py-2" })}>{bt(`집필 도구 ${STORY_TOOL_PRESETS.length}개 열기`, `Open ${STORY_TOOL_PRESETS.length} writing tools`)}</Link>
      <Link href="/studio/compose/new" className={buttonClass({ variant: "outline", className: "h-auto min-h-11 whitespace-normal px-4 py-2" })}>{bt("코믹 제작 시작", "Start a comic")}</Link>
      <Link href="/studio/compose/new?tools=images" className={buttonClass({ variant: "outline", className: "h-auto min-h-11 whitespace-normal px-4 py-2" })}>{bt("이미지·페이지 도구", "Image and page tools")}</Link>
    </div>
  </section>;
}
