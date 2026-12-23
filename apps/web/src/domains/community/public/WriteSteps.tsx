import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtrasDock } from "@/shared/components/scene/PageExtras";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./write-steps.css";

export interface WriteStep {
  readonly id: string;
  readonly label: string;
  readonly content: ReactNode;
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const fieldsIn = (root: ParentNode) => [...root.querySelectorAll<Field>("input, select, textarea")];

/**
 * 글쓰기를 한 단계씩 보여 준다. 다른 단계의 칸도 문서에 남아 있어 쓰던 값이 사라지지 않는다.
 * 감춰진 필수 칸은 브라우저가 알려 주지 못하므로, 올리기를 누르면 덜 채운 단계로 먼저 데려간다.
 */
export function WriteSteps({ steps, picture, corner, submitLabel, submitIcon: SubmitIcon, submitDisabled = false, status }: {
  readonly steps: readonly [WriteStep, ...WriteStep[]];
  /** 지금 쓰는 글이 어떻게 보일지 보여 주는 그림. */
  readonly picture: ReactNode;
  /** 그림 왼쪽 위에 얹는 이웃 화면 이름표. */
  readonly corner?: ReactNode;
  readonly submitLabel: string;
  readonly submitIcon: LucideIcon;
  readonly submitDisabled?: boolean;
  readonly status?: ReactNode;
}) {
  const bt = useBilingual("domains.community.WriteSteps");
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [missing, setMissing] = useState(0);
  const step = steps[active] ?? steps[0];
  const last = active === steps.length - 1;
  const panels = () => [...(root.current?.querySelectorAll<HTMLElement>("[data-write-step]") ?? [])];

  // 덜 채운 단계가 화면에 나온 다음에야 브라우저가 그 칸을 짚어 줄 수 있다.
  useEffect(() => {
    if (missing === 0) return;
    const panel = root.current?.querySelector<HTMLElement>("[data-write-step]:not([hidden])");
    if (panel) fieldsIn(panel).find((field) => !field.checkValidity())?.reportValidity();
  }, [missing]);

  const goNext = () => {
    const panel = panels()[active];
    const wrong = panel ? fieldsIn(panel).find((field) => !field.checkValidity()) : undefined;
    if (wrong) wrong.reportValidity();
    else setActive(active + 1);
  };
  const checkAll = (event: MouseEvent) => {
    const index = panels().findIndex((panel) => fieldsIn(panel).some((field) => !field.checkValidity()));
    if (index < 0 || index === active) return;
    event.preventDefault();
    setActive(index);
    setMissing(missing + 1);
  };

  return (
    <div ref={root} className="write-steps">
      <div className="write-steps__picture">{picture}{corner ? <div className="scene-head__corner">{corner}</div> : null}<PageExtrasDock /></div>
      <div className="write-steps__body">
        <MoreMenu
          label={bt("작성 단계", "Writing step")}
          text={`${active + 1}/${steps.length} ${step.label}`}
          items={steps.map((entry, index) => ({ id: entry.id, label: entry.label, active: index === active, onSelect: () => setActive(index) }))}
        />
        {steps.map((entry, index) => (
          <section key={entry.id} data-write-step={entry.id} hidden={index !== active} aria-label={entry.label} className="write-steps__panel">
            {entry.content}
          </section>
        ))}
        <div className="write-steps__move">
          {active > 0 ? (
            <button type="button" className="write-steps__button" onClick={() => setActive(active - 1)}>
              <ArrowLeft size={18} aria-hidden />{bt("이전", "Back")}
            </button>
          ) : null}
          {last ? (
            <button key="submit" type="submit" className="write-steps__button" data-main disabled={submitDisabled} onClick={checkAll}>
              <SubmitIcon size={18} aria-hidden />{submitLabel}
            </button>
          ) : (
            <button key="next" type="button" className="write-steps__button" data-main onClick={goNext}>
              {bt("다음", "Next")}<ArrowRight size={18} aria-hidden />
            </button>
          )}
        </div>
        {status ? <div className="write-steps__status">{status}</div> : null}
      </div>
    </div>
  );
}
