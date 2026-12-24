import { describe, expect, it } from "vitest";

import { isDrawingSectionFocusTarget } from "../brush/studio-drawing-palette-focus";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import { searchStudio } from "../studio-command-search";
import { inspectorGroupsByTier, inspectorSectionLabel, STUDIO_INSPECTOR_DENSITY } from "../studio-inspector-density";
import { isStudioInspectorFocusTarget } from "../studio-inspector-focus";

import { resolveStudioSearchEntryUnavailability, studioDiscoverableSearchIndex } from "./studio-command-search-unavailability";

import type { StudioCommandExecutionBinding } from "../hardware/command-execution-registry";
import type { StudioInspectorPanelId } from "../studio-inspector-density";
import type { StudioInspectorActionContext } from "../inspector/studio-inspector-actions";

const index = studioDiscoverableSearchIndex();
const find = (query: string) =>
  searchStudio(query, {}, index).sections.flatMap(({ results }) => results.map(({ entry }) => entry));
const sectionOf = ({ target }: (typeof index.entries)[number]) => (target.type === "inspector" ? target.focusTarget : undefined);

const PANELS = Object.keys(STUDIO_INSPECTOR_DENSITY) as StudioInspectorPanelId[];
/** 화면에서 제목을 눌러 펼치는 구역. */
const SECTIONS = PANELS.flatMap((panel) => inspectorGroupsByTier(panel, "advanced")).map(({ id, label }) => [label, id] as const);

describe("설정 화면의 구역을 화면에 적힌 이름으로 찾는다", () => {
  it.each(SECTIONS)("«%s»로 찾으면 그 구역(%s)을 여는 결과가 나온다", (label, section) => {
    expect(isStudioInspectorFocusTarget(section)).toBe(true);
    expect(find(label).map(sectionOf)).toContain(section);
  });

  it("접지 않는 설정도 화면에 적힌 이름으로 찾는다", () => {
    const missing = PANELS.flatMap((panel) => inspectorGroupsByTier(panel, "default"))
      .filter(({ label }) => find(label).length === 0).map(({ label }) => label);
    expect(missing).toEqual([]);
  });

  it("그리기 구역은 펜을 켜야 나오므로, 고르면 도구 속성 팔레트를 함께 연다", () => {
    const drawing = inspectorGroupsByTier("tool-properties", "advanced").map(({ id }) => id).filter(isStudioInspectorFocusTarget);
    expect(drawing.filter((id) => !isDrawingSectionFocusTarget(id))).toEqual([]);
  });
});

describe("검색 결과는 찾던 조작이 있는 자리를 연다", () => {
  it.each([
    ["원근 자", "tool.rulers"], ["소실점", "tool.rulers"], ["Perspective Ruler", "tool.rulers"],
    ["고급 자", "tool.rulers"], ["곡선 자", "tool.rulers"], ["평행선 자", "tool.rulers"], ["동심원 자", "tool.rulers"],
    ["방사선 자", "tool.rulers"], ["어안 자", "tool.rulers"], ["특수 자", "tool.rulers"], ["아이소메트릭", "tool.rulers"],
    ["Special ruler", "tool.rulers"], ["Parallel Ruler", "tool.rulers"], ["Concentric Ellipse", "tool.rulers"],
    ["만다라", "tool.symmetry"], ["만화경", "tool.symmetry"],
    ["교차점 지우기", "tool.line-correction"], ["선 폭 수정", "tool.line-correction"],
    ["종이 질감", "canvas.surface"], ["그라디언트 배경", "canvas.surface"], ["출판만화", "canvas.style"],
    ["패널 여백", "canvas.resize"], ["퍼센트 가이드", "canvas.guide-lines"],
    ["칸 나누기", "element.cut-frame"], ["컷 여백", "element.cut-frame"],
    ["비율 잠금", "element.constraints"], ["글자 외곽선", "element.typography-appearance"], ["곡선 텍스트", "element.typography-advanced"],
    ["말풍선 꼬리", "element.bubble"],
    ["레이어 스타일", "image.layer-style"], ["드롭 섀도", "image.layer-style"], ["발광", "image.layer-style"], ["Drop Shadow", "image.layer-style"],
    ["스마트 필터", "image.smart-filters"], ["부조", "image.smart-filters"],
  ])("«%s»", (query, section) => {
    expect(find(query).map(sectionOf)).toContain(section);
  });

  it("적어 둔 위치는 실제로 열리는 구역 이름으로 끝난다", () => {
    const wrong = index.entries.flatMap((entry) => {
      const section = sectionOf(entry);
      if (!section || !/^(tool|canvas)\.|^element\.(?!text-fill)/u.test(section)) return [];
      return entry.location.endsWith(` › ${inspectorSectionLabel(section)}`) ? [] : [`${entry.id}: ${entry.location}`];
    });
    expect(wrong).toEqual([]);
  });

  it.each([
    ["자동 액션", "edit.auto-actions"], ["Auto action", "edit.auto-actions"], ["액션", "edit.auto-actions"],
    ["3D 배치", "insert.background-3d"], ["바닥 맞춤", "insert.background-3d"], ["축 고정", "insert.background-3d"],
    ["협업 검수", "collaboration.comments"], ["컷 댓글", "collaboration.comments"],
    ["이력 복구", "file.checkpoints"], ["버전 복구", "file.checkpoints"],
  ])("명령으로 여는 기능은 그 명령이 답한다: «%s»", (query, commandId) => {
    expect(find(query).map(({ id }) => id)).toContain(commandId);
  });

  it("레이어 탭의 효과 칸은 거기 있는 테두리와 톤만 답한다", () => {
    const answers = (query: string) => find(query).some(({ location }) => location === "설정 › 레이어 › 레이어 효과 · 톤");
    expect(["경계 효과", "망점", "Border Effect"].filter((query) => !answers(query))).toEqual([]);
    expect(["그림자", "발광", "부조", "Drop Shadow"].filter(answers)).toEqual([]);
  });

  it("어떤 상태에서도 열 수 없는 결과는 없다", () => {
    const bindings = new Map(STUDIO_COMMAND_CATALOG.map(({ id }): [string, StudioCommandExecutionBinding] =>
      [id, { commandId: id, label: id, disabled: false, execute: () => undefined }]));
    const available = { inspector: true, palette: true, tutorial: true, help: true };
    const contexts: StudioInspectorActionContext[] = [
      { hasSelection: false, selectedType: null, drawing: true, drawingToolPropertiesAvailable: true, imageToolsAvailable: true },
      ...["image", "text", "bubble", "draw", "sticker", "frame", "focusLines", "speedLines"].map((selectedType) =>
        ({ hasSelection: true, selectedType, drawing: false, imageToolsAvailable: true })),
    ];
    const stuck = index.entries.filter((entry) =>
      contexts.every((context) => resolveStudioSearchEntryUnavailability(entry, available, context, bindings) !== null));
    expect(stuck.map(({ id }) => id)).toEqual([]);
  });
});

describe("요소를 골라야 나오는 구역", () => {
  const guidance = (section: string, selectedType: string | null) => {
    const entry = index.entries.find((candidate) => sectionOf(candidate) === section);
    if (!entry) throw new Error(`${section}을 여는 항목이 없다`);
    return resolveStudioSearchEntryUnavailability(
      entry,
      { inspector: true, palette: true, tutorial: true, help: true },
      { hasSelection: selectedType !== null, selectedType, drawing: selectedType === null, imageToolsAvailable: true },
      new Map(),
    );
  };

  it.each([
    ["element.cut-frame", "frame", "컷을 먼저 선택하세요"],
    ["element.effect-lines", "focusLines", "집중선이나 속도선을 먼저 선택하세요"],
    ["element.shape-style", "draw", "그린 선이나 도형을 먼저 선택하세요"],
    ["element.bubble", "bubble", "말풍선을 먼저 선택하세요"],
    ["element.blend-extended", "image", "이미지를 먼저 선택하세요"],
    ["element.typography-advanced", "text", "글자를 먼저 선택하세요"],
    ["image.layer-style", "image", "이미지를 먼저 선택하세요"],
    ["image.smart-filters", "image", "이미지를 먼저 선택하세요"],
  ])("%s는 %s를 골랐을 때만 열리고, 아니면 무엇을 고를지 알려 준다", (section, type, hint) => {
    expect(guidance(section, type)).toBeNull();
    expect(guidance(section, null)?.footerHint).toBe(hint);
    expect(guidance(section, type === "image" ? "frame" : "image")?.footerHint).toBe(hint);
  });
});
