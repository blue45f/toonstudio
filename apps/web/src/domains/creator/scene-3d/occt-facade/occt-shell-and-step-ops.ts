import {
  isCallable,
  type StudioOcctFail,
  type StudioOcctOwnedOperationRunner,
  type StudioOcctRuntime,
  type StudioOcctSolidResult,
  type StudioOcctStepIoResult,
} from "./occt-contracts";
import {
  approxVolumeBox,
  packResult,
  soupToMesh,
  tessellateStudioOcctShape,
} from "./occt-tessellation-and-mass";

/**
 * Shell/thicken: remove one face of a box and offset the shell (SolidWorks shell).
 * Uses BRepOffsetAPI_MakeThickSolid.MakeThickSolidByJoin (9-arg Embind).
 */
export async function occtMakeThickShellBoxOp(
  loadRuntime: () => Promise<StudioOcctRuntime>,
  dx: number,
  dy: number,
  dz: number,
  thickness: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  // ThickSolid Embind handles corrupt the WASM table when .delete() is called.
  // The product client therefore runs this whole call in a fresh one-shot Worker
  // realm and terminates that realm after the response. Direct Node calls are
  // certification-only and rely on the test-process boundary.
  try {
    const runtime = await loadRuntime();
    const oc = runtime.module;
    const boxBuilder = new oc.BRepPrimAPI_MakeBox_1(dx, dy, dz);
    const box = boxBuilder.Shape();
    const faces: unknown[] = [];
    const exp = new oc.TopExp_Explorer_2(
      box,
      oc.TopAbs_ShapeEnum.TopAbs_FACE,
      oc.TopAbs_ShapeEnum.TopAbs_SHAPE,
    );
    while (exp.More()) {
      faces.push(oc.TopoDS.Face_1(exp.Current()));
      exp.Next();
    }
    if (faces.length < 1) {
      return { ok: false, code: "no-faces", detail: "box has no faces to open" };
    }
    const list = new oc.TopTools_ListOfShape_1();
    if (isCallable(list.Append_1)) list.Append_1(faces[0]);
    else if (isCallable(list.Append)) list.Append(faces[0]);
    else {
      return { ok: false, code: "no-list-append", detail: "TopTools_ListOfShape.Append missing" };
    }
    const thick = new oc.BRepOffsetAPI_MakeThickSolid_1();
    if (!isCallable(thick.MakeThickSolidByJoin)) {
      return { ok: false, code: "no-thick-join", detail: "MakeThickSolidByJoin missing" };
    }
    const joinType =
      oc.GeomAbs_JoinType?.GeomAbs_Arc
      ?? oc.GeomAbs_Arc
      ?? 0;
    try {
      thick.MakeThickSolidByJoin(
        box,
        list,
        thickness,
        1e-3,
        false,
        false,
        joinType,
        false,
        false,
      );
    } catch (error) {
      return {
        ok: false,
        code: "thick-join-failed",
        detail: error instanceof Error ? error.message : String(error),
      };
    }
    if (isCallable(thick.Build)) thick.Build();
    const shape = thick.Shape();
    const tess = tessellateStudioOcctShape(oc, shape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "thick shell produced no triangles" };
    }
    return packResult(
      "BRepOffsetAPI_MakeThickSolid",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      Math.max(0, approxVolumeBox(dx, dy, dz) - approxVolumeBox(
        Math.max(0.01, dx - 2 * Math.abs(thickness)),
        Math.max(0.01, dy - 2 * Math.abs(thickness)),
        Math.max(0.01, dz - 2 * Math.abs(thickness)),
      )),
      runtime.loadPath,
      oc,
      shape,
    );
  } catch (error) {
    return {
      ok: false,
      code: "occt-unavailable",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * STEP AP214 write + read round-trip for a box solid (industrial CAD interchange).
 * Uses OpenCascade WASM FS (`Write`/`ReadFile`) and returns the STEP text + remeshed body.
 *
 * NOTE: Do not call Embind `.delete()` on STEP writer/reader — opencascade.js corrupts
 * the WASM function table when those controllers are disposed. The browser product
 * path bounds those handles inside a one-shot Worker realm.
 */
export async function occtStepRoundTripBoxOp(
  loadRuntime: () => Promise<StudioOcctRuntime>,
  dx: number,
  dy: number,
  dz: number,
): Promise<StudioOcctStepIoResult | StudioOcctFail> {
  try {
    const runtime = await loadRuntime();
    const oc = runtime.module;
    if (!oc.FS?.readFile) {
      return { ok: false, code: "no-fs", detail: "OCCT WASM FS unavailable for STEP I/O" };
    }
    // No Embind .delete() on STEP handles (corrupts wasmTable). The caller owns
    // terminating the one-shot realm. Still unchain .Shape().
    const boxBuilder = new oc.BRepPrimAPI_MakeBox_1(dx, dy, dz);
    const box = boxBuilder.Shape();
    const writer = new oc.STEPControl_Writer_1();
    writer.Transfer(box, 0, true);
    const fileName = "qq.stp";
    writer.Write(fileName);
    let stepText = "";
    try {
      stepText = oc.FS.readFile(fileName, { encoding: "utf8" }) as unknown as string;
    } catch (error) {
      return {
        ok: false,
        code: "step-read-fs-failed",
        detail: error instanceof Error ? error.message : String(error),
      };
    }
    if (!stepText.includes("ISO-10303-21")) {
      return {
        ok: false,
        code: "step-invalid",
        detail: "written STEP missing ISO-10303-21 header",
      };
    }
    const reader = new oc.STEPControl_Reader_1();
    reader.ReadFile(fileName);
    if (isCallable(reader.TransferRoots)) reader.TransferRoots();
    else if (isCallable(reader.TransferRoot)) reader.TransferRoot();
    const shape = isCallable(reader.OneShape) ? reader.OneShape() : reader.Shape(1);
    if (!shape) {
      return { ok: false, code: "step-empty-shape", detail: "STEP reader returned no shape" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.2);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "STEP import produced no triangles" };
    }
    const mesh = soupToMesh(tess.positions, tess.indices);
    const packed = packResult(
      "STEPControl_Writer+Reader",
      mesh,
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(dx, dy, dz),
      runtime.loadPath,
      oc,
      shape,
    );
    if (!packed.ok) return packed;
    return {
      ok: true,
      bodyKind: "solid",
      backend: "opencascade-wasm",
      operation: "STEPControl_Writer+Reader",
      stepBytes: stepText.length,
      stepText,
      mesh,
      triangleCount: tess.triangleCount,
      faceCount: tess.faceCount,
      vertexCount: packed.vertexCount,
      volumeApprox: packed.volumeApprox,
      topology: packed.topology,
      massProperties: packed.massProperties,
      loadPath: runtime.loadPath,
    };
  } catch (error) {
    return {
      ok: false,
      code: "occt-unavailable",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Offset / shell expansion of a box solid via BRepOffsetAPI_MakeOffsetShape.PerformByJoin
 * (8-arg Embind). SolidWorks Offset Surface / thicken-outward analogue.
 */
export async function occtOffsetShapeBoxOp(
  runOwned: StudioOcctOwnedOperationRunner,
  dx: number,
  dy: number,
  dz: number,
  offset: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const boxBuilder = owner.own(new oc.BRepPrimAPI_MakeBox_1(dx, dy, dz));
    const box = owner.own(boxBuilder.Shape());
    let shape: unknown = null;
    for (const key of [
      "BRepOffsetAPI_MakeOffsetShape_1",
      "BRepOffsetAPI_MakeOffsetShape_2",
      "BRepOffsetAPI_MakeOffsetShape",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const offsetter = owner.own(new oc[key]());
        if (!isCallable(offsetter.PerformByJoin)) {
          continue;
        }
        const joinType =
          oc.GeomAbs_JoinType?.GeomAbs_Arc
          ?? oc.GeomAbs_Arc
          ?? 0;
        const mode =
          oc.BRepOffset_Mode?.BRepOffset_Skin
          ?? oc.BRepOffset_Skin
          ?? 0;
        // OCCT Embind: PerformByJoin(S, Offset, Tol, Mode, Intersection, SelfInter, Join, RemoveIntEdges)
        offsetter.PerformByJoin(
          box,
          offset,
          1e-3,
          mode,
          false,
          false,
          joinType,
          false,
        );
        if (isCallable(offsetter.Build)) offsetter.Build();
        shape = owner.own(offsetter.Shape());
        break;
      } catch {
        // next ctor
      }
    }
    if (!shape) {
      return {
        ok: false,
        code: "no-offset-shape",
        detail: "MakeOffsetShape.PerformByJoin failed",
      };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.15);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "offset shape produced no triangles" };
    }
    const ox = dx + 2 * Math.abs(offset);
    const oy = dy + 2 * Math.abs(offset);
    const oz = dz + 2 * Math.abs(offset);
    return packResult(
      "BRepOffsetAPI_MakeOffsetShape",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      approxVolumeBox(ox, oy, oz),
      runtime.loadPath,
      oc,
      shape,
    );
  });
}

/**
 * 2D fillet on a rectangular face then prism extrude (SolidWorks sketch fillet + extrude).
 * Uses BRepFilletAPI_MakeFillet2d + BRepPrimAPI_MakePrism.
 *
 * NOTE: Fillet2d Embind handles corrupt when .delete() runs on intermediate TopoDS
 * casts during owner.dispose. The product client runs the operation in a one-shot
 * Worker realm, then terminates it. Still unchain .Shape() (AC4).
 */
export async function occtFillet2dExtrudeSolidOp(
  loadRuntime: () => Promise<StudioOcctRuntime>,
  width: number,
  height: number,
  depth: number,
  filletRadius: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  try {
    const runtime = await loadRuntime();
    const oc = runtime.module;
    const p1 = new oc.gp_Pnt_3(0, 0, 0);
    const p2 = new oc.gp_Pnt_3(width, 0, 0);
    const p3 = new oc.gp_Pnt_3(width, height, 0);
    const p4 = new oc.gp_Pnt_3(0, height, 0);
    const poly = new oc.BRepBuilderAPI_MakePolygon_4(p1, p2, p3, p4, true);
    const wire = poly.Wire();
    const faceMaker = new oc.BRepBuilderAPI_MakeFace_15(wire, true);
    const face = isCallable(faceMaker.Face) ? faceMaker.Face() : faceMaker.Shape();

    if (!isCallable(oc.BRepFilletAPI_MakeFillet2d_2)) {
      return { ok: false, code: "no-fillet2d", detail: "MakeFillet2d_2 unavailable" };
    }
    const fil = new oc.BRepFilletAPI_MakeFillet2d_2(face);
    const exp = new oc.TopExp_Explorer_2(
      face,
      oc.TopAbs_ShapeEnum.TopAbs_VERTEX,
      oc.TopAbs_ShapeEnum.TopAbs_SHAPE,
    );
    // Rectangle wire exposes each corner twice under TopExp; fillet only 4 unique corners.
    let added = 0;
    while (exp.More() && added < 4) {
      try {
        const vertex = oc.TopoDS.Vertex_1(exp.Current());
        if (isCallable(fil.AddFillet)) fil.AddFillet(vertex, filletRadius);
        else if (isCallable(fil.AddFillet_1)) fil.AddFillet_1(vertex, filletRadius);
        else break;
        added += 1;
      } catch {
        // skip vertex
      }
      exp.Next();
    }
    if (added < 1) {
      return { ok: false, code: "no-fillet2d", detail: "MakeFillet2d AddFillet failed" };
    }
    if (isCallable(fil.Build)) fil.Build();
    const filleted = fil.Shape();

    let shape: unknown = null;
    const vec = new oc.gp_Vec_4(0, 0, depth);
    if (!isCallable(oc.BRepPrimAPI_MakePrism_1)) {
      return { ok: false, code: "no-prism", detail: "MakePrism_1 unavailable" };
    }
    try {
      const mk = new oc.BRepPrimAPI_MakePrism_1(filleted, vec, false, true);
      shape = mk.Shape();
    } catch {
      try {
        const mk = new oc.BRepPrimAPI_MakePrism_1(filleted, vec);
        shape = mk.Shape();
      } catch (error) {
        return {
          ok: false,
          code: "no-prism",
          detail: error instanceof Error ? error.message : String(error),
        };
      }
    }
    if (!shape) {
      return { ok: false, code: "no-prism", detail: "fillet2d extrude prism failed" };
    }
    const tess = tessellateStudioOcctShape(oc, shape, 0.12);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "fillet2d extrude produced no triangles" };
    }
    return packResult(
      "BRepFilletAPI_MakeFillet2d+Prism",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      Math.max(0.01, (width * height - 4 * (1 - Math.PI / 4) * filletRadius * filletRadius) * depth),
      runtime.loadPath,
      oc,
      shape,
    );
  } catch (error) {
    return {
      ok: false,
      code: "occt-unavailable",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Planar section of a box solid (BRepAlgoAPI_Section + face from closed wire).
 * SolidWorks section view analogue — returns the section face mesh.
 */
export async function occtSectionBoxByPlaneOp(
  runOwned: StudioOcctOwnedOperationRunner,
  dx: number,
  dy: number,
  dz: number,
  planeZ?: number,
): Promise<StudioOcctSolidResult | StudioOcctFail> {
  return runOwned((runtime, owner) => {
    const oc = runtime.module;
    const boxBuilder = owner.own(new oc.BRepPrimAPI_MakeBox_1(dx, dy, dz));
    const box = owner.own(boxBuilder.Shape());
    const z = planeZ ?? dz / 2;
    const origin = owner.own(new oc.gp_Pnt_3(dx / 2, dy / 2, z));
    const normal = owner.own(new oc.gp_Dir_4(0, 0, 1));
    const pln = owner.own(new oc.gp_Pln_3(origin, normal));

    let secShape: unknown = null;
    for (const key of [
      "BRepAlgoAPI_Section_5",
      "BRepAlgoAPI_Section_6",
      "BRepAlgoAPI_Section_1",
      "BRepAlgoAPI_Section",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const sec = owner.own(new oc[key](box, pln, false));
        if (isCallable(sec.Build)) sec.Build();
        secShape = owner.own(sec.Shape());
        break;
      } catch {
        try {
          const sec = owner.own(new oc[key](box, pln));
          if (isCallable(sec.Build)) sec.Build();
          secShape = owner.own(sec.Shape());
          break;
        } catch {
          // next
        }
      }
    }
    if (!secShape) {
      return { ok: false, code: "no-section", detail: "BRepAlgoAPI_Section failed" };
    }

    const wireMaker = owner.own(new oc.BRepBuilderAPI_MakeWire_1());
    const exp = owner.own(new oc.TopExp_Explorer_2(
      secShape,
      oc.TopAbs_ShapeEnum.TopAbs_EDGE,
      oc.TopAbs_ShapeEnum.TopAbs_SHAPE,
    ));
    let edgeCount = 0;
    while (exp.More()) {
      const current = owner.own(exp.Current());
      const edge = owner.own(oc.TopoDS.Edge_1(current));
      try {
        if (isCallable(wireMaker.Add_1)) wireMaker.Add_1(edge);
        else if (isCallable(wireMaker.Add)) wireMaker.Add(edge);
        edgeCount += 1;
      } catch {
        // skip non-connectable edge
      }
      exp.Next();
    }
    if (edgeCount < 1) {
      return { ok: false, code: "no-section-edges", detail: "section produced no edges" };
    }
    let sectionWire: unknown;
    try {
      sectionWire = owner.own(wireMaker.Wire());
    } catch (error) {
      return {
        ok: false,
        code: "section-wire-failed",
        detail: error instanceof Error ? error.message : String(error),
      };
    }

    let faceShape: unknown = null;
    for (const key of [
      "BRepBuilderAPI_MakeFace_15",
      "BRepBuilderAPI_MakeFace_16",
      "BRepBuilderAPI_MakeFace",
    ]) {
      if (!isCallable(oc[key])) continue;
      try {
        const fm = owner.own(new oc[key](sectionWire, true));
        faceShape = owner.own(isCallable(fm.Face) ? fm.Face() : fm.Shape());
        break;
      } catch {
        // next
      }
    }
    if (!faceShape) {
      return { ok: false, code: "section-face-failed", detail: "could not build face from section wire" };
    }
    const tess = tessellateStudioOcctShape(oc, faceShape, 0.2);
    if (tess.triangleCount < 1) {
      return { ok: false, code: "empty-tessellation", detail: "section face produced no triangles" };
    }
    return packResult(
      "BRepAlgoAPI_Section",
      soupToMesh(tess.positions, tess.indices),
      tess.faceCount,
      tess.triangleCount,
      0,
      runtime.loadPath,
      oc,
      faceShape,
      "surface",
    );
  });
}
