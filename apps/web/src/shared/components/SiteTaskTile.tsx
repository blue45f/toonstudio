import { BookOpen, Compass, LayoutGrid, Mountain, Palette, Send, Users, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { SpectrumNavIcon, type SpectrumNavDomain } from "./icons/SpectrumNavIcon";
import { PictureTile } from "./scene/PictureTile";
import type { SceneId } from "./scene/scene-media";
import { siteNavigationText, type SiteNavigationGroup, type SiteNavigationLocale } from "./site-navigation";

/** 전체 메뉴와 전체 기능에서 같은 그림과 같은 이름으로 목적지를 찾는다. */
const TASKS: Readonly<Partial<Record<string, {
  readonly ko: string;
  readonly en: string;
  readonly plate: string;
  readonly fallback: SceneId;
}>>> = {
  create: { ko: "그리기·쓰기", en: "Draw & write", plate: "ink-pen", fallback: "draw" },
  stage3d: { ko: "3D 연출", en: "3D stage", plate: "pose", fallback: "figure" },
  publish: { ko: "연재·팀", en: "Publish", plate: "calendar", fallback: "wall" },
  grow: { ko: "소재·배움", en: "Tools & lessons", plate: "palette", fallback: "cabinet" },
  discover: { ko: "작품", en: "Read", plate: "open-book", fallback: "shelf" },
  connect: { ko: "커뮤니티", en: "Community", plate: "conversation", fallback: "together" },
};

function siteTaskArtwork(id: string): string | undefined {
  const task = TASKS[id];
  return task ? `/brand/ink-tide/navigation/${task.plate}.webp` : undefined;
}

export function SiteTaskTile({ group, locale, current, onSelect, to }: {
  readonly group: SiteNavigationGroup;
  readonly locale: SiteNavigationLocale;
  readonly current?: boolean;
  readonly onSelect?: () => void;
  readonly to?: string;
}) {
  const bt = useBilingual("site-menu-destinations");
  const [failed, setFailed] = useState(false);
  const task = TASKS[group.id];
  const title = siteNavigationText(group.label, locale);
  const label = task ? bt(task.ko, task.en) : title;
  const description = [
    current && bt("지금 여기", "You are here"),
    title !== label && title,
    siteNavigationText(group.description, locale),
  ].filter(Boolean).join(". ");
  return (
    <PictureTile
      label={label}
      description={description}
      ratio="photo"
      scene={!task || failed ? task?.fallback ?? "map" : undefined}
      art={task && (
        <img
          alt="" width={448} height={336} decoding="async"
          src={siteTaskArtwork(group.id)}
          onError={() => setFailed(true)}
        />
      )}
      onSelect={onSelect}
      to={to}
    />
  );
}

const TASK_PICTOGRAMS: Readonly<Partial<Record<string, LucideIcon>>> = {
  create: Palette,
  stage3d: Mountain,
  publish: Send,
  grow: BookOpen,
  discover: Compass,
  connect: Users,
};

/** 타일에서 고른 그림을 이동한 묶음의 제목 옆에도 둔다. */
export function SitePurposeGraphic({ group, spectrumDomain }: {
  readonly group: SiteNavigationGroup;
  readonly spectrumDomain?: SpectrumNavDomain;
}) {
  const Icon = TASK_PICTOGRAMS[group.id] ?? LayoutGrid;
  const imageSrc = siteTaskArtwork(group.id);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (imageSrc && failedSrc !== imageSrc) {
    return (
      <span
        className="spectrum-duotone-icon spectrum-nav-badge site-purpose-graphic overflow-hidden"
        data-spectrum-domain={spectrumDomain}
        data-icon-scale="md"
        aria-hidden="true"
      >
        <img
          src={imageSrc}
          alt=""
          aria-hidden="true"
          width={448}
          height={336}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(imageSrc)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  return (
    <SpectrumNavIcon
      id={group.id === "stage3d" ? "bg3d" : group.id}
      fallbackIcon={Icon}
      domain={spectrumDomain}
      size={20}
      strokeWidth={1.65}
      badge
      badgeClassName="site-purpose-graphic"
    />
  );
}
