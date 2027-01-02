import {
  isCallable,
  type StudioOcctBoxSpec,
  type StudioOcctFail,
  type StudioOcctOwnedOperationRunner,
  type StudioOcctPositionedBoxSpec,
  type StudioOcctShapeHelpers,
  type StudioOcctSolidResult,
} from "./occt-contracts";
import {
  approxVolumeBox,
  packResult,
  soupToMesh,
  tessellateStudioOcctShape,
} from "./occt-tessellation-and-mass";

/** Core solid: cylinder via BRepPrimAPI_MakeCylinder. */
export async function occtMakeCylinderSolidOp(
  runOwned: StudioOcctOwnedOperationRunner,
  radius: number,
  height: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    let shape: unknown = null;
    for (const key of [
      "BRepPrimAPI_MakeCylinder_1",
      "BRepPrimAPI_MakeCylinder_2",
      "BRepPrimAPI_MakeCylinder",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const builder = owner.own(new oc[key](radius, height));
        shape = owner.own(builder.Shape());
        break;
      } catch {
        try {
          const builder = owner.own(new oc[key](radius, height, Math.PI * 2));
          shape = owner.own(builder.Shape());
          break;
        } catch {
          // next
        }
      }
    }
    if (!shape) {
      return { ok: false, code: "no-cylinder-ctor", detail: "MakeCylinder overloads failed" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "cylinder produced no triangles" };
    }
    return packResult(
      "BRepPrimAPI_MakeCylinder",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      Math.PI * radius * radius * height,
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/**
 * Boolean cut (A − B) using BRepAlgoAPI_Cut on two OCCT boxes.
 */
export async function occtBooleanCutBoxesOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  a: StudioOcctBoxSpec,
  b: StudioOcctPositionedBoxSpec,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const shapeA = helpers.makeBoxShape(oc, owner, a.dx, a.dy, a.dz);
    const shapeB = helpers.makePositionedBoxShape(oc, owner, b);
    const cutShape = helpers.runBinaryShapeOperation(
      oc,
      owner,
      ["BRepAlgoAPI_Cut_3", "BRepAlgoAPI_Cut_1", "BRepAlgoAPI_Cut_2", "BRepAlgoAPI_Cut"],
      shapeA,
      shapeB,
    );
    if (!cutShape) {
      return { ok: false, code: "boolean-failed", detail: "BRepAlgoAPI_Cut overloads failed" };
    }
    const tess = tessellateStudioOcctShape(oc, cutShape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "cut produced no triangles" };
    }
    return packResult(
      "BRepAlgoAPI_Cut",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      Math.max(0, approxVolumeBox(a.dx, a.dy, a.dz) - approxVolumeBox(b.dx, b.dy, b.dz) * 0.5),
      runtime.loadPath,
      oc,
      cutShape,
    );
  });
}

/** Linear extrusion via real BRepPrimAPI_MakePrism (SolidWorks Extrude). */
export async function occtExtrudeRectangleOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  width: number,
  depth: number,
  height: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const face = helpers.makeRectFace(oc, owner, [
      [0, 0, 0],
      [width, 0, 0],
      [width, depth, 0],
      [0, depth, 0],
    ]);
    if (!face) {
      // Fallback box still produces measurable solid
      return helpers.makeBoxSolid(width, height, depth);
    }
    const vec: unknown = (() => {
      try {
        return owner.own(new oc.gp_Vec_4(0, 0, height));
      } catch {
        const start = owner.own(new oc.gp_Pnt_3(0, 0, 0));
        const end = owner.own(new oc.gp_Pnt_3(0, 0, height));
        try {
          return owner.own(new oc.gp_Vec_4(start, end));
        } catch {
          return null;
        }
      }
    })();
    if (!vec) {
      return helpers.makeBoxSolid(width, height, depth);
    }
    let shape: unknown = null;
    for (const key of ["BRepPrimAPI_MakePrism_1", "BRepPrimAPI_MakePrism_2", "BRepPrimAPI_MakePrism"]) {
      if (!isCallable(oc[key])) continue;
      try {
        const mk = owner.own(new oc[key](face, vec, false, true));
        shape = owner.own(mk.Shape());
        break;
      } catch {
        try {
          const mk = owner.own(new oc[key](face, vec));
          shape = owner.own(mk.Shape());
          break;
        } catch {
          // next
        }
      }
    }
    if (!shape) {
      return helpers.makeBoxSolid(width, height, depth);
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "prism produced no triangles" };
    }
    return packResult(
      "BRepPrimAPI_MakePrism",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      Math.abs(width * depth * height),
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/** Sphere solid — BRepPrimAPI_MakeSphere (SolidWorks sphere feature). */
export async function occtMakeSphereSolidOp(
  runOwned: StudioOcctOwnedOperationRunner,
  radius: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    let shape: unknown = null;
    for (const key of ["BRepPrimAPI_MakeSphere_1", "BRepPrimAPI_MakeSphere_5", "BRepPrimAPI_MakeSphere"]) {
      if (!isCallable(oc[key])) continue;
      try {
        const builder = owner.own(new oc[key](radius));
        shape = owner.own(builder.Shape());
        break;
      } catch {
        try {
          const center = owner.own(new oc.gp_Pnt_3(0, 0, 0));
          const builder = owner.own(new oc[key](center, radius));
          shape = owner.own(builder.Shape());
          break;
        } catch {
          // next
        }
      }
    }
    if (!shape) {
      return { ok: false, code: "no-sphere-ctor", detail: "MakeSphere overloads failed" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.2);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "sphere produced no triangles" };
    }
    return packResult(
      "BRepPrimAPI_MakeSphere",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      (4 / 3) * Math.PI * radius * radius * radius,
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/** Torus solid — BRepPrimAPI_MakeTorus (major/minor radii). */
export async function occtMakeTorusSolidOp(
  runOwned: StudioOcctOwnedOperationRunner,
  majorRadius: number,
  minorRadius: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    let shape: unknown = null;
    for (const key of [
      "BRepPrimAPI_MakeTorus_1",
      "BRepPrimAPI_MakeTorus_2",
      "BRepPrimAPI_MakeTorus",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const builder = owner.own(new oc[key](majorRadius, minorRadius));
        shape = owner.own(builder.Shape());
        break;
      } catch {
        // next
      }
    }
    if (!shape) {
      return { ok: false, code: "no-torus-ctor", detail: "MakeTorus overloads failed" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.2);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "torus produced no triangles" };
    }
    return packResult(
      "BRepPrimAPI_MakeTorus",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      2 * Math.PI * Math.PI * majorRadius * minorRadius * minorRadius,
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/**
 * Wedge / draft solid — BRepPrimAPI_MakeWedge (SolidWorks draft / linear form analogue).
 * `ltx` is the top-face X length (0 < ltx ≤ dx) producing a tapered prism.
 */
export async function occtMakeWedgeSolidOp(
  runOwned: StudioOcctOwnedOperationRunner,
  dx: number,
  dy: number,
  dz: number,
  ltx: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    let shape: unknown = null;
    for (const key of ["BRepPrimAPI_MakeWedge_1", "BRepPrimAPI_MakeWedge_2", "BRepPrimAPI_MakeWedge"]) {
      if (!isCallable(oc[key])) continue;
      try {
        const builder = owner.own(new oc[key](dx, dy, dz, ltx));
        shape = owner.own(builder.Shape());
        break;
      } catch {
        // next overload
      }
    }
    if (!shape) {
      return { ok: false, code: "no-wedge-ctor", detail: "MakeWedge overloads failed" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.2);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "wedge produced no triangles" };
    }
    // Trapezoidal prism volume: average of base/top lengths along X * dy * dz.
    const volumeApprox = ((dx + Math.max(0, Math.min(dx, ltx))) / 2) * dy * dz;
    return packResult(
      "BRepPrimAPI_MakeWedge",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      volumeApprox,
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/**
 * Mirror a box solid across the Y axis (gp_Trsf SetMirror + BRepBuilderAPI_Transform).
 * SolidWorks-style mirror feature analogue for assembly layout.
 */
export async function occtMirrorBoxOp(
  runOwned: StudioOcctOwnedOperationRunner,
  dx: number,
  dy: number,
  dz: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const boxBuilder = owner.own(new oc.BRepPrimAPI_MakeBox_1(dx, dy, dz));
    const box = owner.own(boxBuilder.Shape());
    const origin = owner.own(new oc.gp_Pnt_3(0, 0, 0));
    const yDir = owner.own(new oc.gp_Dir_4(0, 1, 0));
    const ax1 = owner.own(new oc.gp_Ax1_2(origin, yDir));
    const trsf = owner.own(new oc.gp_Trsf_1());
    if (isCallable(trsf.SetMirror_2)) trsf.SetMirror_2(ax1);
    else if (isCallable(trsf.SetMirror)) trsf.SetMirror(ax1);
    else {
      return { ok: false, code: "no-mirror", detail: "gp_Trsf.SetMirror unavailable" };
    }
    let shape: unknown = null;
    for (const key of [
      "BRepBuilderAPI_Transform_2",
      "BRepBuilderAPI_Transform_1",
      "BRepBuilderAPI_Transform",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const xf = owner.own(new oc[key](box, trsf, true));
        if (isCallable(xf.Build)) xf.Build();
        shape = owner.own(xf.Shape());
        break;
      } catch {
        // next
      }
    }
    if (!shape) {
      return { ok: false, code: "transform-failed", detail: "BRepBuilderAPI_Transform failed" };
    }
    // A mirror feature returns the transformed body. Fusing it back into the
    // source box is a separate boolean feature and is unsafe here: when the
    // two bodies only touch along an edge the fuse can be non-manifold even
    // though both inputs are valid solids.
    const tess = tessellateStudioOcctShape(oc, shape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "mirror produced no triangles" };
    }
    return packResult(
      "BRepBuilderAPI_Transform(mirror)",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(dx, dy, dz),
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/** Cone solid — BRepPrimAPI_MakeCone. */
export async function occtMakeConeSolidOp(
  runOwned: StudioOcctOwnedOperationRunner,
  radius1: number,
  radius2: number,
  height: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    let shape: unknown = null;
    for (const key of ["BRepPrimAPI_MakeCone_1", "BRepPrimAPI_MakeCone_2", "BRepPrimAPI_MakeCone"]) {
      if (!isCallable(oc[key])) continue;
      try {
        const builder = owner.own(new oc[key](radius1, radius2, height));
        shape = owner.own(builder.Shape());
        break;
      } catch {
        // next
      }
    }
    if (!shape) {
      return { ok: false, code: "no-cone-ctor", detail: "MakeCone overloads failed" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.2);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "cone produced no triangles" };
    }
    return packResult(
      "BRepPrimAPI_MakeCone",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      (Math.PI * height / 3) * (radius1 * radius1 + radius1 * radius2 + radius2 * radius2),
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/**
 * Real revolve (SolidWorks Revolve): rectangular profile revolved about Z axis
 * via BRepPrimAPI_MakeRevol — not a cylinder rename.
 */
export async function occtRevolveCylinderLikeOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  radius: number,
  height: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned(async (runtime, owner) => {
    const oc = runtime.module;
    const r0 = Math.max(0.05, radius * 0.4);
    const r1 = Math.max(r0 + 0.05, radius);
    // Profile in XZ plane, offset from Z axis
    const face = helpers.makeRectFace(oc, owner, [
      [r0, 0, 0],
      [r1, 0, 0],
      [r1, 0, height],
      [r0, 0, height],
    ]);
    if (!face) {
      const cyl = await occtMakeCylinderSolidOp(runOwned, radius, height);
      if (!cyl.ok) return cyl;
      return { ...cyl, operation: "BRepPrimAPI_MakeCylinder(revolve-face-unavailable)" };
    }
    const origin = owner.own(new oc.gp_Pnt_3(0, 0, 0));
    const dir = owner.own(new oc.gp_Dir_4(0, 0, 1));
    const ax = owner.own(new oc.gp_Ax1_2(origin, dir));
    let shape: unknown = null;
    for (const key of ["BRepPrimAPI_MakeRevol_1", "BRepPrimAPI_MakeRevol_2", "BRepPrimAPI_MakeRevol"]) {
      if (!isCallable(oc[key])) continue;
      try {
        const builder = owner.own(new oc[key](face, ax, Math.PI * 2, true));
        shape = owner.own(builder.Shape());
        break;
      } catch {
        try {
          const builder = owner.own(new oc[key](face, ax));
          shape = owner.own(builder.Shape());
          break;
        } catch {
          // next
        }
      }
    }
    if (!shape) {
      const cyl = await occtMakeCylinderSolidOp(runOwned, radius, height);
      if (!cyl.ok) return cyl;
      return { ...cyl, operation: "BRepPrimAPI_MakeCylinder(revolve-ctor-unavailable)" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "revolve produced no triangles" };
    }
    return packResult(
      "BRepPrimAPI_MakeRevol",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      Math.PI * (r1 * r1 - r0 * r0) * height,
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/** Boolean common (intersection) — SolidWorks Combine ∩. */
export async function occtBooleanCommonBoxesOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  a: StudioOcctBoxSpec,
  b: StudioOcctPositionedBoxSpec,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const shapeA = helpers.makeBoxShape(oc, owner, a.dx, a.dy, a.dz);
    const shapeB = helpers.makePositionedBoxShape(oc, owner, b);
    const common = helpers.runBinaryShapeOperation(
      oc,
      owner,
      [
        "BRepAlgoAPI_Common_3",
        "BRepAlgoAPI_Common_1",
        "BRepAlgoAPI_Common_2",
        "BRepAlgoAPI_Common",
      ],
      shapeA,
      shapeB,
    );
    if (!common) {
      return { ok: false, code: "common-failed", detail: "BRepAlgoAPI_Common overloads failed" };
    }
    const tess = tessellateStudioOcctShape(oc, common, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "common produced no triangles" };
    }
    return packResult(
      "BRepAlgoAPI_Common",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      Math.min(approxVolumeBox(a.dx, a.dy, a.dz), approxVolumeBox(b.dx, b.dy, b.dz)),
      runtime.loadPath,
      oc,
      common,
    );
  });
}

/** Fuse two boxes (boolean union) — assembly solid. */
export async function occtBooleanFuseBoxesOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  a: StudioOcctBoxSpec,
  b: StudioOcctPositionedBoxSpec,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const shapeA = helpers.makeBoxShape(oc, owner, a.dx, a.dy, a.dz);
    const shapeB = helpers.makePositionedBoxShape(oc, owner, b);
    const fused = helpers.runBinaryShapeOperation(
      oc,
      owner,
      ["BRepAlgoAPI_Fuse_3", "BRepAlgoAPI_Fuse_1", "BRepAlgoAPI_Fuse_2", "BRepAlgoAPI_Fuse"],
      shapeA,
      shapeB,
    );
    if (!fused) {
      return { ok: false, code: "fuse-failed", detail: "BRepAlgoAPI_Fuse overloads failed" };
    }
    const tess = tessellateStudioOcctShape(oc, fused, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "fuse produced no triangles" };
    }
    return packResult(
      "BRepAlgoAPI_Fuse",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(a.dx, a.dy, a.dz) + approxVolumeBox(b.dx, b.dy, b.dz) * 0.5,
      runtime.loadPath,
      oc,
      fused,
    );
  });
}
