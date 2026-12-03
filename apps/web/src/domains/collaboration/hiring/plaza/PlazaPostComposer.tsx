/**
 * 모집 올리기 폼(맥락 칸 안, 모달 아님). 서버가 빈 값을 조용히 채우지 않게 제목 2자·금액 5,000원을 여기서 막고,
 * 장르는 "정하지 않음"이면 빈 값으로 보낸다. 스튜디오 이름 칸은 두지 않는다(데이터 쪽이 올리는 사람의 표시 이름을 보낸다).
 */

import { Minus, Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { PlazaRolePicker } from "./PlazaRolePicker";
import { GENRE_ORDER, PLAZA_COPY_SCOPE, usePlazaCopy } from "./plaza-copy";
import { plazaPrimaryProps } from "./plaza-primary-action";
import { usePlazaStore } from "./plaza-store";
import type { ExtendedWebtoonRoleCode, PlazaLiveness, PlazaPostOpeningInput, PlazaPrimaryId, PlazaZoneId, WebtoonGenreTag } from "./plaza-types";

export const PLAZA_RATE_MIN = 5000;
export const PLAZA_RATE_DEFAULT = 18000;
const RATE_STEP = 1000;

export interface PlazaPostComposerProps {
  readonly liveness: PlazaLiveness;
  readonly primaryId: PlazaPrimaryId | null;
  readonly onSubmit: (input: PlazaPostOpeningInput) => Promise<void>;
  readonly onDone: () => void;
  readonly onCancel: () => void;
}

const field = "flex flex-col gap-1.5";
const labelCls = "text-sm font-medium text-fg";
const errorCls = "text-sm text-[var(--color-bad)]";

export function PlazaPostComposer(props: PlazaPostComposerProps) {
  const { pc, genreLabel } = usePlazaCopy();
  const bt = useBilingual(PLAZA_COPY_SCOPE);
  const ids = useId();
  // 칸 카드에서 왔으면 그 분야를 펼친다. 읽은 뒤 스토어 값은 비운다(다음 폼에 남지 않게).
  const [initialZone] = useState<PlazaZoneId | null>(() => usePlazaStore.getState().composeZone);
  const consumeComposeZone = usePlazaStore((state) => state.consumeComposeZone);
  useEffect(() => {
    consumeComposeZone();
  }, [consumeComposeZone]);

  const [title, setTitle] = useState("");
  const [roleCode, setRoleCode] = useState<ExtendedWebtoonRoleCode | null>(null);
  const [genre, setGenre] = useState<WebtoonGenreTag | null>(null);
  const [rate, setRate] = useState(PLAZA_RATE_DEFAULT);
  const [urgent, setUrgent] = useState(false);
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);

  const titleShort = title.trim().length < 2;
  const rateLow = !Number.isFinite(rate) || rate < PLAZA_RATE_MIN;
  const offline = props.liveness === "offline";
  const primary = plazaPrimaryProps(props.primaryId, "post-submit");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (titleShort || rateLow || roleCode === null || offline || sending) return;
    setSending(true);
    try {
      await props.onSubmit({ title: title.trim(), roleCode, genre, budgetPerCutKrw: Math.round(rate), urgent });
      props.onDone();
    } catch (error: unknown) {
      // 실패한 모집은 목록 줄에 '아직 서버에 올라가지 않았어요'로 남는다(입력값은 그 줄이 지닌다). 여기서는 목록으로 돌아간다.
      console.warn("[plaza] 모집 올리기 실패", error);
      props.onCancel();
    } finally {
      setSending(false);
    }
  };

  const stepButton = "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel text-fg hover:bg-card disabled:opacity-40";

  return (
    <form className="flex flex-col gap-4 p-3 [word-break:keep-all]" onSubmit={submit} noValidate data-plaza-composer>
      <p className="text-sm text-fg-2">{pc("compose.only")}</p>
      <div className={field}>
        <label htmlFor={`${ids}-title`} className={labelCls}>{pc("compose.title")}</label>
        <input
          id={`${ids}-title`}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={pc("compose.titlePh")}
          aria-invalid={tried && titleShort}
          aria-describedby={tried && titleShort ? `${ids}-title-err` : undefined}
          className="min-h-11 rounded-lg border border-line bg-canvas px-3 text-sm text-fg placeholder:text-fg-3"
        />
        {tried && titleShort ? <p id={`${ids}-title-err`} className={errorCls}>{pc("compose.titleShort")}</p> : null}
      </div>
      <div className={field}>
        <span className={labelCls} id={`${ids}-role`}>{pc("compose.role")}</span>
        <PlazaRolePicker value={roleCode} onChange={setRoleCode} initialZone={initialZone} idPrefix={`${ids}-picker`} />
        {tried && roleCode === null ? <p className={errorCls}>{bt("직군을 골라 주세요", "Pick a role")}</p> : null}
      </div>
      <div className={field}>
        <span className={labelCls} id={`${ids}-genre`}>{pc("compose.genre")}</span>
        <div role="radiogroup" aria-labelledby={`${ids}-genre`} className="-mx-1 flex gap-1.5 overflow-x-auto overscroll-x-contain px-1 pb-1 [scrollbar-width:thin]">
          {[null, ...GENRE_ORDER].map((value) => {
            const checked = genre === value;
            return (
              <button
                key={value ?? "none"}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => setGenre(value)}
                className={`min-h-11 shrink-0 rounded-lg border px-3 text-sm transition-colors duration-150 ${checked ? "border-fg font-medium text-fg" : "border-line text-fg-2 hover:text-fg"}`}
              >
                {value === null ? pc("compose.genreNone") : genreLabel(value)}
              </button>
            );
          })}
        </div>
      </div>
      <div className={field}>
        <label htmlFor={`${ids}-rate`} className={labelCls}>{pc("compose.rate")}</label>
        <div className="flex items-center gap-2">
          <button type="button" className={stepButton} aria-label={pc("compose.rateDown")} disabled={rate - RATE_STEP < PLAZA_RATE_MIN} onClick={() => setRate((r) => Math.max(PLAZA_RATE_MIN, r - RATE_STEP))}>
            <Minus className="size-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
          <input
            id={`${ids}-rate`}
            type="number"
            inputMode="numeric"
            min={PLAZA_RATE_MIN}
            step={RATE_STEP}
            value={Number.isFinite(rate) ? rate : ""}
            onChange={(event) => setRate(event.target.value === "" ? Number.NaN : Number(event.target.value))}
            aria-invalid={tried && rateLow}
            className="min-h-11 w-32 rounded-lg border border-line bg-canvas px-3 text-right text-sm tabular-nums text-fg"
          />
          <button type="button" className={stepButton} aria-label={pc("compose.rateUp")} onClick={() => setRate((r) => (Number.isFinite(r) ? Math.max(PLAZA_RATE_MIN, r + RATE_STEP) : PLAZA_RATE_DEFAULT))}>
            <Plus className="size-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
        {tried && rateLow ? <p className={errorCls}>{pc("compose.rateMin")}</p> : null}
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg">
        <input type="checkbox" checked={urgent} onChange={(event) => setUrgent(event.target.checked)} className="size-5 accent-[var(--color-fg)]" />
        {pc("compose.urgent")}
      </label>
      <p className="text-sm text-fg-3">{pc("money")}</p>
      {offline ? <p className="text-sm text-fg-2">{pc("live.offline")}</p> : null}
      <div className="sticky bottom-[calc(var(--site-bottom-tabs-height,0px)+8px)] flex gap-2 bg-canvas py-1 lg:static lg:bg-transparent">
        <button
          type="submit"
          aria-disabled={offline || sending}
          data-plaza-primary={primary["data-plaza-primary"]}
          className={`min-h-11 flex-1 rounded-lg px-4 text-sm font-medium transition-opacity duration-150 aria-disabled:opacity-50 ${primary.className}`}
        >
          {sending ? pc("sync.pending") : pc("posts.open")}
        </button>
        <button type="button" onClick={props.onCancel} className="min-h-11 rounded-lg border border-line px-4 text-sm text-fg-2 hover:text-fg">
          {pc("compose.cancel")}
        </button>
      </div>
    </form>
  );
}
