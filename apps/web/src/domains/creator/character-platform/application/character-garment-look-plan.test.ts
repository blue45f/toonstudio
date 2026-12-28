import { describe, expect, it } from "vitest";

import { characterGarmentLookKey } from "../../contracts/character-document/character-garment-look";
import { applyWardrobeRegionStyle } from "../../vrm/studio-vrm-wardrobe-regions";
import { createWardrobeEquip, parseWardrobe, serializeWardrobe, type WardrobeState } from "../../vrm/studio-vrm-wardrobe";
import { parseCharacterDocumentV3, serializeCharacterDocumentV3, validateCharacterDocumentV3 } from "../document/character-document-document";
import { readCharacterProjectArchive } from "../project/character-project-archive-read";
import { writeCharacterProjectArchive } from "../project/character-project-archive-write";
import { decodeCharacterProjectEntries } from "../project/character-project-decode";
import { CHARACTER_PROJECT_KIND, sha256Hex } from "../project/character-project-format";
import { describeCharacterProjectModelLicense } from "../project/character-project-license";
import { FIXTURE_DOCUMENT_ID, FIXTURE_MODEL_ID, fixtureDocument, fixtureModelBytes } from "../project/character-project.test-fixture";
import { inspectVrmGlbBytes } from "../../vrm/vrm-library";

import {
  characterWardrobeFromCards, planCharacterGarmentLookApply, planCharacterWardrobeRestore, projectCharacterGarmentLook,
} from "./character-garment-look-plan";

import type { CostumeState } from "../../vrm/studio-vrm-costume";

function blazerWithRegions(): WardrobeState {
  const outer = createWardrobeEquip("blazer");
  const bottom = createWardrobeEquip("pleated");
  if (!outer || !bottom) throw new Error("catalog");
  let state: WardrobeState = { outer, bottom };
  state = applyWardrobeRegionStyle(state, { slot: "outer", region: "collar" }, { color: "#c0ffee" });
  state = applyWardrobeRegionStyle(state, { slot: "outer", region: "body" }, {
    pattern: { kind: "tartan", colors: ["#b91c1c", "#14532d"], scale: 1, rotation: 0, offset: [0, 0], projection: "auto", density: 0.5 },
  });
  return state;
}

const COSTUME: CostumeState = { hidden: [], recolor: {}, regions: { "Cloth_Top#m1": { color: "#ff0000", label: "안감" } } };

describe("G09 캐릭터 문서 look.garments", () => {
  it("배경에 배치한 인물과 저장한 원고의 겹쳐 입기·품·원단이 일치하며 두 번 복원해도 추가로 바뀌지 않는다", () => {
    const cardigan = createWardrobeEquip("cardigan");
    if (!cardigan) throw new Error("가디건 누락");
    const wardrobe: WardrobeState = {
      outer: { ...cardigan, fit: 1.17 },
      top: { itemId: "shirt", color: "#714338", fit: 1.08, fitMode: "manual", fabricId: "satin", regions: { collar: { color: "#725259" } } },
    };
    const garments = projectCharacterGarmentLook(wardrobe, COSTUME, { tops: "#223344" });
    const original = fixtureDocument();
    const document = validateCharacterDocumentV3({ ...original, look: { ...original.look, garments } });
    const saved = parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(document)));
    const cards = { outer: cardigan };
    const restored = characterWardrobeFromCards(cards, saved.look.garments);
    expect(saved.look.garments?.slots.outer?.originalColor).toBe("#223344");
    expect(restored).toEqual(wardrobe);
    expect(restored).toEqual(parseWardrobe(serializeWardrobe(wardrobe)));
    expect(planCharacterWardrobeRestore(cards, restored)).toEqual(wardrobe);
    expect(planCharacterWardrobeRestore(restored, restored)).toBeNull();
    expect(planCharacterWardrobeRestore(restored, cards)).toEqual(cards);
  });

  it("편집기 상태를 문서로 투영하고, V3 검증 · 직렬화 · 파싱을 그대로 지난다", () => {
    const garments = projectCharacterGarmentLook(blazerWithRegions(), COSTUME);
    expect(garments?.slots.outer?.itemId).toBe("blazer");
    expect(garments?.slots.bottom).toBeUndefined(); // 영역 값이 없는 슬롯은 싣지 않는다
    const document = validateCharacterDocumentV3({ ...fixtureDocument(), look: { ...fixtureDocument().look, garments } });
    const reparsed = parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(document)));
    expect(reparsed.look.garments).toEqual(garments);
    expect(characterGarmentLookKey(reparsed.look.garments)).toBe(characterGarmentLookKey(garments));
    // 영역 값이 하나도 없으면 키도 없다(예전 문서와 같은 모양).
    expect(projectCharacterGarmentLook({ outer: createWardrobeEquip("blazer")! }, { hidden: [], recolor: {} })).toBeUndefined();
    expect(validateCharacterDocumentV3(fixtureDocument()).look).not.toHaveProperty("garments");
  });

  it("프로젝트 파일(저장 → 열기)을 지나도 같다", async () => {
    const garments = projectCharacterGarmentLook(blazerWithRegions(), COSTUME);
    const document = validateCharacterDocumentV3({ ...fixtureDocument(), look: { ...fixtureDocument().look, garments } });
    const model = fixtureModelBytes();
    const written = await writeCharacterProjectArchive({
      manifest: {
        kind: CHARACTER_PROJECT_KIND, schemaVersion: 1, projectId: "project-g09-test", displayName: "G09",
        createdAt: "2026-12-01T00:00:00.000Z", savedAt: "2026-12-01T00:05:00.000Z",
        generator: { app: "toonstudio-web", surface: "character-shaper", build: null },
        model: {
          name: "폴리봇", mediaType: "model/vrm", sha256: await sha256Hex(model), bytes: model.byteLength,
          storage: "embedded", referenceReason: null, source: { kind: "bundled", bundledId: "polybot" },
          sourceModelId: FIXTURE_MODEL_ID, sourceDocumentId: FIXTURE_DOCUMENT_ID,
          license: describeCharacterProjectModelLicense({ gltfJson: inspectVrmGlbBytes(model).json }),
        },
      },
      files: [
        { role: "model", path: "model/Polybot.vrm", mediaType: "model/vrm", data: model },
        { role: "character-document-v3", path: "state/character-document-v3.json", mediaType: "application/json", data: new TextEncoder().encode(serializeCharacterDocumentV3(document)) },
      ],
      modifiedAt: new Date(Date.UTC(2026, 11, 1)),
    });
    const read = await readCharacterProjectArchive(new Blob([written.bytes]));
    if (read.kind !== "character-project") throw new Error(read.kind);
    const plan = decodeCharacterProjectEntries(read);
    expect(plan.documentV3?.look.garments).toEqual(garments);
  });

  it("적용 계획: 같은 옷이면 영역을 패치하고, 다른 옷이면 문서 영역을 쓰지 않고 지운다. 같으면 빈 계획", () => {
    const authored = blazerWithRegions();
    const look = projectCharacterGarmentLook(authored, COSTUME);
    const bare: WardrobeState = { outer: createWardrobeEquip("blazer")!, bottom: createWardrobeEquip("pleated")! };
    const plan = planCharacterGarmentLookApply(look, bare, { hidden: ["x"], recolor: { a: "#000000" } });
    expect(plan.wardrobe).toEqual([{ slot: "outer", regions: authored.outer!.regions }]);
    expect(plan.costume).toEqual({ hidden: ["x"], recolor: { a: "#000000" }, regions: COSTUME.regions });

    expect(planCharacterGarmentLookApply(look, authored, COSTUME)).toEqual({ wardrobe: [], costume: null });

    const otherItem: WardrobeState = { outer: { ...createWardrobeEquip("coat")!, regions: { collar: { color: "#123456" } } } };
    expect(planCharacterGarmentLookApply(look, otherItem, COSTUME).wardrobe).toEqual([{ slot: "outer", regions: undefined }]);
    // 문서에 의상 값이 없으면(되돌리기) 편집기의 영역 값을 지운다.
    expect(planCharacterGarmentLookApply(undefined, authored, COSTUME)).toEqual({
      wardrobe: [{ slot: "outer", regions: undefined }], costume: { hidden: [], recolor: {} },
    });
  });
});
