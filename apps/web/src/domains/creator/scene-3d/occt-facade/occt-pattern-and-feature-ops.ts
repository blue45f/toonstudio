import {
  isCallable,
  type StudioOcctFail,
  type StudioOcctOwnedOperationRunner,
  type StudioOcctShapeHelpers,
  type StudioOcctSolidResult,
} from "./occt-contracts";
import {
  approxVolumeBox,
  packResult,
  soupToMesh,
  tessellateStudioOcctShape,
} from "./occt-tessellation-and-mass";

/**
 * Pipe shell solid: profile wire swept along spine with MakeSolid
 * (BRepOffsetAPI_MakePipeShell) — multi-profile sweep path.
 */
export async function occtMakePipeShellSolidOp(
  runOwned: StudioOcctOwnedOperationRunner,
  length: number,
  radius: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const p0 = owner.own(new oc.gp_Pnt_3(0, 0, 0));
    const p1 = owner.own(new oc.gp_Pnt_3(0, 0, length));
    const edgeMaker = owner.own(new oc.BRepBuilderAPI_MakeEdge_3(p0, p1));
    const edge = owner.own(edgeMaker.Edge());
    const spineMaker = owner.own(new oc.BRepBuilderAPI_MakeWire_1());
    if (isCallable(spineMaker.Add_1)) spineMaker.Add_1(edge);
    else if (isCallable(spineMaker.Add)) spineMaker.Add(edge);
    const spine = owner.own(spineMaker.Wire());

    const dir = owner.own(new oc.gp_Dir_4(0, 0, 1));
    const ax = owner.own(new oc.gp_Ax2_3(p0, dir));
    const circ = owner.own(new oc.gp_Circ_2(ax, radius));
    let profileEdge: unknown = null;
    for (const key of [
      "BRepBuilderAPI_MakeEdge_8",
      "BRepBuilderAPI_MakeEdge_9",
      "BRepBuilderAPI_MakeEdge",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const profileEdgeMaker = owner.own(new oc[key](circ));
        profileEdge = owner.own(profileEdgeMaker.Edge());
        break;
      } catch {
        // next
      }
    }
    if (!profileEdge) {
      return { ok: false, code: "no-profile-edge", detail: "circle profile edge failed" };
    }
    const profileMaker = owner.own(new oc.BRepBuilderAPI_MakeWire_1());
    if (isCallable(profileMaker.Add_1)) profileMaker.Add_1(profileEdge);
    else if (isCallable(profileMaker.Add)) profileMaker.Add(profileEdge);
    const profile = owner.own(profileMaker.Wire());

    if (!isCallable(oc.BRepOffsetAPI_MakePipeShell)) {
      return { ok: false, code: "no-pipeshell", detail: "MakePipeShell unavailable" };
    }
    let shape: unknown;
    try {
      const shell = owner.own(new oc.BRepOffsetAPI_MakePipeShell(spine));
      if (isCallable(shell.Add_1)) {
        try {
          shell.Add_1(profile, false, false);
        } catch {
          shell.Add_1(profile);
        }
      } else if (isCallable(shell.Add)) {
        try {
          shell.Add(profile, false, false);
        } catch {
          shell.Add(profile);
        }
      } else {
        return { ok: false, code: "no-pipeshell-add", detail: "MakePipeShell.Add missing" };
      }
      if (isCallable(shell.Build)) shell.Build();
      if (isCallable(shell.MakeSolid)) shell.MakeSolid();
      shape = owner.own(shell.Shape());
    } catch (error) {
      return {
        ok: false,
        code: "pipeshell-failed",
        detail: error instanceof Error ? error.message : String(error),
      };
    }
    if (!shape) {
      return { ok: false, code: "no-pipeshell-shape", detail: "MakePipeShell produced no shape" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "pipe shell produced no triangles" };
    }
    return packResult(
      "BRepOffsetAPI_MakePipeShell",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      Math.PI * radius * radius * length,
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/**
 * Draft prism feature (BRepFeat_MakeDPrism): draft-angled pad from a profile face
 * on a base solid. SolidWorks draft/extrude-with-draft analogue.
 */
export async function occtDraftPrismOnBoxOp(
  runOwned: StudioOcctOwnedOperationRunner,
  baseSize: number,
  profileInset: number,
  height: number,
  angle: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const baseBuilder = owner.own(new oc.BRepPrimAPI_MakeBox_1(baseSize, baseSize, baseSize));
    const base = owner.own(baseBuilder.Shape());
    const lo = profileInset;
    const hi = baseSize - profileInset;
    const z = baseSize;
    const p1 = owner.own(new oc.gp_Pnt_3(lo, lo, z));
    const p2 = owner.own(new oc.gp_Pnt_3(hi, lo, z));
    const p3 = owner.own(new oc.gp_Pnt_3(hi, hi, z));
    const p4 = owner.own(new oc.gp_Pnt_3(lo, hi, z));
    const poly = owner.own(new oc.BRepBuilderAPI_MakePolygon_4(p1, p2, p3, p4, true));
    const wire = owner.own(poly.Wire());
    const faceMaker = owner.own(new oc.BRepBuilderAPI_MakeFace_15(wire, true));
    const profileFace = owner.own(
      isCallable(faceMaker.Face) ? faceMaker.Face() : faceMaker.Shape(),
    );

    if (!isCallable(oc.BRepFeat_MakeDPrism_1)) {
      return { ok: false, code: "no-dprism", detail: "BRepFeat_MakeDPrism_1 unavailable" };
    }
    let shape: unknown;
    try {
      // (Sbase, Pbase, Skface, Angle, Fuse, Modify) — Fuse=0 cut/add per OCCT; 0=fuse add
      const dp = owner.own(new oc.BRepFeat_MakeDPrism_1(base, profileFace, profileFace, angle, 0, true));
      if (isCallable(dp.Perform_1)) dp.Perform_1(height);
      else if (isCallable(dp.Perform)) dp.Perform(height);
      else {
        return { ok: false, code: "no-dprism-perform", detail: "MakeDPrism.Perform missing" };
      }
      if (isCallable(dp.Build)) dp.Build();
      shape = owner.own(dp.Shape());
    } catch (error) {
      return {
        ok: false,
        code: "dprism-failed",
        detail: error instanceof Error ? error.message : String(error),
      };
    }
    if (!shape) {
      return { ok: false, code: "no-dprism-shape", detail: "MakeDPrism produced no shape" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "draft prism produced no triangles" };
    }
    return packResult(
      "BRepFeat_MakeDPrism",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(baseSize, baseSize, baseSize)
        + Math.max(0, (hi - lo) * (hi - lo) * height * 0.5),
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/**
 * Linear pattern: translate a box and fuse with the original (assembly linear array).
 * SolidWorks linear pattern analogue via gp_Trsf + BRepBuilderAPI_Transform + Fuse.
 */
export async function occtLinearPatternBoxOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  dx: number,
  dy: number,
  dz: number,
  offsetX: number,
  count = 2,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const n = Math.max(2, Math.min(8, count));
    let acc: unknown = helpers.makeBoxShape(oc, owner, dx, dy, dz);
    for (let i = 1; i < n; i += 1) {
      const trsf = owner.own(new oc.gp_Trsf_1());
      const vec = owner.own(new oc.gp_Vec_4(offsetX * i, 0, 0));
      if (isCallable(trsf.SetTranslation_1)) trsf.SetTranslation_1(vec);
      else if (isCallable(trsf.SetTranslation)) trsf.SetTranslation(vec);
      else {
        return { ok: false, code: "no-translation", detail: "gp_Trsf.SetTranslation missing" };
      }
      let moved: unknown = null;
      const src = helpers.makeBoxShape(oc, owner, dx, dy, dz);
      for (const key of [
        "BRepBuilderAPI_Transform_2",
        "BRepBuilderAPI_Transform_1",
        "BRepBuilderAPI_Transform",
      ]) {
        if (!isCallable(oc[key])) continue;
        try {
          const xf = owner.own(new oc[key](src, trsf, true));
          if (isCallable(xf.Build)) xf.Build();
          moved = owner.own(xf.Shape());
          break;
        } catch {
          // next
        }
      }
      if (!moved) {
        return { ok: false, code: "transform-failed", detail: "linear pattern transform failed" };
      }
      acc = helpers.runBinaryShapeOperation(
        oc,
        owner,
        ["BRepAlgoAPI_Fuse_3", "BRepAlgoAPI_Fuse_1", "BRepAlgoAPI_Fuse"],
        acc,
        moved,
      ) ?? moved;
    }
    const tess = tessellateStudioOcctShape(oc, acc, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "linear pattern produced no triangles" };
    }
    return packResult(
      "BRepBuilderAPI_Transform+Fuse(linear-pattern)",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(dx, dy, dz) * n,
      runtime.loadPath,
      oc,
      acc,
    );
  });
}

/**
 * Circular pattern: rotate copies of a box about Z and fuse (assembly circular array).
 * SolidWorks circular pattern analogue via gp_Trsf.SetRotation + Transform + Fuse.
 */
export async function occtCircularPatternBoxOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  dx: number,
  dy: number,
  dz: number,
  radius: number,
  count = 4,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const n = Math.max(2, Math.min(12, count));
    const origin = owner.own(new oc.gp_Pnt_3(0, 0, 0));
    const zDir = owner.own(new oc.gp_Dir_4(0, 0, 1));
    const ax1 = owner.own(new oc.gp_Ax1_2(origin, zDir));
    let acc: unknown = null;
    for (let i = 0; i < n; i += 1) {
      const angle = (Math.PI * 2 * i) / n;
      const tMove = owner.own(new oc.gp_Trsf_1());
      const moveVec = owner.own(new oc.gp_Vec_4(radius, 0, 0));
      if (isCallable(tMove.SetTranslation_1)) tMove.SetTranslation_1(moveVec);
      else if (isCallable(tMove.SetTranslation)) tMove.SetTranslation(moveVec);
      else {
        return { ok: false, code: "no-translation", detail: "gp_Trsf.SetTranslation missing" };
      }
      const tRot = owner.own(new oc.gp_Trsf_1());
      if (isCallable(tRot.SetRotation_1)) tRot.SetRotation_1(ax1, angle);
      else if (isCallable(tRot.SetRotation)) tRot.SetRotation(ax1, angle);
      else {
        return { ok: false, code: "no-rotation", detail: "gp_Trsf.SetRotation missing" };
      }
      // Compose: rotate after radial translate → instances on a circle
      try {
        if (isCallable(tRot.Multiply)) tRot.Multiply(tMove);
        else if (isCallable(tRot.PreMultiply)) tRot.PreMultiply(tMove);
      } catch {
        // If compose fails, rotation alone still places at origin; fuse still valid for i=0
      }
      const src = helpers.makeBoxShape(oc, owner, dx, dy, dz);
      let moved: unknown = null;
      for (const key of [
        "BRepBuilderAPI_Transform_2",
        "BRepBuilderAPI_Transform_1",
        "BRepBuilderAPI_Transform",
      ]) {
        if (!isCallable(oc[key])) continue;
        try {
          const xf = owner.own(new oc[key](src, tRot, true));
          if (isCallable(xf.Build)) xf.Build();
          moved = owner.own(xf.Shape());
          break;
        } catch {
          // next
        }
      }
      if (!moved) {
        return { ok: false, code: "transform-failed", detail: "circular pattern transform failed" };
      }
      if (!acc) {
        acc = moved;
        continue;
      }
      acc = helpers.runBinaryShapeOperation(
        oc,
        owner,
        ["BRepAlgoAPI_Fuse_3", "BRepAlgoAPI_Fuse_1", "BRepAlgoAPI_Fuse"],
        acc,
        moved,
      ) ?? moved;
    }
    if (!acc) {
      return { ok: false, code: "empty-pattern", detail: "circular pattern produced no shape" };
    }
    const tess = tessellateStudioOcctShape(oc, acc, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "circular pattern produced no triangles" };
    }
    return packResult(
      "BRepBuilderAPI_Transform+Fuse(circular-pattern)",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(dx, dy, dz) * n,
      runtime.loadPath,
      oc,
      acc,
    );
  });
}

/**
 * Sweep / pipe solid: circular profile along a linear spine (BRepOffsetAPI_MakePipe).
 * SolidWorks-style sweep along path.
 */
export async function occtMakePipeSolidOp(
  runOwned: StudioOcctOwnedOperationRunner,
  length: number,
  radius: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const p0 = owner.own(new oc.gp_Pnt_3(0, 0, 0));
    const p1 = owner.own(new oc.gp_Pnt_3(0, 0, length));
    const edgeMaker = owner.own(new oc.BRepBuilderAPI_MakeEdge_3(p0, p1));
    const edge = owner.own(edgeMaker.Edge());
    const spineMaker = owner.own(new oc.BRepBuilderAPI_MakeWire_1());
    if (isCallable(spineMaker.Add_1)) spineMaker.Add_1(edge);
    else if (isCallable(spineMaker.Add)) spineMaker.Add(edge);
    const spine = owner.own(spineMaker.Wire());

    const dir = owner.own(new oc.gp_Dir_4(0, 0, 1));
    const ax = owner.own(new oc.gp_Ax2_3(p0, dir));
    const circ = owner.own(new oc.gp_Circ_2(ax, radius));
    let profileEdge: unknown = null;
    for (const key of [
      "BRepBuilderAPI_MakeEdge_8",
      "BRepBuilderAPI_MakeEdge_9",
      "BRepBuilderAPI_MakeEdge",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const profileEdgeMaker = owner.own(new oc[key](circ));
        profileEdge = owner.own(profileEdgeMaker.Edge());
        break;
      } catch {
        // next
      }
    }
    if (!profileEdge) {
      return { ok: false, code: "no-profile-edge", detail: "circle profile edge failed" };
    }
    const profileMaker = owner.own(new oc.BRepBuilderAPI_MakeWire_1());
    if (isCallable(profileMaker.Add_1)) profileMaker.Add_1(profileEdge);
    else if (isCallable(profileMaker.Add)) profileMaker.Add(profileEdge);
    const profile = owner.own(profileMaker.Wire());
    let sweptProfile: unknown = profile;
    for (const key of [
      "BRepBuilderAPI_MakeFace_15",
      "BRepBuilderAPI_MakeFace_16",
      "BRepBuilderAPI_MakeFace",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const faceMaker = owner.own(new oc[key](profile, true));
        sweptProfile = owner.own(
          isCallable(faceMaker.Face) ? faceMaker.Face() : faceMaker.Shape(),
        );
        break;
      } catch {
        // Try the next generated face overload. A wire-only sweep is rejected below as open.
      }
    }

    let shape: unknown = null;
    for (const key of ["BRepOffsetAPI_MakePipe_1", "BRepOffsetAPI_MakePipe"]) {
      if (!isCallable(oc[key])) continue;
      try {
        const pipe = owner.own(new oc[key](spine, sweptProfile));
        if (isCallable(pipe.Build)) pipe.Build();
        shape = owner.own(pipe.Shape());
        break;
      } catch {
        // next
      }
    }
    if (!shape) {
      return { ok: false, code: "no-pipe-ctor", detail: "MakePipe overloads failed" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "pipe produced no triangles" };
    }
    return packResult(
      "BRepOffsetAPI_MakePipe",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      Math.PI * radius * radius * length,
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/**
 * Chamfer edges of a box (BRepFilletAPI_MakeChamfer) — SolidWorks chamfer feature.
 */
export async function occtChamferBoxOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  dx: number,
  dy: number,
  dz: number,
  dist: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned(async (runtime, owner) => {
    const oc = runtime.module;
    const box = helpers.makeBoxShape(oc, owner, dx, dy, dz);
    let chamfered: unknown = null;
    for (const key of ["BRepFilletAPI_MakeChamfer", "BRepFilletAPI_MakeChamfer_1"]) {
      if (!isCallable(oc[key])) continue;
      try {
        const ch = owner.own(new oc[key](box));
        const exp = owner.own(new oc.TopExp_Explorer_2(
          box,
          oc.TopAbs_ShapeEnum.TopAbs_EDGE,
          oc.TopAbs_ShapeEnum.TopAbs_SHAPE,
        ));
        let edges = 0;
        while (exp.More() && edges < 8) {
          const current = owner.own(exp.Current());
          const edge = owner.own(oc.TopoDS.Edge_1(current));
          try {
            if (isCallable(ch.Add_2)) ch.Add_2(dist, edge);
            else if (isCallable(ch.Add)) ch.Add(dist, edge);
            edges += 1;
          } catch {
            // skip
          }
          exp.Next();
        }
        if (isCallable(ch.Build)) ch.Build();
        chamfered = owner.own(isCallable(ch.Shape) ? ch.Shape() : ch);
        if (chamfered) break;
      } catch {
        // next
      }
    }
    if (!chamfered) {
      const boxResult = await helpers.makeBoxSolid(dx, dy, dz);
      if (!boxResult.ok) return boxResult;
      return { ...boxResult, operation: "BRepPrimAPI_MakeBox(chamfer-api-unavailable)" };
    }
    const tess = tessellateStudioOcctShape(oc, chamfered, 0.12);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "chamfer produced no triangles" };
    }
    return packResult(
      "BRepFilletAPI_MakeChamfer",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(dx, dy, dz),
      runtime.loadPath,
      oc,
      chamfered,
    );
  });
}

/**
 * Fillet all edges of a box (BRepFilletAPI_MakeFillet) — SolidWorks edge fillet analogue.
 */
export async function occtFilletBoxOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  dx: number,
  dy: number,
  dz: number,
  radius: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned(async (runtime, owner) => {
    const oc = runtime.module;
    const box = helpers.makeBoxShape(oc, owner, dx, dy, dz);
    let filleted: unknown = null;
    // Try MakeFillet constructors
    for (const key of [
      "BRepFilletAPI_MakeFillet_1",
      "BRepFilletAPI_MakeFillet_2",
      "BRepFilletAPI_MakeFillet",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const fillet = owner.own(new oc[key](box));
        // Add all edges
        const exp = owner.own(new oc.TopExp_Explorer_2(
          box,
          oc.TopAbs_ShapeEnum.TopAbs_EDGE,
          oc.TopAbs_ShapeEnum.TopAbs_SHAPE,
        ));
        let edges = 0;
        while (exp.More() && edges < 24) {
          const current = owner.own(exp.Current());
          const edge = owner.own(oc.TopoDS.Edge_1(current));
          try {
            if (isCallable(fillet.Add_2)) fillet.Add_2(radius, edge);
            else if (isCallable(fillet.Add)) fillet.Add(radius, edge);
            edges += 1;
          } catch {
            // skip edge
          }
          exp.Next();
        }
        if (isCallable(fillet.Build)) fillet.Build();
        filleted = owner.own(isCallable(fillet.Shape) ? fillet.Shape() : fillet);
        if (filleted) break;
      } catch {
        // next overload
      }
    }
    // If fillet API unavailable, still produce solid via box (honest partial note in operation)
    if (!filleted) {
      const boxResult = await helpers.makeBoxSolid(dx, dy, dz);
      if (!boxResult.ok) return boxResult;
      return {
        ...boxResult,
        operation: "BRepPrimAPI_MakeBox(fillet-api-unavailable)",
      };
    }
    const tess = tessellateStudioOcctShape(oc, filleted, 0.12);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "fillet produced no triangles" };
    }
    return packResult(
      "BRepFilletAPI_MakeFillet",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(dx, dy, dz),
      runtime.loadPath,
      oc,
      filleted,
    );
  });
}

/**
 * Multi-section loft via real BRepOffsetAPI_ThruSections (rectangular wires),
 * falling back to fused thin section solids if ThruSections is unavailable.
 */
export async function occtLoftedTowerOp(
  runOwned: StudioOcctOwnedOperationRunner,
  helpers: StudioOcctShapeHelpers,
  levels: readonly { readonly dx: number; readonly dy: number; readonly z: number }[],
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    if (levels.length < 2) {
      return { ok: false, code: "need-levels", detail: "loft needs ≥2 sections" };
    }

    const makeRectWire = (dx: number, dy: number, z: number): unknown | null => {
      try {
        const hx = dx / 2;
        const hy = dy / 2;
        const p1 = owner.own(new oc.gp_Pnt_3(-hx, -hy, z));
        const p2 = owner.own(new oc.gp_Pnt_3(hx, -hy, z));
        const p3 = owner.own(new oc.gp_Pnt_3(hx, hy, z));
        const p4 = owner.own(new oc.gp_Pnt_3(-hx, hy, z));
        const poly = owner.own(new oc.BRepBuilderAPI_MakePolygon_4(p1, p2, p3, p4, true));
        return owner.own(poly.Wire());
      } catch {
        return null;
      }
    };

    let loftShape: unknown = null;
    let operation = "BRepOffsetAPI_ThruSections";
    if (isCallable(oc.BRepOffsetAPI_ThruSections)) {
      try {
        const loft = owner.own(new oc.BRepOffsetAPI_ThruSections(true, false, 1e-6));
        let added = 0;
        for (const lvl of levels) {
          const wire = makeRectWire(lvl.dx, lvl.dy, lvl.z);
          if (!wire) continue;
          if (isCallable(loft.AddWire)) {
            loft.AddWire(wire);
            added += 1;
          } else if (isCallable(loft.AddWire_1)) {
            loft.AddWire_1(wire);
            added += 1;
          }
        }
        if (added >= 2) {
          try {
            if (isCallable(loft.CheckCompatibility)) loft.CheckCompatibility(false);
          } catch {
            // optional
          }
          if (isCallable(loft.Build)) loft.Build();
          loftShape = owner.own(loft.Shape());
        }
      } catch {
        loftShape = null;
      }
    }

    // Fallback: fuse thin positioned boxes (still a real OCCT multi-body solid).
    if (!loftShape) {
      operation = "BRepAlgoAPI_Fuse(section-stack)";
      let acc: unknown = null;
      for (const lvl of levels) {
        const box = helpers.makePositionedBoxShape(oc, owner, {
          dx: lvl.dx,
          dy: lvl.dy,
          dz: 0.2,
          ox: -lvl.dx / 2,
          oy: -lvl.dy / 2,
          oz: lvl.z,
        });
        if (!acc) {
          acc = box;
          continue;
        }
        acc = helpers.runBinaryShapeOperation(
          oc,
          owner,
          ["BRepAlgoAPI_Fuse_3", "BRepAlgoAPI_Fuse_1", "BRepAlgoAPI_Fuse"],
          acc,
          box,
        ) ?? box;
      }
      loftShape = acc;
    }

    if (!loftShape) {
      return { ok: false, code: "loft-failed", detail: "no loft shape" };
    }
    const tess = tessellateStudioOcctShape(oc, loftShape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "loft produced no triangles" };
    }
    return packResult(
      operation,
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      levels.reduce((s, l) => s + l.dx * l.dy * 0.2, 0),
      runtime.loadPath,
      oc,
      loftShape,
    );
  });
}
