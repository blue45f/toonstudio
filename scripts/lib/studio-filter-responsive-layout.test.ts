import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  studioFilterResponsiveLayoutIssues, waitForStudioFilterLayoutSettled,
  type StudioFilterResponsiveLayout,
} from "./studio-filter-responsive-layout";

/** evaluate 호출마다 괄호 깊이로 본문을 잘라낸다. */
function evaluateBodies(source: string): string[] {
  const marker = ".evaluate(";
  const bodies: string[] = [];
  let index = source.indexOf(marker);
  while (index !== -1) {
    let depth = 0;
    for (let cursor = index + marker.length - 1; cursor < source.length; cursor += 1) {
      if (source[cursor] === "(") depth += 1;
      if (source[cursor] === ")" && --depth === 0) {
        bodies.push(source.slice(index + marker.length, cursor));
        break;
      }
    }
    index = source.indexOf(marker, index + marker.length);
  }
  return bodies;
}

function fakePage() {
  const waitFor = vi.fn();
  const evaluate = vi.fn<(fn: (selector: string) => Promise<void>, selector: string) => Promise<void>>().mockResolvedValue(undefined);
  return { page: { locator: () => ({ waitFor }), evaluate } as never, waitFor, evaluate };
}

const valid: StudioFilterResponsiveLayout = {
  width: 568, height: 320, theme: "dark", bodyHeight: 135,
    panelWithinViewport: true, panelOverflowX: 0, degradedBannerOverlaps: false,
  actions: ["취소", "적용"].map((label) => ({
    label, disabled: false, withinViewport: true, withinPanel: true, hitTarget: true, blocking: "",
    width: 80, height: 44,
  })),
};

describe("필터 게이트는 연결 안내를 보존하고 실제 작업 배치에서 측정한다", () => {
  const gate = () => readFileSync(
    new URL("../verify-studio-filter-dialog.mts", import.meta.url), "utf8");

  it("실제 연결 안내를 읽고 닫은 뒤 메뉴 작업 배치를 연다", () => {
    const source = gate();
    const statusIndex = source.indexOf("await verifyStudioServiceStatusAccess(page)");
    const workspaceIndex = source.indexOf("await prepareFilterMenuWorkspace(page)");
    expect(statusIndex).toBeGreaterThan(-1);
    expect(workspaceIndex).toBeGreaterThan(statusIndex);
    expect(source).not.toMatch(/\.remove\(|\.removeChild\(/u);
  });
  it("로컬 원고도 필터 적용과 실행취소에서 같은 문서 좌표를 비교한다", () => {
    const source = gate();
    expect(source).toContain("const captureFilterPixels = async () => screenshotClipped(page, await currentDocumentClip());");
    expect(source).toContain("let after = await captureFilterPixels()");
    expect(source).toContain("const restored = await captureFilterPixels()");
    expect(source).toContain("isDeepStrictEqual(document.pagesList, originalPages)");
    expect(source).toContain("result.undoDiff.changedPixels <= result.undoDiff.totalPixels * 0.002");
  });

  it("필터 적용 전 미리보기 캡처와 captureFilterPixels는 currentDocumentClip으로 정렬된 문서 좌표를 사용한다", () => {
    const source = gate();
    const clipIndex = source.indexOf("const currentDocumentClip = async () => studioFilterDocumentClip(clip, baselineStage, await stageLocator.boundingBox());");
    const captureIndex = source.indexOf("const captureFilterPixels = async () => screenshotClipped(page, await currentDocumentClip());");
    const beforeApplyIndex = source.indexOf("const beforeApply = await captureFilterPixels().catch(() => null);");
    const applyClickIndex = source.indexOf('await applyButton.click({ timeout: 5_000 });');
    expect(clipIndex).toBeGreaterThan(-1);
    expect(captureIndex).toBeGreaterThan(clipIndex);
    expect(beforeApplyIndex).toBeGreaterThan(captureIndex);
    expect(applyClickIndex).toBeGreaterThan(beforeApplyIndex);
  });

  it("원본 픽셀과 반응형 영역은 같은 메뉴 작업 배치를 준비한 뒤 측정한다", () => {
    const source = gate();
    const workspaceIndex = source.indexOf("await prepareFilterMenuWorkspace(page)");
    const baselineIndex = source.indexOf("const liveBaseline = await screenshotClipped(page, clip)");
    const measureIndex = source.indexOf("await measureStudioFilterResponsiveLayout(page)");
    expect(workspaceIndex).toBeGreaterThan(-1);
    expect(baselineIndex).toBeGreaterThan(workspaceIndex);
    expect(measureIndex).toBeGreaterThan(baselineIndex);
  });
});

describe("브라우저로 넘기는 evaluate 본문 계약", () => {
  const source = () => readFileSync(new URL("./studio-filter-responsive-layout.ts", import.meta.url), "utf8");

  it("두 측정 경로가 모두 evaluate로 브라우저에서 실행된다", () => {
    expect(evaluateBodies(source()).length).toBe(2);
  });
  it("evaluate 본문은 이름을 얻는 함수를 지역에 만들지 않는다", () => {
    const assignedFunction = /(?:const|let|var)\s+\w+\s*(?::[^=]*)?=\s*(?:async\s*)?(?:\(|function\b)/u;
    for (const body of evaluateBodies(source())) {
      expect(assignedFunction.test(body), body).toBe(false);
    }
  });
});

describe("필터 실행 영역 반응형 판정", () => {
  it("모든 실행 영역과 본문이 닿을 수 있어야 통과한다", () => {
    expect(studioFilterResponsiveLayoutIssues(valid)).toEqual([]);
  });
  it("허용되지 않은 적용 버튼이 입력을 받지 않는 것은 결함으로 오인하지 않는다", () => {
    const actions = valid.actions.map((action) => action.label === "적용"
      ? { ...action, disabled: true, hitTarget: false } : action);
    expect(studioFilterResponsiveLayoutIssues({ ...valid, actions })).toEqual([]);
  });
  it("비활성 버튼이라도 화면 밖으로 나가면 실패한다", () => {
    const actions = valid.actions.map((action) => ({ ...action, disabled: true, withinViewport: false }));
    expect(studioFilterResponsiveLayoutIssues({ ...valid, actions })).toHaveLength(2);
  });
  it("활성 버튼의 입력 차단과 패널 내부 잘림을 각각 실패로 기록한다", () => {
    const actions = valid.actions.map((action) => ({ ...action, hitTarget: false, withinPanel: false }));
    expect(studioFilterResponsiveLayoutIssues({ ...valid, actions })).toHaveLength(4);
  });
  it("입력 차단의 원인이 된 요소를 실패 사유에 함께 적는다", () => {
    const actions = valid.actions.map((action) => (action.label === "취소"
      ? { ...action, hitTarget: false, blocking: 'div#overlay[data-testid="sheet"]' }
      : action));
    const [issue] = studioFilterResponsiveLayoutIssues({ ...valid, actions });
    expect(issue).toContain("취소: 다른 요소가 입력을 가로막습니다");
    expect(issue).toContain('div#overlay[data-testid="sheet"]');
  });
  it("패널이 뷰포트 밖이면 사각형·뷰포트·translate 를 실패 사유에 함께 적는다", () => {
    const [issue] = studioFilterResponsiveLayoutIssues({
      ...valid, width: 568, height: 320, panelWithinViewport: false,
      panelBox: { top: -6, bottom: 269, left: 12, right: 556, translate: "4px -28.4px" },
    });
    expect(issue).toContain("필터 창이 뷰포트 밖에 있습니다");
    expect(issue).toContain("패널 위 -6·아래 269");
    expect(issue).toContain("뷰포트 568x320");
    expect(issue).toContain("translate 4px -28.4px");
  });
  it("본문 소실·가로 넘침·패널 이탈·누락 버튼을 모두 검출한다", () => {
    expect(studioFilterResponsiveLayoutIssues({ ...valid, bodyHeight: 32, panelOverflowX: 8,
      panelWithinViewport: false, actions: [] })).toHaveLength(4);
  });
  it("서비스 배너가 실행 영역을 덮으면 배너를 치우지 못한 것으로 보고한다", () => {
    const issues = studioFilterResponsiveLayoutIssues({ ...valid, degradedBannerOverlaps: true });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("서비스 배너가 필터 실행 영역을 덮고 있습니다");
  });
  it("배너가 치워졌으면 배너 관련 사유를 내지 않는다", () => {
    expect(studioFilterResponsiveLayoutIssues({ ...valid, degradedBannerOverlaps: false })).toEqual([]);
  });
});

describe("필터 반응형 측정 대기", () => {
  it("패널이 보일 때까지 기다린 뒤 사각형이 멈추는 창에서만 잰다", async () => {
    const { page, waitFor, evaluate } = fakePage();
    await waitForStudioFilterLayoutSettled(page);
    expect(waitFor).toHaveBeenCalledWith({ state: "visible", timeout: 45_000 });
    expect(evaluate).toHaveBeenCalledOnce();
    expect(evaluate.mock.calls[0]?.[1]).toBe('[aria-labelledby="studio-filter-dialog-title"]');
  });
  it("정착 대기는 고정 지연이 아니라 프레임 기반이다", async () => {
    const { page, evaluate } = fakePage();
    await waitForStudioFilterLayoutSettled(page);
    const body = String(evaluate.mock.calls[0]?.[0]);
    expect(body).toContain("requestAnimationFrame");
    expect(body).not.toMatch(/setTimeout|waitForTimeout/u);
  });
});
