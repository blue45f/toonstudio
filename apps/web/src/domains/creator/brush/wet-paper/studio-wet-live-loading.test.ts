import { afterEach, expect, it, vi } from "vitest";

import { materializeStudioBrushCatalogSelection } from "../studio-brush-selection";

import { drawStudioWetLive, prewarmStudioWetLive, releaseStudioWetLive, settleStudioWetLive } from "./studio-wet-live";
import { WET_LIVE_TEST_SEED, wetLiveLine, wetLiveStrokeDabs } from "./studio-wet-live-stroke.test-support";
import { resetStudioWetPaperBakeHostForTests, studioWetPaperBakeHostStatsForTests } from "./studio-wet-paper-host";

vi.mock("./studio-wet-live-host", () => { throw new Error("검증용 지연 청크 수신 실패"); });
afterEach(() => resetStudioWetPaperBakeHostForTests());

const BRUSH = "ink-wash--dry-brush";
const DABS = wetLiveStrokeDabs(BRUSH, 24, wetLiveLine(20, 40, 80, 40));
const DRAFT = {
  key: "stroke#0", programId: "chu-tai-dry-brush", seed: WET_LIVE_TEST_SEED, color: "#7653bf", dabs: DABS,
  stableDabCount: DABS.length, generation: 1, copies: 1,
} as const;

it("지연 모듈을 받지 못하면 기본 워시로 남고 다시 알리지 않는다", async () => {
  const viewer = { id: "failed#0", onChange: vi.fn(), onFrame: vi.fn() };
  expect(drawStudioWetLive(DRAFT, viewer)).toBeNull();
  expect(await prewarmStudioWetLive()).toBe(false);
  expect(drawStudioWetLive(DRAFT, viewer)).toBeNull();
  await Promise.resolve();
  expect(viewer.onChange).not.toHaveBeenCalled();
  expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(0);
});

it("라이브 모듈이 없어도 커밋된 획은 최종 그림을 그대로 쓴다", () => {
  const final = { image: {} as HTMLCanvasElement, x: 0, y: 0, width: 1, height: 1 };
  expect(settleStudioWetLive(DRAFT, final, { id: "commit#0", onChange: vi.fn(), onFrame: vi.fn() })).toBe(final);
});

it("준비되기 전에 떠난 렌더에는 뒤늦게 알리지 않는다", async () => {
  const viewer = { id: "removed#0", onChange: vi.fn(), onFrame: vi.fn() };
  drawStudioWetLive(DRAFT, viewer);
  releaseStudioWetLive("removed");
  await prewarmStudioWetLive();
  await Promise.resolve();
  expect(viewer.onChange).not.toHaveBeenCalled();
});

it("준비에 실패해도 젖은 붓 도구 선택은 끝난다", async () => {
  expect((await materializeStudioBrushCatalogSelection(BRUSH))?.runtimeBrushId).toBe(BRUSH);
});
