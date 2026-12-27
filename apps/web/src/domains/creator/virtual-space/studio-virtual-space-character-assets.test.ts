import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { STUDIO_CHARACTER_SKINS, studioCharacterAppearanceForAvatarIndex, resolveStudioCharacterAppearance, studioCharacterActionClip, studioCharacterSkinForArtStyle, studioCharacterWalkClip } from "./studio-virtual-space-character-skins";
import { isStudioCrewKey, STUDIO_CREW_KEYS, studioCrewSheetUrl } from "./studio-virtual-space-crew-characters";
import { STUDIO_VIRTUAL_ART_STYLE_KEYS } from "./studio-virtual-space-art-style";
import {
  StudioCharacterAssetResidency, studioCharacterFaceTextureKey, studioCharacterStaticAsset, studioCharacterVisualAssets, studioCharacterWalkTextureKey, studioCharacterWarmAssets,
  studioCharacterFrameGeometry,
  studioCharacterActionFrame,
  studioCharacterActionSheetMatches,
  studioCharacterStaticSheetMatches,
  type StudioCharacterTextureAsset,
} from "./studio-virtual-space-character-assets";

const skin = STUDIO_CHARACTER_SKINS[0]!;
const standing = studioCharacterStaticAsset(skin, "down");
const walking = studioCharacterVisualAssets(skin, "left", "walk");
/**
 * 드로잉 스킨이 선언한 표정 세트(neutral·joy·surprise)는 상태와 무관하게 상주 목록에 붙는다.
 * 세 세트가 같은 원본 이미지(actor-emotions.png)라 텍스처 하나를 나눠 쓴다(스킨 × 감정만큼 올리지 않는다).
 */
const faceKeysOf = (owner: (typeof STUDIO_CHARACTER_SKINS)[number]) =>
  [...new Set((["face-neutral", "face-joy", "face-surprise"] as const).map((name) => studioCharacterFaceTextureKey(owner, name)))];
const pinkFaceKeys = faceKeysOf(skin);
const silverFaceKeys = faceKeysOf(STUDIO_CHARACTER_SKINS[1]!);
function harness(initial: readonly StudioCharacterTextureAsset[] = []) {
  const loaded = new Set(initial.map((asset) => asset.key));
  const pending = new Map<string, (success: boolean) => void>();
  const disposers: ReturnType<typeof vi.fn>[] = [];
  let time = 0;
  const load = vi.fn((asset: StudioCharacterTextureAsset, complete: (success: boolean) => void) => {
    pending.set(asset.key, (success) => { if (success) loaded.add(asset.key); complete(success); });
    const dispose = vi.fn(); disposers.push(dispose); return dispose;
  });
  const remove = vi.fn((asset: StudioCharacterTextureAsset) => { loaded.delete(asset.key); });
  const residency = new StudioCharacterAssetResidency({ has: (asset) => loaded.has(asset.key), load, remove }, () => time, 100);
  return { residency, load, remove, pending, loaded, disposers, advance: (ms: number) => { time += ms; } };
}

describe("Virtual Studio character texture residency", () => {
  it("네이티브 걷기와 정지는 한 원본 시트를 공유하고 이전 저해상도 방향 이미지를 요청하지 않는다", () => {
    const native = STUDIO_CHARACTER_SKINS.find((item) => item.key === "imagegen25")!;
    const h = harness();
    for (const direction of ["down", "left", "right", "up"] as const) {
      const idle = studioCharacterStaticAsset(native, direction);
      const walk = studioCharacterVisualAssets(native, direction, "walk");
      expect(studioCharacterVisualAssets(native, direction, "idle")).toEqual([idle]);
      expect(walk).toEqual([idle]);
      expect(idle).toMatchObject({ type: "spritesheet", frameWidth: 627, frameHeight: 627, frame: 0 });
      expect(idle.url).toBe(`/assets/virtual-studio/world-v2/characters/pixel-maker/walk-${direction}.png`);
      expect(studioCharacterStaticSheetMatches(idle, 1254, 1254)).toBe(true);
      expect(studioCharacterStaticSheetMatches(idle, 1253, 1254)).toBe(false);
      expect(studioCharacterStaticSheetMatches(idle, 2508, 627)).toBe(false);
      h.residency.use("self", [idle]);
      h.pending.get(idle.key)!(true);
      h.residency.use("self", walk);
      h.residency.use("self", [idle]);
    }
    expect(h.load).toHaveBeenCalledTimes(4);
    expect(h.load.mock.calls.every(([asset]) => !asset.url.includes("living-town-v6"))).toBe(true);
    expect(studioCharacterStaticAsset({ ...native, idleFrames: { down: 4 } }, "down").type).toBe("image");
  });
  it("네이티브 PNG 원본과 프레임 경계를 보존하고 실제 머리 높이와 발 기준을 정렬한다", () => {
    const native = STUDIO_CHARACTER_SKINS.find((item) => item.key === "imagegen25")!;
    const root = new URL("../../../../public/assets/virtual-studio/world-v2/characters/pixel-maker/", import.meta.url);
    const manifest = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8")) as {
      directions: Record<string, { sha256: string; bytes: number; frames: { bounds: number[]; hash: string }[] }>;
    };
    for (const direction of ["down", "left", "right", "up"] as const) {
      const png = readFileSync(new URL(`walk-${direction}.png`, root));
      const record = manifest.directions[direction]!;
      expect(createHash("sha256").update(png).digest("hex")).toBe(record.sha256);
      expect(png.byteLength).toBe(record.bytes);
      expect(png.readUInt32BE(16)).toBe(1254);
      expect(png.readUInt32BE(20)).toBe(1254);
      expect(png[25]).toBe(6); // PNG RGBA 형식을 유지한다.
      expect(png.includes(Buffer.from("caBX"))).toBe(true);
      expect(new Set(record.frames.map((frame) => frame.hash)).size).toBe(4);
      const clip = native.clips![`walk-${direction}`]!;
      expect(studioCharacterActionSheetMatches(clip, 1254, 1254)).toBe(true);
      for (const [index, presentation] of clip.frames!.entries()) {
        const bounds = record.frames[index]!.bounds;
        const geometry = studioCharacterFrameGeometry(presentation, 627, 627, 98, 131);
        expect(geometry.width).toBe(geometry.height);
        expect((bounds[3]! / 627 - geometry.originY) * geometry.height).toBeCloseTo(0);
        expect((bounds[1]! / 627 - geometry.originY) * geometry.height).toBeCloseTo(-131 * 0.82);
      }
    }
  });
  it("보존한 정지 그림 이동 행동을 실제 작화 걷기와 구분한다", () => {
    const native = STUDIO_CHARACTER_SKINS.find((item) => item.key === "imagegen25")!;
    for (const direction of ["down", "left", "right", "up"] as const) {
      expect(native.clips![`walk-${direction}`]!.technique).toBe("drawn");
      for (const action of ["talk", "draw", "review"] as const) {
        const clip = studioCharacterActionClip(native, direction, action)!;
        expect(clip.technique).toBe("translated-still");
        expect(clip.textureUrl).toContain("/living-town-v6/imagegen25-character/");
        expect(studioCharacterVisualAssets(native, direction, action).some((asset) => asset.url === clip.textureUrl)).toBe(true);
      }
    }
    expect(native.poses?.sit).toBeDefined();
    expect(native.poses?.wave).toBeDefined();
  });
  it("advertises actual local poses and resolves stable identity independently of legacy index", () => {
    for (let index = 0; index < STUDIO_CHARACTER_SKINS.length; index++) {
      const appearance = studioCharacterAppearanceForAvatarIndex(index);
      const character = STUDIO_CHARACTER_SKINS[index]!;
      const crew = isStudioCrewKey(character.key);
      const walking = ["idle", "walk-down", "walk-left", "walk-right", "walk-up"] as const;
      if (crew) expect(appearance.capabilities).toEqual(walking);
      else expect(appearance.capabilities).toEqual(expect.arrayContaining([...walking, "sit", "wave"]));
      expect(appearance.capabilities.includes("draw")).toBe(index === 0 || character.key === "imagegen25" || character.nativeArtStyle !== undefined);
      expect(appearance.capabilities.includes("review")).toBe(index < 2 || character.key === "imagegen25" || character.nativeArtStyle !== undefined);
      expect(new Set(appearance.capabilities).size).toBe(appearance.capabilities.length);
      const resolved = resolveStudioCharacterAppearance({ avatarIndex: (index + 1) % STUDIO_CHARACTER_SKINS.length, appearance }, "peer", "sit");
      expect(resolved.skin.key).toBe(STUDIO_CHARACTER_SKINS[index]!.key);
      expect(resolved.clip).toBe(crew ? "idle" : "sit");
      expect(resolved.issues.includes("unsupported-clip")).toBe(crew);
      const restricted = resolveStudioCharacterAppearance({ avatarIndex: index, appearance: { ...appearance, capabilities: ["idle"] } }, "peer", "sit");
      expect(restricted.clip).toBe("idle");
      expect(restricted.issues).toContain("unsupported-clip");
    }
  });
  it("ships real harbor walking sheets without claiming missing seated or waving art", () => {
    for (const key of STUDIO_CREW_KEYS) {
      const skin = STUDIO_CHARACTER_SKINS.find((candidate) => candidate.key === key)!;
      const assetPath = studioCrewSheetUrl(key, "walk");
      expect(skin.selectionOnly).toBe(true);
      const file = readFileSync(new URL(`../../../../public${assetPath}`, import.meta.url));
      expect(file.toString("ascii", 0, 4)).toBe("RIFF");
      expect(file.toString("ascii", 8, 12)).toBe("WEBP");
      for (const direction of ["down", "left", "right", "up"] as const) {
        const clip = studioCharacterWalkClip(skin, direction)!;
        expect(clip.textureUrl).toBe(assetPath);
        expect(studioCharacterActionSheetMatches(clip, 1152, 768)).toBe(true);
      }
    }
  });
  it("requests only the current skin, direction and supported action, with no idle atlas", () => {
    const idleAssets = studioCharacterVisualAssets(skin, "down", "idle");
    expect(idleAssets[0]).toEqual(standing);
    expect(idleAssets.map((asset) => asset.key)).toEqual([standing.key, ...pinkFaceKeys]);
    expect(walking.map((asset) => asset.key)).toEqual(["studio-player-pink-direction-left", "studio-player-pink-walk-sheet-left", ...pinkFaceKeys]);
    expect(studioCharacterVisualAssets(STUDIO_CHARACTER_SKINS[1]!, "up", "draw")).toHaveLength(1 + silverFaceKeys.length);
  });
  it("shares one directional pose sheet and keeps its directional static fallback", () => {
    const down = studioCharacterVisualAssets(skin, "down", "wave");
    const right = studioCharacterVisualAssets(skin, "right", "wave");
    expect(down).toHaveLength(2 + pinkFaceKeys.length);
    expect(right[1]?.key).toBe(down[1]?.key);
    expect(down[0]).toEqual(standing);
    expect(down[1]?.type).toBe("spritesheet");
  });
  it("loads only silver's current review direction and restores directional idle/walk assets on exit", () => {
    const silver = STUDIO_CHARACTER_SKINS[1]!;
    for (const direction of ["down", "left", "right", "up"] as const) {
      const assets = studioCharacterVisualAssets(silver, direction, "review");
      expect(assets).toHaveLength(2 + silverFaceKeys.length);
      expect(assets[0]).toEqual(studioCharacterStaticAsset(silver, direction));
      expect(assets[1]).toMatchObject({ key: `studio-player-silver-review-sheet-${direction}`, type: "spritesheet", frameWidth: 561, frameHeight: 701 });
      expect(studioCharacterVisualAssets(silver, direction, "walk").map((asset) => asset.key))
        .toEqual([`studio-player-silver-direction-${direction}`, `studio-player-silver-walk-sheet-${direction}`, ...silverFaceKeys]);
      expect(studioCharacterVisualAssets(silver, direction, "idle").map((asset) => asset.key))
        .toEqual([assets[0]!.key, ...silverFaceKeys]);
      expect(studioCharacterVisualAssets(STUDIO_CHARACTER_SKINS[2]!, direction, "review")).toHaveLength(1 + silverFaceKeys.length);
    }
  });
  it("loads one actual pink drawing direction and accepts only its declared original PNG layout", () => {
    for (const direction of ["down", "left", "right", "up"] as const) {
      const clip = studioCharacterActionClip(skin, direction, "draw")!;
      const assets = studioCharacterVisualAssets(skin, direction, "draw");
      expect(assets.filter((asset) => asset.type === "spritesheet").map((asset) => asset.key))
        .toEqual([`studio-player-pink-draw-sheet-${direction}`, ...pinkFaceKeys]);
      expect(assets).toContainEqual(studioCharacterStaticAsset(skin, direction, "draw"));
      expect(studioCharacterActionSheetMatches(clip, clip.atlas!.width, clip.atlas!.height)).toBe(true);
      expect(studioCharacterActionSheetMatches(clip, clip.atlas!.width + 1, clip.atlas!.height)).toBe(false);
      expect(studioCharacterActionSheetMatches(clip, clip.atlas!.width, clip.atlas!.height - 1)).toBe(false);
      expect([0, 600, 1200, 1800, 2400].map((ms) => studioCharacterActionFrame(clip, ms, false))).toEqual([0, 1, 2, 3, 0]);
      expect(studioCharacterActionFrame(clip, 1800, true)).toBe(0);
      expect(studioCharacterVisualAssets(skin, direction, "walk").some((asset) => asset.key.includes("draw-sheet"))).toBe(false);
    }
    const silver = studioCharacterActionClip(STUDIO_CHARACTER_SKINS[1]!, "up", "review")!;
    expect(studioCharacterActionSheetMatches(silver, 1122, 1402)).toBe(true);
    expect(studioCharacterActionSheetMatches(silver, 1122, 1403)).toBe(false);
  });
  it("plays four genuine review phases at a fixed foot attachment and freezes the first frame for reduced motion", () => {
    for (const direction of ["down", "left", "right", "up"] as const) {
      const clip = studioCharacterActionClip(STUDIO_CHARACTER_SKINS[1]!, direction, "review")!;
      expect([0, 600, 1200, 1800, 2400].map((ms) => studioCharacterActionFrame(clip, ms, false))).toEqual([0, 1, 2, 3, 0]);
      expect([0, 599, 2400, 99999].map((ms) => studioCharacterActionFrame(clip, ms, true))).toEqual([0, 0, 0, 0]);
      const geometries = clip.frames!.map((frame) => studioCharacterFrameGeometry(frame, 561, 701, 98, 131));
      expect(new Set(geometries.map((frame) => frame.height)).size).toBe(1);
      // Placing this origin at the authority point keeps each distinct drawn shoe baseline grounded.
      for (const [index, geometry] of geometries.entries()) {
        const footOffset = clip.frames![index]!.originY * 701;
        expect((footOffset / 701 - geometry.originY) * geometry.height).toBeCloseTo(0);
        expect(geometry.width / geometry.height).toBeCloseTo(561 / 701);
      }
    }
  });
  it("aligns drawn frames without stretching pixels and uses the hip only for a seat attachment", () => {
    const pose = skin.poses!.sit!;
    const frame = pose.frames[0]!;
    const ground = studioCharacterFrameGeometry(frame, pose.frameWidth, pose.frameHeight, 98, 131);
    const seat = studioCharacterFrameGeometry(frame, pose.frameWidth, pose.frameHeight, 98, 131, true);
    expect(ground.width / ground.height).toBeCloseTo(pose.frameWidth / pose.frameHeight);
    expect(ground.originY).toBe(frame.originY);
    expect(seat.originY).toBe(frame.seatOriginY);
    expect(seat.height).toBe(ground.height);
    expect(studioCharacterFrameGeometry(undefined, 384, 512, 98, 131).originY).toBe(492 / 512);
  });
  it("keeps the source aspect ratio of a single still image instead of squeezing it into the actor box", () => {
    // 스타일 팩의 정지 그림은 160×160 정사각이다. 98×131 상자에 억지로 맞추면 가로로 25% 찌그러져 걷기 프레임(원본 비율)과 몸 너비가 튄다.
    const square = studioCharacterFrameGeometry(undefined, 160, 160, 98, 131);
    expect(square.height).toBe(131);
    expect(square.width / square.height).toBeCloseTo(1);
    // 원래 상자 비율(약 0.75)의 384×512 그림은 거의 그대로다.
    const portrait = studioCharacterFrameGeometry(undefined, 384, 512, 98, 131);
    expect(portrait.width).toBeCloseTo(98, 0);
    // 크기를 아직 모르는 임시 텍스처는 상자 폭을 쓴다.
    expect(studioCharacterFrameGeometry(undefined, 0, 0, 98, 131).width).toBeCloseTo(98);
  });
  it("deduplicates a shared skin, retains it for another actor and evicts only after the grace period", () => {
    const h = harness();
    h.residency.use("self", walking); h.residency.use("npc", walking); h.residency.use("self", walking);
    expect(h.load).toHaveBeenCalledTimes(walking.length);
    for (const asset of walking) h.pending.get(asset.key)!(true);
    h.residency.release("self"); h.advance(200); h.residency.collect();
    expect(h.remove).not.toHaveBeenCalled();
    h.residency.release("npc"); h.advance(99); h.residency.collect();
    expect(h.remove).not.toHaveBeenCalled();
    h.advance(1); h.residency.collect(); expect(h.remove).toHaveBeenCalledTimes(walking.length);
  });
  it("keeps the displayed old frame while a new skin loads, then releases it after the switch", () => {
    const h = harness([standing]);
    const next = studioCharacterStaticAsset(STUDIO_CHARACTER_SKINS[1]!, "up");
    h.residency.use("self", [standing]);
    h.residency.use("self", [next], standing.key);
    h.advance(200); h.residency.collect(); expect(h.loaded.has(standing.key)).toBe(true);
    h.pending.get(next.key)!(true);
    h.residency.use("self", [next], next.key);
    h.advance(100); h.residency.collect(); expect(h.loaded.has(standing.key)).toBe(false);
  });
  it("drops a late download after the only actor left without retaining its texture", () => {
    const h = harness();
    h.residency.use("peer:a", walking); h.residency.release("peer:a");
    for (const asset of walking) h.pending.get(asset.key)!(true);
    expect(h.loaded.size).toBe(0); expect(h.remove).toHaveBeenCalledTimes(walking.length);
  });
  it("shares an in-flight download with a new actor without letting the departed actor own it", () => {
    const h = harness();
    h.residency.use("peer:a", [standing]); h.residency.release("peer:a");
    h.residency.use("peer:b", [standing]); h.pending.get(standing.key)!(true);
    h.advance(200); h.residency.collect();
    expect(h.load).toHaveBeenCalledTimes(1); expect(h.remove).not.toHaveBeenCalled();
    h.residency.release("peer:b"); h.advance(100); h.residency.collect(); expect(h.remove).toHaveBeenCalledTimes(1);
  });
  it("does not retry a failed texture every frame and leaves the fallback referenced", () => {
    const h = harness([standing]);
    h.residency.use("fallback", [standing]);
    const next = studioCharacterStaticAsset(STUDIO_CHARACTER_SKINS[1]!, "up");
    h.residency.use("peer", [next], standing.key); h.pending.get(next.key)!(false);
    for (let frame = 0; frame < 60; frame++) h.residency.use("peer", [next], standing.key);
    expect(h.load).toHaveBeenCalledTimes(1); expect(h.loaded.has(standing.key)).toBe(true);

    // 쿨다운 이후에는 같은 소유자 유지 상태에서도 실패한 텍스처를 재시도해 복구한다.
    h.advance(14_999);
    h.residency.use("peer", [next], standing.key);
    expect(h.load).toHaveBeenCalledTimes(1);

    h.advance(1);
    h.residency.use("peer", [next], standing.key);
    expect(h.load).toHaveBeenCalledTimes(2);
    h.pending.get(next.key)!(true);
    expect(h.loaded.has(next.key)).toBe(true);
  });
  it("표정 세트를 선언한 스킨은 상태와 무관하게 face 시트를 상주 목록에 포함한다", () => {
    const presentation = { originX: 0.5, originY: 0.95, displayHeightRatio: 1 };
    const faceSheet = {
      textureUrl: "/faces/joy.png", frameWidth: 160, frameHeight: 160,
      directionFrames: { down: 0, right: 1, left: 2, up: 3 },
      frames: [presentation, presentation, presentation, presentation],
    };
    const faced = { ...skin, faces: { "face-joy": faceSheet, "face-sleep": { ...faceSheet, textureUrl: "/faces/sleep.png" } } };
    for (const state of ["idle", "walk", "talk"] as const) {
      const assets = studioCharacterVisualAssets(faced, "down", state);
      const faceAssets = assets.filter((asset) => asset.key.includes("face-"));
      // 원본 이미지가 다른 표정 시트는 각자 텍스처를 갖고, 키는 원본 경로로 구분한다.
      expect(faceAssets.map((asset) => asset.key).sort()).toEqual([
        studioCharacterFaceTextureKey(faced, "face-joy"),
        studioCharacterFaceTextureKey(faced, "face-sleep"),
      ].sort());
      expect(faceAssets.every((asset) => asset.type === "spritesheet")).toBe(true);
    }
    // 표정 세트가 없는 스킨은 기존 목록과 동일하다.
    const faceless = { ...skin, faces: undefined };
    expect(studioCharacterVisualAssets(faceless, "down", "idle").some((asset) => asset.key.includes("face-"))).toBe(false);
  });
  it("invalidates old-scene completions and releases every subscription on teardown", () => {
    const h = harness(); h.residency.use("self", walking); h.residency.close();
    for (const asset of walking) h.pending.get(asset.key)!(true);
    h.residency.use("next", [standing]); h.residency.collect();
    expect(h.load).toHaveBeenCalledTimes(walking.length); expect(h.remove).not.toHaveBeenCalled();
    expect(h.disposers.every((dispose) => dispose.mock.calls.length === 1)).toBe(true);
  });
});

describe("내 캐릭터 선적재 에셋", () => {
  const FACINGS = ["down", "left", "right", "up"] as const;

  it("네이티브 스킨은 네 방향 시트를 중복 없이 한 번씩만 요청한다", () => {
    const native = STUDIO_CHARACTER_SKINS.find((item) => item.key === "imagegen25")!;
    const warm = studioCharacterWarmAssets(native);
    expect(warm).toHaveLength(4);
    expect(new Set(warm.map((asset) => asset.key)).size).toBe(4);
  });

  it.each(STUDIO_VIRTUAL_ART_STYLE_KEYS)("%s 스타일 팩은 네 방향의 정지 그림과 걷기 시트를 모두 포함한다", (artStyle) => {
    const styled = studioCharacterSkinForArtStyle(STUDIO_CHARACTER_SKINS.find((item) => item.key !== "imagegen25" && !item.pixelArt && !item.nativeArtStyle)!, artStyle);
    const warm = studioCharacterWarmAssets(styled);
    const keys = warm.map((asset) => asset.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const facing of FACINGS) {
      expect(keys).toContain(studioCharacterStaticAsset(styled, facing).key);
      if (studioCharacterWalkClip(styled, facing)) expect(keys).toContain(studioCharacterWalkTextureKey(styled, facing));
    }
    // 걷기 시트는 방향마다 따로이므로 네 장이 모두 들어 있다.
    expect(keys.filter((key) => key.includes("walk-sheet"))).toHaveLength(4);
  });

  it("어느 방향으로 걷기 시작해도 필요한 에셋이 이미 선적재 목록에 있다(첫 걸음에 정지 그림이 미끄러지지 않는다)", () => {
    for (const skin of STUDIO_CHARACTER_SKINS) {
      const warm = new Set(studioCharacterWarmAssets(skin).map((asset) => asset.key));
      for (const facing of FACINGS) {
        for (const state of ["idle", "walk"] as const) {
          for (const asset of studioCharacterVisualAssets(skin, facing, state)) expect(warm.has(asset.key), `${skin.key} ${facing} ${state} ${asset.key}`).toBe(true);
        }
      }
    }
  });
});
