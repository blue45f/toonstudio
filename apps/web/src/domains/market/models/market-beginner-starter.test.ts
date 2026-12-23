// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  loadSavedMarketBeginnerGoal,
  MARKET_BEGINNER_GOAL_STORAGE_KEY,
  saveMarketBeginnerGoal,
} from "./market-beginner-starter";

afterEach(() => window.localStorage.clear());

describe("마켓 첫 목적 저장", () => {
  it("로컬 저장 복원과 초기화를 안전하게 처리한다", () => {
    expect(loadSavedMarketBeginnerGoal()).toBeNull();
    saveMarketBeginnerGoal("safe-free");
    expect(window.localStorage.getItem(MARKET_BEGINNER_GOAL_STORAGE_KEY)).toBe("safe-free");
    expect(loadSavedMarketBeginnerGoal()).toBe("safe-free");
    saveMarketBeginnerGoal(null);
    expect(loadSavedMarketBeginnerGoal()).toBeNull();
  });
});
