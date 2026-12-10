import { describe, expect, it } from "vitest";
import {
  CREATIVE_LIMITS,
  CREATIVE_GENERATION_METADATA_LIMITS,
  addCreativeAsset,
  alignCreativeItems,
  createCreativeBoardItem,
  creativeBytesDataUrl,
  creativeImageBytes,
  creativeScopeKey,
  creativeScopeSchema,
  emptyCreativeWorkspace,
  mergeCreativeWorkspace,
  parseCreativeWorkspace,
  type CreativeAsset,
  type CreativeBoardItem,
  type CreativeWorkspace,
} from "./creative-workspace-model";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const CREATED_AT = "2026-01-01T00:00:00.000Z";

function asset(id = "asset-1"): CreativeAsset {
  return { id, name: "original.png", dataUrl: PNG, width: 1, height: 1, createdAt: CREATED_AT, favorite: false };
}

function item(overrides: Partial<CreativeBoardItem> = {}): CreativeBoardItem {
  return {
    id: "item-1", kind: "image", assetId: "asset-1", x: 32, y: 32,
    width: 240, height: 240, text: "원본", color: "#91b6ed",
    comments: [{ id: "comment-1", text: "검토", createdAt: CREATED_AT }], ...overrides,
  };
}

function workspace(assets: CreativeAsset[] = [asset()], items: CreativeBoardItem[] = [item()]): CreativeWorkspace {
  return { schemaVersion: 1, title: "내 작업", assets, items };
}

describe("creative-workspace-model 원본 검증", () => {
  it("PNG 원본 바이트와 MIME·실제 크기를 손실 없이 왕복한다", () => {
    const decoded = creativeImageBytes(PNG);
    expect(decoded).toMatchObject({ mime: "image/png", width: 1, height: 1 });
    expect(Array.from(decoded.bytes.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(creativeBytesDataUrl(decoded.bytes, decoded.mime)).toBe(PNG);
  });

  it.each([
    "https://example.test/image.png",
    "data:image/svg+xml;base64,PHN2Zy8+",
    "data:image/png;base64,A===",
    "data:image/png;base64,AAAA",
    PNG.replace("image/png", "image/jpeg"),
    PNG.replace(";base64,", ";base64,\n"),
  ])("원본 형식이 확인되지 않는 입력을 거부한다: %s", (dataUrl) => {
    expect(() => creativeImageBytes(dataUrl)).toThrow();
  });

  it.each([[4097, 1], [4096, 4096], [0, 1]])("헤더의 해상도 예산을 적용한다: %s × %s", (width, height) => {
    const { bytes } = creativeImageBytes(PNG);
    const view = new DataView(bytes.buffer);
    view.setUint32(16, width);
    view.setUint32(20, height);
    expect(() => creativeImageBytes(creativeBytesDataUrl(bytes, "image/png"))).toThrow();
  });

  it("선언한 크기가 실제 원본과 다르면 보드 및 자산 추가를 거부한다", () => {
    expect(() => parseCreativeWorkspace(workspace([{ ...asset(), width: 2 }]))).toThrow();
    expect(() => addCreativeAsset(emptyCreativeWorkspace(), {
      dataUrl: PNG, name: "lie.png", width: 1, height: 2,
    })).toThrow();
  });

  it("파일 형식이 아닌 data URL에 원본 스키마가 우회되지 않는다", () => {
    expect(() => parseCreativeWorkspace(workspace([{ ...asset(), dataUrl: "blob:untrusted" }]))).toThrow();
    expect(() => parseCreativeWorkspace({ ...workspace(), assets: [{ ...asset(), favorite: "yes" }] })).toThrow();
  });

  it("용량이 큰 문자열은 디코딩 전에 거부한다", () => {
    const tooLarge = "data:image/png;base64," + "A".repeat(17 * 1024 * 1024);
    expect(() => creativeImageBytes(tooLarge)).toThrow();
  });

  it("생성과 같은 모델·제공자 상한까지 메타데이터를 손실 없이 보존한다", () => {
    const model = "m".repeat(CREATIVE_GENERATION_METADATA_LIMITS.model);
    const provider = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(61)].join(".");
    expect(model).toHaveLength(300); expect(provider).toHaveLength(CREATIVE_GENERATION_METADATA_LIMITS.provider);
    const saved = addCreativeAsset(emptyCreativeWorkspace(), { dataUrl: PNG, name: "model.png", width: 1, height: 1, model, provider });
    expect(parseCreativeWorkspace(saved).assets[0]).toMatchObject({ model, provider, dataUrl: PNG });
  });

  it.each(["model", "provider"] as const)("%s 상한을 넘는 메타데이터는 가져오기와 자산 추가에서 거절한다", field => {
    const invalid = { ...asset(), [field]: "x".repeat(CREATIVE_GENERATION_METADATA_LIMITS[field] + 1) };
    expect(() => parseCreativeWorkspace(workspace([invalid], []))).toThrow();
    expect(() => addCreativeAsset(emptyCreativeWorkspace(), invalid)).toThrow();
  });
});

describe("creative-workspace-model 보드 경계", () => {
  it("검증 결과는 원본 객체와 중첩 댓글을 공유하지 않는다", () => {
    const original = workspace();
    const before = JSON.stringify(original);
    const parsed = parseCreativeWorkspace(original);
    expect(parsed).toEqual(original);
    expect(parsed).not.toBe(original);
    expect(parsed.assets[0]).not.toBe(original.assets[0]);
    expect(parsed.items[0]?.comments[0]).not.toBe(original.items[0]?.comments[0]);
    parsed.title = "수정";
    parsed.assets[0].name = "changed.png";
    parsed.items[0].comments[0].text = "수정됨";
    expect(JSON.stringify(original)).toBe(before);
  });

  it.each([
    { x: 1100, width: 240 },
    { y: 700, height: 240 },
    { x: -1 },
    { width: 43 },
    { height: Number.NaN },
    { color: "url(https://example.test/image)" },
    { assetId: "missing" },
  ])("영역·색상·이미지 연결이 잘못된 항목을 거부한다", (overrides) => {
    expect(() => parseCreativeWorkspace(workspace([asset()], [item(overrides)]))).toThrow();
  });

  it("이미지에는 원본 연결이 필요하고 도형에는 원본 연결을 허용하지 않는다", () => {
    const unlinked = item({ assetId: undefined });
    expect(() => parseCreativeWorkspace(workspace([asset()], [unlinked]))).toThrow();
    expect(() => parseCreativeWorkspace(workspace([asset()], [item({ kind: "rectangle" })]))).toThrow();
  });

  it("자산·항목·댓글의 중복 ID를 각각 거부한다", () => {
    expect(() => parseCreativeWorkspace(workspace([asset(), asset()]))).toThrow();
    expect(() => parseCreativeWorkspace(workspace([asset()], [item(), item()]))).toThrow();
    const comment = { id: "same", text: "댓글", createdAt: CREATED_AT };
    expect(() => parseCreativeWorkspace(workspace([asset()], [item({ comments: [comment, comment] })]))).toThrow();
  });

  it("버전과 알 수 없는 필드를 엄격하게 확인한다", () => {
    expect(() => parseCreativeWorkspace({ ...workspace(), schemaVersion: 2 })).toThrow();
    expect(() => parseCreativeWorkspace({ ...workspace(), token: "unexpected" })).toThrow();
    expect(() => parseCreativeWorkspace({ ...workspace(), assets: [{ ...asset(), endpoint: "/hidden" }] })).toThrow();
    expect(() => parseCreativeWorkspace({ ...workspace(), items: [{ ...item(), onClick: "script" }] })).toThrow();
  });

  it("자산·항목·댓글 개수 예산을 적용한다", () => {
    const assets = Array.from({ length: CREATIVE_LIMITS.assets + 1 }, (_, i) => asset("asset-" + i));
    expect(() => parseCreativeWorkspace(workspace(assets, []))).toThrow();
    const items = Array.from({ length: CREATIVE_LIMITS.items + 1 }, (_, i) => item({ id: "item-" + i }));
    expect(() => parseCreativeWorkspace(workspace([asset()], items))).toThrow();
    const comments = Array.from({ length: 41 }, (_, i) => ({ id: "c-" + i, text: "댓글", createdAt: CREATED_AT }));
    expect(() => parseCreativeWorkspace(workspace([asset()], [item({ comments })]))).toThrow();
  });

  it("빈 보드 팩토리는 독립된 배열을 만든다", () => {
    const first = emptyCreativeWorkspace();
    const second = emptyCreativeWorkspace();
    first.assets.push(asset());
    first.items.push(item());
    expect(second.assets).toEqual([]);
    expect(second.items).toEqual([]);
    expect(parseCreativeWorkspace(second)).toEqual(second);
  });

  it("추가된 원본과 생성 출처를 보존하고 기존 객체를 수정하지 않는다", () => {
    const current = workspace();
    const before = JSON.stringify(current);
    const result = addCreativeAsset(current, {
      dataUrl: PNG, width: 1, height: 1, name: "a".repeat(200),
      prompt: "따뜻한 빛", provider: "local", model: "test-model",
    });
    expect(result.assets).toHaveLength(2);
    const added = result.assets[1];
    expect(added).toMatchObject({
      dataUrl: PNG, width: 1, height: 1, name: "a".repeat(180),
      prompt: "따뜻한 빛", provider: "local", model: "test-model", favorite: false,
    });
    expect(added.id).not.toBe(current.assets[0].id);
    expect(Number.isNaN(Date.parse(added.createdAt))).toBe(false);
    expect(JSON.stringify(current)).toBe(before);
    expect(parseCreativeWorkspace(result)).toEqual(result);
  });

  it("지원하는 새 보드 항목은 유효한 경계와 원본 연결로 만들어진다", () => {
    const original = asset();
    const image = createCreativeBoardItem("image", original);
    expect(image).toMatchObject({ assetId: original.id, width: 240, height: 240 });
    const items = [image, ...(["note", "rectangle", "ellipse", "frame"] as const).map((kind) => createCreativeBoardItem(kind))];
    expect(new Set(items.map((entry) => entry.id)).size).toBe(5);
    expect(() => parseCreativeWorkspace(workspace([original], items))).not.toThrow();
  });
});

describe("creative-workspace-model 가져오기와 정렬", () => {
  it("같은 보드를 반복 병합해도 원본·항목·댓글 ID를 새로 매핑한다", () => {
    const current = workspace();
    const incoming = workspace();
    incoming.title = "가져온 작업";
    const currentBefore = JSON.stringify(current);
    const incomingBefore = JSON.stringify(incoming);
    const once = mergeCreativeWorkspace(current, incoming);
    const twice = mergeCreativeWorkspace(once, incoming);
    expect(twice.title).toBe(current.title);
    expect(twice.assets).toHaveLength(3);
    expect(twice.items).toHaveLength(3);
    expect(new Set(twice.assets.map((entry) => entry.id)).size).toBe(3);
    expect(new Set(twice.items.map((entry) => entry.id)).size).toBe(3);
    expect(new Set(twice.items.flatMap((entry) => entry.comments.map((comment) => comment.id))).size).toBe(3);
    for (let index = 0; index < 3; index += 1) {
      expect(twice.items[index].assetId).toBe(twice.assets[index].id);
      expect(twice.assets[index].dataUrl).toBe(PNG);
      expect(twice.items[index].comments[0]?.text).toBe("검토");
    }
    expect(JSON.stringify(current)).toBe(currentBefore);
    expect(JSON.stringify(incoming)).toBe(incomingBefore);
  });

  it("병합 후 개수 예산을 확인하며 실패한 가져오기는 현재 보드를 바꾸지 않는다", () => {
    const current = workspace(Array.from({ length: CREATIVE_LIMITS.assets }, (_, i) => asset("a-" + i)), []);
    const before = JSON.stringify(current);
    expect(() => mergeCreativeWorkspace(current, workspace())).toThrow();
    expect(JSON.stringify(current)).toBe(before);
    expect(() => mergeCreativeWorkspace(current, { ...workspace(), schemaVersion: 9 })).toThrow();
  });

  it.each([
    ["left", [20, 20], [90, 160]],
    ["top", [20, 260], [90, 90]],
    ["center", [150, 140], [90, 160]],
  ] as const)("선택한 항목만 %s 정렬하고 원본을 보존한다", (alignment, xs, ys) => {
    const items = [item({ id: "one", x: 20, y: 90, width: 100 }), item({ id: "two", x: 260, y: 160, width: 120 }), item({ id: "other", x: 500 })];
    const before = JSON.stringify(items);
    const result = alignCreativeItems(items, ["one", "two"], alignment);
    expect(result.slice(0, 2).map((entry) => entry.x)).toEqual(xs);
    expect(result.slice(0, 2).map((entry) => entry.y)).toEqual(ys);
    expect(result[2]).toEqual(items[2]);
    expect(JSON.stringify(items)).toBe(before);
  });

  it("선택이 한 개 이하이면 좌표를 바꾸지 않는다", () => {
    const items = [item(), item({ id: "two", x: 400 })];
    expect(alignCreativeItems(items, [], "left")).toEqual(items);
    expect(alignCreativeItems(items, ["two", "missing"], "center")).toEqual(items);
  });

  it("소유자와 프로젝트 문자열에 구분자가 있어도 범위가 섞이지 않는다", () => {
    const first = { ownerId: "a:b", projectId: "c" };
    const second = { ownerId: "a", projectId: "b:c" };
    expect(creativeScopeKey(first)).not.toBe(creativeScopeKey(second));
    expect(creativeScopeKey({ ...first })).toBe(creativeScopeKey(first));
    expect(() => creativeScopeSchema.parse({ ownerId: "", projectId: "c" })).toThrow();
    expect(() => creativeScopeSchema.parse({ ...first, workspace: "extra" })).toThrow();
  });
});

