// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { writeStudioVirtualAvatarProfile } from "../studio-virtual-space-avatar-store";
import { studioVirtualAvatarProfile } from "../studio-virtual-space-model";
import {
  STUDIO_SPRITE_SHEET_PRESETS,
  studioSpriteSheetPresetConfig,
} from "../studio-virtual-space-sprite-sheet";
import { Office2dAvatarPreview } from "./Office2dAvatarPreview";
import { resolveOffice2dPeerAppearance } from "./office2d-avatar-appearance";
import { Office2dSpatialContextMenu } from "./Office2dSpatialContextMenu";
import {
  buildOffice2dSpatialMenuActions,
  clampOffice2dSpatialMenuPosition,
  OFFICE2D_SPATIAL_MENU_ESTIMATED_HEIGHT,
  OFFICE2D_SPATIAL_MENU_WIDTH,
  type Office2dSpatialMenuSnapshot,
} from "./office2d-spatial-context-menu-model";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const FLOOR_SNAPSHOT: Office2dSpatialMenuSnapshot = {
  screenX: 420,
  screenY: 310,
  containerWidth: 1440,
  containerHeight: 900,
  world: { x: 640, y: 520 },
  target: {
    kind: "floor",
    id: "floor",
    x: 640,
    y: 520,
    labelKo: "작화실 바닥",
    labelEn: "Ink Bay Floor",
  },
  claimedSeatId: "hq-ink-desk-a-1-seat",
  canKickPropImmediately: false,
};

describe("Office2dSpatialContextMenu & Wave 2 HUD/Peer Parity", () => {
  it("데스크톱(1440×900)과 모바일(390×844) 우하단 줌 컨트롤(- 100% +)·하단 도크 영역을 피해 커서 좌상단으로 플립한다", () => {
    const mobileEdge = clampOffice2dSpatialMenuPosition(385, 830, 390, 844);
    expect(mobileEdge.left).toBeGreaterThanOrEqual(16);
    expect(mobileEdge.left + OFFICE2D_SPATIAL_MENU_WIDTH).toBeLessThanOrEqual(390 - 16);
    expect(mobileEdge.top).toBeGreaterThanOrEqual(64);
    expect(mobileEdge.top + OFFICE2D_SPATIAL_MENU_ESTIMATED_HEIGHT).toBeLessThanOrEqual(844 - 156);

    const desktopNormal = clampOffice2dSpatialMenuPosition(200, 180, 1440, 900);
    expect(desktopNormal).toEqual({ left: 210, top: 190 });

    // 우하단 줌 알약 근처(1320, 780) 우클릭 시 커서 왼쪽·위쪽으로 플립하고 하단 156px HUD 안전 여백을 지킨다.
    const bottomRightZoom = clampOffice2dSpatialMenuPosition(1320, 780, 1440, 900);
    expect(bottomRightZoom.left).toBe(1320 - OFFICE2D_SPATIAL_MENU_WIDTH - 10);
    expect(bottomRightZoom.top + OFFICE2D_SPATIAL_MENU_ESTIMATED_HEIGHT).toBeLessThanOrEqual(900 - 156);
    expect(bottomRightZoom.top).toBeGreaterThanOrEqual(64);
  });

  it("stage stacking context(.space-hud__stage) 안에서 마운트돼도 .space-hud 루트로 포털 렌더링해 HUD 오버레이 위로 올린다", () => {
    const hud = document.createElement("div");
    hud.className = "space-hud";
    const stage = document.createElement("div");
    stage.className = "space-hud__stage";
    hud.appendChild(stage);
    document.body.appendChild(hud);

    try {
      render(
        <Office2dSpatialContextMenu
          snapshot={FLOOR_SNAPSHOT}
          onAction={vi.fn()}
          onQuickEmote={vi.fn()}
          onClose={vi.fn()}
        />,
        { container: stage },
      );

      const dialog = screen.getByTestId("office2d-spatial-context-menu");
      expect(stage.contains(dialog)).toBe(false);
      expect(dialog.parentElement).toBe(hud);
    } finally {
      hud.remove();
    }
  });

  it("대상 종류(바닥·좌석·동료·워크스테이션·소품)별로 정확한 공간 액션 목록을 구성한다", () => {
    expect(buildOffice2dSpatialMenuActions(FLOOR_SNAPSHOT).map((a) => a.id)).toEqual([
      "floor-walk",
      "floor-sprint",
      "camera-home",
    ]);

    const seatActions = buildOffice2dSpatialMenuActions({
      ...FLOOR_SNAPSHOT,
      target: {
        kind: "seat",
        id: "seat-2",
        x: 300,
        y: 400,
        radiusX: 18,
        radiusY: 9,
        liftY: 28,
        labelKo: "선화 데스크 2",
        labelEn: "Ink Desk 2",
        actionKo: "착석",
        actionEn: "Sit",
      },
    });
    expect(seatActions.map((a) => a.id)).toEqual(["seat-sit", "seat-claim"]);

    const peerActions = buildOffice2dSpatialMenuActions({
      ...FLOOR_SNAPSHOT,
      target: {
        kind: "peer",
        id: "peer-9",
        x: 500,
        y: 500,
        radiusX: 20,
        radiusY: 8,
        liftY: 64,
        labelKo: "수아 PD",
        labelEn: "Sua PD",
        actionKo: "프로필",
        actionEn: "Profile",
      },
    });
    expect(peerActions.map((a) => a.id)).toEqual(["peer-profile", "peer-approach", "peer-wave"]);
  });

  it("빠른 감정 표현 6종·공간 액션 클릭·화살표 키 포커스 이동·Escape 닫기가 정상 동작한다", () => {
    const onAction = vi.fn();
    const onQuickEmote = vi.fn();
    const onClose = vi.fn();

    render(
      <Office2dSpatialContextMenu
        snapshot={FLOOR_SNAPSHOT}
        onAction={onAction}
        onQuickEmote={onQuickEmote}
        onClose={onClose}
      />,
    );

    const dialog = screen.getByTestId("office2d-spatial-context-menu");
    expect(dialog.getAttribute("data-spatial-target-kind")).toBe("floor");
    expect(screen.getByText("작화실 바닥")).toBeTruthy();

    const walkBtn = screen.getByTestId("office2d-spatial-action-floor-walk");
    const sprintBtn = screen.getByTestId("office2d-spatial-action-floor-sprint");
    expect(document.activeElement).toBe(walkBtn);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(document.activeElement).toBe(sprintBtn);

    fireEvent.click(sprintBtn);
    expect(onAction).toHaveBeenCalledWith("floor-sprint", FLOOR_SNAPSHOT);

    fireEvent.click(screen.getByTestId("office2d-spatial-emote-sparkles"));
    expect(onQuickEmote).toHaveBeenCalledWith("sparkles");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("커스텀 스프라이트 시트 저장 시 HUD 아바타 프리뷰가 즉시 커스텀 시트 정지 프레임으로 전환된다", () => {
    const { container } = render(<Office2dAvatarPreview avatarIndex={0} identity="local" self />);
    expect(container.querySelector("[data-testid='office2d-custom-sprite-avatar-preview']")).toBeNull();

    const base = studioVirtualAvatarProfile("local");
    const presetSheet = studioSpriteSheetPresetConfig(STUDIO_SPRITE_SHEET_PRESETS[0]!);
    act(() => {
      writeStudioVirtualAvatarProfile({ ...base, spriteSheet: presetSheet });
    });

    const customSvg = screen.getByTestId("office2d-custom-sprite-avatar-preview");
    expect(customSvg.getAttribute("data-custom-sprite-sheet")).toBe("true");
  });

  it("원격 동료 외형 매핑이 로컬 프로필을 오염시키지 않고 액세서리와 이름표 색상을 정확히 분리한다", () => {
    const defaultLook = resolveOffice2dPeerAppearance(
      { accessoryKey: "none", nameplateKey: "violet" },
      "#14b8a6",
    );
    expect(defaultLook).toEqual({ accessory: "none", accent: "#14b8a6" });

    const customPeerLook = resolveOffice2dPeerAppearance(
      { accessoryKey: "crown", nameplateKey: "gold" },
      "#14b8a6",
    );
    expect(customPeerLook).toEqual({ accessory: "crown", accent: "#eab308" });
  });
});
