import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

import {
  buildMotionPictureBookPackage,
  MOTIONBOOK_PRESET_IDS,
  renderStandaloneMotionBookHtml,
  sanitizeDataImageUrl,
} from "./cut-motionbook-picturebook-engine";
import { proposeMultiBranchScenarios } from "./cut-novel-episode-and-branch-engine";
import type { StoryboardCutSpec } from "./cut-script-consistency-workbench-engine";

const SAMPLE_CUTS: readonly StoryboardCutSpec[] = [
  {
    id: "cut-1",
    index: 1,
    shotType: "wide",
    actionSummaryKo: "비 오는 골목 끝에 가로등이 켜진다.",
    speaker: "서연",
    dialogue: "여기서 기다리라고 했지.",
    emotionKo: "긴장",
    locationKo: "비 오는 골목",
    propHints: ["우산"],
  },
  {
    id: "cut-2",
    index: 2,
    shotType: "closeup",
    actionSummaryKo: "봉투의 붉은 인장이 클로즈업된다.",
    speaker: "도현",
    dialogue: "이걸 열면 돌이킬 수 없어.",
    emotionKo: "충격",
    locationKo: "비 오는 골목",
    propHints: ["봉투"],
  },
];

describe("cut-motionbook-picturebook-engine", () => {
  it("안전한 png/jpeg/webp base64 data URL만 허용하고 위험한 URL은 차단한다", () => {
    expect(sanitizeDataImageUrl("data:image/png;base64,iVBORw0KGgo=")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(sanitizeDataImageUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeDataImageUrl("https://evil.example/a.png")).toBeNull();
    expect(sanitizeDataImageUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(sanitizeDataImageUrl("   ")).toBeNull();
  });

  it("3개 프리셋을 조립하고 인터랙티브 분기북의 모든 선택지가 실제 대상 페이지로 연결된다", () => {
    const branches = proposeMultiBranchScenarios({
      scriptText: "[컷 1]\n서연: \"시작하자\"\n\n[컷 2]\n도현: \"조심해\"",
      cuts: SAMPLE_CUTS,
      format: "webtoon-scroll",
    });

    for (const presetId of MOTIONBOOK_PRESET_IDS) {
      const pkg = buildMotionPictureBookPackage({
        presetId,
        titleKo: "테스트 모션북",
        cuts: SAMPLE_CUTS,
        branches,
        previewDataUrl: "data:image/png;base64,AAAA",
      });
      expect(pkg.packageKind).toBe("toonstudio-motionbook-picturebook");
      expect(pkg.totalPages).toBe(pkg.pages.length);

      if (presetId === "picturebook-4x3") {
        expect(pkg.branchCount).toBe(0);
        expect(pkg.pages.every((p) => p.cameraMotion === "static")).toBe(true);
      } else {
        expect(pkg.branchCount).toBe(3);
        const hub = pkg.pages.find((p) => p.kind === "branch-hub");
        expect(hub).toBeDefined();
        expect(hub!.choices).toHaveLength(3);
        const pageIds = new Set(pkg.pages.map((p) => p.pageId));
        for (const choice of hub!.choices) {
          expect(pageIds.has(choice.targetPageId)).toBe(true);
        }
      }
    }
  });

  it("내보낸 뷰어에서 방향키와 버튼은 선택지 허브를 우회하거나 다른 결말로 이동하지 않는다", () => {
    const pkg = buildMotionPictureBookPackage({
      presetId: "interactive-branchbook",
      titleKo: "테스트",
      cuts: SAMPLE_CUTS,
      branches: proposeMultiBranchScenarios({ scriptText: "", cuts: SAMPLE_CUTS }),
    });
    const dom = new JSDOM(renderStandaloneMotionBookHtml(pkg), { runScripts: "dangerously" });
    try {
      const { document, KeyboardEvent } = dom.window;
      const next = document.querySelector<HTMLButtonElement>("#nextBtn")!;
      const prev = document.querySelector<HTMLButtonElement>("#prevBtn")!;
      const progress = () => document.getElementById("progress")!.textContent;
      const key = (name: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key: name }));
      next.click();
      expect(progress()).toContain("2 / 5");
      expect(next.disabled).toBe(true);
      key("ArrowRight");
      expect(progress()).toContain("2 / 5");
      document.querySelectorAll<HTMLButtonElement>("#choices button")[2]!.click();
      expect(progress()).toContain("5 / 5");
      prev.click();
      expect(progress()).toContain("2 / 5");
      document.querySelectorAll<HTMLButtonElement>("#choices button")[1]!.click();
      key("ArrowLeft");
      expect(progress()).toContain("2 / 5");
    } finally {
      dom.window.close();
    }
  });

  it("오프라인 단일 HTML 뷰어에서 XSS 페이로드를 이스케이프하고 reduced-motion을 지원한다", () => {
    const branches = proposeMultiBranchScenarios({
      scriptText: "",
      cuts: SAMPLE_CUTS,
    });
    const pkg = buildMotionPictureBookPackage({
      presetId: "interactive-branchbook",
      titleKo: "<script>alert('xss')</script>",
      cuts: [{
        ...SAMPLE_CUTS[0]!,
        actionSummaryKo: "</script><img src=x onerror=alert(1)>",
        dialogue: "테스트 <대사> & \"인용\"",
      }],
      branches,
      previewDataUrl: "javascript:alert(1)",
    });

    const html = renderStandaloneMotionBookHtml(pkg);
    expect(html).not.toContain("<script>alert('xss')</script>");
    expect(html).not.toContain("javascript:alert(1)");
    expect(html).not.toContain("innerHTML");
    expect(html).not.toMatch(/https?:\/\//iu);
    expect(html).toContain("&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;");
    expect(html).toContain("\\u003c/script\\u003e");
    expect(html).toContain("@media (prefers-reduced-motion: reduce)");
    expect(html).toContain("min-height: 44px");
  });
});
