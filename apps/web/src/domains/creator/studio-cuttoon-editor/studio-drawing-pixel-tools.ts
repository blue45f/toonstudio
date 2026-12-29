import type { ArtworkGlyph } from "@/shared/components/icons/IconArtwork";
import type { StudioMainMenuItem } from "../workspace/main-menu-model";
import { normalizeStudioSearchText, studioSearchTextMatches } from "../workspace/search-text";

const TOOLS = [
  ["marquee-rect", "selectRect", "사각 선택 네모 선택 직사각형 사각형 ㅅㄱㅅㅌ rectangle rectangular marquee"],
  ["marquee-ellipse", "selectCircle", "원형 선택 타원 동그라미 ㅇㅎㅅㅌ circle ellipse elliptical marquee"],
  ["lasso", "lasso", "올가미 자유 선택 손으로 그리기 ㅇㄱㅁ freehand lasso"],
  ["poly-lasso", "lassoFill", "다각형 올가미 직선 선택 polygon lasso"],
  ["magic-wand", "magic", "자동 선택 마술봉 마법봉 ㅁㅅㅂ magic wand"],
  ["color-range", "dropper", "색 범위 선택 색상 비슷한 색 같은 색 color range colour"],
] as const satisfies readonly (readonly [string, ArtworkGlyph, string])[];

/** 실제 메뉴가 허용한 명령만 꺼낸다. 같은 명령이 여러 메뉴에 있어도 한 번만 보여 준다. */
export function findDrawingPixelTools(items: readonly StudioMainMenuItem[], query: string) {
  const words = query.trim().replace(/(?:을|를)?\s*(?:고르고|선택하고)\s*싶어(?:요)?$/u, "");
  const intent = normalizeStudioSearchText(words);
  return TOOLS.flatMap(([id, glyph, aliases]) => {
    const item = items.find(row => row.commandId === `tool.${id}`);
    if (!item || (intent && !studioSearchTextMatches(words, [
      item.label, item.labelEn, aliases, "영역 선택 픽셀 선택 부분 선택 selection pixels select region",
    ]))) return [];
    return [{ id, glyph, item }];
  });
}
