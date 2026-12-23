import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { siteTabId } from "@/domains/legal/public/site-tabs";

export interface ResearchArea<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly badge?: number | string;
  /** 목록에서 이름보다 먼저 읽히는 그림. */
  readonly scene?: SceneId;
}

/**
 * 네 칸이 넘는 작업 영역을 이름표 단추 하나로 고른다. 개수는 목록 안에서만 보인다.
 * 패널은 SiteTabPanel 그대로라, 패널 이름이 될 숨은 이름표를 같은 id로 남긴다.
 */
export function ResearchAreaMenu<T extends string>({ areas, value, onChange, label, idPrefix }: {
  readonly areas: readonly ResearchArea<T>[];
  readonly value: T;
  readonly onChange: (next: T) => void;
  readonly label: string;
  readonly idPrefix: string;
}) {
  const current = areas.find((area) => area.id === value);
  return (
    <div className="flex">
      {areas.map((area) => <span key={area.id} id={siteTabId(idPrefix, area.id)} hidden>{area.label}</span>)}
      <MoreMenu
        label={`${label}: ${current?.label ?? ""}`}
        text={current?.label}
        items={areas.map((area) => ({
          id: area.id,
          label: area.badge == null ? area.label : `${area.label} ${area.badge}`,
          scene: area.scene,
          active: area.id === value,
          onSelect: () => onChange(area.id),
        }))}
      />
    </div>
  );
}
