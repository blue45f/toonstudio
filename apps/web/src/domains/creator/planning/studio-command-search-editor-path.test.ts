import { describe, expect, it } from "vitest";

import { canStudioCommandExecuteFromSearch } from "../hardware/command-execution-registry";
import { searchStudio } from "../studio-command-search";

import {
  classifyStudioSearchPagePath,
  searchUnavailableStudioFeaturesForDocument,
  studioDiscoverableSearchIndex,
} from "./studio-command-search-unavailability";

describe("검색이 열린 화면 판정 — 원고 편집기를 '프로젝트 관리 화면'으로 부르지 않는다", () => {
  it.each([
    ["새 원고(바로 그리기)", "/studio/p/project-ekoa6c/d/document-1jljbse"],
    ["예제 원고(이어서 작업)", "/studio/p/project-demo-42/d/document-sample"],
    ["질의 문자열이 붙은 원고", "/studio/p/project-ekoa6c/d/document-1jljbse?workspace=comic&uiMode=basic"],
    ["예전 원고 경로", "/studio/canvas"],
    ["작품 원고 경로", "/studio/work/work-7/canvas"],
  ])("%s → 원고 편집기", (_label, path) => {
    expect(classifyStudioSearchPagePath(path)).toBe("manuscript-editor");
  });

  it.each([
    ["프로젝트 개요", "/studio/p/project-demo-42/overview", "project-management"],
    ["프로젝트 첫 화면", "/studio/p/project-demo-42", "project-management"],
    ["스토리", "/studio/p/project-demo-42/story", "story-planning"],
    ["작품 라이브러리", "/studio", "other"],
    ["제작 프로젝트", "/production/projects/p-1/board", "project-management"],
  ] as const)("%s → %s", (_label, path, kind) => {
    expect(classifyStudioSearchPagePath(path)).toBe(kind);
  });

  it("원고 편집기 경로에서는 '프로젝트 관리 화면' 이유 대신 편집기 준비 중이라고 말하고 같은 원고로 돌려보낸다", () => {
    const path = "/studio/p/project-ekoa6c/d/document-1jljbse";
    const matches = searchUnavailableStudioFeaturesForDocument("화면에 맞게", path);
    expect(matches.length).toBeGreaterThan(0);
    for (const match of matches) {
      expect(match.reason).not.toContain("프로젝트 관리 화면");
      expect(match.reason).toContain("원고 편집기");
      expect(match.primaryHref).toBe(path);
      expect(match.primaryActionLabel).toBe("이 원고로 돌아가기");
    }
  });

  it("프로젝트 관리 화면은 예전처럼 작품 원고 편집기로 안내한다", () => {
    const [match] = searchUnavailableStudioFeaturesForDocument("화면에 맞게", "/studio/p/project-demo-42/overview");
    expect(match?.reason).toContain("프로젝트 관리 화면");
    expect(match?.primaryHref).toBe("/studio/work/project-demo-42/canvas");
  });
});

describe("검색 별칭 — 예전 이름·흔히 부르는 이름으로도 원고 명령이 찾힌다", () => {
  const index = studioDiscoverableSearchIndex();
  const topCommandIds = (query: string, take = 3): string[] =>
    searchStudio(query, { kinds: ["command"], totalLimit: take, sectionLimit: take }, index)
      .sections.flatMap((section) => section.results)
      .map((result) => result.entry.id);

  it.each([
    ["되돌리기", "edit.undo"],
    ["실행 취소", "edit.undo"],
    ["실행취소", "edit.undo"],
    ["undo", "edit.undo"],
    ["다시 하기", "edit.redo"],
    ["재실행", "edit.redo"],
    ["redo", "edit.redo"],
    ["출고", "file.export"],
    ["내보내기", "file.export"],
    ["수정이력", "file.checkpoints"],
    ["저장 기록", "file.checkpoints"],
    ["지금 저장", "file.save-draft"],
    ["Zen 집중", "window.canvas-only"],
    ["화면 넓게", "window.canvas-only"],
    ["캔버스만 보기", "window.canvas-only"],
    ["canvas only", "window.canvas-only"],
    ["퀵 휠", "view.quick-wheel"],
    ["빠른 조절 바", "view.mini-dock"],
    ["왼손잡이", "view.rail-handedness"],
    ["3D 배경", "insert.background-3d"],
    ["핀 댓글", "collaboration.comments"],
    ["함께", "collaboration.team"],
    ["공유·초대", "collaboration.team"],
    ["레이어 패널", "window.right-panel"],
    ["화면 구성 간단히", "window.density-simple"],
    ["간단히", "window.density-simple"],
    ["화면 구성 집중", "window.density-focus"],
    ["화면 구성 전체", "window.density-full"],
    ["모든 도구", "window.all-tools"],
    ["전체 도구", "window.all-tools"],
    ["위치 댓글", "collaboration.comments"],
    ["레이어", "window.right-panel"],
    ["미리보기", "comic.scroll-preview"],
  ])("'%s' → %s", (query, commandId) => {
    expect(topCommandIds(query)).toContain(commandId);
  });
});

describe("검색에서 바로 실행되는 숨긴 조작", () => {
  const item = (commandId: string) => ({ commandId, label: commandId, onSelect: () => undefined });

  it.each([
    "collaboration.comments",
    "collaboration.team",
    "comic.scroll-preview",
    "file.checkpoints",
    "window.density-simple",
    "window.all-tools",
  ])("%s 는 패널·창만 열어 Enter로 바로 실행한다", (commandId) => {
    expect(canStudioCommandExecuteFromSearch(item(commandId))).toBe(true);
  });

  it("초안 저장은 지금처럼 도움말만(실행 정책 유지 — ⌘S로 저장)", () => {
    expect(canStudioCommandExecuteFromSearch(item("file.save-draft"))).toBe(false);
  });
});
