/**
 * 쪽 예산 — 한 쪽(문서 로드 + 경로)에서 판 맞춤은 한 번, 스스로 재생하는 그림은 세 개까지.
 * 동시에 도는 자동 재생은 둘까지. 경로가 바뀌면 셈을 새로 시작한다.
 */
import { PRINT_CONCURRENT_LIMIT, PRINT_PAGE_LIMITS } from "./print-motion-tokens";

interface PageLedger {
  page: string;
  hero: number;
  auto: number;
  playing: number;
}

const ledger: PageLedger = { page: "", hero: 0, auto: 0, playing: 0 };

function currentPage(): string {
  return typeof window === "undefined" ? "" : window.location.pathname;
}

function syncPage(): void {
  const page = currentPage();
  if (ledger.page === page) return;
  ledger.page = page;
  ledger.hero = 0;
  ledger.auto = 0;
}

export interface PrintBudgetClaim {
  /** 판 맞춤 연출을 해도 되는가(쪽의 주인공 그림). */
  readonly hero: boolean;
}

/**
 * 스스로 재생할 자리를 얻는다. 판 맞춤을 원하면 판 맞춤 자리와 재생 자리를 함께 쓴다.
 * 판 맞춤 자리가 이미 찼으면 판 맞춤 없이 재생만 한다. 재생 자리도 없으면 null(끝 그림).
 */
export function claimPrintBudget(wantHero: boolean): PrintBudgetClaim | null {
  syncPage();
  if (ledger.auto >= PRINT_PAGE_LIMITS.auto) return null;
  ledger.auto += 1;
  const hero = wantHero && ledger.hero < PRINT_PAGE_LIMITS.hero;
  if (hero) ledger.hero += 1;
  return { hero };
}

/** 동시 재생 자리를 얻는다. 둘이 이미 돌고 있으면 false. */
export function beginPrintPlayback(): boolean {
  if (ledger.playing >= PRINT_CONCURRENT_LIMIT) return false;
  ledger.playing += 1;
  return true;
}

/** 재생이 끝났거나 끊겼을 때 동시 재생 자리를 돌려준다. */
export function endPrintPlayback(): void {
  ledger.playing = Math.max(0, ledger.playing - 1);
}

/** 시험·견본용: 셈을 처음으로 돌린다. */
export function resetPrintPageBudget(): void {
  ledger.page = currentPage();
  ledger.hero = 0;
  ledger.auto = 0;
  ledger.playing = 0;
}
