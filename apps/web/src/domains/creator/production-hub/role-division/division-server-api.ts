import {
  DIVISION_LAYER_FOLDERS,
  DIVISION_SLICE_STATUSES,
  DIVISION_STAGE_CODES,
  type DivisionLayerFolder,
  type DivisionSliceStatus,
  type DivisionStageCode,
} from "@toonstudio/contracts/production-division";

import { api } from "@/platform/api";

/** 서버에 저장된 회차 컷 슬라이스 한 건. */
export interface DivisionServerSlice {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string;
  readonly stageCode: DivisionStageCode;
  readonly cutStart: number;
  readonly cutEnd: number;
  readonly allowedFolders: readonly DivisionLayerFolder[];
  readonly assigneeUserId: string | null;
  readonly status: DivisionSliceStatus;
  readonly leaseExpiresAt: string | null;
  readonly latestRevHash: string | null;
  readonly dueAt: string | null;
  readonly updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * 서버 응답을 화면이 믿을 수 있는 모양으로 좁힌다.
 * 계약과 다른 행은 버리고, 목록 자체가 없으면 오류로 알린다.
 */
export function parseDivisionServerSlices(value: unknown): readonly DivisionServerSlice[] {
  if (!isRecord(value) || !Array.isArray(value.slices)) {
    throw new Error("서버 슬라이스 목록을 확인하지 못했어요.");
  }
  return value.slices.flatMap((entry): DivisionServerSlice[] => {
    if (!isRecord(entry)) return [];
    if (
      typeof entry.id !== "string"
      || typeof entry.projectId !== "string"
      || typeof entry.episodeId !== "string"
      || !isOneOf(DIVISION_STAGE_CODES, entry.stageCode)
      || !isOneOf(DIVISION_SLICE_STATUSES, entry.status)
      || !Number.isSafeInteger(entry.cutStart)
      || !Number.isSafeInteger(entry.cutEnd)
      || typeof entry.updatedAt !== "string"
    ) {
      return [];
    }
    const allowedFolders = Array.isArray(entry.allowedFolders)
      ? entry.allowedFolders.filter((folder): folder is DivisionLayerFolder =>
          isOneOf(DIVISION_LAYER_FOLDERS, folder),
        )
      : [];
    return [{
      id: entry.id,
      projectId: entry.projectId,
      episodeId: entry.episodeId,
      stageCode: entry.stageCode,
      cutStart: entry.cutStart as number,
      cutEnd: entry.cutEnd as number,
      allowedFolders,
      assigneeUserId: nullableText(entry.assigneeUserId),
      status: entry.status,
      leaseExpiresAt: nullableText(entry.leaseExpiresAt),
      latestRevHash: nullableText(entry.latestRevHash),
      dueAt: nullableText(entry.dueAt),
      updatedAt: entry.updatedAt,
    }];
  });
}

export async function fetchDivisionServerSlices(
  projectId: string,
  episodeId: string,
): Promise<readonly DivisionServerSlice[]> {
  const body = await api.get<unknown>(
    `/production/projects/${encodeURIComponent(projectId)}/episodes/${encodeURIComponent(episodeId)}/slices`,
  );
  return parseDivisionServerSlices(body);
}

export async function transitionDivisionServerSlice(
  sliceId: string,
  toStatus: DivisionSliceStatus,
): Promise<DivisionServerSlice> {
  const body = await api.post<unknown>(
    `/production/slices/${encodeURIComponent(sliceId)}/transition`,
    { toStatus },
  );
  const [slice] = parseDivisionServerSlices({
    slices: isRecord(body) ? [body.slice] : [],
  });
  if (!slice) throw new Error("바뀐 슬라이스 상태를 확인하지 못했어요.");
  return slice;
}
