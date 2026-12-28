/**
 * ToonStudio 클린룸 3D 프로 엔진 진입점(`scene3d-pro`).
 *
 * - 3D→웹툰 편집 가능 벡터 강약선(LT 변환) 추출기
 * - WebGPU WGSL Compute + CPU 동일 수학 경량 PBD 의상 주름·드레이프 솔버
 */

export {
  IDENTITY_MAT4, VECTOR_LINEART_MAX_NUMERIC_EDGE_KEY_VERTICES, createLookAtViewMatrix,
  createOrthographicProjectionMatrix, createPerspectiveProjectionMatrix, createVectorLineArtCubeMesh,
  createVectorLineArtCylinderMesh, extract3dVectorLineArt, invertMat4, makeVectorLineArtEdgeKey,
  multiplyMat4,
} from "./studio-3d-vector-lineart-extractor";
export type {
  CameraBasis, CameraProjectionInput, IndexedTriangleMesh, NdcDepthRange, ProjectedScreenPoint,
  Studio3dVectorLineArtOptions, Studio3dVectorLineArtResult, VectorLineArtEdgeKind,
  VectorLineArtExtractionStats, VectorLineArtPoint, VectorLineArtPolyline, VectorLineArtSvgRenderMode,
  VectorLineArtVec3,
} from "./studio-3d-vector-lineart-extractor";
export {
  STUDIO_PBD_CLOTH_DRAPE_WGSL, STUDIO_PBD_CLOTH_WGSL_ENTRY_POINTS, STUDIO_PBD_CLOTH_WGSL_PARAM_FIELDS,
  STUDIO_PBD_CLOTH_WGSL_WORKGROUP_SIZE, StudioPbdClothDrapeSolver, buildPbdClothWebGpuSubstepPlan,
  colorConstraintBatches, computeClothVertexNormals, computeDihedralAngle, createClothGarmentMesh,
  packPbdClothUniforms, packPbdClothWebGpuBuffers,
} from "./studio-pbd-cloth-drape-solver";
export type {
  ClothBendingConstraint, ClothBodyCollider, ClothCapsuleCollider, ClothConstraintBatch,
  ClothDistanceConstraint, ClothGarmentMeshData, ClothGarmentMeshOptions, ClothGarmentPreset, ClothPinMode,
  ClothSphereCollider, ClothVec3, PbdClothDiagnostics, PbdClothSolverConfig, PbdClothWebGpuBufferBundle,
  PbdClothWebGpuPassDescriptor, ResolvedPbdClothSolverConfig,
} from "./studio-pbd-cloth-drape-solver";
