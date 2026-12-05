import { useState } from "react";

import {
  MARKET_UPDATE_PRODUCTS,
  MARKET_UPDATE_REVIEWED_ON,
  getMarketUpdateProduct,
  type MarketBriefText,
} from "./studio-market-update-brief";

import { cn } from "@/shared/lib/utils";

function pick(text: MarketBriefText, locale: "ko" | "en"): string {
  return locale === "ko" ? text.ko : text.en;
}

const COPY = {
  ko: {
    kicker: "공개 노트 스냅샷",
    title: "최근 업데이트와 설계 제안",
    intro:
      "공식 릴리스 노트만 인용합니다. 적용됨은 이미 연결된 동작이고, 제안은 아직 없는 동작입니다. 이 화면이 기능을 넣지는 않습니다.",
    reviewed: `출처를 확인한 날 ${MARKET_UPDATE_REVIEWED_ON}. 페이지를 열 때 외부 사이트를 다시 받지 않습니다.`,
    how: "보는 순서",
    steps: [
      "제품을 고릅니다.",
      "버전, 날짜, 공식 노트를 확인합니다.",
      "적용됨과 제안 배지를 구분해 읽습니다.",
    ],
    notes: "공식 노트",
    proposals: "동작 대조",
    proposal: "제안",
    live: "적용됨",
    openSource: "공식 노트 열기",
    productGroup: "비교할 제품",
  },
  en: {
    kicker: "Public note snapshot",
    title: "Recent updates and design proposals",
    intro:
      "Only official release notes are quoted. In the product means the behavior is wired. Proposal means it is not. This screen does not add features.",
    reviewed: `Sources checked on ${MARKET_UPDATE_REVIEWED_ON}. Opening this page does not fetch those sites again.`,
    how: "How to read this",
    steps: [
      "Choose a product.",
      "Check the version, date, and official note.",
      "Read In the product and Proposal badges separately.",
    ],
    notes: "Public notes",
    proposals: "What we did with it",
    proposal: "Proposal",
    live: "In the product",
    openSource: "Open the official note",
    productGroup: "Products to compare",
  },
} as const;

export function StudioMarketUpdateBriefSection({ locale }: { locale: "ko" | "en" }) {
  const copy = COPY[locale];
  const initialProduct = MARKET_UPDATE_PRODUCTS[0];
  const [productId, setProductId] = useState<string>(initialProduct ? initialProduct.id : "");
  const product = getMarketUpdateProduct(productId);

  return (
    <section
      id="market-update-brief"
      data-testid="market-update-brief"
      aria-labelledby="market-update-brief-title"
      className="scroll-mt-24 space-y-5 rounded-3xl border border-line bg-panel p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold tracking-wide text-fg-2">{copy.kicker}</p>
          <h2 id="market-update-brief-title" className="mt-1 text-xl font-bold text-fg sm:text-2xl">
            {copy.title}
          </h2>
          <p className="mt-2 text-sm leading-6 text-fg-2">{copy.intro}</p>
        </div>
        <p className="text-xs leading-5 text-fg-2">{copy.reviewed}</p>
      </div>

      <div className="rounded-2xl border border-line bg-card px-4 py-3">
        <h3 className="text-sm font-bold text-fg">{copy.how}</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-6 text-fg-2">
          {copy.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>

      <div role="group" aria-label={copy.productGroup} className="flex flex-wrap gap-2">
        {MARKET_UPDATE_PRODUCTS.map((item) => {
          const selected = item.id === product.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`market-update-product-${item.id}`}
              aria-pressed={selected}
              onClick={() => setProductId(item.id)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full border px-3 text-sm font-semibold text-fg",
                selected ? "border-accent bg-raised" : "border-line bg-card",
              )}
            >
              {item.name}
            </button>
          );
        })}
      </div>

      <div data-testid="market-update-detail" className="space-y-4">
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-fg">{copy.notes}</h3>
          {product.notes.map((note) => (
            <article key={note.id} className="rounded-2xl border border-line bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-base font-bold text-fg">
                  {product.name} {note.version}
                </h4>
                <time dateTime={note.releasedOn} className="text-sm font-semibold text-fg">
                  {note.releasedOn}
                </time>
              </div>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-fg-2">
                {note.highlights.map((highlight) => (
                  <li key={pick(highlight, locale)}>{pick(highlight, locale)}</li>
                ))}
              </ul>
              <a
                href={note.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-fg underline decoration-line underline-offset-4"
              >
                {copy.openSource}
                <span className="sr-only">{`, ${pick(note.sourceLabel, locale)}`}</span>
              </a>
            </article>
          ))}
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-bold text-fg">{copy.proposals}</h3>
          {product.responses.map((response) => (
            <article key={response.id} className="rounded-2xl border border-dashed border-line bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex min-h-7 items-center rounded-full border border-line bg-panel px-2 text-xs font-bold text-fg">
                  {response.live ? copy.live : copy.proposal}
                </span>
                <h4 className="text-sm font-bold text-fg">{pick(response.title, locale)}</h4>
              </div>
              <p className="mt-2 text-sm leading-6 text-fg-2">{pick(response.detail, locale)}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
