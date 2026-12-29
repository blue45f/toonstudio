// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { createStudioBg3dCloneStatusUpdater } from "./studio-bg3d-editor-misc-host";

vi.mock("./studio-bg3d-editor-runtime-bindings", () => ({}));
afterEach(cleanup);

function useCloneStatuses() {
  const [ready, setReadyCloneIds] = useState(() => new Set<string>());
  const [failed, setFailedCloneIds] = useState(() => new Set<string>());
  return { ready, failed, update: createStudioBg3dCloneStatusUpdater({ setReadyCloneIds, setFailedCloneIds }) };
}

it("복제본의 대기·준비·실패를 다시 알려도 같은 상태의 집합은 그대로 둔다", () => {
  const { result } = renderHook(useCloneStatuses);
  const { update, ready, failed } = result.current;
  act(() => update(["배역"], "pending"));
  expect(result.current.ready).toBe(ready);
  expect(result.current.failed).toBe(failed);
  act(() => update(["배역"], "ready"));
  const loaded = result.current.ready;
  expect(loaded).toEqual(new Set(["배역"]));
  expect(ready.size).toBe(0);
  expect(result.current.failed).toBe(failed);
  act(() => update(["배역"], "ready"));
  expect(result.current.ready).toBe(loaded);
  act(() => update(["배역"], "failed"));
  const failure = result.current;
  expect(failure.ready.size).toBe(0);
  expect(failure.failed).toEqual(new Set(["배역"]));
  expect(loaded.has("배역")).toBe(true);
  act(() => update(["배역"], "failed"));
  expect(result.current.ready).toBe(failure.ready);
  expect(result.current.failed).toBe(failure.failed);
});

it("한 번에 여러 복제본을 교체하고 재시도해도 마지막 알림과 다른 배역의 상태를 보존한다", () => {
  const { result } = renderHook(useCloneStatuses);
  const { update } = result.current;
  act(() => {
    update(["서연", "도윤", "하린"], "ready");
    update(["소품", "가구"], "failed");
    update(["도윤", "소품", "도윤"], "pending");
  });
  const before = result.current;
  expect(before.ready).toEqual(new Set(["서연", "하린"]));
  expect(before.failed).toEqual(new Set(["가구"]));
  act(() => {
    update(["서연", "도윤", "소품"], "ready");
    update(["소품"], "pending");
    update(["소품"], "ready");
  });
  expect(result.current.ready).toEqual(new Set(["서연", "하린", "도윤", "소품"]));
  expect(result.current.failed).toBe(before.failed);
  expect(before.ready).toEqual(new Set(["서연", "하린"]));
});
