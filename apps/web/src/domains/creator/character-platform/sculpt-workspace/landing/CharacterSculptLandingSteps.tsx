import { QUICK_STEP_ORDER, QUICK_STEPS } from "./character-sculpt-landing-copy";

import type { QuickStepId } from "./character-sculpt-landing-copy";
import type { SceneId } from "@/shared/components/scene/scene-media";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { Container } from "@/shared/components/section";
import { useBilingual, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

const STEP_SCENES: Readonly<Record<QuickStepId, SceneId>> = {
  pick: "robe",
  pose: "pose",
  place: "panel",
};

/**
 * 한눈에 보는 세 단계. 옷 고르기, 자세 잡기, 컷에 넣기를 그림 세 장으로 보여 준다.
 * 휴대폰에서도 세 칸을 나란히 둔다(가로 스크롤 없음). 풀어 쓴 말은 화면 읽기 프로그램에만 전한다.
 */
export function CharacterShaperLandingSteps() {
  const bt = useBilingual("CharacterShaperLandingPage");
  const localize = useBilingualLocalizer("CharacterShaperLandingPage");
  const copy = localize(QUICK_STEPS.ko, QUICK_STEPS.en);

  return (
    <Container size="wide" className="studio-character-guide__section pb-2 pt-4 sm:pt-6">
      <ol
        aria-label={bt("세 단계로 끝나는 작업 흐름", "A three-step workflow")}
        data-character-shaper-quick-steps="true"
        data-first-screen-cards="3"
        className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:gap-4"
      >
        {QUICK_STEP_ORDER.map((id, index) => (
          <li key={id} className="grid min-w-0 gap-2">
            <ScenePanel scene={STEP_SCENES[id]} ratio="photo" playback="hover" decorative className="overflow-hidden rounded-xl" />
            <p className="m-0 text-center text-sm font-bold text-fg [word-break:keep-all] sm:text-base">
              <span aria-hidden="true" className="me-1.5 tabular-nums text-accent">{index + 1}</span>
              <span>{copy[id].title}</span>
            </p>
            <p className="sr-only">{copy[id].body}</p>
          </li>
        ))}
      </ol>
    </Container>
  );
}
