// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MARKETPLACE_BRUSH_STUDIO_IMPORT_EVENT,
  MARKETPLACE_BRUSH_STUDIO_IMPORT_STORAGE_KEY,
  MarketplaceBrushStudioBridge,
} from "../assets/MarketplaceBrushStudioBridge";
import * as marketplaceDrafts from "@/shared/lib/creator-marketplace-authoring-workshop";
import {
  useMarketplaceBrushStudioImportEffect,
  type MarketplaceBrushStudioImportHandlers,
} from "./useMarketplaceBrushStudioImportEffect";

afterEach(cleanup);

function Harness(props: MarketplaceBrushStudioImportHandlers) {
  useMarketplaceBrushStudioImportEffect(props);
  return null;
}

function ResumeHarness(props: MarketplaceBrushStudioImportHandlers) {
  useMarketplaceBrushStudioImportEffect(props);
  return <MarketplaceBrushStudioBridge />;
}

describe("useMarketplaceBrushStudioImportEffect", () => {
  it("마켓 브러시 이어서 편집 진입에서 실제 브리지의 설정을 적용하고 편집기를 연다", () => {
    const draft = marketplaceDrafts.createCreatorMarketplaceAuthoringDraft("brush");
    draft.brush.originalSnapshot = { pressureCurve: 1.4, tiltEnabled: true };
    const loadDraft = vi.spyOn(marketplaceDrafts, "loadCreatorMarketplaceAuthoringDraft").mockReturnValue(draft);
    const previousUrl = window.location.href;
    const previousState = window.history.state;
    const handlers: MarketplaceBrushStudioImportHandlers = {
      onSettingsChange: vi.fn(),
      onUseVelocityPressureChange: vi.fn(),
      onVelocitySensitivityChange: vi.fn(),
      onPressureCurveChange: vi.fn(),
      onTiltEnabledChange: vi.fn(),
      onTipAngleChange: vi.fn(),
      onTipRoundnessChange: vi.fn(),
      onOpen: vi.fn(),
    };
    try {
      window.history.replaceState(previousState, "", "/studio/canvas?assetKind=brush");
      render(<ResumeHarness {...handlers} />);
      expect(loadDraft).toHaveBeenCalled();
      expect(handlers.onPressureCurveChange).toHaveBeenCalledWith(1.4);
      expect(handlers.onTiltEnabledChange).toHaveBeenCalledWith(true);
      expect(handlers.onOpen).toHaveBeenCalledOnce();
    } finally {
      cleanup();
      loadDraft.mockRestore();
      window.sessionStorage.removeItem(MARKETPLACE_BRUSH_STUDIO_IMPORT_STORAGE_KEY);
      window.history.replaceState(previousState, "", previousUrl);
    }
  });

  it("enginePrograms가 객체이면 적용하고 null이면 기본 프로그램으로 초기화한다", () => {
    const handlers: MarketplaceBrushStudioImportHandlers = {
      onSettingsChange: vi.fn(),
      onUseVelocityPressureChange: vi.fn(),
      onVelocitySensitivityChange: vi.fn(),
      onPressureCurveChange: vi.fn(),
      onPressureMinSizeChange: vi.fn(),
      onTiltEnabledChange: vi.fn(),
      onTipAngleChange: vi.fn(),
      onTipRoundnessChange: vi.fn(),
      onEngineProgramsChange: vi.fn(),
      onOpen: vi.fn(),
    };

    render(<Harness {...handlers} />);

    const customPrograms = { version: 1, carrier: "dab-stamp" };
    act(() => {
      window.dispatchEvent(
        new CustomEvent(MARKETPLACE_BRUSH_STUDIO_IMPORT_EVENT, {
          detail: { snapshot: { enginePrograms: customPrograms, pressureCurve: 1.4 } },
        }),
      );
    });
    expect(handlers.onEngineProgramsChange).toHaveBeenNthCalledWith(1, customPrograms);
    expect(handlers.onPressureCurveChange).toHaveBeenCalledWith(1.4);

    act(() => {
      window.dispatchEvent(
        new CustomEvent(MARKETPLACE_BRUSH_STUDIO_IMPORT_EVENT, {
          detail: { snapshot: { enginePrograms: null } },
        }),
      );
    });
    expect(handlers.onEngineProgramsChange).toHaveBeenNthCalledWith(2, null);

    // 배열 enginePrograms([])는 잘못된 레거시 형태이므로 무시한다.
    act(() => {
      window.dispatchEvent(
        new CustomEvent(MARKETPLACE_BRUSH_STUDIO_IMPORT_EVENT, {
          detail: { snapshot: { enginePrograms: [] } },
        }),
      );
    });
    expect(handlers.onEngineProgramsChange).toHaveBeenCalledTimes(2);
    expect(handlers.onOpen).toHaveBeenCalledTimes(3);
  });
});
