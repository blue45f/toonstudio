// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  StudioBg3dWebtoonBackgroundPicker,
  type StudioBg3dWebtoonBackgroundPickerProps,
  type StudioBg3dWebtoonBuildParts,
  type StudioBg3dWebtoonCameraView,
} from "./StudioBg3dWebtoonBackgroundPicker";
import {
  STUDIO_BG3D_BUILD_FAILED_NOTICE,
  STUDIO_BG3D_FOCUS_BUILT_LABEL,
  STUDIO_BG3D_RESTORE_WALLS_LABEL,
} from "./studio-bg3d-build-notice";
import { studioBg3dRoomFurnitureParts } from "./studio-bg3d-room-furniture";
import { buildStudioBg3dWebtoonBackground, STUDIO_BG3D_WEBTOON_BACKGROUNDS } from "./studio-bg3d-webtoon-background-templates";

import { createStudioBg3dGeneratedPartsCommand } from "./studio-bg3d-generated-parts-command";
import {
  createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dGlbAttachment,
  parseStudioBg3dSceneDocument, STUDIO_BG3D_GLB_MIME,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { STUDIO_BG3D_REA_COMPETITOR_PROFILES } from "./studio-bg3d-rea-primitives";
import { studioBg3dKelvinToHexColor } from "./studio-bg3d-sun-rig";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../workspace/background-3d-metadata";

afterEach(cleanup);

const OUTSIDE_SOUTH: StudioBg3dWebtoonCameraView = { position: [0, 2, 14], target: [0, 1, 0] };
const INSIDE: StudioBg3dWebtoonCameraView = { position: [0, 1.6, 0], target: [1, 1.4, -2] };

/** 호스트 대역: buildParts 를 실제로 호출해 결과를 기록하고, accepted 로 커밋 성공 여부를 흉내 낸다. */
function renderPicker(
  options: {
    view?: StudioBg3dWebtoonCameraView;
    accepted?: boolean;
    existingCount?: number;
  } & Partial<StudioBg3dWebtoonBackgroundPickerProps> = {},
) {
  const { view = OUTSIDE_SOUTH, accepted = true, existingCount = 0, ...props } = options;
  const committed: BgPrimitive[][] = [];
  const onBuild = vi.fn((buildParts: StudioBg3dWebtoonBuildParts) => {
    const parts = buildParts(existingCount, view);
    if (accepted) committed.push(parts);
    return accepted;
  });
  const onAutoCutawayChange = vi.fn();
  const utils = render(
    <StudioBg3dWebtoonBackgroundPicker
      autoCutaway={false}
      onAutoCutawayChange={onAutoCutawayChange}
      onBuild={onBuild}
      {...props}
    />,
  );
  return { ...utils, onBuild, onAutoCutawayChange, committed };
}

const card = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label} 만들기`, "u") });
const restoreButton = () => screen.queryByRole("button", { name: STUDIO_BG3D_RESTORE_WALLS_LABEL });
const focusButton = () => screen.queryByRole("button", { name: STUDIO_BG3D_FOCUS_BUILT_LABEL });
const CORNER_OUTSIDE: StudioBg3dWebtoonCameraView = { position: [12, 2, 6], target: [0, 1, 0] };

describe("StudioBg3dWebtoonBackgroundPicker", () => {
  it("남은 부품 수로 배치 가능 여부를 계산하고 추천 소품을 빼거나 되살려도 원고는 바꾸지 않는다", () => {
    const { onBuild, onAutoCutawayChange, rerender } = renderPicker({ availableParts: 0 });
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    fireEvent.change(screen.getByTestId("bg3d-varco3d-diorama-select"), { target: { value: "diorama_modern_cafe" } });
    const place = screen.getByRole("button", { name: "배경과 소품 배치" });
    const hint = () => screen.getByText(/이 구성을 넣으려면 장면에 부품/u);
    const missing = () => Number(hint().textContent?.match(/부품 (\d+)개/u)?.[1]);
    const withProps = missing();
    expect(place.hasAttribute("disabled")).toBe(true);
    expect(place.getAttribute("aria-describedby")).toBe(hint().id);
    expect(hint().getAttribute("role")).toBe("status");
    fireEvent.click(place);
    fireEvent.click(screen.getByRole("button", { name: "선택한 소품 모두 빼기" }));
    const room = missing();
    expect(room).toBeGreaterThan(0);
    expect(room).toBeLessThan(withProps);
    expect(document.querySelector("canvas")).toBeNull();
    rerender(<StudioBg3dWebtoonBackgroundPicker autoCutaway={false} onBuild={onBuild}
      onAutoCutawayChange={onAutoCutawayChange} availableParts={room} />);
    expect(place.hasAttribute("disabled")).toBe(false);
    expect(place.hasAttribute("aria-describedby")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "추천으로 되돌리기" }));
    expect(missing()).toBe(withProps - room);
    expect(place.hasAttribute("disabled")).toBe(true);
    expect(onBuild).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "선택한 소품 모두 빼기" }));
    fireEvent.click(place);
    expect(onBuild).toHaveBeenCalledTimes(1);
  });

  it("요청할 때만 구조를 열고 미리보기 없이도 추천 조합으로 돌려 놓거나 배치할 수 있다", async () => {
    const { onBuild } = renderPicker();
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    fireEvent.change(screen.getByTestId("bg3d-varco3d-diorama-select"), { target: { value: "diorama_modern_cafe" } });
    const table = screen.getByTestId("bg3d-varco3d-prop-prop_cafe_table_set");
    expect(table.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector("canvas")).toBeNull();
    const toggle = screen.getByRole("button", { name: "구조 미리보기" });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(await screen.findByText(/미리보기를 열 수 없어요/u)).toBeTruthy();
    fireEvent.click(table);
    expect(table.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "추천으로 되돌리기" }));
    expect(table.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(document.querySelector("canvas")).toBeNull();
    expect(onBuild).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("bg3d-varco3d-diorama-build-btn"));
    expect(onBuild).toHaveBeenCalledOnce();
  });

  it("교실·복도·거리 카드를 카탈로그 설명과 함께 보여 준다", () => {
    renderPicker();
    expect(screen.getByRole("heading", { name: "원클릭 웹툰 배경" })).toBeTruthy();
    for (const entry of STUDIO_BG3D_WEBTOON_BACKGROUNDS) {
      expect(card(entry.label).textContent).toContain(entry.description);
    }
    expect(screen.getAllByRole("button").filter((button) => /만들기/u.test(button.textContent ?? ""))).toHaveLength(3);
  });

  it("안내문의 수치는 카탈로그가 실제로 만드는 값과 같다", () => {
    renderPicker();
    const intro = screen.getByText(/사람 키 기준 실제 크기/u).textContent ?? "";
    const classroom = STUDIO_BG3D_WEBTOON_BACKGROUNDS.find((entry) => entry.id === "classroom")!;
    const street = STUDIO_BG3D_WEBTOON_BACKGROUNDS.find((entry) => entry.id === "street")!;
    if (classroom.kind !== "room" || street.kind !== "street") throw new Error("카탈로그 종류가 바뀌었습니다");
    const doorHeights = classroom.spec.openings.filter((opening) => opening.type === "door").map((door) => door.height);
    const desk = studioBg3dRoomFurnitureParts("deskSet", classroom.spec.wallHeight).find((part) => part.name === "책상 상판")!;
    expect(intro).toContain(`문 ${doorHeights[0]}m`);
    expect(intro).toContain(`책상 윗면 ${Number((desk.offset[1] + desk.scale[1] / 2).toFixed(2))}m`);
    expect(intro).toContain(`층고 ${street.spec.floorHeight}m`);
  });

  it("카드를 누르면 호스트에 도형 묶음 만들기 함수를 한 번 넘긴다", () => {
    const { onBuild, committed } = renderPicker();
    fireEvent.click(card("교실"));
    expect(onBuild).toHaveBeenCalledTimes(1);
    expect(committed).toHaveLength(1);
    // 교실은 미닫이문·미서기 창·평천장·걸레받이를 쓴다(2026-10-23, 99 → 134).
    expect(committed[0]).toHaveLength(134);
    expect(committed[0].every((item) => typeof item.id === "string" && item.id.length > 0)).toBe(true);
  });

  it.each([
    ["교실", 134],
    ["복도", 100],
    ["거리", 96],
  ] as const)("%s: 호스트가 넘긴 기존 도형 수와 카메라 뷰로 %i개 도형을 만든다", (label, count) => {
    const { committed } = renderPicker({ existingCount: 7 });
    fireEvent.click(card(label));
    expect(committed[0]).toHaveLength(count);
    // 기존 도형이 7개면 X 로 밀려 첫 도형이 원점에 있지 않다.
    expect(committed[0][0].position[0]).not.toBe(0);
  });

  it("자동 단면이 꺼져 있으면 아무 벽도 숨기지 않고 안내에도 숨김 문구와 되돌리기 버튼이 없다", () => {
    const { committed } = renderPicker({ autoCutaway: false, onShowParts: vi.fn() });
    fireEvent.click(card("교실"));
    expect(committed[0].some((item) => item.visible === false)).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("교실 추가 완료 · 오브젝트 134개.");
    expect(restoreButton()).toBeNull();
  });

  it("자동 단면이 켜져 있고 카메라가 방 밖이면 카메라 쪽 벽 조각 수와 되돌리는 길을 알린다", () => {
    const { committed } = renderPicker({ autoCutaway: true, onShowParts: vi.fn() });
    fireEvent.click(card("교실"));
    const hidden = committed[0].filter((item) => item.visible === false);
    expect(hidden.length).toBeGreaterThan(0);
    // 숨긴 벽에 붙은 걸레받이도 함께 숨고, 안내는 벽 이름표(앞벽)로 묶어 센다.
    expect(hidden.every((item) => item.name?.startsWith("앞벽 "))).toBe(true);
    expect(hidden.some((item) => item.name === "앞벽 벽체")).toBe(true);
    expect(screen.getByRole("status").textContent).toBe(
      `교실 추가 완료 · 오브젝트 134개. 시선을 가리는 앞벽 ${hidden.length}조각을 숨겼어요. 아래 '숨긴 벽 되돌리기'나 레이어 목록의 눈 아이콘으로 다시 켤 수 있어요.`,
    );
    expect(restoreButton()).toBeTruthy();
  });

  it("벽이 둘 이상 숨겨지면 벽마다 조각 수를 나눠 알린다(복도 앞벽은 조각이 많다)", () => {
    const { committed } = renderPicker({ autoCutaway: true, view: CORNER_OUTSIDE, onShowParts: vi.fn() });
    fireEvent.click(card("복도"));
    const count = (name: string) => committed[0].filter((item) => item.visible === false && item.name === name).length;
    // 벽 이름표로 묶은 수: 벽체 조각 + 그 벽의 창틀·창짝·문틀·걸레받이.
    const group = (wall: string) => committed[0].filter((item) => item.visible === false && item.name?.startsWith(`${wall} `)).length;
    expect(count("앞벽 벽체")).toBeGreaterThan(1);
    expect(count("오른벽 벽체")).toBeGreaterThan(0);
    expect(group("앞벽")).toBeGreaterThan(count("앞벽 벽체"));
    expect(screen.getByRole("status").textContent).toContain(
      `시선을 가리는 앞벽 ${group("앞벽")}조각·오른벽 ${group("오른벽")}조각을 숨겼어요.`,
    );
  });

  it("숨긴 벽 되돌리기: 방금 숨긴 조각의 id 만 호스트에 넘기고, 안내가 바뀌며 버튼이 사라진다", () => {
    const onShowParts = vi.fn();
    const { committed } = renderPicker({ autoCutaway: true, onShowParts });
    fireEvent.click(card("교실"));
    const hiddenIds = committed[0].filter((item) => item.visible === false).map((item) => item.id);
    fireEvent.click(restoreButton()!);
    expect(onShowParts).toHaveBeenCalledTimes(1);
    expect(onShowParts).toHaveBeenCalledWith(hiddenIds);
    expect(screen.getByRole("status").textContent).toBe(
      `교실 추가 완료 · 오브젝트 134개. 숨겼던 앞벽 ${hiddenIds.length}조각을 다시 보이게 했어요.`,
    );
    expect(restoreButton()).toBeNull();
  });

  it("호스트 콜백을 주지 않으면 되돌리기 버튼을 그리지 않는다", () => {
    renderPicker({ autoCutaway: true });
    fireEvent.click(card("교실"));
    expect(restoreButton()).toBeNull();
  });

  it("새 배경을 만들면 이전 배경의 되돌리기 버튼은 새 배경 기준으로 바뀐다", () => {
    const onShowParts = vi.fn();
    const { committed } = renderPicker({ autoCutaway: true, onShowParts });
    fireEvent.click(card("교실"));
    fireEvent.click(card("거리"));
    expect(restoreButton()).toBeNull();
    fireEvent.click(card("교실"));
    fireEvent.click(restoreButton()!);
    expect(onShowParts).toHaveBeenCalledTimes(1);
    expect(onShowParts).toHaveBeenCalledWith(committed[2].filter((item) => item.visible === false).map((item) => item.id));
  });

  it("비활성 상태에서는 되돌리기 버튼도 잠긴다", () => {
    const { rerender, onBuild } = renderPicker({ autoCutaway: true, onShowParts: vi.fn() });
    fireEvent.click(card("교실"));
    rerender(
      <StudioBg3dWebtoonBackgroundPicker autoCutaway onAutoCutawayChange={vi.fn()} onBuild={onBuild} onShowParts={vi.fn()} disabled />,
    );
    expect((restoreButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("카메라가 방 안이면 단면을 켜도 숨기지 않는다", () => {
    const { committed } = renderPicker({ autoCutaway: true, view: INSIDE, onShowParts: vi.fn() });
    fireEvent.click(card("복도"));
    expect(committed[0].some((item) => item.visible === false)).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("복도 추가 완료 · 오브젝트 100개.");
    expect(restoreButton()).toBeNull();
  });

  it("거리에는 벽이 없어 단면이 켜져 있어도 그대로 만든다", () => {
    const { committed } = renderPicker({ autoCutaway: true, onShowParts: vi.fn() });
    fireEvent.click(card("거리"));
    expect(committed[0]).toHaveLength(96);
    expect(committed[0].some((item) => item.visible === false)).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("거리 추가 완료 · 오브젝트 96개.");
    expect(restoreButton()).toBeNull();
  });

  it("처음 만드는 배경은 원점에 놓이므로 위치 안내와 이동 버튼이 없다", () => {
    renderPicker({ existingCount: 0, onFocusBuilt: vi.fn() });
    fireEvent.click(card("교실"));
    expect(screen.getByRole("status").textContent).not.toContain("떨어진 곳");
    expect(focusButton()).toBeNull();
  });

  it("기존 도형이 있어 옆으로 밀린 새 배경은 얼마나 떨어졌는지 알리고 '새로 만든 곳 보기'로 화면을 맞춘다", () => {
    const onFocusBuilt = vi.fn();
    const { committed } = renderPicker({ existingCount: 99, onFocusBuilt });
    fireEvent.click(card("교실"));
    const shift = committed[0][0].position[0] - 0; // 첫 도형(바닥)의 중심 X = 오프셋
    expect(shift).toBeCloseTo(99 * (9 / 6), 10);
    expect(screen.getByRole("status").textContent).toContain(
      "기존 오브젝트와 겹치지 않게 +X 방향으로 148.5m 떨어진 곳에 만들었어요. 화면에 보이지 않으면 '새로 만든 곳 보기'를 눌러 주세요.",
    );
    fireEvent.click(focusButton()!);
    expect(onFocusBuilt).toHaveBeenCalledTimes(1);
    // 안내는 그대로 남는다(되돌리기 버튼 등 다른 버튼이 있어도 영향이 없다).
    expect(screen.getByRole("status").textContent).toContain("148.5m");
  });

  it("이동 콜백을 주지 않으면 위치 안내 문장은 있어도 버튼은 그리지 않는다", () => {
    renderPicker({ existingCount: 12 });
    fireEvent.click(card("거리"));
    expect(screen.getByRole("status").textContent).toContain("떨어진 곳에 만들었어요");
    expect(focusButton()).toBeNull();
  });

  it("호스트가 받아들이지 않으면(한도·준비 중) 원인과 다음 행동을 알린다", () => {
    renderPicker({ accepted: false });
    fireEvent.click(card("교실"));
    expect(screen.getByRole("status").textContent).toBe(STUDIO_BG3D_BUILD_FAILED_NOTICE);
    expect(screen.getByRole("status").textContent).toContain("지금은 추가하지 못했어요");
    expect(screen.getByRole("status").textContent).toContain("다시 시도");
  });

  it("호스트가 undefined 를 돌려줘도 성공으로 보지 않는다", () => {
    const onBuild = vi.fn((buildParts: StudioBg3dWebtoonBuildParts) => {
      buildParts(0, OUTSIDE_SOUTH);
      return undefined;
    });
    render(<StudioBg3dWebtoonBackgroundPicker autoCutaway={false} onAutoCutawayChange={vi.fn()} onBuild={onBuild} />);
    fireEvent.click(card("복도"));
    expect(screen.getByRole("status").textContent).toContain("지금은 추가하지 못했어요");
  });

  it("호스트가 더한 도형 목록을 돌려줘도 성공으로 본다(실제 호스트의 반환값)", () => {
    const onBuild = vi.fn((buildParts: StudioBg3dWebtoonBuildParts) => buildParts(0, OUTSIDE_SOUTH));
    render(<StudioBg3dWebtoonBackgroundPicker autoCutaway={false} onAutoCutawayChange={vi.fn()} onBuild={onBuild} />);
    fireEvent.click(card("복도"));
    expect(screen.getByRole("status").textContent).toBe("복도 추가 완료 · 오브젝트 100개.");
  });

  it("두 번째 추가는 첫 번째 안내를 새 안내로 바꾼다", () => {
    renderPicker();
    fireEvent.click(card("교실"));
    fireEvent.click(card("거리"));
    expect(screen.getByRole("status").textContent).toBe("거리 추가 완료 · 오브젝트 96개.");
  });

  it("자동 단면 스위치는 현재 값을 보여 주고 누르면 반대 값을 알린다", () => {
    const { onAutoCutawayChange, rerender, onBuild } = renderPicker({ autoCutaway: false });
    const off = screen.getByRole("switch", { name: "자동 단면 (카메라 쪽 벽 숨김)" });
    expect(off.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(off);
    expect(onAutoCutawayChange).toHaveBeenLastCalledWith(true);
    rerender(<StudioBg3dWebtoonBackgroundPicker autoCutaway onAutoCutawayChange={onAutoCutawayChange} onBuild={onBuild} />);
    const on = screen.getByRole("switch", { name: "자동 단면 (카메라 쪽 벽 숨김)" });
    expect(on.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(on);
    expect(onAutoCutawayChange).toHaveBeenLastCalledWith(false);
    expect(onBuild).not.toHaveBeenCalled();
  });

  it("비활성 상태에서는 카드와 스위치가 모두 잠긴다", () => {
    const { onBuild, onAutoCutawayChange } = renderPicker({ disabled: true });
    for (const label of ["교실", "복도", "거리"]) {
      const button = card(label) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    const toggle = screen.getByRole("switch") as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    fireEvent.click(toggle);
    expect(onBuild).not.toHaveBeenCalled();
    expect(onAutoCutawayChange).not.toHaveBeenCalled();
  });

  it("복도 디오라마는 실제 복도와 선택한 책걸상·사물함을 출입구를 피해 한 번에 배치한다", () => {
    const existingCount = 2;
    const { committed, onBuild } = renderPicker({ existingCount, autoCutaway: true, onShowParts: vi.fn() });
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    expect(screen.getByTestId("bg3d-world-shaper-box").textContent).not.toContain("VARCO");
    fireEvent.click(screen.getByTestId("bg3d-varco3d-diorama-build-btn"));
    const [scene] = committed;
    const hall = buildStudioBg3dWebtoonBackground("corridor", existingCount, { autoCutawayCamera: OUTSIDE_SOUTH });
    if (!scene || !hall) throw new Error("복도 배경을 만들지 못했습니다.");
    expect(onBuild).toHaveBeenCalledTimes(1);
    expect(new Set(scene.map((part) => part.id)).size).toBe(scene.length);
    const structure = (part: BgPrimitive) => [part.kind, part.name, part.position, part.scale, part.visible];
    expect(scene.slice(0, hall.primitives.length).map(structure)).toEqual(hall.primitives.map(structure));
    const extras = scene.slice(hall.primitives.length);
    const lights = extras.filter((item) => item.tags?.includes("rea-ceiling-light"));
    expect(lights).toHaveLength(4);
    for (const light of lights) {
      expect(light.position[1] + light.scale[1] / 2).toBeCloseTo(3);
      expect(light.position[2]).toBe(0);
    }
    const signs = extras.filter(item => item.tags?.includes("varco3d-diorama-detail"));
    const plates = signs.filter(item => item.name?.endsWith("교실 표지판"));
    expect(plates.map(part => part.position[0] - hall.anchorX)).toEqual([-5.25, -1.75, 1.75, 5.25]);
    for (const plate of plates) expect(plate.position[1] - plate.scale[1] / 2).toBeGreaterThan(2.1);
    const props = extras.filter(item => !lights.includes(item) && !signs.includes(item));
    const anchors = props.filter((item) => item.tags?.includes("varco3d-prop"));
    expect(anchors.map((item) => item.componentRef?.id)).toEqual(["prop_school_desk_chair", "prop_school_steel_lockers"]);
    for (const item of anchors) expect(item.tags).toContain(item.componentRef?.id);
    for (const item of props) {
      expect(item.name).not.toContain("VARCO");
      const distanceX = Math.abs(item.position[0] - hall.anchorX);
      // 가장 바깥 교실 문의 끝은 5.75m, 동서 벽의 안쪽은 7.35m이다.
      expect(distanceX - item.scale[0] / 2).toBeGreaterThan(5.75);
      expect(distanceX + item.scale[0] / 2).toBeLessThan(7.35);
      expect(item.position[2] - item.scale[2] / 2).toBeGreaterThan(-1.15);
      expect(item.position[2] + item.scale[2] / 2).toBeLessThan(0);
    }
  });

  it("장소를 바꾸면 맞는 소품을 추천하고 직접 선택한 뒤에는 사용자의 구성을 유지한다", () => {
    renderPicker();
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    const scene = screen.getByTestId("bg3d-varco3d-diorama-select");
    const desk = screen.getByTestId("bg3d-varco3d-prop-prop_school_desk_chair");
    const table = screen.getByTestId("bg3d-varco3d-prop-prop_cafe_table_set");
    expect(desk.getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(scene, { target: { value: "diorama_modern_cafe" } });
    expect(desk.getAttribute("aria-pressed")).toBe("false");
    expect(table.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(table);
    fireEvent.change(scene, { target: { value: "diorama_school_hallway" } });
    expect(desk.getAttribute("aria-pressed")).toBe("false");
    expect(table.getAttribute("aria-pressed")).toBe("false");
  });

  it("카페에는 에스프레소 바를 한 번 놓고 추천한 원탁에 의자 두 개를 붙인다", () => {
    const { committed } = renderPicker();
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    fireEvent.change(screen.getByTestId("bg3d-varco3d-diorama-select"), { target: { value: "diorama_modern_cafe" } });
    fireEvent.click(screen.getByTestId("bg3d-varco3d-diorama-build-btn"));
    const parts = committed[0];
    expect(parts.some(part => part.tags?.includes("prop-cafe-counter"))).toBe(true);
    expect(parts.some(part => part.id.startsWith("varco-diorama-focal-counter-"))).toBe(false);
    expect(parts.filter(part => part.tags?.includes("varco3d-prop") && part.tags.includes("prop_cafe_table_set"))).toHaveLength(1);
  });

  it("도형 디오라마 22종과 한국 웹툰 소품 21종을 선택해 3D 장면에 배치한다", () => {
    const { committed } = renderPicker({ autoCutaway: false });
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    const dioramaSelect = screen.getByTestId("bg3d-varco3d-diorama-select") as HTMLSelectElement;
    expect(dioramaSelect.options).toHaveLength(22);

    fireEvent.change(dioramaSelect, { target: { value: "diorama_rofan_imperial_ballroom" } });
    fireEvent.click(screen.getByTestId("bg3d-varco3d-prop-prop_hanok_main_gate"));
    fireEvent.click(screen.getByTestId("bg3d-varco3d-diorama-build-btn"));

    expect(committed).toHaveLength(1);
    const varcoProps = committed[0]!.filter((item) => item.tags?.includes("varco3d-prop"));
    const varcoPropDetails = committed[0]!.filter((item) =>
      item.tags?.includes("varco3d-prop-detail"),
    );
    const dioramaDetails = committed[0]!.filter((item) =>
      item.tags?.includes("varco3d-diorama-detail"),
    );
    expect(varcoProps).toHaveLength(3);
    expect(varcoPropDetails.length).toBeGreaterThanOrEqual(15);
    expect(dioramaDetails.length).toBeGreaterThanOrEqual(10);
    expect(screen.getByRole("status").textContent).toContain(
      "로판 황궁 대연회장 샹들리에 디오라마 (+소품 3종) 추가 완료",
    );
  });

  it("연출을 고른 뒤 Tripo 구도 연습용 도형에도 색온도와 창 가리개를 반영한다", () => {
    const { committed } = renderPicker({ autoCutaway: false });
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));

    const reaSelect = screen.getByTestId("bg3d-rea-competitor-select") as HTMLSelectElement;
    expect(reaSelect.options).toHaveLength(8);
    fireEvent.change(reaSelect, { target: { value: "snaptoon-unreal-npr" } });
    expect(screen.getByTestId("bg3d-rea-competitor-readout").textContent).toContain("색온도");

    const tripoSelect = screen.getByTestId("bg3d-tripo3d-kit-select") as HTMLSelectElement;
    expect(tripoSelect.options).toHaveLength(17);
    fireEvent.change(tripoSelect, {
      target: { value: "tripo3d-h31-bg-romance-fantasy-palace-courtyard" },
    });

    fireEvent.click(screen.getByTestId("bg3d-tripo3d-part-courtyard-balustrade"));
    fireEvent.click(screen.getByTestId("bg3d-tripo3d-kit-build-btn"));

    expect(committed).toHaveLength(1);
    const [kit] = committed;
    if (!kit) throw new Error("구도 연습용 배경을 배치하지 못했습니다.");
    const tripoKitParts = kit.filter((item) => item.tags?.includes("tripo3d-bg-kit"));
    expect(tripoKitParts.length).toBe(4);
    expect(tripoKitParts[0]?.color).not.toBe("#334155");
    expect(kit.some((part) => part.name?.endsWith(" 롤스크린"))).toBe(true);
    expect(kit.find((part) => part.tags?.includes("rea-ceiling-light"))?.color)
      .toBe(studioBg3dKelvinToHexColor(3600));
    expect(screen.getByRole("status").textContent).toContain("3파츠");
  });

  it("연출 선택은 효과를 설명하고 배치 전에는 카메라·도형·실행 이력을 건드리지 않는다", () => {
    const onFocusBuilt = vi.fn();
    const { onBuild, rerender, onAutoCutawayChange } = renderPicker({ onFocusBuilt });
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    const chooser = screen.getByRole("combobox", { name: "배경 연출" }) as HTMLSelectElement;
    const description = document.getElementById(chooser.getAttribute("aria-describedby") ?? "");
    const effect = screen.getByTestId("bg3d-rea-competitor-readout");
    expect(description?.contains(effect)).toBe(true);
    expect(effect.getAttribute("aria-live")).toBe("polite");
    expect(description?.textContent).toContain("카메라와 인물은 그대로");
    expect(chooser.classList.contains("min-h-11")).toBe(true);
    expect(new Set(Array.from(chooser.options, (item) => item.text)).size).toBe(8);
    expect(screen.getByTestId("bg3d-world-shaper-box").textContent)
      .not.toMatch(/VARCO|에이콘|스냅툰|클립스튜디오|스케치업|돈드로우|블렌더|Freestyle|MCP|GLBForge|FOV|Tri\b|외곽선/iu);
    for (const profile of STUDIO_BG3D_REA_COMPETITOR_PROFILES) {
      fireEvent.change(chooser, { target: { value: profile.id } });
      expect(chooser.selectedOptions[0]?.text).toBe(profile.set.labelKo);
      expect(effect.textContent).toBe(profile.set.detailKo);
      expect(profile.set.labelEn).toMatch(/[a-z]/iu);
      expect(profile.set.detailEn).toMatch(/[a-z]/iu);
    }
    expect(onBuild).not.toHaveBeenCalled();
    expect(onFocusBuilt).not.toHaveBeenCalled();
    expect(onAutoCutawayChange).not.toHaveBeenCalled();
    rerender(<StudioBg3dWebtoonBackgroundPicker autoCutaway onAutoCutawayChange={onAutoCutawayChange} onBuild={onBuild} disabled />);
    expect(chooser.disabled).toBe(true);
  });

  it("같은 복도에 8가지 연출을 적용해 색·창·천장 구조가 실제로 다르고, 앞에서 만든 묶음은 그대로인지 확인한다", () => {
    const onFocusBuilt = vi.fn();
    const { onBuild, committed } = renderPicker({ autoCutaway: false, onFocusBuilt });
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    const chooser = screen.getByRole("combobox", { name: "배경 연출" }) as HTMLSelectElement;
    let first = "";
    for (const option of Array.from(chooser.options)) {
      fireEvent.change(chooser, { target: { value: option.value } });
      fireEvent.click(screen.getByTestId("bg3d-varco3d-diorama-build-btn"));
      expect(onBuild).toHaveBeenLastCalledWith(expect.any(Function), {
        labelKo: expect.stringContaining(option.text), selectAll: true, immediateHistory: true,
      });
      if (!first) first = JSON.stringify(committed[0]);
    }
    expect(JSON.stringify(committed[0])).toBe(first);
    expect(committed).toHaveLength(8);
    expect(onFocusBuilt).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: STUDIO_BG3D_FOCUS_BUILT_LABEL }));
    expect(onFocusBuilt).toHaveBeenCalledOnce();
    expect(new Set(committed.map((parts) => parts[0]?.color)).size).toBe(8);
    for (const parts of committed) {
      expect(parts.some((part) => part.visible === false)).toBe(false);
      expect(parts.filter((part) => part.tags?.includes("varco3d-prop"))).toHaveLength(2);
    }
    const [day, sunset, mono, open, accent, blue, dialogue, ink] = committed;
    if (!day || !sunset || !mono || !open || !accent?.[0] || !blue?.[0] || !dialogue?.[0] || !ink) {
      throw new Error("연출을 적용하지 못한 복도가 있습니다.");
    }
    const channels = (hex: string) => {
      const value = Number.parseInt(hex.slice(1), 16);
      return [value >> 16, (value >> 8) & 255, value & 255] as const;
    };
    const chroma = (hex: string) => Math.max(...channels(hex)) - Math.min(...channels(hex));
    const blind = (parts: BgPrimitive[]) => parts.find((part) => part.name?.endsWith(" 롤스크린"));
    expect(blind(day)).toBeUndefined();
    const lowBlind = blind(blue);
    const prop = accent.find((part) => part.tags?.includes("varco3d-prop"));
    if (!lowBlind || !prop) throw new Error("가리개나 소품이 빠졌습니다.");
    expect(blind(sunset)?.scale[1]).toBeLessThan(lowBlind.scale[1]);
    expect(mono.every((part) => chroma(part.color) === 0)).toBe(true);
    expect(open.some((part) => /천장|창틀|창짝/u.test(part.name ?? ""))).toBe(false);
    expect(open.some((part) => part.name?.endsWith(" 문틀"))).toBe(true);
    expect(chroma(prop.color)).toBeGreaterThan(chroma(accent[0].color));
    expect(channels(blue[0].color)[2]).toBeGreaterThan(channels(blue[0].color)[0]);
    expect(channels(dialogue[0].color)[0]).toBeGreaterThan(channels(blue[0].color)[0]);
    expect(ink.some((part) => part.name?.endsWith(" 창짝") && Math.abs(part.rotation[1]) > 0.1)).toBe(true);
  });

  it("대사 장면은 현재 카메라와 초점 사이만 비우고 왼쪽 가구·소품·기존 구도를 유지한다", () => {
    const existingCount = 2;
    const center = existingCount * (8.4 / 6);
    const x = center + 1.9;
    const view: StudioBg3dWebtoonCameraView = { position: [x, 1.6, 14], target: [x, 1, 0] };
    const original = JSON.stringify(view);
    const onFocusBuilt = vi.fn();
    const { committed } = renderPicker({ view, onFocusBuilt, existingCount });
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    const place = screen.getByTestId("bg3d-world-shaper-build-btn");
    fireEvent.click(place);
    fireEvent.change(screen.getByRole("combobox", { name: "배경 연출" }), { target: { value: "dondraw-webtoon-stage" } });
    fireEvent.click(place);
    const tables = (parts: BgPrimitive[]) => parts.filter((part) => part.name === "테이블 상판");
    const [before, after] = committed;
    if (!before || !after) throw new Error("비교에 필요한 두 장면을 만들지 못했습니다.");
    expect(tables(before).some((part) => part.position[0] > center)).toBe(true);
    const visible = tables(after);
    expect(visible).toHaveLength(2);
    expect(visible.every((part) => part.position[0] < center)).toBe(true);
    expect(after.filter((part) => part.name === "테이블 다리")).toHaveLength(visible.length * 4);
    expect(after.some((part) => part.name === "교탁 본체")).toBe(true);
    expect(onFocusBuilt).not.toHaveBeenCalled();
    expect(JSON.stringify(view)).toBe(original);
  });

  it("비스듬히 내려다볼 때 천장과 등만 함께 숨기고 선택한 한 묶음의 조각만 복구한다", () => {
    const onShowParts = vi.fn();
    const { committed } = renderPicker({
      autoCutaway: true,
      view: { position: [0, 10, 2], target: [0, 1, 0] },
      onShowParts,
    });
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    fireEvent.change(screen.getByTestId("bg3d-varco3d-diorama-select"), {
      target: { value: "diorama_rofan_imperial_ballroom" },
    });
    fireEvent.click(screen.getByTestId("bg3d-varco3d-diorama-build-btn"));
    const [scene] = committed;
    if (!scene) throw new Error("무도회장을 만들지 못했습니다.");
    const hidden = scene.filter((part) => part.visible === false);
    expect(hidden.filter((part) => part.name === "천장")).toHaveLength(1);
    expect(hidden.filter((part) => part.tags?.includes("rea-ceiling-light"))).toHaveLength(4);
    expect(hidden.some((part) => part.id.includes("focal-chandelier"))).toBe(true);
    expect(scene.some((part) => /varco-diorama-(?:win|light|baseboard|cornice)-/u.test(part.id))).toBe(false);
    expect(scene.some((part) => part.name?.endsWith(" 창틀") && part.visible !== false)).toBe(true);
    fireEvent.click(restoreButton()!);
    expect(onShowParts).toHaveBeenCalledWith(hidden.map(({ id }) => id));

    fireEvent.change(screen.getByRole("combobox", { name: "배경 연출" }), {
      target: { value: "sketchup-webtoon-warehouse" },
    });
    fireEvent.click(screen.getByTestId("bg3d-varco3d-diorama-build-btn"));
    const open = committed[1];
    if (!open) throw new Error("천장을 연 장면이 없습니다.");
    expect(open.some((part) => part.name?.startsWith("천장") || part.id.includes("focal-chandelier"))).toBe(false);
    expect(open.filter((part) => part.name?.endsWith("황실 레드카펫") && part.visible !== false)).toHaveLength(1);
  });

  it("기존 인물과 카메라를 둔 채 한 번에 배치하고 다시 열어도 가린 창틀과 노을빛을 유지한다", () => {
    const actor: BgCustomModelInstance = {
      id: "actor", modelId: "cast-library", position: [0, 0, 0.2],
      rotation: [0, 0.2, 0], scale: [1, 1, 1],
    };
    const attachment = normalizeStudioBg3dGlbAttachment({
      id: "cast-source", name: "인물.glb", mime: STUDIO_BG3D_GLB_MIME,
      byteSize: 100000, hash: `sha256:${"a".repeat(64)}`,
      rights: { status: "owned", commercialUse: true, attributionRequired: false },
      source: "local-library",
    });
    if (!attachment) throw new Error("원고에 연결할 모델이 필요합니다.");
    const attachmentByStorageModelId = new Map([[actor.modelId, attachment]]);
    const base = createDefaultStudioBg3dSceneDocument();
    const initial = adaptStudioBg3dRuntimeToDocument({
      primitives: [], customModels: [actor], attachmentByStorageModelId,
      baseDocument: { ...base, camera: { ...base.camera, ...OUTSIDE_SOUTH, fovDegrees: 42 } },
    });
    const history = vi.fn();
    const select = vi.fn();
    let placed: readonly BgPrimitive[] = [];
    const command = createStudioBg3dGeneratedPartsCommand({
      readRuntime: () => ({ primitives: [], customModels: [actor], document: initial.document }),
      readView: () => initial.document.camera,
      readAttachments: () => attachmentByStorageModelId,
      canAdmitSceneNodes: (count) => count + 1 <= initial.document.budgets.complexity.maxNodes,
      commitHistory: history, select, replace: (next) => { placed = next.primitives; },
    });
    const onShowParts = vi.fn();
    renderPicker({ autoCutaway: true, onBuild: command, onShowParts });
    fireEvent.click(screen.getByTestId("bg3d-world-shaper-toggle"));
    fireEvent.change(screen.getByRole("combobox", { name: "배경 연출" }), { target: { value: "snaptoon-unreal-npr" } });
    fireEvent.click(screen.getByTestId("bg3d-varco3d-diorama-build-btn"));
    expect(history).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledWith(new Set(placed.map((part) => part.id)));
    const saved = adaptStudioBg3dRuntimeToDocument({
      primitives: placed, customModels: [actor], attachmentByStorageModelId, baseDocument: initial.document,
    });
    const reopened = parseStudioBg3dSceneDocument(saved.serialized);
    if (!reopened) throw new Error("다시 열 수 없는 배경입니다.");
    expect(reopened.camera).toEqual(initial.document.camera);
    expect(reopened.lighting).toEqual(initial.document.lighting);
    expect(reopened.nodes.find((item) => item.id === actor.id)).toEqual(initial.document.nodes[0]);
    const restored = hydrateStudioBg3dDocumentToRuntime({
      document: reopened, storageModelIdByAttachmentId: new Map([[attachment.id, actor.modelId]]),
    });
    expect(restored.ok).toBe(true);
    expect(restored.primitives).toHaveLength(placed.length);
    const hidden = restored.primitives.filter((part) => part.visible === false);
    expect(hidden.filter((part) => part.name?.endsWith(" 창틀"))).toHaveLength(16);
    expect(hidden.filter((part) => part.name?.endsWith(" 롤스크린"))).toHaveLength(4);
    expect(restored.primitives.find((part) => part.tags?.includes("rea-ceiling-light"))?.materialOverride?.emissiveColor)
      .toBe(studioBg3dKelvinToHexColor(3600));
    fireEvent.click(restoreButton()!);
    expect(onShowParts).toHaveBeenCalledWith(hidden.map(({ id }) => id));
  });
});
