// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioLayerQuickActionsSection, type StudioLayerQuickActionHost } from "./StudioLayerQuickActionsSection";

import type { StudioQuickActionRaster, StudioQuickActionRunnerDeps } from "./studio-layer-quick-action-runner";
import type { StudioForegroundConfidenceMask } from "../workspace/bg-remove";
import type { El } from "../studio-element-model";

// 레이어 퀵 액션 화면 계약(REA 16회차): 실행기 결과를 patch 한 번으로 레이어에 쓰고, 다시 그려진 레이어가 결과를
// 담고 있을 때만 "적용됨"이라고 말한다. 거절·확인 실패·처리 중 레이어 변경·취소·실패는 각각 그대로 알린다.
// 실행 취소 한 번으로 되돌아가는지는 patch마다 기록을 한 건 남기는 가짜 호스트로 확인한다.

const ORIGINAL = "data:image/png;base64,T1JJR0lOQUw=";
const HANGUL = /[가-힣]/u;

function raster(width: number, height: number, pixel: (x: number) => readonly number[]): StudioQuickActionRaster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set(pixel(x), (y * width + x) * 4);
  }
  return { width, height, data };
}

const GRAY = raster(2, 1, () => [128, 128, 128, 255]);
const SCENE = raster(4, 2, (x) => (x < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255]));

function leftSubject(): StudioForegroundConfidenceMask {
  const confidence = new Float32Array(16);
  for (let i = 0; i < 16; i += 1) confidence[i] = i % 4 < 2 ? 1 : 0;
  return { width: 4, height: 4, confidence };
}

function fakeDeps(layer: StudioQuickActionRaster, overrides: Partial<StudioQuickActionRunnerDeps> = {}) {
  const encoded: StudioQuickActionRaster[] = [];
  const signals: AbortSignal[] = [];
  const deps: StudioQuickActionRunnerDeps = {
    decode: async (_src, signal) => {
      signals.push(signal);
      return { ...layer, data: layer.data.slice() };
    },
    segment: async () => leftSubject(),
    encode: async (value) => {
      encoded.push(value);
      return `data:image/png;base64,UkVTVUxU${encoded.length}`;
    },
    yieldToUi: async () => undefined,
    ...overrides,
  };
  return { deps, encoded, signals };
}

function imageEl(patch: Readonly<Record<string, unknown>> = {}): El {
  return { id: "layer-1", type: "image", src: ORIGINAL, x: 0, y: 0, width: 100, height: 100, rotation: 0, ...patch } as El;
}

interface HarnessProps {
  readonly deps: StudioQuickActionRunnerDeps;
  readonly initial?: El;
  readonly patchMode?: "commit" | "reject" | "ignore";
  readonly context?: Omit<StudioLayerQuickActionHost, "selected" | "onPatch">;
  readonly onPatchSpy?: (patch: Partial<El>) => void;
}

/** patchEl처럼 patch마다 실행 취소 기록 한 건을 남기는 가짜 호스트. */
function Harness({ deps, initial = imageEl(), patchMode = "commit", context, onPatchSpy }: HarnessProps) {
  const [element, setElement] = useState<El>(initial);
  const [history, setHistory] = useState<El[]>([]);
  const host: StudioLayerQuickActionHost = {
    ...context,
    selected: element,
    onPatch: (patch) => {
      onPatchSpy?.(patch);
      if (patchMode === "reject") return false;
      if (patchMode === "ignore") return true;
      setHistory((previous) => [...previous, element]);
      setElement({ ...element, ...patch } as El);
      return true;
    },
  };
  return (
    <>
      <StudioLayerQuickActionsSection host={host} deps={deps} confirmTimeoutMs={30} />
      <span data-testid="layer-src">{element.type === "image" ? element.src : ""}</span>
      <span data-testid="layer-mask">{element.maskSrc ?? ""}</span>
      <span data-testid="history-size">{history.length}</span>
      <button
        type="button"
        onClick={() => {
          const previous = history.at(-1);
          if (!previous) return;
          setElement(previous);
          setHistory(history.slice(0, -1));
        }}
      >
        undo
      </button>
      <button type="button" onClick={() => setElement({ ...element, src: "data:image/png;base64,UEFJTlRFRA==" } as El)}>
        paint
      </button>
    </>
  );
}

const statusText = () => screen.getByRole("status").textContent ?? "";
const testText = (id: string) => screen.getByTestId(id).textContent;

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("StudioLayerQuickActionsSection", () => {
  it("13개 동작 버튼과 항상 그려진 빈 상태 영역으로 시작한다", () => {
    render(<Harness deps={fakeDeps(GRAY).deps} />);
    expect(screen.getAllByRole("button").filter((button) => button.closest("section"))).toHaveLength(13);
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.getByRole("button", { name: /^배경 제거/u })).toBeDefined();
  });

  it("밝게는 레이어 src를 한 번 바꾸고, 다시 그려진 레이어를 확인한 뒤에만 적용됨이라고 말하며 실행 취소 한 번으로 돌아간다", async () => {
    const { deps } = fakeDeps(GRAY);
    const onPatchSpy = vi.fn();
    render(<Harness deps={deps} onPatchSpy={onPatchSpy} />);
    fireEvent.click(screen.getByRole("button", { name: /^밝게/u }));

    await waitFor(() => expect(statusText()).toContain("밝게 적용됨"));
    expect(statusText()).toBe("밝게 적용됨: 보이는 픽셀 100%(2개)를 바꿨어요. 실행 취소 한 번으로 되돌릴 수 있어요.");
    expect(onPatchSpy).toHaveBeenCalledOnce();
    expect(onPatchSpy).toHaveBeenCalledWith({ src: "data:image/png;base64,UkVTVUxU1" });
    expect(testText("layer-src")).toBe("data:image/png;base64,UkVTVUxU1");
    expect(testText("history-size")).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "undo" }));
    expect(testText("layer-src")).toBe(ORIGINAL);
    expect(testText("history-size")).toBe("0");
  });

  it("patch가 받아들여져도 레이어에 결과가 보이지 않으면 적용됨 대신 확인하지 못했다고 말한다", async () => {
    render(<Harness deps={fakeDeps(GRAY).deps} patchMode="ignore" />);
    fireEvent.click(screen.getByRole("button", { name: /^밝게/u }));
    await waitFor(() => expect(statusText()).toContain("확인하지 못했어요"));
    expect(statusText()).not.toContain("적용됨");
  });

  it("patch가 거절되면 결과를 쓰지 않았다고 말한다", async () => {
    render(<Harness deps={fakeDeps(GRAY).deps} patchMode="reject" />);
    fireEvent.click(screen.getByRole("button", { name: /^어둡게/u }));
    await waitFor(() => expect(statusText()).toContain("결과를 쓰지 않았어요"));
    expect(testText("layer-src")).toBe(ORIGINAL);
  });

  it("바뀌는 픽셀이 없으면 patch 없이 그렇다고 말한다", async () => {
    const onPatchSpy = vi.fn();
    render(<Harness deps={fakeDeps(raster(2, 1, (x) => (x === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]))).deps} onPatchSpy={onPatchSpy} />);
    fireEvent.click(screen.getByRole("button", { name: /^어둡게/u }));
    await waitFor(() => expect(statusText()).toContain("바뀌는 픽셀이 없어서"));
    expect(onPatchSpy).not.toHaveBeenCalled();
  });

  it("배경 제거는 원본 src 대신 켜진 레이어 마스크를 쓴다", async () => {
    const onPatchSpy = vi.fn();
    const { deps, encoded } = fakeDeps(SCENE);
    render(<Harness deps={deps} onPatchSpy={onPatchSpy} />);
    fireEvent.click(screen.getByRole("button", { name: /^배경 제거/u }));
    await waitFor(() => expect(statusText()).toContain("배경 제거 적용됨"));
    expect(onPatchSpy).toHaveBeenCalledWith({ maskSrc: "data:image/png;base64,UkVTVUxU1", maskEnabled: true });
    expect(testText("layer-src")).toBe(ORIGINAL);
    expect(testText("layer-mask")).toBe("data:image/png;base64,UkVTVUxU1");
    expect([...encoded[0]!.data.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    expect(statusText()).toContain("50%(4개)");
  });

  it("처리하는 동안 레이어가 바뀌면 결과를 쓰지 않는다", async () => {
    let release: (value: StudioQuickActionRaster) => void = () => undefined;
    const pending = new Promise<StudioQuickActionRaster>((resolve) => {
      release = resolve;
    });
    const onPatchSpy = vi.fn();
    render(<Harness deps={fakeDeps(GRAY, { decode: () => pending }).deps} onPatchSpy={onPatchSpy} />);
    fireEvent.click(screen.getByRole("button", { name: /^밝게/u }));
    fireEvent.click(screen.getByRole("button", { name: "paint" }));
    await act(async () => release({ ...GRAY, data: GRAY.data.slice() }));
    await waitFor(() => expect(statusText()).toContain("레이어가 바뀌어서"));
    expect(onPatchSpy).not.toHaveBeenCalled();
  });

  it("취소하면 처리를 멈추고 나중에 끝나도 쓰지 않는다", async () => {
    let release: (value: StudioQuickActionRaster) => void = () => undefined;
    const pending = new Promise<StudioQuickActionRaster>((resolve) => {
      release = resolve;
    });
    const onPatchSpy = vi.fn();
    const signals: AbortSignal[] = [];
    const { deps } = fakeDeps(GRAY, {
      decode: (_src, signal) => {
        signals.push(signal);
        return pending;
      },
    });
    render(<Harness deps={deps} onPatchSpy={onPatchSpy} />);
    fireEvent.click(screen.getByRole("button", { name: /^빈티지/u }));
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(statusText()).toBe("빈티지: 취소했어요. 레이어는 그대로예요.");
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
    await act(async () => release({ ...GRAY, data: GRAY.data.slice() }));
    expect(onPatchSpy).not.toHaveBeenCalled();
    expect(statusText()).toBe("빈티지: 취소했어요. 레이어는 그대로예요.");
  });

  it("처리하는 동안 누른 버튼은 aria-disabled로 초점을 지키고, 취소하면 초점이 그 버튼으로 돌아온다", () => {
    const { deps } = fakeDeps(GRAY, { decode: () => new Promise<StudioQuickActionRaster>(() => undefined) });
    render(<Harness deps={deps} />);
    const vintage = screen.getByRole("button", { name: /^빈티지/u });
    vintage.focus();
    fireEvent.click(vintage);

    expect(vintage.hasAttribute("disabled")).toBe(false);
    expect(vintage.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(vintage);
    // 진행 안내를 담은 상태 영역은 aria-busy 영역 안에 두지 않는다(보조 기술이 안내를 미루지 않게).
    expect(screen.getByRole("status").closest("[aria-busy='true']")).toBeNull();
    const lighten = screen.getByRole("button", { name: /^밝게/u });
    expect(lighten.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(lighten);
    expect(statusText()).toBe("빈티지: 레이어 픽셀을 읽는 중이에요.");

    const cancel = screen.getByRole("button", { name: "취소" });
    cancel.focus();
    fireEvent.click(cancel);
    expect(screen.queryByRole("button", { name: "취소" })).toBeNull();
    expect(document.activeElement).toBe(vintage);
    expect(vintage.hasAttribute("aria-disabled")).toBe(false);
  });

  it("취소 버튼에 초점이 있는 채로 처리가 끝나도 초점이 누른 버튼으로 돌아온다", async () => {
    let release: (value: StudioQuickActionRaster) => void = () => undefined;
    const pending = new Promise<StudioQuickActionRaster>((resolve) => {
      release = resolve;
    });
    render(<Harness deps={fakeDeps(GRAY, { decode: () => pending }).deps} />);
    const lighten = screen.getByRole("button", { name: /^밝게/u });
    fireEvent.click(lighten);
    screen.getByRole("button", { name: "취소" }).focus();
    await act(async () => release({ ...GRAY, data: GRAY.data.slice() }));
    await waitFor(() => expect(statusText()).toContain("밝게 적용됨"));
    expect(screen.queryByRole("button", { name: "취소" })).toBeNull();
    expect(document.activeElement).toBe(lighten);
  });

  it("화면이 사라지면 진행 중인 처리를 멈춘다", () => {
    const signals: AbortSignal[] = [];
    const { deps } = fakeDeps(GRAY, {
      decode: (_src, signal) => {
        signals.push(signal);
        return new Promise<StudioQuickActionRaster>(() => undefined);
      },
    });
    const view = render(<Harness deps={deps} />);
    fireEvent.click(screen.getByRole("button", { name: /^세피아/u }));
    expect(signals.map((signal) => signal.aborted)).toEqual([false]);
    view.unmount();
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  });

  it("모델 실패는 다음 행동과 함께 알린다", async () => {
    render(<Harness deps={fakeDeps(SCENE, { segment: async () => Promise.reject(new Error("offline")) }).deps} />);
    fireEvent.click(screen.getByRole("button", { name: /^배경 흐림/u }));
    await waitFor(() => expect(statusText()).toContain("인터넷 연결을 확인하고 다시 시도해 주세요"));
  });

  it("마스터 편집·보호 원본·꺼 둔 마스크·레이어 없음은 실행 전에 막고 이유를 보여 준다", () => {
    const { deps } = fakeDeps(GRAY);
    const first = render(<Harness deps={deps} context={{ masterEditMode: true }} />);
    expect(screen.getByText(/마스터 편집 중에는/u)).toBeDefined();
    expect(screen.getByRole("button", { name: /^밝게/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: /^배경 제거/u }).hasAttribute("disabled")).toBe(true);
    first.unmount();

    const second = render(<Harness deps={deps} context={{ protectedSourceReason: "보호" }} />);
    expect(screen.getByRole("button", { name: /^밝게/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: /^배경 제거/u }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByText(/보호된 원본이라/u)).toBeDefined();
    second.unmount();

    const third = render(<Harness deps={deps} initial={imageEl({ maskSrc: "data:mask", maskEnabled: false })} />);
    expect(screen.getByRole("button", { name: /^배경 제거/u }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: /^밝게/u }).hasAttribute("disabled")).toBe(false);
    third.unmount();

    render(<StudioLayerQuickActionsSection deps={deps} />);
    expect(screen.getByText("그림 레이어를 하나 고르면 퀵 액션을 쓸 수 있어요.")).toBeDefined();
    expect(screen.getByRole("button", { name: /^자동 대비/u }).hasAttribute("disabled")).toBe(true);
  });

  it("영어 화면에는 한글이 남지 않는다(버튼·안내·결과 상태)", async () => {
    useI18n.setState({ lang: "en" });
    render(<Harness deps={fakeDeps(GRAY).deps} context={{ protectedSourceReason: "보호된 원본" }} />);
    const section = screen.getByRole("region", { name: "Layer quick actions" });
    expect(HANGUL.test(section.textContent ?? "")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /^Remove background/u }));
    await waitFor(() => expect(statusText()).toContain("Remove background applied"));
    expect(HANGUL.test(section.textContent ?? "")).toBe(false);
  });
});
