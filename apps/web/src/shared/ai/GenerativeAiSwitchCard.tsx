import { useId, useState } from "react";

import { Switch } from "@/shared/components/ui/switch";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { setGenerativeAiOn, useGenerativeAiOn } from "./generative-ai-switch";

const LINK = "font-semibold text-accent underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * «생성형 AI 쓰기»를 켜고 끄는 카드. 어느 화면에 놓아도 같은 값을 읽고 쓴다.
 * 글은 지금 실제로 되는 것만 말한다. 입구까지 감추게 되면 그때 설명에 적는다.
 */
export function GenerativeAiSwitchCard() {
  const t = useBilingual("generativeAiSwitch");
  const on = useGenerativeAiOn();
  const [unsaved, setUnsaved] = useState(false);
  const titleId = useId();
  const descriptionId = useId();

  return (
    <section aria-labelledby={titleId} className="rounded-2xl border border-line bg-panel/70 p-4 text-fg [word-break:keep-all]">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={titleId} className="m-0 text-lg font-bold">{t("생성형 AI 쓰기", "Use generative AI")}</h2>
          <p id={descriptionId} className="m-0 mt-1 max-w-2xl text-sm leading-6 text-fg-2">
            {t(
              "끄면 AI가 글을 쓰거나 그림·영상·3D·음성·음악을 만드는 요청을 보내지 않아요. 기기 안에서 만드는 AI도 돌리지 않아요. 이 브라우저에만 적용돼요. 다른 기기나 앱에서는 따로 꺼 주세요.",
              "When this is off, no requests are sent for AI to write text or make images, video, 3D, voice or music, and AI that makes them on this device does not run. This applies to this browser only. Turn it off separately on other devices and in the app.",
            )}
          </p>
        </div>
        <Switch checked={on} onCheckedChange={(next) => { setUnsaved(!setGenerativeAiOn(next)); }} aria-labelledby={titleId} aria-describedby={descriptionId} />
      </div>
      {unsaved ? (
        <p role="alert" className="m-0 mt-3 text-sm leading-6 text-warn">
          {on
            ? t("이 브라우저가 설정을 저장하지 못했어요. 탭을 닫으면 다시 꺼져요.", "This browser could not save the setting. It turns back off when you close the tab.")
            : t("이 브라우저가 설정을 저장하지 못했어요. 탭을 닫으면 다시 켜져요.", "This browser could not save the setting. It turns back on when you close the tab.")}
        </p>
      ) : null}
      {on ? null : (
        <p className="m-0 mt-3 flex flex-wrap items-center gap-x-3 text-sm leading-6">
          <span>{t("전에 만든 결과 보기", "See results made earlier")}</span>
          <a href="/studio/generate" className={`${LINK} inline-flex min-h-11 items-center`}>{t("생성형 제작", "Generative creation")}</a>
          <a href="/studio/story-tools" className={`${LINK} inline-flex min-h-11 items-center`}>{t("집필 도구", "Writing tools")}</a>
        </p>
      )}
      <details className="mt-2 text-sm leading-6 text-fg-2">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          {t("꺼도 그대로인 것과 알아 둘 것", "What stays the same, and what to know")}
        </summary>
        <ul className="m-0 grid max-w-2xl list-disc gap-1 pl-5">
          <li>{t(
            "배경 제거, 피사체 선택, 선화 추출, 입체 명암, 글자 읽기, 받아쓰기, 자동 채색 힌트처럼 그림을 읽거나 정해진 규칙으로 계산하는 도구는 그대로 쓸 수 있어요. 이름에 AI가 들어 있는 도구도 있어요.",
            "Tools that read your picture or follow fixed rules stay on, such as background removal, subject selection, line extraction, 3D shading, text recognition, transcription and colour hints. Some have AI in their name.",
          )}</li>
          <li>{t(
            "원고에 넣은 그림과 글, 저장한 결과, AI 작업 이력, 등록한 키는 지워지지 않아요.",
            "Pictures and text in your manuscript, saved results, the AI work history and your keys are not deleted.",
          )}</li>
          <li>{t(
            "답을 기다리던 요청은 바로 취소해요. 이미 접수된 영상·3D 같은 작업은 계속될 수 있고, 작업 목록에서 결과를 받거나 취소할 수 있어요. 보낸 요청은 사용량으로 잡힐 수 있어요.",
            "Requests waiting for an answer are cancelled right away. Jobs already accepted, such as video and 3D, may continue; collect or cancel them in the job list. Requests already sent may still count toward your usage.",
          )}</li>
        </ul>
      </details>
    </section>
  );
}
