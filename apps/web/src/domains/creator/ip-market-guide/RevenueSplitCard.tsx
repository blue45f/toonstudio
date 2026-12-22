import { useEffect, useId, useRef, useState } from "react";

import { useCopyFeedback } from "../ai/assist/use-copy-feedback";

import { readAmount } from "./read-amount";
import { splitRevenue } from "./revenue-split";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface PersonDraft {
  readonly id: number;
  readonly name: string;
  readonly weight: string;
}

const MAX_PEOPLE = 20;
const MAX_SALE = 1_000_000_000_000;
const won = (amount: number) => `₩${amount.toLocaleString("ko-KR")}`;

/** 함께 만든 사람끼리 판매 금액을 나눠 보는 계산기. */
export function RevenueSplitCard() {
  const bt = useBilingual("GrowthToolsHub");
  const id = useId();
  const [sale, setSale] = useState("");
  const [fee, setFee] = useState("");
  const [people, setPeople] = useState<readonly PersonDraft[]>([1, 2].map((key) => ({ id: key, name: "", weight: "" })));
  const { canCopy, copy, copied, failed } = useCopyFeedback<"split">();
  // 사람을 더하면 새 이름 칸으로, 빼면 더하기 단추로 초점을 옮긴다. 누른 단추가 사라져 초점을 잃지 않게 한다.
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current) document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  }, [people]);

  const total = readAmount(sale, MAX_SALE);
  const feePercent = fee.trim() ? readAmount(fee, 100) : 0;
  const result = total && feePercent !== null
    ? splitRevenue({
      sale: total,
      feePercent,
      people: people.flatMap(({ id: key, name, weight }) => (name.trim() ? [{ id: String(key), name: name.trim(), weight: readAmount(weight, 10_000) ?? 0 }] : [])),
    })
    : null;
  const summary = result
    ? result.fee > 0
      ? formatI18nTemplate(bt("수수료 {fee}을 뺀 {pool}을 나눴어요.", "{pool} is shared after a fee of {fee}."), { fee: won(result.fee), pool: won(result.pool) })
      : formatI18nTemplate(bt("{pool}을 나눴어요.", "{pool} is shared."), { pool: won(result.pool) })
    : "";
  const edit = (key: number, change: Partial<PersonDraft>) =>
    setPeople((current) => current.map((person) => (person.id === key ? { ...person, ...change } : person)));

  return (
    <section className="img-hub-card" aria-labelledby={`${id}-title`} data-testid="revenue-split-card">
      <h3 id={`${id}-title`} className="img-hub-section-title">{bt("함께 만든 사람끼리 수익 나누기", "Split revenue between collaborators")}</h3>
      <p className="img-hub-muted">
        {bt(
          "계산만 해요. 돈을 받거나 보내지 않고, 적은 내용은 저장하지 않아요. 세금은 빼지 않은 금액이에요.",
          "This only does the math. It does not take or send money, and nothing you type is saved. Taxes are not deducted.",
        )}
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
        <label className="text-xs font-bold text-fg-2">
          {bt("판매 금액 (원)", "Sales (KRW)")}
          <input type="number" inputMode="numeric" min={0} max={MAX_SALE} className="img-hub-input img-hub-num mt-1" value={sale} onChange={(event) => setSale(event.target.value)} />
        </label>
        <label className="text-xs font-bold text-fg-2">
          {bt("판매처 수수료 (%)", "Store fee (%)")}
          <input type="number" inputMode="decimal" min={0} max={100} step="any" className="img-hub-input img-hub-num mt-1" value={fee} onChange={(event) => setFee(event.target.value)} aria-describedby={`${id}-fee`} />
        </label>
      </div>
      <p id={`${id}-fee`} className="img-hub-muted">{bt("수수료는 판매처와 계약마다 달라요. 비워 두면 빼지 않아요.", "Fees differ by store and contract. Leave it empty to deduct nothing.")}</p>

      {people.map((person, index) => {
        const order = { n: index + 1 };
        return (
          <div key={person.id} className="flex flex-wrap items-end gap-2">
            <input
              id={`${id}-name-${person.id}`}
              className="img-hub-input min-w-[min(100%,8rem)] flex-1"
              value={person.name}
              onChange={(event) => edit(person.id, { name: event.target.value })}
              aria-label={formatI18nTemplate(bt("{n}번째 사람 이름", "Name of person {n}"), order)}
              placeholder={bt("이름", "Name")}
              maxLength={60}
            />
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={10_000}
              step="any"
              className="img-hub-input img-hub-num max-w-[8rem] flex-1"
              value={person.weight}
              onChange={(event) => edit(person.id, { weight: event.target.value })}
              aria-label={formatI18nTemplate(bt("{n}번째 사람 비중", "Share of person {n}"), order)}
              placeholder={bt("비중", "Share")}
            />
            {people.length > 1 ? (
              <button
                type="button"
                className="img-hub-btn"
                aria-label={formatI18nTemplate(bt("{n}번째 사람 빼기", "Remove person {n}"), order)}
                onClick={() => {
                  focusNext.current = `${id}-add`;
                  setPeople((current) => current.filter(({ id: key }) => key !== person.id));
                }}
              >
                {bt("빼기", "Remove")}
              </button>
            ) : null}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <button
          id={`${id}-add`}
          type="button"
          className="img-hub-btn"
          disabled={people.length >= MAX_PEOPLE}
          onClick={() => {
            const key = Math.max(0, ...people.map(({ id: used }) => used)) + 1;
            focusNext.current = `${id}-name-${key}`;
            setPeople((current) => [...current, { id: key, name: "", weight: "" }]);
          }}
        >
          {bt("사람 더하기", "Add a person")}
        </button>
        <a href="/market/seller" className="img-hub-btn">{bt("마켓 판매 관리 열기", "Open market sales")}</a>
      </div>

      <div className="flex flex-col gap-2">
        <p role="status" className="img-hub-muted img-hub-num">
          {summary || bt("판매 금액과 사람마다 이름, 비중을 적으면 나눠 드려요. 비중은 5:3:2나 50, 30, 20처럼 적으면 돼요.", "Enter the sales and each person's name and share. Shares can be 5, 3 and 2 or 50, 30 and 20.")}
        </p>
        {result ? (
          <ul className="img-hub-step-list">
            {result.shares.map((share) => (
              <li key={share.id} className="img-hub-step-item">
                <strong className="min-w-0 text-xs font-bold text-fg [overflow-wrap:anywhere]">{share.name}</strong>
                <span className="img-hub-num text-xs font-bold text-fg">{`${share.percent}% · ${won(share.amount)}`}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {result && canCopy ? (
        <button type="button" className="img-hub-btn self-start" onClick={() => copy("split", [summary, ...result.shares.map(({ name, percent, amount }) => `${name}: ${percent}% ${won(amount)}`)].join("\n"))}>
          {copied ? bt("복사했어요", "Copied") : bt("결과 복사", "Copy result")}
        </button>
      ) : null}
      {failed ? <p role="alert" className="text-xs text-bad">{bt("복사하지 못했어요. 위 결과를 직접 골라 복사해 주세요.", "Could not copy. Select the result above and copy it yourself.")}</p> : null}
    </section>
  );
}
