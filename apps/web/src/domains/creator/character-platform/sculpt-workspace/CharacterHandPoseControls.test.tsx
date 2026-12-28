// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_VRM_FINGER_NAMES } from "../../vrm/studio-vrm-finger-curl";
import { createStudioVrmFingerCurlPose, readStudioVrmHandCurlDegrees } from "../../vrm/studio-vrm-hand-poses";
import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { createPropInstance, type PropInstance } from "../../vrm/studio-vrm-props";
import { CharacterHandItems } from "./CharacterHandItems";
import { CharacterHandPoseControls } from "./CharacterHandPoseControls";

import type { CharacterOutputHost } from "./character-sculpt-ui-contract";

afterEach(cleanup);

const index = ["leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal"];
const thumb = ["leftThumbMetacarpal", "leftThumbProximal", "leftThumbDistal"];
type ChangeItem = NonNullable<CharacterOutputHost["changeHandItem"]>;

function show({ held = [] as string[], fixed = [] as string[], missing = [] as string[],
  readOnly = false, comparing = false, preview = false, locked = false, webcamActive = false, isCapturing = false } = {}, shelf?: {
  change: ChangeItem; items: PropInstance[]; side?: "left" | "right" | "both";
}) {
  const toggled = vi.fn();
  const updateFingerCurl = vi.fn();
  const edits = {
    ...createStudioVrmFingerCurlPose("left", 40),
    ...createStudioVrmFingerCurlPose("left", 7, "index"),
  };
  function Controls() {
    const [locks, setLocks] = useState(held);
    const h = poserTestHost({
      vrm: { humanoid: { getNormalizedBoneNode: (name: string) => missing.includes(name) ? null : {} } },
      fingerEdits: edits, lockedPoseBones: locks, vrmCreativeReadOnly: readOnly, updateFingerCurl,
      togglePoseBoneLock: (name: string) => {
        toggled(name);
        setLocks(previous => previous.includes(name) ? previous.filter(key => key !== name) : previous.concat(name));
      },
    });
    return <CharacterHandPoseControls locked={locked}
      h={{ ...h, fixedRotationBones: fixed, webcamActive, isCapturing, vrmPropItems: shelf?.items ?? [], changeHandItem: shelf?.change }}
      binding={{ handSide: shelf?.side ?? "both", setHandSide: vi.fn(), compareActive: comparing, previewEntryId: preview ? "hand" : null }} />;
  }
  render(<Controls />);
  return toggled;
}

const key = (name: string) => screen.getByRole("button", { name });
const slider = (name: string) => screen.getByRole("slider", { name });

function handItem(id: string, bone: "leftHand" | "rightHand") {
  const item = createPropInstance(id, id + bone);
  if (!item?.rig) throw new Error("소품 부착 정보 누락");
  return { ...item, bone, rig: item.rig };
}

describe("손 포즈에서 소품 쥐기", () => {
  it("소품을 바꾸는 기능이 없는 작업실에서는 손가락 조절만 보인다", () => {
    show();
    expect(screen.queryByText("손 소품")).toBeNull();
    expect(slider("오른손 전체 굽힘")).toBeTruthy();
  });

  it("적용할 손만 표시하고 소품을 바꾸거나 놓을 때 해당 손을 지정한다", () => {
    const change = vi.fn<ChangeItem>().mockReturnValue("applied");
    const mug = handItem("mug", "leftHand");
    mug.rig.autoFingerPose = false;
    show({}, { change, items: [mug, handItem("smartphone", "rightHand")], side: "left" });
    expect(screen.getByText("왼손 · 머그컵")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "오른손 소품" })).toBeNull();
    expect(screen.queryByText(/자동 그립이 손 모양보다/)).toBeNull();
    fireEvent.click(key("왼손 스마트폰 쥐기"));
    fireEvent.click(key("왼손 소품 놓기"));
    expect(change.mock.calls).toEqual([["left", "smartphone"], ["left", null]]);
  });

  it("같은 소품 재선택과 빈손 놓기는 무시하고 장갑은 손 소품으로 세지 않는다", () => {
    const change = vi.fn<ChangeItem>().mockReturnValue("applied");
    const phone = handItem("smartphone", "rightHand");
    const gloves = handItem("gloves", "leftHand");
    const hands = [{ side: "left", hand: "왼손" }, { side: "right", hand: "오른손" }] as const;
    const panel = (items: PropInstance[]) => <CharacterHandItems hands={hands} items={items} changeHandItem={change} disabled={false} />;
    const view = render(panel([gloves, phone]));
    expect(screen.getByText("왼손 · 빈손")).toBeTruthy();
    expect(key("오른손 스마트폰 쥐기").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/자동 그립이 손 모양보다/)).toBeTruthy();
    fireEvent.click(key("오른손 스마트폰 쥐기"));
    fireEvent.click(key("왼손 소품 놓기"));
    expect(change).not.toHaveBeenCalled();
    const pencil = key("왼손 연필 쥐기");
    pencil.focus();
    fireEvent.click(pencil);
    view.rerender(panel([gloves, phone, handItem("pencil", "leftHand")]));
    expect(document.activeElement).toBe(pencil);
    expect(pencil.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(pencil);
    fireEvent.click(key("오른손 소품 놓기"));
    expect(change.mock.calls).toEqual([["left", "pencil"], ["right", null]]);
  });

  it("보조 손 영향도가 0이어도 양손으로 든 책을 보호한다", () => {
    const change = vi.fn<ChangeItem>().mockReturnValue("applied");
    const book = handItem("book", "leftHand");
    if (!book.rig.secondary) throw new Error("책의 보조 손 누락");
    book.rig.secondary.influence = 0;
    show({}, { change, items: [book] });
    expect(key("왼손 소품 놓기").hasAttribute("disabled")).toBe(true);
    expect(key("오른손 연필 쥐기").hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/겹친 소품은 고급 편집/)).toBeTruthy();
  });

  it("소품이 겹친 손만 차단한다", () => {
    const change = vi.fn<ChangeItem>().mockReturnValue("applied");
    show({}, { change, items: [handItem("pencil", "rightHand"), handItem("mug", "rightHand")] });
    fireEvent.click(key("오른손 소품 놓기"));
    fireEvent.click(key("왼손 연필 쥐기"));
    expect(change).toHaveBeenCalledExactlyOnceWith("left", "pencil");
  });

  it.each([{ readOnly: true }, { comparing: true }, { preview: true }, { locked: true }, { webcamActive: true }, { isCapturing: true }])("잠긴 동안에는 소품도 그대로 둔다 %o", state => {
    const change = vi.fn<ChangeItem>().mockReturnValue("applied");
    show(state, { change, items: [] });
    fireEvent.click(key("오른손 연필 쥐기"));
    expect(change).not.toHaveBeenCalled();
  });

  it("작업 중, 충돌, 미지원 안내를 해당 손에 표시하고 성공하면 지운다", () => {
    const change = vi.fn<ChangeItem>().mockReturnValueOnce("busy").mockReturnValueOnce("blocked")
      .mockReturnValueOnce("unsupported").mockReturnValue("applied");
    show({}, { change, items: [] });
    for (const reason of ["작업이 끝나면", "고급 편집", "지원하지 않아요"]) {
      fireEvent.click(key("오른손 연필 쥐기"));
      expect(screen.getByRole("alert").textContent).toContain("오른손");
      expect(screen.getByRole("alert").textContent).toContain(reason);
    }
    fireEvent.click(key("오른손 연필 쥐기"));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("캐릭터 작업실 손가락 잠금", () => {
  it("검지를 유지하면 나머지 손가락의 굽힘을 읽고 반대 손은 건드리지 않는다", () => {
    const toggled = show();
    const lock = key("왼손 검지 잠금");
    expect(slider("왼손 전체 굽힘").getAttribute("value")).toBe("7");
    fireEvent.click(lock);
    expect(toggled.mock.calls.flat()).toEqual(index);
    expect(lock.getAttribute("aria-pressed")).toBe("true");
    expect(slider("왼손 검지").hasAttribute("disabled")).toBe(true);
    expect(slider("왼손 전체 굽힘").getAttribute("value")).toBe("40");
    expect(slider("오른손 검지").hasAttribute("disabled")).toBe(false);
    expect(key("오른손 검지 잠금").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(lock);
    expect(lock.getAttribute("aria-pressed")).toBe("false");
    expect(slider("왼손 검지").hasAttribute("disabled")).toBe(false);
  });

  it("고급 편집에서 잠근 마디를 뺀 나머지만 더 잠근다", () => {
    const toggled = show({ held: [index[1]] });
    const lock = key("왼손 검지 나머지 마디 잠금");
    expect(lock.getAttribute("aria-pressed")).toBe("mixed");
    expect(lock.textContent).toContain("1/3");
    fireEvent.click(lock);
    expect(toggled.mock.calls.flat()).toEqual([index[0], index[2]]);
    expect(key("왼손 검지 잠금").getAttribute("aria-pressed")).toBe("true");
  });

  it("손허리뼈가 포함된 엄지에서 원고 고정점과 없는 마디를 보존한다", () => {
    const toggled = show({ fixed: [thumb[1], ...index], missing: [thumb[2]] });
    const lock = key("왼손 엄지 나머지 마디 잠금");
    fireEvent.click(lock);
    fireEvent.click(key("왼손 엄지 잠금"));
    expect(toggled.mock.calls.flat()).toEqual([thumb[0], thumb[0]]);
    expect(lock.getAttribute("aria-pressed")).toBe("mixed");
    expect(key("왼손 검지 원고에 고정").hasAttribute("disabled")).toBe(true);
    expect(key("왼손 검지 원고에 고정").textContent).toContain("고정");
  });

  it("조절 가능한 손가락이 없는 쪽의 전체 굽힘은 비활성화한다", () => {
    show({ held: Object.keys(createStudioVrmFingerCurlPose("left", 0)), missing: index });
    expect(key("왼손 검지 마디 없음").hasAttribute("disabled")).toBe(true);
    expect(key("왼손 검지 마디 없음").textContent).toContain("없음");
    expect(slider("왼손 전체 굽힘").hasAttribute("disabled")).toBe(true);
    expect(slider("오른손 전체 굽힘").hasAttribute("disabled")).toBe(false);
  });

  it.each([{ readOnly: true }, { comparing: true }, { preview: true }])("편집이 막힌 동안 잠금이나 굽힘이 바뀌지 않는다 %o", options => {
    const toggled = show(options);
    fireEvent.click(key("왼손 검지 잠금"));
    expect(toggled).not.toHaveBeenCalled();
    expect(slider("왼손 검지").hasAttribute("disabled")).toBe(true);
  });

  it("다른 네 손가락을 잠가도 살아 있는 손가락에서 전체 입력을 복원한다", () => {
    for (const side of ["left", "right"] as const) {
      for (const value of [0, 12, 30, 48, 59, 60]) {
        const edits = createStudioVrmFingerCurlPose(side, value);
        for (const finger of STUDIO_VRM_FINGER_NAMES) {
          expect(readStudioVrmHandCurlDegrees(edits, side, [finger])).toBe(value);
        }
        expect(readStudioVrmHandCurlDegrees(edits, side, [])).toBeNull();
      }
    }
  });
});
