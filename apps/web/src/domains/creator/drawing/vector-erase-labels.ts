import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** «교점까지 지우기»의 이름과 설명. 단추를 그리는 쪽이 계산 코드를 함께 부르지 않게 따로 둔다. */
export const STUDIO_ERASE_TO_INTERSECTION_LABEL = "교점까지 지우기";
export const STUDIO_ERASE_TO_INTERSECTION_TIP =
  "선을 누르면 다른 선과 만나는 가장 가까운 두 지점 사이만 지워서, 삐져나온 선 끝을 한 번에 정리해요.";

/** 화면을 그리는 자리는 자기 `bt`를 넘긴다. 그래야 화면 언어를 바꿨을 때 그 자리도 다시 그린다. */
type Say = (ko: string, en: string) => string;
const now: Say = (ko, en) => translateBilingualPair("studio.vectorErase", ko, en);
/** 화면에 보일 이름과 설명. 위의 한국어 이름은 지우기 결과에 값으로 담기므로 그대로 두고 보일 때만 고른다. */
export const eraseToIntersectionLabel = (say: Say = now): string => say(STUDIO_ERASE_TO_INTERSECTION_LABEL, "Erase up to intersection");
export const eraseToIntersectionTip = (say: Say = now): string =>
  say(STUDIO_ERASE_TO_INTERSECTION_TIP, "Tap a line to erase only the part between its two nearest crossings. Cleans up ends that stick out in one go.");
