import { Check } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { ScenePanel } from "./ScenePanel";
import type { SceneRatio } from "./ScenePanel";
import type { SceneId } from "./scene-media";
import { plainText } from "./spoken-name";
import "./scene.css";

export interface PictureTileProps {
  /** 2~6자. 그림이 말하지 못한 것만. */
  readonly label: string;
  readonly scene?: SceneId;
  /** 장면 대신 직접 그린 그림·도표·실제 표지. */
  readonly art?: ReactNode;
  readonly ratio?: Exclude<SceneRatio, "fill">;
  readonly to?: string;
  readonly href?: string;
  readonly onSelect?: () => void;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  /** 이름표 곁의 숫자나 상태 하나. */
  readonly note?: ReactNode;
  /** 화면 읽기에 더 자세히 알려야 할 때. */
  readonly description?: string;
  readonly className?: string;
}

/** 그림 한 칸과 이름표. 가리키면 별색 판이 어긋나며 들리고, 누르면 찍히듯 내려앉는다. */
export function PictureTile({
  label, scene, art, ratio = "photo", to, href, onSelect, selected, disabled, note, description, className,
}: PictureTileProps) {
  const classes = cn("picture-tile", className);
  const shown = `${label} ${plainText(note)}`.trim();
  const name = description ? { "aria-label": `${shown}. ${description}` } : {};
  const body = (
    <>
      <span className="picture-tile__art" data-ratio={ratio}>
        {scene ? <ScenePanel scene={scene} ratio={ratio} playback="hover" decorative /> : art}
        {selected ? <span className="picture-tile__check" aria-hidden="true"><Check size={18} strokeWidth={3} /></span> : null}
      </span>
      <span className="picture-tile__label">
        <span>{label}</span>
        {/* 사이 빈칸은 화면에는 안 보이고, 이름과 수를 두 낱말로 읽게 한다. */}
        {note === undefined || note === null ? null : <>{" "}<span className="picture-tile__note">{note}</span></>}
      </span>
    </>
  );
  if (to && !disabled) return <Link href={to} className={classes} onClick={onSelect} {...name}>{body}</Link>;
  if (href && !disabled) return <a href={href} className={classes} onClick={onSelect} {...name}>{body}</a>;
  return (
    <button type="button" className={classes} onClick={onSelect} disabled={disabled}
      {...(selected === undefined ? {} : { "aria-pressed": selected })} {...name}>
      {body}
    </button>
  );
}

export interface PictureGridProps {
  readonly children: ReactNode;
  /** 타일 하나의 최소 너비. */
  readonly min?: string;
  /** row는 폰에서 옆으로 밀어 본다. */
  readonly flow?: "grid" | "row";
  readonly label?: string;
  readonly className?: string;
}

export function PictureGrid({ children, min = "9rem", flow = "grid", label, className }: PictureGridProps) {
  return (
    <div className={cn("picture-grid", className)} data-flow={flow} style={{ "--picture-min": min } as CSSProperties}
      {...(label ? { role: "group", "aria-label": label } : {})}>
      {children}
    </div>
  );
}
