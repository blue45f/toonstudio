// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioVirtualSpaceCustomizationPanel } from "./StudioVirtualSpaceCustomizationPanel";
import {
  DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION,
  studioVirtualDecorationPreset,
  type StudioVirtualDecorationState,
} from "./studio-virtual-space-customization";
import { useState } from "react";
import { studioVirtualPlaceWorldManifest } from "./studio-virtual-space-place-world";

// 배치·테마 검증은 정상 빈 목록을 사용하고 HTTP 계약은 client 테스트가 소유한다.
vi.mock("./studio-virtual-custom-furniture-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-virtual-custom-furniture-client")>(),
  listStudioVirtualCustomFurniture: vi.fn(async () => []),
}));

afterEach(cleanup);

describe("StudioVirtualSpaceCustomizationPanel", () => {
  it("현재 테마의 가구 원본을 목록과 지도에 함께 반영하며 기존 배치를 유지한다", () => {
    const world = { ...studioVirtualPlaceWorldManifest("skyport", true), colliders: [], props: [], portals: [], npcs: [], interactions: [], interactionSlots: [] };
    const decorations: StudioVirtualDecorationState = { ...studioVirtualDecorationPreset("minimal"), layoutWidth: 960, layoutHeight: 640,
      placements: [{ id: "bench-a", type: "bench", x: 400, y: 320, rotation: 0, scale: 1 }] };
    const props = { nickname: "작가 이름", character: DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION, decorations, world,
      selfPoint: { x: 80, y: 100 }, onNickname: vi.fn(), onCharacter: vi.fn(), onDecorations: vi.fn() };
    const view = render(<StudioVirtualSpaceCustomizationPanel {...props} artStyle="neon" />);
    const assertTheme = (theme: string) => {
      const preview = screen.getByRole("button", { name: /분수/ }).querySelector(".studio-vspace-customization-decor-preview image");
      expect(preview?.getAttribute("href")).toContain(`experience-v8/furniture-${theme}.png`);
      const image = screen.getByRole("group", { name: "가구 배치 지도" }).querySelector("image");
      expect(image?.getAttribute("href")).toContain(`experience-v8/furniture-${theme}.png`);
      expect(image?.closest("svg")?.getAttribute("preserveAspectRatio")).toBe("none");
    };
    assertTheme("neon");
    fireEvent.change(screen.getByRole("combobox", { name: "편집할 가구" }), { target: { value: "bench-a" } });
    view.rerender(<StudioVirtualSpaceCustomizationPanel {...props} artStyle="ink" />);
    assertTheme("ink");
    expect(screen.getByText(/X 400 \/ Y 320 · 0°/)).toBeTruthy();
    expect(props.onDecorations).not.toHaveBeenCalled();
  });

  it("shows ImageGen-backed district and decor previews and updates the selected district", () => {
    const onDecorations = vi.fn();
    render(<StudioVirtualSpaceCustomizationPanel
      nickname="희준 작가"
      character={DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION}
      decorations={studioVirtualDecorationPreset("minimal")}
      selfPoint={{ x: 780, y: 700 }}
      onNickname={vi.fn()}
      onCharacter={vi.fn()}
      onDecorations={onDecorations}
    />);

    const district = screen.getByRole("button", { name: /리뷰 폭포/ });
    expect((district.querySelector(".studio-vspace-customization-district-preview") as HTMLElement).style.backgroundImage)
      .toContain("district-preview-sheet.webp");
    fireEvent.click(district);
    expect(onDecorations).toHaveBeenCalledWith(expect.objectContaining({ districtKey: "review-falls" }));

    const fountain = screen.getByRole("button", { name: /분수/ });
    expect(fountain.querySelector(".studio-vspace-customization-decor-preview image")?.getAttribute("href"))
      .toContain("experience-v8/furniture.png");
    fireEvent.click(fountain);
    expect(onDecorations).toHaveBeenLastCalledWith(expect.objectContaining({
      placements: [expect.objectContaining({ type: "fountain" })],
    }));
  });

  it("validates and commits a public nickname", () => {
    const onNickname = vi.fn();
    render(<StudioVirtualSpaceCustomizationPanel
      nickname="희준 작가"
      character={DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION}
      decorations={studioVirtualDecorationPreset("minimal")}
      selfPoint={{ x: 780, y: 700 }}
      onNickname={onNickname}
      onCharacter={vi.fn()}
      onDecorations={vi.fn()}
    />);

    fireEvent.change(screen.getByRole("textbox", { name: "공개 이름" }), { target: { value: "희준 스튜디오" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onNickname).toHaveBeenCalledWith("희준 스튜디오");
  });

  it("선택한 가구를 이동·회전하고 실행 취소·다시 실행한다", () => {
    const world = { ...studioVirtualPlaceWorldManifest("skyport", true), colliders: [], props: [], portals: [], npcs: [], interactions: [], interactionSlots: [] };
    function Harness() {
      const [decorations, setDecorations] = useState<StudioVirtualDecorationState>({ ...studioVirtualDecorationPreset("minimal"), layoutWidth: 960, layoutHeight: 640,
        placements: [{ id: "bench-a", type: "bench" as const, x: 400, y: 320, rotation: 0 as 0 | 90 | 180 | 270, scale: 1 }] });
      return <StudioVirtualSpaceCustomizationPanel nickname="작가 이름" character={DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION}
        decorations={decorations} selfPoint={{ x: 80, y: 100 }} world={world} onNickname={vi.fn()} onCharacter={vi.fn()}
        onDecorations={setDecorations} />;
    }
    render(<Harness />);
    fireEvent.change(screen.getByRole("combobox", { name: "편집할 가구" }), { target: { value: "bench-a" } });
    fireEvent.click(screen.getByRole("button", { name: "가구 오른쪽" }));
    expect(screen.getByText(/X 416 \/ Y 320/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "가구 90도 회전" }));
    expect(screen.getByText(/X 416 \/ Y 320 · 90°/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "배치 실행 취소" }));
    expect(screen.getByText(/X 416 \/ Y 320 · 0°/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "배치 다시 실행" }));
    expect(screen.getByText(/X 416 \/ Y 320 · 90°/)).toBeTruthy();
  });

  it("가구의 이전 위치로 걸어간 뒤 실행 취소해도 플레이어를 가두지 않는다", () => {
    const world = { ...studioVirtualPlaceWorldManifest("skyport", true), colliders: [], props: [], portals: [], npcs: [], interactions: [], interactionSlots: [] };
    const decorations: StudioVirtualDecorationState = { ...studioVirtualDecorationPreset("minimal"), layoutWidth: 960, layoutHeight: 640,
      placements: [{ id: "bench-a", type: "bench", x: 400, y: 320, rotation: 0, scale: 1 }] };
    const onDecorations = vi.fn();
    const props = { nickname: "작가 이름", character: DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION, decorations, world,
      selfPoint: { x: 80, y: 100 }, onNickname: vi.fn(), onCharacter: vi.fn(), onDecorations };
    const view = render(<StudioVirtualSpaceCustomizationPanel {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "편집할 가구" }), { target: { value: "bench-a" } });
    fireEvent.click(screen.getByRole("button", { name: "가구 오른쪽" }));
    const moved: StudioVirtualDecorationState = onDecorations.mock.calls[0]?.[0];
    expect(moved).toBeDefined();
    onDecorations.mockClear();
    view.rerender(<StudioVirtualSpaceCustomizationPanel {...props} decorations={moved} selfPoint={{ x: 381, y: 310 }} />);
    fireEvent.click(screen.getByRole("button", { name: "배치 실행 취소" }));
    expect(onDecorations).not.toHaveBeenCalled();
    expect(screen.getByText(/현재 위치/u, { selector: '[role="status"]' }).textContent).toContain("현재 위치");
    view.rerender(<StudioVirtualSpaceCustomizationPanel {...props} decorations={moved} />);
    fireEvent.click(screen.getByRole("button", { name: "배치 실행 취소" }));
    expect(onDecorations).toHaveBeenCalledWith(expect.objectContaining({ placements: [expect.objectContaining({ x: 400 })] }));
  });

  it("같은 월드 ID의 구조가 바뀌면 이전 배치 기록을 폐기한다", () => {
    const world = { ...studioVirtualPlaceWorldManifest("skyport", true), colliders: [], props: [], portals: [], npcs: [], interactions: [], interactionSlots: [] };
    const decorations: StudioVirtualDecorationState = { ...studioVirtualDecorationPreset("minimal"), layoutWidth: 960, layoutHeight: 640,
      placements: [{ id: "bench-a", type: "bench", x: 400, y: 320, rotation: 0, scale: 1 }] };
    const onDecorations = vi.fn();
    const props = { nickname: "작가 이름", character: DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION, decorations, world,
      selfPoint: { x: 80, y: 100 }, onNickname: vi.fn(), onCharacter: vi.fn(), onDecorations };
    const view = render(<StudioVirtualSpaceCustomizationPanel {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "편집할 가구" }), { target: { value: "bench-a" } });
    fireEvent.click(screen.getByRole("button", { name: "가구 오른쪽" }));
    const moved: StudioVirtualDecorationState = onDecorations.mock.calls[0]?.[0];
    onDecorations.mockClear();
    view.rerender(<StudioVirtualSpaceCustomizationPanel {...props} decorations={moved} world={{ ...world, colliders: [{ x: 360, y: 300, width: 40, height: 30 }] }} />);
    expect(screen.getByRole("button", { name: "배치 실행 취소" }).hasAttribute("disabled")).toBe(true);
    expect(onDecorations).not.toHaveBeenCalled();
  });

  it("오피스 직군 원클릭 코디 프리셋과 작업 중 스트레칭 즉시 실행 버튼을 지원한다", () => {
    const onCharacter = vi.fn();
    const onTriggerEmote = vi.fn();
    render(<StudioVirtualSpaceCustomizationPanel
      nickname="희준 작가"
      character={DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION}
      decorations={studioVirtualDecorationPreset("minimal")}
      selfPoint={{ x: 780, y: 700 }}
      onNickname={vi.fn()}
      onCharacter={onCharacter}
      onDecorations={vi.fn()}
      onTriggerEmote={onTriggerEmote}
    />);

    fireEvent.click(screen.getByRole("button", { name: /오피스 웰니스 · 리프레시/u }));
    expect(onCharacter).toHaveBeenCalledWith(expect.objectContaining({
      accessoryKey: "sprout",
      auraKey: "lotus",
      trailKey: "leaf",
      nameplateKey: "sky",
    }));

    fireEvent.click(screen.getByRole("button", { name: /목·어깨 풀기/u }));
    expect(onTriggerEmote).toHaveBeenCalledWith("neck-stretch");

    fireEvent.click(screen.getByRole("button", { name: /아침 체조/u }));
    expect(onTriggerEmote).toHaveBeenCalledWith("calisthenics");
    expect(screen.queryByRole("button", { name: /아이돌 군무/u })).toBeNull();
  });

  it("다중 가구를 한 번에 이동·회전한 뒤 배경 밀도를 바꿔도 실행 취소·다시 실행 이력이 보존되고 1작업 1이력 단위로 복원된다", () => {
    const world = { ...studioVirtualPlaceWorldManifest("skyport", true), colliders: [], props: [], portals: [], npcs: [], interactions: [], interactionSlots: [] };
    const ax = Math.round(((world.width * 400) / 960) / 16) * 16;
    const ay = Math.round(((world.height * 320) / 640) / 16) * 16;
    const selfPt = {
      x: Math.round((world.width * 80) / 960),
      y: Math.round((world.height * 100) / 640),
    };
    function Harness() {
      const [decorations, setDecorations] = useState<StudioVirtualDecorationState>({
        ...studioVirtualDecorationPreset("minimal"),
        layoutWidth: world.width,
        layoutHeight: world.height,
        placements: [
          { id: "bench-a", type: "bench", x: ax, y: ay, rotation: 0, scale: 1 },
          { id: "lamp-b", type: "lamp", x: ax + 80, y: ay + 32, rotation: 90, scale: 1 },
        ],
      });
      return (
        <StudioVirtualSpaceCustomizationPanel
          nickname="작가 이름"
          character={DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION}
          decorations={decorations}
          selfPoint={selfPt}
          world={world}
          onNickname={vi.fn()}
          onCharacter={vi.fn()}
          onDecorations={setDecorations}
        />
      );
    }
    render(<Harness />);

    fireEvent.click(screen.getByRole("button", { name: "1번 벤치 선택" }));
    fireEvent.click(screen.getByRole("button", { name: "2번 조명 선택" }), { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "가구 오른쪽" }));
    fireEvent.click(screen.getByRole("button", { name: "가구 90도 회전" }));

    // 배경 밀도나 배경 장소를 변경해도 기존 배치 취소/재실행 스택이 날아가지 않는다.
    fireEvent.click(screen.getByRole("button", { name: "데코레이션" }));
    const undoBtn = screen.getByRole("button", { name: "배치 실행 취소" });
    const redoBtn = screen.getByRole("button", { name: "배치 다시 실행" });
    expect(undoBtn.hasAttribute("disabled")).toBe(false);

    // 1회 실행 취소: 90° 묶음 회전만 되돌아가고 이동 후 좌표 (ax + 16, ay · 0°)로 복귀
    fireEvent.click(undoBtn);
    expect(screen.getByText(new RegExp(`기준\\(벤치\\) X ${ax + 16} / Y ${ay} · 0°`))).toBeTruthy();

    // 2회 실행 취소: 묶음 이동도 되돌아가 초기 좌표 (ax, ay · 0°)로 복귀하고, 더 이상 취소할 이력이 없다
    fireEvent.click(undoBtn);
    expect(screen.getByText(new RegExp(`기준\\(벤치\\) X ${ax} / Y ${ay} · 0°`))).toBeTruthy();
    expect(undoBtn.hasAttribute("disabled")).toBe(true);

    // 다시 실행 2회: 이동 -> 회전 순서로 1단계씩 정확히 복원
    fireEvent.click(redoBtn);
    expect(screen.getByText(new RegExp(`기준\\(벤치\\) X ${ax + 16} / Y ${ay} · 0°`))).toBeTruthy();
    fireEvent.click(redoBtn);
    expect(screen.getByText(new RegExp(`기준\\(벤치\\) X ${ax + 16} / Y ${ay} · 90°`))).toBeTruthy();
    expect(redoBtn.hasAttribute("disabled")).toBe(true);
  });

  it("office2d 스테이지에서는 3D 배경 장소·배경 밀도·미렌더 오라/잔상·상태 가구·타일 이펙트를 숨기고 영문 키커 없이 닉네임·소품·이름표·접이식 가구 배치를 유지한다", () => {
    const world = { ...studioVirtualPlaceWorldManifest("skyport", true), colliders: [], props: [], portals: [], npcs: [], interactions: [], interactionSlots: [] };
    const onCharacter = vi.fn();
    const onDecorations = vi.fn();
    render(
      <StudioVirtualSpaceCustomizationPanel
        stageKind="office2d"
        world={world}
        nickname="희준 작가"
        character={DEFAULT_STUDIO_VIRTUAL_CHARACTER_CUSTOMIZATION}
        decorations={studioVirtualDecorationPreset("minimal")}
        selfPoint={{ x: 400, y: 320 }}
        placedFixtureRequests={[]}
        onPlacedFixtureRequests={vi.fn()}
        tileEffects={[]}
        onTileEffectsChange={vi.fn()}
        onNickname={vi.fn()}
        onCharacter={onCharacter}
        onDecorations={onDecorations}
      />,
    );

    expect(screen.queryByText("WORKSTYLE & SPACE")).toBeNull();
    expect(screen.queryByText("배경 장소")).toBeNull();
    expect(screen.queryByText("배경 밀도")).toBeNull();
    expect(screen.queryByText("오라·이동 이펙트")).toBeNull();
    expect(screen.queryByText("타일 이펙트")).toBeNull();
    expect(screen.queryByText("상태 가구 배치")).toBeNull();
    expect(screen.queryByRole("button", { name: /리뷰 폭포/u })).toBeNull();
    expect(screen.queryByRole("button", { name: "데코레이션" })).toBeNull();
    expect(screen.queryByRole("button", { name: "스타라이트" })).toBeNull();
    expect(screen.getByTestId("space-custom-furniture-disclosure").tagName).toBe("DETAILS");
    expect(screen.getByTestId("space-custom-placement-disclosure").tagName).toBe("DETAILS");

    expect(screen.getByRole("textbox", { name: "공개 이름" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "아틀리에 커피잔" }));
    expect(onCharacter).toHaveBeenCalledWith(expect.objectContaining({ accessoryKey: "coffee-cup" }));
    fireEvent.click(screen.getByRole("button", { name: "로즈" }));
    expect(onCharacter).toHaveBeenLastCalledWith(expect.objectContaining({ nameplateKey: "rose" }));
    fireEvent.click(screen.getByRole("button", { name: /분수/u }));
    expect(onDecorations).toHaveBeenCalledWith(expect.objectContaining({
      placements: [expect.objectContaining({ type: "fountain" })],
    }));
  });
});

