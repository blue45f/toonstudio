/**
 * 내용을 한 장으로 합친 뒤 그 한 장을 바탕에 얹는 폴더.
 *
 * Studio의 레이어 그룹은 한 겹이고 서로 품지 않는다. 클립 스튜디오와 포토샵의 폴더는 여러 겹이고, 폴더에 합성 모드와 불투명도를 걸거나 폴더를 다른
 * 레이어에 클리핑할 수 있다. 그래서 그룹마다 자기를 감싼 폴더를 바깥부터 적고, 같은 폴더에 든 그룹끼리는 같은 `id`를 적는다.
 */
export interface StudioCompositeFolder {
  readonly id: string;
  /** 완성한 한 장을 얹을 합성 모드. 적지 않으면 일반 합성이다. */
  readonly blendMode?: string;
  /** 완성한 한 장의 불투명도(0~1). 적지 않으면 1이다. */
  readonly opacity?: number;
  /** 완성한 한 장을 바로 아래에 놓인 것의 모양으로 자르는지. */
  readonly clipBelow?: boolean;
}

/** 한 그룹이 적을 수 있는 폴더의 겹 수. 그룹 하나를 실시간으로 주고받는 2KiB 안에 이름과 함께 들어간다. */
export const STUDIO_COMPOSITE_PATH_MAX_DEPTH = 8;
/** 그룹의 합성 폴더를 읽는 편집기가 알리는 기능 이름. 모르는 편집기는 이 목록이 적힌 그룹을 통째로 잃는다. */
export const STUDIO_COMPOSITE_FOLDER_CAPABILITY = "layer-composite-folder.v1";

const FIELDS: ReadonlyMap<string, (value: unknown) => boolean> = new Map([
  ["id", (value: unknown) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u.test(value)],
  ["blendMode", (value: unknown) => typeof value === "string" && /^[a-z][a-z-]{0,31}$/u.test(value)],
  ["opacity", (value: unknown) => typeof value === "number" && value >= 0 && value <= 1],
  ["clipBelow", (value: unknown) => typeof value === "boolean"],
]);

function isStudioCompositeFolder(value: unknown): value is StudioCompositeFolder {
  return typeof value === "object" && value !== null && !Array.isArray(value) && "id" in value
    && Object.entries(value).every(([key, field]) => FIELDS.get(key)?.(field) === true);
}

/** 그룹에 적을 수 있는 폴더 목록인지. 저장본과 실시간 변경처럼 밖에서 온 값을 받을 때 쓴다. */
export function isStudioCompositePath(value: unknown): value is readonly StudioCompositeFolder[] {
  return Array.isArray(value) && value.length > 0 && value.length <= STUDIO_COMPOSITE_PATH_MAX_DEPTH
    && value.every(isStudioCompositeFolder) && new Set(value.map(({ id }) => id)).size === value.length;
}

/** 두 폴더 목록이 같은 내용인지. 실시간으로 받은 목록은 내용이 같아도 늘 다른 객체다. */
export function isSameStudioCompositePath(
  left: readonly StudioCompositeFolder[] | undefined, right: readonly StudioCompositeFolder[] | undefined,
): boolean {
  if (left === right) return true;
  return left !== undefined && left.length === right?.length && left.every((folder, index) => {
    const other = right[index];
    return other !== undefined && folder.id === other.id && folder.blendMode === other.blendMode
      && folder.opacity === other.opacity && folder.clipBelow === other.clipBelow;
  });
}
