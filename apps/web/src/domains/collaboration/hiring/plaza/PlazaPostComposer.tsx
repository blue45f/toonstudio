/**
 * 모집 올리기 폼(맥락 칸 안, 모달 아님). 서버가 빈 값을 조용히 채우지 않게 제목 2자·금액 5,000원을 여기서 막고,
 * 장르는 "정하지 않음"이면 빈 값으로 보낸다. 스튜디오 이름 칸은 두지 않는다(데이터 쪽이 올리는 사람의 표시 이름을 보낸다).
 * 선택 옵션으로 구인·의뢰 게시판(`/collaborate`)에도 정식 공고를 함께 등록할 수 있다. 맨 윗줄은 그 선택에 따라 올라가는 곳을 말한다.
 * 게시판 등록이 실패하면 광장에도 올리지 않고 폼을 연 채 그 자리에 알린다(반만 올라간 채 조용히 넘어가지 않는다).
 */

import { ArrowLeft, Minus, Plus } from "lucide-react";
import { createElement, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";

import type { CollaborationMode } from "@toonstudio/contracts/collaboration";

import { PlazaRolePicker } from "./PlazaRolePicker";
import { PlazaCastPortrait } from "./avatar/PlazaCastPortrait";
import { resolveArchetypeForRole } from "./avatar/plaza-avatar-catalog";
import { GENRE_ORDER, usePlazaCopy } from "./plaza-copy";
import { PLAZA_GUILD_ICONS, PLAZA_ZONE_PIGMENT, zoneOfRole } from "./plaza-guild-icons";
import { plazaPrimaryProps } from "./plaza-primary-action";
import { PLAZA_ZONE_ROOM_ART } from "./plaza-room-art-catalog";
import { usePlazaStore } from "./plaza-store";
import type { ExtendedWebtoonRoleCode, PlazaLiveness, PlazaPostOpeningInput, PlazaPrimaryId, PlazaZoneId, WebtoonGenreTag } from "./plaza-types";
import { publishPlazaOpeningToBoard } from "./use-plaza-board-bridge";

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

const FOCUS_RING = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const field = "flex flex-col gap-1.5";
const labelCls = "text-sm font-medium text-fg";
const errorCls = "text-sm text-[var(--color-bad)]";
const GENRE_OPTIONS: readonly (WebtoonGenreTag | null)[] = [null, ...GENRE_ORDER];

export function PlazaPostComposer(props: PlazaPostComposerProps) {
  const { pc, pair, genreLabel, zoneLabel } = usePlazaCopy();
  const ids = useId();
  const genreRefs = useRef(new Map<string, HTMLButtonElement>());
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
  const [syncBoard, setSyncBoard] = useState(false);
  const [workMode, setWorkMode] = useState<CollaborationMode>("remote");
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [boardFailed, setBoardFailed] = useState(false);

  const titleShort = title.trim().length < 2;
  const rateLow = !Number.isFinite(rate) || rate < PLAZA_RATE_MIN;
  const offline = props.liveness === "offline";
  const primary = plazaPrimaryProps(props.primaryId, "post-submit");

  const onGenreKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % GENRE_OPTIONS.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + GENRE_OPTIONS.length) % GENRE_OPTIONS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = GENRE_OPTIONS.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const nextValue = GENRE_OPTIONS[next] ?? null;
    setGenre(nextValue);
    genreRefs.current.get(nextValue ?? "none")?.focus();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (titleShort || rateLow || roleCode === null || offline || sending) return;
    setSending(true);
    setBoardFailed(false);
    try {
      const cleanTitle = title.trim();
      const roundedRate = Math.round(rate);
      let collaborationPostId: string | null = null;
      if (syncBoard) {
        collaborationPostId = await publishPlazaOpeningToBoard({
          title: cleanTitle,
          roleCode,
          genre,
          budgetPerCutKrw: roundedRate,
          urgent,
          workMode,
        });
        if (collaborationPostId === null) {
          setBoardFailed(true);
          return;
        }
      }
      await props.onSubmit({
        title: cleanTitle,
        roleCode,
        genre,
        budgetPerCutKrw: roundedRate,
        urgent,
        ...(collaborationPostId ? { collaborationPostId } : {}),
      });
      props.onDone();
    } catch (error: unknown) {
      // 실패한 모집은 목록 줄에 '아직 서버에 올라가지 않았어요'로 남는다(입력값은 그 줄이 지닌다). 여기서는 목록으로 돌아간다.
      console.warn("[plaza] 모집 올리기 실패", error);
      props.onCancel();
    } finally {
      setSending(false);
    }
  };

  const stepButton = `inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-panel text-fg transition-colors duration-150 hover:bg-card disabled:opacity-40 motion-reduce:transition-none ${FOCUS_RING}`;
  const activeZone: PlazaZoneId = roleCode ? zoneOfRole(roleCode) : (initialZone ?? "character-art");
  const activeRoomArt = PLAZA_ZONE_ROOM_ART[activeZone];
  const activePigment = PLAZA_ZONE_PIGMENT[activeZone];

  return (
    <form className="flex flex-col gap-4 p-3 [word-break:keep-all]" onSubmit={submit} noValidate data-plaza-composer>
      <button
        type="button"
        onClick={props.onCancel}
        className={`inline-flex min-h-11 min-w-11 items-center gap-1.5 self-start rounded-lg px-2 text-sm text-fg-2 hover:text-fg ${FOCUS_RING}`}
      >
        <ArrowLeft className="size-4" strokeWidth={1.5} aria-hidden="true" />
        {pc("posts.back")}
      </button>
      <div
        data-testid="plaza-composer-room-banner"
        data-plaza-zone={activeZone}
        className="relative overflow-hidden rounded-xl border border-line bg-canvas"
      >
        <span
          aria-hidden="true"
          className="block h-16 w-full bg-card bg-cover bg-center [forced-colors:hidden]"
          style={{ backgroundImage: `url('${activeRoomArt.src}')` }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px]"
          style={{ backgroundColor: activePigment }}
        />
        <div className="flex items-center gap-2 border-t border-line bg-panel px-2.5 py-2">
          {roleCode ? <PlazaCastPortrait archetypeId={resolveArchetypeForRole(roleCode)} size={28} className="rounded-lg" /> : null}
          {createElement(PLAZA_GUILD_ICONS[activeZone], { size: 14, strokeWidth: 1.6, "aria-hidden": true, className: "shrink-0 text-fg-2" })}
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-fg">{zoneLabel(activeZone)}</p>
            <p className="truncate text-xs text-fg-2">{pc(activeRoomArt.craftSummaryKey)}</p>
          </div>
        </div>
      </div>
      <p className="text-sm text-fg-2" data-plaza-compose-where>{pc(syncBoard ? "compose.onlyBoard" : "compose.only")}</p>
      <div className={field}>
        <label htmlFor={`${ids}-title`} className={labelCls}>{pc("compose.title")}</label>
        <input
          id={`${ids}-title`}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={pc("compose.titlePh")}
          aria-invalid={tried && titleShort}
          aria-describedby={tried && titleShort ? `${ids}-title-err` : undefined}
          className={`min-h-11 rounded-lg border border-line bg-canvas px-3 text-sm text-fg placeholder:text-fg-3 ${FOCUS_RING}`}
        />
        {tried && titleShort ? <p id={`${ids}-title-err`} className={errorCls}>{pc("compose.titleShort")}</p> : null}
      </div>
      <div className={field}>
        <span className={labelCls} id={`${ids}-role`}>{pc("compose.role")}</span>
        <PlazaRolePicker value={roleCode} onChange={setRoleCode} initialZone={initialZone} idPrefix={`${ids}-picker`} />
        {tried && roleCode === null ? <p className={errorCls}>{pair({ ko: "직군을 골라 주세요", en: "Pick a role" })}</p> : null}
      </div>
      <div className={field}>
        <span className={labelCls} id={`${ids}-genre`}>{pc("compose.genre")}</span>
        <div role="radiogroup" aria-labelledby={`${ids}-genre`} className="-mx-1 flex gap-1.5 overflow-x-auto overscroll-x-contain px-1 pb-1 [scrollbar-width:thin]">
          {GENRE_OPTIONS.map((value, index) => {
            const checked = genre === value;
            const key = value ?? "none";
            return (
              <button
                key={key}
                ref={(node) => {
                  if (node) genreRefs.current.set(key, node);
                  else genreRefs.current.delete(key);
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                onClick={() => setGenre(value)}
                onKeyDown={(event) => onGenreKeyDown(event, index)}
                className={`min-h-11 shrink-0 rounded-lg border px-3 text-sm transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING} ${checked ? "border-fg font-medium text-fg" : "border-line text-fg-2 hover:text-fg"}`}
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
          <button
            type="button"
            className={stepButton}
            aria-label={pc("compose.rateDown")}
            disabled={!Number.isFinite(rate) || rate - RATE_STEP < PLAZA_RATE_MIN}
            onClick={() => setRate((r) => (Number.isFinite(r) ? Math.max(PLAZA_RATE_MIN, r - RATE_STEP) : PLAZA_RATE_MIN))}
          >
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
            className={`min-h-11 w-32 rounded-lg border border-line bg-canvas px-3 text-right text-sm tabular-nums text-fg ${FOCUS_RING}`}
          />
          <button type="button" className={stepButton} aria-label={pc("compose.rateUp")} onClick={() => setRate((r) => (Number.isFinite(r) ? Math.max(PLAZA_RATE_MIN, r + RATE_STEP) : PLAZA_RATE_DEFAULT))}>
            <Plus className="size-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
        {tried && rateLow ? <p className={errorCls}>{pc("compose.rateMin")}</p> : null}
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-canvas px-3 text-sm text-fg transition-colors duration-150 hover:border-line-strong focus-within:border-accent motion-reduce:transition-none">
        <input type="checkbox" checked={urgent} onChange={(event) => setUrgent(event.target.checked)} className={`size-5 shrink-0 accent-[var(--color-fg)] ${FOCUS_RING}`} />
        {pc("compose.urgent")}
      </label>

      {/* 정식 구인·의뢰 게시판 동시 등록 옵션 */}
      <div className="flex flex-col gap-1.5 border-t border-line pt-3">
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-canvas px-3 text-sm font-medium text-fg transition-colors duration-150 hover:border-line-strong focus-within:border-accent motion-reduce:transition-none">
          <input
            type="checkbox"
            data-testid="plaza-sync-board-checkbox"
            checked={syncBoard}
            onChange={(event) => {
              setSyncBoard(event.target.checked);
              setBoardFailed(false);
            }}
            className={`size-5 shrink-0 accent-[var(--color-fg)] ${FOCUS_RING}`}
          />
          <span>{pc("board.syncLabel")}</span>
        </label>
        <p className="text-xs text-fg-3">{pc("board.syncHint")}</p>
        {boardFailed ? <p className={errorCls} role="alert">{pc("board.syncFail")}</p> : null}
        {syncBoard ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label htmlFor={`${ids}-workmode`} className="text-xs font-medium text-fg-2">
              {pc("board.workMode")}
            </label>
            <select
              id={`${ids}-workmode`}
              value={workMode}
              onChange={(event) => setWorkMode(event.target.value as CollaborationMode)}
              className={`min-h-11 rounded-lg border border-line bg-panel px-3 text-xs text-fg ${FOCUS_RING}`}
            >
              <option value="remote">{pc("board.modeRemote")}</option>
              <option value="hybrid">{pc("board.modeHybrid")}</option>
              <option value="onsite">{pc("board.modeOnsite")}</option>
            </select>
          </div>
        ) : null}
      </div>

      <p className="text-sm text-fg-3">{pc("money")}</p>
      {offline ? <p className="text-sm text-fg-2">{pc("live.offline")}</p> : null}
      <div className="sticky bottom-[calc(var(--site-bottom-tabs-height,0px)+8px)] flex gap-2 bg-canvas py-1 lg:bottom-0 lg:bg-panel lg:py-3">
        <button
          type="submit"
          aria-disabled={offline || sending}
          data-plaza-primary={primary["data-plaza-primary"]}
          className={`min-h-11 flex-1 rounded-lg px-4 text-sm font-medium transition-opacity duration-150 aria-disabled:opacity-50 ${FOCUS_RING} ${primary.className}`}
        >
          {sending ? pc("sync.pending") : pc("posts.open")}
        </button>
        <button type="button" onClick={props.onCancel} className={`min-h-11 min-w-11 rounded-lg border border-line px-4 text-sm text-fg-2 hover:text-fg ${FOCUS_RING}`}>
          {pc("compose.cancel")}
        </button>
      </div>
    </form>
  );
}
