import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { buildCanonicalBrushSnapshotFromMarketInput } from "./market-canonical-payload";
import {
  authoritativeMarketCacheKey,
  authoringUpdateResourceId,
  marketAuthorityErrorMessage,
  parseAuthoritativeMarketManifest,
} from "./market-authority";

import { canonicalizeCreatorMarketplaceJson } from "@/shared/lib/creator-marketplace-resource-contract";

const VALID_MANIFEST = {
  schemaVersion: 1,
  packageId: "community/template/authority-test",
  name: "권한 경계 템플릿",
  description: "서버 게시 검증 테스트",
  releaseNotes: "첫 공개",
  kind: "template",
  resourceVersion: "1.0.0",
  minimumStudioVersion: "1.0.0",
  tags: ["테스트"],
  license: "cc0-1.0",
  attributionText: "",
  containsAi: false,
  rightsConfirmed: true,
  provenance: { origin: "original", authoredByPublisher: true },
  compatibility: { engines: ["canvas2d"] },
  entries: [
    {
      id: "template/authority-test",
      kind: "template",
      name: "권한 경계 템플릿",
      delivery: {
        mode: "builtin-ref",
        runtimeRef: "studio-scene-template:authority-test",
        byteSize: 0,
        sha256: "0".repeat(64),
      },
    },
  ],
} as const;

const BRUSH_AUTHORING_ENVELOPE = {
  format: "toonstudio.creator-marketplace-authoring",
  schemaVersion: 2,
  resource: {
    draftId: "draft-brush-authority-test",
    kind: "brush",
    title: "한글 잉크 브러시",
    summary: "빠른 선과 필압 선화를 위한 브러시",
    description: "Brush Studio 원본 엔진 프로그램을 보존한 테스트 저작 초안입니다.",
    tags: ["선화", "잉크", "필압"],
  },
  source: {
    mode: "brush-studio",
    name: "한글 잉크 브러시",
    studioSnapshot: {
      presetId: "brush-studio-authority-test",
      renderer: "perfect-freehand",
      settings: { size: 12, opacity: 1 },
    },
  },
  brush: {
    deterministicSeed: 1207,
    presetFamily: "inking",
    intendedUse: ["inking"],
    engineNodes: [{ id: "engine-1", engine: "solid-path", enabled: true }],
    enginePrograms: [{ id: "native-program-1", backend: "canvas2d" }],
    studioSnapshot: {
      presetId: "brush-studio-authority-test",
      renderer: "perfect-freehand",
      settings: { size: 12, opacity: 1 },
    },
  },
  technical: {
    qualityScenarios: ["brush-fast-slow", "brush-pressure", "brush-crossing"],
    containsAi: false,
  },
  compatibility: {
    canvas2d: true,
    webgl2: true,
    webgpu: false,
    minAppVersion: "1.0.0",
  },
  media: [{
    id: "media-1",
    kind: "stroke-sheet",
    name: "필압 스트로크",
    alt: "빠른 선과 느린 필압 선 비교",
  }],
  bundle: [],
  release: {
    mode: "new",
    version: "1.2.0",
    changelog: "Brush Studio handoff 공개",
    migrationNotes: "",
    breaking: false,
  },
  rights: {
    license: "toonspectrum-standard",
    commercialUse: true,
    redistribution: false,
    aiTrainingAllowed: false,
    containsThirdPartyContent: false,
    thirdPartyAttribution: "",
    originalWorkAttested: true,
    previewRightsAttested: true,
  },
  reviewNotes: "",
} as const;

describe("market authority", () => {
  it("requires a complete server-publishable manifest", () => {
    expect(parseAuthoritativeMarketManifest(" ").state).toBe("empty");
    expect(parseAuthoritativeMarketManifest("{ invalid").state).toBe("invalid");
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...VALID_MANIFEST,
      rightsConfirmed: false,
    })).state).toBe("invalid");

    const parsed = parseAuthoritativeMarketManifest(JSON.stringify(VALID_MANIFEST));
    expect(parsed.state).toBe("valid");
    if (parsed.state === "valid") {
      expect(parsed.manifest.packageId).toBe(VALID_MANIFEST.packageId);
      expect(parsed.manifest.resourceVersion).toBe("1.0.0");
    }
  });

  it("converts a Brush Studio authoring envelope into a strict publish manifest", () => {
    const parsed = parseAuthoritativeMarketManifest(
      JSON.stringify(BRUSH_AUTHORING_ENVELOPE),
    );

    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    expect(parsed.manifest.schemaVersion).toBe(1);
    expect(parsed.manifest.kind).toBe("brush");
    expect(parsed.manifest.packageId).toMatch(/^community\/brush\/[0-9a-f]{32}$/u);
    expect(parsed.manifest.name).toBe("한글 잉크 브러시");
    expect(parsed.manifest.resourceVersion).toBe("1.2.0");
    expect(parsed.manifest.compatibility.engines).toEqual(["canvas2d", "webgl2"]);
    expect(parsed.message).toContain("서버 게시 준비 완료");

    const entry = parsed.manifest.entries[0];
    expect(entry?.kind).toBe("brush");
    expect(entry?.delivery.mode).toBe("portable-json");
    if (!entry || entry.delivery.mode === "builtin-ref") return;
    const expectedHash = createHash("sha256")
      .update(canonicalizeCreatorMarketplaceJson(entry.delivery.payload))
      .digest("hex");
    expect(entry.delivery.sha256).toBe(expectedHash);
    expect(entry.delivery.byteSize).toBeGreaterThan(0);
  });

  it("does not convert authoring envelopes without completed rights attestations", () => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: {
        ...BRUSH_AUTHORING_ENVELOPE.rights,
        previewRightsAttested: false,
      },
    }));

    expect(parsed.state).toBe("invalid");
    expect(parsed.message).toContain("권리");
  });

  it("does not silently publish unsupported authoring kinds", () => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: {
        ...BRUSH_AUTHORING_ENVELOPE.resource,
        kind: "3d",
      },
    }));

    expect(parsed.state).toBe("invalid");
    expect(parsed.message).toContain("자동 변환을 지원하지 않아요");
  });

  it("isolates authoritative cache entries from the legacy mixed cache generation", () => {
    const key = authoritativeMarketCacheKey(JSON.stringify({ limit: 12, sort: "newest" }));
    expect(key).toBe('authority:v2:{"limit":12,"sort":"newest"}');
  });

  it.each(["personal", "custom", "unknown"])("rejects unsupported authoring license %s without granting broader rights", (license) => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license },
    }));
    expect(parsed.state).toBe("invalid");
    expect(parsed.message).toContain("사용권");
  });

  it.each(["free", "commercial", "toonspectrum-standard", "cc0-1.0", "cc-by-4.0"])
  ("rejects commercial permission broadening for %s", (license) => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license, commercialUse: false,
        redistribution: true, attributionText: "Original artist" },
    })).state).toBe("invalid");
  });

  it.each(["cc0-1.0", "cc-by-4.0", "cc-by-nc-4.0"])
  ("rejects redistribution broadening for %s", (license) => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license, attributionText: "Original artist" },
    })).state).toBe("invalid");
  });

  it.each([
    ["free", "toonstudio-standard"],
    ["commercial", "toonstudio-standard"],
    ["toonspectrum-standard", "toonspectrum-standard"],
  ] as const)("preserves the explicit workshop standard rights for %s", (license, expected) => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license },
    }))).toMatchObject({ state: "valid", manifest: { license: expected } });
  });

  it("preserves toonstudio-standard license and still blocks commercial broadening", () => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "toonstudio-standard" },
    }))).toMatchObject({ state: "valid", manifest: { license: "toonstudio-standard" } });

    expect(parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "toonstudio-standard", commercialUse: false },
    })).state).toBe("invalid");
  });

  it("preserves full 17-key Studio brush snapshots from brush.studioSnapshot, brush.originalSnapshot, or source.studioSnapshot", () => {
    const fullSnapshot = {
      ...buildCanonicalBrushSnapshotFromMarketInput({
        presetFamily: "pencil",
        strokeWidth: 19,
        stabilizer: 6,
        color: "#223344",
      }),
      tipAngle: -42,
      tipRoundness: 0.45,
    };

    for (const patch of [
      {
        brush: { ...BRUSH_AUTHORING_ENVELOPE.brush, studioSnapshot: fullSnapshot },
        source: { ...BRUSH_AUTHORING_ENVELOPE.source, studioSnapshot: undefined },
      },
      {
        brush: { ...BRUSH_AUTHORING_ENVELOPE.brush, studioSnapshot: undefined, originalSnapshot: fullSnapshot },
        source: { ...BRUSH_AUTHORING_ENVELOPE.source, studioSnapshot: undefined },
      },
      {
        brush: { ...BRUSH_AUTHORING_ENVELOPE.brush, studioSnapshot: undefined },
        source: { ...BRUSH_AUTHORING_ENVELOPE.source, studioSnapshot: fullSnapshot },
      },
    ]) {
      const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
        ...BRUSH_AUTHORING_ENVELOPE,
        ...patch,
      }));
      expect(parsed.state).toBe("valid");
      if (parsed.state !== "valid") return;
      const entry = parsed.manifest.entries[0];
      expect(entry?.delivery.mode).toBe("portable-json");
      if (!entry || entry.delivery.mode === "builtin-ref") return;
      const snapshot = entry.delivery.payload.definition.snapshot as Record<string, unknown>;
      expect(Object.keys(snapshot).length).toBeGreaterThanOrEqual(17);
      expect(snapshot.brushId).toBe("pencil-2b");
      expect(snapshot.strokeWidth).toBe(19);
      expect(snapshot.stabilizer).toBe(6);
      expect(snapshot.tipAngle).toBe(-42);
      expect(snapshot.tipRoundness).toBe(0.45);
    }
  });

  it("sanitizes colons in sourcePresetId so V6/catalog brush snapshots pass portable payload inspection", () => {
    const colonSnapshot = {
      ...buildCanonicalBrushSnapshotFromMarketInput({
        presetFamily: "gpen",
        strokeWidth: 8,
        stabilizer: 4,
      }),
      sourcePresetId: "v6:catalog:gpen-pro",
    };
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      brush: { ...BRUSH_AUTHORING_ENVELOPE.brush, studioSnapshot: colonSnapshot },
      source: { ...BRUSH_AUTHORING_ENVELOPE.source, studioSnapshot: undefined },
    }));
    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    const entry = parsed.manifest.entries[0];
    expect(entry?.delivery.mode).toBe("portable-json");
    if (!entry || entry.delivery.mode === "builtin-ref") return;
    const snapshot = entry.delivery.payload.definition.snapshot as Record<string, unknown>;
    expect(snapshot.sourcePresetId).toBe("v6--catalog--gpen-pro");
  });

  it("converts workshop v2 palette envelopes with valid hex colors or canonical 5-color fallback", () => {
    const withColors = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-pal-1", kind: "palette", title: "노을 팔레트" },
      technical: { ...BRUSH_AUTHORING_ENVELOPE.technical, colors: ["#AA11BB", "#aa11bb", "invalid", "#123456"] },
    }));
    expect(withColors.state).toBe("valid");
    if (withColors.state === "valid") {
      expect(withColors.manifest.kind).toBe("palette");
      expect(withColors.manifest.packageId).toMatch(/^community\/palette\/[0-9a-f]{32}$/u);
      const entry = withColors.manifest.entries[0];
      expect(entry?.delivery.mode).toBe("portable-json");
      if (entry && entry.delivery.mode !== "builtin-ref") {
        expect(entry.delivery.mediaType).toBe("application/vnd.toonstudio.palette+json");
        expect(entry.delivery.payload.definition).toEqual({ colors: ["#aa11bb", "#123456"] });
      }
    }

    const fallback = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-pal-2", kind: "palette", title: "기본 팔레트" },
    }));
    expect(fallback.state).toBe("valid");
    if (fallback.state === "valid") {
      const entry = fallback.manifest.entries[0];
      if (entry && entry.delivery.mode !== "builtin-ref") {
        expect(entry.delivery.payload.definition).toEqual({
          colors: ["#1e2433", "#4c6ef5", "#f59f00", "#f8f9fa", "#e8590c"],
        });
      }
    }
  });

  it("converts workshop v2 tone and filter envelopes into canonical filter manifests", () => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-tone-1", kind: "tone", title: "빛줄기 톤" },
      technical: { ...BRUSH_AUTHORING_ENVELOPE.technical, filterEngine: "god-rays", filterStrength: 80, filterWarmth: 25 },
    }));
    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    expect(parsed.manifest.kind).toBe("filter");
    expect(parsed.manifest.packageId).toMatch(/^community\/filter\/[0-9a-f]{32}$/u);
    const entry = parsed.manifest.entries[0];
    expect(entry?.kind).toBe("filter");
    expect(entry?.delivery.mode).toBe("portable-json");
    if (!entry || entry.delivery.mode === "builtin-ref") return;
    expect(entry.delivery.mediaType).toBe("application/vnd.toonstudio.filter+json");
    expect(entry.delivery.payload.definition).toEqual({
      engine: "god-rays",
      values: { amount: 80, scale: 7, detail: 140, centerX: 50, centerY: 22 },
    });
  });

  it("converts workshop v2 template envelopes into builtin-ref studio-scene-template manifests", () => {
    const parsed = parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: "draft-tpl-1", kind: "template", title: "고백 컷 템플릿" },
      technical: { ...BRUSH_AUTHORING_ENVELOPE.technical, canvasPreset: "confession" },
    }));
    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    expect(parsed.manifest.kind).toBe("template");
    expect(parsed.manifest.packageId).toMatch(/^community\/template\/[0-9a-f]{32}$/u);
    const entry = parsed.manifest.entries[0];
    expect(entry?.kind).toBe("template");
    expect(entry?.delivery.mode).toBe("builtin-ref");
    if (!entry || entry.delivery.mode !== "builtin-ref") return;
    expect(entry.delivery.runtimeRef).toBe("studio-scene-template:confession");
    expect(entry.delivery.byteSize).toBe(0);
    expect(entry.delivery.sha256).toMatch(/^[0-9a-f]{64}$/u);
  });

  it("preserves explicit non-commercial rights and required attribution", () => {
    const rights = { ...BRUSH_AUTHORING_ENVELOPE.rights, license: "cc-by-nc-4.0",
      commercialUse: false, redistribution: true, attributionText: "Original artist" };
    expect(parseAuthoritativeMarketManifest(JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE, rights })))
      .toMatchObject({ state: "valid", manifest: { license: "cc-by-nc-4.0", attributionText: "Original artist" } });
    expect(parseAuthoritativeMarketManifest(JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE,
      rights: { ...rights, attributionText: "" } })).state).toBe("invalid");
  });

  it("keeps new package identity through renaming and separates same-title drafts", () => {
    const parse = (draftId: string, title: string) => parseAuthoritativeMarketManifest(JSON.stringify({
      ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId, title },
    }));
    const original = parse("draft-one", "같은 이름");
    const renamed = parse("draft-one", "바꾼 이름");
    const different = parse("draft-two", "같은 이름");
    expect(original.state).toBe("valid");
    expect(renamed.state).toBe("valid");
    expect(different.state).toBe("valid");
    expect(renamed.manifest?.packageId).toBe(original.manifest?.packageId);
    expect(different.manifest?.packageId).not.toBe(original.manifest?.packageId);
  });

  it("requires a stable draft ID instead of guessing new identity from the name", () => {
    expect(parseAuthoritativeMarketManifest(JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, draftId: undefined } })).state).toBe("invalid");
  });

  it("resolves an update to the exact server parent package instead of its editable title", () => {
    const id = "10000000-0000-4000-8000-000000000001";
    const envelope = JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE,
      resource: { ...BRUSH_AUTHORING_ENVELOPE.resource, title: "업데이트 이름" },
      release: { ...BRUSH_AUTHORING_ENVELOPE.release, mode: "update", previousResourceId: id } });
    const parent = { id, publisherId: "owner-a", packageId: "community/brush/original-package",
      kind: "brush", availability: "listed" } as const;
    expect(authoringUpdateResourceId(envelope)).toBe(id);
    expect(parseAuthoritativeMarketManifest(envelope).state).toBe("invalid");
    expect(parseAuthoritativeMarketManifest(envelope, { ...parent, id: "20000000-0000-4000-8000-000000000002" }).state).toBe("invalid");
    expect(parseAuthoritativeMarketManifest(envelope, { ...parent, kind: "template" }).state).toBe("invalid");
    expect(parseAuthoritativeMarketManifest(envelope, parent)).toMatchObject({ state: "valid",
      manifest: { packageId: parent.packageId, name: "업데이트 이름" } });
  });

  it.each(["", "{", "not-a-release-id"])("rejects invalid update identity %s", (previousResourceId) => {
    const source = JSON.stringify({ ...BRUSH_AUTHORING_ENVELOPE,
      release: { ...BRUSH_AUTHORING_ENVELOPE.release, mode: "update", previousResourceId } });
    expect(authoringUpdateResourceId(source)).toBeNull();
    expect(parseAuthoritativeMarketManifest(source).state).toBe("invalid");
  });

  it("keeps actionable server errors and falls back for opaque failures", () => {
    expect(marketAuthorityErrorMessage(new Error("게시 거절"), "fallback")).toBe("게시 거절");
    expect(marketAuthorityErrorMessage(null, "fallback")).toBe("fallback");
  });
});
