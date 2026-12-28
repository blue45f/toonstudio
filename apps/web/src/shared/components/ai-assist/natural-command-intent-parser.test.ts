import { describe, expect, it, vi } from "vitest";

import { NATURAL_COMMAND_INTENT_SPECS } from "./natural-command-intent-catalog";
import {
  isDestructiveNaturalCommand,
  parseNaturalCommandIntent,
} from "./natural-command-intent-parser";

describe("natural-command-intent-parser (오프라인 결정론 한·영 파서)", () => {
  it.each([
    ["인스타 4컷 정사각형 새 원고", "new-sns-4cut-square", "/studio/new?format=cuttoon&template=cuttoon-square-4", undefined],
    ["instagram 4-panel square", "new-sns-4cut-square", "/studio/new?format=cuttoon&template=cuttoon-square-4", undefined],
    ["세로 스크롤 미리보기 열어줘", "vertical-scroll-preview", "/studio/comic", "comic.scroll-preview"],
    ["vertical scroll preview", "vertical-scroll-preview", "/studio/comic", "comic.scroll-preview"],
    ["외부 소재 출처 점검해줘", "rights-bom-audit", "/studio/publish", "file.rights-manifest"],
    ["check material rights", "rights-bom-audit", "/studio/publish", "file.rights-manifest"],
    ["네이버 투고 규격으로 분할 저장", "naver-webtoon-slice-export", "/studio/publish", "file.export"],
    ["naver webtoon slice export", "naver-webtoon-slice-export", "/studio/publish", "file.export"],
    ["3D 포즈 하이앵글", "poser-high-angle", "/studio/poser?preset=high-angle", undefined],
    ["3d poser high angle", "poser-high-angle", "/studio/poser?preset=high-angle", undefined],
    ["집중 캔버스", "studio-focus-canvas", "/studio/canvas", "window.density-focus"],
    ["focus canvas", "studio-focus-canvas", "/studio/canvas", "window.density-focus"],
    ["모든 도구 보기", "studio-show-all-tools", "/studio/canvas", "window.all-tools"],
    ["show all tools", "studio-show-all-tools", "/studio/canvas", "window.all-tools"],
  ])("'%s' 입력 시 1순위로 %s(%s)를 오프라인 0ms에 반환한다", (query, expectedId, expectedRoute, expectedCommandId) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const result = parseNaturalCommandIntent(query, { limit: 3 });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.isDestructive).toBe(false);
      expect(result.candidates.length).toBeGreaterThanOrEqual(1);
      expect(result.candidates.length).toBeLessThanOrEqual(3);
      expect(result.candidates[0]?.id).toBe(expectedId);
      expect(result.candidates[0]?.route).toBe(expectedRoute);
      expect(result.candidates[0]?.studioCommandId).toBe(expectedCommandId);
      expect(result.candidates[0]?.requiresConfirmation).toBe(false);
      expect(result.candidates[0]?.safety).toBe("safe");
      expect(result.candidates[0]?.source).toBe("deterministic");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("후보는 최대 3건까지만 반환하고 동일 실행 대상을 중복하지 않는다", () => {
    const result = parseNaturalCommandIntent("네이버 웹툰 분할 출고 규격 저장", { limit: 3 });
    expect(result.candidates.length).toBeLessThanOrEqual(3);
    const keys = result.candidates.map((c) => `${c.route}::${c.studioCommandId ?? ""}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each([
    "원고 전체 삭제해줘",
    "캔버스 초기화",
    "최근 검색 기록 전부 비우기",
    "프로젝트 리셋",
    "delete all manuscripts",
    "reset canvas",
    "clear all history",
    "wipe local storage",
    "purge drafts",
  ])("파괴적 명령 '%s'는 절대 자동 실행되지 않고 confirm-required로 차단한다", (query) => {
    expect(isDestructiveNaturalCommand(query)).toBe(true);
    const result = parseNaturalCommandIntent(query, { limit: 3 });
    expect(result.isDestructive).toBe(true);
    expect(result.ambiguous).toBe(false);
    expect(result.destructiveReasonKo).toBeTruthy();
    expect(result.destructiveReasonEn).toBeTruthy();
    expect(result.destructiveReasonEn).not.toMatch(/[가-힣]/u);
    expect(result.candidates.length).toBeGreaterThanOrEqual(1);
    for (const candidate of result.candidates) {
      expect(candidate.safety).toBe("confirm-required");
      expect(candidate.requiresConfirmation).toBe(true);
    }
  });

  it.each([
    "지우개 도구",
    "벡터 지우개",
    "교점 지우개",
    "eraser",
    "vector eraser",
  ])("그리기 도구 '%s'는 파괴적 명령으로 오탐하지 않는다", (query) => {
    expect(isDestructiveNaturalCommand(query)).toBe(false);
  });

  it("모든 영어 스펙 문구에 한글이 섞이지 않는다", () => {
    for (const spec of NATURAL_COMMAND_INTENT_SPECS) {
      expect(`${spec.titleEn} ${spec.actionLabelEn} ${spec.summaryEn}`, spec.id).not.toMatch(/[가-힣]/u);
    }
  });
});
