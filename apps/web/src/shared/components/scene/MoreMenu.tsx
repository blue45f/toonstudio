import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, MoreHorizontal, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { ActionIcon } from "../icons/ActionIcon";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { SCENE_NARROW } from "./scene-breakpoint";
import { sceneMedia } from "./scene-media";
import type { SceneId } from "./scene-media";
import { spokenName } from "./spoken-name";
import "./scene.css";

export interface MoreItem {
  /** 이름이 같은 항목이 둘이면 구분할 값. */
  readonly id?: string;
  readonly label: string;
  readonly icon?: LucideIcon;
  /** 장면 그림. 항목 절반 이상에 주면 목록이 그림판으로 열린다. */
  readonly scene?: SceneId;
  /** 하는 일이 다른 묶음의 이름. 한 줄 목록에서 바로 앞 항목과 다르면 사이에 선을 긋는다. */
  readonly group?: string;
  /** 긴 목록에서 묶음 첫 항목 앞에 표시할 번역된 제목. */
  readonly groupLabel?: string;
  readonly to?: string;
  readonly href?: string;
  readonly onSelect?: () => void;
  /** 고르면 다른 창이 열린다. 초점이 단추로 되돌아가지 않도록 메뉴가 사라진 뒤에 연다. */
  readonly opensPanel?: boolean;
  /** 현재 켜진 선택. */
  readonly active?: boolean;
  readonly danger?: boolean;
  readonly disabled?: boolean;
}

export interface MoreMenuProps {
  readonly label: string;
  readonly items: readonly MoreItem[];
  readonly icon?: LucideIcon;
  /** 단추에 보이는 이름. 주면 점 세 개 대신 이름표 모양이 된다. */
  readonly text?: string;
  readonly className?: string;
  /** 처음부터 열어 둔다. 메뉴를 받기 전에 이미 누른 경우에 쓴다. */
  readonly defaultOpen?: boolean;
}

/** 이만큼 끌어내리면 닫힌다. */
const CLOSE_DRAG = 72;

/**
 * 창을 여는 항목을 바로 부르면, 닫히는 메뉴가 초점을 단추로 되가져가 새 창이 Esc를 듣지 못한다.
 * 같은 쪽 안으로 가는 항목(#…)도 마찬가지라, 메뉴가 사라진 뒤 도착한 칸에 초점을 준다.
 */
function usePanelHandoff() {
  const trigger = useRef<HTMLButtonElement>(null);
  const pending = useRef<(() => void) | null>(null);
  const anchor = useRef<string | null>(null);
  const choose = (item: MoreItem) => {
    anchor.current = item.href?.startsWith("#") ? decodeURIComponent(item.href.slice(1)) : null;
    if (item.opensPanel && item.onSelect) pending.current = item.onSelect;
    else item.onSelect?.();
  };
  const onCloseAutoFocus = (event: Event) => {
    const open = pending.current;
    const target = anchor.current ? document.getElementById(anchor.current) : null;
    anchor.current = null;
    if (!open) {
      target?.focus({ preventScroll: true });
      if (target && document.activeElement === target) event.preventDefault();
      return;
    }
    pending.current = null;
    event.preventDefault();
    // 새 창이 열리기 전에 초점을 단추에 둔다. 창은 닫힐 때 이 자리로 초점을 돌려준다.
    trigger.current?.focus({ preventScroll: true });
    open();
  };
  return { trigger, choose, onCloseAutoFocus };
}

/** 그림이 둘 이상이고 항목의 절반 이상일 때만 그림판으로 연다. 한 화면에 다 들어오지 않을 만큼 많으면 한 줄 목록이 더 빨리 읽힌다. */
const MOST_PICTURES = 12;
function showsPictures(items: readonly MoreItem[]) {
  const pictures = items.filter((item) => item.scene).length;
  return pictures > 1 && items.length <= MOST_PICTURES && pictures * 2 >= items.length;
}

/** 그림판에서는 그림 없는 항목을 맨 아래로 모은다. 그림 사이에 끼면 그 줄에 빈칸이 생긴다. */
function arrange(items: readonly MoreItem[], pictured: boolean) {
  return pictured ? [...items.filter((item) => item.scene), ...items.filter((item) => !item.scene)] : items;
}

/** 그림 없는 항목은 두 칸씩 놓는다. 홀수로 남은 마지막 항목인지. */
function endsAlone(items: readonly MoreItem[], index: number, pictured: boolean) {
  return pictured && index === items.length - 1 && items.filter((item) => !item.scene).length % 2 === 1;
}

/** 폰 그림판이 이보다 길면 세 칸으로 좁혀 한 화면에 더 담는다. */
const ROOMY_PICTURES = 8;

/** 한 줄 목록에서 여기부터 다른 묶음이 시작되는지. */
function startsGroup(items: readonly MoreItem[], index: number, pictured: boolean) {
  return !pictured && index > 0 && items[index]?.group !== items[index - 1]?.group;
}

const MOVABLE = ".more-menu__item:not([data-disabled], :disabled)";

/** 화살표가 눈에 보이는 방향대로 움직인다. 넓은 화면의 한 줄 목록은 Radix가 맡는다. */
function moveInPictures(event: ReactKeyboardEvent<HTMLElement>) {
  const axis = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  const here = document.activeElement?.closest<HTMLElement>(".more-menu__item");
  if (!axis) return;
  if (!here) {
    // 폰 시트는 열릴 때 판 자체에 초점이 있다. 첫 화살표는 지금 고른 칸으로 들어간다.
    const items = event.currentTarget;
    const first = items.querySelector<HTMLElement>(`${MOVABLE}[data-active="true"]`) ?? items.querySelector<HTMLElement>(MOVABLE);
    if (first) event.preventDefault();
    first?.focus();
    return;
  }
  const from = here.getBoundingClientRect();
  const [dx = 0, dy = 0] = axis;
  const next = [...event.currentTarget.querySelectorAll<HTMLElement>(MOVABLE)]
    .map((item) => ({ item, box: item.getBoundingClientRect() }))
    .map(({ item, box }) => ({ item, x: box.left - from.left, y: box.top - from.top }))
    .filter(({ x, y }) => (dx ? x * dx > 1 && Math.abs(y) < from.height / 2 : y * dy > 1))
    .sort((a, b) => (dx ? Math.abs(a.x) - Math.abs(b.x) : Math.abs(a.y) - Math.abs(b.y) || Math.abs(a.x) - Math.abs(b.x)))[0];
  if (!next) return;
  event.preventDefault();
  event.stopPropagation();
  next.item.focus();
}

function ItemBody({ item, pictured }: { readonly item: MoreItem; readonly pictured: boolean }) {
  const Icon = item.icon;
  if (pictured && item.scene) {
    const { wide } = sceneMedia(item.scene);
    return (
      <>
        <span className="more-menu__picture" aria-hidden="true">
          <img src={wide.small} alt="" width={640} height={360} loading="lazy" decoding="async" style={{ objectPosition: wide.focus }} />
          {item.active ? <span className="picture-tile__check"><Check size={18} strokeWidth={3} /></span> : null}
        </span>
        <span>{item.label}</span>
      </>
    );
  }
  return (
    <>
      {Icon ? <ActionIcon icon={Icon} /> : pictured ? null : <span className="more-menu__blank" aria-hidden="true" />}
      <span>{item.label}</span>
      {item.active ? <Check className="more-menu__check" size={20} strokeWidth={3} aria-hidden="true" /> : null}
    </>
  );
}

function TriggerBody({ icon: Icon = MoreHorizontal, text }: Pick<MoreMenuProps, "icon" | "text">) {
  if (!text) return <ActionIcon icon={Icon} size={22} />;
  return (
    <>
      <span>{text}</span>
      <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true" />
    </>
  );
}

interface ControlledMoreMenuProps extends MoreMenuProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

function MoreSheet({ label, items, icon, text, className, open, onOpenChange }: ControlledMoreMenuProps) {
  const bt = useBilingual("MoreMenu");
  const [drag, setDrag] = useState(0);
  const startY = useRef<number | null>(null);
  const handoff = usePanelHandoff();
  const pictured = showsPictures(items);
  const arranged = arrange(items, pictured);

  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    startY.current = event.clientY;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (startY.current !== null) setDrag(Math.max(0, event.clientY - startY.current));
  };
  const onUp = () => {
    if (drag > CLOSE_DRAG) onOpenChange(false);
    startY.current = null;
    setDrag(0);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <button ref={handoff.trigger} type="button" className={cn("more-menu__trigger", className)} data-named={text ? true : undefined} aria-label={spokenName(text, label)}>
          <TriggerBody icon={icon} text={text} />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="more-menu__scrim" />
        <Dialog.Content
          className="more-menu__sheet"
          aria-describedby={undefined}
          onCloseAutoFocus={handoff.onCloseAutoFocus}
          onKeyDown={moveInPictures}
          data-dragging={drag > 0}
          style={drag > 0 ? { transform: `translateY(${drag}px)` } : undefined}
        >
          <div className="more-menu__header">
            <div className="more-menu__grip" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
              <span aria-hidden="true" />
            </div>
            <Dialog.Title className="more-menu__title">{label}</Dialog.Title>
            <Dialog.Close className="more-menu__close" aria-label={bt("메뉴 닫기", "Close menu")}>
              <X size={21} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <ul className="more-menu__list" data-pictures={pictured || undefined} data-dense={(pictured && items.length > ROOMY_PICTURES) || undefined}>
            {arranged.map((item, index) => {
              const shared = { className: "more-menu__item", "data-active": item.active, "data-danger": item.danger, "data-picture": (pictured && Boolean(item.scene)) || undefined } as const;
              const choose = () => { onOpenChange(false); handoff.choose(item); };
              return (
                <li key={item.id ?? item.label} data-divided={startsGroup(arranged, index, pictured) || undefined}
                  data-wide={endsAlone(arranged, index, pictured) || undefined}>
                  {item.groupLabel && (index === 0 || startsGroup(arranged, index, pictured)) && !pictured
                    ? <span className="more-menu__group">{item.groupLabel}</span> : null}
                  {item.to && !item.disabled ? <Link href={item.to} {...shared} aria-current={item.active ? "page" : undefined} onClick={choose}><ItemBody item={item} pictured={pictured} /></Link>
                    : item.href && !item.disabled ? <a href={item.href} {...shared} aria-current={item.active || undefined} onClick={choose}><ItemBody item={item} pictured={pictured} /></a>
                      : <button type="button" {...shared} disabled={item.disabled} onClick={choose}
                          {...(item.active === undefined ? {} : { "aria-pressed": item.active })}><ItemBody item={item} pictured={pictured} /></button>}
                </li>
              );
            })}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function MorePopover({ label, items, icon, text, className, open, onOpenChange }: ControlledMoreMenuProps) {
  const handoff = usePanelHandoff();
  const pictured = showsPictures(items);
  const arranged = arrange(items, pictured);
  const line = (index: number) => {
    if (pictured || (index > 0 && !startsGroup(arranged, index, pictured))) return null;
    const title = arranged[index]?.groupLabel;
    if (title) return <DropdownMenu.Label className="more-menu__group">{title}</DropdownMenu.Label>;
    return index > 0 ? <DropdownMenu.Separator className="more-menu__line" /> : null;
  };
  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>
        <button ref={handoff.trigger} type="button" className={cn("more-menu__trigger", className)} data-named={text ? true : undefined} aria-label={spokenName(text, label)}>
          <TriggerBody icon={icon} text={text} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="more-menu__popover" align={text ? "start" : "end"} sideOffset={8} collisionPadding={12} onCloseAutoFocus={handoff.onCloseAutoFocus}
          data-pictures={pictured || undefined} onKeyDownCapture={pictured ? moveInPictures : undefined}>
          {arranged.map((item, index) => {
            const shared = { className: "more-menu__item", "data-active": item.active, "data-danger": item.danger, "data-picture": (pictured && Boolean(item.scene)) || undefined, "data-wide": endsAlone(arranged, index, pictured) || undefined } as const;
            if (item.active !== undefined && !item.to && !item.href) {
              return (
                <Fragment key={item.id ?? item.label}>
                  {line(index)}
                  <DropdownMenu.CheckboxItem asChild checked={item.active} disabled={item.disabled} onSelect={() => handoff.choose(item)}>
                    <button type="button" {...shared}><ItemBody item={item} pictured={pictured} /></button>
                  </DropdownMenu.CheckboxItem>
                </Fragment>
              );
            }
            return (
              <Fragment key={item.id ?? item.label}>
                {line(index)}
                <DropdownMenu.Item asChild disabled={item.disabled} onSelect={() => handoff.choose(item)}>
                  {item.to ? <Link href={item.to} {...shared} aria-current={item.active ? "page" : undefined}><ItemBody item={item} pictured={pictured} /></Link>
                    : item.href ? <a href={item.href} {...shared} aria-current={item.active || undefined}><ItemBody item={item} pictured={pictured} /></a>
                      : <button type="button" {...shared}><ItemBody item={item} pictured={pictured} /></button>}
                </DropdownMenu.Item>
              </Fragment>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** 둘째 줄 이하의 모든 조작. 폰에서는 아래에서 올라오는 시트, 넓은 화면에서는 단추 곁의 목록. */
export function MoreMenu(props: MoreMenuProps) {
  // 열림 상태를 상위에서 한 번만 초기화해 화면 폭이 데스크톱↔모바일로 바뀔 때 defaultOpen 이 다시 열리지 않게 한다.
  const [open, setOpen] = useState(() => Boolean(props.defaultOpen));
  const narrow = useMediaQuery(SCENE_NARROW);
  // 항목이 모두 사라지면 닫힘으로 되돌린다. 항목이 다시 생겨도 defaultOpen을 다시 적용하지 않는다.
  if (props.items.length === 0) {
    if (open) setOpen(false);
    return null;
  }
  return narrow
    ? <MoreSheet {...props} open={open} onOpenChange={setOpen} />
    : <MorePopover {...props} open={open} onOpenChange={setOpen} />;
}
