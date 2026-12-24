// @vitest-environment jsdom

import { readFileSync } from "node:fs";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioVrmMotionClipTextKey } from "./studio-vrm-motion-clip-i18n";
import { STUDIO_VRMA_MOTION_CLIP_PRESETS } from "./studio-vrm-motion-clips";
import { skippedPoseBonesText } from "./studio-vrm-pose-skip-status-text";
import { StudioVrmMotionClipSection } from "./StudioVrmMotionClipSection";

import type { StudioVrmPoseApplyPlan } from "./studio-vrm-pose-apply";

import { getI18nRuntimeTranslationSources, i18nDict, useI18n } from "@/shared/lib/i18n";

const SECTION_SOURCE = "apps/web/src/domains/creator/vrm/StudioVrmMotionClipSection.tsx";
const HANGUL = /[가-힣]/u;
const originalLang = useI18n.getState().lang;
const setLang = (lang: string) => act(() => useI18n.setState({ lang }));
const visibleTexts = (root: HTMLElement) => [
  root.textContent ?? "",
  ...[...root.querySelectorAll("[title], [aria-label]")]
    .flatMap((node) => [node.getAttribute("title") ?? "", node.getAttribute("aria-label") ?? ""]),
];

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setLang("ko");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setLang(originalLang);
});

describe("내장 모션 클립의 언어", () => {
  it("한국어는 프리셋의 이름과 설명을 그대로 보인다", () => {
    render(<StudioVrmMotionClipSection disabled={false} onApplyVrmaPreset={vi.fn()} />);
    for (const clip of STUDIO_VRMA_MOTION_CLIP_PRESETS) {
      expect(screen.getByRole("button", { name: clip.labelKo }).title).toBe(clip.toneKo);
    }
    expect(screen.getByText("내장 .vrma 모션 클립 프리셋")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "2컷" }));
    fireEvent.click(screen.getByRole("button", { name: "좌우 대칭(미러)" }));
    expect(screen.getByRole("status").textContent)
      .toMatch(/^반가운 손인사 · 컷 2\/4 \(\d+개 관절 · 지면 접지 완료 · 좌우 미러\)$/u);
  });

  // 번역이 아직 없는 언어(프랑스어)는 한국어가 아니라 영어로 떨어진다.
  it.each(["en", "fr"])("%s 화면에는 이름·설명·단추·안내에 한글이 남지 않는다", (lang) => {
    setLang(lang);
    const { container } = render(<StudioVrmMotionClipSection disabled={false} onApplyVrmaPreset={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Mirror left and right" }));
    for (const clip of STUDIO_VRMA_MOTION_CLIP_PRESETS) {
      fireEvent.click(screen.getByTestId(`vrm-vrma-clip-${clip.id}`));
      expect(visibleTexts(container).join("\n")).not.toMatch(HANGUL);
    }
    expect(screen.getByRole("status").textContent)
      .toMatch(/^Leaning on a wall · Frame 2\/4 \(\d+ joints · Feet on the ground · Mirrored\)$/u);
  });

  it("ko·en이 아닌 언어는 늦게 도착한 기계 번역으로 바뀐다", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const source = new URL(String(input), "https://example.test").searchParams.get("q");
      return source === null
        ? new Response("{}", { status: 404 })
        : Response.json({ responseStatus: 200, responseData: { translatedText: `訳 ${source}` } });
    }));
    setLang("ja");
    render(<StudioVrmMotionClipSection disabled={false} onApplyVrmaPreset={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Friendly wave" })).toBeTruthy();
    const card = await screen.findByRole("button", { name: "訳 Friendly wave" }, { timeout: 20_000 });
    expect(card.title).toBe("訳 Right hand raised and waving · Upper body leaning in");
    expect(screen.getByRole("button", { name: "訳 Frame 2" })).toBeTruthy();
    // React Compiler가 문구를 `t`에 묶어 기억하면 실제 빌드에서는 위의 갱신이 화면에 닿지 않는다.
    expect(readFileSync(SECTION_SOURCE, "utf8")).toMatch(/^"use no memo";/u);
  }, 30_000);

  it("언어를 바꾸면 이미 뜬 안내도 함께 바뀐다", () => {
    render(<StudioVrmMotionClipSection disabled={false} onApplyVrmaPreset={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "환호 도약" }));
    expect(screen.getByRole("status").textContent).toMatch(/^환호 도약 · 컷 2\/4/u);
    setLang("en");
    expect(screen.getByRole("status").textContent).toMatch(/^Cheering jump · Frame 2\/4/u);
  });

  it("모든 문구가 두 언어에 있고 영어가 나머지 언어의 번역 원문으로 올라간다", () => {
    const keysOf = (locale: "ko" | "en") => Object.keys(i18nDict[locale] ?? {})
      .filter((key) => /^studio\.(?:vrmMotionClip|vrmPoseSkip)\./u.test(key)).sort();
    const keys = keysOf("ko");
    expect(keysOf("en")).toEqual(keys);
    for (const clip of STUDIO_VRMA_MOTION_CLIP_PRESETS) {
      expect(keys).toContain(studioVrmMotionClipTextKey(clip.id, "name"));
      expect(keys).toContain(studioVrmMotionClipTextKey(clip.id, "description"));
    }
    const sources = new Map(getI18nRuntimeTranslationSources().map(({ key, locale }) => [key, locale]));
    for (const key of keys) expect(sources.get(key), key).toBe("en");
    const placeholders = (text: string | undefined) => text?.match(/\{\w+\}/gu)?.sort() ?? [];
    for (const key of keys) expect(placeholders(i18nDict.en?.[key]), key).toEqual(placeholders(i18nDict.ko?.[key]));
  });
});

describe("건너뛴 관절 안내의 언어", () => {
  const plan = (changes: Partial<StudioVrmPoseApplyPlan>): StudioVrmPoseApplyPlan => ({
    bones: {}, fingerEdits: {}, appliedBodyBones: [], appliedFingerBones: [],
    skippedLocked: [], skippedMissing: [], skippedInvalid: [], ...changes,
  });

  it.each([
    [plan({ appliedBodyBones: ["head"], skippedLocked: ["leftHand", "rightHand"] }),
      "잠긴 관절 2개는 유지하고 포즈를 적용했어요.", "The pose was applied. Locked joints left as they were: 2."],
    [plan({ skippedLocked: ["leftHand"] }),
      "잠긴 관절 1개는 유지하고, 적용할 관절이 없어 높이만 반영했어요.",
      "Locked joints left as they were: 1. No other joints could be posed, so only the height changed."],
    [plan({ skippedMissing: ["leftHand"] }),
      "적용할 수 있는 관절이 없어 높이만 반영했어요.", "None of the joints could be posed, so only the height changed."],
    [plan({ appliedFingerBones: ["leftIndexProximal"], skippedMissing: ["leftHand"] }), undefined, undefined],
  ])("고른 언어로 알린다 (%#)", (input, ko, en) => {
    expect(skippedPoseBonesText(input)).toBe(ko);
    setLang("en");
    expect(skippedPoseBonesText(input)).toBe(en);
  });
});
