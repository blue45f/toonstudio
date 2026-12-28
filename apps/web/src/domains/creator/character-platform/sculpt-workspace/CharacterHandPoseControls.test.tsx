// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_VRM_FINGER_NAMES } from "../../vrm/studio-vrm-finger-curl";
import { createStudioVrmFingerCurlPose, readStudioVrmHandCurlDegrees } from "../../vrm/studio-vrm-hand-poses";
import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { CharacterHandPoseControls } from "./CharacterHandPoseControls";

afterEach(cleanup);

const index = ["leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal"];
const thumb = ["leftThumbMetacarpal", "leftThumbProximal", "leftThumbDistal"];

function show({ held = [] as string[], fixed = [] as string[], missing = [] as string[],
  readOnly = false, comparing = false, preview = false } = {}) {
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
    return <CharacterHandPoseControls locked={false} h={{ ...h, fixedRotationBones: fixed }}
      binding={{ handSide: "both", setHandSide: vi.fn(), compareActive: comparing, previewEntryId: preview ? "hand" : null }} />;
  }
  render(<Controls />);
  return toggled;
}

const key = (name: string) => screen.getByRole("button", { name });
const slider = (name: string) => screen.getByRole("slider", { name });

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
