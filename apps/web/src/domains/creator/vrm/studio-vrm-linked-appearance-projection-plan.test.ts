import { STUDIO_VRM_HAIR_CLIPS } from "./studio-vrm-hair-clips";
import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_VRM_LINKED_APPEARANCE_MAX_HAND_PROPS,
  createStudioVrmLinkedAppearanceProjectionPlan,
  inspectStudioVrmWardrobeForLinkedProjection,
  isStudioVrmLinkedHandProp,
} from "./studio-vrm-linked-appearance-projection-plan";
import { createStudioVrmLinkedAppearanceReadinessPlan } from "./studio-vrm-linked-appearance-readiness-plan";
import {
  createPropInstance,
  parseVrmProps,
  serializeVrmProps,
} from "./studio-vrm-props";
import {
  createStudioVrmSceneDocument,
  normalizeStudioVrmSceneDocument,
  type StudioVrmCanonicalData,
  type StudioVrmSceneDocument,
} from "./studio-vrm-scene-document";
import {
  createWardrobeEquip,
  serializeWardrobe,
} from "./studio-vrm-wardrobe";

function sceneWithAppearance(input: {
  wardrobe?: StudioVrmCanonicalData;
  props?: StudioVrmCanonicalData;
}): StudioVrmSceneDocument {
  const scene = createStudioVrmSceneDocument();
  return {
    ...scene,
    appearance: {
      ...scene.appearance,
      wardrobe: input.wardrobe ?? null,
    },
    props: input.props ?? null,
  };
}

describe("linked VRM appearance projection plan", () => {
  it("normalizes a valid v2 wardrobe into ordered exact runtime requirements", () => {
    const wardrobe = serializeWardrobe({
      outer: { ...createWardrobeEquip("blazer")!, color: "#123456", fit: 1.12 },
      shoes: createWardrobeEquip("boots")!,
    }, { autoHideOriginal: false })!;
    const plan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      wardrobe: wardrobe as unknown as StudioVrmCanonicalData,
    }));

    expect(plan.wardrobe).toMatchObject({
      status: "supported",
      sourceVersion: 2,
      autoHideOriginal: false,
      slots: [
        {
          slot: "outer",
          itemId: "blazer",
          color: "#123456",
          fit: 1.12,
          fitMode: "auto",
          fabricId: "wool",
          geometrySource: "skinned-procedural-v1",
        },
        {
          slot: "shoes",
          itemId: "boots",
          geometrySource: "rigid-procedural",
        },
      ],
    });
    expect(plan.signature).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });

  it("uses the Poser legacy defaults and fit clamping deterministically", () => {
    const legacy = {
      top: { itemId: "shirt", color: "#ABCDEF", fit: 99 },
    } as unknown as StudioVrmCanonicalData;
    const first = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      wardrobe: legacy,
    }));
    const second = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      wardrobe: legacy,
    }));

    expect(first.wardrobe).toMatchObject({
      status: "supported",
      sourceVersion: "legacy",
      slots: [{
        slot: "top",
        itemId: "shirt",
        color: "#abcdef",
        fit: 1.4,
        fitMode: "auto",
        fabricId: "cotton",
      }],
    });
    expect(second).toEqual(first);
    expect(second.signature).toBe(first.signature);
  });

  it.each([
    [
      "future version",
      { version: 999, slots: { top: { itemId: "shirt" } } },
      "unsupported-version",
    ],
    [
      "unknown item",
      { version: 2, slots: { top: { itemId: "future-shirt" } } },
      "unknown-item",
    ],
    [
      "slot mismatch",
      { version: 2, slots: { top: { itemId: "blazer" } } },
      "unknown-item",
    ],
    [
      "unknown future field",
      { version: 2, slots: { top: { itemId: "shirt", simulation: true } } },
      "partial-document",
    ],
    [
      "invalid option",
      { version: 2, slots: {}, options: { autoHideOriginal: "sometimes" } },
      "malformed-document",
    ],
    [
      "V2 envelope without slots",
      { version: 2 },
      "partial-document",
    ],
    [
      "V2 envelope using a legacy direct slot",
      { version: 2, top: { itemId: "shirt" } },
      "partial-document",
    ],
    [
      "explicit null slot",
      { version: 2, slots: { top: null } },
      "malformed-document",
    ],
  ])("fails closed for a %s wardrobe document", (_label, wardrobe, code) => {
    const inspection = inspectStudioVrmWardrobeForLinkedProjection(wardrobe);
    expect(inspection).toMatchObject({
      status: "unsupported",
      reasons: [expect.objectContaining({ feature: "wardrobe", code })],
    });
  });

  it("canonicalizes multiple future wardrobe fields independently from insertion order", () => {
    const left = {
      version: 2,
      slots: { top: { itemId: "shirt", zFuture: true, aFuture: true } },
    } as unknown as StudioVrmCanonicalData;
    const right = {
      version: 2,
      slots: { top: { itemId: "shirt", aFuture: true, zFuture: true } },
    } as unknown as StudioVrmCanonicalData;
    const leftPlan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      wardrobe: left,
    }));
    const rightPlan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      wardrobe: right,
    }));

    expect(leftPlan.wardrobe).toEqual(rightPlan.wardrobe);
    expect(leftPlan.wardrobe).toMatchObject({
      status: "unsupported",
      reasons: [
        { code: "partial-document", path: "appearance.wardrobe.slots.top.aFuture" },
        { code: "partial-document", path: "appearance.wardrobe.slots.top.zFuture" },
      ],
    });
    expect(leftPlan.signature).toBe(rightPlan.signature);
  });

  it.each([true, false])("새 책의 표지 접점과 보조 손을 투영하고 자동 그립 설정 %s를 보존한다", (autoFingerPose) => {
    const book = createPropInstance("book", "book-shared")!;
    book.rig = {
      ...book.rig!,
      autoFingerPose,
      gripFit: 1.15,
      secondary: {
        enabled: true,
        anchorId: "secondary",
        bone: "rightHand",
        influence: 0.65,
      },
    };
    const plan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      props: serializeVrmProps([book]) as unknown as StudioVrmCanonicalData,
    }));

    expect(plan.handProps).toMatchObject({
      status: "supported",
      sourceVersion: 2,
      props: [{
        uid: "book-shared",
        propId: "book",
        bone: "leftHand",
        attachmentMode: "smart-rig-v2",
        primaryAnchorId: "cover-grip",
        autoScale: true,
        autoGripHand: autoFingerPose ? "leftHand" : null,
        gripFit: autoFingerPose ? 1.15 : null,
        secondaryHand: {
          bone: "rightHand",
          anchorId: "secondary",
          influence: 0.65,
        },
      }],
    });
  });

  it("gives known older V2 prop fields the same deterministic signature as their explicit migration", () => {
    const legacyBook = createPropInstance("book", "legacy-book")!;
    legacyBook.rig = {
      ...legacyBook.rig!,
      anchorId: "primary",
      secondary: {
        enabled: true,
        anchorId: "secondary",
        bone: "rightHand",
        influence: 0.65,
      },
    };
    const rawLegacyRig = { ...legacyBook.rig } as Record<string, unknown>;
    delete rawLegacyRig.gripFit;
    const rawSecondary = { ...(rawLegacyRig.secondary as Record<string, unknown>) };
    delete rawSecondary.influence;
    rawLegacyRig.secondary = rawSecondary;
    const migrated = {
      ...legacyBook,
      rig: rawLegacyRig,
    } as unknown as StudioVrmCanonicalData;
    const explicit = serializeVrmProps([legacyBook]) as unknown as StudioVrmCanonicalData;

    const legacyPlan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      props: { version: 2, items: [migrated] } as unknown as StudioVrmCanonicalData,
    }));
    const explicitPlan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      props: explicit,
    }));

    expect(legacyPlan.handProps).toMatchObject({
      status: "supported",
      props: [{ primaryAnchorId: "primary", autoGripHand: "leftHand", gripFit: 1, secondaryHand: { influence: 0.65 } }],
    });
    expect(legacyPlan.signature).toBe(explicitPlan.signature);
  });

  it("머리·몸 장식과 손 소품을 원고 순서로 복원하고 손만 파지 대상으로 분리한다", () => {
    const glasses = createPropInstance("glasses", "eyes")!;
    glasses.color = "#39be74";
    glasses.rig = {
      ...glasses.rig!, mode: "custom", autoScale: false,
      deltaPosition: [0.01, 0.02, 0.03], deltaRotationDeg: [-8, 3, 4], deltaScale: 1.15,
    };
    const items = [
      glasses, createPropInstance("book", "book")!, createPropInstance("hairpin_painted_v1", "flower")!,
      createPropInstance("backpack", "bag")!, createPropInstance("mug", "cup")!,
    ];
    const props = serializeVrmProps(items) as unknown as StudioVrmCanonicalData;
    const plan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({ props }));
    if (plan.handProps.status !== "supported") throw new Error("혼합 소품 투영 실패");
    const projected = plan.handProps.props;
    expect(projected.map(prop => prop.instance)).toEqual(items);
    expect(projected.filter(isStudioVrmLinkedHandProp).map(prop => prop.uid)).toEqual(["book", "cup"]);
    for (const prop of projected.filter(item => !isStudioVrmLinkedHandProp(item))) {
      expect(prop).toMatchObject({ autoGripHand: null, gripFit: null, secondaryHand: null });
      expect(Object.isFrozen(prop.instance.rig?.deltaPosition)).toBe(true);
    }
    const restored = serializeVrmProps(parseVrmProps(props).items) as unknown as StudioVrmCanonicalData;
    expect(createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({ props: restored }))).toEqual(plan);
    glasses.color = "#010203";
    const edited = serializeVrmProps(items) as unknown as StudioVrmCanonicalData;
    expect(createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({ props: edited })).signature).not.toBe(plan.signature);
    expect(projected[0]?.instance.color).toBe("#39be74");
  });

  it.each(STUDIO_VRM_HAIR_CLIPS.map(clip => clip.id))("%s의 방향이 바뀌면 배역 투영을 갱신하고 색과 보정값을 보존한다", (id) => {
    const clip = createPropInstance(id, "clip");
    if (!clip?.rig) throw new Error("머리핀 누락");
    expect(parseVrmProps(serializeVrmProps([clip])).items).toEqual([clip]);
    clip.color = "#3969a1";
    clip.rig.deltaPosition = [0.003, -0.002, 0.004];
    clip.rig.deltaRotationDeg = [-4, 2, 3];
    clip.rig.deltaScale = 1.12;
    const project = () => {
      const scene = normalizeStudioVrmSceneDocument({ ...createStudioVrmSceneDocument(), props: serializeVrmProps([clip]) });
      expect(parseVrmProps(scene.props).items).toEqual([clip]);
      const plan = createStudioVrmLinkedAppearanceProjectionPlan(scene);
      expect(plan.handProps).toMatchObject({
        status: "supported", props: [{ primaryAnchorId: clip.rig?.anchorId, instance: clip, autoGripHand: null }],
      });
      expect(createStudioVrmLinkedAppearanceReadinessPlan(plan, {
        runtimeKey: "clip-actor", placementHash: "sha256:clip", generation: 2,
      }).ok).toBe(true);
      return plan.signature;
    };
    const left = project();
    clip.rig.anchorId = "right-temple";
    expect(project()).not.toBe(left);
    clip.rig.anchorId = "surface";
    expect(project()).toBe(left);
  });

  it.each(["cap", "ribbon", "tiara", "flowerCrown_painted_v1", "goggles_painted_v1", "choker", "belt"])(
    "%s의 원본 본과 수동 변환에는 손 자동 조절을 추가하지 않는다", (id) => {
      const item = createPropInstance(id, "worn")!;
      delete item.rig;
      item.position = [0.015, 0.1, -0.03];
      item.rotationDeg = [-15, 20, 12];
      item.scale = 0.96;
      const props = serializeVrmProps([item]) as unknown as StudioVrmCanonicalData;
      expect(createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({ props })).handProps).toMatchObject({
        status: "supported", props: [{
          instance: item, attachmentMode: "legacy-transform", autoGripHand: null, secondaryHand: null,
        }],
      });
    },
  );

  it("알 수 없는 항목·중복·잘못된 리그·착용 불가 소품이 섞인 경우 일부만 적용하지 않는다", () => {
    const mug = createPropInstance("mug", "same")!;
    const cap = createPropInstance("cap", "cap-1")!;
    const cases: readonly [StudioVrmCanonicalData, string, string][] = [
      [
        { version: 2, items: [{ ...mug, propId: "future-prop" }] } as unknown as StudioVrmCanonicalData,
        "unknown-prop",
        "props.items[0].propId",
      ],
      [
        { version: 2, items: [mug, { ...mug }] } as unknown as StudioVrmCanonicalData,
        "duplicate-identity",
        "props.items[1].uid",
      ],
      [
        { version: 2, items: [{ ...mug, rig: { ...mug.rig, version: 999 } }] } as unknown as StudioVrmCanonicalData,
        "unsupported-rig",
        "props.items[0].rig.version",
      ],
      [
        serializeVrmProps([mug, createPropInstance("blender_neon_bench", "seat")!]) as unknown as StudioVrmCanonicalData,
        "unsupported-prop-category",
        "props.items[1]",
      ],
      [
        serializeVrmProps([mug, { ...cap, bone: "rightHand" }]) as unknown as StudioVrmCanonicalData,
        "unsupported-prop-category",
        "props.items[1]",
      ],
      [
        { version: 2, items: [mug, { ...cap, rig: { ...cap.rig, autoFingerPose: true } }] } as unknown as StudioVrmCanonicalData,
        "unsupported-rig",
        "props.items[1].rig",
      ],
      [
        serializeVrmProps([cap, { ...mug, bone: "head" }]) as unknown as StudioVrmCanonicalData,
        "unsupported-prop-category",
        "props.items[1]",
      ],
      [
        { version: 2, items: [mug], futureRuntime: true } as unknown as StudioVrmCanonicalData,
        "partial-document",
        "props.futureRuntime",
      ],
      [
        {
          version: 2,
          items: [{ ...mug, futureSocket: "tail" }],
        } as unknown as StudioVrmCanonicalData,
        "partial-document",
        "props.items[0].futureSocket",
      ],
    ];

    for (const [props, code, path] of cases) {
      const plan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({ props }));
      expect(plan.handProps).toMatchObject({
        status: "unsupported",
        reasons: expect.arrayContaining([expect.objectContaining({ code, path })]),
      });
    }
  });

  it("prefixes future prop document versions with the canonical scene path", () => {
    const plan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      props: { version: 999, items: [] },
    }));
    expect(plan.handProps).toMatchObject({
      status: "unsupported",
      reasons: [{ code: "unsupported-version", path: "props.version" }],
    });
  });

  it("enforces the explicit per-character hand-prop GPU budget", () => {
    const items = Array.from(
      { length: STUDIO_VRM_LINKED_APPEARANCE_MAX_HAND_PROPS + 1 },
      (_, index) => createPropInstance("mug", `mug-${index}`)!,
    );
    const plan = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      props: serializeVrmProps(items) as unknown as StudioVrmCanonicalData,
    }));

    expect(plan.handProps).toMatchObject({
      status: "unsupported",
      reasons: [{ code: "resource-budget-exceeded", path: "props.items" }],
    });
    items[0] = createPropInstance("glasses", "eyes")!;
    const mixed = (count: number) => createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      props: serializeVrmProps(items.slice(0, count)) as unknown as StudioVrmCanonicalData,
    })).handProps;
    expect(mixed(STUDIO_VRM_LINKED_APPEARANCE_MAX_HAND_PROPS).status).toBe("supported");
    expect(mixed(items.length)).toEqual(plan.handProps);
  });

  it("does not mutate input or consult time/randomness while planning", () => {
    const props = serializeVrmProps([createPropInstance("mug", "pure-mug")!])!;
    const wardrobe = serializeWardrobe({ top: createWardrobeEquip("shirt")! })!;
    const scene = sceneWithAppearance({
      props: props as unknown as StudioVrmCanonicalData,
      wardrobe: wardrobe as unknown as StudioVrmCanonicalData,
    });
    const before = JSON.stringify(scene);
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("projection must not use random");
    });
    const now = vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("projection must not use time");
    });

    try {
      const first = createStudioVrmLinkedAppearanceProjectionPlan(scene);
      const second = createStudioVrmLinkedAppearanceProjectionPlan(scene);
      expect(second.signature).toBe(first.signature);
      expect(JSON.stringify(scene)).toBe(before);
    } finally {
      random.mockRestore();
      now.mockRestore();
    }
  });

  it("returns a deeply frozen plan and changes its signature for visual state changes", () => {
    const relaxed = createPropInstance("mug", "frozen-mug")!;
    const tight = {
      ...relaxed,
      rig: { ...relaxed.rig!, gripFit: 1.2 },
    };
    const first = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      props: serializeVrmProps([relaxed]) as unknown as StudioVrmCanonicalData,
    }));
    const second = createStudioVrmLinkedAppearanceProjectionPlan(sceneWithAppearance({
      props: serializeVrmProps([tight]) as unknown as StudioVrmCanonicalData,
    }));

    expect(first.signature).not.toBe(second.signature);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.handProps)).toBe(true);
    if (first.handProps.status !== "supported") throw new Error("expected supported props");
    expect(Object.isFrozen(first.handProps.props)).toBe(true);
    expect(Object.isFrozen(first.handProps.props[0]?.instance)).toBe(true);
    expect(Object.isFrozen(first.handProps.props[0]?.instance.position)).toBe(true);
  });
});
