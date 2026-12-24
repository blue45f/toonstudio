// @vitest-environment jsdom

import { readFileSync } from "node:fs";

import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { broadcastNotice, useBroadcastNotice } from "./studio-vrm-broadcast-i18n";
import { createStudioVrmBroadcastPreviewPlan } from "./studio-vrm-broadcast-preview";
import { setTestLanguage } from "./studio-vrm-language.test-fixture";
import { DEFAULT_VRM_PHYSICS } from "./studio-vrm-physics";
import { StudioVrmBroadcastPreviewOverlay, StudioVrmBroadcastPreviewPanel } from "./StudioVrmBroadcastPreview";
import { StudioVrmPhysicsSettingsSection } from "./StudioVrmPhysicsSettingsSection";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("@react-three/fiber", () => ({ useThree: vi.fn() }));

const originalLang = useI18n.getState().lang;

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("en");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setTestLanguage(originalLang);
});

describe("연출 탭의 영어 화면", () => {
  it("방송 계획과 렌더러가 돌려주는 이유가 모두 영어로 읽힌다", () => {
    const { result } = renderHook(() => useBroadcastNotice());
    const reasons = ["./studio-vrm-broadcast-preview.ts", "./studio-vrm-broadcast-render-lease.ts"]
      .flatMap((file) => readFileSync(new URL(file, import.meta.url), "utf8").match(/"[^"\n]*[가-힣][^"\n]*\."/gu) ?? [])
      .map((literal) => literal.slice(1, -1));
    expect(reasons.length).toBeGreaterThan(15);
    for (const reason of reasons) expect(result.current(reason), reason).not.toMatch(/[가-힣]/u);
    expect(result.current("detail from elsewhere")).toBe("detail from elsewhere");
  });

  it("방송 미리보기와 물리 구역에 한국어가 남지 않는다", () => {
    const plan = createStudioVrmBroadcastPreviewPlan({ backgroundId: "blue" });
    if (!plan.ok) throw new Error(plan.reason);
    const { container } = render(
      <>
        <StudioVrmBroadcastPreviewPanel
          backgroundId="green"
          disabledReason="캡처·공유 처리가 끝난 뒤 방송 화면을 열 수 있어요."
          onBackgroundChange={vi.fn()}
          onStart={vi.fn()}
        />
        <StudioVrmBroadcastPreviewOverlay receipt={plan.receipt} exitButtonRef={{ current: null }} onExit={vi.fn()} />
        <StudioVrmPhysicsSettingsSection
          hidden={false}
          vrm={null}
          springJointCount={1}
          vrmPhysics={DEFAULT_VRM_PHYSICS}
          physicsPreview={false}
          setPhysicsPreview={vi.fn()}
          updatePhysics={vi.fn()}
          resettlePhysics={vi.fn()}
          resetPhysics={vi.fn()}
        />
      </>,
    );
    expect(container.innerHTML).not.toMatch(/[가-힣]/u);
    expect(screen.getByText("You can open the broadcast view once capturing or sharing finishes.")).toBeTruthy();
    expect(screen.getByText(/^Spring bones: 1\./u)).toBeTruthy();
  });

  it("알림은 한국어 정본으로 담아 두고 그릴 때 번역하므로, 떠 있는 동안 언어를 바꿔도 따라온다", () => {
    const { result } = renderHook(() => useBroadcastNotice());
    const stored = broadcastNotice("cameraNotReady");
    expect(stored).toMatch(/[가-힣]/u);
    expect(result.current(stored)).toBe("You can open the broadcast view once the current camera framing is available.");
    setTestLanguage("ko");
    expect(result.current(stored)).toBe(stored);
  });
});
