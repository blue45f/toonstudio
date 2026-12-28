/** 선택한 공급자에 원본을 제출한다. 잔액 부족 시 명시적으로 허용한 로컬 미리보기만 합성한다. */

import { appendFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  readVarcoReference,
  requireApiKey,
  studioMeshPlan,
  validatePolygonCount,
  type VarcoReference,
  submitStudioMesh,
  validatedTaskId,
  submitNcImage,
  type Varco3dResolvedConfig,
} from "./varco3d-runtime.mts";
import { synthesizeDeterministicGlb } from "./varco3d-worldbuild-glb-mesh.mts";

export { synthesizeDeterministicGlb };

export type WebtoonUniverseId =
  | "school-romance"
  | "romance-fantasy-palace"
  | "murim-martial-courtyard"
  | "modern-office-noir"
  | "hunter-dungeon-altar"
  | "cyberpunk-neon-alley"
  | "medical-drama-ward"
  | "daily-cafe-street";

export interface Varco3dWorldbuildAssetSpec {
  readonly id: string;
  readonly universeId: WebtoonUniverseId;
  readonly category: "background-prop" | "character-part";
  readonly labelKo: string;
  readonly descriptionKo: string;
  readonly targetFaceCount: number;
  readonly faceType: "tri" | "quad";
  readonly boundingBoxMeters: readonly [number, number, number];
  readonly primaryColorHex: string;
  readonly secondaryColorHex: string;
  readonly bg3dSlotId?: string;
  readonly shaperTargetSlot?: "hair" | "accessories" | "top" | "bottom" | "shoes";
}

export const VARCO3D_WEBTOON_WORLDBUILD_MANIFEST: readonly Varco3dWorldbuildAssetSpec[] =
  Object.freeze([
    {
      id: "classroom-podium-desk",
      universeId: "school-romance",
      category: "background-prop",
      labelKo: "학원물 교탁 & 출석부 세트",
      descriptionKo: "학원 로맨스 교실 전면 중앙에 배치되는 원목 교탁과 마이크 프리셋",
      targetFaceCount: 120_000,
      faceType: "quad",
      boundingBoxMeters: [1.2, 0.95, 0.65],
      primaryColorHex: "#c99b68",
      secondaryColorHex: "#4a3828",
      bg3dSlotId: "prop-podium",
    },
    {
      id: "rofan-golden-throne",
      universeId: "romance-fantasy-palace",
      category: "background-prop",
      labelKo: "로판 황실 벨벳 권좌",
      descriptionKo: "로맨스 판타지 알현실 단상 중앙에 놓이는 금장 벨벳 왕좌",
      targetFaceCount: 250_000,
      faceType: "quad",
      boundingBoxMeters: [1.4, 2.1, 1.1],
      primaryColorHex: "#d4af37",
      secondaryColorHex: "#7b1e3a",
      bg3dSlotId: "prop-throne",
    },
    {
      id: "murim-sword-rack",
      universeId: "murim-martial-courtyard",
      category: "background-prop",
      labelKo: "무협 문파 흑단 검걸이대",
      descriptionKo: "무림 연무장 가장자리에 배치되는 흑단목 다단 병장기 거치대",
      targetFaceCount: 140_000,
      faceType: "quad",
      boundingBoxMeters: [1.5, 1.35, 0.45],
      primaryColorHex: "#3e2a1e",
      secondaryColorHex: "#9aa5b1",
      bg3dSlotId: "prop-weapon-rack",
    },
    {
      id: "noir-neon-streetlamp",
      universeId: "modern-office-noir",
      category: "background-prop",
      labelKo: "현대 느와르 주철 가로등",
      descriptionKo: "비 내리는 느와르 골목과 오피스 빌딩 앞을 비추는 주철 가로등",
      targetFaceCount: 110_000,
      faceType: "tri",
      boundingBoxMeters: [0.6, 3.4, 0.6],
      primaryColorHex: "#252a34",
      secondaryColorHex: "#f7d794",
      bg3dSlotId: "prop-streetlamp",
    },
    {
      id: "hunter-awakening-altar",
      universeId: "hunter-dungeon-altar",
      category: "background-prop",
      labelKo: "헌터 던전 마석 각성 제단",
      descriptionKo: "보스룸 중앙에서 푸른 마력광을 내뿜는 고대 각성 오벨리스크 제단",
      targetFaceCount: 280_000,
      faceType: "tri",
      boundingBoxMeters: [2.2, 2.8, 2.2],
      primaryColorHex: "#3b82f6",
      secondaryColorHex: "#1e293b",
      bg3dSlotId: "prop-altar",
    },
    {
      id: "cyberpunk-holo-kiosk",
      universeId: "cyberpunk-neon-alley",
      category: "background-prop",
      labelKo: "사이버펑크 홀로그램 단말기",
      descriptionKo: "네온 골목 벽면에 설치된 마젠타·시안 홀로그램 자판기 키오스크",
      targetFaceCount: 160_000,
      faceType: "quad",
      boundingBoxMeters: [1.1, 2.0, 0.75],
      primaryColorHex: "#ec4899",
      secondaryColorHex: "#06b6d4",
      bg3dSlotId: "prop-kiosk",
    },
    {
      id: "medical-iv-monitor",
      universeId: "medical-drama-ward",
      category: "background-prop",
      labelKo: "메디컬 중환자 바이탈 모니터",
      descriptionKo: "병동 침대 옆에 배치되는 이동식 수액 폴대 및 심전도 모니터 카트",
      targetFaceCount: 130_000,
      faceType: "quad",
      boundingBoxMeters: [0.65, 1.65, 0.65],
      primaryColorHex: "#e2e8f0",
      secondaryColorHex: "#14b8a6",
      bg3dSlotId: "prop-medical-cart",
    },
    {
      id: "cafe-espresso-bar",
      universeId: "daily-cafe-street",
      category: "background-prop",
      labelKo: "일상물 에스프레소 머신 카운터",
      descriptionKo: "따뜻한 우드톤 카페 카운터 위에 놓이는 2그룹 에스프레소 머신",
      targetFaceCount: 150_000,
      faceType: "quad",
      boundingBoxMeters: [1.8, 1.15, 0.8],
      primaryColorHex: "#b48a64",
      secondaryColorHex: "#d1d5db",
      bg3dSlotId: "prop-cafe-counter",
    },
    {
      id: "shaper-rofan-tiara",
      universeId: "romance-fantasy-palace",
      category: "character-part",
      labelKo: "로판 황녀 루비 티아라",
      descriptionKo: "3D 캐릭터 셰이퍼 및 캐릭터 랩 정수리(head-top) 앵커에 장착되는 왕관 파츠",
      targetFaceCount: 90_000,
      faceType: "quad",
      boundingBoxMeters: [0.18, 0.09, 0.18],
      primaryColorHex: "#eab308",
      secondaryColorHex: "#e11d48",
      shaperTargetSlot: "accessories",
    },
    {
      id: "shaper-murim-jade-sword",
      universeId: "murim-martial-courtyard",
      category: "character-part",
      labelKo: "무협 청옥 검패 & 장검",
      descriptionKo: "3D 캐릭터 셰이퍼 허리(waist)·오른손(hand-r) 앵커에 결합되는 무림 장검 파츠",
      targetFaceCount: 100_000,
      faceType: "quad",
      boundingBoxMeters: [0.12, 1.05, 0.06],
      primaryColorHex: "#10b981",
      secondaryColorHex: "#1f2937",
      shaperTargetSlot: "accessories",
    },
    {
      id: "shaper-hunter-mana-gauntlet",
      universeId: "hunter-dungeon-altar",
      category: "character-part",
      labelKo: "헌터 S급 마나 건틀릿",
      descriptionKo: "3D 캐릭터 셰이퍼 손목(wrist-r) 앵커에 결합되는 각성자 전투 건틀릿",
      targetFaceCount: 110_000,
      faceType: "tri",
      boundingBoxMeters: [0.16, 0.32, 0.16],
      primaryColorHex: "#3b82f6",
      secondaryColorHex: "#0f172a",
      shaperTargetSlot: "accessories",
    },
    {
      id: "shaper-cyber-visor",
      universeId: "cyberpunk-neon-alley",
      category: "character-part",
      labelKo: "사이버펑크 네온 AR 바이저",
      descriptionKo: "3D 캐릭터 셰이퍼 얼굴(face) 앵커에 결합되는 홀로그램 고글 바이저",
      targetFaceCount: 85_000,
      faceType: "quad",
      boundingBoxMeters: [0.19, 0.07, 0.14],
      primaryColorHex: "#06b6d4",
      secondaryColorHex: "#ec4899",
      shaperTargetSlot: "accessories",
    },
  ]);

const DIRECTIONS = ["front", "back", "left", "right"] as const;

function listReferences(directory?: string): string[] {
  if (!directory || !existsSync(directory)) return [];
  try {
    return readdirSync(directory);
  } catch {
    throw new Error("참고 사진 폴더를 열 수 없습니다. --reference-dir을 확인하세요.");
  }
}

function readAssetViews(directory: string, names: string[], id: string) {
  const paths = new Map<string, string>();
  for (const name of names) {
    const direction = /^(front|back|left|right)\.(?:png|jpe?g|webp)$/iu.exec(name.slice(id.length + 1))?.[1]?.toLowerCase();
    if (!direction || paths.has(direction)) throw new Error("참고 사진의 방향 또는 형식이 올바르지 않습니다.");
    paths.set(direction, join(directory, name));
  }
  const images: Record<string, Uint8Array> = {};
  let front: VarcoReference | undefined;
  for (const direction of DIRECTIONS) {
    const path = paths.get(direction);
    if (!path) continue;
    const photo = readVarcoReference(path);
    images[direction] = photo.bytes;
    if (direction === "front") front = photo;
  }
  if (!front) throw new Error("정면 참고 사진이 필요합니다.");
  return { front, images };
}

function writeBatchFile(path: string, data: string | Buffer) {
  try {
    writeFileSync(path, data, { flag: "wx", mode: 0o600, flush: true });
  } catch {
    throw new Error("배치 파일을 저장할 수 없습니다. 출력 폴더와 기존 작업을 확인하세요.");
  }
}

export interface WorldbuildAssetResult {
  readonly id: string;
  readonly universeId: WebtoonUniverseId;
  readonly category: "background-prop" | "character-part";
  readonly labelKo: string;
  readonly targetFaceCount: number;
  readonly status: "submitted-varco-api" | "local-preview" | "planned-dry-run" | "submission-failed" | "credits-exhausted";
  readonly providerAttempted: "nc-openapi" | "studio" | "none";
  readonly httpStatusCode: number | null;
  readonly taskUuid: string | null;
  readonly glbPath: string | null;
  readonly bytesWritten: number;
}

export interface RunVarco3dWorldbuildOptions {
  readonly config: Varco3dResolvedConfig;
  readonly outputDir: string;
  readonly referenceDir?: string;
  readonly universeFilter?: string;
  readonly limit?: number;
  readonly confirm: boolean;
  readonly allowLocalFallback?: boolean;
  readonly provider?: "nc-openapi" | "studio";
  readonly fetchImpl?: typeof fetch;
}

export function isHttpCreditsExhausted(
  statusCode: number,
  payload: Readonly<Record<string, unknown>>,
): boolean {
  if (statusCode === 402 || payload.statusCode === 402) return true;
  const error = payload.error;
  if (error && typeof error === "object" && "code" in error && error.code === "INSUFFICIENT_POINT") return true;
  return /no available credits/iu.test(String(error ?? payload.message ?? ""));
}

export async function runVarco3dWorldbuildBatch(
  options: RunVarco3dWorldbuildOptions,
): Promise<{
  readonly exitCode: number;
  readonly output: Record<string, unknown>;
}> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const provider = options.provider ?? "nc-openapi";
  const outputDir = resolve(options.outputDir);
  const filtered = VARCO3D_WEBTOON_WORLDBUILD_MANIFEST.filter((item) =>
    options.universeFilter ? item.universeId === options.universeFilter : true,
  ).slice(0, options.limit ?? VARCO3D_WEBTOON_WORLDBUILD_MANIFEST.length);
  if (!filtered.length) throw new Error("대상 에셋이 없습니다. --universe와 --limit을 확인하세요.");

  function describeAsset(spec: Varco3dWorldbuildAssetSpec): WorldbuildAssetResult {
    return {
      id: spec.id, universeId: spec.universeId, category: spec.category, labelKo: spec.labelKo,
      targetFaceCount: provider === "studio" && spec.faceType === "quad"
        ? Math.min(100_000, spec.targetFaceCount) : spec.targetFaceCount,
      status: "planned-dry-run", providerAttempted: "none", httpStatusCode: null,
      taskUuid: null, glbPath: null, bytesWritten: 0,
    };
  }
  const allowLocalFallback = options.allowLocalFallback === true;
  const names = listReferences(options.referenceDir);
  const references = new Map<string, ReturnType<typeof readAssetViews>>();
  const missingAssetIds: string[] = [];
  const invalidAssetIds: string[] = [];
  // 첫 유료 요청 전에 전체 선택분을 확인한다. 파일명과 로컬 폴더는 출력하지 않는다.
  for (const spec of filtered) {
    const candidates = names.filter((name) => name.startsWith(`${spec.id}.`));
    if (!options.referenceDir || !candidates.length) {
      missingAssetIds.push(spec.id);
      continue;
    }
    try {
      const views = readAssetViews(options.referenceDir, candidates, spec.id);
      const polygonCount = describeAsset(spec).targetFaceCount;
      if (provider === "studio") {
        studioMeshPlan({ images: views.images, topology: spec.faceType, polygonCount });
      } else {
        if (candidates.length !== 1) throw new Error("NC는 정면 한 장만 지원합니다.");
        validatePolygonCount(String(polygonCount), provider);
      }
      references.set(spec.id, views);
    } catch {
      invalidAssetIds.push(spec.id);
    }
  }
  const plan = { provider, allowLocalFallback, totalAssets: filtered.length };
  if (!options.confirm || references.size !== filtered.length) {
    return {
      exitCode: options.confirm ? 1 : 0,
      output: {
        ...plan, dryRun: !options.confirm, readyCount: references.size, missingAssetIds, invalidAssetIds,
        ...(options.confirm ? { error: "참고 사진이 누락되었거나 올바르지 않아 어떤 작업도 제출하지 않았습니다." } : {}),
        note: "본인이 사용할 수 있는 참고 사진을 --reference-dir 아래 에셋 ID와 방향, 확장자를 마침표로 구분해 준비하세요. front가 필수이며 PNG·JPEG·WebP를 지원합니다. Studio 다중 사진은 back을 먼저 추가하고 left·right를 선택하세요.",
        assets: filtered.map(describeAsset),
      },
    };
  }

  if (!options.provider) throw new Error("배치 생성에 사용할 --provider를 명시하세요.");
  requireApiKey(options.config);
  const previewDir = join(outputDir, "local-preview");
  const manifestPath = join(outputDir, "worldbuild-manifest.json");
  if (existsSync(manifestPath) || filtered.some(({ id }) =>
    allowLocalFallback && existsSync(join(previewDir, `${id}.glb`)))) {
    throw new Error("기존 배치 파일이 있습니다. 비어 있는 --output-dir을 지정하세요.");
  }
  try {
    mkdirSync(allowLocalFallback ? previewDir : outputDir, { recursive: true });
  } catch {
    throw new Error("출력 폴더를 준비할 수 없습니다. --output-dir을 확인하세요.");
  }

  // 과금 전에 이 경로를 선점한다. 중단되더라도 접수된 작업 번호는 다음 제출 전에 남긴다.
  const journal = join(outputDir, "worldbuild-pending.jsonl");
  writeBatchFile(journal, JSON.stringify({ provider }) + "\n");
  if (existsSync(manifestPath)) {
    unlinkSync(journal);
    throw new Error("기존 배치 파일이 있습니다. 비어 있는 --output-dir을 지정하세요.");
  }
  function receipt(id: string, status: "submitting" | "submitted", taskUuid?: string) {
    try {
      appendFileSync(journal, JSON.stringify({ id, status, taskUuid }) + "\n", { flush: true });
    } catch {
      throw new Error("작업 번호를 기록하지 못해 제출을 멈췄습니다. 공급자 작업 목록을 확인하세요.");
    }
  }

  const assets: WorldbuildAssetResult[] = [];
  let creditsExhaustedAtAssetId: string | null = null;
  let creditsExhaustedHttpStatus: number | null = null;
  let failure: string | null = null;
  for (const spec of filtered) {
    const asset = describeAsset(spec);
    let providerAttempted: WorldbuildAssetResult["providerAttempted"] = "none";
    let httpStatusCode: number | null = null;
    if (!creditsExhaustedAtAssetId) {
      const { front, images } = references.get(spec.id)!;
      providerAttempted = provider;
      receipt(spec.id, "submitting");
      try {
        const response = provider === "studio"
          ? await submitStudioMesh(options.config, {
              images, topology: spec.faceType, polygonCount: asset.targetFaceCount,
            }, fetchImpl)
          : await submitNcImage(options.config, {
              target_face_type: spec.faceType, target_face_num: String(asset.targetFaceCount),
              generate_texture: "true", seed: "42",
            }, front, fetchImpl);
        const { statusCode, payload } = response;
        httpStatusCode = statusCode;
        if (isHttpCreditsExhausted(statusCode, payload)) {
          creditsExhaustedAtAssetId = spec.id;
          creditsExhaustedHttpStatus = statusCode;
        } else {
          if (statusCode >= 400) throw new Error("모델 제출 실패");
          const taskUuid = validatedTaskId(provider === "studio" ? payload.id : payload.requestId ?? payload.taskId);
          // 제출은 다운로드 완료와 다르다. 실제 작업 번호를 남기고 별도 파일로 합성하지 않는다.
          assets.push({ ...asset, providerAttempted, httpStatusCode, taskUuid, status: "submitted-varco-api" });
          receipt(spec.id, "submitted", taskUuid);
          continue;
        }
      } catch {
        failure = "제출 결과를 확인할 수 없어 배치를 중단했습니다. 재시도 전에 공급자 작업 목록을 확인하세요.";
        if (assets.at(-1)?.id !== spec.id) assets.push({ ...asset, providerAttempted, httpStatusCode, status: "submission-failed" });
        break;
      }
    }
    if (!allowLocalFallback) {
      failure = "공급자 포인트가 부족해 제출을 멈췄습니다. 잔여 한도를 확인하세요.";
      assets.push({ ...asset, providerAttempted, httpStatusCode, status: "credits-exhausted" });
      break;
    }
    const glbPath = join("local-preview", `${spec.id}.glb`);
    const bytes = synthesizeDeterministicGlb(spec);
    writeBatchFile(join(outputDir, glbPath), bytes);
    assets.push({ ...asset, status: "local-preview", providerAttempted, httpStatusCode, glbPath, bytesWritten: bytes.byteLength });
  }

  const summary = {
    ...plan, schemaVersion: 1, generatedAt: new Date().toISOString(),
    apiSubmittedCount: assets.filter((asset) => asset.status === "submitted-varco-api").length,
    fallbackSynthesizedCount: assets.filter((asset) => asset.status === "local-preview").length,
    creditsExhausted: creditsExhaustedAtAssetId !== null, creditsExhaustedAtAssetId, creditsExhaustedHttpStatus,
    ...(failure ? { error: failure } : {}),
    note: "제출한 작업은 wait로 완료를 확인한 뒤 download-glb로 저장하세요. local-preview는 로컬에서 합성한 미리보기입니다.",
    assets,
  };
  writeBatchFile(manifestPath, `${JSON.stringify(summary, null, 2)}\n`);
  unlinkSync(journal);
  return {
    exitCode: failure ? 1 : 0,
    output: { ...summary, assets: assets.map((asset) => ({ ...asset, glbPath: null })) },
  };
}
