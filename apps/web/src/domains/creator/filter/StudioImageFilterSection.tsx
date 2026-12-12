import type { ComponentType } from "react";

import type { ImageEl } from "../studio-element-model";

export interface ImageFilterSectionProps {
  readonly selected: ImageEl;
  readonly onPatch: (patch: Partial<ImageEl>) => void;
}

type FilterValue<K extends keyof ImageEl> = NonNullable<ImageEl[K]> & object;

interface FilterPanelProps<T> {
  readonly value: T;
  readonly onPatch: (patch: Partial<T>) => void;
  readonly onApplyPreset: (preset: T) => void;
  readonly onReset: () => void;
}

/** 패널이 쓰는 정규화 함수를 같은 청크에서 연결해 서랍을 펼칠 때 엔진을 따로 요청하지 않는다. */
export function StudioImageFilterSection<K extends keyof ImageEl>({
  field,
  panel: Panel,
  normalize,
  isIdentity,
  selected,
  onPatch,
}: ImageFilterSectionProps & {
  field: K;
  panel: ComponentType<FilterPanelProps<FilterValue<K>>>;
  normalize: (input: ImageEl[K] | Partial<FilterValue<K>>) => FilterValue<K>;
  isIdentity?: (value: FilterValue<K>) => boolean;
}) {
  const value = normalize(selected[field]);
  function apply(next: FilterValue<K> | undefined) {
    const change: Partial<ImageEl> = {};
    change[field] = next !== undefined && isIdentity?.(next) ? undefined : next;
    onPatch(change);
  }
  return (
    <Panel
      value={value}
      onPatch={(patch) => apply(normalize({ ...value, ...patch }))}
      onApplyPreset={apply}
      onReset={() => apply(undefined)}
    />
  );
}
