import assert from "node:assert/strict";

function createPtrHelper(exportsObj, expectMemory64) {
  const u = (n) => (expectMemory64 ? BigInt(n) : n >>> 0);
  const nullPtr = expectMemory64 ? 0n : 0;
  const alloc = (bytes, align = 16) => {
    const ptr = exportsObj.wasm_alloc(u(bytes), u(align));
    if (expectMemory64) {
      assert.equal(typeof ptr, "bigint", "wasm64 wasm_alloc 반환값은 bigint 여야 합니다");
      assert.ok(ptr > 0n, "wasm64 wasm_alloc 할당 실패");
    } else {
      assert.equal(typeof ptr, "number", "wasm32 wasm_alloc 반환값은 number 여야 합니다");
      assert.ok((ptr >>> 0) > 0, "wasm32 wasm_alloc 할당 실패");
    }
    assert.equal(Number(ptr) % Math.max(16, align), 0, "wasm_alloc 정렬 계약 위반");
    return ptr;
  };
  const free = (ptr, bytes, align = 16) => {
    exportsObj.wasm_free(ptr, u(bytes), u(align));
  };
  return { u, nullPtr, alloc, free, off: (ptr) => Number(ptr) };
}

/**
 * `studio-wasm64-scene3d-kernels` 전 C-ABI 진입점 V8 라이브 스모크 검증.
 */
export function verifyScene3dKernelsSmoke(exportsObj, expectMemory64) {
  const h = createPtrHelper(exportsObj, expectMemory64);

  // 0. 슬랩 아레나 alloc / used / reset 확인
  exportsObj.wasm_reset_slab_arena();
  assert.equal(Number(exportsObj.wasm_slab_arena_used_bytes()), 0);
  const slabPtr = exportsObj.wasm_alloc_slab(512, 32);
  assert.ok(Number(slabPtr) > 0 && Number(slabPtr) % 32 === 0);
  assert.ok(Number(exportsObj.wasm_slab_arena_used_bytes()) >= 512);
  assert.ok(Number(exportsObj.wasm_reset_slab_arena()) >= 1);
  assert.equal(Number(exportsObj.wasm_slab_arena_used_bytes()), 0);

  // 1. SKP 동일 방향 삼각형 중복 제거 + 대칭 조형 + 법선 + 용접
  const posPtr = h.alloc(6 * 3 * 4), nrmPtr = h.alloc(6 * 3 * 4), uvPtr = h.alloc(6 * 2 * 4);
  const idxPtr = h.alloc(9 * 4), outIdxPtr = h.alloc(9 * 4), metaPtr = h.alloc(16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(posPtr), 18).set([
      0, 0, 0, 1, 0, 0, 0, 1, 0,
      -0, 0, -0, 1, -0, 0, 0, 1, -0,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(nrmPtr), 18).set([
      0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1, 0, 0, 1,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(uvPtr), 12).set([
      0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1,
    ]);
    new Uint32Array(exportsObj.memory.buffer, h.off(idxPtr), 9).set([0, 1, 2, 4, 5, 3, 0, 2, 1]);
    const kept = Number(exportsObj.wasm_scene3d_skp_dedup_oriented_triangles(
      posPtr, nrmPtr, uvPtr, 6, idxPtr, 9, 0, outIdxPtr, metaPtr,
    ));
    assert.equal(kept, 6, "중복 1개 제거 후 앞면+뒷면 6개 인덱스 유지");
    const meta = Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(metaPtr), 3));
    assert.deepEqual(meta, [6, 1, 0]);
  } finally {
    h.free(posPtr, 6 * 3 * 4); h.free(nrmPtr, 6 * 3 * 4); h.free(uvPtr, 6 * 2 * 4);
    h.free(idxPtr, 9 * 4); h.free(outIdxPtr, 9 * 4); h.free(metaPtr, 16);
  }

  // 2. Three RGBA Depth + Luma 단일 패스 디코드
  const dRgbaPtr = h.alloc(16), cRgbaPtr = h.alloc(16), outDPtr = h.alloc(16), outLPtr = h.alloc(16);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(dRgbaPtr), 16).set([
      128, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 64, 0, 0, 0,
    ]);
    new Uint8Array(exportsObj.memory.buffer, h.off(cRgbaPtr), 16).set([
      255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255,
    ]);
    const px = Number(exportsObj.wasm_scene3d_decode_three_rgba_depth_and_luma(
      2, 2, dRgbaPtr, cRgbaPtr, 1, outDPtr, outLPtr,
    ));
    assert.equal(px, 4);
    const decoded = new Float32Array(exportsObj.memory.buffer, h.off(outDPtr), 4);
    assert.ok(Math.abs(decoded[0] - 1.0) < 1e-5 && Math.abs(decoded[2] - 0.5) < 1e-5);
  } finally {
    h.free(dRgbaPtr, 16); h.free(cRgbaPtr, 16); h.free(outDPtr, 16); h.free(outLPtr, 16);
  }

  // 3. BVH 구축 + 레이캐스트 스모크
  const aabbPtr = h.alloc(4 * 6 * 4), rayPtr = h.alloc(8 * 4), nbPtr = h.alloc(7 * 6 * 4);
  const nmPtr = h.alloc(7 * 2 * 4), piPtr = h.alloc(4 * 4), hitPtr = h.alloc(4 * 4), ncPtr = h.alloc(16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(aabbPtr), 24).set([
      0, 0, 0, 1, 1, 1, 4, 0, 0, 5, 1, 1,
      8, 0, 0, 9, 1, 1, 12, 0, 0, 13, 1, 1,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(rayPtr), 8).set([4.5, 0.5, -5.0, 0, 0, 1, 0, 50]);
    const hits = Number(exportsObj.wasm_scene3d_build_and_raycast_flat_bvh_3d(
      aabbPtr, 4, rayPtr, nbPtr, nmPtr, piPtr, hitPtr, 4, ncPtr,
    ));
    assert.ok(hits >= 1);
    const hitList = Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(hitPtr), hits));
    assert.ok(hitList.includes(1));
  } finally {
    h.free(aabbPtr, 4 * 6 * 4); h.free(rayPtr, 8 * 4); h.free(nbPtr, 7 * 6 * 4);
    h.free(nmPtr, 7 * 2 * 4); h.free(piPtr, 4 * 4); h.free(hitPtr, 4 * 4); h.free(ncPtr, 16);
  }

  // 4. VRM 희소 모프 타깃 SIMD128 누적 스모크
  const basePtr = h.alloc(6 * 4), deltaPtr = h.alloc(12 * 4), wPtr = h.alloc(16), outMorphPtr = h.alloc(6 * 4);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(basePtr), 6).set([1, 2, 3, 4, 5, 6]);
    new Float32Array(exportsObj.memory.buffer, h.off(deltaPtr), 12).set([
      2, 2, 2, 2, 2, 2, 9, 9, 9, 9, 9, 9,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(wPtr), 2).set([0.5, 0.0]);
    const active = Number(exportsObj.wasm_scene3d_accumulate_sparse_morph_targets_simd(
      basePtr, 6, deltaPtr, wPtr, 2, 1e-5, outMorphPtr,
    ));
    assert.equal(active, 1);
    assert.deepEqual(Array.from(new Float32Array(exportsObj.memory.buffer, h.off(outMorphPtr), 6)), [2, 3, 4, 5, 6, 7]);
  } finally {
    h.free(basePtr, 6 * 4); h.free(deltaPtr, 12 * 4); h.free(wPtr, 16); h.free(outMorphPtr, 6 * 4);
  }

  // 5. VRAM 레지던시 플래너 스모크
  const tbPtr = h.alloc(16), dmPtr = h.alloc(16), vfPtr = h.alloc(16), ltPtr = h.alloc(16);
  const pfPtr = h.alloc(16), actPtr = h.alloc(16), savPtr = h.alloc(16), totPtr = h.alloc(32);
  try {
    new Uint32Array(exportsObj.memory.buffer, h.off(tbPtr), 2).set([4_000_000, 4_000_000]);
    new Float32Array(exportsObj.memory.buffer, h.off(dmPtr), 2).set([2.0, 30.0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(vfPtr), 2).set([1, 0]);
    new Uint32Array(exportsObj.memory.buffer, h.off(ltPtr), 2).set([100, 10]);
    new Uint8Array(exportsObj.memory.buffer, h.off(pfPtr), 2).set([1, 0]);
    const downgraded = Number(exportsObj.wasm_scene3d_plan_vram_residency_actions(
      tbPtr, dmPtr, vfPtr, ltPtr, pfPtr, 2, 100, 5_000_000n, actPtr, savPtr, totPtr,
    ));
    assert.equal(downgraded, 1);
    assert.deepEqual(Array.from(new Uint8Array(exportsObj.memory.buffer, h.off(actPtr), 2)), [0, 3]);
    const totals = new BigUint64Array(exportsObj.memory.buffer, h.off(totPtr), 3);
    assert.equal(totals[0], 8_000_000n);
    assert.equal(totals[1], 4_000_000n);
    assert.equal(totals[2], 4_000_000n);
  } finally {
    h.free(tbPtr, 16); h.free(dmPtr, 16); h.free(vfPtr, 16); h.free(ltPtr, 16);
    h.free(pfPtr, 16); h.free(actPtr, 16); h.free(savPtr, 16); h.free(totPtr, 32);
  }

  // 6. 확장 커널 스모크: 정본 LT(윤곽 근접도) + 배치 Two-Bone IK
  const evPtr = h.alloc(16), prPtr = h.alloc(16), ikInPtr = h.alloc(16 * 4), ikOutPtr = h.alloc(18 * 4);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(evPtr), 16).set([
      255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    assert.ok(Number(exportsObj.wasm_scene3d_build_lt_outline_proximity(evPtr, 4, 4, prPtr)) >= 4);
    const prox = new Uint8Array(exportsObj.memory.buffer, h.off(prPtr), 16);
    assert.equal(prox[0], 255);
    assert.equal(prox[1], 191);

    new Float32Array(exportsObj.memory.buffer, h.off(ikInPtr), 16).set([
      0, 1, 0, 0, 0.5, 1, 0, 0.2, 0.2, 0.5, 0.5, 0, 0, 0.05, 1, 0.999,
    ]);
    assert.equal(Number(exportsObj.wasm_scene3d_solve_batch_two_bone_ik_f32(ikInPtr, 1, ikOutPtr)), 1);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(ikOutPtr), 18)[4] - 0.2) < 1e-4);
  } finally {
    h.free(evPtr, 16); h.free(prPtr, 16); h.free(ikInPtr, 16 * 4); h.free(ikOutPtr, 18 * 4);
  }

  // 7. Lift3D 원샷 깊이장 + 대칭 축 탐색/혼합 스모크
  const lCellsPtr = h.alloc(49), lParamsPtr = h.alloc(5 * 8), lHeightsPtr = h.alloc(49 * 8), lSumPtr = h.alloc(6 * 8);
  try {
    const lCells = new Uint8Array(exportsObj.memory.buffer, h.off(lCellsPtr), 49);
    lCells.fill(0);
    for (let y = 1; y <= 5; y += 1) {
      for (let x = 1; x <= 5; x += 1) lCells[y * 7 + x] = 1;
    }
    new Float64Array(exportsObj.memory.buffer, h.off(lParamsPtr), 5).set([1, 0, 0.7, 0, 0.82]);
    const processed = Number(exportsObj.wasm_scene3d_lift3d_build_depth_and_symmetry(
      7, 7, lCellsPtr, h.nullPtr, h.nullPtr, 0, 2, (1 | 2 | 4 | 16 | 32), lParamsPtr, lHeightsPtr, lSumPtr,
    ));
    assert.equal(processed, 49);
    const lSum = new Float64Array(exportsObj.memory.buffer, h.off(lSumPtr), 6);
    assert.ok(Math.abs(lSum[0] - 3.0) < 1e-9, "5x5 정사각형 내접 최대 거리 = 3");
    assert.equal(lSum[1], 3.0, "대칭 축 x = 3");
    assert.equal(lSum[2], 1.0, "완전 대칭 IoU = 1");
    assert.equal(lSum[3], 1.0, "confident = 1");
    assert.equal(lSum[4], 1.0, "has_axis = 1");
    assert.equal(lSum[5], 1.0, "symmetry_applied = 1");
    const lHeights = new Float64Array(exportsObj.memory.buffer, h.off(lHeightsPtr), 49);
    assert.equal(lHeights[1 * 7 + 1], 0);
    assert.ok(lHeights[3 * 7 + 3] > 0.8 && lHeights[3 * 7 + 3] <= 1.0);
  } finally {
    h.free(lCellsPtr, 49); h.free(lParamsPtr, 5 * 8); h.free(lHeightsPtr, 49 * 8); h.free(lSumPtr, 6 * 8);
  }

  // 8. BVH 빌드 + Lift3D 리샘플/마스크/사각형 + 6패스 LT 합성 스모크
  const bPosPtr = h.alloc(12 * 3 * 4), bIdxPtr = h.alloc(12 * 4), bNbPtr = h.alloc(8 * 6 * 4);
  const bNmPtr = h.alloc(8 * 2 * 4), bTiPtr = h.alloc(4 * 4), bSumPtr = h.alloc(16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(bPosPtr), 36).set([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 3, 0, 0, 2, 1, 0,
      4, 0, 0, 5, 0, 0, 4, 1, 0, 6, 0, 0, 7, 0, 0, 6, 1, 0,
    ]);
    new Uint32Array(exportsObj.memory.buffer, h.off(bIdxPtr), 12).set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const nCnt = Number(exportsObj.wasm_scene3d_build_pathtrace_sah_bvh(
      bPosPtr, 12, bIdxPtr, 12, bNbPtr, bNmPtr, bTiPtr, bSumPtr,
    ));
    assert.ok(nCnt >= 3);
    assert.equal(new Uint32Array(exportsObj.memory.buffer, h.off(bSumPtr), 2)[0], nCnt);
  } finally {
    h.free(bPosPtr, 12 * 3 * 4); h.free(bIdxPtr, 12 * 4); h.free(bNbPtr, 8 * 6 * 4);
    h.free(bNmPtr, 8 * 2 * 4); h.free(bTiPtr, 4 * 4); h.free(bSumPtr, 16);
  }

  const ltFlatPtr = h.alloc(12), ltShPtr = h.alloc(12), ltDepPtr = h.alloc(12);
  const ltOutCPtr = h.alloc(12), ltOutSPtr = h.alloc(12), ltOutDPtr = h.alloc(12);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(ltFlatPtr), 12).set([200, 30, 20, 255, 20, 200, 30, 255, 30, 20, 200, 0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(ltShPtr), 12).set([0, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 255]);
    new Float32Array(exportsObj.memory.buffer, h.off(ltDepPtr), 3).set([0, 0.5, 1]);
    const tint = 254 | (215 << 8) | (170 << 16);
    assert.equal(Number(exportsObj.wasm_scene3d_assemble_six_pass_lt_layers(
      3, ltFlatPtr, ltShPtr, ltDepPtr, 1, 9, 3, 7, tint, ltOutCPtr, ltOutSPtr, ltOutDPtr,
    )), 3);
    assert.deepEqual(Array.from(new Uint8Array(exportsObj.memory.buffer, h.off(ltOutDPtr), 12)), [254, 215, 170, 0, 254, 215, 170, 128, 0, 0, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(ltDepPtr), 3).set([0, 1.2, 1]);
    assert.ok(Number(exportsObj.wasm_scene3d_assemble_six_pass_lt_layers(
      3, ltFlatPtr, ltShPtr, ltDepPtr, 1, 9, 3, 7, tint, ltOutCPtr, ltOutSPtr, ltOutDPtr,
    )) < 0);
  } finally {
    h.free(ltFlatPtr, 12); h.free(ltShPtr, 12); h.free(ltDepPtr, 12);
    h.free(ltOutCPtr, 12); h.free(ltOutSPtr, 12); h.free(ltOutDPtr, 12);
  }

  const rsSrcPtr = h.alloc(4 * 2 * 4), rsColPtr = h.alloc(2 * 3 * 8), rsAlpPtr = h.alloc(2 * 8), rsLumPtr = h.alloc(2 * 8);
  const mkInPtr = h.alloc(16), mkOutPtr = h.alloc(16), mkBndPtr = h.alloc(6 * 4), mkQuadPtr = h.alloc(9);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(rsSrcPtr), 32).set([
      0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255,
      0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255,
    ]);
    assert.equal(Number(exportsObj.wasm_scene3d_lift3d_resample_box_grid(
      rsSrcPtr, 4, 2, 2, 1, rsColPtr, rsAlpPtr, rsLumPtr,
    )), 2);
    assert.equal(new Float64Array(exportsObj.memory.buffer, h.off(rsAlpPtr), 2)[1], 1);
    new Uint8Array(exportsObj.memory.buffer, h.off(mkInPtr), 16).set([
      1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0,
    ]);
    assert.equal(Number(exportsObj.wasm_scene3d_lift3d_refine_mask_and_quads(
      mkInPtr, 4, 4, 8, mkOutPtr, mkBndPtr, mkQuadPtr,
    )), 1);
    assert.equal(new Uint32Array(exportsObj.memory.buffer, h.off(mkBndPtr), 6)[4], 7);
  } finally {
    h.free(rsSrcPtr, 4 * 2 * 4); h.free(rsColPtr, 2 * 3 * 8); h.free(rsAlpPtr, 2 * 8); h.free(rsLumPtr, 2 * 8);
    h.free(mkInPtr, 16); h.free(mkOutPtr, 16); h.free(mkBndPtr, 6 * 4); h.free(mkQuadPtr, 9);
  }

  // 9. VRM 의상 버텍스 체형 컨폼 · 피부 관통 밀어내기 · 언더메시 트리밍 마스크 스모크
  const gPosPtr = h.alloc(6 * 4), gOutPtr = h.alloc(6 * 4), gProfPtr = h.alloc(6 * 8);
  const bP2Ptr = h.alloc(6 * 4), bN2Ptr = h.alloc(6 * 4), gSumPtr = h.alloc(3 * 8), gMaskPtr = h.alloc(16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(gPosPtr), 6).set([-0.1, 1.3, -0.008, 0.1, 1.3, 0.015]);
    new Float64Array(exportsObj.memory.buffer, h.off(gProfPtr), 6).set([1.0, 1.2, 1.0, 1.0, 1.0, 1.7]);
    new Float32Array(exportsObj.memory.buffer, h.off(bP2Ptr), 6).set([-0.1, 1.3, 0.0, 0.1, 1.3, 0.0]);
    new Float32Array(exportsObj.memory.buffer, h.off(bN2Ptr), 6).set([0.0, 0.0, 1.0, 0.0, 0.0, 1.0]);
    assert.equal(Number(exportsObj.wasm_scene3d_conform_vrm_garment_to_body_f32(gPosPtr, 2, gProfPtr, gOutPtr)), 2);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(gOutPtr), 6)[0]) > 0.1);
    assert.ok(Number(exportsObj.wasm_scene3d_conform_vrm_garment_to_body_f32(gPosPtr, 2, gProfPtr, gPosPtr)) < 0);
    assert.equal(Number(exportsObj.wasm_scene3d_resolve_vrm_garment_skin_pushout_f32(gPosPtr, 2, bP2Ptr, bN2Ptr, 2, 3.5, 2, 0.12, gOutPtr, gSumPtr)), 2);
    const gSum = new Float64Array(exportsObj.memory.buffer, h.off(gSumPtr), 3);
    assert.equal(gSum[0], 1); assert.equal(gSum[1], 0);
    assert.ok(gSum[2] > 10 && new Float32Array(exportsObj.memory.buffer, h.off(gOutPtr), 6)[2] >= 0.0034);
    assert.ok(Number(exportsObj.wasm_scene3d_resolve_vrm_garment_skin_pushout_f32(gPosPtr, 2, bP2Ptr, bN2Ptr, 2, Number.NaN, 2, 0.12, gOutPtr, gSumPtr)) < 0);
    assert.equal(Number(exportsObj.wasm_scene3d_build_vrm_undermesh_trim_mask_u8(bP2Ptr, bN2Ptr, 2, gPosPtr, 2, 0.08, gMaskPtr)), 1);
    assert.deepEqual(Array.from(new Uint8Array(exportsObj.memory.buffer, h.off(gMaskPtr), 2)), [0, 1]);
  } finally {
    h.free(gPosPtr, 6 * 4); h.free(gOutPtr, 6 * 4); h.free(gProfPtr, 6 * 8);
    h.free(bP2Ptr, 6 * 4); h.free(bN2Ptr, 6 * 4); h.free(gSumPtr, 3 * 8); h.free(gMaskPtr, 16);
  }

  // 10. XPBD 의상 거리 제약 · 스웹 캡슐 · 인체 투영 · 자가충돌 · 후처리 · 브로드페이즈 · 융합 서브스텝
  verifyXpbdClothSmoke(exportsObj, h);

  // 12. Lift3D 시차 카드 깊이 틈(#53) + 인터리브 f64 정점 정규화(#54) 스모크
  verifyLift3dGapAndNormalizeSmoke(exportsObj, h);

  // 13. VRM 스킨 가중치 전이(#55) · 텍스처 페인트 배치(#56) · 벡터 선화 HLR(#57) 스모크
  verifyVrmPaintAndHlrSmoke(exportsObj, h);

  // 14. VRM 살갗 바닥 투영(#58) · 체형 12키 모프(#59) · 용접 스무스 법선(#60) 스모크
  verifyVrmBodyShapeAndNormalsSmoke(exportsObj, h);

  // 15. VRM 의상 캡슐 가드(#61) · 3D 단면 평면 클리핑/교차(#62) · 선택적 가우시안 양방향 필터(#63) 스모크
  verifyGuardSectionAndSelectiveBlurSmoke(exportsObj, h);
}

function verifyXpbdClothSmoke(exportsObj, h) {
  const xPosPtr = h.alloc(6 * 4), xOldPtr = h.alloc(6 * 4), xVelPtr = h.alloc(6 * 4);
  const xInvPtr = h.alloc(2 * 4), xRadPtr = h.alloc(2 * 4), xKinPtr = h.alloc(16);
  const xPairPtr = h.alloc(2 * 4), xRestPtr = h.alloc(16), xLamPtr = h.alloc(16), xMaskPtr = h.alloc(16);
  const xCapPtr = h.alloc(15 * 8), xSelIdxPtr = h.alloc(2 * 4), xSelF32Ptr = h.alloc(16 * 4);
  const xFbPtr = h.alloc(3 * 8), xSumPtr = h.alloc(2 * 8), xPerCapPtr = h.alloc(16);
  const xCntPtr = h.alloc(16), xMetPtr = h.alloc(10 * 4), xSubP = h.alloc(9 * 8), xSubC = h.alloc(20);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 2, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xInvPtr), 2).set([0, 1]);
    new Uint8Array(exportsObj.memory.buffer, h.off(xKinPtr), 2).set([0, 0]);
    new Uint32Array(exportsObj.memory.buffer, h.off(xPairPtr), 2).set([0, 1]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRestPtr), 1).set([1]);
    new Float32Array(exportsObj.memory.buffer, h.off(xLamPtr), 2).set([0, 0]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_solve_distance_constraints_f32(xPosPtr, 2, xInvPtr, xKinPtr, xPairPtr, xRestPtr, h.nullPtr, 0, 1, xLamPtr, 4)), 1);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6)[3] - 1) < 1e-5);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_solve_distance_constraints_f32(xPosPtr, 2, xInvPtr, xKinPtr, xPairPtr, xRestPtr, h.nullPtr, Number.NaN, 1, xLamPtr, 1)) < 0);

    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0.05, 0, 0, 0.5, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xInvPtr), 2).set([1, 1]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRadPtr), 2).set([0.05, 0.05]);
    new Float64Array(exportsObj.memory.buffer, h.off(xCapPtr), 15).set([0, -0.5, 0, 0, 0.5, 0, 0.02, -0.5, 0, 0.02, 0.5, 0, 0.2, 0.5, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xLamPtr), 2).set([0, 0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(xMaskPtr), 2).set([0, 0]);
    new Int32Array(exportsObj.memory.buffer, h.off(xSelIdxPtr), 2).set([-1, -1]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_solve_sampled_capsules_f32(xPosPtr, 2, xInvPtr, xRadPtr, xKinPtr, xCapPtr, 1, xLamPtr, xMaskPtr, xSelIdxPtr, xSelF32Ptr)), 2);
    assert.ok(new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6)[0] >= 0.249);
    assert.deepEqual(Array.from(new Int32Array(exportsObj.memory.buffer, h.off(xSelIdxPtr), 2)), [0, -1]);

    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 0.02, 0, 0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(xKinPtr), 2).set([1, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRadPtr), 2).set([0.01, 0.01]);
    new Float64Array(exportsObj.memory.buffer, h.off(xCapPtr), 7).set([0, -0.5, 0, 0, 0.5, 0, 0.1]);
    new Float64Array(exportsObj.memory.buffer, h.off(xFbPtr), 3).set([1, 0, 0]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_project_body_capsule_contacts_f32(xPosPtr, 2, xKinPtr, xRadPtr, xCapPtr, 1, xFbPtr, 8, xSumPtr, xPerCapPtr)), 2);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6)[3] - 0.11) < 1e-5);
    assert.ok(new Float64Array(exportsObj.memory.buffer, h.off(xSumPtr), 2)[1] <= 1e-6);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_project_body_capsule_contacts_f32(xPosPtr, 2, xKinPtr, xRadPtr, xCapPtr, 1, xFbPtr, 8, h.nullPtr, xPerCapPtr)) < 0);

    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 0.05, 0, 0]);
    new Uint8Array(exportsObj.memory.buffer, h.off(xKinPtr), 2).set([0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRadPtr), 2).set([0.1, 0.1]);
    new Float32Array(exportsObj.memory.buffer, h.off(xLamPtr), 2).set([0, 0]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_solve_self_collision_f32(xPosPtr, 2, xInvPtr, xRadPtr, 0, xKinPtr, xPairPtr, 1, 0, xLamPtr, 2)), 1);
    const scPos = new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6);
    assert.ok(Math.abs(Math.abs(scPos[3] - scPos[0]) - 0.2) < 1e-5);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_solve_self_collision_f32(xPosPtr, 2, xInvPtr, xRadPtr, 0, xKinPtr, xPairPtr, 1, Number.NaN, xLamPtr, 1)) < 0);

    new Float32Array(exportsObj.memory.buffer, h.off(xOldPtr), 6).set([0, 0, 0, 1, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 1.1, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xInvPtr), 2).set([0, 1]);
    new Uint32Array(exportsObj.memory.buffer, h.off(xCntPtr), 3).set([1, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xLamPtr), 1).set([-0.25]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_finalize_velocity_friction_and_metrics_f32(xPosPtr, xOldPtr, 2, xInvPtr, h.nullPtr, xKinPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, h.nullPtr, 1 / 120, xVelPtr, xPairPtr, xRestPtr, xLamPtr, xCntPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, h.nullPtr, 0, xMetPtr)), 2);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xVelPtr), 6)[3] - 12) < 1e-4);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xMetPtr), 10)[0] - 0.1) < 1e-5);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(xMetPtr), 10)[5] - 0.25) < 1e-6);

    new Float32Array(exportsObj.memory.buffer, h.off(xPosPtr), 6).set([0, 0, 0, 0.05, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xRadPtr), 2).set([0.1, 0.1]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_build_self_collision_pairs_f32(xPosPtr, 2, xRadPtr, h.nullPtr, 0, 0.2, 10000, 4, 16, xPairPtr, 1, xSubC)), 1);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(xPairPtr), 2)), [0, 1]);
    assert.equal(new Uint32Array(exportsObj.memory.buffer, h.off(xSubC), 4)[3], 0);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_build_self_collision_pairs_f32(xPosPtr, 2, xRadPtr, h.nullPtr, 0, -0.1, 10000, 4, 16, xPairPtr, 1, xSubC)) < 0);

    new Float32Array(exportsObj.memory.buffer, h.off(xOldPtr), 6).set([0, 0, 0, 0.05, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(xVelPtr), 6).fill(0);
    new Uint8Array(exportsObj.memory.buffer, h.off(xKinPtr), 2).set([1, 0]);
    new Float64Array(exportsObj.memory.buffer, h.off(xSubP), 9).set([1 / 120, Math.exp(-0.5 / 120), 0, -9.81, 0, 0, 0, 0, 0.2]);
    assert.equal(Number(exportsObj.wasm_scene3d_xpbd_step_substep_f32(xPosPtr, xVelPtr, xOldPtr, 2, xInvPtr, xRadPtr, xKinPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, h.nullPtr, h.nullPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, 0, xSubP, 4, 1, 10000, 16, xMetPtr, xSubC)), 2);
    assert.equal(new Uint32Array(exportsObj.memory.buffer, h.off(xSubC), 5)[1], 1);
    assert.ok(Number(exportsObj.wasm_scene3d_xpbd_step_substep_f32(xPosPtr, xPosPtr, xOldPtr, 2, xInvPtr, xRadPtr, xKinPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, h.nullPtr, h.nullPtr, h.nullPtr, h.nullPtr, 0, h.nullPtr, 0, xSubP, 4, 1, 10000, 16, xMetPtr, xSubC)) < 0);
  } finally {
    h.free(xPosPtr, 6 * 4); h.free(xOldPtr, 6 * 4); h.free(xVelPtr, 6 * 4);
    h.free(xInvPtr, 2 * 4); h.free(xRadPtr, 2 * 4); h.free(xKinPtr, 16);
    h.free(xPairPtr, 2 * 4); h.free(xRestPtr, 16); h.free(xLamPtr, 16); h.free(xMaskPtr, 16);
    h.free(xCapPtr, 15 * 8); h.free(xSelIdxPtr, 2 * 4); h.free(xSelF32Ptr, 16 * 4);
    h.free(xFbPtr, 3 * 8); h.free(xSumPtr, 2 * 8); h.free(xPerCapPtr, 16);
    h.free(xCntPtr, 16); h.free(xMetPtr, 10 * 4); h.free(xSubP, 9 * 8); h.free(xSubC, 20);
  }
}

function verifyLift3dGapAndNormalizeSmoke(exportsObj, h) {
  const cardsPtr = h.alloc(5 * 6, 16);
  const gapSumPtr = h.alloc(16, 16);
  const posInPtr = h.alloc(3 * 3 * 8, 16);
  const posOutPtr = h.alloc(3 * 3 * 8, 16);
  const bndOutPtr = h.alloc(6 * 8, 16);
  try {
    // Export #53: card_count=0 + null 허용, 다중 카드 틈 집계, 잘못된 차원 거부
    assert.equal(Number(exportsObj.wasm_scene3d_lift3d_count_card_depth_gaps(h.nullPtr, 0, 3, 2, gapSumPtr)), 0);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(gapSumPtr), 3)), [0, 0, 0]);
    const packed = new Uint8Array(exportsObj.memory.buffer, h.off(cardsPtr), 30);
    packed.fill(0);
    packed[0 * 6 + 0] = 1;
    packed[3 * 6 + 1] = 1;
    packed[4 * 6 + 2] = 1;
    packed[1 * 6 + 3] = 1;
    packed[0 * 6 + 5] = 1;
    assert.equal(Number(exportsObj.wasm_scene3d_lift3d_count_card_depth_gaps(cardsPtr, 5, 3, 2, gapSumPtr)), 2);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(gapSumPtr), 3)), [4, 2, 4]);
    assert.ok(Number(exportsObj.wasm_scene3d_lift3d_count_card_depth_gaps(cardsPtr, 5, 0, 2, gapSumPtr)) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_lift3d_count_card_depth_gaps(cardsPtr, 5, 3, 2, h.nullPtr)) < 0);

    // Export #54: 3정점(짝수+홀수 꼬리) 정규화 + NaN/별칭 0-mutation 거부
    new Float64Array(exportsObj.memory.buffer, h.off(posInPtr), 9).set([
      10, 4, 0,
      12, 6, 1,
      14, 8, 2,
    ]);
    assert.equal(Number(exportsObj.wasm_scene3d_lift3d_normalize_positions_f64(posInPtr, 3, 2.0, posOutPtr, bndOutPtr)), 3);
    assert.deepEqual(
      Array.from(new Float64Array(exportsObj.memory.buffer, h.off(posOutPtr), 9)),
      [-1, 0, -0.5, 0, 1, 0, 1, 2, 0.5],
    );
    assert.deepEqual(
      Array.from(new Float64Array(exportsObj.memory.buffer, h.off(bndOutPtr), 6)),
      [-1, 0, -0.5, 1, 2, 0.5],
    );
    assert.ok(Number(exportsObj.wasm_scene3d_lift3d_normalize_positions_f64(posInPtr, 3, 2.0, posInPtr, bndOutPtr)) < 0);
    new Float64Array(exportsObj.memory.buffer, h.off(posInPtr), 9).set([10, Number.NaN, 0, 12, 6, 1, 14, 8, 2]);
    assert.ok(Number(exportsObj.wasm_scene3d_lift3d_normalize_positions_f64(posInPtr, 3, 2.0, posOutPtr, bndOutPtr)) < 0);
    assert.deepEqual(
      Array.from(new Float64Array(exportsObj.memory.buffer, h.off(posOutPtr), 9)),
      [-1, 0, -0.5, 0, 1, 0, 1, 2, 0.5],
    );
  } finally {
    h.free(cardsPtr, 5 * 6, 16);
    h.free(gapSumPtr, 16, 16);
    h.free(posInPtr, 3 * 3 * 8, 16);
    h.free(posOutPtr, 3 * 3 * 8, 16);
    h.free(bndOutPtr, 6 * 8, 16);
  }
}

function verifyVrmPaintAndHlrSmoke(exportsObj, h) {
  // #55: VRM 스킨 가중치 전이 (band + reach + 동률 타이브레이크 + 음수 가드)
  const bpPtr = h.alloc(3 * 3 * 8, 16), bjPtr = h.alloc(3 * 4 * 2, 16), bwPtr = h.alloc(3 * 4 * 4, 16);
  const tpPtr = h.alloc(2 * 3 * 8, 16), ojPtr = h.alloc(2 * 8 * 2, 16), owPtr = h.alloc(2 * 8 * 4, 16);
  try {
    new Float64Array(exportsObj.memory.buffer, h.off(bpPtr), 9).set([0, 0, 0, 0.05, 0, 0, 1, 0, 0]);
    new Uint16Array(exportsObj.memory.buffer, h.off(bjPtr), 12).set([9, 3, 0, 0, 5, 3, 0, 0, 7, 0, 0, 0]);
    new Float32Array(exportsObj.memory.buffer, h.off(bwPtr), 12).set([0.5, 0.5, 0, 0, 0.25, 0.75, 0, 0, 1, 0, 0, 0]);
    new Float64Array(exportsObj.memory.buffer, h.off(tpPtr), 6).set([0, 0, 0, 0, 0.5, 0]);
    assert.equal(Number(exportsObj.wasm_scene3d_vrm_transfer_skin_weights_f64(
      bpPtr, bjPtr, bwPtr, 3, tpPtr, 2, 0.0, 0.0, 0.0, 0, ojPtr, owPtr,
    )), 2);
    assert.deepEqual(Array.from(new Uint16Array(exportsObj.memory.buffer, h.off(ojPtr), 4)), [3, 9, 0, 0]);
    assert.deepEqual(Array.from(new Float32Array(exportsObj.memory.buffer, h.off(owPtr), 4)), [0.5, 0.5, 0, 0]);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_transfer_skin_weights_f64(
      bpPtr, bjPtr, bwPtr, 3, tpPtr, 2, Number.NaN, 0.0, 1.0, 0, ojPtr, owPtr,
    )) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_transfer_skin_weights_f64(
      bpPtr, bjPtr, bwPtr, 3, h.nullPtr, 2, 0.05, 0.0, 1.0, 0, ojPtr, owPtr,
    )) < 0);
  } finally {
    h.free(bpPtr, 3 * 3 * 8, 16); h.free(bjPtr, 3 * 4 * 2, 16); h.free(bwPtr, 3 * 4 * 4, 16);
    h.free(tpPtr, 2 * 3 * 8, 16); h.free(ojPtr, 2 * 8 * 2, 16); h.free(owPtr, 2 * 8 * 4, 16);
  }

  // #56: VRM 텍스처 페인트 배치 (normal + original erase restore + wrap + 별칭/NaN 가드)
  const rgbaBytes = 16 * 16 * 4;
  const tgtPtr = h.alloc(rgbaBytes, 16), origPtr = h.alloc(rgbaBytes, 16);
  const opsF64Ptr = h.alloc(2 * 8 * 8, 16), opsBldPtr = h.alloc(16, 16);
  try {
    const orig = new Uint8Array(exportsObj.memory.buffer, h.off(origPtr), rgbaBytes);
    for (let i = 0; i < rgbaBytes; i += 4) { orig[i] = 20; orig[i + 1] = 100; orig[i + 2] = 180; orig[i + 3] = 255; }
    new Uint8Array(exportsObj.memory.buffer, h.off(tgtPtr), rgbaBytes).set(orig);
    new Float64Array(exportsObj.memory.buffer, h.off(opsF64Ptr), 16).set([
      8, 8, 3, 1, 1, 1, 0, 0,
      8, 8, 3, 1, 0.25, 0, 0, 0,
    ]);
    new Uint8Array(exportsObj.memory.buffer, h.off(opsBldPtr), 2).set([0, 4]);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_apply_texture_paint_ops_rgba(
      tgtPtr, origPtr, 16, 16, 0, 0, opsF64Ptr, opsBldPtr, 2,
    )) > 0);
    const cOff = (8 * 16 + 8) * 4;
    assert.deepEqual(Array.from(new Uint8Array(exportsObj.memory.buffer, h.off(tgtPtr) + cOff, 4)), [196, 25, 45, 255]);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_apply_texture_paint_ops_rgba(
      tgtPtr, tgtPtr, 16, 16, 0, 0, opsF64Ptr, opsBldPtr, 2,
    )) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_apply_texture_paint_ops_rgba(
      tgtPtr, h.nullPtr, 0, 16, 0, 0, opsF64Ptr, opsBldPtr, 2,
    )) < 0);
  } finally {
    h.free(tgtPtr, rgbaBytes, 16); h.free(origPtr, rgbaBytes, 16);
    h.free(opsF64Ptr, 2 * 8 * 8, 16); h.free(opsBldPtr, 16, 16);
  }

  // #57: 3D 벡터 선화 HLR 부분 가림 분할 + 용량 초과/null 가드
  const tvPtr = h.alloc(2 * 9 * 8, 16), taPtr = h.alloc(2 * 4 * 8, 16), toPtr = h.alloc(16, 16);
  const edPtr = h.alloc(6 * 8, 16), eoOffPtr = h.alloc(16, 16), camPtr = h.alloc(46 * 8, 16);
  const osegPtr = h.alloc(4 * 12 * 8, 16), oidxPtr = h.alloc(16, 16), ostatPtr = h.alloc(16, 16);
  try {
    new Float64Array(exportsObj.memory.buffer, h.off(tvPtr), 18).set([
      -0.5, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, 0.5,
      -0.5, -0.5, 0.5, 0, 0.5, 0.5, -0.5, 0.5, 0.5,
    ]);
    new Float64Array(exportsObj.memory.buffer, h.off(taPtr), 8).set([48, 102, 48, 152, 48, 102, 48, 152]);
    new Uint8Array(exportsObj.memory.buffer, h.off(toPtr), 2).set([1, 1]);
    new Float64Array(exportsObj.memory.buffer, h.off(edPtr), 6).set([-0.8, 0, -0.2, 0.8, 0, -0.2]);
    new Uint32Array(exportsObj.memory.buffer, h.off(eoOffPtr), 2).set([0, 0]);
    const cam = new Float64Array(exportsObj.memory.buffer, h.off(camPtr), 46);
    cam.fill(0);
    cam[0] = 1; cam[5] = 1; cam[10] = -1; cam[15] = 1;
    cam[16] = 1; cam[21] = 1; cam[26] = 1; cam[31] = 1;
    cam[34] = 5; cam[37] = -1; cam[38] = 1; cam[40] = 200; cam[41] = 200;
    cam[42] = 1; cam[43] = 4; cam[44] = 1e-3; cam[45] = 1;
    assert.equal(Number(exportsObj.wasm_scene3d_hlr_extract_visible_segments_f64(
      tvPtr, taPtr, toPtr, 2, edPtr, h.nullPtr, eoOffPtr, 1, camPtr, osegPtr, oidxPtr, 4, ostatPtr,
    )), 2);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(ostatPtr), 2)), [2, 0]);
    assert.ok(Number(exportsObj.wasm_scene3d_hlr_extract_visible_segments_f64(
      tvPtr, taPtr, toPtr, 2, edPtr, h.nullPtr, eoOffPtr, 1, camPtr, osegPtr, oidxPtr, 1, ostatPtr,
    )) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_hlr_extract_visible_segments_f64(
      tvPtr, taPtr, toPtr, 2, edPtr, h.nullPtr, h.nullPtr, 1, camPtr, osegPtr, oidxPtr, 4, ostatPtr,
    )) < 0);
  } finally {
    h.free(tvPtr, 2 * 9 * 8, 16); h.free(taPtr, 2 * 4 * 8, 16); h.free(toPtr, 16, 16);
    h.free(edPtr, 6 * 8, 16); h.free(eoOffPtr, 16, 16); h.free(camPtr, 46 * 8, 16);
    h.free(osegPtr, 4 * 12 * 8, 16); h.free(oidxPtr, 16, 16); h.free(ostatPtr, 16, 16);
  }
}

function verifyVrmBodyShapeAndNormalsSmoke(exportsObj, h) {
  // #58: VRM 살갗 바닥 투영 (적정 결손 투영 + 안쪽/반경밖 0 + 별칭/예산/NaN 거부)
  const bpPtr = h.alloc(9 * 8, 16), bnPtr = h.alloc(9 * 8, 16), bdPtr = h.alloc(9 * 8, 16);
  const biPtr = h.alloc(16, 16), qpPtr = h.alloc(6 * 8, 16), qmPtr = h.alloc(6 * 8, 16), qePtr = h.alloc(6 * 8, 16);
  try {
    new Float64Array(exportsObj.memory.buffer, h.off(bpPtr), 9).set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    new Float64Array(exportsObj.memory.buffer, h.off(bnPtr), 9).set([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    new Float64Array(exportsObj.memory.buffer, h.off(bdPtr), 9).set([0, 0, 0.04, 0, 0, 0.04, 0, 0, 0.04]);
    new Uint32Array(exportsObj.memory.buffer, h.off(biPtr), 3).set([0, 1, 2]);
    new Float64Array(exportsObj.memory.buffer, h.off(qpPtr), 6).set([0.25, 0.25, 0.01, 0.25, 0.25, -0.01]);
    new Float64Array(exportsObj.memory.buffer, h.off(qmPtr), 6).set([0, 0, 0.01, 0, 0, 0]);
    assert.equal(Number(exportsObj.wasm_scene3d_vrm_skin_floor_project_f64(
      bpPtr, bnPtr, bdPtr, 3, biPtr, 1, qpPtr, qmPtr, 2, 0.05, qePtr,
    )), 2);
    const ex = new Float64Array(exportsObj.memory.buffer, h.off(qePtr), 6);
    assert.ok(Math.abs(ex[2] - 0.03) < 1e-12 && ex[5] === 0);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_skin_floor_project_f64(
      bpPtr, bnPtr, bdPtr, 3, biPtr, 1, qpPtr, qmPtr, 2, 0.05, qmPtr,
    )) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_skin_floor_project_f64(
      bpPtr, bnPtr, bdPtr, 3, biPtr, 1, qpPtr, qmPtr, 2, 1e-6, qePtr,
    )) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_skin_floor_project_f64(
      bpPtr, bnPtr, bdPtr, 3, biPtr, 1, qpPtr, qmPtr, 2, Number.NaN, qePtr,
    )) < 0);
  } finally {
    h.free(bpPtr, 9 * 8, 16); h.free(bnPtr, 9 * 8, 16); h.free(bdPtr, 9 * 8, 16);
    h.free(biPtr, 16, 16); h.free(qpPtr, 6 * 8, 16); h.free(qmPtr, 6 * 8, 16); h.free(qePtr, 6 * 8, 16);
  }

  // #59: VRM 체형 둘레 12키 모프 (waistWidth + 법선 + null 불일치/잘못된 메타 거부)
  const mpPtr = h.alloc(3 * 8, 16), mnPtr = h.alloc(3 * 8, 16), siPtr = h.alloc(16, 16), swPtr = h.alloc(16, 16);
  const jrPtr = h.alloc(16, 16), lfPtr = h.alloc(144 * 8, 16), lmPtr = h.alloc(48, 16), wkPtr = h.alloc(16, 16);
  const opPtr = h.alloc(16, 16), onPtr = h.alloc(16, 16), otPtr = h.alloc(16, 16);
  try {
    new Float64Array(exportsObj.memory.buffer, h.off(mpPtr), 3).set([0.1, 0, 0]);
    new Float64Array(exportsObj.memory.buffer, h.off(mnPtr), 3).set([1, 0, 0]);
    new Uint32Array(exportsObj.memory.buffer, h.off(siPtr), 1).set([0]);
    new Float64Array(exportsObj.memory.buffer, h.off(swPtr), 1).set([1]);
    new Uint8Array(exportsObj.memory.buffer, h.off(jrPtr), 1).set([1]);
    const lf = new Float64Array(exportsObj.memory.buffer, h.off(lfPtr), 144);
    lf.fill(0);
    lf[3] = 1; lf[7] = 1; lf[11] = 1; lf[12] = 0.4; lf[13] = 0.05; lf[14] = 0.1; lf[15] = 0.2;
    const lm = new Uint8Array(exportsObj.memory.buffer, h.off(lmPtr), 34);
    lm.fill(0);
    lm[1] = 0x1f;
    new Uint8Array(exportsObj.memory.buffer, h.off(wkPtr), 1).set([4]);
    assert.equal(Number(exportsObj.wasm_scene3d_vrm_body_shape_morphs_f64(
      mpPtr, mnPtr, 1, siPtr, swPtr, 1, jrPtr, 1, lfPtr, lmPtr, wkPtr, 1, opPtr, onPtr, otPtr,
    )), 1);
    assert.ok(Math.abs(new Float32Array(exportsObj.memory.buffer, h.off(opPtr), 3)[0] - 0.1) < 1e-6);
    assert.equal(new Uint8Array(exportsObj.memory.buffer, h.off(otPtr), 1)[0], 1);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_body_shape_morphs_f64(
      mpPtr, mnPtr, 1, siPtr, swPtr, 1, jrPtr, 1, lfPtr, lmPtr, wkPtr, 1, opPtr, h.nullPtr, otPtr,
    )) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_body_shape_morphs_f64(
      mpPtr, mnPtr, 1, siPtr, swPtr, 0, jrPtr, 1, lfPtr, lmPtr, wkPtr, 1, opPtr, onPtr, otPtr,
    )) < 0);
  } finally {
    h.free(mpPtr, 3 * 8, 16); h.free(mnPtr, 3 * 8, 16); h.free(siPtr, 16, 16); h.free(swPtr, 16, 16);
    h.free(jrPtr, 16, 16); h.free(lfPtr, 144 * 8, 16); h.free(lmPtr, 48, 16); h.free(wkPtr, 16, 16);
    h.free(opPtr, 16, 16); h.free(onPtr, 16, 16); h.free(otPtr, 16, 16);
  }

  // #60: VRM 휴머노이드 용접 스무스 법선 (UV 이음매 용접 + 고립 [0,1,0] + OOB/2^52 거부)
  const wpPtr = h.alloc(12 * 8, 16), wiPtr = h.alloc(16, 16), woPtr = h.alloc(12 * 8, 16);
  try {
    new Float64Array(exportsObj.memory.buffer, h.off(wpPtr), 12).set([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5,
    ]);
    new Uint32Array(exportsObj.memory.buffer, h.off(wiPtr), 3).set([0, 1, 2]);
    assert.equal(Number(exportsObj.wasm_scene3d_vrm_welded_smooth_normals_f64(
      wpPtr, 4, wiPtr, 3, 100_000, 1e-12, woPtr,
    )), 4);
    const wn = Array.from(new Float64Array(exportsObj.memory.buffer, h.off(woPtr), 12));
    assert.deepEqual(wn.slice(0, 3), [0, 0, 1]);
    assert.deepEqual(wn.slice(9, 12), [0, 1, 0]);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_welded_smooth_normals_f64(
      wpPtr, 4, wiPtr, 3, 1e16, 1e-12, woPtr,
    )) < 0);
    new Uint32Array(exportsObj.memory.buffer, h.off(wiPtr), 3).set([0, 1, 9]);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_welded_smooth_normals_f64(
      wpPtr, 4, wiPtr, 3, 100_000, 1e-12, woPtr,
    )) < 0);
  } finally {
    h.free(wpPtr, 12 * 8, 16); h.free(wiPtr, 16, 16); h.free(woPtr, 12 * 8, 16);
  }
}

function verifyGuardSectionAndSelectiveBlurSmoke(exportsObj, h) {
  // #61: VRM 의상 캡슐 관통 탐지 · 2mm Push-Out (중심축 법선 폴백 + 별칭/NaN 0-mutation 거부)
  const gpPtr = h.alloc(12 * 4, 16), gnPtr = h.alloc(12 * 4, 16), gcPtr = h.alloc(7 * 8, 16);
  const gOutPtr = h.alloc(12 * 4, 16), gCntPtr = h.alloc(16, 16), gOrdPtr = h.alloc(16, 16);
  const gMetPtr = h.alloc(2 * 8, 16), gSumPtr = h.alloc(16, 16), gMaxPtr = h.alloc(16, 16);
  try {
    new Float32Array(exportsObj.memory.buffer, h.off(gpPtr), 12).set([
      0.1, 1.2, 0, 0.1205, 1.2, 0, 0.15, 1.2, 0, 0, 1.2, 0,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(gnPtr), 12).set([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
    ]);
    new Float64Array(exportsObj.memory.buffer, h.off(gcPtr), 7).set([0, 1.0, 0, 0, 1.4, 0, 0.12]);
    assert.equal(Number(exportsObj.wasm_scene3d_vrm_guard_garment_capsule_clipping_f32(
      gpPtr, 4, gnPtr, 4, gcPtr, 1, 0.002, 3, gOutPtr, gCntPtr, gOrdPtr, gMetPtr, gSumPtr, gMaxPtr,
    )), 4);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(gSumPtr), 3)), [2, 3, 0]);
    assert.equal(new Uint32Array(exportsObj.memory.buffer, h.off(gCntPtr), 1)[0], 3);
    assert.equal(new Uint32Array(exportsObj.memory.buffer, h.off(gOrdPtr), 1)[0], 1);
    const gOut = new Float32Array(exportsObj.memory.buffer, h.off(gOutPtr), 12);
    assert.ok(Math.abs(gOut[0] - 0.122) < 1e-5 && Math.abs(gOut[11] - 0.122) < 1e-5);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_guard_garment_capsule_clipping_f32(
      gpPtr, 4, gnPtr, 4, gcPtr, 1, 0.002, 3, gpPtr, gCntPtr, gOrdPtr, gMetPtr, gSumPtr, gMaxPtr,
    )) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_vrm_guard_garment_capsule_clipping_f32(
      gpPtr, 4, gnPtr, 4, gcPtr, 1, Number.NaN, 3, gOutPtr, gCntPtr, gOrdPtr, gMetPtr, gSumPtr, gMaxPtr,
    )) < 0);
  } finally {
    h.free(gpPtr, 12 * 4, 16); h.free(gnPtr, 12 * 4, 16); h.free(gcPtr, 7 * 8, 16);
    h.free(gOutPtr, 12 * 4, 16); h.free(gCntPtr, 16, 16); h.free(gOrdPtr, 16, 16);
    h.free(gMetPtr, 2 * 8, 16); h.free(gSumPtr, 16, 16); h.free(gMaxPtr, 16, 16);
  }

  // #62: 3D 배경 단면 평면 AABB 엡실론 · 교차선 · Sutherland-Hodgman 클리핑 (예산/월드한계 거부)
  const sTriPtr = h.alloc(9 * 8, 16), sPlnPtr = h.alloc(12 * 8, 16), sSegPtr = h.alloc(4 * 8, 16);
  const sCopPtr = h.alloc(16, 16), sKeptPtr = h.alloc(18 * 4, 16), sStPtr = h.alloc(16, 16), sEpsPtr = h.alloc(16, 16);
  try {
    new Float64Array(exportsObj.memory.buffer, h.off(sTriPtr), 9).set([0, 0, 0, 2, 0, 0, 0, 2, 0]);
    new Float64Array(exportsObj.memory.buffer, h.off(sPlnPtr), 12).set([0, 1, 0, 0, -1, 0, 1, 0, 0, 0, 0, -1]);
    assert.equal(Number(exportsObj.wasm_scene3d_section_plane_clip_and_intersect_f64(
      sTriPtr, 1, sPlnPtr, 10_000, 0, 7, 1, sSegPtr, sCopPtr, sKeptPtr, sStPtr, sEpsPtr,
    )), 1);
    assert.deepEqual(Array.from(new Uint32Array(exportsObj.memory.buffer, h.off(sStPtr), 2)), [1, 2]);
    assert.ok(new Float64Array(exportsObj.memory.buffer, h.off(sEpsPtr), 1)[0] > 0);
    assert.ok(Number(exportsObj.wasm_scene3d_section_plane_clip_and_intersect_f64(
      sTriPtr, 1, sPlnPtr, 10_000, 0, 7, 0, h.nullPtr, h.nullPtr, sKeptPtr, sStPtr, sEpsPtr,
    )) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_section_plane_clip_and_intersect_f64(
      sTriPtr, 1, sPlnPtr, 1.5, 0, 1, 0, h.nullPtr, h.nullPtr, h.nullPtr, sStPtr, sEpsPtr,
    )) < 0);
  } finally {
    h.free(sTriPtr, 9 * 8, 16); h.free(sPlnPtr, 12 * 8, 16); h.free(sSegPtr, 4 * 8, 16);
    h.free(sCopPtr, 16, 16); h.free(sKeptPtr, 18 * 4, 16); h.free(sStPtr, 16, 16); h.free(sEpsPtr, 16, 16);
  }

  // #63: 선화 보존 선택적 가우시안 양방향 RGBA 필터 (알파 보존 + 별칭/반경 오류 거부)
  const bSrcPtr = h.alloc(16, 16), bOutPtr = h.alloc(16, 16), bSLutPtr = h.alloc(9 * 4, 16);
  const bRLutPtr = h.alloc(256 * 4, 16), bMetaPtr = h.alloc(5 * 4, 16);
  try {
    new Uint8Array(exportsObj.memory.buffer, h.off(bSrcPtr), 16).set([
      200, 100, 50, 255, 220, 110, 60, 128,
      200, 100, 50, 255, 220, 110, 60, 255,
    ]);
    new Float32Array(exportsObj.memory.buffer, h.off(bSLutPtr), 9).fill(1);
    new Float32Array(exportsObj.memory.buffer, h.off(bRLutPtr), 256).fill(1);
    assert.equal(Number(exportsObj.wasm_scene3d_selective_gaussian_bilateral_rgba(
      bSrcPtr, 2, 2, 1, bSLutPtr, bRLutPtr, bOutPtr, bMetaPtr,
    )), 4);
    const bOut = new Uint8Array(exportsObj.memory.buffer, h.off(bOutPtr), 16);
    assert.equal(bOut[3], 255);
    assert.equal(bOut[7], 128);
    assert.ok(new Uint32Array(exportsObj.memory.buffer, h.off(bMetaPtr), 5)[0] > 0);
    assert.ok(Number(exportsObj.wasm_scene3d_selective_gaussian_bilateral_rgba(
      bSrcPtr, 2, 2, 1, bSLutPtr, bRLutPtr, bSrcPtr, bMetaPtr,
    )) < 0);
    assert.ok(Number(exportsObj.wasm_scene3d_selective_gaussian_bilateral_rgba(
      bSrcPtr, 2, 2, 11, bSLutPtr, bRLutPtr, bOutPtr, bMetaPtr,
    )) < 0);
  } finally {
    h.free(bSrcPtr, 16, 16); h.free(bOutPtr, 16, 16); h.free(bSLutPtr, 9 * 4, 16);
    h.free(bRLutPtr, 256 * 4, 16); h.free(bMetaPtr, 5 * 4, 16);
  }
}
