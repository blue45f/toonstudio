import type { StudioCommandExecutionMenuItem } from "../hardware/command-execution-registry";
import type { StudioToolHintSpec } from "../studio-tool-hints";
import type { LucideIcon } from "lucide-react";

export type StudioMainMenuHintKey =
  | "color-vision:none"
  | "color-vision:grayscale"
  | "color-vision:protanopia"
  | "color-vision:deuteranopia"
  | "color-vision:tritanopia";

export interface StudioMainMenuItem {
  id: string;
  label: string;
  /** English fallback for newly introduced rows before every locale pack gains a dedicated key. */
  labelEn?: string;
  /**
   * `CommandId` in `studio-command-catalog.ts` this item dispatches. Menu items
   * reference the catalog instead of declaring a second command surface; the
   * `onSelect` closure stays the host-supplied execution path until the registry
   * absorbs it (see `docs/rewrite/command-consolidation-plan.md` §3-2).
   */
  commandId?: string;
  /**
   * `<group>/<item>` the item was declared under before the §15.3 regroup.
   * Localization and disabled-reason lookups use this instead of the live group,
   * so relocating an item cannot silently change its copy in 75 locale packs.
   */
  legacyPath?: string;
  shortcut?: string;
  icon?: LucideIcon;
  hint?: StudioToolHintSpec;
  /** Resolves rich copy inside the lazily loaded menu instead of the eager Studio graph. */
  hintKey?: StudioMainMenuHintKey;
  /** State for non-destructive view toggles such as canvas flip and grayscale preview. */
  checked?: boolean;
  /** Checked menu items default to checkbox semantics; exclusive choices use radio semantics. */
  selectionRole?: "checkbox" | "radio";
  disabled?: boolean;
  unavailableReason?: string;
  danger?: boolean;
  separatorAfter?: boolean;
  /**
   * Explicit opt-in for a reviewed command outside the execution registry's reversible
   * tool/view/navigation policy. Save, publish, delete and other consequential commands
   * must never become executable merely because they gained a menu row. Both automatic
   * safe rows and opted-in rows reuse this item's `onSelect` closure, so menu and search
   * cannot drift into two implementations.
   */
  searchActivation?: "execute";
  /**
   * Caption drawn above this row when a workflow composite presents rows
   * from several catalogue groups. Set by `studio-main-menu-presentation.ts`,
   * never by item modules — the catalogue does not know how it is presented.
   */
  sectionLabel?: string;
  /**
   * Canonical catalogue group (`<group>` of the item's `<group>/<item>`
   * native id) this row came from. Stamped by
   * `studio-main-menu-presentation.ts` when it folds source groups into a
   * workflow composite; standalone groups leave it unset and consumers fall
   * back to the presented group id. The menubar density fold reads it to
   * resolve the row's tier and the advanced-section boundary — item
   * modules never set it, for the same reason as `sectionLabel`.
   */
  sourceGroupId?: string;
  /**
   * Selecting this row keeps the dropdown open instead of closing it.
   * Reserved for disclosure rows (the density fold's "고급 도구 펼치기"
   * toggle) whose whole purpose is to change what the open menu shows.
   */
  keepOpenOnSelect?: boolean;
  /** Disclosure state for `keepOpenOnSelect` rows; rendered as `aria-expanded`. */
  expanded?: boolean;
  /**
   * 메뉴 목록에는 그리지 않는 행. 명령 검색(⌘K·F1)과 폰 더보기는 같은 행을 그대로 받아 계속 실행한다.
   * 투영이 이 필드를 버리면 보이는 쪽으로 남는다(숨김이 기능을 잃게 만들지 않는다).
   */
  hidden?: true;
  onSelect: () => void;
}

export interface StudioMainMenuGroup {
  id: string;
  label: string;
  /**
   * Locale key to use for the group label instead of the id-derived one. Set for
   * groups the §15.3 regroup renamed (draw → brush) so shipped translations keep
   * resolving.
   */
  labelKey?: string;
  /** True when this menu group is a top-priority workflow group for the active creator role. */
  recommendedForRole?: boolean;
  items: readonly StudioMainMenuItem[];
  /** 저장된 명령 참조는 실행할 수 있지만 메뉴에는 표시하지 않는다. */
  legacyCommands?: readonly StudioCommandExecutionMenuItem[];
}

export interface StudioMainMenuProps {
  groups: readonly StudioMainMenuGroup[];
  /** First specialist extension group in the already-presented list. */
  specialistBoundaryGroupId?: string | null;
  /** Accessible name for primary or detached action menubars. */
  ariaLabel?: string;
  /** Primary owns the application menu lane; action menus live beside completion CTAs. */
  surface?: "primary" | "action";
  /** 여러 줄 메뉴에서는 옆 명령을 가리는 동작 미리보기를 열지 않는다. */
  presentation?: "bar" | "panel" | "quick";
  readonly renderGroupIcon?: (groupId: string) => import("react").ReactNode;
  className?: string;
}

type MenuSectionRow = { readonly item: StudioMainMenuItem; readonly index: number };
type MenuSection = { readonly label?: string; readonly rows: readonly MenuSectionRow[] };

/** 구역별 표시와 키보드 이동이 같은 원래 메뉴 인덱스를 공유한다. */
export function splitStudioMainMenuSections(
  items: readonly StudioMainMenuItem[],
): readonly MenuSection[] {
  const sections: { label?: string; rows: MenuSectionRow[] }[] = [];
  items.forEach((item, index) => {
    const current = sections.at(-1);
    if (!current || item.sectionLabel) {
      sections.push({
        ...(item.sectionLabel ? { label: item.sectionLabel } : {}),
        rows: [{ item, index }],
      });
      return;
    }
    current.rows.push({ item, index });
  });
  return sections;
}
