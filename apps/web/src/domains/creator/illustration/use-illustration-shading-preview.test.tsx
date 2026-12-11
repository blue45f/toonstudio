// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_ILLUSTRATION_OPTIONS } from "./illustration-tool-catalog";
import { useIllustrationShadingPreview, type IllustrationShadingPreviewInput } from "./use-illustration-shading-preview";

function input(overrides: Partial<IllustrationShadingPreviewInput> = {}): IllustrationShadingPreviewInput {
  return { enabled: true, blocked: false, options: DEFAULT_ILLUSTRATION_OPTIONS,
    sourceMode: "current", sourceVersion: 0, documentIdentity: "document-one", documentRevision: 1,
    region: { kind: "rect", x: 0, y: 0, width: 512, height: 512 }, onRun: vi.fn(), ...overrides };
}

function advance(ms: number) { act(() => { vi.advanceTimersByTime(ms); }); }

function useBusyFeedback(value: IllustrationShadingPreviewInput) {
  const [busy, setBusy] = useState(false);
  const cancel = useIllustrationShadingPreview({ ...value, blocked: value.blocked || busy,
    onRun: () => { value.onRun(); setBusy(true); } });
  return { busy, finish: () => setBusy(false), cancel };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); });

describe("자동 명암 미리보기 예약", () => {
  it("실행→부모 busy 잠금→완료의 왕복이 같은 입력을 다시 실행하지 않는다", () => {
    const value = input();
    const { result, rerender } = renderHook(useBusyFeedback, { initialProps: value });
    advance(180);
    expect(value.onRun).toHaveBeenCalledOnce();
    expect(result.current.busy).toBe(true);
    act(() => { result.current.finish(); });
    expect(result.current.busy).toBe(false);
    advance(1800);
    expect(value.onRun).toHaveBeenCalledOnce();
    rerender({ ...value, blocked: true });
    rerender({ ...value, blocked: false });
    advance(1800);
    expect(value.onRun).toHaveBeenCalledOnce();
  });

  it("실행 중 새 입력은 완료 후 한 번 처리하고 그 완료로 세 번째 실행을 만들지 않는다", () => {
    const value = input();
    const { result, rerender } = renderHook(useBusyFeedback, { initialProps: value });
    advance(180);
    rerender({ ...value, documentRevision: 2, region: { ...value.region, x: 16 } });
    advance(500);
    expect(value.onRun).toHaveBeenCalledOnce();
    act(() => { result.current.finish(); });
    advance(180);
    expect(value.onRun).toHaveBeenCalledTimes(2);
    act(() => { result.current.finish(); });
    advance(1000);
    expect(value.onRun).toHaveBeenCalledTimes(2);
  });

  it("동일한 값의 options·region·callback 교체는 debounce를 다시 시작하지 않는다", () => {
    const value = input();
    const nextRun = vi.fn();
    const { rerender } = renderHook(useIllustrationShadingPreview, { initialProps: value });
    advance(100);
    rerender({ ...value, options: { ...value.options }, region: { ...value.region }, onRun: nextRun });
    advance(79);
    expect(nextRun).not.toHaveBeenCalled();
    advance(1);
    expect(nextRun).toHaveBeenCalledOnce();
    expect(value.onRun).not.toHaveBeenCalled();
    rerender({ ...value, options: { ...value.options }, region: { ...value.region }, onRun: nextRun });
    advance(1000);
    expect(nextRun).toHaveBeenCalledOnce();
  });

  it("빠른 변경은 마지막 값으로 debounce하고 외부 잠금 해제 뒤 그 값만 실행한다", () => {
    const value = input();
    const first = vi.fn();
    const last = vi.fn();
    const { rerender } = renderHook(useIllustrationShadingPreview, { initialProps: value });
    advance(100);
    rerender({ ...value, blocked: true, options: { ...value.options, lightStrength: 0.2 }, onRun: first });
    advance(1000);
    rerender({ ...value, blocked: true, options: { ...value.options, lightStrength: 0.9 }, onRun: last });
    advance(1000);
    expect(value.onRun).not.toHaveBeenCalled();
    expect(first).not.toHaveBeenCalled();
    expect(last).not.toHaveBeenCalled();
    rerender({ ...value, blocked: false, options: { ...value.options, lightStrength: 0.9 }, onRun: last });
    advance(179);
    expect(last).not.toHaveBeenCalled();
    advance(1);
    expect(last).toHaveBeenCalledOnce();
    advance(1000);
    expect(last).toHaveBeenCalledOnce();
  });

  it("명암 옵션·원본·문서 revision·영역 좌표와 크기의 실제 값 변경을 각각 반영한다", () => {
    let value = input();
    const run = value.onRun;
    const changes: ReadonlyArray<(current: IllustrationShadingPreviewInput) => IllustrationShadingPreviewInput> = [
      (current) => ({ ...current, options: { ...current.options, lightAzimuth: 90 } }),
      (current) => ({ ...current, options: { ...current.options, lightElevation: 60 } }),
      (current) => ({ ...current, options: { ...current.options, lightStrength: 0.3 } }),
      (current) => ({ ...current, options: { ...current.options, shadowStyle: "cel" } }),
      (current) => ({ ...current, options: { ...current.options, transparentOutput: true } }),
      (current) => ({ ...current, sourceMode: "upload" }),
      (current) => ({ ...current, sourceDataUrl: "data:image/png;base64," + "A".repeat(65536) }),
      (current) => ({ ...current, sourceVersion: 1 }),
      (current) => ({ ...current, documentIdentity: "document-two" }),
      (current) => ({ ...current, documentRevision: 2 }),
      (current) => ({ ...current, region: { ...current.region, x: 8 } }),
      (current) => ({ ...current, region: { ...current.region, y: 12 } }),
      (current) => ({ ...current, region: { ...current.region, width: 256 } }),
      (current) => ({ ...current, region: { ...current.region, height: 384 } }),
    ];
    const { rerender } = renderHook(useIllustrationShadingPreview, { initialProps: value });
    advance(180);
    expect(run).toHaveBeenCalledOnce();
    changes.forEach((change, index) => {
      value = change(value);
      rerender(value);
      advance(180);
      expect(run).toHaveBeenCalledTimes(index + 2);
    });
    advance(1000);
    expect(run).toHaveBeenCalledTimes(changes.length + 1);
  });

  it("새로 켜면 같은 입력도 실행하며 끄기·도구 전환은 남은 예약을 제거한다", () => {
    const value = input({ enabled: false });
    const { rerender } = renderHook(useIllustrationShadingPreview, { initialProps: value });
    advance(1000);
    expect(value.onRun).not.toHaveBeenCalled();
    rerender({ ...value, enabled: true });
    advance(180);
    expect(value.onRun).toHaveBeenCalledOnce();
    rerender(value);
    rerender({ ...value, enabled: true });
    advance(100);
    rerender(value);
    advance(1000);
    expect(value.onRun).toHaveBeenCalledOnce();
    rerender({ ...value, enabled: true });
    advance(180);
    expect(value.onRun).toHaveBeenCalledTimes(2);
  });

  it("사용자 취소는 현재 입력의 예약을 소비하고 다음 입력만 다시 실행한다", () => {
    const value = input();
    const { result, rerender } = renderHook(useIllustrationShadingPreview, { initialProps: value });
    advance(100);
    act(() => { result.current(); });
    rerender({ ...value, blocked: true });
    rerender(value);
    advance(1000);
    expect(value.onRun).not.toHaveBeenCalled();
    rerender({ ...value, sourceVersion: 1 });
    advance(180);
    expect(value.onRun).toHaveBeenCalledOnce();
  });

  it("수동 실행이 예약을 소비하면 자동 미리보기가 같은 작업을 추가하지 않는다", () => {
    const value = input();
    const { result } = renderHook(useIllustrationShadingPreview, { initialProps: value });
    advance(100);
    act(() => { result.current(); value.onRun(); });
    advance(1000);
    expect(value.onRun).toHaveBeenCalledOnce();
  });

  it("패널을 닫으면 예약된 미리보기를 실행하지 않는다", () => {
    const value = input();
    const { unmount } = renderHook(useIllustrationShadingPreview, { initialProps: value });
    advance(100);
    unmount();
    advance(1000);
    expect(value.onRun).not.toHaveBeenCalled();
  });
});
