import { describe, expect, it } from "vitest";

import {
  STUDIO_BG3D_SKP_CONVERSION_TIMEOUT_MS,
  STUDIO_BG3D_SKP_MAX_SOURCE_BYTES,
  STUDIO_BG3D_SKP_MIN_SUPPORTED_MAJOR_VERSION,
  STUDIO_BG3D_SKP_MOBILE_MAX_SOURCE_BYTES,
} from "../bg3d/studio-bg3d-skp-contract";
import { STUDIO_CHARM_BAR_MAX_CHARMS } from "../charm/studio-charm-model";
import { STUDIO_CHARM_STARTER_PACK } from "../charm/studio-charm-starter-pack";
import { STUDIO_VRM_EXPORT_LICENSE_URL } from "../vrm/studio-vrm-export-vrm-extension";
import { STUDIO_VRM_THUMBNAIL_MAX_BYTES, STUDIO_VRM_USAGE_PRESETS } from "../vrm/studio-vrm-generate-export-meta";
import { STUDIO_VRM_MAX_CUSTOM_EXPRESSIONS } from "../vrm/studio-vrm-generate-expressions";

import { MANUAL_CROSS_TOOL_CONCEPTS, MANUAL_FIVE_STAGE_FLOW } from "./manual-workbench-model";
import { MANUAL_ARTICLES, MANUAL_CATEGORIES, MANUAL_SHORTCUTS, MANUAL_UPDATED, MANUAL_WORKSPACE_LABELS } from "./studio-manual-data";
import {
  adjacentManualArticles,
  findManualArticle,
  highlightManualText,
  MANUAL_ARTICLES_IN_ORDER,
  MANUAL_QUERY_LIMIT,
  MANUAL_SUGGESTED_QUERIES,
  manualArticleHref,
  manualReadingMinutes,
  normalizeManualSearch,
  searchManual,
} from "./studio-manual-search";

const ids = MANUAL_ARTICLES.map((article) => article.id);

describe("Studio user manual content", () => {
  it("has unique, stable article IDs and seven populated categories", () => {
    expect(MANUAL_ARTICLES).toHaveLength(18);
    expect(new Set(ids).size).toBe(ids.length);
    expect(MANUAL_CATEGORIES).toHaveLength(7);
    for (const category of MANUAL_CATEGORIES) {
      expect(category.titleEn.length).toBeGreaterThan(3);
      expect(category.art).toMatch(/^[a-z]+(?:-[a-z]+)*$/u);
    }
    for (const article of MANUAL_ARTICLES) {
      expect(article.id).toMatch(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
      expect(MANUAL_CATEGORIES.some((category) => category.id === article.category)).toBe(true);
      expect(article.summary.length).toBeGreaterThan(20);
      expect(article.sections.length).toBeGreaterThanOrEqual(3);
      expect(new Set(article.sections.map((section) => section.id)).size).toBe(article.sections.length);
      for (const section of article.sections) {
        expect(section.id).toMatch(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
        expect(section.paragraphs.length + (section.steps?.length ?? 0)).toBeGreaterThan(0);
      }
    }
    for (const category of MANUAL_CATEGORIES) {
      expect(MANUAL_ARTICLES.some((article) => article.category === category.id)).toBe(true);
    }
  });

  it("contains no dangling or self-referencing related links", () => {
    for (const article of MANUAL_ARTICLES) {
      for (const related of article.related) {
        expect(ids).toContain(related);
        expect(related).not.toBe(article.id);
      }
    }
  });

  it("links only to existing Studio workspace paths with a named shortcut", () => {
    const paths = [
      "/studio", "/studio/brushes", "/studio/comic", "/studio/character", "/studio/bg3d", "/studio/publish",
      "/studio/ai-lab", "/studio/assets/audio", "/studio/toolchain",
    ];
    for (const article of MANUAL_ARTICLES) {
      expect(paths).toContain(article.workspace);
      expect(MANUAL_WORKSPACE_LABELS[article.workspace]?.en).toBeTruthy();
    }
  });

  it("documents the AI, music and toolchain surfaces without promising automatic results", () => {
    expect(MANUAL_ARTICLES.filter((article) => article.category === "ai-tools").map((article) => article.id))
      .toEqual(["ai-director", "music-ost", "production-tools"]);
    expect(JSON.stringify(findManualArticle("ai-director"))).toContain("자동으로 반영되지 않아요");
    expect(JSON.stringify(findManualArticle("music-ost"))).toContain("자동으로 다시 보내지 않아요");
    expect(JSON.stringify(findManualArticle("production-tools"))).toContain("현재 탭에만 저장돼요");
  });

  it("includes backup limits and does not promise automatic recovery", () => {
    const recovery = findManualArticle("save-recovery");
    expect(JSON.stringify(recovery)).toContain("이미지 파일만으로는");
    expect(JSON.stringify(recovery)).toContain("사이트 데이터 삭제");
    expect(JSON.stringify(findManualArticle("troubleshooting"))).toContain("자동으로 실행하지 않아요");
  });

  it("documents the SketchUp import limits and the unit question without promising every file converts", () => {
    const section = findManualArticle("background-3d")?.sections.find((candidate) => candidate.id === "sketchup");
    expect(section?.title).toBe("SKP 파일 가져오기");
    const text = JSON.stringify(section);
    // 문서의 숫자는 변환기가 실제로 적용하는 상수와 같아야 한다.
    expect(text).toContain(`SketchUp ${2000 + STUDIO_BG3D_SKP_MIN_SUPPORTED_MAJOR_VERSION} 이후`);
    expect(text).toContain(`데스크톱 ${STUDIO_BG3D_SKP_MAX_SOURCE_BYTES / 1024 / 1024}MiB`);
    expect(text).toContain(`모바일 ${STUDIO_BG3D_SKP_MOBILE_MAX_SOURCE_BYTES / 1024 / 1024}MiB`);
    expect(text).toContain(`${STUDIO_BG3D_SKP_CONVERSION_TIMEOUT_MS / 1000}초`);
    expect(text).toContain("모델 크기를 확인해 주세요");
    expect(text).toContain("3D Warehouse");
    expect(text).toContain("모든 .skp 파일을 변환하지는 못해요");
    expect(text).toContain("Trimble Inc.의 상표");
    expect(searchManual("스케치업")[0]?.id).toBe("background-3d");
    expect(searchManual("skp").map((article) => article.id)).toContain("background-3d");
  });

  it("documents the charm bar with the real limits and finds it by name", () => {
    const section = findManualArticle("assets")?.sections.find((candidate) => candidate.id === "charm-bar");
    expect(section?.title).toContain("참 바");
    const text = JSON.stringify(section);
    // 문서의 숫자는 참 바가 실제로 적용하는 상수와 같아야 한다.
    expect(text).toContain(`기본 참 ${STUDIO_CHARM_STARTER_PACK.length}개`);
    expect(text).toContain(`최대 ${STUDIO_CHARM_BAR_MAX_CHARMS}개`);
    expect(text).toContain("되돌리기 한 번");
    expect(text).toContain("끌어다 놓을 수 없고");
    // 연달아 붙이기·키보드·정직한 결과 안내·한계(선택이 크기 없는 요소면 화면 가운데)가 매뉴얼에 있다.
    expect(text).toContain("5초 안에 이어 누르면");
    expect(text).toContain("크기가 없는 요소");
    expect(text).toContain("편집 중이 아닐 때 Delete는 참을 빼지 않아요");
    expect(text).toContain("요청했어요");
    expect(text).toContain("먼저 캔버스를 누르세요");
    expect(searchManual("참 바").map((article) => article.id)).toContain("assets");
    expect(searchManual("charm")[0]?.id).toBe("assets");
  });

  it("documents VRM generation options with the real limits and the fixed licence", () => {
    const section = findManualArticle("character-3d")?.sections.find((candidate) => candidate.id === "vrm-generate");
    expect(section?.title).toContain("새 VRM 캐릭터");
    const text = JSON.stringify(section);
    // 문서의 숫자·고정값은 생성기가 실제로 적용하는 값과 같아야 한다.
    expect(text).toContain(`최대 ${STUDIO_VRM_MAX_CUSTOM_EXPRESSIONS}개`);
    expect(text).toContain(`${STUDIO_VRM_THUMBNAIL_MAX_BYTES / (1024 * 1024)}MB 이하`);
    expect(text).toContain("실제로 흔들리는 묶음만");
    expect(text).toContain("한 가닥만 따로");
    expect(text).toContain("이전 헤어에만 있던 가닥의 조정은 적용되지 않고");
    expect(text).toContain("시선(lookAt)");
    expect(text).toContain("VRM 퍼블릭 라이선스 1.0");
    expect(STUDIO_VRM_EXPORT_LICENSE_URL).toBe("https://vrm.dev/licenses/1.0/");
    for (const preset of STUDIO_VRM_USAGE_PRESETS) expect(text).toContain(preset.label);
    expect(text).toContain("이 기기에 기억");
    expect(text).toContain("새로 만드는 VRM에만");
    expect(searchManual("표정 편집").map((article) => article.id)).toContain("character-3d");
    expect(searchManual("흔들림").map((article) => article.id)).toContain("character-3d");
    expect(text).toContain("흔들림 프리셋을 바꿔도 그대로 남아요");
    expect(searchManual("충돌 반경").map((article) => article.id)).toContain("character-3d");
    expect(searchManual("VRM 0.0").map((article) => article.id)).toContain("character-3d");
  });

  it("documents shortcut defaults without claiming to read a live user keymap", () => {
    expect(MANUAL_SHORTCUTS).toHaveLength(14);
    expect(JSON.stringify(findManualArticle("shortcuts"))).toContain("사용자 지정 키맵을 읽거나 변경하지 않아요");
  });

  it("indexes toonstudio CLI, MCP, smartwatch /watch, 4-step flow, platform slicer, and Rights BOM", () => {
    expect(searchManual("CLI").map((article) => article.id)).toContain("production-tools");
    expect(searchManual("MCP").map((article) => article.id)).toContain("production-tools");
    expect(searchManual("/watch").map((article) => article.id)).toContain("workspace");
    expect(searchManual("스마트워치").map((article) => article.id)).toContain("workspace");
    expect(searchManual("게임패드").map((article) => article.id)).toContain("workspace");
    expect(searchManual("4단계").map((article) => article.id)).toContain("getting-started");
    expect(searchManual("Rights BOM").map((article) => article.id)).toContain("export");
    expect(searchManual("슬라이서").map((article) => article.id)).toContain("export");
    expect(searchManual("doctor").map((article) => article.id)).toContain("troubleshooting");
  });

  it("회차 초안과 원고 컷 수 조절을 찾아도 기존 콘티와 컷 작업의 완료 위치는 바뀌지 않는다", () => {
    expect(searchManual("다음 화 초안")[0]?.id).toBe("episode-flow");
    expect(searchManual("컷 줄이기")[0]?.id).toBe("getting-started");
    const step = (article: string, section: string, index: number) =>
      findManualArticle(article)?.sections.find(entry => entry.id === section)?.steps?.[index];
    expect(step("episode-flow", "plan-storyboard", 2)).toContain("콘티:");
    expect(step("getting-started", "add-cuts", 1)).toContain("컷 나누기와 합치기");
    expect(step("episode-flow", "next-episode", 0)).toContain("마지막 줄로 이번 화 끝내기");
    expect(step("episode-flow", "next-episode", 1)).toContain("초안 모두 복사");
    expect(step("episode-flow", "next-episode", 2)).toContain("가져올 기획");
    expect(step("episode-flow", "next-episode", 2)).toContain("이 기획으로 대본 만들기");
    expect(step("episode-flow", "next-episode", 3)).toContain("이 회차 컷 나누기");
    expect(step("episode-flow", "next-episode", 3)).toContain("기존 계획 뒤에 추가");
    expect(step("episode-flow", "next-episode", 3)).toContain("이 회차만 다시 나누기");
    expect(step("episode-flow", "next-episode", 3)).toContain("목표 컷 수 저장");
    expect(step("episode-flow", "next-episode", 3)).toContain("자동 계산으로 저장");
    expect(step("episode-flow", "next-episode", 5)).toContain("회차 순서대로 추가");
    expect(step("episode-flow", "next-episode", 6)).toContain("컷 연결 취소");
    expect(step("episode-flow", "next-episode", 7)).toContain("대본만 삭제");
    expect(searchManual("여러 화 미리 짜기")[0]?.id).toBe("episode-flow");
    expect(step("episode-flow", "episode-sequence", 0)).toContain("한 화 기본 컷 수");
    expect(step("episode-flow", "episode-sequence", 2)).toContain("편수 조절");
    expect(step("episode-flow", "episode-sequence", 2)).toContain("목차에서 각 화의 컷 수");
    expect(step("episode-flow", "episode-sequence", 2)).toContain("편집할 회차");
    expect(step("episode-flow", "episode-sequence", 3)).toContain("대본 확인");
    expect(step("episode-flow", "episode-sequence", 3)).toContain("기획이 하나인 회차 모두 선택");
    expect(step("episode-flow", "episode-sequence", 3)).toContain("내 대본에서 6화까지 기획 고르기");
    expect(step("episode-flow", "episode-sequence", 3)).toContain("회차 번호");
    expect(step("episode-flow", "episode-sequence", 4)).toContain("여러 화 컷 추가 취소");
    expect(step("episode-flow", "episode-sequence", 4)).toContain("화면을 떠나거나");
    const sequence = findManualArticle("episode-flow")?.sections.find(section => section.id === "episode-sequence");
    expect(sequence?.paragraphs.join(" ")).toContain("4화 다른 전개 보기");
    expect(sequence?.paragraphs.join(" ")).toContain("전개 변경 취소");
    expect(searchManual("여러 화 컷 수 한 번에 입력")[0]?.id).toBe("episode-flow");
    expect(sequence?.paragraphs.join(" ")).toContain("-, -, 14, -, -");
    expect(sequence?.paragraphs.join(" ")).toContain("목차에 반영");
    expect(sequence?.paragraphs.join(" ")).toContain("컷 수 일괄 변경 취소");
    expect(step("episode-flow", "episode-sequence", 4)).toContain("목표 컷 수 저장");
    expect(sequence?.note).toContain("먼저 편수를 복원");
    expect(sequence?.note).toContain("초안 복사 준비");
    expect(sequence?.note).toContain("컷 계획 함께 보기");
    expect(sequence?.note).toContain("대본과 컷 계획 복사");
    const cutTools = step("getting-started", "page-cut-count", 0);
    expect(cutTools).toContain("모든 도구 보기");
    expect(cutTools).toContain("컷·말풍선");
    expect(cutTools).toContain("컷 넣기·나누기");
    expect(step("getting-started", "page-cut-count", 1)).toContain("2컷으로 변경");
  });

  it("documents 2026-12-07 WASM64 brushes, filters, layer tools, unified 3D props, AI DNA, and zero-credit workflow", () => {
    expect(MANUAL_UPDATED).toBe("2026-12-29");
    expect(searchManual("WASM64").map((article) => article.id)).toContain("brushes");
    expect(searchManual("감산 혼색").map((article) => article.id)).toContain("brushes");
    expect(searchManual("임파스토").map((article) => article.id)).toContain("brushes");
    expect(searchManual("Relief HQ").map((article) => article.id)).toContain("filters");
    expect(searchManual("Halation").map((article) => article.id)).toContain("filters");
    expect(searchManual("솔로 모드").map((article) => article.id)).toContain("layers");
    expect(searchManual("컬러 드롭").map((article) => article.id)).toContain("selection-fill");
    expect(searchManual("올가미 채우기").map((article) => article.id)).toContain("selection-fill");
    expect(searchManual("IK Pin").map((article) => article.id)).toContain("character-3d");
    expect(searchManual("다중 손").map((article) => article.id)).toContain("character-3d");
    expect(searchManual("두상 텍스처").map((article) => article.id)).toContain("character-3d");
    expect(searchManual("통합 3D 무대").map((article) => article.id)).toContain("background-3d");
    expect(searchManual("24종 소품").map((article) => article.id)).toContain("background-3d");
    expect(searchManual("화풍 DNA").map((article) => article.id)).toContain("ai-director");
    expect(searchManual("15초 미리듣기").map((article) => article.id)).toContain("episode-flow");
    expect(searchManual("₩0").map((article) => article.id)).toContain("ai-director");
    expect(searchManual("색 맞추기").map((article) => article.id)).toContain("ai-director");
  });

  it("캔버스에 없는 화풍 도구를 있는 것처럼 안내하지 않고, 원고에서 쓴 색을 여는 길을 알려 준다", () => {
    const shown = JSON.stringify(MANUAL_ARTICLES.map(({ title, summary, sections }) => ({ title, summary, sections })));
    expect(shown).not.toMatch(/화풍 DNA|나만의 화풍|Federated|연합 학습/u);
    expect(JSON.stringify([MANUAL_CROSS_TOOL_CONCEPTS, MANUAL_FIVE_STAGE_FLOW, MANUAL_SUGGESTED_QUERIES])).not.toMatch(/화풍 DNA|Style DNA/iu);
    const section = findManualArticle("ai-director")?.sections.find((entry) => entry.id === "style-habit-tone-automation");
    const guide = section?.paragraphs.join("\n") ?? "";
    for (const label of ["원고에서 쓴 색 보기", "원고 전체에서 쓴 색·붓 보기", "거의 같은 색", "실행 취소", "말투 점검 (존댓말·반말)"]) expect(guide).toContain(label);
  });
});

describe("Studio manual search and URLs", () => {
  it("returns all documents for an empty or whitespace query", () => {
    expect(searchManual("")).toEqual(MANUAL_ARTICLES);
    expect(searchManual("   \n\t ")).toEqual(MANUAL_ARTICLES);
  });
  it("ranks Korean and familiar product aliases above incidental body mentions", () => {
    expect(searchManual("스머지")[0]?.id).toBe("brushes");
    expect(searchManual("스머지").map((article) => article.id)).toContain("shortcuts");
    expect(searchManual("bucket")[0]?.id).toBe("selection-fill");
    expect(searchManual("BACKUP")[0]?.id).toBe("save-recovery");
  });
  it("normalizes full-width and decomposed characters", () => {
    expect(searchManual("ＰＮＧ")[0]?.id).toBe("export");
    expect(normalizeManualSearch("  브러시  ".normalize("NFD"))).toBe("브러시");
  });
  it("matches all tokens and respects category filters", () => {
    expect(searchManual("브러시 지우개")[0]?.id).toBe("brushes");
    expect(searchManual("", "three").map((article) => article.id)).toEqual(["character-3d", "background-3d"]);
    expect(searchManual("스머지", "three")).toEqual([]);
    expect(searchManual("", "unknown-category")).toEqual([]);
  });
  it("treats regex and markup as literal text", () => {
    expect(searchManual("(a+)+$")).toEqual([]);
    expect(searchManual("<script>alert(1)</script>")).toEqual([]);
    expect(() => searchManual("[")).not.toThrow();
  });
  it("bounds the input and returns a deterministic order", () => {
    expect(searchManual(" ".repeat(MANUAL_QUERY_LIMIT) + "not-in-the-manual")).toEqual(MANUAL_ARTICLES);
    expect(searchManual("3D")).toEqual(searchManual("3D"));
  });
  it("orders previous/next navigation by topic", () => {
    expect(MANUAL_ARTICLES_IN_ORDER).toHaveLength(MANUAL_ARTICLES.length);
    expect(adjacentManualArticles("layers").next?.id).toBe("filters");
    // 회차 완성 흐름(episode-flow)이 시작하기 분류의 첫 문서로 추가됐다.
    expect(MANUAL_ARTICLES_IN_ORDER[0]?.id).toBe("episode-flow");
    expect(adjacentManualArticles("episode-flow").previous).toBeUndefined();
    expect(adjacentManualArticles("episode-flow").next?.id).toBe("getting-started");
    expect(adjacentManualArticles("getting-started").previous?.id).toBe("episode-flow");
    expect(adjacentManualArticles("troubleshooting").next).toBeUndefined();
    expect(adjacentManualArticles("unknown")).toEqual({});
  });
  it("highlights literal matches and reports a reading time", () => {
    expect(highlightManualText("브러시와 지우개", "지우개")).toEqual([
      { text: "브러시와 ", match: false },
      { text: "지우개", match: true },
    ]);
    expect(highlightManualText("Save PNG", "png")).toEqual([
      { text: "Save ", match: false },
      { text: "PNG", match: true },
    ]);
    expect(highlightManualText("(a+)+$", "")).toEqual([{ text: "(a+)+$", match: false }]);
    for (const article of MANUAL_ARTICLES) expect(manualReadingMinutes(article)).toBeGreaterThanOrEqual(1);
  });
  it("only suggests searches that find at least one article", () => {
    for (const query of MANUAL_SUGGESTED_QUERIES) expect(searchManual(query).length).toBeGreaterThan(0);
  });
  it("encodes segments and safely rejects unknown documents", () => {
    expect(manualArticleHref("save-recovery")).toBe("/studio/manual/save-recovery");
    expect(manualArticleHref("../x?y#z")).toBe("/studio/manual/..%2Fx%3Fy%23z");
    expect(findManualArticle(undefined)).toBeUndefined();
    expect(findManualArticle("not-a-document")).toBeUndefined();
  });
});
