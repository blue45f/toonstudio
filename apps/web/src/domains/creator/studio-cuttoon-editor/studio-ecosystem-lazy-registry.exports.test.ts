// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  STUDIO_ECOSYSTEM_LAZY_ENTRIES,
  getEcosystemLazyEntry,
  isDeferredEcosystemModule,
  loadEcosystemModule,
} from "./studio-ecosystem-lazy-registry";
import { executeLiveEngineSample } from "./studio-expanded-tool-engine-runner";

// 지연 레지스트리의 대표 내보내기 이름은 실제로 불러온 모듈에 있는 함수·컴포넌트여야 한다(REA 14회차). 예전에는 80건 중
// 41건이 모듈에 없는 이름이었고(음성 엔진의 buildNeuralVoiceLipsyncTimeline 등), 패키지 엔진 2건은 그 기능을 내보내지 않는
// 패키지 루트를 불러왔다.

describe("확장 생태계 지연 레지스트리 대표 내보내기", () => {
  it("81개 항목 모두 대표 내보내기가 불러온 모듈에 함수로 있다", async () => {
    const missing: string[] = [];
    for (const entry of STUDIO_ECOSYSTEM_LAZY_ENTRIES) {
      const mod = await loadEcosystemModule(entry.id);
      if (isDeferredEcosystemModule(mod)) {
        missing.push(`${entry.id}: 지연 모듈`);
        continue;
      }
      if (typeof mod[entry.primaryExportName] !== "function") missing.push(`${entry.id}: ${entry.primaryExportName}`);
    }
    expect(STUDIO_ECOSYSTEM_LAZY_ENTRIES).toHaveLength(81);
    expect(missing).toEqual([]);
  }, 60_000);

  it("modulePath는 동적 import 경로와 같다", () => {
    const source = readFileSync(resolve(__dirname, "./studio-ecosystem-lazy-registry.ts"), "utf8");
    const pairs = [...source.matchAll(/\n\s+"([^"]+)", "([A-Za-z0-9_]+)",\n\s+\(\) => import\("([^"]+)"\)\)/gu)];
    expect(pairs).toHaveLength(81);
    for (const [, modulePath, exportName, specifier] of pairs) expect(specifier, exportName).toBe(modulePath);
  });

  it("음성·딥펜·캐릭터 슬롯 엔진은 그 기능을 담은 모듈과 함수를 가리킨다", () => {
    expect(getEcosystemLazyEntry("neural-voice-lipsync-engine")).toMatchObject({
      modulePath: "../motion-webtoon/voice-director/studio-neural-voice-lipsync-timeline",
      primaryExportName: "buildVoiceDirectorTimeline",
    });
    expect(getEcosystemLazyEntry("dip-pen-impasto-package")).toMatchObject({
      modulePath: "@toonstudio/studio-brush-platform/impasto-oil-window",
      primaryExportName: "evaluateDipPenRailroadingProfile",
    });
    expect(getEcosystemLazyEntry("shaper-15-slot-package")).toMatchObject({
      modulePath: "@toonstudio/studio-project-model/character-slots",
      primaryExportName: "validateShaperSlotAssignment",
    });
  });

  it("딥펜·캐릭터 15슬롯 패키지 엔진의 예시 실행은 이제 그 기능의 함수를 부른다(예전에는 패키지 루트의 다른 함수)", async () => {
    const expected = [
      ["dip-pen-impasto-package", "createImpastoOilCarry"],
      ["shaper-15-slot-package", "allShaperVocabularyPresetIds"],
    ] as const;
    for (const [loaderId, exportName] of expected) {
      const mod = await loadEcosystemModule(loaderId);
      if (isDeferredEcosystemModule(mod)) throw new Error(`${loaderId}: 지연 모듈이라 실행할 수 없어요`);
      const report = executeLiveEngineSample(loaderId, mod, getEcosystemLazyEntry(loaderId)?.primaryExportName);
      expect(report, loaderId).toMatchObject({ status: "ok", invokedExportName: exportName });
    }
  });
});
