import { PictureTile } from "@/shared/components/scene/PictureTile";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STORY_TOOL_PRESETS } from "./story-tool-catalog";

const ART = "/brand/ink-tide/jobs";

/** AI 허브에서 실제 집필·제작 화면으로 이어지는 그림 세 장. */
export function StudioStoryToolsHubLinks() {
  const bt = useBilingual("StudioStoryToolsHubLinks");
  const art = (name: string) => <img src={`${ART}/${name}.webp`} alt="" width={480} height={480} loading="lazy" decoding="async" />;
  return <section aria-labelledby="story-tools-hub-heading" className="min-w-0">
    <h2 id="story-tools-hub-heading" className="sr-only">{bt("집필에서 코믹 제작까지", "From writing to comic creation")}</h2>
    <ul className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-3">
      <li className="min-w-0"><PictureTile art={art("story")} to="/studio/story-tools" label={bt("집필 도구", "Writing tools")}
        description={bt(`집필 도구 ${STORY_TOOL_PRESETS.length}개 열기`, `Open ${STORY_TOOL_PRESETS.length} writing tools`)} /></li>
      <li className="min-w-0"><PictureTile art={art("storyboard")} to="/studio/compose/new" label={bt("코믹 제작", "Make a comic")}
        description={bt("코믹 제작 시작", "Start a comic")} /></li>
      <li className="min-w-0"><PictureTile art={art("letter")} to="/studio/compose/new?tools=images" label={bt("이미지·페이지", "Images and pages")}
        description={bt("이미지·페이지 도구", "Image and page tools")} /></li>
    </ul>
  </section>;
}
