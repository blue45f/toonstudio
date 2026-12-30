import { describe, expect, it } from "vitest";

import { parseCompanionPairingQrUri } from "../companion/studio-remote-companion-pairing";
import { executeLiveEngineSample } from "./studio-expanded-tool-engine-runner";
import { isDeferredEcosystemModule, loadEcosystemModule, type StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";

async function preview(loaderId: StudioEcosystemLoaderId): Promise<unknown> {
  const loaded = await loadEcosystemModule(loaderId);
  if (isDeferredEcosystemModule(loaded)) throw new Error(loaderId);
  const result = executeLiveEngineSample(loaderId, loaded);
  expect(result.status).toBe("ok");
  expect(result.input).toBe("sample");
  return JSON.parse(result.jsonPreview);
}

describe("전문 도구 예시는 화면에 쓸 수 있는 값을 돌려준다", () => {
  it("휴대폰 연결 예시를 실제 세션을 만들지 않고 다시 읽을 수 있다", async () => {
    const data = await preview("remote-companion-pairing-engine");
    if (!data || typeof data !== "object" || !("qrUri" in data) || typeof data.qrUri !== "string") {
      throw new Error("QR 예시 값이 없어요.");
    }
    const ticket = parseCompanionPairingQrUri(data.qrUri);
    expect(ticket).toEqual({
      protocolVersion: 1, hostDeviceName: "ToonStudio", sessionId: "sample-session", pairingCode: "482910",
      issuedAtMs: 1_799_999_820_000, expiresAtMs: 1_800_000_000_000, qrUri: data.qrUri,
    });
  });

  it("두 컷은 8px 여백 안쪽에서 12px 간격으로 나란히 배치된다", async () => {
    expect(await preview("auto-layout-grid-engine")).toMatchObject({
      containerRect: { x: 0, y: 0, width: 320, height: 120 },
      children: [{ x: 8, y: 8, width: 80, height: 60 }, { x: 100, y: 8, width: 80, height: 60 }],
      lineCount: 1,
    });
  });

  it("컷 간격 예시를 불러온 뒤 다시 내보내도 여백이 남는다", async () => {
    const data = await preview("live-component-token-engine");
    expect(data).toHaveProperty("spacing.gutter.panelGutter.$value", "24px");
    expect(data).toHaveProperty("spacing.gutter.contentMargin.$value", "24px");
  });

  it("재배색은 8비트 sRGB #8C6BC7의 밝기와 색 성분을 계산한다", async () => {
    expect(await preview("recolor-artwork-engine")).toMatchObject({
      l: expect.closeTo(0.60018, 5), a: expect.closeTo(0.06666, 5), b: expect.closeTo(-0.12177, 5),
    });
  });

  it("비슷한 색을 비교한 결과가 비어 있지 않다", async () => {
    expect(await preview("asset-color-smart-folder-engine")).toEqual({ deltaE2000: expect.closeTo(4.5441, 4) });
  });

  it("컷 메모에 회차와 장면이 둘 다 채워진다", async () => {
    expect(await preview("dynamic-snippets-engine")).toMatchObject({
      text: "1화 · 옥상 컷 메모", resolvedTokens: ["episode", "cut"], unresolvedTokens: [],
    });
  });
});
