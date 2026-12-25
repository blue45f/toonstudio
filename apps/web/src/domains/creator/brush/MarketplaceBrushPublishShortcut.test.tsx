// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { findStoredBrushSnapshotForMarketplace } from "../assets/marketplace-brush-publish-snapshot";
import { MarketplaceBrushPublishShortcut } from "../MarketplaceBrushPublishShortcut";
import {
  consumeCreatorMarketplaceAuthoringHandoff,
  createCreatorMarketplaceAuthoringDraft,
  createCreatorMarketplaceBrushEngineNode,
  loadCreatorMarketplaceAuthoringDraft,
  saveCreatorMarketplaceAuthoringDraft,
} from "@/shared/lib/creator-marketplace-authoring-workshop";

function createStorage(entries: Readonly<Record<string, string>>): Storage {
  const keys = Object.keys(entries);
  return {
    get length() {
      return keys.length;
    },
    clear() {},
    getItem(key: string) {
      return entries[key] ?? null;
    },
    key(index: number) {
      return keys[index] ?? null;
    },
    removeItem() {},
    setItem() {},
  };
}

afterEach(() => {
  cleanup();
});

describe("MarketplaceBrushPublishShortcut", () => {
  it("selects the richest brush snapshot without depending on storage order", () => {
    const storage = createStorage({
      "studio-brush-light": JSON.stringify({ name: "Simple", brushTip: { size: 12 } }),
      unrelated: JSON.stringify({ enginePrograms: [{ id: "ignored" }] }),
      "studio-brush-rich": JSON.stringify({
        name: "Layered watercolor",
        enginePrograms: [{ id: "wet" }, { id: "grain" }],
        dualBrush: { enabled: true },
        grain: { scale: 0.8 },
        pressureCurve: [0, 0.4, 1],
      }),
    });

    expect(findStoredBrushSnapshotForMarketplace(storage)).toEqual({
      name: "Layered watercolor",
      enginePrograms: [{ id: "wet" }, { id: "grain" }],
      dualBrush: { enabled: true },
      grain: { scale: 0.8 },
      pressureCurve: [0, 0.4, 1],
    });
  });

  it("ignores malformed, unrelated, and blocked storage entries", () => {
    const storage = createStorage({
      "studio-brush-broken": "{broken",
      analytics: JSON.stringify({ enginePrograms: [{ id: "not-a-brush-cache" }] }),
    });
    expect(findStoredBrushSnapshotForMarketplace(storage)).toBeNull();

    const blockedStorage = {
      get length(): number {
        throw new DOMException("Blocked", "SecurityError");
      },
      key(): string | null {
        throw new DOMException("Blocked", "SecurityError");
      },
      getItem(): string | null {
        throw new DOMException("Blocked", "SecurityError");
      },
    };
    expect(findStoredBrushSnapshotForMarketplace(blockedStorage)).toBeNull();
  });

  it("skips one inaccessible cache entry and keeps scanning", () => {
    const entries = createStorage({
      "studio-brush-blocked": JSON.stringify({ enginePrograms: [{ id: "blocked" }] }),
      "studio-brush-safe": JSON.stringify({
        enginePrograms: [{ id: "safe" }],
        dualBrush: { enabled: true },
      }),
    });
    const storage = {
      ...entries,
      getItem(key: string) {
        if (key === "studio-brush-blocked") {
          throw new DOMException("Blocked", "SecurityError");
        }
        return entries.getItem(key);
      },
    } as Storage;

    expect(findStoredBrushSnapshotForMarketplace(storage)).toEqual({
      enginePrograms: [{ id: "safe" }],
      dualBrush: { enabled: true },
    });
  });

  it("exposes a stable accessible publishing action and recovers after a provider error", async () => {
    render(
      <MarketplaceBrushPublishShortcut
        snapshotProvider={() => {
          throw new Error("현재 브러시를 읽지 못했습니다.");
        }}
      />,
    );

    const button = screen.getByTestId("brush-studio-marketplace-publish") as HTMLButtonElement;
    expect(button.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("status").textContent).toContain("현재 브러시 원본을 그대로 보존해 등록해요.");

    fireEvent.click(button);
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("현재 브러시를 읽지 못했습니다.");
      expect(button.getAttribute("aria-busy")).toBe("false");
      expect(button.disabled).toBe(false);
    });
  });

  it("merges edited brush snapshot into matching workshop draft, preserves engineNodes and deterministicSeed, and honors /market/publish returnTo without nesting", async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const customEngineNodes = [
      {
        ...createCreatorMarketplaceBrushEngineNode("watercolor-diffusion"),
        id: "workshop_node_1",
        name: "Custom Watercolor Pass",
      },
    ];
    const existing = {
      ...createCreatorMarketplaceAuthoringDraft("brush"),
      id: "draft_existing_1",
      resumeToken: "resume_existing_1",
      title: "내 웹툰 G펜",
      summary: "선명한 필압의 연재용 G펜 요약입니다.",
      brush: {
        ...createCreatorMarketplaceAuthoringDraft("brush").brush,
        engineNodes: customEngineNodes,
        deterministicSeed: 4242,
      },
      media: [{ id: "m-1", kind: "cover" as const, name: "cover.png", alt: "G펜 커버" }],
      release: {
        mode: "update" as const,
        version: "1.2.0",
        previousResourceId: "prev-res-1",
        changelog: "필압 보정 개선",
        migrationNotes: "",
        breaking: false,
      },
      rights: {
        license: "toonstudio-standard",
        commercialUse: true,
        redistribution: false,
        aiTrainingAllowed: false,
        containsThirdPartyContent: false,
        thirdPartyAttribution: "",
        originalWorkAttested: true,
        previewRightsAttested: true,
      },
    };
    saveCreatorMarketplaceAuthoringDraft(existing);

    const assign = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        origin: "https://studio.test",
        pathname: "/studio",
        search: "?workspace=brush-studio&marketAuthoring=resume_existing_1&returnTo=%2Fmarket%2Fpublish%3Ftab%3Dbrush&intent=edit-market-brush",
        assign,
      },
    });

    try {
      const editedSnapshot = {
        name: "Edited GPen",
        brushId: "gpen",
        strokeWidth: 9,
        brushDynamics: { pressure: 0.7 },
      };
      render(<MarketplaceBrushPublishShortcut snapshotProvider={() => editedSnapshot} />);
      fireEvent.click(screen.getByTestId("brush-studio-marketplace-publish"));

      await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
      const nextHref = assign.mock.calls[0]?.[0] as string;
      const parsed = new URL(nextHref, "https://studio.test");
      expect(parsed.pathname).toBe("/market/publish");
      expect(parsed.searchParams.get("tab")).toBe("brush");
      expect(parsed.searchParams.get("source")).toBe("brush-studio");
      expect(parsed.searchParams.get("resume")).toBe("resume_existing_1");
      expect(parsed.searchParams.has("returnTo")).toBe(false);

      const saved = loadCreatorMarketplaceAuthoringDraft();
      expect(saved).not.toBeNull();
      expect(saved?.id).toBe("draft_existing_1");
      expect(saved?.resumeToken).toBe("resume_existing_1");
      expect(saved?.summary).toBe("선명한 필압의 연재용 G펜 요약입니다.");
      expect(saved?.media).toHaveLength(1);
      expect(saved?.release.previousResourceId).toBe("prev-res-1");
      expect(saved?.rights.originalWorkAttested).toBe(true);
      expect(saved?.brush.engineNodes).toEqual(customEngineNodes);
      expect(saved?.brush.deterministicSeed).toBe(4242);
      expect(saved?.brush.originalSnapshot).toEqual(editedSnapshot);
      expect(saved?.source.studioSnapshot).toEqual(editedSnapshot);
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
    }
  });

  it("does not corrupt an existing non-brush draft in localStorage", async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const paletteDraft = {
      ...createCreatorMarketplaceAuthoringDraft("palette"),
      id: "draft_palette_1",
      resumeToken: "resume_palette_1",
      title: "노을 팔레트",
      summary: "기존 팔레트 초안은 건드리지 않아야 해요.",
    };
    saveCreatorMarketplaceAuthoringDraft(paletteDraft);

    const assign = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        origin: "https://studio.test",
        pathname: "/studio",
        search: "?workspace=brush-studio&marketAuthoring=resume_palette_1",
        assign,
      },
    });

    try {
      render(<MarketplaceBrushPublishShortcut snapshotProvider={() => ({ name: "Fresh Ink" })} />);
      fireEvent.click(screen.getByTestId("brush-studio-marketplace-publish"));
      await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));

      const stored = loadCreatorMarketplaceAuthoringDraft();
      expect(stored?.kind).toBe("palette");
      expect(stored?.id).toBe("draft_palette_1");
      expect(stored?.title).toBe("노을 팔레트");

      const handoff = consumeCreatorMarketplaceAuthoringHandoff();
      expect(handoff?.kind).toBe("brush");
      expect(handoff?.id).not.toBe("draft_palette_1");
      expect(handoff?.title).toBe("Fresh Ink");
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
    }
  });

  it("does not hijack an unrelated brush draft when marketAuthoring is missing or mismatched", async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const oldBrushDraft = {
      ...createCreatorMarketplaceAuthoringDraft("brush"),
      id: "draft_old_brush",
      resumeToken: "resume_old_brush",
      title: "오래된 브러시 초안",
    };
    saveCreatorMarketplaceAuthoringDraft(oldBrushDraft);

    const assign = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        origin: "https://studio.test",
        pathname: "/studio",
        search: "?workspace=brush-studio",
        assign,
      },
    });

    try {
      render(<MarketplaceBrushPublishShortcut snapshotProvider={() => ({ name: "Standalone Pen" })} />);
      fireEvent.click(screen.getByTestId("brush-studio-marketplace-publish"));
      await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));

      const stored = loadCreatorMarketplaceAuthoringDraft();
      expect(stored?.id).toBe("draft_old_brush");
      expect(stored?.title).toBe("오래된 브러시 초안");

      const handoff = consumeCreatorMarketplaceAuthoringHandoff();
      expect(handoff?.kind).toBe("brush");
      expect(handoff?.id).not.toBe("draft_old_brush");
      expect(handoff?.resumeToken).not.toBe("resume_old_brush");
      expect(handoff?.title).toBe("Standalone Pen");
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
    }
  });

  it("ignores non-/market/publish returnTo paths and routes cleanly to /market/publish workshop", async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    const assign = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        origin: "https://studio.test",
        pathname: "/studio",
        search: "?workspace=brush-studio&returnTo=%2Fmarket%2Fresource%2F123",
        assign,
      },
    });

    try {
      render(<MarketplaceBrushPublishShortcut snapshotProvider={() => ({ name: "Clean Return Pen" })} />);
      fireEvent.click(screen.getByTestId("brush-studio-marketplace-publish"));
      await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));

      const nextHref = assign.mock.calls[0]?.[0] as string;
      const parsed = new URL(nextHref, "https://studio.test");
      expect(parsed.pathname).toBe("/market/publish");
      expect(parsed.searchParams.get("section")).toBe("workshop");
      expect(parsed.searchParams.get("source")).toBe("brush-studio");
      expect(parsed.searchParams.get("resume")).toBeTruthy();
      expect(parsed.searchParams.get("returnTo")).toBe("/studio?workspace=brush-studio");
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
    }
  });
});
