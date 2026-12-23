import { beforeEach, describe, expect, it, vi } from "vitest";

import { createLayerGroup } from "./layers";
import { announceStudioErase, studioEraseSurprise, studioUngroupedEraseNotice } from "./studio-erase-notice";

import { useI18n } from "@/shared/lib/i18n";

import type { DrawEl, El } from "../studio-element-model";

const draw = (id: string, groupId: string | undefined, patch: Partial<DrawEl> = {}): El =>
  ({ id, type: "draw", mode: "pen", groupId, points: [0, 0], stroke: "#111111", strokeWidth: 4, ...patch }) as unknown as El;
const erase = (groupId: string | undefined): El => draw("지우개", groupId, { mode: "eraser" });
const color = createLayerGroup("color", "채색");
const line = createLayerGroup("line", "선화");
/** 아래까지 지워진 모습으로 이미 본 예전 레이어라, 따로 합성하지 않는다. */
const oldEraser = draw("옛 지우개", "line", { mode: "eraser" });

beforeEach(() => useI18n.setState({ lang: "ko" }));

describe("지우개가 뜻밖의 결과를 낼 때의 안내", () => {
  const surprise = (elements: El[], waiting: El[] = [], stroke = erase("line"), canPatchLayers = true) =>
    studioEraseSurprise({ groups: [color, line], elements }, stroke, { waiting, canPatchLayers })?.surprise ?? null;

  it("고른 레이어만 지워지면 말하지 않는다", () => {
    expect(surprise([draw("a", "color"), draw("b", "line")])).toBeNull();
    // 방금 그어 아직 문서에 들어가지 않은 획도 지울 그림이다. 이어서 지우는 획도 새로 판단하지 않는다.
    expect(surprise([draw("a", "color")], [draw("b", "line")])).toBeNull();
    expect(surprise([draw("a", "color"), draw("b", "line")], [erase("line")])).toBeNull();
  });

  it("고른 레이어에 지울 그림이 없으면 알린다", () => {
    expect(surprise([draw("a", "color")])).toBe("nothing-here");
    expect(surprise([draw("a", "color"), oldEraser])).toBe("nothing-here");
  });

  it("아래 레이어까지 지워지면 알린다. 아래에 아무것도 없으면 알릴 것이 없다", () => {
    expect(surprise([draw("a", "color"), draw("b", "line"), oldEraser])).toBe("erases-below");
    expect(surprise([draw("b", "line"), oldEraser, draw("a", "color")])).toBeNull();
    expect(surprise([draw("z", "color"), draw("b", "line"), draw("a", "color"), draw("c", "line")])).toBe("erases-below-scattered");
  });

  it("레이어 설정을 바꿀 수 없는 참여자가 지우면 아래까지 지워진다고 알린다", () => {
    const elements = [draw("a", "color"), draw("b", "line")];
    expect(surprise(elements, [], erase("line"), false)).toBe("erases-below-fixed");
    expect(surprise([draw("b", "line")], [], erase("line"), false)).toBeNull();
  });

  it("칠하는 획과, 레이어 밖을 지우는 획은 해당하지 않는다", () => {
    expect(surprise([draw("a", "color")], [], draw("펜", "line"))).toBeNull();
    expect(surprise([draw("a", "color")], [], erase(undefined))).toBeNull();
  });

  it("레이어 이름을 넣어 레이어마다 한 번만 말한다", () => {
    const announce = vi.fn();
    const page = { groups: [createLayerGroup("only-once", "배경")], elements: [draw("a", "color")] };
    announceStudioErase(page, erase("only-once"), { waiting: [], canPatchLayers: true }, announce);
    announceStudioErase(page, erase("only-once"), { waiting: [], canPatchLayers: true }, announce);
    expect(announce.mock.calls).toEqual([["«배경» 레이어에는 지울 그림이 없어요. 지울 그림이 있는 레이어를 고르세요."]]);

    useI18n.setState({ lang: "en" });
    const inked = { groups: [createLayerGroup("ink", "Ink")], elements: [draw("a", "color"), draw("b", "ink"), draw("c", "ink", { mode: "eraser" })] };
    announceStudioErase(inked, erase("ink"), { waiting: [], canPatchLayers: true }, announce);
    expect(announce.mock.calls[1]?.[0]).toBe("Erasing on “Ink” also erases the layers below. Set its folder blend mode to Normal to erase only this layer.");
  });
});

it("따로 합성하던 레이어의 그룹을 풀어 아래까지 지워지면 알린다", () => {
  const isolated = { ...line, compositePath: [{ id: "erase:line" }] };
  const elements = [draw("a", "color"), draw("b", "line"), erase("line")];
  const notice = (groups = [color, isolated], shown = elements) => studioUngroupedEraseNotice({ groups, elements: shown }, "line");
  expect(notice()).toBe("«선화» 묶음을 풀어서 지우개 획이 아래 그림까지 지워요. 원래대로 두려면 실행 취소하세요.");
  // 이미 아래까지 지우던 레이어, 지우개가 없는 레이어, 맨 아래 레이어는 풀어도 모습이 같다.
  expect(notice([color, line])).toBeNull();
  expect(notice([color, isolated], [draw("a", "color"), draw("b", "line")])).toBeNull();
  expect(notice([color, isolated], [draw("b", "line"), erase("line")])).toBeNull();
});
