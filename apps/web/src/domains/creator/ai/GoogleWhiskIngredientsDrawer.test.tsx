// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { GoogleWhiskIngredientsDrawer } from "./GoogleWhiskIngredientsDrawer";
import { StudioAiCharacterConsistencyPanel } from "./StudioAiCharacterConsistencyPanel";
import {
  GOOGLE_FLOW_URL,
  GOOGLE_WHISK_URL,
  WHISK_INGREDIENTS_PREVIEW_SRC,
  WHISK_NEGATIVE_GUARDRAILS_EN,
} from "./google-whisk-ingredients-pack";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

const BANNED_HYPE_RE = new RegExp(
  [
    ["극대", "화"], ["압도", "적"], ["혁신", "적"], ["차세", "대"], ["초격", "차"], ["독보", "적"], ["패러", "다임"],
    ["원활한\\s+", "워크플로우"], ["하는 것을 ", "가능하게"], ["직관적인 ", "경험을 제공"],
    ["Veo 3\\.", "1 Fast"], ["gfl", "ow"],
  ].map((parts) => parts.join("")).join("|"),
  "u",
);
const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  copyTextMock.mockReset();
  copyTextMock.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("GoogleWhiskIngredientsDrawer", () => {
  it("기본 접힘 상태로 렌더링되며 배너·min-h-11·저장소/네트워크 0건·금지어 0건·초기 role=status 0건을 지킨다", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(
      <GoogleWhiskIngredientsDrawer
        initialCharacterName="채원"
        initialCharacterNotes="은발 포니테일, 검은 롱코트"
      />,
    );

    const drawer = screen.getByTestId("whisk-ingredients-drawer") as HTMLDetailsElement;
    expect(drawer.open).toBe(false);
    expect(drawer.className).toContain("[word-break:keep-all]");
    expect(drawer.textContent).not.toMatch(BANNED_HYPE_RE);
    expect(screen.queryByRole("status")).toBeNull();

    const banner = screen.getByTestId("whisk-ingredients-banner");
    expect(banner.getAttribute("aria-hidden")).toBe("true");
    expect(banner.style.backgroundImage).toContain(WHISK_INGREDIENTS_PREVIEW_SRC);

    for (const button of within(drawer).getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
    }
    for (const link of within(drawer).getAllByRole("link")) {
      expect(link.className).toContain("min-h-11");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
      expect(link.getAttribute("target")).toBe("_blank");
    }
    for (const summary of drawer.querySelectorAll("summary")) {
      expect(summary.className).toContain("min-h-11");
    }

    expect(screen.getByTestId("whisk-external-link").getAttribute("href")).toBe(GOOGLE_WHISK_URL);
    expect(screen.getByTestId("flow-external-link").getAttribute("href")).toBe(GOOGLE_FLOW_URL);
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("전달받은 캐릭터 맥락과 프리셋·장면 입력에 따라 3슬롯 카드가 즉시 갱신되고 원문 프롬프트는 접이식에 담긴다", () => {
    render(
      <GoogleWhiskIngredientsDrawer
        initialCharacterName="서진"
        initialCharacterNotes="왼쪽 귀 은링, 짙은 남색 코트"
      />,
    );

    const subjectPromptDisclosure = screen.getByTestId("whisk-slot-prompt-subject");
    expect(subjectPromptDisclosure.getAttribute("data-open")).toBe("false");
    expect(within(subjectPromptDisclosure).getByRole("button").getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelectorAll("details details")).toHaveLength(0);

    expect(screen.getByTestId("whisk-slot-subject").textContent).toContain('character "서진"');
    expect(screen.getByTestId("whisk-slot-subject").textContent).toContain("왼쪽 귀 은링, 짙은 남색 코트");

    fireEvent.click(screen.getByTestId("whisk-sheet-mode-action-key-poses"));
    expect(screen.getByTestId("whisk-sheet-mode-action-key-poses").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("whisk-slot-subject").textContent).toContain("3-pose dynamic action keyframe sheet");

    fireEvent.change(screen.getByTestId("whisk-scene-input"), {
      target: { value: "안개 낀 새벽 항구 부두" },
    });
    fireEvent.click(screen.getByTestId("whisk-lighting-twilight-lantern"));
    expect(screen.getByTestId("whisk-slot-scene").textContent).toContain("안개 낀 새벽 항구 부두");
    expect(screen.getByTestId("whisk-slot-scene").textContent).toContain("twilight ambient");

    fireEvent.click(screen.getByTestId("whisk-style-painterly-rofan"));
    expect(screen.getByTestId("whisk-slot-style").textContent).toContain("painterly-rofan");
    expect(screen.getByTestId("whisk-slot-style").textContent).toContain(WHISK_NEGATIVE_GUARDRAILS_EN);
  });

  it("각 슬롯·통합 프롬프트 1클릭 복사와 .md/.json 팩 저장이 부수효과 없이 동작한다", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const blobs: Blob[] = [];
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) blobs.push(obj);
      return "blob:whisk-pack-test";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(<GoogleWhiskIngredientsDrawer initialCharacterName="연우" />);

    fireEvent.click(screen.getByTestId("whisk-copy-slot-subject"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    expect(String(copyTextMock.mock.calls[0]?.[0] ?? "")).toContain('character "연우"');
    expect(screen.getByTestId("whisk-drawer-status").textContent).toContain("1. Subject · 피사체");

    fireEvent.click(screen.getByTestId("whisk-copy-slot-scene"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(2));
    expect(String(copyTextMock.mock.calls[1]?.[0] ?? "")).toContain("strict 2-point perspective");

    fireEvent.click(screen.getByTestId("whisk-copy-slot-style"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(3));
    expect(String(copyTextMock.mock.calls[2]?.[0] ?? "")).toContain(WHISK_NEGATIVE_GUARDRAILS_EN);

    fireEvent.click(screen.getByTestId("whisk-copy-combined-btn"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(4));
    expect(String(copyTextMock.mock.calls[3]?.[0] ?? "")).toContain("/image Continuity webtoon frame");

    fireEvent.click(screen.getByTestId("whisk-download-md-btn"));
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("whisk-drawer-status").textContent).toContain("toonstudio-whisk-ingredients-pack.md");

    fireEvent.click(screen.getByTestId("whisk-download-json-btn"));
    expect(createUrlSpy).toHaveBeenCalledTimes(2);
    expect(anchorClickSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("whisk-drawer-status").textContent).toContain("toonstudio-whisk-ingredients-pack.json");

    expect(blobs).toHaveLength(2);
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("StudioAiCharacterConsistencyPanel 하단에 접힌 상태로 마운트되고 활성 프롬프트를 피사체 슬롯에 전달한다", () => {
    render(
      <StudioAiCharacterConsistencyPanel
        configured
        hasReference
        referenceThumbnail="data:image/png;base64,AA=="
        prompt="빗속 골목에서 검은 우산을 든 모습"
        onPromptChange={vi.fn()}
        busy={false}
        error={null}
        onGenerate={vi.fn()}
        onRequestSelectReference={vi.fn()}
        characterName="서진"
      />,
    );

    const drawer = screen.getByTestId("whisk-ingredients-drawer") as HTMLDetailsElement;
    expect(drawer.open).toBe(false);
    expect(screen.getByTestId("whisk-slot-subject").textContent).toContain('character "서진"');
    expect(screen.getByTestId("whisk-slot-subject").textContent).toContain("빗속 골목에서 검은 우산을 든 모습");
  });

  it("EN 모드에서 한글이 전혀 노출되지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(
      <GoogleWhiskIngredientsDrawer
        initialCharacterName="Seojin"
        initialCharacterNotes="Silver earring, navy coat"
      />,
    );

    const drawer = screen.getByTestId("whisk-ingredients-drawer");
    expect(drawer.textContent).not.toMatch(HANGUL_RE);
  });
});
