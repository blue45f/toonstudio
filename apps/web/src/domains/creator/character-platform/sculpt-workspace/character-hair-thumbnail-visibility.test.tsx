// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef } from "react";
import { Mesh, type Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_AVATAR_FORGE_STATE } from "../../vrm/studio-vrm-avatar-forge";
import { CharacterHairCombinations } from "./CharacterHairCombinations";
import { CHARACTER_SHAPER_EMPTY_SNAPSHOT } from "./character-binding-defaults";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { createEmptyCharacterRecipe } from "./character-sculpt-recipe";
import { resolveCharacterHairCardParams, useCharacterHairThumbnail, type CharacterHairPreviewSpec } from "./character-hair-thumbnail-source";
import { enqueueCharacterShaperOffscreenJob } from "./character-sculpt-offscreen-renderer";
import { findCharacterSlotEntry } from "./character-sculpt-catalog";
import { CharacterSlotCard } from "./CharacterSlotCard";
import { PerformanceGalleryModel } from "./character-performance-gallery";
import { renderCharacterHairThumbnail } from "./character-sculpt-hair-thumbnail";

const { draw, encode, isContextLost } = vi.hoisted(() => ({
  draw: vi.fn(),
  isContextLost: vi.fn(() => false),
  encode: vi.fn(async (): Promise<string | null> => "data:image/webp,thumbnail"),
}));
vi.mock("./character-sculpt-offscreen-renderer", async (load) => {
  const real = await load<typeof import("./character-sculpt-offscreen-renderer")>();
  return {
    ...real,
    enqueueCharacterShaperOffscreenJob: vi.fn(real.enqueueCharacterShaperOffscreenJob),
    acquireCharacterShaperOffscreenRenderer: () => ({ render: draw, domElement: {}, getContext: () => ({ isContextLost }) }),
    encodeCharacterShaperCanvas: encode,
  };
});

const reports = new Map<Element, (visible: boolean) => void>();
const frames: FrameRequestCallback[] = [];

function hair(style: string): CharacterHairPreviewSpec {
  const entry = findCharacterSlotEntry("hair:" + style);
  if (entry?.preview.kind !== "hair") throw new Error("헤어 프리셋이 없습니다.");
  return entry.preview;
}

function Card({ name, style }: { name: string; style: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const url = useCharacterHairThumbnail(hair(style), false, ref);
  return <span ref={ref} data-testid={name}>{url ?? "도해"}</span>;
}

function visibility(name: string, visible: boolean) {
  const report = reports.get(screen.getByTestId(name));
  if (!report) throw new Error("카드 가시성 관찰이 시작되지 않았습니다.");
  act(() => report(visible));
}

async function nextFrame() {
  await waitFor(() => expect(frames.length).toBeGreaterThan(0));
  await act(async () => { frames.shift()?.(performance.now()); });
}

beforeEach(() => {
  vi.stubGlobal("WebGL2RenderingContext", class {});
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("IntersectionObserver", class {
    private target?: Element;
    constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
    observe(node: Element) {
      this.target = node;
      reports.set(node, (isIntersecting) => this.report([{ isIntersecting }]));
    }
    disconnect() { if (this.target) reports.delete(this.target); }
  });
});

afterEach(() => {
  cleanup();
  reports.clear();
  frames.length = 0;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("헤어 카드의 가시성과 렌더 수명", () => {
  it("그리는 도중 컨텍스트를 잃은 사진은 저장하지 않고 같은 카드를 재개방할 때 복구한다", async () => {
    isContextLost.mockReturnValueOnce(true);
    const card = render(<Card name="카드" style="bun" />);
    visibility("카드", true);
    await nextFrame();
    expect(encode).not.toHaveBeenCalled();
    expect(screen.getByTestId("카드").textContent).toBe("도해");
    card.unmount();
    render(<Card name="재개방" style="bun" />);
    visibility("재개방", true);
    await nextFrame();
    expect(screen.getByTestId("재개방").textContent).toContain("image/webp");
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it("한 카드가 실패해도 뒷면과 다른 사진을 유지하고, 버튼으로 실패한 카드만 다시 그린다", async () => {
    const binding = {
      commitHairParams: vi.fn(), profile: EMPTY_CHARACTER_CAPABILITY_PROFILE,
      snapshot: CHARACTER_SHAPER_EMPTY_SNAPSHOT, recipe: createEmptyCharacterRecipe(),
    };
    const { container } = render(<CharacterHairCombinations hair={DEFAULT_AVATAR_FORGE_STATE.hair}
      binding={binding} locked={false} />);
    const angles = within(screen.getByRole("group", { name: "헤어 카드 시점" }));
    const back = angles.getByRole("button", { name: "뒷면" });
    fireEvent.click(back);
    const [first, second] = Array.from(reports.values());
    encode.mockResolvedValueOnce(null).mockResolvedValueOnce("data:image/webp,second");
    act(() => { first(true); second(true); });
    await nextFrame();
    await nextFrame();
    const photos = () => Array.from(container.querySelectorAll('[data-character-hair-render="hair-back"]'),
      (image) => image.getAttribute("href"));
    expect(photos()).toEqual(["data:image/webp,second"]);
    expect(back.getAttribute("aria-pressed")).toBe("true");
    expect(frames).toHaveLength(0);
    const retry = screen.getByRole("button", { name: "3D 미리보기 다시 시도" });
    fireEvent.click(retry);
    await nextFrame();
    expect(photos()).toEqual(["data:image/webp,thumbnail", "data:image/webp,second"]);
    expect(back.getAttribute("aria-pressed")).toBe("true");
    expect(retry.isConnected).toBe(false);
    expect(enqueueCharacterShaperOffscreenJob).toHaveBeenCalledTimes(3);
    expect(binding.commitHairParams).not.toHaveBeenCalled();
  });

  it("인코딩 중 재개방은 같은 결과를 기다리며 인코딩 예외가 이후의 시도를 막지 않는다", async () => {
    const params = resolveCharacterHairCardParams(hair("bob"), null, false);
    const pending = Promise.withResolvers<string>();
    encode.mockReturnValueOnce(pending.promise);
    const first = new AbortController();
    const start = (signal?: AbortSignal) => renderCharacterHairThumbnail(params, null, signal, "hair-profile");
    const closing = start(first.signal);
    await nextFrame();
    first.abort();
    const reopened = start();
    const results = Promise.allSettled([closing, reopened]);
    pending.reject(new Error("잠시 인코딩할 수 없습니다."));
    expect((await results).map(result => result.status)).toEqual(["rejected", "rejected"]);
    expect(enqueueCharacterShaperOffscreenJob).toHaveBeenCalledOnce();
    const retry = start();
    await nextFrame();
    await expect(retry).resolves.toBe("data:image/webp,thumbnail");
    await expect(start()).resolves.toBe("data:image/webp,thumbnail");
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it("기본 모델 예시를 받는 동안에는 카드별 WebGL 렌더를 예약하지 않는다", async () => {
    let fail: (() => void) | undefined;
    vi.stubGlobal("Image", class {
      set onerror(handler: () => void) { fail = handler; }
    });
    const entry = findCharacterSlotEntry("hair:pixie");
    if (!entry) throw new Error("촬영할 픽시 헤어가 없습니다.");
    const { container } = render(<PerformanceGalleryModel.Provider value="rubin">
      <CharacterSlotCard entry={entry} selected={false} tabIndex={0} onCommit={vi.fn()}
        availability={{ status: "available", reason: null, missing: [] }}
        onHover={vi.fn()} onFocus={vi.fn()} onKeyNavigate={vi.fn()} />
    </PerformanceGalleryModel.Provider>);
    expect(fail).toBeTypeOf("function");
    expect(reports.size).toBe(0);
    expect(enqueueCharacterShaperOffscreenJob).not.toHaveBeenCalled();
    act(() => fail?.());
    expect(reports.size).toBe(1);
    act(() => { for (const show of reports.values()) show(true); });
    await nextFrame();
    await waitFor(() => expect(container.querySelector("[data-character-hair-render]")).toBeTruthy());
    expect(enqueueCharacterShaperOffscreenJob).toHaveBeenCalledOnce();
  });

  it("화면 밖은 도해를 유지하고 같은 헤어의 보이는 두 카드는 한 번 그리며 다시 보일 때 캐시를 쓴다", async () => {
    render(<><Card name="선반" style="short" /><Card name="상세" style="short" /><Card name="아래" style="bob" /></>);
    expect(screen.getByTestId("아래").textContent).toBe("도해");
    expect(enqueueCharacterShaperOffscreenJob).not.toHaveBeenCalled();
    visibility("선반", true);
    visibility("상세", true);
    await waitFor(() => expect(enqueueCharacterShaperOffscreenJob).toHaveBeenCalledTimes(1));
    visibility("선반", false);
    await nextFrame();
    expect(draw).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("상세").textContent).toContain("image/webp");
    expect(screen.getByTestId("아래").textContent).toBe("도해");
    visibility("선반", true);
    await waitFor(() => expect(screen.getByTestId("선반").textContent).toContain("image/webp"));
    expect(enqueueCharacterShaperOffscreenJob).toHaveBeenCalledTimes(1);
  });

  it("마지막 카드가 떠나면 예약을 건너뛰고, 취소 직후 같은 헤어를 다시 열어도 새 작업을 보존한다", async () => {
    const params = resolveCharacterHairCardParams(hair("ponytail"), null, false);
    const controller = new AbortController();
    const abandoned = renderCharacterHairThumbnail(params, null, controller.signal);
    await waitFor(() => expect(frames).toHaveLength(1));
    controller.abort();
    const reopened = renderCharacterHairThumbnail(params, null);
    await nextFrame();
    await expect(abandoned).resolves.toBeNull();
    expect(draw).not.toHaveBeenCalled();
    await nextFrame();
    await expect(reopened).resolves.toContain("image/webp");
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("인코딩을 시작하면 메시를 정리하고 선택을 바꾸거나 카드를 닫은 뒤에는 이전 결과를 표시하지 않는다", async () => {
    const bob = Promise.withResolvers<string>();
    const wavy = Promise.withResolvers<string>();
    encode.mockReturnValueOnce(bob.promise).mockReturnValueOnce(wavy.promise);
    const disposed = vi.fn();
    draw.mockImplementationOnce((scene: Scene) => {
      scene.traverse((child) => {
        if (child instanceof Mesh) child.geometry.addEventListener("dispose", disposed);
      });
    });
    const card = render(<Card name="선택" style="bob" />);
    visibility("선택", true);
    await nextFrame();
    expect(encode).toHaveBeenCalledOnce();
    expect(disposed).toHaveBeenCalled();
    expect(encode.mock.invocationCallOrder[0]).toBeLessThan(disposed.mock.invocationCallOrder[0]);

    card.rerender(<Card name="선택" style="wavy" />);
    await act(async () => bob.resolve("data:image/webp,bob"));
    await nextFrame();
    expect(encode).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("선택").textContent).toBe("도해");
    card.unmount();
    expect(reports.size).toBe(0);
    await act(async () => wavy.resolve("data:image/webp,wavy"));
    render(<Card name="다시 열기" style="wavy" />);
    visibility("다시 열기", true);
    await waitFor(() => expect(screen.getByTestId("다시 열기").textContent).toBe("data:image/webp,wavy"));
    expect(draw).toHaveBeenCalledTimes(2);
  });
});
