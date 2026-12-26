import { afterEach, describe, expect, it, vi } from "vitest";

import { Studio3dGenerationService } from "../modules/studio-ai/studio-3d-generation.service";
import {
  operatorAiFundingEnabled,
  rejectOperatorFundedAi,
  rejectUnavailableFreeAiPool,
  sharedFreeAiPoolEnabled,
} from "./user-funded-ai-policy";

const database = vi.hoisted(() => ({ url: "postgresql://127.0.0.1:9/ai_policy", readPool: vi.fn() }));
vi.mock("../platform/database", () => ({
  get dbPool() {
    database.readPool();
    return { options: { connectionString: database.url } };
  },
}));

async function expectOperator3dKeyHidden() {
  database.readPool.mockClear();
  vi.stubEnv("DATABASE_URL", database.url);
  vi.stubEnv("HYPER3D_API_KEY", "operator-key-must-not-run");
  expect(new Studio3dGenerationService().status()).toMatchObject({ configured: false, durable: true });
  // 상태 확인만으로 DB 모듈을 비동기로 불러오면 테스트 종료 시점과 경합한다.
  await vi.dynamicImportSettled();
  expect(database.readPool).not.toHaveBeenCalled();
}

describe("user-funded AI product policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed outside the test harness", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(operatorAiFundingEnabled()).toBe(false);
    expect(() => rejectOperatorFundedAi()).toThrow(/운영측 AI 생성은 비활성화/u);
  });

  it("does not let the shared free text pool enable operator-funded media or 3D", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STUDIO_AI_FREE_POOL_ENABLED", "true");

    expect(sharedFreeAiPoolEnabled()).toBe(true);
    expect(() => rejectUnavailableFreeAiPool()).not.toThrow();
    expect(operatorAiFundingEnabled()).toBe(false);
    expect(() => rejectOperatorFundedAi()).toThrow(/운영측 AI 생성은 비활성화/u);
    await expectOperator3dKeyHidden();
  });

  it("does not advertise an operator 3D key in product environments", async () => {
    vi.stubEnv("NODE_ENV", "development");
    await expectOperator3dKeyHidden();
  });

  it("keeps the legacy provider seam only for regression tests", () => {
    vi.stubEnv("NODE_ENV", "test");
    expect(operatorAiFundingEnabled()).toBe(true);
    expect(() => rejectOperatorFundedAi()).not.toThrow();
  });
});
