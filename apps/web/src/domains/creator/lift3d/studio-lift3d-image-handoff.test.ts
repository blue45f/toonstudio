// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest";

import { createPanelImportRights } from "@toonstudio/contracts/panel-import-rights";

import {
  STUDIO_LIFT3D_HANDOFF_MAX_BYTES,
  STUDIO_LIFT3D_HANDOFF_QUERY_KEY,
  clearStudioLift3dImageHandoffsForTests,
  consumeStudioLift3dImageHandoff,
  peekStudioLift3dImageHandoff,
  registerStudioLift3dImageHandoff,
  studioLift3dImageHandoffHref,
} from "./studio-lift3d-image-handoff";

beforeEach(clearStudioLift3dImageHandoffsForTests);

describe("studio-lift3d-image-handoff", () => {
  it("5분 TTL 메모리 Map에 보관하고 단 한 번만 소비한다", () => {
    const file = new File([new Uint8Array([1, 2, 3])], "hero.png", { type: "image/png" });
    const sourceRights = createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-27T10:00:00.000Z",
      source: { fileName: "hero.png", mimeType: "image/png", sizeBytes: 3, width: 64, height: 64, sha256: "a".repeat(64) },
    });
    const handoff = registerStudioLift3dImageHandoff({ file, subject: "character", sourceRights }, 1_000);

    expect(studioLift3dImageHandoffHref(handoff)).toBe(
      `/studio/lift3d?${STUDIO_LIFT3D_HANDOFF_QUERY_KEY}=${handoff.token}&subject=character`,
    );
    expect(peekStudioLift3dImageHandoff(handoff.token, 1_001)?.sourceRights).toEqual(sourceRights);
    expect(consumeStudioLift3dImageHandoff(handoff.token, 1_002)?.file).toBe(file);
    expect(consumeStudioLift3dImageHandoff(handoff.token, 1_003)).toBeNull();
  });

  it("5분이 지나면 만료되고, 지원하지 않는 MIME이나 크기 초과 파일은 거부한다", () => {
    const png = new File([new Uint8Array([1])], "prop.webp", { type: "image/webp" });
    const handoff = registerStudioLift3dImageHandoff({ file: png }, 2_000);
    expect(peekStudioLift3dImageHandoff(handoff.token, handoff.expiresAt)).toBeNull();

    const svg = new File(["<svg/>"], "vector.svg", { type: "image/svg+xml" });
    expect(() => registerStudioLift3dImageHandoff({ file: svg })).toThrow("PNG, JPEG, WebP");

    const huge = new File([new Uint8Array(STUDIO_LIFT3D_HANDOFF_MAX_BYTES + 1)], "big.png", { type: "image/png" });
    expect(() => registerStudioLift3dImageHandoff({ file: huge })).toThrow("16MB");
  });
});
