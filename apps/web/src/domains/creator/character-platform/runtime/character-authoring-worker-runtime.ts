import {
  CHARACTER_AUTHORING_WORKER_MAX_INPUT_BYTES,
  CHARACTER_AUTHORING_WORKER_MAX_OUTPUT_BYTES,
  CHARACTER_AUTHORING_WORKER_MAX_POINTS,
  characterAuthoringTaskPointCount,
  estimateCharacterAuthoringTaskBytes,
  type CharacterAuthoringWorkerMeshPayload,
  type CharacterAuthoringWorkerResultPayload,
  type CharacterAuthoringWorkerTask,
} from "./character-authoring-worker-protocol";
import {
  migrateCharacterDocumentV2ToV3,
  validateCharacterDocumentV3,
} from "../document/character-document-document";
import {
  buildCharacterGroomRibbon,
  resampleCharacterGroomGuide,
} from "../groom/character-groom-document";
import { buildCharacterGeometryStrokeMesh } from "../surface-ink/character-geometry-stroke";

export class CharacterAuthoringWorkerRuntimeError extends Error {
  constructor(
    readonly code: "input-too-large" | "output-too-large" | "point-budget-exceeded" | "task-failed",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "CharacterAuthoringWorkerRuntimeError";
  }
}

function meshPayload(mesh: {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}): CharacterAuthoringWorkerMeshPayload {
  const vertexCount = mesh.positions.length / 3;
  const triangleCount = mesh.indices.length / 3;
  const byteLength = mesh.positions.byteLength + mesh.normals.byteLength
    + mesh.uvs.byteLength + mesh.indices.byteLength;
  if (!Number.isSafeInteger(vertexCount) || vertexCount <= 0
    || !Number.isSafeInteger(triangleCount) || triangleCount < 0) {
    throw new CharacterAuthoringWorkerRuntimeError("task-failed", "3D 파생 메시의 크기가 올바르지 않아요.");
  }
  if (byteLength <= 0 || byteLength > CHARACTER_AUTHORING_WORKER_MAX_OUTPUT_BYTES) {
    throw new CharacterAuthoringWorkerRuntimeError("output-too-large", "3D 파생 메시가 Worker 출력 한도를 넘었어요.");
  }
  return Object.freeze({
    kind: "mesh" as const,
    vertexCount,
    triangleCount,
    byteLength,
    positions: mesh.positions.buffer.slice(
      mesh.positions.byteOffset,
      mesh.positions.byteOffset + mesh.positions.byteLength,
    ) as ArrayBuffer,
    normals: mesh.normals.buffer.slice(
      mesh.normals.byteOffset,
      mesh.normals.byteOffset + mesh.normals.byteLength,
    ) as ArrayBuffer,
    uvs: mesh.uvs.buffer.slice(
      mesh.uvs.byteOffset,
      mesh.uvs.byteOffset + mesh.uvs.byteLength,
    ) as ArrayBuffer,
    indices: mesh.indices.buffer.slice(
      mesh.indices.byteOffset,
      mesh.indices.byteOffset + mesh.indices.byteLength,
    ) as ArrayBuffer,
  });
}

export function executeCharacterAuthoringTask(
  task: CharacterAuthoringWorkerTask,
): CharacterAuthoringWorkerResultPayload {
  const bytes = estimateCharacterAuthoringTaskBytes(task);
  if (bytes <= 0 || bytes > CHARACTER_AUTHORING_WORKER_MAX_INPUT_BYTES) {
    throw new CharacterAuthoringWorkerRuntimeError("input-too-large", "3D 저작 작업이 Worker 입력 한도를 넘었어요.");
  }
  if (characterAuthoringTaskPointCount(task) > CHARACTER_AUTHORING_WORKER_MAX_POINTS) {
    throw new CharacterAuthoringWorkerRuntimeError("point-budget-exceeded", "3D 저작 작업의 제어점 수가 안전 한도를 넘었어요.");
  }
  try {
    switch (task.kind) {
      case "migrate-document-v2":
        return Object.freeze({
          kind: "document-v3" as const,
          document: migrateCharacterDocumentV2ToV3(task.document),
        });
      case "validate-document-v3":
        return Object.freeze({
          kind: "document-v3" as const,
          document: validateCharacterDocumentV3(task.document),
        });
      case "resample-groom-guide": {
        let length = 0;
        for (let index = 1; index < task.guide.points.length; index += 1) {
          const previous = task.guide.points[index - 1];
          const current = task.guide.points[index];
          if (!previous || !current) continue;
          length += Math.hypot(...current.position.map((value, axis) => value - (previous.position[axis] ?? 0)));
        }
        // 재샘플 결과도 Groom 원본 문서의 2048점 한도 안에서 생성해야 한다.
        if (!Number.isFinite(length) || !Number.isFinite(task.spacing) || task.spacing <= 0
          || Math.ceil(length / task.spacing) + 1 > 2048) {
          throw new CharacterAuthoringWorkerRuntimeError("point-budget-exceeded", "재샘플 가이드가 2048점 한도를 넘어요. 간격을 늘려 다시 시도해 주세요.");
        }
        return Object.freeze({
          kind: "groom-guide" as const,
          guide: resampleCharacterGroomGuide(task.guide, task.spacing),
        });
      }
      case "build-groom-ribbon": {
        const samples = (task.guide.points.length - 1) * task.profile.segmentsPerSpan + 1;
        const vertexCount = samples * 2;
        const indexCount = Math.max(0, samples - 1) * 6;
        const outputBytes = vertexCount * (3 + 3 + 2) * Float32Array.BYTES_PER_ELEMENT
          + indexCount * Uint32Array.BYTES_PER_ELEMENT;
        if (!Number.isSafeInteger(samples) || samples <= 0 || samples > CHARACTER_AUTHORING_WORKER_MAX_POINTS) {
          throw new CharacterAuthoringWorkerRuntimeError("point-budget-exceeded", "Groom 곡선의 파생점 수가 안전 한도를 넘어요.");
        }
        if (outputBytes > CHARACTER_AUTHORING_WORKER_MAX_OUTPUT_BYTES) {
          throw new CharacterAuthoringWorkerRuntimeError("output-too-large", "Groom 파생 메시가 Worker 출력 한도를 넘어요.");
        }
        return meshPayload(buildCharacterGroomRibbon(task.guide, task.profile));
      }
      case "build-geometry-stroke":
        return meshPayload(buildCharacterGeometryStrokeMesh(task.stroke));
    }
  } catch (error) {
    if (error instanceof CharacterAuthoringWorkerRuntimeError) throw error;
    throw new CharacterAuthoringWorkerRuntimeError(
      "task-failed",
      error instanceof Error ? error.message : "3D 저작 Worker 작업을 실행하지 못했어요.",
      { cause: error },
    );
  }
}
