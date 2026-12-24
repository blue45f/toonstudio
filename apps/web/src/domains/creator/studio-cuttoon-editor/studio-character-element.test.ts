import { describe, expect, it, vi } from "vitest";

import type { El } from "../studio-element-model";

import { isStudioCharacterElement, studioImageSourceHasPoserMark } from "./studio-character-element";

const BODY = "iVBORw0KGgo+/".repeat(2_000);
const PLAIN_PICTURE = `data:image/png;base64,${BODY}==`;
const POSER_FRAGMENT = `#${encodeURIComponent(JSON.stringify({ tool: "vrm-poser", pose: {} }))}`;

const image = (extra: Partial<Extract<El, { type: "image" }>>): El => ({
  id: "image", type: "image", src: PLAIN_PICTURE, x: 0, y: 0, width: 10, height: 10, rotation: 0, ...extra,
});

describe("그림 주소의 포저 표식", () => {
  it.each([
    ["표식 없는 base64 그림", PLAIN_PICTURE],
    ["본문 뒤 조각에 표식이 있는 그림", `${PLAIN_PICTURE}${POSER_FRAGMENT}`],
    ["조각이 다른 도구의 것인 그림", `${PLAIN_PICTURE}#${encodeURIComponent('{"tool":"bg3d"}')}`],
    ["머리에 표식이 있는 그림", `data:image/png;name=vrm-poser;base64,${BODY}`],
    ["본문이 글자인 그림", "data:image/svg+xml;utf8,<svg id='vrm-poser'></svg>"],
    ["글자 본문에 표식이 없는 그림", "data:image/svg+xml,%3Csvg%3E"],
    ["쉼표가 없는 주소", "data:vrm-poser"],
    ["일반 주소", "https://example.test/vrm-poser/a.png"],
    ["표식 없는 일반 주소", "https://example.test/a,b;base64,c#d"],
    ["빈 주소", ""],
  ])("%s: 전체를 찾은 것과 답이 같다", (_name, src) => {
    expect(studioImageSourceHasPoserMark(src)).toBe(src.includes("vrm-poser"));
  });

  it("base64 본문은 표식을 찾아 훑지 않는다", () => {
    const search = vi.spyOn(String.prototype, "includes");
    try {
      studioImageSourceHasPoserMark(`${PLAIN_PICTURE}${POSER_FRAGMENT}`);
      const searched = search.mock.calls.map(([, from], index) => String(search.mock.contexts[index]).length - (from ?? 0));
      expect(Math.max(...searched)).toBeLessThan(200);
    } finally {
      search.mockRestore();
    }
  });
});

describe("캐릭터 요소", () => {
  it("포저 정보·이름·설정집 이름으로 가리고 3D 배경과 다른 종류는 뺀다", () => {
    expect(isStudioCharacterElement(null, [])).toBe(false);
    expect(isStudioCharacterElement(image({}), [])).toBe(false);
    expect(isStudioCharacterElement(image({ src: `${PLAIN_PICTURE}${POSER_FRAGMENT}` }), [])).toBe(true);
    expect(isStudioCharacterElement(image({ name: " 주인공 A " }), [])).toBe(true);
    expect(isStudioCharacterElement(image({ name: " 민지 " }), [{ name: "민지" }])).toBe(true);
    expect(isStudioCharacterElement(image({ name: "민지" }), [{ name: "수아" }])).toBe(false);
    expect(isStudioCharacterElement(image({ src: `${PLAIN_PICTURE}${POSER_FRAGMENT}`, bg3dLtBundleId: "bundle" }), [])).toBe(false);
    expect(isStudioCharacterElement({ id: "t", type: "text", name: "주인공" } as El, [])).toBe(false);
  });

  it("다시 그릴 때 그대로인 그림은 찾지 않고, 주소가 바뀌면 다시 본다", () => {
    const element = image({}) as Extract<El, { type: "image" }>;
    const locate = vi.spyOn(String.prototype, "indexOf");
    try {
      for (let render = 0; render < 5; render += 1) expect(isStudioCharacterElement(element, [])).toBe(false);
      expect(locate.mock.calls.filter(([mark]) => mark === "#")).toHaveLength(1);
      element.src = `${PLAIN_PICTURE}${POSER_FRAGMENT}`;
      expect(isStudioCharacterElement(element, [])).toBe(true);
      expect(isStudioCharacterElement({ ...element, src: PLAIN_PICTURE }, [])).toBe(false);
    } finally {
      locate.mockRestore();
    }
  });
});
