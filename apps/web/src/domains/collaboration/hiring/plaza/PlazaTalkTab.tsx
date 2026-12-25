/**
 * 대화 탭: 공개 대화(모집 하나 또는 광장 전체). 1:1은 없다 — '말 걸기'는 공개 대화에 이름을 불러 남기는 일이다.
 * 머리(범위 · 더 보기) → 목록(오래된 것 위, 최근 50개까지, 발화자 전신 미니 아바타 + 바닥에서 보기 연동) → 입력 줄 → 통화 전 카메라·마이크 확인.
 */

import { Clock, MapPin, MoreHorizontal } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";

import { DeviceTest } from "../CreatorMeetingDeviceTest";
import { PLAZA_LANGUAGE_OPTIONS, getPlazaLanguageOption, translatePlazaChatSnippet } from "../plaza-global-sourcing-bridge";
import type { PlazaLanguageCode } from "../plaza-global-sourcing-bridge";

import { PlazaCastPortrait } from "./avatar/PlazaCastPortrait";
import { normalizeSpeakerKey, resolveArchetypeForRole } from "./avatar/plaza-avatar-catalog";
import { usePlazaCopy } from "./plaza-copy";
import { PLAZA_ZONE_PIGMENT } from "./plaza-guild-icons";
import { PLAZA_LANDMARK_ART_URLS } from "./plaza-room-art-catalog";
import { usePlazaStore } from "./plaza-store";
import type { PlazaActor, PlazaData, PlazaLiveness, PlazaPerson, PlazaPost, PlazaPrimaryId } from "./plaza-types";
import { PlazaTalkComposer } from "./PlazaTalkComposer";
import { usePlazaMessages } from "./use-plaza-messages";
import type { PlazaTalkMessage } from "./use-plaza-messages";

export interface PlazaTalkTabProps {
  readonly posts: readonly PlazaPost[];
  readonly selectedPostId: string | null;
  readonly actor: PlazaActor;
  readonly liveness: PlazaLiveness;
  readonly streamEvents: PlazaData["streamEvents"];
  readonly primaryId: PlazaPrimaryId | null;
  /** 초안 대상 이름·예시 여부·발화자 아바타 매칭용. */
  readonly people: readonly PlazaPerson[];
}

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const SMALL_BUTTON = `inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-3 text-sm ${FOCUS}`;
const TALK_STARTER_PRESETS = [
  { id: "ink", chipKey: "shout.chip1" as const, textKey: "shout.preset1" as const },
  { id: "color", chipKey: "shout.chip2" as const, textKey: "shout.preset2" as const },
  { id: "bg3d", chipKey: "shout.chip3" as const, textKey: "shout.preset3" as const },
  { id: "ready", chipKey: "shout.chip4" as const, textKey: "shout.preset4" as const },
] as const;

function MessageRow({
  message,
  speakerPerson,
  preview,
  onWalkToSpeaker,
  onResend,
  onDiscard,
}: {
  readonly message: PlazaTalkMessage;
  readonly speakerPerson: PlazaPerson | null;
  readonly preview: string | null;
  readonly onWalkToSpeaker: (personId: string) => void;
  readonly onResend: () => void;
  readonly onDiscard: () => void;
}) {
  const { pc, isKo } = usePlazaCopy();
  const time = message.createdAtMs > 0 ? new Intl.DateTimeFormat(isKo ? "ko-KR" : "en-US", { hour: "2-digit", minute: "2-digit" }).format(message.createdAtMs) : null;
  const pending = message.sync === "pending" || message.sync === "slow";
  const archetypeId = speakerPerson ? resolveArchetypeForRole(speakerPerson.roleCode, speakerPerson.avatarArchetype) : "line-artist";
  const pigment = speakerPerson ? PLAZA_ZONE_PIGMENT[speakerPerson.zone] : "var(--color-fg-3)";

  return (
    <li
      className="flex items-start gap-2.5 rounded-xl border border-line bg-panel px-3 py-2.5 [word-break:keep-all]"
      data-provenance={message.provenance}
      data-sync={message.sync}
    >
      <PlazaCastPortrait archetypeId={archetypeId} size={28} className="mt-0.5 rounded-lg" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span
              aria-hidden="true"
              data-plaza-speaker-pigment={speakerPerson?.zone ?? "default"}
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: pigment }}
            />
            {message.senderName ? (
              <span className="font-semibold text-fg" data-user-content>
                {message.senderName}
              </span>
            ) : (
              <span className="font-medium text-fg-2">{pc("talk.noName")}</span>
            )}
            {message.roleLabel ? (
              <span className="text-fg-2" data-user-content>
                {message.roleLabel}
              </span>
            ) : null}
            {message.provenance === "example" ? <span className="rounded-sm border border-dashed border-line-strong px-1 text-fg-3">{pc("ex.tag")}</span> : null}
            {time && !pending ? <span className="text-fg-3 tabular-nums">{time}</span> : null}
          </p>
          {speakerPerson ? (
            <button
              type="button"
              onClick={() => onWalkToSpeaker(speakerPerson.id)}
              className={`inline-flex min-h-11 min-w-11 items-center gap-1 rounded-md border border-line bg-canvas px-2.5 text-xs text-fg-2 hover:border-line-strong hover:text-fg ${FOCUS}`}
            >
              <MapPin className="size-3 shrink-0" aria-hidden="true" />
              <span>{pc("people.showOnFloor")}</span>
            </button>
          ) : null}
        </div>
        <p className={`text-sm [word-break:keep-all] ${pending ? "text-fg-3" : "text-fg"}`} data-user-content>
          {message.text}
        </p>
        {preview ? <p className="text-xs text-fg-3">{preview}</p> : null}
        {pending ? (
          <p className="flex items-center gap-1 text-xs text-fg-3">
            <Clock className="size-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            {pc(message.sync === "slow" ? "talk.slow" : "talk.sending")}
          </p>
        ) : null}
        {message.sync === "failed" ? (
          <p className="flex flex-wrap items-center gap-2 text-xs text-bad" role="alert">
            {pc("talk.fail")}
            <button type="button" className={`${SMALL_BUTTON} border border-line text-fg hover:bg-card`} onClick={onResend}>
              {pc("sync.resend")}
            </button>
            <button type="button" className={`${SMALL_BUTTON} text-fg-2 hover:text-fg`} onClick={onDiscard}>
              {pc("sync.discard")}
            </button>
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function PlazaTalkTab({ posts, selectedPostId, actor, liveness, streamEvents, primaryId, people }: PlazaTalkTabProps) {
  const { pc, isKo } = usePlazaCopy();
  const exampleMode = usePlazaStore((state) => state.exampleMode);
  const requestWalkTo = usePlazaStore((state) => state.requestWalkTo);
  const setTalkDraft = usePlazaStore((state) => state.setTalkDraft);
  const talkScopeRequest = usePlazaStore((state) => state.talkScopeRequest);
  const clearTalkScopeRequest = usePlazaStore((state) => state.clearTalkScopeRequest);
  const baseId = useId();
  const selectedPost = posts.find((post) => post.postId === selectedPostId);
  const postScopeOk = selectedPost !== undefined && selectedPost.provenance === "server" && selectedPost.sync === "synced";

  const [scopeFor, setScopeFor] = useState<{ postId: string | null; scope: "post" | "all" }>(() => ({
    postId: selectedPostId,
    scope: talkScopeRequest ? talkScopeRequest.scope : "post",
  }));
  let scopeState = scopeFor;
  if (scopeFor.postId !== selectedPostId) {
    scopeState = { postId: selectedPostId, scope: talkScopeRequest ? talkScopeRequest.scope : "post" };
    setScopeFor(scopeState);
  }
  useEffect(() => {
    if (!talkScopeRequest) return;
    if (usePlazaStore.getState().talkScopeRequest !== talkScopeRequest) return;
    setScopeFor({ postId: selectedPostId, scope: talkScopeRequest.scope });
    clearTalkScopeRequest();
  }, [talkScopeRequest, selectedPostId, clearTalkScopeRequest]);
  const scope: "post" | "all" = postScopeOk && scopeState.scope === "post" ? "post" : "all";
  const partyId = scope === "post" && selectedPost ? selectedPost.postId : null;

  const [moreOpen, setMoreOpen] = useState(false);
  const [previewOn, setPreviewOn] = useState(false);
  const [previewLang, setPreviewLang] = useState<PlazaLanguageCode>("en");
  const [deviceOpen, setDeviceOpen] = useState(false);

  const talk = usePlazaMessages({ partyId, streamEvents, includeExamples: exampleMode });
  // 연결 상태는 셸의 상태 줄 하나가 말한다. 광장이 불러오는 중·응답 없음·오프라인이면 대화 탭은 따로 상태 글을 내지 않는다
  // (입력 줄이 보낼 수 없는 이유를 한 번 말한다). 광장은 멀쩡한데 대화만 못 불러왔을 때만 여기서 [다시 시도].
  const shellHealthy = liveness === "live" || liveness === "polling" || liveness === "stale";

  const personBySpeakerKey = useMemo(() => {
    const map = new Map<string, PlazaPerson>();
    for (const person of people) {
      map.set(normalizeSpeakerKey(person.name), person);
    }
    return map;
  }, [people]);

  const previewOf = (text: string): string | null => {
    if (!previewOn) return null;
    const result = translatePlazaChatSnippet(text, previewLang);
    return result.parts.length > 0 ? `${getPlazaLanguageOption(previewLang).shortCode} · ${result.parts.join(" · ")}` : null;
  };

  const segment = (value: "post" | "all", label: string) => (
    <button
      type="button"
      aria-pressed={scope === value}
      onClick={() => setScopeFor({ postId: selectedPostId, scope: value })}
      className={`min-h-11 flex-1 rounded-md px-3 text-sm ${FOCUS} ${scope === value ? "border border-fg font-medium text-fg" : "border border-transparent text-fg-2 hover:text-fg"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-3 p-3 [word-break:keep-all]" data-testid="plaza-talk-tab" data-plaza-talk-scope={scope}>
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {postScopeOk ? (
            <div role="group" aria-label={pc("tab.talk")} className="flex rounded-lg border border-line p-0.5">
              {segment("post", pc("talk.scopePost"))}
              {segment("all", pc("talk.scopeAll"))}
            </div>
          ) : (
            <p className="flex min-h-11 items-center text-sm font-medium text-fg">{pc("talk.scopeAll")}</p>
          )}
          {scope === "post" && selectedPost ? (
            <p className="truncate text-xs text-fg-2" data-user-content>
              {selectedPost.title}
            </p>
          ) : null}
        </div>
        <button type="button" aria-expanded={moreOpen} aria-controls={`${baseId}-more`} aria-label={pc("more.menu")} onClick={() => setMoreOpen((open) => !open)} className={`${SMALL_BUTTON} border border-line text-fg-2 hover:text-fg`}>
          <MoreHorizontal className="size-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      {moreOpen ? (
        <div id={`${baseId}-more`} className="flex flex-col gap-2 rounded-lg border border-line bg-canvas p-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 text-sm text-fg focus-within:outline focus-within:outline-1 focus-within:outline-accent">
            <input type="checkbox" checked={previewOn} onChange={(e) => setPreviewOn(e.target.checked)} className={`size-5 shrink-0 accent-[var(--color-fg)] ${FOCUS}`} />
            {pc("talk.preview")}
          </label>
          {previewOn ? (
            <select aria-label={pc("talk.preview")} value={previewLang} onChange={(e) => setPreviewLang(e.target.value as PlazaLanguageCode)} className={`min-h-11 rounded-lg border border-line bg-canvas px-3 text-sm text-fg ${FOCUS}`}>
              {PLAZA_LANGUAGE_OPTIONS.filter((option) => option.code !== "ko").map((option) => (
                <option key={option.code} value={option.code}>
                  {isKo ? option.labelKo : option.labelEn}
                </option>
              ))}
            </select>
          ) : null}
          <p className="text-xs text-fg-3">{pc("talk.previewNote")}</p>
        </div>
      ) : null}

      {talk.atLimit ? <p className="text-xs text-fg-3">{pc("talk.limit")}</p> : null}
      {talk.status === "error" && shellHealthy ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-fg-2" role="alert">
          {pc("err.server")}
          <button type="button" className={`${SMALL_BUTTON} border border-line text-fg hover:bg-card`} onClick={talk.reload}>
            {pc("act.retry")}
          </button>
        </p>
      ) : null}
      {talk.status === "ready" && shellHealthy && talk.messages.length === 0 ? (
        <div
          data-testid="plaza-talk-empty-cafe"
          className="flex flex-col gap-2.5 rounded-xl border border-line bg-canvas p-3 [word-break:keep-all]"
        >
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="size-12 shrink-0 rounded-lg border border-line bg-card bg-cover bg-center [forced-colors:hidden]"
              style={{ backgroundImage: `url('${PLAZA_LANDMARK_ART_URLS["campfire-coffee"]}')` }}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-fg">{pc("talk.empty")}</p>
              <p className="mt-0.5 text-xs text-fg-2">{pc("shout.presetsLabel")}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TALK_STARTER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`plaza-talk-starter-${preset.id}`}
                onClick={() => setTalkDraft({ text: pc(preset.textKey), targetId: null, targetProvenance: null })}
                className={`inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:bg-card hover:text-fg motion-reduce:transition-none ${FOCUS}`}
              >
                {pc(preset.chipKey)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {talk.messages.length > 0 ? (
        <ol aria-label={pc("tab.talk")} className="flex flex-col gap-2">
          {talk.messages.map((message) => (
            <MessageRow
              key={message.id}
              message={message}
              speakerPerson={message.senderName ? (personBySpeakerKey.get(normalizeSpeakerKey(message.senderName)) ?? null) : null}
              preview={previewOf(message.text)}
              onWalkToSpeaker={(personId) => requestWalkTo({ personId })}
              onResend={() => talk.resend(message.id)}
              onDiscard={() => talk.discard(message.id)}
            />
          ))}
        </ol>
      ) : null}

      {talk.messages.length > 0 ? (
        <div
          role="group"
          aria-label={pc("shout.presetsLabel")}
          data-testid="plaza-talk-quick-starters"
          className="flex flex-wrap gap-1.5"
        >
          {TALK_STARTER_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`plaza-talk-starter-${preset.id}`}
              onClick={() => setTalkDraft({ text: pc(preset.textKey), targetId: null, targetProvenance: null })}
              className={`inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:bg-card hover:text-fg motion-reduce:transition-none ${FOCUS}`}
            >
              {pc(preset.chipKey)}
            </button>
          ))}
        </div>
      ) : null}

      <PlazaTalkComposer scope={scope} actor={actor} liveness={liveness} primaryId={primaryId} onSend={talk.send} />

      <div className="border-t border-line pt-2">
        <button type="button" aria-expanded={deviceOpen} aria-controls={`${baseId}-device`} onClick={() => setDeviceOpen((open) => !open)} className={`${SMALL_BUTTON} -mx-3 w-[calc(100%+1.5rem)] justify-start text-fg-2 hover:text-fg`}>
          {pc("device.link")}
        </button>
        {deviceOpen ? (
          <div id={`${baseId}-device`} className="flex flex-col gap-2 text-sm text-fg-2">
            <p data-testid="plaza-webrtc-zero-cost-guard" className="text-xs text-fg-3">
              {pc("device.note")}
            </p>
            <DeviceTest inline />
          </div>
        ) : null}
      </div>
    </div>
  );
}
