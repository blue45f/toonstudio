/**
 * 진행 2 · 작업 지시서: 공정 용어를 고르고 컷 수·마감·메모를 적으면 내 언어 지시서와 상대 언어 지시서를 나란히 만든다.
 * 용어는 용어집에 있는 번역만 쓴다(지어내지 않는다). 복사하거나 대화 입력창에 넣는다(보내지 않는다).
 */

import { Copy, MessageSquare } from "lucide-react";
import { useState } from "react";

import { PLAZA_LANGUAGE_OPTIONS, WEBTOON_GLOSSARY_TERMS, translateWebtoonWorkOrder } from "../../plaza-global-sourcing-bridge";
import type { PlazaLanguageCode } from "../../plaza-global-sourcing-bridge";
import { usePlazaCopy } from "../plaza-copy";
import { plazaPrimaryProps } from "../plaza-primary-action";
import type { BriefDraft } from "../plaza-progress-store";
import { usePlazaStore } from "../plaza-store";

import { STEP_BUTTON, STEP_FIELD, STEP_LABEL, STEP_NOTE, STEP_QUIET_BUTTON, STEP_TEXT_BUTTON, copyText } from "./plaza-step-ui";
import type { PlazaStepProps } from "./plaza-step-ui";

const CHAT_LIMIT = 280;

function isLanguageCode(value: string): value is PlazaLanguageCode {
  return PLAZA_LANGUAGE_OPTIONS.some((option) => option.code === value);
}

export function PlazaStepBrief({ post, slot, assignee, primaryId, progress }: PlazaStepProps) {
  const { isKo, pc, krw } = usePlazaCopy();
  const L = (ko: string, en: string) => (isKo ? ko : en);
  const setTalkDraft = usePlazaStore((state) => state.setTalkDraft);
  const [notice, setNotice] = useState<string | null>(null);
  const ownLang: PlazaLanguageCode = isKo ? "ko" : "en";
  const brief: BriefDraft = progress.record.brief ?? { termIds: [], cutCount: 0, deadline: "", note: "", lang: ownLang };
  const lang: PlazaLanguageCode = isLanguageCode(brief.lang) ? brief.lang : ownLang;
  const setBrief = (patch: Partial<BriefDraft>) => progress.update({ brief: { ...brief, ...patch } });

  const ready = brief.termIds.length > 0 && brief.cutCount > 0;
  const deadline = brief.deadline.trim() || L("미정", "TBD");
  const input = { termIds: brief.termIds, cutCount: brief.cutCount, deadlineKstLabel: deadline, ratePerCutKrw: slot.budgetPerCutKrw, customNoteKo: brief.note };
  const ownBrief = ready ? (isKo ? translateWebtoonWorkOrder({ ...input, targetLang: "ko" }).koBrief : translateWebtoonWorkOrder({ ...input, targetLang: "en" }).translatedBrief) : "";
  const sameLang = lang === ownLang;
  const target = ready && !sameLang ? translateWebtoonWorkOrder({ ...input, targetLang: lang }) : null;

  const terms = WEBTOON_GLOSSARY_TERMS.filter((term) => brief.termIds.includes(term.id));
  const chatLine = [
    terms.map((term) => (isKo ? term.ko : term.translations.en)).join(" · "),
    L(`${brief.cutCount}컷`, `${brief.cutCount} panels`),
    deadline,
  ].join(" · ");
  const chatText = (target ? `${chatLine} / ${terms.map((term) => term.translations[lang]).join(" · ")}` : chatLine).slice(0, CHAT_LIMIT);

  const toggleTerm = (id: string) =>
    setBrief({ termIds: brief.termIds.includes(id) ? brief.termIds.filter((item) => item !== id) : [...brief.termIds, id] });

  const toTalk = () => {
    setTalkDraft({ text: chatText, targetId: assignee?.id ?? null, targetProvenance: assignee?.provenance ?? null });
    progress.complete(2, { brief });
  };
  const copy = async () => {
    const ok = await copyText(target ? target.translatedBrief : ownBrief);
    setNotice(ok ? L("지시서를 복사했어요", "Brief copied") : L("복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요.", "Couldn't copy. Select the text and copy it yourself."));
    if (ok) progress.complete(2, { brief });
  };

  const id = `plaza-brief-${post.postId}-${slot.slotId}`;
  const primary = plazaPrimaryProps(primaryId, "step-2");

  return (
    <div className="flex flex-col gap-3" data-testid="plaza-step-brief">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs text-fg-2">{L("공정", "Tasks")}</legend>
        <div className="flex flex-wrap gap-2">
          {WEBTOON_GLOSSARY_TERMS.map((term) => {
            const on = brief.termIds.includes(term.id);
            return (
              <button
                key={term.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleTerm(term.id)}
                className={`${STEP_BUTTON} border text-left [word-break:keep-all] ${on ? "border-fg font-medium text-fg" : "border-line bg-panel text-fg-2 hover:text-fg"}`}
              >
                {isKo ? term.ko : term.translations.en}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={STEP_LABEL} htmlFor={`${id}-cuts`}>
          {L("컷 수", "Panels")}
          <input id={`${id}-cuts`} type="number" min={1} max={200} inputMode="numeric" className={`${STEP_FIELD} tabular-nums`} value={brief.cutCount > 0 ? brief.cutCount : ""} onChange={(e) => setBrief({ cutCount: Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0))) })} />
        </label>
        <label className={STEP_LABEL} htmlFor={`${id}-deadline`}>
          {L("마감", "Deadline")}
          <input id={`${id}-deadline`} className={STEP_FIELD} placeholder={L("예: 금요일 22시", "e.g. Fri 10 pm KST")} value={brief.deadline} data-user-content onChange={(e) => setBrief({ deadline: e.target.value })} />
        </label>
        <label className={STEP_LABEL} htmlFor={`${id}-lang`}>
          {L("상대 언어", "Their language")}
          <select id={`${id}-lang`} className={STEP_FIELD} value={lang} onChange={(e) => setBrief({ lang: e.target.value })}>
            {PLAZA_LANGUAGE_OPTIONS.map((option) => (
              <option key={option.code} value={option.code}>
                {isKo ? option.labelKo : option.labelEn}
              </option>
            ))}
          </select>
        </label>
        <label className={`${STEP_LABEL} sm:col-span-3`} htmlFor={`${id}-note`}>
          {L("메모", "Note")}
          <input id={`${id}-note`} className={STEP_FIELD} placeholder={L("예: 레이어 이름 그대로 두기", "e.g. keep layer names as they are")} value={brief.note} data-user-content onChange={(e) => setBrief({ note: e.target.value })} />
        </label>
      </div>
      <p className={STEP_NOTE}>{L(`컷당 ${krw(slot.budgetPerCutKrw)}원 · 이 모집의 금액으로 써요`, `₩${krw(slot.budgetPerCutKrw)} per panel · taken from this opening`)}</p>
      {!ready ? <p className={STEP_NOTE}>{L("공정을 하나 이상 고르고 컷 수를 적으면 지시서가 만들어져요.", "Pick at least one task and enter the panel count to build the brief.")}</p> : null}
      {ready ? (
        <div className={`grid gap-2 ${target ? "sm:grid-cols-2" : ""}`}>
          <pre className="whitespace-pre-wrap rounded-lg border border-line bg-canvas p-3 font-sans text-xs leading-relaxed text-fg-2" data-user-content>
            {ownBrief}
          </pre>
          {target ? (
            <pre lang={lang} data-testid="plaza-translated-work-order" data-user-content className="whitespace-pre-wrap rounded-lg border border-line-strong bg-canvas p-3 font-sans text-xs leading-relaxed text-fg">
              {target.translatedBrief}
            </pre>
          ) : null}
        </div>
      ) : null}
      {ready && sameLang ? (
        <p className={STEP_NOTE}>
          {L("내 언어와 같아서 옮기지 않았어요.", "Same language as yours, so nothing was translated.")}{" "}
          <button type="button" className={STEP_TEXT_BUTTON} onClick={() => progress.complete(2, { brief })}>
            {pc("step.briefSkip")}
          </button>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-testid="plaza-insert-brief-to-chat-btn" disabled={!ready} className={`${STEP_BUTTON} ${primary.className}`} data-plaza-primary={primary["data-plaza-primary"]} onClick={toTalk}>
          <MessageSquare className="size-4" strokeWidth={1.5} aria-hidden="true" />
          {pc("step.briefToTalk")}
        </button>
        <button type="button" disabled={!ready} className={STEP_QUIET_BUTTON} onClick={() => void copy()}>
          <Copy className="size-4" strokeWidth={1.5} aria-hidden="true" />
          {pc("step.briefCopy")}
        </button>
      </div>
      {notice ? (
        <p role="status" className="text-xs text-fg-2">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
