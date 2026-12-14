// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

const AUX_KEY = "toonstudio-unified-ai-aux-v1";
const LEGACY_KEY = "toonstudio-studio-ai-settings";
const HYPER3D_FIXTURE = "fixture-hyper3d-value";
const THREE_D_FIXTURES = { tripoApiKey: "fixture-tripo-value", meshyApiKey: "fixture-meshy-value", varcoApiKey: "fixture-varco-value" };
const RUNTIME_FIXTURE = "fixture-runtime-value";

beforeEach(() => {
  sessionStorage.clear();
  vi.resetModules();
});

describe("unified AI secret storage", () => {
  it("keeps auxiliary credentials in memory only", async () => {
    const module = await import("./unified-ai-settings");
    module.saveUnifiedAiAuxSettings({
      ...module.DEFAULT_UNIFIED_AI_AUX_SETTINGS,
      ...THREE_D_FIXTURES,
      hyper3dApiKey: HYPER3D_FIXTURE,
      creatorRuntimeBaseUrl: "https://runtime.example.com",
      creatorRuntimeToken: RUNTIME_FIXTURE,
      creatorRuntimeOwner: "creator-device",
    });

    expect(module.getUnifiedAiAuxSettings()).toMatchObject({
      ...THREE_D_FIXTURES,
      hyper3dApiKey: HYPER3D_FIXTURE,
      creatorRuntimeToken: RUNTIME_FIXTURE,
    });
    const persisted = sessionStorage.getItem(AUX_KEY) ?? "";
    expect(persisted).toContain("https://runtime.example.com");
    expect(persisted).not.toContain(HYPER3D_FIXTURE);
    expect(persisted).not.toContain(RUNTIME_FIXTURE);
    for (const secret of Object.values(THREE_D_FIXTURES)) expect(persisted).not.toContain(secret);
  });

  it("locks volatile credentials on page lifecycle boundaries", async () => {
    const module = await import("./unified-ai-settings");
    module.saveUnifiedAiAuxSettings({
      ...module.DEFAULT_UNIFIED_AI_AUX_SETTINGS,
      ...THREE_D_FIXTURES,
      hyper3dApiKey: HYPER3D_FIXTURE,
      creatorRuntimeBaseUrl: "https://runtime.example.com",
      creatorRuntimeToken: RUNTIME_FIXTURE,
      creatorRuntimeOwner: "creator-device",
    });

    globalThis.dispatchEvent(new Event("pagehide"));

    expect(module.getUnifiedAiAuxSettings()).toMatchObject({
      hyper3dApiKey: "",
      tripoApiKey: "",
      meshyApiKey: "",
      varcoApiKey: "",
      creatorRuntimeToken: "",
      creatorRuntimeBaseUrl: "https://runtime.example.com",
      creatorRuntimeOwner: "creator-device",
    });
  });

  it("migrates previously persisted credentials into memory and scrubs storage", async () => {
    sessionStorage.setItem(AUX_KEY, JSON.stringify({
      version: 1,
      ...THREE_D_FIXTURES,
      hyper3dApiKey: HYPER3D_FIXTURE,
      creatorRuntimeBaseUrl: "https://runtime.example.com",
      creatorRuntimeToken: RUNTIME_FIXTURE,
      creatorRuntimeOwner: "creator-device",
    }));
    sessionStorage.setItem(LEGACY_KEY, JSON.stringify({
      apiKey: "fixture-legacy-value",
      baseUrl: "https://openrouter.ai/api/v1",
    }));

    const module = await import("./unified-ai-settings");

    expect(module.getUnifiedAiAuxSettings().hyper3dApiKey).toBe(HYPER3D_FIXTURE);
    expect(module.loadOpenAiCompatibleSettings().apiKey).toBe("fixture-legacy-value");
    expect(sessionStorage.getItem(AUX_KEY)).not.toContain(HYPER3D_FIXTURE);
    expect(sessionStorage.getItem(AUX_KEY)).not.toContain(RUNTIME_FIXTURE);
    expect(module.getUnifiedAiAuxSettings()).toMatchObject(THREE_D_FIXTURES);
    for (const secret of Object.values(THREE_D_FIXTURES)) expect(sessionStorage.getItem(AUX_KEY)).not.toContain(secret);
    expect(sessionStorage.getItem(LEGACY_KEY)).not.toContain("fixture-legacy-value");
  });
});
