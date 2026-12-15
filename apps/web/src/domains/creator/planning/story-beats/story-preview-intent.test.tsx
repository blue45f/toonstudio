// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { PlotrVisualCutPreviewCard } from "./StoryBeatVisualCutPreviewCard";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";

afterEach(() => { cleanup(); useI18n.setState({ lang: "ko" }); });

describe("콘티 구도 미리보기와 생성 원본", () => {
  it("구도 미리보기는 원본 생성 전만 표시하고 생성한 컷에서는 다음 생성 설정을 안내한다", () => {
    const cut = createPlotrDocumentFromTemplate("preview", "rofan").cuts[0]!;
    const generatedImage = {
      dataUrl: "data:image/png;base64,iVBORw0KGgo=", width: 8, height: 4, model: "fixture",
      prompt: "original", createdAtIso: "2026-12-09T00:00:00.000Z", inputFingerprint: "fixture",
    };
    const onChangeFraming = vi.fn();
    const props = {
      worldSettingNote: "", docMood: "", characterProfiles: [], hasReverseShotWarning: false,
      onChangeFraming, onChangeLightingMood: vi.fn(),
    };
    const view = render(<PlotrVisualCutPreviewCard {...props} cut={cut} />);
    expect(screen.getByRole("img", { name: /비주얼 스토리보드 프리뷰/ })).toBeTruthy();

    view.rerender(<PlotrVisualCutPreviewCard {...props} cut={{ ...cut, generatedImage }} />);
    expect(screen.queryByRole("img", { name: /비주얼 스토리보드 프리뷰/ })).toBeNull();
    expect(screen.getByText("구도와 조명은 다음 컷 생성에 적용돼요.")).toBeTruthy();
    fireEvent.click(screen.getByTestId(`plotr-cut-framing-${cut.id}-closeup`));
    expect(onChangeFraming).toHaveBeenCalledWith(cut.id, "closeup");
    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByText("Framing and lighting apply when you generate the panel again.")).toBeTruthy();
  });
});
