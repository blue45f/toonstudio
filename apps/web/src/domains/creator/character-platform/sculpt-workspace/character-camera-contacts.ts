/**
 * 캐릭터 화면의 카메라 조작기가 어떤 접촉(손가락 · 손바닥 · 펜 · 마우스)을 따라갈지 정하는 입구.
 *
 * 조작기는 첫 접촉을 받은 뒤로 문서 전체의 움직임 · 떼기를 들으면서, 그 접촉이 자기가 받은 것인지는 보지 않는다. 그래서
 * 편집 도구가 가로챈 손가락이나 무시한 손바닥이 조금만 움직여도 시점이 튀고, 그 손을 떼면 다른 손가락으로 돌리던 화면이
 * 멈춘다. 펜 · 마우스를 쥔 채 손가락이 닿으면 둘을 두 손가락으로 세다가 오류를 낸다.
 *
 * 조작기에 원래 요소 대신 `element` 를 주면 카메라가 받아들인 접촉만 조작기에 들어간다. 편집 도구는 누르고 있던 손가락을
 * 카메라에 넘길 때 `follow`, 카메라를 멈추고 편집을 시작할 때 `release` 를 부른다.
 */

type PointerListener = (event: PointerEvent) => void;

export interface CharacterCameraContacts {
  /** 조작기가 들을 요소. 원래 요소와 같지만, 포인터 이벤트는 받아들인 접촉의 것만 전한다. */
  readonly element: HTMLElement;
  /** 카메라가 따라가는 접촉이 있는지. */
  readonly busy: () => boolean;
  /** 새 접촉이 닿았다. 떼기를 놓쳐 남아 있던 접촉을 놓는다. */
  readonly settle: (incoming: PointerEvent) => void;
  /** 누르고 있는 접촉을 카메라가 따라간다. 펜 · 마우스는 손가락보다 앞서고, 그동안 닿은 손바닥은 받지 않는다. */
  readonly follow: (contact: PointerEvent) => void;
  /** 따라가던 접촉을 모두 놓는다. 놓은 접촉은 뗐다가 다시 누를 때까지 화면을 움직이지 않는다. */
  readonly release: () => void;
}

/**
 * @param target 조작기가 원래 듣던 요소.
 * @param enabled 조작기가 켜져 있는지. 꺼져 있을 때 닿은 접촉은 받지 않는다.
 */
export function createCharacterCameraContacts(target: HTMLElement, enabled: () => boolean): CharacterCameraContacts {
  /** 카메라가 받아들여 아직 떼지 않은 접촉과 그 종류. */
  const held = new Map<number, string>();
  /** 조작기가 단 포인터 처리기. */
  const control = new Map<string, PointerListener>();

  const drop = (pointerId: number) => {
    const pointerType = held.get(pointerId);
    held.delete(pointerId);
    control.get("pointercancel")?.(new PointerEvent("pointercancel", { pointerId, pointerType }));
  };
  const release = () => { for (const pointerId of [...held.keys()]) drop(pointerId); };
  // 첫 손가락은 다른 손가락이 하나도 없을 때만 생기고, 펜 · 마우스는 종류마다 하나뿐이다.
  const settle = (incoming: PointerEvent) => {
    for (const [pointerId, pointerType] of [...held]) {
      if (pointerType === incoming.pointerType && (pointerType !== "touch" || incoming.isPrimary)) drop(pointerId);
    }
  };
  const follow = (contact: PointerEvent) => {
    if (!enabled()) return;
    settle(contact);
    if (contact.pointerType !== "touch") release();
    else if ([...held.values()].some((pointerType) => pointerType !== "touch")) return;
    held.set(contact.pointerId, contact.pointerType);
    control.get("pointerdown")?.(contact);
  };
  const end = (event: PointerEvent) => {
    if (held.delete(event.pointerId)) control.get(event.type)?.(event);
  };
  const filters: Readonly<Record<string, PointerListener | undefined>> = {
    pointerdown: follow,
    pointermove: (event) => { if (held.has(event.pointerId)) control.get("pointermove")?.(event); },
    pointerup: end,
    pointercancel: end,
  };

  /** 포인터 처리기를 달 때만 거르개로 바꿔 달고, 나머지는 원래 것을 그대로 쓴다. */
  const filtered = <Source extends HTMLElement | Document>(source: Source, replaced: Readonly<Record<string, unknown>> = {}): Source => {
    const listeners: Readonly<Record<string, unknown>> = {
      addEventListener: (type: string, listener: PointerListener, options?: AddEventListenerOptions | boolean) => {
        const filter = filters[type];
        if (filter) control.set(type, listener);
        source.addEventListener(type, (filter ?? listener) as EventListener, options);
      },
      removeEventListener: (type: string, listener: PointerListener, options?: EventListenerOptions | boolean) => {
        const filter = filters[type];
        if (filter && control.get(type) !== listener) return;
        // 조작기가 손을 떼면 쥐고 있던 접촉도 놓게 해, 다시 달았을 때 사라진 접촉이 남지 않게 한다.
        if (type === "pointerdown") release();
        if (filter) control.delete(type);
        source.removeEventListener(type, (filter ?? listener) as EventListener, options);
      },
      ...replaced,
    };
    return new Proxy(source, {
      get(owner, key) {
        if (typeof key === "string" && key in listeners) return listeners[key];
        const value: unknown = Reflect.get(owner, key, owner);
        return typeof value === "function" ? value.bind(owner) as unknown : value;
      },
    });
  };

  return {
    element: filtered(target, {
      ownerDocument: filtered(target.ownerDocument),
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
