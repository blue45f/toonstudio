// @vitest-environment jsdom

import { readFileSync } from "node:fs";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { studioVrmPoseTextKey } from "./studio-vrm-pose-library-i18n";
import { POSE_PRESETS } from "./studio-vrm-poser-utils";
import { filterStudioVrmPosesByQuery, STUDIO_VRM_POSE_BUCKETS, type StudioVrmPoseBucketId } from "./studio-vrm-poser-ux";
import { StudioVrmPoseLibrarySection } from "./StudioVrmPoseLibrarySection";

import type { CustomPose } from "./StudioVrmPoserTypes";

import { getI18nRuntimeTranslationSources, i18nDict, useI18n } from "@/shared/lib/i18n";

const SECTION_SOURCE = "apps/web/src/domains/creator/vrm/StudioVrmPoseLibrarySection.tsx";
const PRESETS = [...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS];
const HANGUL = /[가-힣]/u;
const originalLang = useI18n.getState().lang;
const setLang = (lang: string) => act(() => useI18n.setState({ lang }));
const visibleTexts = (root: HTMLElement) => [
  root.textContent ?? "",
  ...[...root.querySelectorAll("[title], [aria-label], [placeholder]")]
    .flatMap((node) => ["title", "aria-label", "placeholder"].map((name) => node.getAttribute(name) ?? "")),
].join("\n");
const saved: CustomPose = {
  id: "custom-1", label: "My stance", bones: {}, yOffset: -0.25, createdAt: 0,
} as unknown as CustomPose;

function Library({ savedPoses = [], onSelect = vi.fn() }: {
  readonly savedPoses?: readonly CustomPose[];
  readonly onSelect?: (poseId: string) => void;
}) {
  const [bucket, setBucket] = useState<StudioVrmPoseBucketId>("all");
  const [query, setQuery] = useState("");
  return (
    <StudioVrmPoseLibrarySection
      ready
      activePoseId="default"
      bucket={bucket}
      query={query}
      recentIds={["xp_kick"]}
      savedPoses={savedPoses}
      savedPosesReady
      readOnly={false}
      storageNotice={null}
      onBucketChange={setBucket}
      onQueryChange={setQuery}
      onSelect={onSelect}
      onSelectSaved={vi.fn()}
      onDeleteSaved={vi.fn()}
      onExport={vi.fn()}
      onImport={vi.fn()}
    />
  );
}
const search = (text: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-vrm-pose-card]")].map((card) => card.dataset.vrmPoseCard);

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setLang("ko");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setLang(originalLang);
});

describe("포즈 카드의 언어", () => {
  it("한국어는 프리셋의 이름과 분위기를 그대로 보인다", () => {
    render(<Library savedPoses={[saved]} />);
    expect(cards()).toEqual(PRESETS.map(({ id }) => id));
    for (const pose of PRESETS) {
      expect(document.querySelector(`[data-vrm-pose-card="${pose.id}"]`)?.textContent).toBe(`${pose.label}${pose.tone}`);
    }
    expect(screen.getByRole("searchbox", { name: "포즈 검색" })).toBeTruthy();
    expect(screen.getByText(`자연 대기 · 스폰 포즈 (${NATURAL_IDLE_POSES.length})`)).toBeTruthy();
    expect(screen.getByText(`확장 포즈 팩 (${EXTRA_POSE_PRESETS.length})`)).toBeTruthy();
    expect(screen.getByText("내가 만든 포즈 (1)")).toBeTruthy();
    expect(screen.getByRole("button", { name: `전체 ${PRESETS.length + 1}` }).title).toBe(`모든 포즈 · ${PRESETS.length + 1}개`);
  });

  // 번역이 아직 없는 언어(프랑스어)는 한국어가 아니라 영어로 떨어진다.
  it.each(["en", "fr"])("%s 화면에는 이름·분위기·분류·안내에 한글이 남지 않는다", (lang) => {
    setLang(lang);
    const { container } = render(<Library savedPoses={[saved]} />);
    expect(screen.getByRole("button", { name: /^Finger heart/u })).toBeTruthy();
    expect(visibleTexts(container)).not.toMatch(HANGUL);
    for (const { id } of STUDIO_VRM_POSE_BUCKETS) {
      fireEvent.click(container.querySelector(`[data-vrm-pose-bucket="${id}"]`)!);
      expect(visibleTexts(container), id).not.toMatch(HANGUL);
    }
    search("nothing matches this");
    expect(cards()).toEqual([]);
    expect(visibleTexts(container)).not.toMatch(HANGUL);
  });

  it("저장한 포즈가 없을 때의 안내도 고른 언어로 보인다", () => {
    setLang("en");
    const { container } = render(<Library />);
    expect(visibleTexts(container)).not.toMatch(HANGUL);
  });

  it("이름마다 다른 영어를 쓰고, 이름이 같은 한국어만 영어도 같다", () => {
    const names = new Map<string, Set<string>>();
    for (const pose of PRESETS) {
      const name = i18nDict.en?.[studioVrmPoseTextKey(pose.id, "name")] ?? "";
      expect(name, pose.id).toMatch(/^[\x20-\x7e’]+$/u);
      names.set(name, (names.get(name) ?? new Set()).add(pose.label));
    }
    for (const [name, labels] of names) expect(labels.size, `${name}: ${[...labels].join(", ")}`).toBe(1);
  });

  it("ko·en이 아닌 언어는 늦게 도착한 기계 번역으로 바뀐다", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const source = new URL(String(input), "https://example.test").searchParams.get("q");
      return source === null
        ? new Response("{}", { status: 404 })
        : Response.json({ responseStatus: 200, responseData: { translatedText: `訳 ${source}` } });
    }));
    setLang("ja");
    render(<Library />);
    expect(screen.getByRole("button", { name: /^Finger heart/u })).toBeTruthy();
    expect(await screen.findByRole("button", { name: /^訳 Finger heart/u }, { timeout: 25_000 })).toBeTruthy();
    // React Compiler가 문구를 `t`에 묶어 기억하면 실제 빌드에서는 위의 갱신이 화면에 닿지 않는다.
    expect(readFileSync(SECTION_SOURCE, "utf8")).toMatch(/^"use no memo";/u);
  }, 35_000);

  it("모든 문구가 두 언어에 있고 영어가 나머지 언어의 번역 원문으로 올라간다", () => {
    const keysOf = (locale: "ko" | "en") => Object.keys(i18nDict[locale] ?? {})
      .filter((key) => key.startsWith("studio.vrmPoseLibrary.")).sort();
    const keys = keysOf("ko");
    expect(keysOf("en")).toEqual(keys);
    for (const { id } of PRESETS) {
      expect(keys).toContain(studioVrmPoseTextKey(id, "name"));
      expect(keys).toContain(studioVrmPoseTextKey(id, "mood"));
    }
    const sources = new Map(getI18nRuntimeTranslationSources().map(({ key, locale }) => [key, locale]));
    const placeholders = (text: string | undefined) => text?.match(/\{\w+\}/gu)?.sort() ?? [];
    for (const key of keys) {
      expect(sources.get(key), key).toBe("en");
      expect(placeholders(i18nDict.en?.[key]), key).toEqual(placeholders(i18nDict.ko?.[key]));
    }
  });
});

describe("포즈 찾기", () => {
  it("작업실 72종을 붙여 쓴 이름으로 검색해도 같은 원본을 찾는다", () => {
    const presets = [...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS];
    expect(presets).toHaveLength(72);
    for (const pose of presets) {
      expect(filterStudioVrmPosesByQuery(presets, pose.label.replace(/\s+/gu, "")), pose.label).toContain(pose);
    }
  });

  it("이전 이름과 제스처 별칭으로 검색한 카드도 원래 포즈 ID를 적용한다", () => {
    const onSelect = vi.fn();
    render(<Library onSelect={onSelect} />);
    search("브이사인");
    expect(cards()).toEqual(["peace", "xp_double_v", "xp_victory"]);
    search("통화");
    expect(cards()).toEqual(["phone"]);
    for (const [query, id] of [
      ["엄지 척", "xp_thumbs_up"], ["손가락하트", "xp_finger_heart"], ["승리 V", "xp_victory"],
      ["턱 고개", "xp_think_chin"], ["의자앉기", "xp_chair_sit"], ["전화 받기", "phone"],
      ["핸드폰 보기", "xp_phone_look"], ["전력질주", "xp_sprint"],
    ]) {
      search(query);
      expect(cards(), query).toContain(id);
      const card = document.querySelector(`[data-vrm-pose-card="${id}"]`);
      if (!card) throw new Error("검색 결과에 포즈 카드가 없습니다.");
      fireEvent.click(card);
      expect(onSelect).toHaveBeenLastCalledWith(id);
    }
    fireEvent.click(screen.getByRole("button", { name: /^앉기 \d+/u }));
    search("양반 다리");
    expect(cards()).toEqual(["xp_meditate"]);
  });

  it("보이는 언어로 찾고, 한국어 이름과 id로도 계속 찾는다", () => {
    setLang("en");
    render(<Library />);
    search("finger heart");
    expect(cards()).toEqual(["xp_finger_heart"]);
    search("손하트");
    expect(cards()).toEqual(["xp_finger_heart"]);
    search("xp_finger");
    expect(cards()).toEqual(["xp_finger_heart"]);
  });

  it("분류나 검색에 남은 카드가 없는 묶음은 제목도 감춘다", () => {
    render(<Library />);
    fireEvent.click(document.querySelector('[data-vrm-pose-bucket="recent"]')!);
    expect(cards()).toEqual(["xp_kick"]);
    expect(screen.queryByText(/^자연 대기 · 스폰 포즈/u)).toBeNull();
    expect(screen.getByText("확장 포즈 팩 (1)")).toBeTruthy();
  });

  it("누른 카드의 id로 포즈를 고른다", () => {
    const onSelect = vi.fn();
    setLang("en");
    render(<Library onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: /^Finger heart/u }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("xp_finger_heart");
  });
});
