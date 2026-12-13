// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useStudioCharacterEditingSession } from "./useStudioCharacterEditingSession";

afterEach(cleanup);

const editTarget = { poserInitialDataUrl: "data:image/png;base64,aQ==", poserInitialElementId: "original", poserSeedPropId: "glasses" };
const cleared = { poserInitialDataUrl: undefined, poserInitialElementId: undefined, poserSeedPropId: null };

function openOriginal() {
  const { result } = renderHook(useStudioCharacterEditingSession);
  act(() => {
    result.current.setCharacterShaperOpen(true);
    result.current.setPoserInitialDataUrl(editTarget.poserInitialDataUrl);
    result.current.setPoserInitialElementId(editTarget.poserInitialElementId);
    result.current.setPoserSeedPropId(editTarget.poserSeedPropId);
  });
  expect(result.current).toMatchObject(editTarget);
  return result;
}

describe("두 캐릭터 편집기에서 공유하는 편집 대상", () => {
  it("관절 편집기로 바꿨다가 돌아오는 동안만 원본과 소품을 유지한다", () => {
    const result = openOriginal();
    act(() => {
      result.current.setCharacterShaperOpen(false);
      result.current.setPoserVrmOpen(true);
    });
    expect(result.current).toMatchObject(editTarget);
    act(() => {
      result.current.setPoserVrmOpen(false);
      result.current.setCharacterShaperOpen(true);
    });
    expect(result.current).toMatchObject(editTarget);
    act(() => result.current.setCharacterShaperOpen(false));
    expect(result.current).toMatchObject(cleared);
  });

  it("뒤로 가기로 마지막 관절 창까지 닫으면 소품을 다음 작업으로 가져오지 않는다", () => {
    const result = openOriginal();
    act(() => result.current.setPoserVrmOpen(true));
    act(() => result.current.setCharacterShaperOpen(false));
    expect(result.current).toMatchObject(editTarget);
    act(() => result.current.setPoserVrmOpen(false));
    expect(result.current).toMatchObject(cleared);
  });

  it("창이 이미 열려 있어도 새 인물은 이전 원고를 덮어쓰지 않는다", () => {
    const result = openOriginal();
    act(() => result.current.openCharacterShaperFromMenu());
    expect(result.current).toMatchObject({ ...cleared, characterShaperOpen: true });
  });
});
