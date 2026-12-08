import { ArrowLeft } from "lucide-react";

import { Container } from "@/shared/components/section";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { StudioStoryToolsPanel } from "./StudioStoryToolsPanel";

export function StoryToolsPage() {
  const bt = useBilingual("studio.storyTools.page");
  return (
    <Container className="py-6 sm:py-10">
      <div className="mx-auto max-w-6xl space-y-7 [word-break:keep-all]">
        <header>
          <Link href="/studio/ai-lab" className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            <ArrowLeft size={16} aria-hidden="true" />{bt("AI 작업실", "AI workspace")}
          </Link>
          <p className="mb-2 text-sm font-semibold text-accent">{bt("이야기의 시작부터 마지막 대사까지", "From the first idea to the final line")}</p>
          <h1 className="text-3xl font-bold tracking-tight text-fg sm:text-4xl">{bt("만화 집필 도구", "Comic writing tools")}</h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-fg-2">{bt("아이디어, 제목, 캐릭터, 장소, 컷별 대본과 대사. 만들고 싶은 것을 고르고 이야기를 이어가세요.", "Ideas, titles, characters, places, panel scripts and dialogue. Choose what you need and keep your story moving.")}</p>
        </header>
        <StudioStoryToolsPanel />
      </div>
    </Container>
  );
}

export default StoryToolsPage;
