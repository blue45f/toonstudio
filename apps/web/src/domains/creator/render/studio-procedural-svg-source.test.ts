import { describe, expect, it, vi } from "vitest";
import { studioProceduralSvgRenderUri } from "@toonstudio/contracts/studio-procedural-svg";
import { buildSmartEditorBubbleAsset } from "../lettering/studio-smart-editor-insertion";
import { createDefaultEdProceduralBubbleParams } from "../lettering/studio-smart-editor-magic-suite";
import { acquireStudioRasterSourceLease, createStudioRasterSourceResidentBudget, studioRasterSourceResidentBudget } from "./studio-raster-source-lease";
import { withStudioRasterSourceProjection } from "./studio-raster-source-projection";

function source() {
  const asset = buildSmartEditorBubbleAsset(createDefaultEdProceduralBubbleParams());
  if (!asset.proceduralSvg) throw new Error("원본이 없습니다.");
  return { asset, uri: studioProceduralSvgRenderUri(asset.proceduralSvg) };
}
describe("생성 SVG의 표시·내보내기 수명", () => {
  it("네트워크 없이 동일 SVG를 재생성하고 메모리 예약을 한 번 해제한다", async () => {
    const before = studioRasterSourceResidentBudget.snapshot(), budget = createStudioRasterSourceResidentBudget();
    const { asset, uri } = source();
    const lease = await acquireStudioRasterSourceLease(uri, { budget, consumer: "source-test" });
    expect(lease.kind).toBe("procedural-svg"); expect(lease.src).toMatch(/^data:image\/svg\+xml/);
    expect(await lease.blob?.text()).toBe(asset.svg);
    expect(budget.snapshot().activeReservationCount).toBe(1);
    lease.release(); lease.release();
    expect(budget.snapshot().reservedBytes).toBe(0);
    expect(studioRasterSourceResidentBudget.snapshot()).toEqual(before);
  });
  it("외부 URI·손상 원본·과도한 메모리 요구와 취소를 성공 표시 없이 거절한다", async () => {
    const { uri } = source(), before = studioRasterSourceResidentBudget.snapshot();
    await expect(acquireStudioRasterSourceLease("procedural-svg://missing-source", {})).rejects.toThrow();
    await expect(acquireStudioRasterSourceLease("procedural-svg:render/%zz", {})).rejects.toThrow();
    await expect(acquireStudioRasterSourceLease(uri, { maxPixels: 1 })).rejects.toThrow("한도");
    await expect(acquireStudioRasterSourceLease(uri, { maxPixels: Number.NaN })).rejects.toThrow("한도");
    await expect(acquireStudioRasterSourceLease(uri, { budget: { reserve: () => null } })).rejects.toThrow("요청을 거절");
    const signal = AbortSignal.abort();
    await expect(acquireStudioRasterSourceLease(uri, { signal })).rejects.toThrow();
    expect(studioRasterSourceResidentBudget.snapshot()).toEqual(before);
  });
  it("내보내기 때만 표시 주소를 투영하고 원고를 바꾸지 않으며 오류에도 예약을 해제한다", async () => {
    const { uri } = source(), values = [{ id: "a", src: uri }, { id: "b", src: uri }];
    const before = studioRasterSourceResidentBudget.snapshot(), run = vi.fn(async (projected: readonly { src: string }[]) => {
      expect(projected[0]?.src).toMatch(/^data:image\/svg\+xml/); expect(projected[0]?.src).toBe(projected[1]?.src);
      throw new Error("내보내기 취소");
    });
    await expect(withStudioRasterSourceProjection({ values, consumer: "export-test", run })).rejects.toThrow("내보내기 취소");
    expect(values[0]?.src).toBe(uri); expect(run).toHaveBeenCalledOnce();
    expect(studioRasterSourceResidentBudget.snapshot()).toEqual(before);
  });
});
