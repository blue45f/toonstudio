/**
 * 제작 품질 도구 패널 — 검수·승인·내보내기 빈틈을 메우는 모델 묶음의 진입점.
 *
 * 각 도구는 순수 판정 모델(quality-gaps/*-model.ts)로 구현돼 있고, 이 패널은
 * 제작 허브에서 그 목록과 역할을 보여 준다. 재료가 없으면 통과로 치지 않는
 * 원칙을 도구 설명에도 그대로 적는다.
 *
 * 현재 ToonStudio는 베타 시범 서비스 중이며 정식 서비스와 상업화 이전이다.
 */
import { useEffect, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CommentTriageWorkspace } from "./CommentTriageWorkspace";
import { QualityToolsSettings } from "./QualityToolsSettings";
import {
  createDefaultQualityToolsState,
  createLocalStorageQualityToolsStorage,
  loadQualityToolsState,
  saveQualityToolsState,
  type QualityToolsState,
} from "./quality-tools-state-model";

interface QualityTool {
  readonly id: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly detailKo: string;
  readonly detailEn: string;
}

const QUALITY_TOOLS: readonly QualityTool[] = [
  { id: "comment-triage", titleKo: "댓글 심각도와 트리아지", titleEn: "Comment severity and triage", detailKo: "차단·수정 필요·제안으로 나누고, 해결 표시와 검증을 분리해 자기 검증을 막아요.", detailEn: "Severity levels with resolution and verification kept separate." },
  { id: "approval-invalidation", titleKo: "승인 무효화 규칙", titleEn: "Approval invalidation", detailKo: "승인 뒤 컷이 바뀌면 승인을 해제하고 변경 컷 배지를 보여 줘요.", detailEn: "Changed cuts lose their approval and get a badge." },
  { id: "dialogue-suggestion", titleKo: "대사·지문 제안 모드", titleEn: "Dialogue suggestions", detailKo: "원문을 보존한 채 제안 채택·거절·부분 채택 이력을 남겨요.", detailEn: "Suggestions keep the original text and a decision history." },
  { id: "asset-manifest-gate", titleKo: "자산 매니페스트 검증 게이트", titleEn: "Asset manifest gate", detailKo: "해시·크기·형식·권리 상태를 검사하고 권리 미검증 자산은 정책대로 막아요.", detailEn: "Checks hash, size, format and rights status before shipping." },
  { id: "work-style-sheet", titleKo: "스타일 시트·용어집·말투 카드", titleEn: "Style sheet and glossary", detailKo: "표준 표기와 금지 표기, 캐릭터 말투, 작품 메타데이터 단일 원본을 관리해요.", detailEn: "Standard terms, voice cards and one metadata source." },
  { id: "soft-lock-presence", titleKo: "소프트 락과 프레즌스", titleEn: "Soft lock and presence", detailKo: "기본은 꺼져 있어요. 켜면 편집 중 표시와 충돌 경고를 보여 줘요.", detailEn: "Off by default; shows editing presence and conflict warnings." },
  { id: "notification-policy", titleKo: "알림 등급과 조용한 시간", titleEn: "Notification policy", detailKo: "즉시·묶음·조용히 등급과 조용한 시간대를 정해요.", detailEn: "Immediate, digest and quiet delivery with quiet hours." },
  { id: "cut-alt-text", titleKo: "컷 대체텍스트와 대사 스크립트", titleEn: "Alt text and dialogue script", detailKo: "컷별 대체텍스트 완성도를 검사하고 대사 스크립트를 내보내요.", detailEn: "Alt-text coverage checks and dialogue script export." },
  { id: "review-rubric", titleKo: "검수 루브릭과 자기 점검", titleEn: "Review rubric", detailKo: "작가 자기 점검과 검수자 평가를 분리해 통과를 판정해요.", detailEn: "Self-checks stay separate from reviewer scores." },
  { id: "export-manifest", titleKo: "내보내기 매니페스트와 복원 드라이런", titleEn: "Export manifest and restore dry run", detailKo: "체크섬으로 파일 무결성을 확인하고 복원 계획을 먼저 세워요.", detailEn: "Checksum verification and a restore plan before restoring." },
  { id: "font-license-ledger", titleKo: "폰트 라이선스 원장과 식자 프리셋", titleEn: "Font license ledger", detailKo: "사용 범위를 기록하고 모바일 가독성과 화자별 식자 프리셋을 검사해요.", detailEn: "License scope records, readability checks, speaker presets." },
  { id: "localization-board", titleKo: "현지화 공정 보드와 팽창률 검사", titleEn: "Localization board", detailKo: "회차×언어 공정 상태와 번역문 팽창에 따른 말풍선 넘침 위험을 봐요.", detailEn: "Episode by language stages and text expansion risk." },
  { id: "age-rating", titleKo: "연령 등급 설문과 미리보기 차단", titleEn: "Age rating survey", detailKo: "내부 제안 등급을 산정해요. 법적 등급 확정이 아니에요.", detailEn: "An internal suggested rating, not a legal determination." },
  { id: "print-pen-income", titleKo: "인쇄 검사·펜 진단·수입 달력", titleEn: "Print, pen and income tools", detailKo: "책등 두께와 인쇄 규격, 필압 곡선, 실수령 역산을 계산해요.", detailEn: "Spine width, print specs, pressure curves, net income." },
];

export function ProductionQualityGapsPanel() {
  const bt = useBilingual("ProductionQualityGapsPanel");
  const [openId, setOpenId] = useState<string | null>(null);
  const [state, setState] = useState<QualityToolsState>(() => createDefaultQualityToolsState());

  useEffect(() => {
    const storage = createLocalStorageQualityToolsStorage();
    if (!storage) return;
    const loaded = loadQualityToolsState(storage);
    if (loaded) setState(loaded);
  }, []);

  const handleStateChange = (next: QualityToolsState) => {
    setState(next);
    const storage = createLocalStorageQualityToolsStorage();
    if (storage) saveQualityToolsState(storage, next);
  };

  return (
    <section
      className="mt-6 rounded-2xl border border-line bg-card p-3 sm:p-4"
      aria-labelledby="production-quality-gaps-title"
    >
      <h2 id="production-quality-gaps-title" className="px-1 text-sm font-semibold text-fg [word-break:keep-all]">
        {bt("제작 품질 도구", "Production quality tools")}
      </h2>
      <p className="mt-1 px-1 text-xs leading-6 text-fg-2 [word-break:keep-all]">
        {bt(
          "검수·승인·내보내기 단계의 빈틈을 메우는 도구예요. 재료가 없으면 통과로 치지 않아요. 지금은 베타 시범 서비스 중이며 정식 서비스와 상업화 이전이에요.",
          "Tools for review, approval and export gaps. Missing material never counts as a pass. This is a beta pilot, before the official commercial launch.",
        )}
      </p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {QUALITY_TOOLS.map((tool) => {
          const open = openId === tool.id;
          return (
            <li key={tool.id} className="rounded-xl border border-line bg-panel">
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm font-medium text-fg [word-break:keep-all]"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : tool.id)}
              >
                <span>{bt(tool.titleKo, tool.titleEn)}</span>
                <span aria-hidden="true">{open ? "−" : "+"}</span>
              </button>
              {open ? (
                <p className="px-3 pb-3 text-xs leading-6 text-fg-2 [word-break:keep-all]">
                  {bt(tool.detailKo, tool.detailEn)}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      <CommentTriageWorkspace state={state} onStateChange={handleStateChange} />
      <QualityToolsSettings state={state} onStateChange={handleStateChange} />
    </section>
  );
}
