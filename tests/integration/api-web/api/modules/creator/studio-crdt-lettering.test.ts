import { readFileSync } from "node:fs";

import { materializeStudioAuthoringFromCrdt } from "@toonstudio/contracts/studio-crdt-authoring";
import { STUDIO_CRDT_LETTERING_CAPABILITY, STUDIO_CRDT_LETTERING_KEYS, STUDIO_CRDT_TEXT_BOX_CAPABILITY } from "@toonstudio/contracts/studio-crdt-lettering";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { STUDIO_CRDT_SCENE_KEYS_BY_TYPE } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema-scene-work-asset";
import { applyStudioCrdtBg3dReaderUpdate, studioCrdtBg3dReaderMetadata } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-bg3d-reader-fence";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { STUDIO_CRDT_READER_CAPABILITIES } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-reader-capability";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";
import { STUDIO_CRDT_SCENE_ELEMENT_KEYS_BY_TYPE, validateStudioCrdtSceneElementPayload } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-schema";

import { MemoryStudioCrdtRepository, service, services } from "./studio-crdt.service.test-support";

import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";
import type { BubbleEl, El, TextEl } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

const WORK = "work-lettering";
const TEXT: TextEl = { id: "line", type: "text", text: "가나다라", x: 10, y: 20, width: 200, fontSize: 24, fill: "#111111", rotation: 0 };
const BUBBLE: BubbleEl = { id: "line", type: "bubble", variant: "shout", text: "가나다라", x: 10, y: 20, width: 200, height: 90, fill: "#ffffff", textFill: "#111111", rotation: 0 };
const RANGES = [{ start: 0, end: 1, fontSize: 36, fontStyle: "bold", textColor: "#ff0000" }, { start: 2, end: 3, fontStyle: "normal" }] as const;
const RUBY = [{ start: 0, end: 2, ruby: "가나" }];

/** 배포된 편집기가 모르는 속성. 모르는 편집기는 요소를 통째로 잃는다. */
const NEW_TO_READERS = [
  ["글자의 외곽선 순서", TEXT, { paintOrder: "fill" }], ["글자의 구간 서식", TEXT, { rangeFormats: RANGES }],
  ["글자의 글자 이동", TEXT, { glyphOffsets: [{ dx: 0, dy: -12 }, { dx: 3, dy: 0 }, { dx: 0, dy: 0 }, { dx: 0, dy: 0 }] }],
  ["글자의 효과음 프리셋", TEXT, { sfxPresetId: "sfx-kwang" }],
  ["도형 안 글자의 자리", TEXT, { flowShiftX: 12.5, flowShiftY: -4 }], ["말풍선의 구간 서식", BUBBLE, { rangeFormats: RANGES }],
  ["말풍선 보조 꼬리의 대상", BUBBLE, { extraTailAnchorIds: ["hero", "rival"] }],
  ["말풍선 보조 꼬리의 좌표", BUBBLE, { extraTailAnchorPoints: [{ x: -3.5, y: 410 }] }],
] satisfies readonly [string, TextEl | BubbleEl, Partial<TextEl> | Partial<BubbleEl>][];
/** 글자 상자까지 그릴 줄 아는 편집기만 읽는 속성. */
const NEW_TO_BOX_READERS = [
  ["글자의 배경 상자", TEXT, { textBackgroundEnabled: true, textBackgroundColor: "#fff4b8", textBackgroundAlpha: 0.8, textBackgroundPaddingPx: 12 }],
  ["글자의 장평", TEXT, { textHorizontalRatio: 80 }], ["말풍선의 장평", BUBBLE, { textHorizontalRatio: 80, textVerticalRatio: 110 }],
  ["글자의 줄 길이 고르게", TEXT, { dynamicText: true }], ["껐다고 적힌 줄 길이 고르게", TEXT, { dynamicText: false }], ["말풍선의 줄 길이 고르게", BUBBLE, { dynamicText: true }],
] satisfies readonly [string, TextEl | BubbleEl, Partial<TextEl> | Partial<BubbleEl>][];
/** 배포된 편집기가 이미 읽는 속성. */
const KNOWN_TO_READERS = [
  ["글자의 루비", TEXT, { rubySpans: RUBY }], ["말풍선의 루비", BUBBLE, { rubySpans: RUBY }],
  ["말풍선의 가시 수", BUBBLE, { starPoints: 18 }], ["말풍선의 손그림 외곽선", BUBBLE, { outlineStyle: "wobbly" }],
] satisfies readonly [string, TextEl | BubbleEl, Partial<TextEl> | Partial<BubbleEl>][];

const pagesOf = (element: El, x = 0): PageState[] => [
  { id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [element] },
  { id: "page-2", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [{ ...TEXT, id: "elsewhere", x }] },
];

/** 저장본의 첫째 쪽에 이 요소만 있는지. 요소에 다른 칸이 남아 있어도 다르다고 본다. */
const savedWith = (element: El) => expect.objectContaining({ pagesList: [expect.objectContaining({ elements: [element] }), expect.anything()] });

/** 웹 편집기 하나와 서버, 그 원고를 받는 다른 편집기. */
function openRoom() {
  const local = new StudioCrdtDocument(), remote = new StudioCrdtDocument(), stored = new Y.Doc();
  const api = service(new MemoryStudioCrdtRepository());
  return {
    local,
    api,
    publish: (previous: PageState[], next: PageState[]) => publishStudioCrdtSceneGraphDiff(local, previous, next),
    write: (readerCapabilities?: readonly string[]) =>
      api.applyUpdateBytes({ workId: WORK, updateId: crypto.randomUUID(), actorUserId: "editor", data: local.encodeStateAsUpdate(), readerCapabilities }),
    /** 저장본 `opened`를 연 다른 편집기가 받은 요소들과, 서버가 저장본에 합친 원고. */
    receive: async (readerCapabilities?: readonly string[], opened: PageState[] = []) => {
      const sync = await api.syncBytes(WORK, remote.encodeStateVector(), readerCapabilities);
      Y.applyUpdate(stored, sync.update);
      await applyStudioCrdtBg3dReaderUpdate(remote, sync.update, sync, WORK, true, { isActive: () => true, apply: () => remote.applyUpdate(sync.update) });
      const { pages } = reconcileStudioCrdtSceneGraphPages<El, PageState>(opened, remote.getStrokes(), remote.getSceneElements(), remote.getPages(), remote.getLayerGroups());
      const saved = materializeStudioAuthoringFromCrdt({ baseline: { version: 2, pagesList: pagesOf(TEXT).map((page) => ({ ...page, elements: [] })) }, doc: stored });
      return { received: pages.flatMap(({ elements }) => elements), saved };
    },
    close: () => { for (const doc of [local, remote, stored]) doc.destroy(); },
  };
}

afterEach(async () => { await Promise.all(services.splice(0).map((instance) => instance.onModuleDestroy())); });

describe("글자와 말풍선 서식의 서버 왕복", () => {
  it.each([
    ...NEW_TO_READERS.map((row) => [...row, STUDIO_CRDT_LETTERING_CAPABILITY] as const),
    ...NEW_TO_BOX_READERS.map((row) => [...row, STUDIO_CRDT_TEXT_BOX_CAPABILITY] as const),
  ])("%s: 읽을 수 있는 편집기와만 주고받고, 지운 뒤에도 그 조건을 지킨다", async (_name, plain, style, capability) => {
    const room = openRoom(), styled = { ...plain, ...style } as El;
    const required = { requiredReaderCapabilities: [capability] };
    const oldReaders = STUDIO_CRDT_READER_CAPABILITIES.filter((reader) => reader !== capability);
    try {
      room.publish([], pagesOf(plain));
      await room.write();
      expect((await room.receive()).received[0]).toEqual(plain);

      room.publish(pagesOf(plain), pagesOf(styled));
      expect(studioCrdtBg3dReaderMetadata(room.local)).toMatchObject(required);
      await expect(room.write(oldReaders)).rejects.toMatchObject(required);
      await room.write(STUDIO_CRDT_READER_CAPABILITIES);
      await expect(room.api.syncBytes(WORK, null, oldReaders)).rejects.toMatchObject(required);
      const changed = await room.receive(STUDIO_CRDT_READER_CAPABILITIES);
      expect(changed.received[0]).toEqual(styled);
      expect(changed.saved).toEqual(savedWith(styled));

      room.publish(pagesOf(styled), pagesOf(plain));
      await room.write(STUDIO_CRDT_READER_CAPABILITIES);
      await expect(room.api.syncBytes(WORK, null, oldReaders)).rejects.toMatchObject(required);
      const cleared = await room.receive(STUDIO_CRDT_READER_CAPABILITIES);
      expect(cleared.received[0]).toEqual(plain);
      expect(cleared.saved).toEqual(savedWith(plain));
    } finally { room.close(); }
  });

  it.each(KNOWN_TO_READERS)("%s: 배포된 편집기와도 그대로 주고받는다", async (_name, plain, style) => {
    const room = openRoom(), styled = { ...plain, ...style } as El;
    try {
      room.publish([], pagesOf(styled));
      await room.write();
      const first = await room.receive();
      expect(first.received[0]).toEqual(styled);
      expect(first.saved).toEqual(savedWith(styled));
      room.publish(pagesOf(styled), pagesOf(plain));
      await room.write();
      const cleared = await room.receive();
      expect(cleared.received[0]).toEqual(plain);
      expect(cleared.saved).toEqual(savedWith(plain));
      expect((await room.api.syncBytes(WORK)).requiredReaderCapabilities).toBeUndefined();
    } finally { room.close(); }
  });

  it("서식이 있는 글자를 저장해 둔 원고도 다른 쪽을 편집할 수 있다", async () => {
    for (const [name, plain, style] of [...NEW_TO_READERS, ...NEW_TO_BOX_READERS, ...KNOWN_TO_READERS]) {
      const room = openRoom(), styled = { ...plain, ...style } as El;
      try {
        // 저장본에서 열어 아직 실시간 문서에 없는 글자다. 두 번째 쪽만 고친다.
        room.publish(pagesOf(styled), pagesOf(styled, 55));
        await room.write(STUDIO_CRDT_READER_CAPABILITIES);
        const { received } = await room.receive(STUDIO_CRDT_READER_CAPABILITIES, pagesOf(styled));
        expect(received, name).toMatchObject([styled, { id: "elsewhere", x: 55 }]);
      } finally { room.close(); }
    }
  });

  it.each([
    ["paintOrder", TEXT, "fill", "outline"], ["rangeFormats", TEXT, RANGES, [{ start: 1, end: 1 }]], ["glyphOffsets", TEXT, [{ dx: 1, dy: 1 }], [{ dx: "1", dy: 1 }]],
    ["dynamicText", TEXT, true, "true"], ["sfxPresetId", TEXT, "sfx-kwang", ""], ["flowShiftX", TEXT, 1, null], ["flowShiftY", TEXT, 1, "1"], ["rubySpans", TEXT, RUBY, [{ start: 0, end: 1 }]],
    ["rangeFormats", BUBBLE, RANGES, [{ start: 0, end: 1, fontStyle: "굵게" }]], ["rubySpans", BUBBLE, RUBY, "루비"], ["extraTailAnchorIds", BUBBLE, ["hero"], [""]],
    ["extraTailAnchorPoints", BUBBLE, [{ x: 1, y: 2 }], [{ x: 1 }]], ["starPoints", BUBBLE, 12, "12"], ["outlineStyle", BUBBLE, "rough", "smooth"],
  ] satisfies readonly [string, TextEl | BubbleEl, unknown, unknown][])(
    "잘못된 %s 값은 웹과 서버가 거절하며, 올바른 덮어쓰기로 숨길 수 없다", (key, element, valid, invalid) => {
      const room = openRoom(), server = new Y.Doc(), { id, type, ...props } = element;
      try {
        const accepts = (value: unknown) => () => validateStudioCrdtSceneElementPayload({ version: 1, type, props: { ...props, [key]: value } as never });
        expect(accepts(valid)).not.toThrow();
        expect(accepts(invalid)).toThrow(`${key} 값이 올바르지 않아요`);
        room.publish([], pagesOf(element));
        Y.applyUpdate(server, room.local.encodeStateAsUpdate());
        const record = server.getMap(`scene-element:${id}`);
        record.set(`prop:${key}`, valid);
        expect(hasValidStudioCrdtRootSchema(server)).toBe(true);
        record.set(`base:${key}`, invalid);
        expect(hasValidStudioCrdtRootSchema(server)).toBe(false);
        record.delete(`base:${key}`);
        expect(hasValidStudioCrdtRootSchema(server)).toBe(true);
        record.set(`prop:${key}`, invalid);
        record.set(`unset:${key}`, true);
        expect(hasValidStudioCrdtRootSchema(server)).toBe(false);
      } finally { server.destroy(); room.close(); }
    });
});

describe("요소 모델과 동기화 목록", () => {
  const source = ts.createSourceFile("studio-element-model.ts",
    readFileSync(new URL("../../../../../../apps/web/src/domains/creator/studio-element-model.ts", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
  const declaredIn = (name: string): string[] => {
    const declaration = source.statements.find((statement): statement is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(statement) && statement.name.text === name);
    // 다른 모델을 물려받기 시작하면 그 속성도 여기서 함께 읽어야 한다.
    if (!declaration || declaration.heritageClauses) throw new Error(`${name}의 속성을 읽을 수 없어요.`);
    return declaration.members.map((member) => member.name?.getText(source) ?? "");
  };
  /** 이미지만 쓰는 칸. 이미지의 원본은 작품 저장소가 맡고 실시간 문서는 자리와 효과만 나른다. */
  const IMAGE_ONLY = ["colorizeMask", "colorizeMaskEnabled"];

  it.each([["text", "TextEl"], ["bubble", "BubbleEl"], ["sticker", "StickerEl"], ["frame", "FrameEl"], ["focusLines", "FocusLinesEl"], ["speedLines", "SpeedLinesEl"]] as const)(
    "%s의 모든 속성을 웹과 서버가 주고받는다", (type, model) => {
      const declared = [...new Set([...declaredIn(model), ...declaredIn("StudioElementLayerMetadata")])]
        .filter((name) => name !== "id" && name !== "type" && !IMAGE_ONLY.includes(name)).toSorted();
      // 여기서 빠진 속성은 원고 전체의 편집을 막는다. 새 속성은 웹과 서버 목록에 함께 적고, 배포된 편집기가 모르면 읽기 기능도 정한다.
      expect([...STUDIO_CRDT_SCENE_ELEMENT_KEYS_BY_TYPE[type]].toSorted()).toEqual(declared);
      expect([...STUDIO_CRDT_SCENE_KEYS_BY_TYPE[type]].toSorted()).toEqual(declared);
    });

  it("값까지 함께 정한 속성은 모두 요소 모델에 있다", () => {
    expect(declaredIn("TextEl")).toEqual(expect.arrayContaining([...STUDIO_CRDT_LETTERING_KEYS.text]));
    expect(declaredIn("BubbleEl")).toEqual(expect.arrayContaining([...STUDIO_CRDT_LETTERING_KEYS.bubble]));
  });
});
