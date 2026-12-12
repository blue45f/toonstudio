// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CharacterSlotCard } from "./CharacterSlotCard";
import { PerformanceGalleryModel, performanceGalleryModel } from "./character-performance-gallery";
import { CHARACTER_PERFORMANCE_SHEETS } from "./character-performance-sheets";
import { listCharacterSlotEntries } from "./character-shaper-catalog";

import type { CharacterSlotEntry } from "./character-shaper-contract";

const capture = vi.hoisted(() => ({ url: null as string | null }));
vi.mock("../character-platform/thumbnail/character-runtime-thumbnail-store", () => ({
  useCharacterRuntimeThumbnail: () => capture.url,
}));

const requested: SheetImage[] = [];
class SheetImage {
  src = "";
  naturalWidth = 1280;
  naturalHeight = 1800;
  onload?: () => void;
  onerror?: () => void;

  constructor() {
    requested.push(this);
  }
}

beforeEach(() => { vi.stubGlobal("Image", SheetImage); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  capture.url = null;
  requested.length = 0;
});

function cards(stem: string | null, entries: readonly CharacterSlotEntry[], selected = false) {
  return (
    <PerformanceGalleryModel.Provider value={stem}>
      {entries.map(entry => (
        <CharacterSlotCard key={entry.id} entry={entry} selected={selected} tabIndex={0}
          availability={{ status: "available", reason: null, missing: [] }}
          onCommit={vi.fn()} onHover={vi.fn()} onFocus={vi.fn()} onKeyNavigate={vi.fn()} />
      ))}
    </PerformanceGalleryModel.Provider>
  );
}

const poses = listCharacterSlotEntries("pose");
const faces = listCharacterSlotEntries("expression");
const tile = "[data-character-performance-render]";
describe("작업실 기본 모델의 포즈·표정 미리보기", () => {
  it("촬영한 칸과 카탈로그가 일치하고 중복되지 않는다", () => {
    for (const kind of ["pose", "expression"] as const) {
      const { ids, columns, rows } = CHARACTER_PERFORMANCE_SHEETS[kind];
      expect(new Set<string>(ids).size).toBe(columns * rows);
      expect([...ids].sort()).toEqual(listCharacterSlotEntries(kind).map(entry => entry.id).sort());
    }
  });

  it("같은 이름의 사용자 파일이나 다른 모델에는 예시를 씌우지 않는다", () => {
    expect(performanceGalleryModel({ source: "sample", id: "ts-vrm-hero-v1-academy-male" })).toBe("hero-academy-male");
    expect(performanceGalleryModel({ source: "sample", id: "hero-academy-male" })).toBeNull();
    expect(performanceGalleryModel({ source: "memory", id: "sample-vrm" })).toBeNull();
    expect(performanceGalleryModel({ source: "sqlite-opfs", id: "shino" })).toBeNull();
    expect(performanceGalleryModel()).toBeNull();
    const { container, rerender } = render(cards(null, [poses[1]]));
    rerender(cards("sample-vrm", [{ ...poses[0], id: "pose:custom" }, listCharacterSlotEntries("hand-pose")[0]]));
    expect(requested).toHaveLength(0);
    expect(container.querySelector(tile)).toBeNull();
  });

  it("모든 포즈를 한 번에 읽고 재정렬해도 양 끝 카드가 정확하다", () => {
    const { container, rerender } = render(cards("sample-vrm", poses));
    expect(requested).toHaveLength(1);
    expect(requested[0].src).toMatch(/sample-vrm-pose\.webp$/u);
    expect(container.querySelector(tile)).toBeNull();
    act(() => requested[0].onload?.());
    expect(container.querySelectorAll(tile)).toHaveLength(72);
    rerender(cards("sample-vrm", [poses[71], poses[0]]));
    const both = container.querySelectorAll<HTMLElement>(tile);
    expect(both[0].style.backgroundPosition).toBe("100% 100%");
    expect(both[1].style.backgroundPosition).toBe("0% 0%");
    expect(both[1].style.backgroundSize).toBe("800% 900%");
    expect(requested).toHaveLength(1);
    capture.url = "blob:my-actor";
    rerender(cards("sample-vrm", [poses[0]], true));
    expect(container.querySelector("img")?.getAttribute("src")).toBe(capture.url);
    expect(container.querySelector(tile)).toBeNull();
  });

  it("모델을 바꾼 뒤 도착한 표정 사진은 버리고 현재 모델의 예시만 쓴다", () => {
    const { container, rerender } = render(cards("vita", faces));
    rerender(cards("shion", faces));
    expect(requested).toHaveLength(2);
    for (const image of requested) {
      image.naturalWidth = 1120;
      image.naturalHeight = 800;
    }
    act(() => requested[0].onload?.());
    expect(container.querySelector(tile)).toBeNull();
    act(() => requested[1].onload?.());
    const result = container.querySelectorAll<HTMLElement>(tile);
    expect(result).toHaveLength(28);
    expect(result[27].style.backgroundImage).toContain("shion-expression.webp");
    expect(result[27].style.backgroundSize).toBe("700% 400%");
    expect(container.querySelector('[data-character-slot-card-kind="example"]')?.textContent).toBe("기본 모델 예시");
  });

  it("이미지를 못 읽거나 격자가 다른 경우에는 도해를 남기고 다시 열 때 재시도한다", () => {
    const { container, rerender } = render(cards("shino", [poses[0]]));
    act(() => requested[0].onerror?.());
    expect(container.querySelector('[data-character-slot-card-kind="diagram"]')).toBeTruthy();
    rerender(cards(null, [poses[0]]));
    rerender(cards("shino", [poses[0]]));
    expect(requested).toHaveLength(2);
    requested[1].naturalWidth = 1200;
    act(() => requested[1].onload?.());
    expect(container.querySelector(tile)).toBeNull();
    expect(container.querySelector('[data-character-slot-card-kind="diagram"]')).toBeTruthy();
  });
});
