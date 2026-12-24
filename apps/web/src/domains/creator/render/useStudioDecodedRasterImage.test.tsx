// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { StrictMode, useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearStudioRasterPictureStore, readStudioFilteredPicture } from "./studio-raster-picture-store";
import { useStudioDecodedRasterImage, useStudioRasterPictureStoreLifetime } from "./useStudioDecodedRasterImage";
import { useStudioHeldFilteredPicture, type StudioFilteredPictureInput } from "./useStudioHeldFilteredPicture";

class FakeImage {
  static made: FakeImage[] = [];
  complete = false;
  naturalHeight = 10;
  naturalWidth = 10;
  onerror: (() => void) | null = null;
  onload: (() => void) | null = null;
  removeAttribute = vi.fn();
  src = "";
  constructor() { FakeImage.made.push(this); }
  load() { this.complete = true; act(() => this.onload?.()); }
}

const mount = (src: string, gif = false, strict = false) => {
  // 첫 렌더에 무엇이 보였는지 남긴다. effect 뒤의 값만 보면 빈 첫 프레임을 놓친다.
  const renders: unknown[] = [];
  const hook = renderHook(({ value }: { value: string }) => {
    const loaded = useStudioDecodedRasterImage(value, gif);
    const image = loaded?.src === value ? loaded.image : undefined;
    renders.push(image);
    return image;
  }, { initialProps: { value: src }, ...(strict ? { wrapper: StrictMode } : {}) });
  return { ...hook, renders };
};

beforeEach(() => { FakeImage.made = []; vi.stubGlobal("Image", FakeImage); });
afterEach(() => { cleanup(); clearStudioRasterPictureStore(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("새로 생긴 그림 노드의 첫 렌더", () => {
  it("내용이 바뀔 수 있는 주소는 새 노드에서 옛 그림을 보이거나 내보내지 않는다", () => {
    for (const src of ["https://example.invalid/mutable.png", "/api/image.png", "blob:a"]) {
      const first = mount(src);
      const image = FakeImage.made.at(-1)!;
      image.load();
      first.unmount();
      const second = mount(src);
      const next = FakeImage.made.at(-1)!;
      expect(second.renders.every((value) => value === undefined)).toBe(true);
      expect(next !== image && next.src === src).toBe(true);
      next.load();
      expect(second.result.current).toBe(next);
      second.unmount();
      expect(mount(src).renders[0]).toBeUndefined();
    }
  });

  it("다시 읽지 못한 주소의 옛 그림은 남기지 않는다", () => {
    for (const unmounted of [false, true]) {
      const src = `/api/gone-${unmounted}.png`;
      const first = mount(src);
      FakeImage.made.at(-1)!.load();
      first.unmount();
      const second = mount(src);
      if (unmounted) second.unmount();
      act(() => FakeImage.made.at(-1)!.onerror?.());
      if (!unmounted) expect(second.result.current).toBeUndefined();
      expect(mount(src).renders[0]).toBeUndefined();
    }
  });

  it("같은 고정 원본의 오래된 읽기 실패가 나중에 완료된 정확한 그림을 지우지 않는다", () => {
    const src = "data:image/png;base64,race";
    const first = mount(src);
    const oldest = FakeImage.made.at(-1)!;
    first.unmount();
    const second = mount(src);
    const latest = FakeImage.made.at(-1)!;
    latest.load();
    act(() => oldest.onerror?.());
    second.unmount();
    expect(mount(src).renders[0]).toBe(latest);
  });

  for (const strict of [false, true]) {
    it(`조금 전에 푼 그림은 첫 렌더부터 있고 다시 읽지 않는다${strict ? " (StrictMode)" : ""}`, () => {
      const first = mount("data:image/png;base64,a.png", false, strict);
      const image = FakeImage.made.at(-1)!;
      image.load();
      first.unmount();
      const made = FakeImage.made.length;
      const second = mount("data:image/png;base64,a.png", false, strict);
      expect(second.renders.every((value) => value === image)).toBe(true);
      expect(second.result.current).toBe(image);
      expect(FakeImage.made).toHaveLength(made);
      expect(image.removeAttribute).not.toHaveBeenCalled();
    });
  }

  it("같은 원본을 쓰는 두 노드는 하나가 사라져도 그림을 잃지 않는다", () => {
    const first = mount("data:image/png;base64,a.png");
    FakeImage.made[0]!.load();
    const second = mount("data:image/png;base64,a.png");
    first.unmount();
    second.rerender({ value: "data:image/png;base64,a.png" });
    expect(second.result.current).toBe(FakeImage.made[0]);
  });

  it("다 읽기 전에 사라진 노드의 그림도 다음 노드가 이어받는다", () => {
    mount("data:image/png;base64,a.png").unmount();
    FakeImage.made[0]!.load();
    expect(mount("data:image/png;base64,a.png").renders[0]).toBe(FakeImage.made[0]);
  });

  for (const from of ["사라진 노드", "같은 원본을 쓰는 다른 노드"]) {
    it(`첫 렌더와 effect 사이에 ${from}의 읽기가 끝나도 그림을 받는다`, () => {
      const seen = new Map<string, unknown>();
      const Picture = ({ id }: { id: string }) => {
        seen.set(id, useStudioDecodedRasterImage("data:image/png;base64,a.png", false)?.image);
        return null;
      };
      // 새 노드의 layout effect 뒤, 읽기를 시작하는 effect 앞에서 먼저 시작한 읽기를 끝낸다.
      const FinishFirstLoad = () => {
        useLayoutEffect(() => {
          const image = FakeImage.made[0]!;
          image.complete = true;
          image.onload?.();
        }, []);
        return null;
      };
      const first = from === "사라진 노드" ? null : <Picture key="first" id="first" />;
      const view = render(<><Picture key="first" id="first" /></>);
      view.rerender(<>{first}</>);
      view.rerender(<>{first}<Picture key="next" id="next" /><FinishFirstLoad key="finish" /></>);
      expect(seen.get("next")).toBe(FakeImage.made[0]);
      expect(FakeImage.made).toHaveLength(1);
    });
  }

  it("원본이 바뀌면 옛 그림을 보이지 않고, 읽지 못한 원본은 보관하지 않는다", () => {
    const hook = mount("data:image/png;base64,a.png");
    FakeImage.made[0]!.load();
    hook.renders.length = 0;
    hook.rerender({ value: "data:image/png;base64,b.png" });
    expect(hook.renders.every((value) => value === undefined)).toBe(true);
    act(() => FakeImage.made[1]!.onerror?.());
    hook.unmount();
    expect(mount("data:image/png;base64,b.png").renders[0]).toBeUndefined();
    expect(FakeImage.made).toHaveLength(3);
  });

  it("움직이는 GIF는 늘 새로 읽는다", () => {
    const first = mount("data:image/png;base64,a.gif", true);
    FakeImage.made[0]!.load();
    first.unmount();
    expect(FakeImage.made[0]!.removeAttribute).toHaveBeenCalledWith("src");
    expect(mount("data:image/png;base64,a.gif", true).renders[0]).toBeUndefined();
    expect(FakeImage.made).toHaveLength(2);
  });

  it("사라진 노드의 읽기를 무제한 유지하지 않는다", () => {
    for (let index = 0; index < 32; index++) mount(`data:image/png;base64,pending-${index}.png`).unmount();
    expect(FakeImage.made.filter(image => image.removeAttribute.mock.calls.length === 0).length).toBeLessThanOrEqual(8);
    // 최근 작업은 GPU에서 Konva로 돌아올 때 이어받을 수 있다.
    const latest = FakeImage.made.at(-1)!;
    latest.load();
    expect(mount("data:image/png;base64,pending-31.png").renders[0]).toBe(latest);
  });

  it("완료된 큰 그림이 공유 예산을 차지하면 떨어지는 다른 읽기를 즉시 안전하게 취소한다", () => {
    const prefix = "data:image/png;base64,";
    const first = mount(prefix + "A".repeat(19_103_314));
    const cached = FakeImage.made.at(-1)!;
    cached.load(); first.unmount();
    const pending = mount(prefix + "B".repeat(19_103_314));
    const cancelled = FakeImage.made.at(-1)!;
    pending.unmount();
    expect(cancelled.removeAttribute).toHaveBeenCalledWith("src");
    expect(cancelled.onload).toBeNull();
    expect(cancelled.onerror).toBeNull();
    expect(mount(prefix + "A".repeat(19_103_314)).renders[0]).toBe(cached);
  });

  it("캔버스 화면을 떠나면 이미 사라진 노드의 진행 중 읽기도 취소한다", () => {
    const host = renderHook(() => useStudioRasterPictureStoreLifetime());
    mount("data:image/png;base64,pending.png").unmount();
    const pending = FakeImage.made[0]!;
    host.unmount();
    expect(pending.removeAttribute).toHaveBeenCalledWith("src");
    expect(pending.onload).toBeNull();
  });

  it("캔버스 화면을 떠나면 비우고, 늦게 끝난 읽기도 다시 담지 않는다", () => {
    const host = renderHook(() => useStudioRasterPictureStoreLifetime());
    const first = mount("data:image/png;base64,a.png");
    FakeImage.made[0]!.load();
    first.unmount();
    mount("data:image/png;base64,late.png").unmount();
    host.unmount();
    FakeImage.made[1]!.load();
    expect(mount("data:image/png;base64,a.png").renders[0]).toBeUndefined();
    expect(mount("data:image/png;base64,late.png").renders[0]).toBeUndefined();
  });
});

describe("새로 생긴 노드의 필터 결과", () => {
  const raw = document.createElement("canvas"), exact = document.createElement("canvas");
  const look = "밝기 0.2|640×400";
  const shown = (input: Partial<StudioFilteredPictureInput>) => renderHook(() => useStudioHeldFilteredPicture({
    raw, filtered: undefined, filtering: false, sameLook: look, src: "data:image/png;base64,a.png", ...input,
  }));

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as RenderingContext as never);
  });

  it("앞 노드의 정확한 결과를 필터 도구를 불러오는 동안에도 보이고, 다른 원본이나 필터에는 쓰지 않는다", () => {
    shown({ filtered: exact, exact, filtering: true }).unmount();
    const kept = readStudioFilteredPicture("data:image/png;base64,a.png", look);
    expect(kept).toBeDefined();
    expect(shown({ preparing: true }).result.current).toBe(kept);
    expect(shown({ filtering: true }).result.current).toBe(kept);
    expect(shown({ filtering: true, src: "data:image/png;base64,b.png" }).result.current).toBe(raw);
    expect(shown({ filtering: true, sameLook: "밝기 0.4|640×400" }).result.current).toBe(raw);
    expect(shown({}).result.current).toBe(raw);
  });

  it("미리보기 결과는 넘기지 않는다", () => {
    shown({ filtered: exact, filtering: true }).unmount();
    expect(shown({ preparing: true }).result.current).toBe(raw);
  });
});
