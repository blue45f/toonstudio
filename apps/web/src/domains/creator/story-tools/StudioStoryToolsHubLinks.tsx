import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

/** AI 허브에서 실제 집필·제작 화면으로 이어지는 공용 진입 카드. */
export function StudioStoryToolsHubLinks() {
  const bt = useBilingual("StudioStoryToolsHubLinks");
  return <section aria-labelledby="story-tools-hub-heading" className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-4 sm:p-5">
    <h2 id="story-tools-hub-heading" className="text-lg font-bold text-fg">{bt("집필에서 코믹 제작까지", "From writing to comic creation")}</h2>
    <p className="text-sm leading-relaxed text-fg-2">{bt("65개 집필 도구로 아이디어·인물·장소·대사를 작성하고, 생성 원문을 새 코믹 세션으로 이어가세요.", "Use 65 writing tools for ideas, characters, places and dialogue, then open the draft in a new comic session.")}</p>
    <div className="flex flex-wrap gap-2">
      <Link href="/studio/story-tools" className={buttonClass({ className: "h-auto min-h-11 whitespace-normal px-4 py-2" })}>{bt("집필 도구 65개 열기", "Open 65 writing tools")}</Link>
      <Link href="/studio/compose/new" className={buttonClass({ variant: "outline", className: "h-auto min-h-11 whitespace-normal px-4 py-2" })}>{bt("코믹 제작 시작", "Start a comic")}</Link>
    </div>
  </section>;
}
