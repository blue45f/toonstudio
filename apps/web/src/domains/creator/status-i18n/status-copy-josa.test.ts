import { afterEach, describe, expect, it } from "vitest";

import { translateNow, useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

import "../localization/creator-media-i18n";
import { buildLocalStorySeed } from "../planning/studio-story-seed";
import { frozenStatus3Text } from "../studio-authoring-tools-status-i18n";
import { frozenStatus4Text } from "../studio-media-poser-status-i18n";
import { frozenStatus2Text } from "./studio-collaboration-publish-status-i18n";
import { resolveStudioProductionBibleIssue } from "./studio-producer-error-i18n-bible";
import { resolveStudioRasterEditReason } from "./studio-producer-error-i18n-exports-raster";
import { resolveStoryworldIssue } from "./studio-producer-error-i18n-storyworld";
import { resolveStudioVrmProportionError } from "./studio-producer-error-i18n-vrm-proportion";
import { frozenStatus5Text } from "./studio-viewport-chrome-status-i18n";
import { vrmGenerateStatusText } from "./studio-vrm-generate-status-i18n";

/** 문구 표에는 «{name}을(를)»로 적혀 있고, 이름을 채우는 함수가 이름에 맞는 조사 하나만 남긴다. */

afterEach(() => useI18n.setState({ lang: "ko" }));

describe("이름을 채운 상태 문구의 조사", () => {
  it.each<[string, () => string, string]>([
    ["공용 자리표 채우기", () => formatI18nTemplate("{name}을(를) 위로 옮기기", { name: "표지" }), "표지를 위로 옮기기"],
    ["앱 번역기", () => translateNow("creatorMedia.imageAnalysis.assign", { speaker: "하늘" }), "이 대사의 화자를 하늘로 변경"],
    ["작업공간", () => frozenStatus2Text("studio.frozenStatus2.workspace.readFailed", { source: "작업공간 파일" }, ""), "작업공간 파일을 읽지 못했어요. 권한과 데이터 상태를 확인해 주세요."],
    ["작품 바이블 추가", () => frozenStatus3Text("studio.frozenStatus3.bible.addFailed", { kind: "장소" }, ""), "장소를 추가하지 못했어요."],
    ["소재 묶음", () => frozenStatus4Text("studio.frozenStatus4.market.packageUpdated", { name: "비 오는 골목", version: "1.2.1" }, ""), "비 오는 골목을 1.2.1로 업데이트했어요."],
    ["효과음 복사", () => frozenStatus5Text("studio.frozenStatus5.assistant.sfxCopyFailed", { text: "쾅!!" }, ""), "브라우저가 클립보드를 막아서 “쾅!!”을 복사하지 못했어요"],
    ["표정 이름", () => vrmGenerateStatusText("studio.vrmGenerateStatus.customExpressionNameReserved", { name: "sad" }, ""), "sad 이름은 VRM 기본 표정이라 쓸 수 없어요."],
    ["바이블 참조", () => resolveStudioProductionBibleIssue({
      code: "DANGLING_CHARACTER", entryKind: "scene", entryId: "s1", field: "linkedCharacterIds", referenceId: "char-7",
      messageParams: { name: "옥상 장면" },
    } as unknown as Parameters<typeof resolveStudioProductionBibleIssue>[0]), "\"옥상 장면\"이 캐릭터 바이블에 없는 ID \"char-7\"을 참조해요."],
    ["잠긴 원본", () => resolveStudioRasterEditReason({ code: "sourceLocked", params: { ids: "배경 · 하늘" } }), "잠긴 원본 배경 · 하늘은 숨길 수 없어요."],
    ["이야기 세계", () => resolveStoryworldIssue({
      code: "impossible-travel", params: { sharedNames: "유나", fromLocation: "옥상", toLocation: "교실" },
    } as unknown as Parameters<typeof resolveStoryworldIssue>[0]), "같은 시간에 유나가 옥상에서 교실로 이동해요."],
    ["3D 체형", () => resolveStudioVrmProportionError("missing-required-bone", { boneName: "leftFoot" }), "VRM 필수 본(leftFoot)이 스냅샷에 없어요."],
  ])("%s 문구는 앞말에 맞는 조사 하나만 보인다", (_name, copy, expected) => {
    useI18n.setState({ lang: "ko" });
    expect(copy()).toContain(expected);
    expect(copy()).not.toMatch(/은\(는\)|이\(가\)|을\(를\)|\(으\)로/u);
  });

  it("영어 문구는 이름만 채우고 그대로 둔다", () => {
    useI18n.setState({ lang: "en" });
    expect(frozenStatus3Text("studio.frozenStatus3.bible.addFailed", { kind: "location" }, "")).toMatch(/location/u);
    expect(resolveStudioRasterEditReason({ code: "sourceLocked", params: { ids: "Sky (1)" } })).toContain("Sky (1)");
  });

  it("이야기 씨앗의 전환점은 주인공 이름에 맞는 조사를 쓴다", () => {
    const scaffold = (protagonist: string) =>
      buildLocalStorySeed({ genre: "로맨스", keywords: [], protagonist })?.turningPointScaffold[1];
    expect(scaffold("한별")).toMatch(/^전환 2: 한별이 피하려던/u);
    expect(scaffold("유나")).toMatch(/^전환 2: 유나가 피하려던/u);
  });
});
