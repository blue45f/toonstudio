import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import { SCENE_NARROW } from "./scene-breakpoint";
import { spokenName } from "./spoken-name";
import "./scene.css";

export interface MoreItem {
  /** 이름이 같은 항목이 둘이면 구분할 값. */
  readonly id?: string;
  readonly label: string;
  readonly icon?: LucideIcon;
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

function ItemBody({ item }: { readonly item: MoreItem }) {
  const Icon = item.icon;
  return (
    <>
      {Icon ? <Icon size={20} aria-hidden="true" /> : <span className="more-menu__blank" aria-hidden="true" />}
      <span>{item.label}</span>
    </>
  );
}

function TriggerBody({ icon: Icon = MoreHorizontal, text }: Pick<MoreMenuProps, "icon" | "text">) {
  if (!text) return <Icon size={22} aria-hidden="true" />;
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
  const [drag, setDrag] = useState(0);
  const startY = useRef<number | null>(null);
  const handoff = usePanelHandoff();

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
          data-dragging={drag > 0}
          style={drag > 0 ? { transform: `translateY(${drag}px)` } : undefined}
        >
          <div className="more-menu__grip" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            <span aria-hidden="true" />
          </div>
          <Dialog.Title className="sr-only">{label}</Dialog.Title>
          <ul className="more-menu__list">
            {items.map((item) => {
              const shared = { className: "more-menu__item", "data-active": item.active, "data-danger": item.danger } as const;
              const choose = () => { onOpenChange(false); handoff.choose(item); };
              return (
                <li key={item.id ?? item.label}>
                  {item.to && !item.disabled ? <Link href={item.to} {...shared} aria-current={item.active ? "page" : undefined} onClick={choose}><ItemBody item={item} /></Link>
                    : item.href && !item.disabled ? <a href={item.href} {...shared} onClick={choose}><ItemBody item={item} /></a>
                      : <button type="button" {...shared} disabled={item.disabled} onClick={choose}
                          {...(item.active === undefined ? {} : { "aria-pressed": item.active })}><ItemBody item={item} /></button>}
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
  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>
        <button ref={handoff.trigger} type="button" className={cn("more-menu__trigger", className)} data-named={text ? true : undefined} aria-label={spokenName(text, label)}>
          <TriggerBody icon={icon} text={text} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="more-menu__popover" align={text ? "start" : "end"} sideOffset={8} collisionPadding={12} onCloseAutoFocus={handoff.onCloseAutoFocus}>
          {items.map((item) => {
            const shared = { className: "more-menu__item", "data-active": item.active, "data-danger": item.danger } as const;
            if (item.active !== undefined && !item.to && !item.href) {
              return (
                <DropdownMenu.CheckboxItem key={item.id ?? item.label} asChild checked={item.active} disabled={item.disabled} onSelect={() => handoff.choose(item)}>
                  <button type="button" {...shared}><ItemBody item={item} /></button>
                </DropdownMenu.CheckboxItem>
              );
            }
            return (
              <DropdownMenu.Item key={item.id ?? item.label} asChild disabled={item.disabled} onSelect={() => handoff.choose(item)}>
                {item.to ? <Link href={item.to} {...shared} aria-current={item.active ? "page" : undefined}><ItemBody item={item} /></Link>
                  : item.href ? <a href={item.href} {...shared}><ItemBody item={item} /></a>
                    : <button type="button" {...shared}><ItemBody item={item} /></button>}
              </DropdownMenu.Item>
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
