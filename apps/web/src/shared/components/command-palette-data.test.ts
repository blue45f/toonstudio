// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { STUDIO_FEATURE_NODES } from "@/shared/architecture/studio-feature-graph";
import { STUDIO_PIPELINE_HANDOFF_ACTIONS } from "@/shared/architecture/studio-production-pipeline-orchestrator";
import { HANDOFF_EN, INTENT_EN, TRENDING_TAG_EN, localizePaletteCommands } from "./command-palette-copy-en";
import { PALETTE_COMMANDS, PALETTE_PAGES, PALETTE_STUDIO_TOOLS, TRENDING_TAGS, palettePagesForLocale } from "./command-palette-data";
import { matchesCommandSearch, rankPaletteStudioTools } from "./command-palette-search";
import { localizePaletteStudioTools, STUDIO_TOOL_LABELS } from "./command-palette-tool-labels";
import { SITE_NAVIGATION_ITEMS } from "./site-navigation";
import { SITE_TOOL_DESTINATIONS } from "./site-tool-catalog";
import { searchSiteMenu } from "./site-menu-search";

import { canonicalSitePath } from "@/shared/lib/site-route-authority";

describe("검색에서 드로잉 도구 찾기", () => {
  it("모든 도구에 고유한 ID와 그림, 영어 이름이 있고 한국어로도 다시 찾을 수 있다", () => {
    const english = localizePaletteStudioTools(PALETTE_STUDIO_TOOLS, "en");
    expect(Object.keys(STUDIO_TOOL_LABELS).sort()).toEqual(PALETTE_STUDIO_TOOLS.map(t => t.id).sort());
    for (const [index, tool] of english.entries()) {
      const korean = PALETTE_STUDIO_TOOLS[index]!;
      expect(STUDIO_TOOL_LABELS[tool.id]?.glyph).toBeTruthy();
      expect(tool.name + tool.tip).not.toMatch(/[가-힣]/u);
      expect(tool.keywords).toContain(korean.name);
      expect(tool.studioCommandId).toBe(korean.studioCommandId);
    }
  });

  it("완성된 한글 단어는 엉뚱한 초성 일치를 빼고 초성만 입력한 검색은 유지한다", () => {
    const ids = (query: string) => rankPaletteStudioTools(PALETTE_STUDIO_TOOLS, query).map(item => item.item.id);
    expect(ids("지우개")[0]).toBe("tool-eraser");
    expect(ids("지우개")).not.toContain("tool-import-skp");
    expect(ids("ㅈㅇㄱ")).toContain("tool-eraser");
    expect(ids("지ㅇㄱ")).toContain("tool-eraser");
  });
});

vi.mock("@/shared/fx", () => ({
  getAudioState: () => ({ sfxEnabled: true, bgmEnabled: false, muted: false }),
  setBgmEnabled: vi.fn(),
  setSfxEnabled: vi.fn(),
}));

describe("메뉴와 명령 팔레트의 목적지 일치", () => {
  it("원고 밖에서 예전 이름으로 검색해도 3D 캐릭터 편집기를 바로 연다", () => {
    const [result] = rankPaletteStudioTools(PALETTE_STUDIO_TOOLS, "쉐이퍼");
    expect(result.item.actionPath).toBe("/studio/assets/characters/new?editor=open");
  });

  it("전역 메뉴의 모든 목적지를 같은 명칭·주소로 검색한다", () => {
    for (const item of Object.values(SITE_NAVIGATION_ITEMS)) {
      const pages = PALETTE_PAGES.filter((page) => page.href === item.href);
      expect(pages, item.href).toHaveLength(1);
      const page = pages[0];
      expect(page.title).toBe(item.label.ko);
      expect(page.subtitle).toBe(item.description.ko);
      expect(matchesCommandSearch(page.title, item.label.en, page.keywords, page.subtitle)).toBe(true);
    }
  });

  it("전문 도구는 메뉴·명령 팔레트에서 한 주소씩만 제공하고 한영 이름을 공유한다", () => {
    const english = palettePagesForLocale("en");
    for (const tool of SITE_TOOL_DESTINATIONS) {
      const pages = PALETTE_PAGES.filter((page) => page.href === tool.href);
      expect(pages, tool.href).toHaveLength(1);
      expect(pages[0]?.title).toBe(tool.label.ko);
      expect(english.find((page) => page.href === tool.href)?.title).toBe(tool.label.en);
      expect(searchSiteMenu(tool.href)[0]?.href).toBe(tool.href);
    }
  });

  it("영어 페이지명·설명을 표시하면서 한국어 검색과 목적지를 유지한다", () => {
    const englishPages = palettePagesForLocale("en-US");
    expect(englishPages.map((page) => page.href)).toEqual(PALETTE_PAGES.map((page) => page.href));
    for (const page of englishPages) {
      expect(page.title).not.toMatch(/[가-힣]/u);
      expect(page.subtitle).not.toMatch(/[가-힣]/u);
    }
    const learningPage = englishPages.find((page) => page.href === "/learn");
    expect(learningPage?.title).toBe(SITE_NAVIGATION_ITEMS.learn.label.en);
    expect(learningPage && matchesCommandSearch(learningPage.title, "배우기", learningPage.keywords, learningPage.subtitle)).toBe(true);
    expect(palettePagesForLocale("ko-KR")).toBe(PALETTE_PAGES);
  });

  it("별칭을 재노출하지 않고 기존 결과의 검색어를 유지한다", () => {
    expect(new Set(PALETTE_PAGES.map((page) => page.href)).size).toBe(PALETTE_PAGES.length);
    expect(new Set(PALETTE_PAGES.map((page) => page.id)).size).toBe(PALETTE_PAGES.length);
    // 화면의 보기만 지정한다. 검색 결과에 작품 ID나 이전 작품의 선택 상태를 넣지 않는다.
    expect(PALETTE_PAGES.map(page => page.href).filter(href => href.includes("?")).sort()).toEqual([
      "/home?scope=personal&panel=episode-script", "/studio?view=archived", "/studio?view=trash",
    ]);
    for (const page of PALETTE_PAGES) {
      const [path] = page.href.split("?");
      expect(canonicalSitePath(path), page.href).toBe(path);
    }
  });

  it("받아 주는 곳이 없는 단축키를 페이지와 명령에 적지 않는다", () => {
    for (const item of [...PALETTE_PAGES, ...PALETTE_COMMANDS]) expect(item, item.id).not.toHaveProperty("shortcut");
  });

  it("내 작업 첫 화면에서 접어 둔 보관함·휴지통·전문 도구를 두 언어 이름으로 찾는다", () => {
    const expected = [
      ["/studio?view=archived", "보관함", "archive"], ["/studio?view=trash", "휴지통", "trash"],
      ["/studio/generate", "생성형", "generative"], ["/studio/ai-lab", "외부 AI", "runtime"],
      ["/studio/character-convert", "캐릭터 변환", "character conversion"], ["/studio/ecosystem", "생태계", "ecosystem"],
      ["/studio/growth-ip", "IP", "growth"], ["/studio/environment", "사용 환경", "environment"],
      ["/studio/jobs", "처리 중", "jobs"], ["/studio/pdf-workbench", "PDF", "pdf"],
    ] as const;
    const english = palettePagesForLocale("en-US");
    for (const [href, ko, en] of expected) {
      const page = PALETTE_PAGES.find((candidate) => candidate.href === href);
      expect(page, href).toBeDefined();
      if (!page) continue;
      expect(matchesCommandSearch(page.title, ko, page.keywords, page.subtitle), `${href} ${ko}`).toBe(true);
      expect(matchesCommandSearch(page.title, en, page.keywords, page.subtitle), `${href} ${en}`).toBe(true);
      const englishPage = english.find((candidate) => candidate.href === href);
      expect(englishPage?.title, href).toMatch(/^[\x20-\x7e]+$/u);
      expect(englishPage?.subtitle, href).not.toMatch(/[가-힣]/u);
    }
  });

  it.each([
    ["콘티 쓰기", "/studio/story-tools"], ["원고 가져오기", "/studio/import"],
    ["여러 화 미리 짜기", "/home?scope=personal&panel=episode-script"], ["다음 회차 초안", "/home?scope=personal&panel=episode-script"],
    ["회차별 대본", "/home?scope=personal&panel=episode-script"], ["panel count", "/home?scope=personal&panel=episode-script"],
    ["연재 관리", "/production"], ["회차 마감", "/production"], ["마감", "/production"],
    ["팀 검수", "/production"], ["작품 운영", "/production"], ["deadline", "/production"],
    ["게시 정보 파일", "/publish"], ["독자 반응", "/studio/growth"], ["연재 캘린더", "/calendar"],
    ["내보내기", "/studio/publish"], ["말풍선", "/studio/comic"],
    ["내 프로젝트", "/studio"], ["배우기", "/learn"], ["리서치", "/research"],
    ["제작 관리", "/production"], ["검수", "/studio/publish"], ["갤러리", "/showcase"],
    ["팀", "/team"], ["전체 기능", "/sitemap"], ["만들기", "/create"],
    ["shaper", "/studio/assets/characters/new"], ["New work", "/create"],
  ])("%s 검색으로 %s 작업에 도달한다", (query, href) => {
    const results = PALETTE_PAGES.filter((page) => matchesCommandSearch(page.title, query, page.keywords, page.subtitle));
    expect(results.map((page) => page.href)).toContain(href);
  });
});

describe("4대 경쟁 앱 용어 → ToonStudio 기능 최상단 매칭 (AC-008)", () => {
  it.each([
    // CLIP STUDIO PAINT (CSP)
    ["퍼펫 워프", "tool-puppet-warp", "csp"],
    ["Puppet Warp", "tool-puppet-warp", "csp"],
    ["LT 변환", "tool-lt-convert", "csp"],
    ["LT Conversion", "tool-lt-convert", "csp"],
    ["벡터 지우개", "tool-vector-eraser", "csp"],
    ["Vector Eraser", "tool-vector-eraser", "csp"],
    ["톤", "tool-screentone", "csp"],
    ["Screentone", "tool-screentone", "csp"],
    ["말풍선", "tool-text", "csp"],
    ["Balloon", "tool-text", "csp"],
    ["3D 데생인형", "tool-3d-mannequin", "csp"],
    ["3D Drawing Figure", "tool-3d-mannequin", "csp"],
    ["오토액션", "tool-auto-action", "csp"],
    ["Auto Action", "tool-auto-action", "csp"],
    ["타임랩스", "tool-timelapse", "csp"],
    ["Timelapse", "tool-timelapse", "csp"],
    ["클리핑", "tool-clipping", "csp"],
    ["Clip at Layer Below", "tool-clipping", "csp"],
    ["참조 레이어", "tool-reference-layer", "csp"],
    ["Reference Layer", "tool-reference-layer", "csp"],
    // Photoshop
    ["액화", "tool-liquify", "photoshop"],
    ["유동화", "tool-liquify", "photoshop"],
    ["Liquify", "tool-liquify", "photoshop"],
    ["렌즈 블러", "tool-lens-blur", "photoshop"],
    ["Lens Blur", "tool-lens-blur", "photoshop"],
    ["조정 레이어", "tool-adjustment-layer", "photoshop"],
    ["Adjustment Layer", "tool-adjustment-layer", "photoshop"],
    ["PSD 내보내기", "tool-export-psd", "photoshop"],
    ["Export PSD", "tool-export-psd", "photoshop"],
    ["스마트 필터", "tool-smart-filter", "photoshop"],
    ["Smart Filter", "tool-smart-filter", "photoshop"],
    ["캔버스 뒤집기", "tool-flip-canvas", "photoshop"],
    ["Flip Canvas Horizontal", "tool-flip-canvas", "photoshop"],
    // SketchUp
    ["3D 배경", "tool-bg3d", "sketchup"],
    ["3D Background", "tool-bg3d", "sketchup"],
    ["단면 컷어웨이", "tool-section-cutaway", "sketchup"],
    ["Section Plane", "tool-section-cutaway", "sketchup"],
    ["씬 카메라", "tool-scene-camera", "sketchup"],
    ["Scene Camera", "tool-scene-camera", "sketchup"],
    ["SKP 가져오기", "tool-import-skp", "sketchup"],
    ["Import SKP", "tool-import-skp", "sketchup"],
    ["그림자 시간", "tool-shadow-time", "sketchup"],
    ["Shadow Settings", "tool-shadow-time", "sketchup"],
    // Procreate
    ["퀵메뉴", "tool-quick-menu", "procreate"],
    ["QuickMenu", "tool-quick-menu", "procreate"],
    ["퀵셰이프", "tool-quick-shape", "procreate"],
    ["QuickShape", "tool-quick-shape", "procreate"],
    ["컬러드롭", "tool-fill", "procreate"],
    ["ColorDrop", "tool-fill", "procreate"],
    ["알파 잠금", "tool-alpha-lock", "procreate"],
    ["Alpha Lock", "tool-alpha-lock", "procreate"],
    ["드로잉 어시스트", "tool-drawing-assist", "procreate"],
    ["Drawing Assist", "tool-drawing-assist", "procreate"],
    ["스트림라인", "tool-streamline", "procreate"],
    ["StreamLine", "tool-streamline", "procreate"],
    ["손떨림 보정", "tool-streamline", "procreate"],
  ])("'%s' 검색 시 %s(%s)가 1순위로 매칭된다", (query, expectedToolId, expectedVendor) => {
    const ranked = rankPaletteStudioTools(PALETTE_STUDIO_TOOLS, query);
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked[0]?.item.id).toBe(expectedToolId);
    expect(ranked[0]?.matchedAlias?.vendor).toBe(expectedVendor);
  });

  it.each([
    ["5단계", "cmd-open-studio-manual"],
    ["공정", "cmd-open-studio-manual"],
    ["rights bom", "cmd-open-preflight-manual"],
    ["슬라이서", "cmd-open-preflight-manual"],
  ])("명령 팔레트에서 '%s' 검색 시 %s 공정 가이드 명령이 매칭된다", (query, commandId) => {
    const matched = PALETTE_COMMANDS.filter((cmd) =>
      matchesCommandSearch(cmd.title, query, cmd.keywords, cmd.subtitle),
    );
    expect(matched.map((cmd) => cmd.id)).toContain(commandId);
  });

  it("인기 태그 Zero-Violet(hue 270~320 금지), /studio/new?preset=* 정본 경로를 유지한다", () => {
    for (const tag of TRENDING_TAGS) {
      const hue = Number(/oklch\([^)]+\s+(\d+(?:\.\d+)?)\)/u.exec(tag.color)?.[1] ?? -1);
      expect(hue >= 270 && hue <= 320, `${tag.label} violet hue ${hue}`).toBe(false);
    }
    const pushed: string[] = [];
    for (const [id, expectedHref] of [
      ["cmd-new-canvas-webtoon", "/studio/new?preset=webtoon"],
      ["cmd-new-canvas-4cut", "/studio/new?preset=4cut"],
      ["cmd-new-canvas-illustration", "/studio/new?preset=illustration"],
    ] as const) {
      const cmd = PALETTE_COMMANDS.find((entry) => entry.id === id);
      expect(cmd, id).toBeDefined();
      cmd?.action({
        router: { push: (path: string) => { pushed.push(path); } } as never,
        closePalette: vi.fn(),
        showToast: vi.fn(),
        playSfx: vi.fn(),
        currentPath: "/",
      });
      expect(pushed.at(-1)).toBe(expectedHref);
    }
  });

  it("영어 화면의 명령·바로 실행·태그에는 한글이 없고, 한국어 이름으로도 찾는다", () => {
    const hangul = /[가-힣]/u;
    const showToast = vi.fn();
    const english = localizePaletteCommands(PALETTE_COMMANDS, "en");
    expect(localizePaletteCommands(PALETTE_COMMANDS, "ko")).toBe(PALETTE_COMMANDS);
    english.forEach((command, index) => {
      const source = PALETTE_COMMANDS[index]!;
      expect(`${command.title} ${command.subtitle} ${command.description} ${command.getState?.().label ?? ""}`, command.id).not.toMatch(hangul);
      expect(matchesCommandSearch(command.title, source.title, command.keywords, command.subtitle), command.id).toBe(true);
    });
    void english.find((command) => command.id === "cmd-clear-history")?.action({
      router: { push: vi.fn() }, closePalette: vi.fn(), showToast, playSfx: vi.fn(), currentPath: "/",
    });
    expect(showToast).toHaveBeenCalledWith("Recent searches cleared.", { tone: "info" });
    for (const tag of TRENDING_TAGS) expect(TRENDING_TAG_EN[tag.tag], tag.tag).toMatch(/^#[A-Z]/u);
    for (const node of STUDIO_FEATURE_NODES) expect(JSON.stringify(INTENT_EN[node.id]), node.id).toMatch(/^\{[^가-힣]+$/u);
    for (const handoff of STUDIO_PIPELINE_HANDOFF_ACTIONS) expect(HANDOFF_EN[handoff.id], handoff.id).toMatch(/^[A-Z][^가-힣]+$/u);
  });
});
