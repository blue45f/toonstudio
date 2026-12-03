import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const lobbyCss = readFileSync(new URL("./space-lobby.css", import.meta.url), "utf8");
const spaceCss = readFileSync(new URL("../studio-virtual-space.css", import.meta.url), "utf8");
const lobbySource = readFileSync(new URL("../StudioVirtualSpaceEntryLobby.tsx", import.meta.url), "utf8");

describe("입장 로비 구조 계약", () => {
  it("두 면 비율을 유지하고, 배경 그림·빛 번짐·유리 효과 없이 평평한 면으로 그린다", () => {
    expect(lobbyCss).toContain("grid-template-columns: minmax(260px, 400px) minmax(330px, 520px)");
    // 로비 배경에 월드 그림을 깔던 장면 레이어와 강조색 원형 번짐을 걷었다(생성형 그림 없이 글과 단추로).
    expect(lobbyCss).not.toContain(".space-lobby__scene");
    expect(lobbyCss).not.toContain("radial-gradient");
    expect(lobbyCss).not.toMatch(/backdrop-filter:\s*blur/u);
    expect(lobbyCss).not.toContain("space-lobby__kicker");
    // 입력 없이 반복하는 움직임(캐릭터 둥실 반복)도 두지 않는다.
    expect(lobbyCss).not.toContain("infinite");
    expect(lobbySource).not.toMatch(/<img\b/u);
  });

  it("입력 카드는 뷰포트 높이 안에서 내부 스크롤로 완결되고 입장 버튼이 sticky로 남는다", () => {
    expect(lobbyCss).toContain("max-height: calc(100dvh - var(--space-lobby-pad) * 2 - var(--service-status-overlay-clearance, 0px))");
    expect(lobbyCss).toContain("overflow-y: auto");
    expect(lobbyCss).toMatch(/\.space-lobby__actions \{\s*position: sticky;/u);
  });

  it("피커 격자는 두 행이 온전히 보이는 높이와 링이 잘리지 않는 여백을 가진다", () => {
    expect(lobbyCss).toContain(".space-lobby__picker { flex: 0 0 auto; }");
    expect(lobbyCss).toContain("max-height: 300px");
    expect(lobbyCss).toContain("scroll-snap-type: y proximity");
    expect(lobbyCss).toContain("padding: 6px");
  });

  it("피커 셀은 스프라이트가 작게 뭉개지지 않는 크기를 유지한다", () => {
    expect(spaceCss).toContain("grid-template-columns:repeat(auto-fill,minmax(104px,1fr))");
    expect(spaceCss).toContain("min-height:168px");
    expect(spaceCss).toContain("aspect-ratio:3/4");
    expect(spaceCss).toContain("height:100px");
  });
});
