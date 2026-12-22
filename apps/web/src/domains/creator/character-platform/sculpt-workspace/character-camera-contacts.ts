/**
 * 캐릭터 화면의 카메라 조작기가 어떤 접촉(손가락 · 손바닥 · 펜 · 마우스)을 따라갈지 정하는 입구.
 *
 * 조작기는 첫 접촉을 받은 뒤로 문서 전체의 움직임 · 떼기를 들으면서, 그 접촉이 자기가 받은 것인지는 보지 않는다. 그래서
 * 편집 도구가 가로챈 손가락이나 무시한 손바닥이 조금만 움직여도 시점이 튀고, 그 손을 떼면 다른 손가락으로 돌리던 화면이
 * 멈춘다. 펜 · 마우스를 쥔 채 손가락이 닿으면 둘을 두 손가락으로 세다가 오류를 낸다.
 *
 * 두 손가락 간격도 누른 자리로 재고, 꺼져 있는 동안의 움직임은 모른다. 한 손가락으로 돌리다가 둘째 손가락을 대거나 편집이
 * 끝나 다시 켜지면, 그사이 옮겨 간 만큼 시점이 한 번에 튄다. 그래서 손가락의 지금 자리를 입구가 알고 있다가, 조작기가 아는
 * 자리와 달라질 수 있으면 지금 자리에서 다시 누른 것으로 알린다.
 *
 * 조작기에 원래 요소 대신 `element` 를 주면 카메라가 받아들인 접촉만 조작기에 들어간다. 편집 도구는 누르고 있던 손가락을
 * 카메라에 넘길 때 `follow`, 카메라를 멈추고 편집을 시작할 때 `release` 를 부른다.
 */

type PointerListener = (event: PointerEvent) => void;

/** 조작기에 바로 들려주지 않고 입구가 걸러 전하는 이벤트. */
const FILTERED: ReadonlySet<string> = new Set(["pointerdown", "pointermove", "pointerup", "pointercancel"]);

export interface CharacterCameraContacts {
  /** 조작기가 들을 요소. 원래 요소와 같지만, 포인터 이벤트는 받아들인 접촉의 것만 전한다. */
  readonly element: HTMLElement;
  /** 카메라가 따라가는 접촉이 있는지. */
  readonly busy: () => boolean;
  /** 새 접촉이 닿았다. 떼기를 놓쳐 남아 있던 접촉을 놓는다. */
  readonly settle: (incoming: PointerEvent) => void;
  /**
   * 누르고 있는 접촉을 카메라가 지금 자리부터 따라간다. 조작기가 꺼져 있으면(막 그만둔 편집이 화면에 반영되기 전) 켜진 뒤
   * 처음 움직일 때부터 따라간다. 펜 · 마우스는 손가락보다 앞서고, 그동안 닿은 손바닥은 받지 않는다.
   */
  readonly follow: (contact: PointerEvent) => void;
  /** 따라가던 접촉을 모두 놓는다. 놓은 접촉은 뗐다가 다시 누를 때까지 화면을 움직이지 않는다. */
  readonly release: () => void;
}

/**
 * @param target 조작기가 원래 듣던 요소.
 * @param enabled 조작기가 켜져 있는지. 꺼져 있을 때 닿은 접촉은 편집 도구가 넘기지 않는 한 받지 않는다.
 */
export function createCharacterCameraContacts(target: HTMLElement, enabled: () => boolean): CharacterCameraContacts {
  /** 카메라가 받아들여 아직 떼지 않은 접촉과 그 마지막 이벤트. */
  const held = new Map<number, PointerEvent>();
  /** 조작기가 받아들인 접촉을 모두 제자리로 알고 있는지. */
  let tracked = false;
  /** 조작기가 단 포인터 처리기. */
  const control = new Map<string, PointerListener>();

  const forget = ({ pointerId, pointerType }: PointerEvent) => {
    control.get("pointercancel")?.(new PointerEvent("pointercancel", { pointerId, pointerType }));
  };
  const untrack = () => {
    if (tracked) held.forEach(forget);
    tracked = false;
  };
  const track = () => {
    held.forEach((contact) => control.get("pointerdown")?.(contact));
    tracked = true;
  };
  const release = () => { untrack(); held.clear(); };
  // 첫 손가락은 다른 손가락이 하나도 없을 때만 생기고, 펜 · 마우스는 종류마다 하나뿐이다.
  const settle = (incoming: PointerEvent) => {
    for (const contact of [...held.values()]) {
      if (contact.pointerType !== incoming.pointerType || (contact.pointerType === "touch" && !incoming.isPrimary)) continue;
      held.delete(contact.pointerId);
      if (tracked) forget(contact);
    }
  };
  const follow = (contact: PointerEvent) => {
    settle(contact);
    if (contact.pointerType !== "touch") release();
    else if ([...held.values()].some(({ pointerType }) => pointerType !== "touch")) return;
    untrack();
    held.set(contact.pointerId, contact);
    if (enabled()) track();
  };
  // 편집 도구가 먼저 듣고 이미 넘긴 누름은 다시 받지 않는다.
  const press = (event: PointerEvent) => { if (enabled() && held.get(event.pointerId) !== event) follow(event); };
  const move = (event: PointerEvent) => {
    if (!held.has(event.pointerId)) return;
    held.set(event.pointerId, event);
    if (event.pointerType === "touch" && !enabled()) untrack();
    else if (tracked) control.get("pointermove")?.(event);
    else track();
  };
  const end = (event: PointerEvent) => {
    if (held.delete(event.pointerId) && tracked) control.get(event.type)?.(event);
  };
  const { ownerDocument } = target;
  const listen = () => {
    target.addEventListener("pointerdown", press);
    ownerDocument.addEventListener("pointermove", move);
    ownerDocument.addEventListener("pointerup", end);
    ownerDocument.addEventListener("pointercancel", end);
  };
  const unlisten = () => {
    target.removeEventListener("pointerdown", press);
    ownerDocument.removeEventListener("pointermove", move);
    ownerDocument.removeEventListener("pointerup", end);
    ownerDocument.removeEventListener("pointercancel", end);
  };

  /** 조작기가 다는 포인터 처리기는 적어만 두고, 나머지는 원래 것을 그대로 쓴다. 누름 처리기를 달고 떼는 때가 조작기의 수명이다. */
  const filtered = <Source extends HTMLElement | Document>(source: Source, replaced: Readonly<Record<string, unknown>> = {}): Source => {
    const replacements: Readonly<Record<string, unknown>> = {
      addEventListener: (type: string, listener: PointerListener, options?: AddEventListenerOptions | boolean) => {
        if (!FILTERED.has(type)) { source.addEventListener(type, listener as EventListener, options); return; }
        control.set(type, listener);
        if (type === "pointerdown") listen();
      },
      removeEventListener: (type: string, listener: PointerListener, options?: EventListenerOptions | boolean) => {
        if (!FILTERED.has(type)) { source.removeEventListener(type, listener as EventListener, options); return; }
        if (control.get(type) !== listener) return;
        if (type === "pointerdown") {
          // 조작기가 손을 떼면 쥐고 있던 접촉도 놓게 해, 다시 달았을 때 사라진 접촉이 남지 않게 한다.
          release();
          unlisten();
        }
        control.delete(type);
      },
      ...replaced,
    };
    return new Proxy(source, {
      get(owner, key) {
        if (typeof key === "string" && key in replacements) return replacements[key];
        const value: unknown = Reflect.get(owner, key, owner);
        return typeof value === "function" ? value.bind(owner) as unknown : value;
      },
    });
  };

  return {
    element: filtered(target, {
      ownerDocument: filtered(ownerDocument),
      // 이미 떨어진 접촉의 캡처를 풀면 브라우저가 예외를 던져 조작기가 정리를 끝내지 못한다.
      releasePointerCapture: (pointerId: number) => {
        try { target.releasePointerCapture(pointerId); } catch { /* 이미 떨어진 접촉 */ }
      },
    }),
    busy: () => held.size > 0,
    settle,
    follow,
    release,
  };
}

const contactsByCanvas = new WeakMap<HTMLCanvasElement, CharacterCameraContacts>();

/** 이 캔버스를 비추는 카메라의 입구를 알린다. 돌려준 함수를 부르면 거둔다. */
export function bindCharacterCameraContacts(canvas: HTMLCanvasElement, contacts: CharacterCameraContacts): () => void {
  contactsByCanvas.set(canvas, contacts);
  return () => { if (contactsByCanvas.get(canvas) === contacts) contactsByCanvas.delete(canvas); };
}

/** 이 캔버스를 비추는 카메라의 입구. 카메라 조작기가 없으면 null. */
export function characterCameraContacts(canvas: HTMLCanvasElement): CharacterCameraContacts | null {
  return contactsByCanvas.get(canvas) ?? null;
}
