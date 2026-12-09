import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

type Translator = (ko: string, en: string) => string;
const COPY = {
  inputs: ["채색 입력", "Color inputs"],
  source: ["선화", "Line art"],
  chooseSource: ["선화 이미지를 선택하세요", "Choose a line-art image"],
  sourcePinned: ["현재 선화", "Current line art"],
  sourceSelect: ["원고에서 이 선화 선택", "Select this line art on the canvas"],
  sourceSelectHelp: ["직접 힌트를 그리려면 현재 선화를 선택해 주세요.", "Select the current line art before drawing hints."],
  characterKind: ["캐릭터 힌트 입력", "Character hint input"],
  strokes: ["직접 그린 힌트", "Draw hints directly"],
  image: ["투명 힌트 이미지", "Transparent hint image"],
  characterImage: ["캐릭터 힌트 이미지", "Character hint image"],
  chooseCharacter: ["캐릭터 힌트 이미지를 선택하세요", "Choose a character hint image"],
  backgroundImage: ["배경 힌트 이미지", "Background hint image"],
  noBackground: ["배경 힌트 없음", "No background hint"],
  splitBackground: ["배경을 별도 레이어로", "Put the background on a separate layer"],
  backgroundHelp: ["유효한 배경 힌트가 없으면 캐릭터 밑색과 투명 선화만 만들어요.", "Without a valid background hint, create only character base color and transparent line art."],
  hidden: ["숨김", "Hidden"],
  imageHelp: ["투명 바탕에 불투명한 색 표시를 그린 이미지로 힌트를 전달해요.", "Use opaque color marks on a transparent image as hints."],
  manualRequired: ["입력 역할을 바꿨어요. 새 계획을 수동으로 적용한 뒤 자동 밑색을 다시 켜 주세요.", "The input roles changed. Apply the new plan manually before enabling automatic base color again."],
  finishStroke: ["힌트 획을 마친 뒤 계획하거나 적용해 주세요.", "Finish the hint stroke before planning or applying."],
  automatic: ["힌트가 바뀌면 밑색 자동 적용", "Apply base color when hints change"],
  automaticHelp: ["완료한 힌트 획이나 선택한 힌트 이미지의 변경을 이 기기의 영역 채색으로 적용해요. 원본은 숨겨 보관하고 실행마다 한 번에 되돌릴 수 있어요.", "Apply completed hint strokes or changes to the selected hint image using local region coloring. Preserve hidden originals and undo each application in one step."],
  automaticOn: ["자동 밑색 켜짐", "Automatic base color on"],
  automaticOff: ["수동 적용", "Manual application"],
  automaticHeader: ["완료한 힌트를 따라 이 기기에서 밑색을 만들어요. 자동 적용을 끄면 계획을 확인한 뒤 직접 적용할 수 있어요.", "Create base color locally from completed hints. Turn automatic application off to review a plan and apply it manually."],
  manualHeader: ["힌트로 영역을 계획하고 확인한 다음에만 적용해요. 자동 적용은 아래에서 직접 켤 수 있어요.", "Plan regions from hints and apply them after review. You can enable automatic application below."],
  manualHelp: ["색 힌트를 준비하고 계획을 실행한 뒤 적용 대상을 골라 적용하세요. 서로 충돌하는 힌트는 먼저 조정해 주세요.", "Prepare color hints, run the plan, then choose where to apply it. Resolve conflicting hints first."],
  waiting: ["새 힌트가 끝나기를 기다려요.", "Waiting for a completed hint."],
  running: ["밑색을 계산하고 있어요…", "Calculating base color…"],
  queued: ["입력이 바뀌었어요. 최신 힌트로 다시 계산해요.", "The input changed. Recalculating from the latest hints."],
  stopped: ["입력이나 결과가 바뀌어 자동 적용을 멈췄어요. 선화와 힌트 선택을 확인해 주세요.", "Automatic application stopped because an input or result changed. Check the selected line art and hints."],
  failed: ["밑색을 만들지 못했어요. 입력을 확인한 뒤 다시 계획해 주세요.", "Could not create base color. Check the inputs and make a new plan."],
  planned: ["현재 입력으로 밑색 계획을 준비했어요.", "A base-color plan is ready for the current inputs."],
  applied: ["원본을 보존하고 밑색 결과를 한 번에 적용했어요.", "Applied the base-color result in one step while preserving the originals."],
  unavailable: ["사용할 수 있는 선화와 힌트를 선택해 주세요.", "Choose supported line art and hints."],
  duplicate: ["선화와 각 힌트는 서로 다른 이미지여야 해요.", "Line art and each hint must use different images."],
  backgroundDisabled: ["배경은 밑색과 함께 만들어요.", "The background remains in the base-color layer."],
  backgroundMissing: ["배경 힌트가 없어 두 결과 레이어만 만들어요.", "No background hint is selected, so only two result layers will be created."],
  backgroundEmpty: ["칠할 수 있는 배경 힌트 영역이 없어 두 결과 레이어만 만들어요.", "The background hint has no paintable region, so only two result layers will be created."],
  backgroundSeparated: ["밑색·투명 선화·배경을 별도 결과로 만들어요.", "Create separate base color, transparent line art, and background results."],
} as const;
export type StudioAutoColorWorkflowCopyKey = keyof typeof COPY;

export function studioAutoColorWorkflowCopy(
  key: StudioAutoColorWorkflowCopyKey,
  translate: Translator = (ko, en) => translateBilingualPair("studio.autoColorWorkflow", ko, en),
): string {
  const [ko, en] = COPY[key];
  return translate(ko, en);
}
