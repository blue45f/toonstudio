// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CharacterSlotCard } from "./CharacterSlotCard";
import { findCharacterSlotEntry } from "./character-shaper-catalog";

vi.mock("./character-shaper-preview", () => ({
  CharacterSlotPreview: ({ title }: { readonly title?: string }) => <svg role="img" aria-label={title} data-testid="diagram" />,
}));
const thumbnails = vi.hoisted(() => ({
  runtime: null as string | null,
  face: { url: null as string | null, fallbackReason: null as string | null },
}));
vi.mock("../character-platform/thumbnail/character-runtime-thumbnail-store", () => ({ useCharacterRuntimeThumbnail: () => thumbnails.runtime }));
vi.mock("./character-face-thumbnail-source", () => ({ useCharacterFaceThumbnail: () => thumbnails.face }));

afterEach(() => {
  cleanup();
  thumbnails.runtime = null;
  thumbnails.face = { url: null, fallbackReason: null };
});

const EYES = findCharacterSlotEntry("eyes:cat")!;

function card(selected: boolean) {
  return <CharacterSlotCard entry={EYES} selected={selected} tabIndex={0}
    availability={{ status: "available", reason: null, missing: [] }}
    onCommit={vi.fn()} onHover={vi.fn()} onFocus={vi.fn()} onKeyNavigate={vi.fn()} />;
}

describe("얼굴 파츠 카드의 실제 렌더 표시(G11)", () => {
  it("렌더가 오면 도해 대신 이미지를 쓰고 「얼굴 렌더 · 실제 3D」로 표시하며, 카드 이름 · 선택 낭독은 그대로다", () => {
    const { rerender } = render(card(false));
    const button = screen.getByRole("button");
    const nameBefore = button.textContent;
    expect(screen.getByTestId("diagram")).toBeTruthy();
    expect(button.querySelector("[data-character-slot-card-kind]")?.getAttribute("data-character-slot-card-kind")).toBe("diagram");

    thumbnails.face = { url: "blob:face-eyes-cat", fallbackReason: null };
    rerender(card(false));
    const image = screen.getByRole("img", { name: EYES.label });
    expect(image.getAttribute("src")).toBe("blob:face-eyes-cat");
    expect(image.getAttribute("data-character-face-render")).toBe("true");
    expect(screen.queryByTestId("diagram")).toBeNull();
    const kind = button.querySelector("[data-character-slot-card-kind]")!;
    expect(kind.getAttribute("data-character-slot-card-kind")).toBe("face-render");
    expect(kind.textContent).toBe("얼굴 렌더 · 실제 3D");
    expect(kind.getAttribute("title")).toMatch(/이 카드만 바꿔 적용해/u);
    // 렌더 상태는 배지 글자만 바꾼다(카드 이름 · 설명 · 눌림 상태는 그대로).
    expect(button.textContent?.replace("얼굴 렌더 · 실제 3D", "모양 도해")).toBe(nameBefore);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.getAttribute("aria-busy")).toBeNull();
  });

  it("선택된 얼굴 카드는 전신 합성 캡처보다 머리 렌더를 우선하고, 렌더가 없으면 캡처를 쓴다", () => {
    thumbnails.runtime = "blob:runtime-composite";
    const { rerender } = render(card(true));
    expect(screen.getByRole("button").getAttribute("data-character-slot-card-runtime-thumbnail")).toBe("true");
    thumbnails.face = { url: "blob:face-eyes-cat", fallbackReason: null };
    rerender(card(true));
    const button = screen.getByRole("button");
    expect(button.getAttribute("data-character-slot-card-runtime-thumbnail")).toBeNull();
    expect(button.querySelector("img")?.getAttribute("src")).toBe("blob:face-eyes-cat");
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });

  it("렌더하지 않는 이유가 있으면 도해 배지 설명에 덧붙인다", () => {
    thumbnails.face = { url: null, fallbackReason: "소품 귀는 3D 화면에서 소품으로 붙어서 카드에서는 도해로 보여 줘요." };
    render(card(false));
    const kind = screen.getByRole("button").querySelector("[data-character-slot-card-kind]")!;
    expect(kind.getAttribute("data-character-slot-card-kind")).toBe("diagram");
    expect(kind.getAttribute("title")).toMatch(/소품 귀는/u);
  });
});
