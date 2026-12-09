// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioDepthNormalMapTransfer } from "./StudioDepthNormalMapTransfer";
import { StudioNormalMapTransferContext, type StudioNormalMapTransferChannel, type StudioNormalMapTransferImage } from "./studio-normal-map-transfer-context";
import { takeStudioShadingAssistRequest } from "./studio-shading-assist-open-request";
import { useI18n } from "@/shared/lib/i18n";

const runtime = vi.hoisted(() => ({ create: vi.fn<typeof import("./studio-depth-normal-map")["createStudioDepthNormalMap"]>() }));
vi.mock("./studio-depth-normal-map", () => ({ createStudioDepthNormalMap: runtime.create }));
const geometry = { width: 1, height: 1, normals: new Float32Array([0.6, 0, 0.8]), mask: new Uint8Array([1]) };
const natural = { width: 3, height: 2 };
const map: StudioNormalMapTransferImage = {
  image: { width: 3, height: 2, data: new Uint8ClampedArray(24).fill(255) },
  src: "data:image/png;base64,NORMAL", convention: "opengl",
};
function channel() {
  const publish = vi.fn<StudioNormalMapTransferChannel["publish"]>(() => true);
  return { generation: Symbol("normal-generation"), pending: null, publish, consume: vi.fn(), invalidate: vi.fn() } satisfies StudioNormalMapTransferChannel;
}
function View({ value }: { readonly value: StudioNormalMapTransferChannel }) {
  return <StudioNormalMapTransferContext.Provider value={value}>
    <StudioDepthNormalMapTransfer geometry={geometry} natural={natural} disabled={false} />
  </StudioNormalMapTransferContext.Provider>;
}
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
beforeEach(() => {
  vi.clearAllMocks();
  runtime.create.mockReset();
  runtime.create.mockResolvedValue(map);
  useI18n.setState({ lang: "ko" });
});
afterEach(() => { cleanup(); takeStudioShadingAssistRequest(); });
async function createNext(count: number) {
  fireEvent.click(screen.getByRole("button", { name: "읽은 형태를 노멀맵으로 사용" }));
  await waitFor(() => expect(runtime.create).toHaveBeenCalledTimes(count));
}

describe("노멀 보정 옵션의 실제 전달 UI", () => {
  it("두 옵션은 기본 해제이며 각각 또는 함께 변환 요청에 전달된다", async () => {
    const value = channel();
    render(<View value={value} />);
    const calibration = screen.getByRole("checkbox", { name: "노멀 정면 보정" });
    const detail = screen.getByRole("checkbox", { name: "노멀 디테일 강조" });
    expect(calibration).toHaveProperty("checked", false);
    expect(detail).toHaveProperty("checked", false);
    await createNext(1);
    await waitFor(() => expect(value.publish).toHaveBeenCalledTimes(1));
    expect(runtime.create).toHaveBeenNthCalledWith(1, geometry, 3, 2, expect.any(AbortSignal));
    fireEvent.click(calibration);
    await createNext(2);
    await waitFor(() => expect(value.publish).toHaveBeenCalledTimes(2));
    expect(runtime.create.mock.calls[1]?.[4]).toEqual({ calibration: true, detail: false });
    fireEvent.click(detail);
    await createNext(3);
    await waitFor(() => expect(value.publish).toHaveBeenCalledTimes(3));
    expect(runtime.create.mock.calls[2]?.[4]).toEqual({ calibration: true, detail: true });
    fireEvent.click(calibration);
    await createNext(4);
    await waitFor(() => expect(value.publish).toHaveBeenCalledTimes(4));
    expect(runtime.create.mock.calls[3]?.[4]).toEqual({ calibration: false, detail: true });
    expect(value.publish.mock.calls[3]).toEqual([value.generation, map]);
  });

  it("선택한 옵션의 변환을 취소하면 늦은 결과를 조명으로 보내지 않는다", async () => {
    const value = channel();
    const pending = deferred<StudioNormalMapTransferImage>();
    runtime.create.mockReturnValueOnce(pending.promise);
    render(<View value={value} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "노멀 정면 보정" }));
    await createNext(1);
    const signal = runtime.create.mock.calls[0]?.[3];
    fireEvent.click(screen.getByRole("button", { name: "노멀맵 만들기 취소" }));
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(map); await pending.promise; });
    expect(value.publish).not.toHaveBeenCalled();
    expect(screen.queryByText("노멀맵 · 다중 광원에서 조명을 확인하고 적용해 주세요.")).toBeNull();
    expect(screen.getByRole("checkbox", { name: "노멀 정면 보정" })).toHaveProperty("checked", true);
    await createNext(2);
    await waitFor(() => expect(value.publish).toHaveBeenCalledTimes(1));
    expect(runtime.create.mock.calls[1]?.[4]).toEqual({ calibration: true, detail: false });
  });

  it("영어에서도 옵션 이름과 기본 꺼짐 상태를 제공한다", () => {
    useI18n.setState({ lang: "en" });
    render(<View value={channel()} />);
    expect(screen.getByRole("group", { name: "Normal map options" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Calibrate normal orientation" })).toHaveProperty("checked", false);
    expect(screen.getByRole("checkbox", { name: "Enhance normal detail" })).toHaveProperty("checked", false);
    expect(screen.getByText(/without running AI again/)).toBeTruthy();
  });
});
