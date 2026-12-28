// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_VRM_FINGER_NAMES } from "../../vrm/studio-vrm-finger-curl";
import { createStudioVrmFingerCurlPose, readStudioVrmHandCurlDegrees } from "../../vrm/studio-vrm-hand-poses";
import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { createPropInstance, type PropInstance } from "../../vrm/studio-vrm-props";
import { CharacterHandItems } from "./CharacterHandItems";
import { CharacterHandPoseControls } from "./CharacterHandPoseControls";
import { createLinkedCutAttachmentReceipts } from "./linked-cut-attachment-receipts";

import type { CharacterOutputHost } from "./character-sculpt-ui-contract";

import { useI18n } from "@/shared/lib/i18n";

const originalLanguage = useI18n.getState().lang;
afterEach(() => { cleanup(); useI18n.setState({ lang: originalLanguage }); });

const index = ["leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal"];
const thumb = ["leftThumbMetacarpal", "leftThumbProximal", "leftThumbDistal"];
type ChangeItem = NonNullable<CharacterOutputHost["changeHandItem"]>;

function show({ held = [] as string[], fixed = [] as string[], missing = [] as string[],
  readOnly = false, comparing = false, preview = false, locked = false, webcamActive = false, isCapturing = false } = {}, shelf?: {
  change: ChangeItem; items: PropInstance[]; side?: "left" | "right" | "both";
  propFileFailures?: CharacterOutputHost["propFileFailures"];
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
      h={{ ...h, fixedRotationBones: fixed, webcamActive, isCapturing, vrmPropItems: shelf?.items ?? [], changeHandItem: shelf?.change,
        propFileFailures: shelf?.propFileFailures }}
      binding={{ handSide: shelf?.side ?? "both", setHandSide: vi.fn(), compareActive: comparing, previewEntryId: preview ? "hand" : null }} />;
  }
  render(<Controls />);
  return toggled;
}

const key = (name: string) => screen.getByRole("button", { name });
const slider = (name: string) => screen.getByRole("slider", { name });
const handStatus = (name: string) => within(screen.getByRole("group", { name })).getByRole("status");

function handItem(id: string, bone: "leftHand" | "rightHand") {
  const item = createPropInstance(id, id + bone);
  if (!item?.rig) throw new Error("소품 부착 정보 누락");
  return { ...item, bone, rig: item.rig };
}

describe("손 포즈에서 소품 쥐기", () => {
  it("손 탭을 나중에 열어도 파일을 못 읽은 쪽만 안내하고 그 손의 놓기와 정상 복구를 유지한다", () => {
    const change = vi.fn<ChangeItem>().mockReturnValue("applied");
    const left = handItem("smartphone", "leftHand");
    const right = handItem("smartphone", "rightHand");
    const { prop, propFileFailures } = createLinkedCutAttachmentReceipts();
    prop(left.uid, left.propId, "unavailable", "asset-load-failed");
    prop(right.uid, right.propId, "ready");
    show({}, { change, items: [left, right], propFileFailures });
    const row = screen.getByRole("group", { name: "왼손 소품" });
    const alert = within(row).getByRole("alert");
    expect(alert.textContent).toContain("왼손 · 스마트폰");
    expect(alert.textContent).toContain("3D 파일을 불러오지 못했어요. 놓았다가 다시 쥐어 주세요.");
    expect(alert.classList.contains("col-span-full")).toBe(true);
    expect(within(row).getAllByRole("button")).toHaveLength(3);
    for (const button of within(row).getAllByRole("button")) {
      expect(button.classList.contains("min-h-11")).toBe(true);
      expect(button.classList.contains("min-w-[44px]")).toBe(true);
    }
    expect(handStatus("왼손 소품").textContent).toBe("왼손 · 스마트폰");
    expect(handStatus("오른손 소품").textContent).toBe("오른손 · 스마트폰 · 자동 그립");
    expect(screen.queryByText(/자동 그립이 손 모양보다/)).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    fireEvent.click(key("왼손 소품 놓기"));
    expect(change).toHaveBeenCalledExactlyOnceWith("left", null);
    act(() => prop(left.uid, left.propId, "ready"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(handStatus("왼손 소품").textContent).toContain("자동 그립");
    expect(screen.getByText(/자동 그립이 손 모양보다/)).toBeTruthy();
  });

  it("본 연결 대기와 다른 UID는 무시하고 교체 후 이전 파일의 보고를 새 소품에 적용하지 않는다", () => {
    const { prop, propFileFailures } = createLinkedCutAttachmentReceipts();
    const phone = handItem("smartphone", "rightHand");
    const pencil = { ...handItem("pencil", "rightHand"), uid: phone.uid };
    const hands = [{ side: "right", hand: "오른손" }] as const;
    const panel = (item: PropInstance) => <CharacterHandItems hands={hands} items={[item]} disabled={false}
      propFileFailures={propFileFailures} changeHandItem={vi.fn<ChangeItem>()} />;
    const view = render(panel(phone));
    act(() => {
      prop("another", phone.propId, "unavailable", "asset-load-failed");
      prop(phone.uid, phone.propId, "unavailable");
    });
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => prop(phone.uid, phone.propId, "unavailable", "asset-load-failed"));
    expect(screen.getByRole("alert").textContent).toContain("스마트폰");
    expect(screen.queryByText(/자동 그립이 손 모양보다/)).toBeNull();
    view.rerender(panel(pencil));
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => {
      prop(pencil.uid, pencil.propId, "unavailable", "asset-load-failed");
      prop(phone.uid, phone.propId, "detached");
      prop(phone.uid, phone.propId, "unavailable", "asset-load-failed");
    });
    expect(screen.getByRole("alert").textContent).toContain("오른손 · 연필");
    act(() => prop(pencil.uid, pencil.propId, "detached"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("영어로 실패한 손과 소품, 놓고 다시 쥐는 방법을 안내한다", () => {
    useI18n.setState({ lang: "en" });
    const right = handItem("pencil", "rightHand");
    const { prop, propFileFailures } = createLinkedCutAttachmentReceipts();
    show({}, { change: vi.fn<ChangeItem>(), items: [right], propFileFailures });
    act(() => prop(right.uid, right.propId, "unavailable", "asset-load-failed"));
    expect(screen.getByRole("alert").textContent).toContain("Right · Pencil · The 3D file failed to load. Release the item, then hold it again.");
    expect(screen.queryByText(/Auto grip/)).toBeNull();
  });

  it("기본 조작에서 놓지 못하는 양손 소품은 고급 편집으로 안내한다", () => {
    const book = handItem("book", "leftHand");
    const { prop, propFileFailures } = createLinkedCutAttachmentReceipts();
    prop(book.uid, book.propId, "unavailable", "asset-load-failed");
    show({}, { change: vi.fn<ChangeItem>(), items: [book], propFileFailures, side: "left" });
    expect(key("왼손 소품 놓기").hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("고급 편집에서 놓았다가 다시 쥐어 주세요.");
  });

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
    const status = handStatus("왼손 소품");
    expect(status.textContent).toBe("왼손 · 머그컵");
    expect(within(status).getByText("머그컵").closest(".sr-only")).toBeNull();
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
    expect(handStatus("왼손 소품").textContent).toBe("왼손 · 빈손");
    expect(within(handStatus("왼손 소품")).getByText("빈손").closest(".sr-only")).toBeNull();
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

  it("두 손의 이름과 세 버튼이 각각 같은 행에 남고 자동 그립 상태는 소품까지 함께 읽는다", () => {
    show({}, { change: vi.fn<ChangeItem>(), items: [handItem("pencil", "leftHand"), handItem("smartphone", "rightHand")] });
    for (const [hand, item] of [["왼손", "연필"], ["오른손", "스마트폰"]]) {
      const row = screen.getByRole("group", { name: hand + " 소품" });
      const status = within(row).getByRole("status");
      const controls = within(row).getAllByRole("button");
      expect(row.classList.contains("grid")).toBe(true);
      expect(Array.from(row.children)).toEqual([status, ...controls]);
      expect(controls.map(button => button.textContent)).toEqual(["연필", "스마트폰", "놓기"]);
      expect(status.getAttribute("aria-atomic")).toBe("true");
      expect(status.textContent).toBe(hand + " · " + item + " · 자동 그립");
      expect(within(status).getByText(hand).closest(".sr-only")).toBeNull();
      expect(within(status).getByText("자동 그립").closest(".sr-only")).toBeNull();
      const selected = within(row).getByRole("button", { pressed: true });
      expect(selected.textContent).toBe(item);
      expect(selected.getAttribute("aria-disabled")).toBe("true");
      expect(selected.classList.contains("bg-scrim")).toBe(true);
      expect(selected.classList.contains("text-on-scrim")).toBe(true);
    }
  });

  it("영어에서도 양손·자동 그립·빈손을 구분하고 오른손에 연필을 쥔다", () => {
    useI18n.setState({ lang: "en" });
    const change = vi.fn<ChangeItem>().mockReturnValue("applied");
    show({}, { change, items: [handItem("smartphone", "leftHand")] });
    expect(handStatus("Left hand items").textContent).toBe("Left · Smartphone · Auto grip");
    expect(handStatus("Right hand items").textContent).toBe("Right · Empty");
    expect(key("Hold Smartphone in Left hand").getAttribute("aria-pressed")).toBe("true");
    expect(key("Release item in Right hand").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(key("Hold Pencil in Right hand"));
    expect(change).toHaveBeenCalledExactlyOnceWith("right", "pencil");
  });

  it("보조 손 영향도가 0이어도 양손으로 든 책을 보호한다", () => {
    const change = vi.fn<ChangeItem>().mockReturnValue("applied");
    const book = handItem("book", "leftHand");
    if (!book.rig.secondary) throw new Error("책의 보조 손 누락");
    book.rig.secondary.influence = 0;
    show({}, { change, items: [book] });
    for (const hand of ["왼손", "오른손"]) {
      const status = handStatus(hand + " 소품");
      expect(within(status).getByText("책").closest(".sr-only")).toBeNull();
    }
    expect(key("왼손 소품 놓기").hasAttribute("disabled")).toBe(true);
    expect(key("오른손 연필 쥐기").hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/겹친 소품은 고급 편집/)).toBeTruthy();
  });

  it("소품이 겹친 손만 차단한다", () => {
    const change = vi.fn<ChangeItem>().mockReturnValue("applied");
    show({}, { change, items: [handItem("pencil", "rightHand"), handItem("mug", "rightHand")] });
    expect(handStatus("오른손 소품").textContent).toBe("오른손 · 연필, 머그컵");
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
      expect(screen.getByRole("alert").classList.contains("col-span-full")).toBe(true);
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
