import { ArrowRight, BookOpen, FilePenLine } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { studioRoutePath } from "../studio-route-registry";

export function AiComicCreationLinks() {
  const bt = useBilingual("studio.aiComicCreationLinks");
  return (
    <nav aria-label={bt("만화 기획과 제작", "Comic writing and creation")} className="grid min-w-0 gap-3 sm:grid-cols-2 [word-break:keep-all]">
      <Link
        href={studioRoutePath("story-tools")}
        className="group flex min-h-28 min-w-0 items-center gap-4 rounded-2xl border border-line bg-card p-4 text-fg transition-colors hover:border-accent hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:p-5"
      >
        <FilePenLine size={24} className="shrink-0 text-accent" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold">{bt("집필 도구 열기", "Open writing tools")}</span>
          <span className="mt-1 block text-sm leading-6 text-fg-2">
            {bt("65개 도구로 아이디어, 제목, 인물과 컷별 대본을 만들어요.", "Develop ideas, titles, characters and panel scripts with 65 writing tools.")}
          </span>
        </span>
        <ArrowRight size={18} className="shrink-0 text-fg-2" aria-hidden="true" />
      </Link>
      <Link
        href="/studio/compose/new"
        className="group flex min-h-28 min-w-0 items-center gap-4 rounded-2xl border border-line bg-card p-4 text-fg transition-colors hover:border-accent hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:p-5"
      >
        <BookOpen size={24} className="shrink-0 text-accent" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold">{bt("만화 작업대 열기", "Open comic workbench")}</span>
          <span className="mt-1 block text-sm leading-6 text-fg-2">
            {bt("캐릭터와 장소를 정하고, 대본을 컷 이미지로 이어가요.", "Choose characters and places, then turn a script into illustrated panels.")}
          </span>
        </span>
        <ArrowRight size={18} className="shrink-0 text-fg-2" aria-hidden="true" />
      </Link>
    </nav>
  );
}
