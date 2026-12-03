// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  BG3D_CHARACTER_HANDOFF_STORAGE_KEY,
  clearPendingCharacterShaperHandoff,
  normalizeCharacterShaperHandoff,
  readPendingCharacterShaperHandoff,
  writeCharacterShaperDockHandoff,
} from "./studio-bg3d-character-handoff";

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  window.sessionStorage.clear();
});

describe("studio-bg3d-character-handoff", () => {
  it("maps unified character shaper bodyBaseId and clamps bounds safely", () => {
    const mapped = normalizeCharacterShaperHandoff({
      schema: "toonstudio.character-shaper-handoff/1",
      bodyBaseId: "rofan-duke",
      metricHeightMeters: 1.88,
      proportions: { headRatio: 8.5 },
      exportSpec: { handDofCount: 15 },
      checksum: "chk-1",
    });

    expect(mapped).toMatchObject({
      bodyBaseId: "rofan-duke",
      archetype: "northern-duke-85head",
      metricHeightMeters: 1.88,
      headRatio: 8.5,
      handDofCount: 15,
      checksum: "chk-1",
    });
  });

  it("writes from CharacterShaperOutputDock, restores in BG3D, and clears after placement", () => {
    const written = writeCharacterShaperDockHandoff({
      modelName: "아틀리에 기본 여주",
      bodyBaseId: "rofan-noble",
      headRatio: 7.6,
      metricHeightMeters: 1.66,
    });
    expect(window.sessionStorage.getItem(BG3D_CHARACTER_HANDOFF_STORAGE_KEY)).toBeTruthy();
    expect(readPendingCharacterShaperHandoff()).toMatchObject({
      archetype: "rofan-princess-75head",
      labelKo: "아틀리에 기본 여주",
      headRatio: 7.6,
      metricHeightMeters: 1.66,
      checksum: written.checksum,
    });

    clearPendingCharacterShaperHandoff();
    expect(readPendingCharacterShaperHandoff()).toBeNull();
  });
});
