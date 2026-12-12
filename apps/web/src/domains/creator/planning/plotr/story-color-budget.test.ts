import { describe, expect, it } from "vitest";
import { planStoryColorBudget, reserveStoryColorBudget, STORY_COLOR_MEMORY_POLICY } from "./story-color-budget";
import { colorTestInput, colorTestLineart, colorTestSnapshot, colorTestSource } from "./story-color-test-fixtures";

describe("첫 요청 전 전체 채색 묶음 메모리 입장", () => {
  it("기존 512MiB 픽셀과 별도 1536MiB 모델을 구분하고 base·composite는 모델을 예약하지 않는다", async () => {
    const input = await colorTestInput("ai");
    expect(STORY_COLOR_MEMORY_POLICY).toMatchObject({ pixelBytes: 512 * 2 ** 20, depthBytes: 1536 * 2 ** 20, combinedBytes: 2048 * 2 ** 20 });
    for (const aiOutput of ["base", "composite"] as const) expect(planStoryColorBudget([{ ...input, settings: { ...input.settings, aiOutput } }], [], 1).depthBytes).toBe(0);
    const layered = { ...input, settings: { ...input.settings, aiOutput: "base-shadow-highlight" as const } };
    const admitted = planStoryColorBudget([layered], [], 8);
    expect(admitted.totalBytes).toBe(admitted.pixelBytes + 1536 * 2 ** 20);
    expect(() => planStoryColorBudget([layered], [], 2)).toThrow(/memoryAdmission/u);
    expect(planStoryColorBudget([layered], [], null)).toEqual(admitted);
  });
  it("첫 장이 작아도 나머지 미래 결과를 모두 예약하고 2:1 초과 원고는 자동 변경하지 않는다", async () => {
    const input = await colorTestInput("ai", colorTestLineart(1024, 1024));
    const layered = { ...input, settings: { ...input.settings, aiOutput: "base-shadow-highlight" as const } };
    expect(() => planStoryColorBudget([layered], [], 8)).not.toThrow();
    expect(() => planStoryColorBudget([layered, layered, layered, layered], [], 8)).toThrow(/resultBudget/u);
    const tall = await colorTestInput("ai", colorTestLineart(160, 321));
    expect(() => planStoryColorBudget([{ ...tall, settings: layered.settings }], [], 8)).toThrow(/depthAspect/u);
    expect(planStoryColorBudget([{ ...tall, settings: { ...tall.settings, aiOutput: "base" } }], [], 1).depthBytes).toBe(0);
  });
  it("단일 재시도 firstAiReference와 선택하지 않은 작업실 원본도 보관 예산에 포함한다", async () => {
    const input = await colorTestInput("ai"), reference = await colorTestSource(colorTestLineart(161, 80)), spare = await colorTestSource(colorTestLineart(162, 80));
    const snapshot = { ...colorTestSnapshot(input), firstAiJobId: crypto.randomUUID(), firstAiReference: reference };
    const baseline = planStoryColorBudget([input], [], 8);
    const retried = planStoryColorBudget([snapshot], [], 8, [spare, reference]);
    expect(retried.pixelBytes - baseline.pixelBytes).toBe(reference.blob.size + spare.blob.size);
    expect(retried.resultBytes).toBe(baseline.resultBytes);
  });
  it("깊이는 동시에 한 예약만 허용하고 취소/실패 finally의 반복 해제 뒤 재시도할 수 있다", async () => {
    const input = await colorTestInput("ai"), plan = planStoryColorBudget([{ ...input, settings: { ...input.settings, aiOutput: "base-shadow" } }], [], 8);
    const release = reserveStoryColorBudget(plan);
    try { expect(() => reserveStoryColorBudget(plan)).toThrow(/memoryBusy/u); }
    finally { release(); release(); }
    const again = reserveStoryColorBudget(plan); again();
    const normal = planStoryColorBudget([input], [], 1), releaseNormal = reserveStoryColorBudget(normal), releaseSecond = reserveStoryColorBudget(normal);
    releaseNormal(); releaseSecond();
  });
});
