import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

function source(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

describe("studio collaboration cost boundary", () => {
  it("keeps legacy TURN-capable voice out of the collaboration shell", () => {
    const reachableSource = [
      "../../../../../apps/web/src/domains/creator/live/StudioLiveCollaborationProvider.tsx",
      "../../../../../apps/web/src/domains/creator/live/studio-live-collaboration-context.ts",
      "../../../../../apps/web/src/domains/creator/live/StudioLiveCollaborationPanel.tsx",
      "../../../../../apps/web/src/domains/creator/live/StudioLiveCanvasOverlay.tsx",
    ].map(source).join("\n");

    expect(reachableSource).not.toMatch(/StudioVoiceCall|studio-voice-call|getUserMedia/u);
    expect(reachableSource).not.toContain("음성 작업실");
  });

  it("keeps the new huddle RTC-only without credential endpoints or recording", () => {
    const huddle = source("../../../../../apps/web/src/domains/creator/live/huddle/studio-p2p-huddle-controller.ts");
    const policy = source("../../../../../apps/web/src/domains/creator/live/huddle/studio-p2p-huddle-protocol.ts");
    expect(huddle).not.toMatch(/MediaRecorder|localStorage|indexedDB|acquireStudioVoiceIcePolicy|screen-share\/ice|voice\/ice/u);
    expect(policy).toContain("stun:stun.cloudflare.com:3478");
    expect(policy).not.toMatch(/turn:|turns:/u);
  });

  it("issues TURN relay credentials only behind the zero-cost free-tier guard", () => {
    const controllerSource = source(
      "../../../../../apps/api/src/modules/creator/studio-voice-ice-policy.controller.ts"
    );
    const serviceSource = source(
      "../../../../../apps/api/src/modules/creator/studio-voice-ice-policy.service.ts"
    );

    // 2026-12-02 결정: TURN은 무료 한도 가드 뒤에서만 쓴다(2026-10-11 STUN 전용 결정을 대체).
    // 월 사용량을 모르거나 안전 상한에 닿으면, 그리고 화면 공유는 늘 STUN 전용으로 강등해 초과 과금이 0원이다.
    // 실제 발급 동작은 api-web studio-voice-ice-policy.service 시험이 웹 계약으로 확인한다.
    expect(controllerSource).toContain("/creator/works/:id/screen-share/ice");
    expect(controllerSource).toContain("/creator/works/:id/voice/ice");
    expect(serviceSource).toContain("guaranteedOverageUsd: 0,");
    for (const reason of ["turn-downgraded-heavy-media", "turn-downgraded-budget-unknown", "turn-downgraded-budget-ceiling"]) {
      expect(serviceSource).toContain(`reason: "${reason}"`);
    }
    // TURN 설정은 구성 해석 한 곳에서만 읽는다. 다른 경로가 환경 변수를 직접 읽어 가드를 건너뛰지 못하게 한다.
    expect(serviceSource).not.toMatch(/process\.env\.STUDIO_VOICE_TURN/u);
    expect(serviceSource.match(/process\.env\b/gu)).toHaveLength(1);
  });
});
