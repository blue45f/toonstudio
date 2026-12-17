import { ArrowRight, LifeBuoy, MessageSquarePlus } from "lucide-react";

import { SceneAction } from "@/shared/components/scene/SceneAction";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { BrowserReadinessDiagnostics } from "../BrowserReadinessDiagnostics";
import { HelpPipelineStrip } from "./HelpPipelineStrip";
import type { HelpTile } from "./help-tiles";

export interface HelpAnswerProps {
  readonly tile: HelpTile;
  /** 이 그림에 딸린 자주 묻는 질문(이미 현재 언어로 고른 글). */
  readonly question?: { readonly question: string; readonly answer: string };
  readonly id: string;
}

/** 그림 타일을 고르면 열리는 답. 첫 줄이 해결 방법이고, 바로 그 자리로 가는 단추가 곁에 있다. */
export function HelpAnswer({ tile, question, id }: HelpAnswerProps) {
  const bt = useBilingual("HelpCenterPage.answer");
  return (
    <section id={id} className="help-answer" aria-labelledby={`${id}-fix`} tabIndex={-1}>
      <p id={`${id}-fix`} className="help-answer__fix">{bt(...tile.fix)}</p>
      <div className="help-answer__actions">
        <SceneAction to={tile.go.href} label={bt(...tile.go.label)} icon={ArrowRight} />
        {tile.more ? <SceneAction tone="line" to={tile.more.href} label={bt(...tile.more.label)} /> : null}
      </div>
      {question ? (
        <details className="help-answer__faq">
          <summary>{question.question}</summary>
          <p>{question.answer}</p>
        </details>
      ) : null}
      {tile.id === "start" ? <HelpPipelineStrip /> : null}
      {tile.id === "error" ? (
        <>
          <div className="help-answer__links">
            <Link href="/feedback"><MessageSquarePlus size={18} aria-hidden="true" />{bt("제보", "Report")}</Link>
            <Link href="/support"><LifeBuoy size={18} aria-hidden="true" />{bt("문의", "Support")}</Link>
          </div>
          <BrowserReadinessDiagnostics />
        </>
      ) : null}
    </section>
  );
}
