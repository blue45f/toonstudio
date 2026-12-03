// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isDeferredEcosystemModule, loadEcosystemModule, type StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";
import { STUDIO_EXPANDED_TOOL_COMMIT_EVENT } from "./studio-expanded-tool-live-adapters";
import {
  EXPANDED_ENGINE_SAMPLE_ADAPTER_IDS,
  getExpandedEngineSampleAdapter,
  runExpandedEngineSampleAdapter,
} from "./studio-expanded-tool-sample-adapters";

// 엔진 15종 예시 실행(REA 14회차): 실제 엔진 모듈을 예시 데이터로 실행하되, 작업 사본·commit 이벤트에는 아무것도 쓰지 않고
// 사용자 컷·레이어에 반영했다고 말하지 않는다.

const CLAIMS_APPLIED = /반영했어요|적용했어요|복원했어요|커밋했어요|바인딩했어요|실스토어|활성 컷/u;

async function loadEngine(loaderId: StudioEcosystemLoaderId): Promise<Record<string, unknown>> {
  const mod = await loadEcosystemModule(loaderId);
  if (isDeferredEcosystemModule(mod)) throw new Error(`${loaderId}: 지연 모듈이라 실행할 수 없어요`);
  return mod;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("확장 도구 엔진 예시 실행 어댑터", () => {
  it("15종 모두 실제 엔진 모듈을 예시 데이터로 실행하고, 작업 사본·commit 이벤트에는 아무것도 쓰지 않는다", async () => {
    expect(EXPANDED_ENGINE_SAMPLE_ADAPTER_IDS).toHaveLength(15);
    const modules = new Map<StudioEcosystemLoaderId, Record<string, unknown>>();
    for (const loaderId of EXPANDED_ENGINE_SAMPLE_ADAPTER_IDS) modules.set(loaderId, await loadEngine(loaderId));

    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const events: Event[] = [];
    const onEvent = (event: Event) => events.push(event);
    window.addEventListener(STUDIO_EXPANDED_TOOL_COMMIT_EVENT, onEvent);
    try {
      for (const [loaderId, mod] of modules) {
        const report = runExpandedEngineSampleAdapter(loaderId, mod);
        expect(report.status, `${loaderId}: ${report.errorMessage ?? ""}`).toBe("ok");
        expect(typeof mod[report.invokedExportName ?? ""], `${loaderId}가 알린 함수가 모듈에 있어야 해요`).toBe("function");
        expect(report.summary?.[0], loaderId).toMatch(/^studio\.expandedToolSample\./u);
      }
    } finally {
      window.removeEventListener(STUDIO_EXPANDED_TOOL_COMMIT_EVENT, onEvent);
    }
    expect(setItem).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    expect(localStorage.length).toBe(0);
  }, 20_000);

  it("Rive 어댑터는 고른 조이스틱·스크롤·SFX 값으로 예시 상태머신을 계산한다", async () => {
    const report = runExpandedEngineSampleAdapter("planned-rive-state-machine", await loadEngine("planned-rive-state-machine"), {
      joystickX: 80, joystickY: -50, scrollPct: 75, voicePct: 60, sfxTrigger: "impact_sfx",
    });
    expect(report.status).toBe("ok");
    expect(report.summaryValues).toMatchObject({ x: "0.8", y: "-0.5", scrollPct: 75, sfxTrigger: "impact_sfx" });
    expect(report.jsonPreview).toContain("impact_sfx");
  });

  it("이름·설명·요약 문구는 예시 데이터로 실행했다고만 말하고 사용자 컷·레이어에 반영했다고 하지 않는다", async () => {
    for (const loaderId of EXPANDED_ENGINE_SAMPLE_ADAPTER_IDS) {
      const adapter = getExpandedEngineSampleAdapter(loaderId);
      expect(adapter, loaderId).toBeDefined();
      if (!adapter) continue;
      expect(`${adapter.title[1]} ${adapter.description[1]}`, loaderId).not.toMatch(CLAIMS_APPLIED);
      expect(adapter.description[1], loaderId).toMatch(/예시/u);
      const report = runExpandedEngineSampleAdapter(loaderId, await loadEngine(loaderId));
      expect(report.summary?.[1] ?? "", loaderId).not.toMatch(CLAIMS_APPLIED);
    }
  }, 20_000);

  it("어댑터가 없는 도구나 실행 중 예외는 오류 보고로 돌려준다", () => {
    const missing = runExpandedEngineSampleAdapter("head-mixer-3d-panel", {});
    expect(missing).toMatchObject({ status: "error", invokedExportName: null, summary: null });
    const thrown = runExpandedEngineSampleAdapter("patchmatch-inpaint-engine", {});
    expect(thrown.status).toBe("error");
    expect(thrown.errorMessage).toBeTruthy();
  });

  it("어댑터 소스는 800줄 이하이고 저장소·이벤트에 쓰는 코드와 금지 패턴이 없다", () => {
    const src = readFileSync(resolve(__dirname, "./studio-expanded-tool-sample-adapters.ts"), "utf8");
    expect(src.split("\n").length).toBeLessThanOrEqual(800);
    expect(src).not.toMatch(/\.setItem\(|\.removeItem\(|dispatchEvent\(|writeExpandedLiveWorkspace|commitExpandedLiveWorkspace/u);
    expect(src).not.toContain("@ts-ignore");
    expect(src).not.toContain("@ts-nocheck");
    expect(src).not.toContain("eslint-disable");
    expect(src).not.toMatch(/:\s*any\b/u);
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });
});
