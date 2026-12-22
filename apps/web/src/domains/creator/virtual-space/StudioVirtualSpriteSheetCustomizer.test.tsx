// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioVirtualSpriteSheetCustomizer } from "./StudioVirtualSpriteSheetCustomizer";
import { spriteSheetConfigSchema } from "./studio-virtual-space-sprite-sheet";
import type { StudioVirtualAvatarProfile } from "./studio-virtual-space-model";

afterEach(() => cleanup());

const BASE_PROFILE: StudioVirtualAvatarProfile = {
  skin: "oklch(0.91 0.055 55)",
  hair: "oklch(0.31 0.055 25)",
  hairHighlight: "oklch(0.56 0.12 25)",
  outfit: "oklch(0.63 0.16 230)",
  accent: "oklch(0.76 0.15 65)",
  accessory: "glasses",
  hairStyle: "bob",
  outfitStyle: "hoodie",
  expression: "smile",
};

const SHEET = spriteSheetConfigSchema.parse({
  image: "preset:pixel-warrior",
  frameWidth: 96,
  frameHeight: 112,
  framesPerDirection: 10,
  directionCount: 8,
});

describe("StudioVirtualSpriteSheetCustomizer", () => {
  it("섹션·업로드 영역·프리셋 6종·크로마키/정렬·트레드밀 도구를 렌더링하고 원시 인라인 색상을 쓰지 않는다", () => {
    const mainSource = readFileSync(
      "apps/web/src/domains/creator/virtual-space/StudioVirtualSpriteSheetCustomizer.tsx",
      "utf8",
    );
    const sectionSource = readFileSync(
      "apps/web/src/domains/creator/virtual-space/StudioVirtualSpriteSheetLabSections.tsx",
      "utf8",
    );
    expect(mainSource).not.toMatch(/style=\{\{[^}]*#[0-9a-fA-F]{3,8}/u);
    expect(sectionSource).not.toMatch(/style=\{\{[^}]*#[0-9a-fA-F]{3,8}/u);

    render(<StudioVirtualSpriteSheetCustomizer profile={BASE_PROFILE} onSave={() => true} />);
    expect(screen.getByLabelText("스프라이트 시트")).toBeTruthy();
    expect(screen.getByLabelText("스프라이트 시트 PNG 선택")).toBeTruthy();
    const presetGroup = screen.getByRole("group", { name: "프리셋" });
    expect(presetGroup.querySelectorAll("button")).toHaveLength(6);
    expect(screen.getByRole("group", { name: "모션" }).querySelectorAll("button")).toHaveLength(14);
    expect(screen.getByRole("group", { name: "방향" }).querySelectorAll("button")).toHaveLength(8);
    expect(screen.getByTestId("sprite-lab-frame-scrubber")).toBeTruthy();
    expect(screen.getByTestId("sprite-lab-onion-skin-btn")).toBeTruthy();
    expect(screen.getByTestId("sprite-lab-remove-bg-btn")).toBeTruthy();
    expect(screen.getByTestId("sprite-lab-stabilize-frames-btn")).toBeTruthy();
    expect(screen.getByTestId("sprite-lab-treadmill-group").querySelectorAll("button")).toHaveLength(4);
    expect(screen.getByText("현재는 기본 캐릭터를 사용 중이에요.")).toBeTruthy();
  });

  it("재생/일시정지·프레임 스텝·키보드 화살표 이동·어니언 스킨·바닥 트레드밀 전환이 동작한다", () => {
    render(<StudioVirtualSpriteSheetCustomizer profile={BASE_PROFILE} onSave={() => true} />);
    const playToggle = screen.getByTestId("sprite-lab-play-toggle-btn");
    expect(playToggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(playToggle);
    expect(playToggle.getAttribute("aria-pressed")).toBe("true");

    const stepNext = screen.getByTestId("sprite-lab-step-next-btn");
    fireEvent.click(stepNext);
    const scrubber = screen.getByTestId("sprite-lab-frame-scrubber") as HTMLInputElement;
    expect(Number(scrubber.value)).toBeGreaterThanOrEqual(1);

    const toolbar = screen.getByRole("toolbar");
    fireEvent.keyDown(toolbar, { key: "ArrowRight" });
    expect(Number(scrubber.value)).toBeGreaterThanOrEqual(2);

    const onionBtn = screen.getByTestId("sprite-lab-onion-skin-btn");
    fireEvent.click(onionBtn);
    expect(onionBtn.getAttribute("aria-pressed")).toBe("true");

    const previewCanvas = screen.getByLabelText("스프라이트 애니메이션 미리보기");
    expect(previewCanvas.getAttribute("data-treadmill-surface")).toBe("atelier-wood");
    fireEvent.click(screen.getByTestId("sprite-lab-treadmill-plaza-tile"));
    expect(previewCanvas.getAttribute("data-treadmill-surface")).toBe("plaza-tile");
  });

  it("시트 적용하기를 누르면 유효한 설정을 onSave로 넘긴다", () => {
    const onSave = vi.fn((_profile: StudioVirtualAvatarProfile) => true);
    render(<StudioVirtualSpriteSheetCustomizer profile={BASE_PROFILE} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "시트 적용하기" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0]?.[0];
    expect(saved?.spriteSheet).toBeDefined();
    expect(() => spriteSheetConfigSchema.parse(saved?.spriteSheet)).not.toThrow();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("적용된 시트가 있으면 적용 중 문구와 되돌리기 버튼을 보여준다", () => {
    const onSave = vi.fn((_profile: StudioVirtualAvatarProfile) => true);
    render(<StudioVirtualSpriteSheetCustomizer profile={{ ...BASE_PROFILE, spriteSheet: SHEET }} onSave={onSave} />);
    expect(screen.getByText("적용 중: 커스텀 스프라이트 시트")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "되돌리기 (기본 캐릭터)" }));
    const saved = onSave.mock.calls[0]?.[0];
    expect(saved?.spriteSheet).toBeUndefined();
  });

  it("모션·방향 칩을 누르면 선택 상태가 바뀐다", () => {
    render(<StudioVirtualSpriteSheetCustomizer profile={BASE_PROFILE} onSave={() => true} />);
    const dance = screen.getByRole("button", { name: "춤" });
    fireEvent.click(dance);
    expect(dance.getAttribute("aria-pressed")).toBe("true");

    const left = screen.getByRole("button", { name: "왼쪽" });
    fireEvent.click(left);
    expect(left.getAttribute("aria-pressed")).toBe("true");
  });

  it("PNG/WebP가 아닌 파일을 올리면 오류를 보여준다", async () => {
    render(<StudioVirtualSpriteSheetCustomizer profile={BASE_PROFILE} onSave={() => true} />);
    const input = screen.getByLabelText("스프라이트 시트 PNG 선택") as HTMLInputElement;
    const file = new File(["not-a-png"], "avatar.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("PNG");
  });
});
