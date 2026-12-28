// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExpressionActor } from "./character-expression-actor";
import { CharacterHairPreviewView } from "./character-hair-thumbnail-source";
import { CHARACTER_HAIR_SHEETS, characterHairView } from "./character-hair-sheets";
import { CharacterSlotCard } from "./CharacterSlotCard";
import { CharacterPresetSample } from "./CharacterPerformanceTile";
import { PerformanceGalleryModel, performanceGalleryModel } from "./character-performance-gallery";
import { CHARACTER_PERFORMANCE_SHEETS, characterPerformanceStem, PERFORMANCE_GALLERY_MODELS, PERFORMANCE_SHEETS_REVISION } from "./character-performance-sheets";
import { CHARACTER_POSE_STAND_INS } from "./character-pose-stand-ins";
import { listCharacterSlotEntries } from "./character-sculpt-catalog";

import type { CharacterHandSide, CharacterSlotEntry } from "./character-sculpt-contract";

const capture = vi.hoisted(() => ({ url: null as string | null }));
vi.mock("../thumbnail/character-runtime-thumbnail-store", () => ({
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

function cards(stem: string | null, entries: readonly CharacterSlotEntry[], selected = false, handSide?: CharacterHandSide) {
  return (
    <PerformanceGalleryModel.Provider value={stem}>
      {entries.map(entry => (
        <CharacterSlotCard key={entry.id} entry={entry} handSide={handSide} selected={selected} tabIndex={0}
          availability={{ status: "available", reason: null, missing: [] }}
          onCommit={vi.fn()} onHover={vi.fn()} onFocus={vi.fn()} onKeyNavigate={vi.fn()} />
      ))}
    </PerformanceGalleryModel.Provider>
  );
}

const poses = listCharacterSlotEntries("pose");
const faces = listCharacterSlotEntries("expression");
const tile = "[data-character-performance-render]";
describe("작업실 기본 모델의 포즈·표정·손 미리보기", () => {
  it("촬영한 칸과 카탈로그가 일치하고 중복되지 않는다", () => {
    for (const kind of ["pose", "expression", "hand-left", "hand-right"] as const) {
      const slot = kind === "hand-left" || kind === "hand-right" ? "hand-pose" : kind;
      const { ids, columns, rows } = CHARACTER_PERFORMANCE_SHEETS[kind];
      expect(new Set<string>(ids).size).toBe(columns * rows);
      expect([...ids].sort()).toEqual(listCharacterSlotEntries(slot).map(entry => entry.id).sort());
    }
  });

  it("루미 대체 목록은 촬영한 다른 모델의 전신 포즈만 가리킨다", () => {
    const models = PERFORMANCE_GALLERY_MODELS.map(characterPerformanceStem);
    const ids = new Set<string>(CHARACTER_PERFORMANCE_SHEETS.pose.ids);
    for (const [stem, examples] of Object.entries(CHARACTER_POSE_STAND_INS)) {
      expect(models).toContain(stem);
      expect(stem).not.toBe("sample-vrm");
      expect(new Set(examples).size).toBe(examples.length);
      expect(examples.every(id => ids.has(id))).toBe(true);
    }
  });

  it("사진이 준비된 대체 칸에만 루미와 적용 대상을 안내하고 선택한 인물 사진이 오면 안내를 지운다", () => {
    const meditation = poses.find(entry => entry.id === "pose:xp_meditate");
    const chair = poses.find(entry => entry.id === "pose:xp_chair_sit");
    if (!meditation || !chair) throw new Error("명상과 의자 앉기 카드가 필요합니다.");
    const { container, rerender } = render(cards("shion", [meditation, chair]));
    const example = '[data-character-slot-card-kind="stand-in"]';
    expect(container.querySelector(example)).toBeNull();
    expect(requested.map(image => image.src)).toEqual([
      `/assets/3d/characters/thumbnails/performance/shion-pose.webp?v=${PERFORMANCE_SHEETS_REVISION}`,
    ]);
    act(() => requested[0].onload?.());
    const caption = container.querySelector(example);
    const button = caption?.closest("button");
    expect(caption?.textContent).toBe("루미 예시");
    expect(button?.dataset.characterSlotCard).toBe(meditation.id);
    expect(button?.textContent).toContain("선택한 인물에 적용");
    expect(button?.textContent).not.toContain("기본 모델 예시");
    const detail = document.getElementById(button?.getAttribute("aria-describedby") ?? "");
    expect(detail?.textContent).toContain("포즈는 선택한 인물에게 적용돼요.");
    expect(container.querySelector('[data-character-slot-card-kind="example"]')?.closest("button")?.dataset.characterSlotCard).toBe(chair.id);
    rerender(cards("shion", [meditation], true));
    expect(container.querySelector(example)).toBeTruthy();
    capture.url = "blob:selected-actor";
    rerender(cards("shion", [meditation], true));
    expect(container.querySelector("img")?.getAttribute("src")).toBe(capture.url);
    expect(container.querySelector(example)).toBeNull();
    expect(container.textContent).not.toContain("루미");
    expect(container.querySelector("button")?.getAttribute("title")).not.toContain("루미");
    expect(container.querySelector("button")?.hasAttribute("aria-describedby")).toBe(false);
    expect(requested).toHaveLength(1);

    rerender(cards("fumi", [meditation]));
    act(() => requested[1].onload?.());
    expect(container.querySelector(example)).toBeNull();
    expect(container.querySelector('[data-character-slot-card-kind="example"]')).toBeTruthy();
  });

  it("추천과 상세 보기에서도 사진 바깥에 루미를 표시하고 같은 시트를 공유한다", () => {
    const seated = poses.find(entry => entry.id === "pose:xp_sad_sit");
    if (!seated) throw new Error("앉은 자세 카드가 필요합니다.");
    const { container } = render(<PerformanceGalleryModel.Provider value="kage">
      {[36, 64].map(size => <CharacterPresetSample key={size} entry={seated} size={size} selected={false} />)}
    </PerformanceGalleryModel.Provider>);
    expect(requested).toHaveLength(1);
    act(() => requested[0].onload?.());
    expect(container.querySelectorAll(tile)).toHaveLength(2);
    for (const image of container.querySelectorAll(tile)) {
      expect(image.getAttribute("aria-label")).toContain("루미");
      expect(image.textContent).toBe("");
    }
    expect(container.textContent).toBe("루미 예시루미 예시");
  });

  it("같은 이름의 사용자 파일이나 다른 모델에는 예시를 씌우지 않는다", () => {
    expect(performanceGalleryModel({ source: "sample", id: "ts-vrm-hero-v1-academy-male" })).toBe("hero-academy-male");
    expect(performanceGalleryModel({ source: "sample", id: "hero-academy-male" })).toBeNull();
    expect(performanceGalleryModel({ source: "memory", id: "sample-vrm" })).toBeNull();
    expect(performanceGalleryModel({ source: "sqlite-opfs", id: "shino" })).toBeNull();
    expect(performanceGalleryModel()).toBeNull();
    const { container, rerender } = render(cards(null, [poses[1]]));
    rerender(cards("sample-vrm", [
      { ...poses[0], id: "pose:custom" }, { ...listCharacterSlotEntries("hand-pose")[0], id: "hand-pose:custom" },
    ]));
    expect(requested).toHaveLength(0);
    expect(container.querySelector(tile)).toBeNull();
  });

  it("손을 바꿨을 때 늦게 도착한 반대쪽 사진과 현재 전신 사진이 끼어들지 않는다", () => {
    const hands = listCharacterSlotEntries("hand-pose");
    capture.url = "blob:whole-body";
    const { container, rerender } = render(cards("shion", hands, true, "left"));
    expect(requested).toHaveLength(1);
    expect(requested[0].src).toContain("shion-hand-left.webp");
    rerender(cards("shion", hands, true, "right"));
    expect(requested).toHaveLength(2);
    expect(requested[1].src).toContain("shion-hand-right.webp");
    for (const image of requested) {
      image.naturalWidth = 640;
      image.naturalHeight = 800;
    }
    act(() => requested[0].onload?.());
    expect(container.querySelector(tile)).toBeNull();
    expect(container.querySelector('img[src="blob:whole-body"]')).toBeNull();
    act(() => requested[1].onload?.());
    const tiles = container.querySelectorAll<HTMLElement>(tile);
    expect(tiles).toHaveLength(16);
    expect(tiles[2].style.backgroundImage).toContain("shion-hand-right.webp");
    expect(tiles[15].style.backgroundPosition).toBe("100% 100%");
    rerender(cards("shion", [hands[2]], true, "both"));
    expect(container.querySelector<HTMLElement>(tile)?.style.backgroundImage).toContain("shion-hand-left.webp");
    expect(requested).toHaveLength(2);
  });

  it("사용자 모델에는 예시를 입히지 않고 적용할 손 방향을 도해에 반영한다", () => {
    const palm = [listCharacterSlotEntries("hand-pose")[1]];
    const { container, rerender } = render(cards(null, palm, true, "left"));
    const mirrored = '[data-character-preview="hand-pose"] g[transform="translate(80 0) scale(-1 1)"]';
    expect(container.querySelector(mirrored)).toBeNull();
    rerender(cards(null, palm, true, "right"));
    expect(container.querySelector(mirrored)).toBeTruthy();
    expect(requested).toHaveLength(0);
  });

  it("표정 선택 중에도 눈과 입을 확대해서 비교한다", () => {
    capture.url = "blob:whole-body";
    const { container } = render(cards("vivi", [listCharacterSlotEntries("expression")[0]], true));
    requested[0].naturalWidth = 1120;
    requested[0].naturalHeight = 800;
    act(() => requested[0].onload?.());
    expect(container.querySelector<HTMLElement>(tile)?.style.backgroundImage).toContain("vivi-expression.webp");
    expect(container.querySelector('img[src="blob:whole-body"]')).toBeNull();
  });

  it("배역을 입히면 늦게 도착한 원본 시트를 숨기고 취소할 때 확대된 표정을 다시 쓴다", () => {
    const vrm = {};
    const subject = (original: boolean, expressions = ["happy"]) => (
      <ExpressionActor.Provider value={{ vrm, modelId: "fumi", original, expressions }}>
        {cards("fumi", faces.filter(face => face.id === "expression:xf_joy"))}
      </ExpressionActor.Provider>
    );
    const { container, rerender } = render(subject(true, ["sad"]));
    expect(requested).toHaveLength(0);
    rerender(subject(false));
    expect(requested).toHaveLength(0);
    rerender(subject(true));
    expect(requested).toHaveLength(1);
    rerender(subject(false));
    requested[0].naturalWidth = 1120;
    requested[0].naturalHeight = 800;
    act(() => requested[0].onload?.());
    expect(container.querySelector(tile)).toBeNull();
    expect(container.querySelector('[data-character-slot-card-kind="diagram"]')).toBeTruthy();
    rerender(subject(true));
    const preview = container.querySelector<HTMLElement>(tile);
    expect(preview?.style.backgroundImage).toContain("fumi-expression.webp");
    expect(preview?.style.transform).toBe("scale(1.65)");
    expect(requested).toHaveLength(1);
  });

  it("모든 포즈를 한 번에 읽고 재정렬해도 양 끝 카드가 정확하다", () => {
    const { container, rerender } = render(cards("sample-vrm", poses));
    expect(requested).toHaveLength(1);
    expect(requested[0].src).toContain("sample-vrm-pose.webp");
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

describe("모델별 헤어 비교 사진", () => {
  const entries = listCharacterSlotEntries("hair");
  const settle = (image: SheetImage) => {
    image.naturalWidth = 960; image.naturalHeight = 600;
    act(() => image.onload?.());
  };

  it("정면·옆·뒤의 촬영 순서를 원본과 헤어 없음까지 포함해 검증한다", () => {
    expect(Object.values(CHARACTER_HAIR_SHEETS)).toHaveLength(3);
    for (const { columns, rows, ids } of Object.values(CHARACTER_HAIR_SHEETS)) {
      expect(new Set<string>(ids).size).toBe(columns * rows);
      expect(ids).toEqual(entries.map(entry => entry.id));
    }
    expect(characterHairView("hairFront")).toBe("hair-front");
    expect(characterHairView("hairProfile")).toBe("hair-profile");
    expect(characterHairView("hairBack")).toBe("hair-back");
    expect(characterHairView("fullBody")).toBe("hair-front");
  });

  it("선택한 원본에 전신 사진을 씌우지 않고 같은 각도는 모든 카드가 한 장을 공유한다", () => {
    capture.url = "blob:full-body";
    const { container, rerender } = render(cards("fumi", entries, true));
    expect(requested.map(image => image.src)).toEqual([
      `/assets/3d/characters/thumbnails/performance/fumi-hair-front.webp?v=${PERFORMANCE_SHEETS_REVISION}`,
    ]);
    settle(requested[0]);
    const images = container.querySelectorAll<HTMLElement>(tile);
    expect(images).toHaveLength(entries.length);
    expect(images[0].style.backgroundPosition).toBe("0% 0%");
    expect(images[1].style.backgroundPosition).toBe("20% 0%");
    expect(images[14].style.backgroundPosition).toBe("40% 100%");
    expect(images[15].style.backgroundPosition).toBe("60% 100%");
    expect(images[16].style.backgroundPosition).toBe("80% 100%");
    expect(images[17].style.backgroundPosition).toBe("100% 100%");
    expect(container.querySelector('img[src="blob:full-body"]')).toBeNull();
    rerender(cards("fumi", [entries[17], entries[3]]));
    expect(container.querySelector<HTMLElement>(tile)?.style.backgroundPosition).toBe("100% 100%");
    expect(requested).toHaveLength(1);
  });

  it("시점을 연달아 바꾸면 마지막 각도만 표시하고 화면을 돌려도 다운로드를 반복하지 않는다", () => {
    const preview = (camera: string) => <CharacterHairPreviewView.Provider value={characterHairView(camera)}>
      {cards("vita", entries.slice(0, 2))}
    </CharacterHairPreviewView.Provider>;
    const { container, rerender } = render(preview("hairProfile"));
    rerender(preview("hairBack"));
    expect(requested.map(image => image.src.match(/[^/]+\.webp/u)?.[0])).toEqual(["vita-hair-profile.webp", "vita-hair-back.webp"]);
    settle(requested[0]);
    expect(container.querySelector(tile)).toBeNull();
    settle(requested[1]);
    expect(container.querySelector<HTMLElement>(tile)?.style.backgroundImage).toContain("vita-hair-back.webp");
    rerender(preview("hairProfile"));
    expect(container.querySelector<HTMLElement>(tile)?.style.backgroundImage).toContain("vita-hair-profile.webp");
    expect(requested).toHaveLength(2);
  });

  it("격자가 맞지 않으면 실제 렌더나 도해를 유지하고 사용자 모델은 요청하지 않는다", () => {
    const { container, rerender } = render(cards(null, entries.slice(0, 3)));
    expect(requested).toHaveLength(0);
    rerender(cards("kage", entries.slice(0, 3)));
    requested[0].naturalWidth = 800; requested[0].naturalHeight = 600;
    act(() => requested[0].onload?.());
    expect(container.querySelector(tile)).toBeNull();
    rerender(cards(null, entries.slice(0, 3)));
    rerender(cards("kage", entries.slice(0, 3)));
    expect(requested).toHaveLength(2);
    settle(requested[1]);
    expect(container.querySelectorAll(tile)).toHaveLength(3);
  });
});
