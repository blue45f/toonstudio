import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  cleanupStudioLiveProviderFixture,
  lifecycle,
  renderProvider,
  resetStudioLiveProviderFixture,
} from "./studio-live-collaboration-provider.test-support";

import type { StudioLiveCollaborationContextValue } from "./studio-live-collaboration-context";

/** sync 말고 달라진 자리의 이름. 함수도 정체가 바뀌면 달라진 것으로 센다. */
function changedApartFromSync(before: StudioLiveCollaborationContextValue, after: StudioLiveCollaborationContextValue): string[] {
  const keys = Object.keys(after) as (keyof StudioLiveCollaborationContextValue)[];
  return keys.filter((key) => key !== "sync" && !Object.is(before[key], after[key]));
}

describe("그리는 동안의 협업 context", () => {
  beforeEach(resetStudioLiveProviderFixture);
  afterEach(cleanupStudioLiveProviderFixture);

  it("획 조각을 보내고 확인받는 상태만 오가면 sync 말고는 아무것도 바뀌지 않는다", async () => {
    lifecycle.roomStart = "resolve";
    lifecycle.bindingStatusOnStart = { state: "ready", message: "정본 동기화 완료" };
    await renderProvider();
    const ready = await renderProvider();
    const binding = lifecycle.bindings[0];
    binding.onStatus?.({ state: "syncing", message: "새 원고 변경을 보존하는 중", pendingCount: 1 });
    const sending = await renderProvider();
    expect(sending.sync).toMatchObject({ phase: "syncing", pendingCount: 1 });
    expect(changedApartFromSync(ready, sending)).toEqual([]);
    binding.onStatus?.({ state: "ready", message: "정본 동기화 완료", pendingCount: 0 });
    const acknowledged = await renderProvider();
    expect(acknowledged.sync.pendingCount).toBe(0);
    expect(changedApartFromSync(ready, acknowledged)).toEqual([]);
  });
});
