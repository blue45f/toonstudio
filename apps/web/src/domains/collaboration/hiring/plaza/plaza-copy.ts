/**
 * 구인 광장 문구표(ko·en 쌍). 광장은 인라인 쌍으로 쓰인 기존 표면이라 같은 방식을 쓴다:
 * 컴포넌트는 `usePlazaCopy().pc("키", { 자리표시: 값 })`로 읽고, 안에서 `useBilingual(scope)(ko, en)`을 거친다.
 * 자리표시는 `{name}` 꼴이며 해소된 문구에 `formatI18nTemplate`로 채운다.
 */

import { useCallback, useMemo } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { PLAZA_COPY } from "./plaza-copy-table";
import { GENRE_COPY, ROLE_COPY, TOOL_COPY } from "./plaza-role-copy";
import type { PlazaPairCopy } from "./plaza-role-copy";
import type {
  ExtendedWebtoonRoleCode,
  FitAxis,
  FitLevel,
  FitReasonCode,
  InviteGate,
  PlazaAvailability,
  PlazaFit,
  PlazaWriteError,
  PlazaZoneId,
  WebtoonGenreTag,
  WebtoonProductionTool,
} from "./plaza-types";

export { GENRE_COPY, GENRE_ORDER, ROLE_COPY, TOOL_COPY, TOOL_ORDER } from "./plaza-role-copy";
export type { PlazaPairCopy, PlazaRoleCopy } from "./plaza-role-copy";

export const PLAZA_COPY_SCOPE = "collaboration.plaza";

export { PLAZA_COPY };

export type PlazaCopyKey = keyof typeof PLAZA_COPY;
export type PlazaCopyVars = Readonly<Record<string, string | number>>;

export function isKoreanLang(lang: string): boolean {
  return lang === "ko" || lang.startsWith("ko-");
}

/** 금액 숫자만 서식화한다("18,000"). 단위는 문구(`{amount}원` / `₩{amount}`)가 붙인다. */
export function formatKrw(amount: number, lang: string): string {
  return new Intl.NumberFormat(isKoreanLang(lang) ? "ko-KR" : "en-US", { maximumFractionDigits: 0 }).format(Math.round(amount));
}

/** 훅 밖(순수 함수·시험)에서 쓰는 해소기. ko 계열이면 ko, 아니면 en. */
export function plazaText(lang: string, key: PlazaCopyKey, vars?: PlazaCopyVars): string {
  const pair = PLAZA_COPY[key];
  const text = isKoreanLang(lang) ? pair.ko : pair.en;
  return vars ? formatI18nTemplate(text, vars) : text;
}

const ZONE_KEY: Readonly<Record<PlazaZoneId, PlazaCopyKey>> = {
  "story-directing": "zone.story",
  "character-art": "zone.character",
  "coloring-vfx": "zone.coloring",
  "bg3d-rigging": "zone.bg3d",
  "lettering-global": "zone.lettering",
  "production-ip": "zone.production",
};
export function zoneCopyKey(zone: PlazaZoneId): PlazaCopyKey {
  return ZONE_KEY[zone];
}

const AVAILABILITY_KEY: Readonly<Record<PlazaAvailability, PlazaCopyKey>> = { now: "av.now", "with-notice": "av.notice", "on-deadline": "av.deadline" };
const LEGEND_KEY: Readonly<Record<PlazaAvailability, PlazaCopyKey>> = { now: "legend.now", "with-notice": "legend.notice", "on-deadline": "legend.deadline" };
export function availabilityCopyKey(availability: PlazaAvailability): PlazaCopyKey {
  return AVAILABILITY_KEY[availability];
}
export function legendCopyKey(availability: PlazaAvailability): PlazaCopyKey {
  return LEGEND_KEY[availability];
}

const REASON_KEY: Readonly<Record<FitReasonCode, PlazaCopyKey>> = {
  "role.same": "fit.role.same",
  "role.guild": "fit.role.guild",
  "role.other": "fit.role.other",
  "genre.match": "fit.genre.match",
  "genre.unknown": "fit.genre.unknown",
  "genre.other": "fit.genre.other",
  "tools.all": "fit.tools.all",
  "tools.some": "fit.tools.some",
  "tools.none": "fit.tools.none",
  "budget.ok": "fit.budget.ok",
  "budget.over-small": "fit.budget.overSmall",
  "budget.over": "fit.budget.over",
  "budget.unknown": "fit.budget.unknown",
};
/** 이유 코드 → 문구 키. 금액 이유는 `{d}`에 formatKrw(amount) 를 넣는다. */
export function reasonCopyKey(code: FitReasonCode): PlazaCopyKey {
  return REASON_KEY[code];
}

/** 가장 안 맞는 축 한 마디의 문구 키. 금액이면 `{d}`. */
export function worstCopyKey(worst: NonNullable<PlazaFit["worst"]>): PlazaCopyKey {
  switch (worst.code) {
    case "budget.over":
    case "budget.over-small":
      return "worst.budget";
    case "role.guild":
      return "worst.role";
    case "role.other":
      return "worst.guild";
    case "tools.none":
      return "worst.toolsNone";
    case "genre.other":
      return "worst.genre";
    default:
      return "worst.tools";
  }
}

const GATE_KEY: Readonly<Record<Extract<InviteGate, { ok: false }>["reason"], PlazaCopyKey>> = {
  example: "assign.exampleBlocked",
  "not-mine": "assign.notMine",
  deadline: "assign.deadline",
  full: "assign.full",
  "no-slot": "assign.noSlot",
  guest: "assign.guest",
  offline: "assign.offline",
};
export function gateReasonCopyKey(reason: Extract<InviteGate, { ok: false }>["reason"]): PlazaCopyKey {
  return GATE_KEY[reason];
}

const WRITE_ERROR_KEY: Readonly<Record<PlazaWriteError, PlazaCopyKey>> = {
  "slot-full": "assign.full",
  "not-found": "err.notFound",
  rejected: "err.rejected",
  server: "err.server",
  offline: "err.offline",
  timeout: "err.timeout",
};
export function writeErrorCopyKey(error: PlazaWriteError): PlazaCopyKey {
  return WRITE_ERROR_KEY[error];
}

export const METER_AXIS_KEY: Readonly<Record<FitAxis, PlazaCopyKey>> = {
  role: "meter.axis.role",
  genre: "meter.axis.genre",
  tools: "meter.axis.tools",
  budget: "meter.axis.budget",
};
export const METER_LEVEL_KEY: Readonly<Record<FitLevel, PlazaCopyKey>> = {
  fits: "meter.level.fits",
  partly: "meter.level.partly",
  no: "meter.level.no",
  unknown: "meter.level.unknown",
};

export interface PlazaCopyApi {
  readonly lang: string;
  readonly isKo: boolean;
  /** 문구표 키를 현재 언어로. vars는 `{이름}` 자리표시를 채운다. */
  readonly pc: (key: PlazaCopyKey, vars?: PlazaCopyVars) => string;
  /** 표 밖 ko·en 쌍(장르·도구 등)을 현재 언어로. */
  readonly pair: (copy: PlazaPairCopy) => string;
  readonly krw: (amount: number) => string;
  readonly roleLabel: (code: ExtendedWebtoonRoleCode) => string;
  readonly roleShort: (code: ExtendedWebtoonRoleCode) => string;
  readonly roleSummary: (code: ExtendedWebtoonRoleCode) => string;
  readonly zoneLabel: (zone: PlazaZoneId) => string;
  readonly genreLabel: (genre: WebtoonGenreTag) => string;
  readonly toolLabel: (tool: WebtoonProductionTool) => string;
}

export function usePlazaCopy(): PlazaCopyApi {
  const bt = useBilingual(PLAZA_COPY_SCOPE);
  const lang = useI18n((state) => state.lang);
  const pc = useCallback(
    (key: PlazaCopyKey, vars?: PlazaCopyVars) => {
      const pair = PLAZA_COPY[key];
      const text = bt(pair.ko, pair.en);
      return vars ? formatI18nTemplate(text, vars) : text;
    },
    [bt],
  );
  return useMemo<PlazaCopyApi>(
    () => ({
      lang,
      isKo: isKoreanLang(lang),
      pc,
      pair: (copy) => bt(copy.ko, copy.en),
      krw: (amount) => formatKrw(amount, lang),
      roleLabel: (code) => bt(ROLE_COPY[code].labelKo, ROLE_COPY[code].labelEn),
      roleShort: (code) => bt(ROLE_COPY[code].shortKo, ROLE_COPY[code].shortEn),
      roleSummary: (code) => bt(ROLE_COPY[code].summaryKo, ROLE_COPY[code].summaryEn),
      zoneLabel: (zone) => pc(ZONE_KEY[zone]),
      genreLabel: (genre) => bt(GENRE_COPY[genre].ko, GENRE_COPY[genre].en),
      toolLabel: (tool) => bt(TOOL_COPY[tool].ko, TOOL_COPY[tool].en),
    }),
    [bt, lang, pc],
  );
}
