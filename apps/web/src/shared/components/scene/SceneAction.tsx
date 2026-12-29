import type { LucideIcon } from "lucide-react";

import { ActionIcon } from "../icons/ActionIcon";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import "./scene.css";

export interface SceneActionSpec {
  readonly label: string;
  readonly icon?: LucideIcon;
  readonly to?: string;
  /** 앱 밖 주소나 파일. */
  readonly href?: string;
  readonly onSelect?: () => void;
  readonly disabled?: boolean;
}

export interface SceneActionProps extends SceneActionSpec {
  /** fill은 화면에 하나만 쓴다. */
  readonly tone?: "fill" | "line";
  readonly className?: string;
}

/** 이 화면에서 할 일 하나. */
export function SceneAction({ label, icon: Icon, to, href, onSelect, disabled, tone = "fill", className }: SceneActionProps) {
  const classes = cn("scene-action", className);
  const body = (
    <>
      {Icon ? <ActionIcon icon={Icon} /> : null}
      <span>{label}</span>
    </>
  );
  if (to && !disabled) return <Link href={to} className={classes} data-tone={tone} onClick={onSelect}>{body}</Link>;
  if (href && !disabled) return <a href={href} className={classes} data-tone={tone} onClick={onSelect}>{body}</a>;
  return <button type="button" className={classes} data-tone={tone} onClick={onSelect} disabled={disabled}>{body}</button>;
}
