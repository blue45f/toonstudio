import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { CAPABILITY_NOTES, FAQ } from "./character-sculpt-landing-copy";

import { Container, Section } from "@/shared/components/section";
import { useBilingual, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

const TRIGGER_CLASS =
  "flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm font-semibold text-fg [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const ITEM_CLASS = "rounded-xl border border-line bg-card/40 transition-colors duration-150 motion-reduce:transition-none";
const ITEM_OPEN_CLASS = "border-line-strong bg-card/70";
const ANSWER_CLASS = "border-t border-line/70 px-4 pb-4 pt-3 text-sm leading-relaxed text-fg-2 [word-break:keep-all]";

/**
 * 자주 묻는 질문 + 지원 범위와 한계. 바깥 <details>와 중첩되지 않도록
 * 각 항목을 aria-expanded 버튼으로 접어 두어 중첩 <details> 0건을 유지한다.
 */
export function CharacterShaperLandingFaq() {
  const bt = useBilingual("CharacterShaperLandingPage");
  const localize = useBilingualLocalizer("CharacterShaperLandingPage");
  const faq = localize(FAQ.ko, FAQ.en);
  const capabilityNotes = CAPABILITY_NOTES.map((note) => ({ ...note, copy: localize(note.copy.ko, note.copy.en) }));
  const [openFaq, setOpenFaq] = useState<Readonly<Record<number, boolean>>>({});
  const [openScope, setOpenScope] = useState<Readonly<Record<string, boolean>>>({});

  return (
    <Container size="wide" className="studio-character-guide__section py-8 sm:py-12">
      <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
        <Section eyebrow="FAQ" title={bt("자주 묻는 질문", "Frequently asked questions")}>
          <div className="grid gap-2.5" data-character-shaper-faq="true">
            {faq.map((item, index) => {
              const isOpen = Boolean(openFaq[index]);
              const answerId = `character-faq-answer-${index}`;
              return (
                <div key={item.question} className={`${ITEM_CLASS} ${isOpen ? ITEM_OPEN_CLASS : ""}`}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={answerId}
                    onClick={() => setOpenFaq((current) => ({ ...current, [index]: !current[index] }))}
                    className={TRIGGER_CLASS}
                  >
                    <span>{item.question}</span>
                    <ChevronDown
                      size={16}
                      aria-hidden="true"
                      className={`shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  <p id={answerId} hidden={!isOpen} className={ANSWER_CLASS}>
                    {item.answer}
                  </p>
                </div>
              );
            })}
          </div>
        </Section>

        <Section
          eyebrow="SCOPE"
          title={bt("지원 범위와 한계", "Scope and limits")}
          desc={bt("되는 것과 모델에 따라 달라지는 것을 미리 적어 둬요.", "What works and what depends on the model, up front.")}
        >
          <ul className="grid gap-2.5" data-character-shaper-scope="true">
            {capabilityNotes.map((note) => {
              const Icon = note.icon;
              const isOpen = Boolean(openScope[note.id]);
              const bodyId = `character-scope-body-${note.id}`;
              return (
                <li key={note.id} className={`${ITEM_CLASS} ${isOpen ? ITEM_OPEN_CLASS : ""}`}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={bodyId}
                    onClick={() => setOpenScope((current) => ({ ...current, [note.id]: !current[note.id] }))}
                    className={TRIGGER_CLASS}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon size={16} className="shrink-0 text-accent" aria-hidden="true" />
                      <span>{note.copy.title}</span>
                    </span>
                    <ChevronDown
                      size={16}
                      aria-hidden="true"
                      className={`shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  <p id={bodyId} hidden={!isOpen} className={ANSWER_CLASS}>
                    {note.copy.body}
                  </p>
                </li>
              );
            })}
          </ul>
        </Section>
      </div>
    </Container>
  );
}
