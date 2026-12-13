import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useSaveData } from "@/shared/lib/use-save-data";
import { PRODUCTION_DEMO_COVER_IMAGE_URL } from "./production-demo";
import type { HandoffGateId, RedlineLayerId } from "./production-episode-room-csv";
import "./episode-correction-example.css";

const LAYERS = [
  {
    id: "anatomical-pose-fix", ko: "자세와 동세", en: "Pose",
    koNote: "어깨에서 팔꿈치까지 이어진 선을 따라가 보세요. 팔이 핸들에 자연스럽게 닿나요?",
    enNote: "Follow the curve from the shoulder to the elbow. Does the arm reach the handlebar naturally?",
  },
  {
    id: "balloon-tail-lead", ko: "말풍선 꼬리", en: "Balloon tail",
    koNote: "말풍선을 얼굴 옆에 두고 꼬리를 입 쪽으로 돌리면 표정을 가리지 않아요.",
    enNote: "Place the balloon beside the face. Point the tail toward the mouth without covering the expression.",
  },
  {
    id: "lighting-continuity", ko: "빛과 색", en: "Light and color",
    koNote: "편지에서 번지는 빛이 뺨에 닿아요. 다음 컷에서도 같은 쪽에 빛이 오는지 확인하세요.",
    enNote: "The letter lights one cheek. Check which side of the face catches that glow in the next panel.",
  },
] as const;
const GATES = [
  {
    id: "zero-blocking-threads", ko: "수정 후 전달", en: "Resolve first",
    koNote: "다음 작업을 막는 의견을 모두 해결한 뒤 원고를 넘겨요.",
    enNote: "Resolve every blocking note before handing the page over.",
  },
  {
    id: "pd-art-dual-signoff", ko: "두 사람 승인", en: "Two approvals",
    koNote: "PD와 작화 감독이 모두 확인하면 공개 준비로 넘어가요.",
    enNote: "Both the producer and art director sign off before release preparation.",
  },
  {
    id: "emergency-hotfix-lane", ko: "긴급 수정", en: "Urgent fix",
    koNote: "마감 직전에 급한 부분부터 고치고, 넘긴 뒤에 누가 무엇을 바꿨는지 검토해요.",
    enNote: "Fix the urgent issue before the deadline and review the changes after handoff.",
  },
] as const;

/** 데이터 절약 또는 표지 오류 때도 교정선의 위치는 같다. 원고, 제출 파일이나 실제 댓글은 읽지 않는다. */
function CoverLesson({ layer, expanded }: { readonly layer: RedlineLayerId; readonly expanded: boolean }) {
  const saveData = useSaveData();
  const [missing, setMissing] = useState(false);
  const bt = useBilingual("EpisodeCorrectionExample");
  return (
    <svg viewBox="0 0 768 576" aria-hidden="true" className="episode-correction__picture" data-lesson={layer}>
      {expanded && !saveData && !missing ? (
        <image href={PRODUCTION_DEMO_COVER_IMAGE_URL} width={768} height={1024} y={-180} onError={() => setMissing(true)} />
      ) : (
        <g stroke="currentColor" strokeWidth="6" fill="none" strokeLinejoin="round" strokeLinecap="round">
          <path d="M172 576l39-226q16-90 135-77l35 25 46 3 89 153 74 54M353 204q-5 70 54 96 42 19 55-18l8-18 14-8-10-36M361 238q-30-45 7-73 66-46 132 33l-128 19zM422 228h16m16 4h9m-11 44 10-2" />
          <path d="M277 576q-4-187 32-242l42 95 59 77 38 18-10 44-54-4-82-85m-83-77-76 2-34 156 84 4M226 371l172-80 22 39-166 81" />
          <path d="m526 217 59-20 28 40-69 24zM526 217l50 16 9-36M228 238l55 13-26 43-55-14zM202 280l42-13 39-16" />
        </g>
      )}
      <g key={layer} className="episode-correction__mark" strokeLinejoin="round" strokeLinecap="round">
        {layer === "anatomical-pose-fix" ? (
          <>
            <path d="M300 310Q291 461 420 536l-21-47m21 47-51 1" />
            <path d="M246 327q32-61 126-42m-74 130c0-32 57-28 56 3s-54 31-57 1" />
          </>
        ) : layer === "balloon-tail-lead" ? (
          <>
            <path d="M527 120c-36-65 172-128 199-45 20 59-43 96-145 81l-94 102 59-122z" fill="var(--folio-paper)" />
            <text x="628" y="111" fontSize="34" fontWeight="800" textAnchor="middle" stroke="none" fill="var(--folio-ink)">
              {bt("내 이름…?", "My name?")}
            </text>
          </>
        ) : (
          <>
            <path d="M511 229c-12-30 83-74 111-30 36 57-45 92-93 71-11-5-17-17-18-31" />
            <path d="M544 213l-66 26 16-20m-16 20 23 6m-52-30q-29 59 8 84" />
          </>
        )}
      </g>
    </svg>
  );
}

export function EpisodeCorrectionExample({ layer, gate, onLayer, onGate, initiallyOpen }: {
  readonly layer: RedlineLayerId;
  readonly gate: HandoffGateId;
  readonly onLayer: (next: RedlineLayerId) => void;
  readonly onGate: (next: HandoffGateId) => void;
  readonly initiallyOpen: boolean;
}) {
  const bt = useBilingual("EpisodeCorrectionExample");
  const [expanded, setExpanded] = useState(initiallyOpen);
  const mark = LAYERS.find((option) => option.id === layer) ?? LAYERS[0];
  const rule = GATES.find((option) => option.id === gate) ?? GATES[0];
  const title = bt("교정과 인계 연습", "Practice corrections and handoff");
  return (
    <details
      data-testid="episode-room-rea-redline-bar"
      aria-label={title}
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="episode-correction rounded-2xl border border-line bg-card"
    >
      <summary>{title}</summary>
      <p>{bt("예시 표지에서 연습해요. 실제 원고와 팀의 승인 기준은 바뀌지 않아요.", "Practice on a sample cover. Your pages and team approvals stay unchanged.")}</p>
      <div className="episode-correction__body">
        <CoverLesson layer={layer} expanded={expanded} />
        <div className="episode-correction__tools">
          <fieldset>
            <legend>{bt("어디를 고칠까요?", "What needs attention?")}</legend>
            {LAYERS.map((option) => (
              <button type="button" key={option.id} aria-pressed={layer === option.id}
                data-testid={`episode-room-rea-layer-${option.id}`} onClick={() => onLayer(option.id)}>
                {bt(option.ko, option.en)}
              </button>
            ))}
          </fieldset>
          <fieldset>
            <legend>{bt("언제 넘길까요?", "When can the page move on?")}</legend>
            {GATES.map((option) => (
              <button type="button" key={option.id} aria-pressed={gate === option.id}
                data-testid={`episode-room-rea-gate-${option.id}`} onClick={() => onGate(option.id)}>
                {bt(option.ko, option.en)}
              </button>
            ))}
          </fieldset>
          <div data-testid="episode-room-rea-status" aria-live="polite" aria-atomic="true">
            <p><strong>{bt(mark.ko, mark.en)}</strong> {bt(mark.koNote, mark.enNote)}</p>
            <p><strong>{bt(rule.ko, rule.en)}</strong> {bt(rule.koNote, rule.enNote)}</p>
          </div>
        </div>
      </div>
    </details>
  );
}
