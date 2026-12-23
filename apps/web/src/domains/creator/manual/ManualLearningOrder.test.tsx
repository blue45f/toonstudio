// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { STUDIO_SHORTCUT_ACTIONS } from "../studio-app-settings";
import { ManualLearningOrder } from "./ManualLearningOrder";
import { MANUAL_PIPELINE_STAGES } from "./manual-pipeline-compass";
import { MANUAL_QUICK_START } from "./manual-quick-start";
import { MANUAL_SHORTCUTS } from "./studio-manual-data";
import { findManualArticle } from "./studio-manual-search";

/** 바꿀 수 있는 키 표(STUDIO_SHORTCUT_ACTIONS) 밖에서 처리하는 키와 그 처리 파일. */
const HANDLED_ELSEWHERE: Readonly<Record<string, string>> = {
  Q: "studio-page-shortcut-dispatcher.ts",
  F1: "studio-cuttoon-editor/useStudioProgressiveDisclosure.ts",
  "방향키 ←↑→": "bg3d/studio-bg3d-inference-session.ts",
  Shift: "bg3d/studio-bg3d-inference-session.ts",
  Alt: "bg3d/studio-bg3d-inference-session.ts",
};

/** «Ctrl/⌘+D», «B / E», «Space + 드래그» 같은 표기를 키 표의 표기로 나눈다. */
function taughtKeys(keys: string): readonly string[] {
  return keys
    .replaceAll("Ctrl/⌘", "Mod")
    .split(" / ")
    .map((part) => part.replaceAll(" ", "").replace("+드래그", "").replace("방향키", "방향키 "));
}

afterEach(() => {
  cleanup();
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("사용 설명서가 가르치는 단축키", () => {
  it("모두 실제로 받아 주는 키다", () => {
    const real = new Set([...STUDIO_SHORTCUT_ACTIONS.map((action) => action.defaultKeys), ...Object.keys(HANDLED_ELSEWHERE)]);
    const taught = [
      ...MANUAL_SHORTCUTS.map((row) => row.keys),
      ...MANUAL_PIPELINE_STAGES.flatMap((stage) => stage.shortcuts.map((shortcut) => shortcut.keys)),
    ];
    expect(taught.flatMap(taughtKeys).filter((key) => !real.has(key))).toEqual([]);
  });
});

describe("ManualLearningOrder", () => {
  it("첫 네 걸음과 다섯 제작 단계를 사용 설명서의 실제 글과 작업 화면으로 잇는다", () => {
    render(<ManualLearningOrder />);
    const panel = screen.getByTestId("manual-learning-order");
    const hrefs = within(panel).getAllByRole("link").map((link) => link.getAttribute("href") ?? "");
    const articleIds = hrefs.flatMap((href) => /^\/studio\/manual\/([^/?#]+)$/u.exec(href)?.[1] ?? []);
    expect(articleIds).toEqual([
      ...MANUAL_QUICK_START.map((step) => step.id),
      ...MANUAL_PIPELINE_STAGES.map((stage) => stage.primaryArticleId),
    ]);
    expect(articleIds.filter((id) => !findManualArticle(id))).toEqual([]);
    for (const stage of MANUAL_PIPELINE_STAGES) expect(hrefs).toContain(stage.primaryWorkspacePath);
    expect(hrefs.at(-1)).toBe("/studio/manual");
  });

  it("하던 작업을 잃지 않게 새 탭으로 열고, 링크 이름만 들어도 어느 단계인지 안다", () => {
    render(<ManualLearningOrder />);
    const links = within(screen.getByTestId("manual-learning-order")).getAllByRole("link");
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
      expect(link.textContent).toContain("새 탭");
    }
    const names = links.map((link) => link.textContent);
    expect(new Set(names).size).toBe(names.length);
  });

  it("영어 화면에는 한글이 없고 글이 한국어라는 점을 미리 알린다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    render(<ManualLearningOrder />);
    const text = screen.getByTestId("manual-learning-order").textContent ?? "";
    expect(text).not.toMatch(/[가-힣]/u);
    expect(text).toContain("Space+drag");
    expect(text).toContain("written in Korean");
  });
});
