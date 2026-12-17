import { create } from "zustand";

// 가벼운 토스트(스낵바) — 액션 확인 피드백 전용 클라이언트 UI 상태(비영속).
// 서버 상태(react-query) 와 분리, 외부 의존성 없이 zustand 로만 구현한다.
// 접근성: 호스트가 aria-live="polite" 영역에 렌더하고, 모션은 globals.css 의 전역 reduced-motion 가드를 따른다.

export type ToastTone = "default" | "success" | "info" | "error";

export interface ToastAction {
  label: string;
  onAction: () => void;
}

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  /** 되돌리기처럼 토스트 안에서 바로 끝나는 행동 하나. 누르면 토스트는 닫힌다. */
  action?: ToastAction;
}

export interface ToastOptions {
  tone?: ToastTone;
  durationMs?: number;
  action?: ToastAction;
}

interface ToastState {
  toasts: Toast[];
  show: (message: string, options?: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const DEFAULT_DURATION = 2400;
const MAX_TOASTS = 3; // 동시에 쌓이는 토스트 상한(가장 오래된 것부터 밀어낸다)
let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export const useToastStore = create<ToastState>()((set, get) => ({
  toasts: [],
  show: (message, options) => {
    const clean = message.trim();
    if (!clean) return 0;
    const tone = options?.tone ?? "default";
    // 오류는 읽고 다음 행동을 정할 시간이 필요해 성공보다 오래 남긴다.
    const duration =
      options?.durationMs ?? (tone === "error" ? 9000 : options?.action ? DEFAULT_DURATION * 2 : DEFAULT_DURATION);
    // 같은 문구·톤 연타는 새로 쌓지 않고 기존 토스트의 타이머만 연장한다.
    const existing = get().toasts.find((t) => t.message === clean && t.tone === tone && !t.action && !options?.action);
    if (existing) {
      const old = timers.get(existing.id);
      if (old) globalThis.clearTimeout(old);
      if (typeof globalThis.setTimeout === "function") {
        timers.set(existing.id, globalThis.setTimeout(() => get().dismiss(existing.id), duration));
      }
      return existing.id;
    }
    const id = nextId++;
    const toast: Toast = { id, message: clean, tone, action: options?.action };
    set((s) => {
      const next = [...s.toasts, toast];
      // 상한을 넘으면 오류·액션 토스트를 먼저 보호하고 나머지를 오래된 순으로 밀어낸다.
      while (next.length > MAX_TOASTS) {
        const dropAt = next.findIndex((t) => t.tone !== "error" && !t.action);
        const [dropped] = next.splice(dropAt === -1 ? 0 : dropAt, 1);
        const timer = timers.get(dropped.id);
        if (timer) {
          globalThis.clearTimeout(timer);
          timers.delete(dropped.id);
        }
      }
      return { toasts: next };
    });

    if (typeof globalThis.setTimeout === "function") {
      const timer = globalThis.setTimeout(() => get().dismiss(id), duration);
      timers.set(id, timer);
    }
    return id;
  },
  dismiss: (id) => {
    const timer = timers.get(id);
    if (timer) {
      globalThis.clearTimeout(timer);
      timers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));

// 컴포넌트 밖(스토어 액션 등)에서도 부를 수 있는 명령형 헬퍼.
export function toast(message: string, options?: ToastOptions): number {
  return useToastStore.getState().show(message, options);
}
