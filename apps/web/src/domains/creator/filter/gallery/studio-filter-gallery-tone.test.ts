/**
 * 필터 갤러리 효과 이름·설명의 말투(공용 말투 정책: 사용자 화면 문구는 해요체). 갤러리 설명은 사전(JSON)이 아니라 등록부가 들고
 * 있어 말투 가드(tone-copy.guard.test.ts)가 보지 않으므로, 여기서 등록부 전체에 합니다체 문장이 없음을 확인한다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_FILTER_GALLERY_EFFECTS } from "./studio-filter-gallery-registry";

import { registersInFlow } from "@/shared/language/tone-policy";

describe("필터 갤러리 · 설명 말투", () => {
  it("모든 효과의 이름·설명에 합니다체 문장이 없다", () => {
    const formal = STUDIO_FILTER_GALLERY_EFFECTS.filter((effect) => registersInFlow([effect.label, effect.description]).has("formal"));
    expect(formal.map((effect) => effect.id)).toEqual([]);
  });
});
