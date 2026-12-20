// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioScene3dCutPanel } from "../../scene-3d/core-runtime/StudioScene3dCutPanel";
import { StudioScene3dCutSession, type StudioScene3dCutHost } from "../../scene-3d/core-runtime/studio-scene3d-cut-session";
import { createStudioScene3dDocument } from "../../scene-3d/core-runtime/studio-scene3d-document";
import { parseStudioScene3dCutSource } from "../../scene-3d/core-runtime/studio-scene3d-shot-versions";
import { StudioWebAuthoringProjectV3Repository } from "../../web-runtime/studio-web-authoring-project-repository";

// 패널을 직접 불러오는 화면 테스트와 분리해야 첫 import 시점을 관찰할 수 있다.
const loading = vi.hoisted(() => ({ count: 0 }));
vi.mock(import("../Studio3dBgCharacterCompositorPanel"), async importOriginal => {
  loading.count++;
  return importOriginal();
});

afterEach(cleanup);

it("접힌 패널은 모듈을 불러오지 않고 다시 열었을 때 같은 선택을 유지한다", async () => {
  const rows = new Map<string, string>();
  const projectId = "project:lazy-compositor";
  const source = parseStudioScene3dCutSource({
    scene: createStudioScene3dDocument(projectId, "2026-11-21T00:00:00.000Z"),
    characters: {},
  });
  const host: StudioScene3dCutHost = {
    projectId,
    readSource: () => source,
    blockedReason: () => null,
    applySource: () => undefined,
  };
  const repository = new StudioWebAuthoringProjectV3Repository({
    storeFactory: async () => ({
      get: async (k) => rows.get(k) ?? null,
      set: async (k, v) => { rows.set(k, v); },
      delete: async (k) => { rows.delete(k); },
    }),
    lockProvider: { request: async (_n, _o, op) => op() },
  });
  const session = new StudioScene3dCutSession(host, repository);
  await session.restore();

  try {
    render(<StudioScene3dCutPanel session={session} />);
    const entry = screen.getByTestId("scene3d-cut-bg-char-compositor-details");
    if (!(entry instanceof HTMLDetailsElement)) throw new Error("접이식 details 필요");
    expect(entry.open).toBe(false);
    expect(loading.count).toBe(0);
    expect(screen.queryByTestId("studio-3d-bg-char-compositor-panel")).toBeNull();

    entry.open = true;
    fireEvent(entry, new Event("toggle"));

    // 첫 렌더에서 시작한 모듈 요청과 Suspense의 화면 교체까지 함께 기다린다.
    await act(async () => { await vi.dynamicImportSettled(); });
    const panel = await screen.findByTestId("studio-3d-bg-char-compositor-panel", undefined, { timeout: 5_000 });
    expect(entry.contains(panel)).toBe(true);
    expect(screen.queryByRole("button", { name: /컷 굽기|레이어 구성 전달/u })).toBeNull();
    expect(loading.count).toBe(1);
    const before = session.read();
    const selector = screen.getByLabelText("3D 배경 고르기");
    fireEvent.change(selector, { target: { value: "seoul-rooftop-cafe-terrace" } });
    entry.open = false;
    fireEvent(entry, new Event("toggle"));
    entry.open = true;
    fireEvent(entry, new Event("toggle"));
    expect(screen.getByLabelText("3D 배경 고르기")).toHaveProperty("value", "seoul-rooftop-cafe-terrace");
    expect(loading.count).toBe(1);
    expect(session.read()).toBe(before);
    expect(rows.size).toBe(0);
  } finally {
    session.dispose();
  }
});
