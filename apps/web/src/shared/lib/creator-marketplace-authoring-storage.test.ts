// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY,
  authoringDraftStorageKey,
  createCreatorMarketplaceAuthoringDraft,
  discardGuestCreatorMarketplaceAuthoringDraft,
  hasGuestCreatorMarketplaceAuthoringDraft,
  importGuestCreatorMarketplaceAuthoringDraft,
  loadCreatorMarketplaceAuthoringDraft,
  saveCreatorMarketplaceAuthoringDraft,
} from "./creator-marketplace-authoring-workshop";

describe("creator-marketplace-authoring-storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("scopes drafts separately for guest and authenticated users without auto-bleeding", () => {
    const guestDraft = { ...createCreatorMarketplaceAuthoringDraft("brush"), title: "게스트 브러시" };
    const userDraft = { ...createCreatorMarketplaceAuthoringDraft("palette"), title: "계정 팔레트" };

    saveCreatorMarketplaceAuthoringDraft(guestDraft, "guest");
    saveCreatorMarketplaceAuthoringDraft(userDraft, "user-a");

    expect(loadCreatorMarketplaceAuthoringDraft("guest")?.title).toBe("게스트 브러시");
    expect(loadCreatorMarketplaceAuthoringDraft("user-a")?.title).toBe("계정 팔레트");
    expect(loadCreatorMarketplaceAuthoringDraft("user-b")).toBeNull();
    expect(hasGuestCreatorMarketplaceAuthoringDraft()).toBe(true);
  });

  it("reads legacy unscoped guest draft and supports explicit import or discard", () => {
    const legacy = { ...createCreatorMarketplaceAuthoringDraft("brush"), title: "레거시 초안" };
    window.localStorage.setItem(CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY, JSON.stringify(legacy));

    expect(hasGuestCreatorMarketplaceAuthoringDraft()).toBe(true);
    expect(loadCreatorMarketplaceAuthoringDraft("guest")?.title).toBe("레거시 초안");
    expect(loadCreatorMarketplaceAuthoringDraft("user-a")).toBeNull();

    const imported = importGuestCreatorMarketplaceAuthoringDraft("user-a");
    expect(imported?.title).toBe("레거시 초안");
    expect(loadCreatorMarketplaceAuthoringDraft("user-a")?.title).toBe("레거시 초안");
    expect(hasGuestCreatorMarketplaceAuthoringDraft()).toBe(false);
    expect(window.localStorage.getItem(CREATOR_MARKETPLACE_AUTHORING_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(authoringDraftStorageKey("guest"))).toBeNull();

    saveCreatorMarketplaceAuthoringDraft(legacy, "guest");
    expect(discardGuestCreatorMarketplaceAuthoringDraft()).toBe(true);
    expect(hasGuestCreatorMarketplaceAuthoringDraft()).toBe(false);
  });
});
