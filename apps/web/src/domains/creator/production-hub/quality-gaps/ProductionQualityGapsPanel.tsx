/**
 * 제작 품질 도구 패널 — 검수·승인·내보내기 빈틈을 메우는 모델 묶음의 진입점.
 *
 * 지금 화면에서 실제로 조작할 수 있는 것은 댓글 트리아지, 컷 대체텍스트와 설정이다.
 * 나머지 도구는 순수 판정 모델(quality-gaps/*-model.ts)만 준비됐고 화면
 * 연결은 예정이라, 항목마다 그 상태를 그대로 표기한다. 알림·소프트 락
 * 설정은 이 기기에 저장만 되고 실제 발송·표시에는 아직 쓰이지 않는다.
 * 재료가 없으면 통과로 치지 않는 원칙을 도구 설명에도 그대로 적는다.
 *
 * 현재 ToonStudio는 베타 시범 서비스 중이며 정식 서비스와 상업화 이전이다.
 */
import { useEffect, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CommentTriageWorkspace } from "./CommentTriageWorkspace";
import { CutAltTextWorkspace } from "./CutAltTextWorkspace";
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
  readonly statusKo: string;
  readonly statusEn: string;
  readonly detailKo: string;
  readonly detailEn: string;
}

const MODEL_ONLY_STATUS = {
  statusKo: "판정 모델 준비됨 · 화면 연결 예정",
  statusEn: "Judgment model ready · screen not connected yet",
} as const;

const QUALITY_TOOLS: readonly QualityTool[] = [
  { id: "comment-triage", titleKo: "댓글 심각도와 트리아지", titleEn: "Comment severity and triage", statusKo: "지금 쓸 수 있어요 · 아래 댓글 트리아지", statusEn: "Available now · comment triage below", detailKo: "차단·수정 필요·제안으로 나누고, 해결 표시와 검증을 분리해 자기 검증을 막아요. 아래 댓글 트리아지에서 바로 등록하고 처리할 수 있어요.", detailEn: "Severity levels with resolution and verification kept separate. You can add and handle comments in the triage section below." },
  { id: "approval-invalidation", titleKo: "승인 무효화 규칙", titleEn: "Approval invalidation", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 승인 뒤 컷이 바뀔 때 승인을 해제하고 변경 컷 배지를 보여 줄 예정이에요.", detailEn: "Once connected, changed cuts will lose their approval and get a badge." },
  { id: "dialogue-suggestion", titleKo: "대사·지문 제안 모드", titleEn: "Dialogue suggestions", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 원문을 보존한 채 제안 채택·거절·부분 채택 이력을 남길 예정이에요.", detailEn: "Once connected, suggestions will keep the original text and a decision history." },
  { id: "asset-manifest-gate", titleKo: "자산 매니페스트 검증 게이트", titleEn: "Asset manifest gate", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 해시·크기·형식·권리 상태를 검사하고 권리 미검증 자산은 정책대로 막을 예정이에요.", detailEn: "Once connected, it will check hash, size, format and rights status before shipping." },
  { id: "work-style-sheet", titleKo: "스타일 시트·용어집·말투 카드", titleEn: "Style sheet and glossary", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 표준 표기와 금지 표기, 캐릭터 말투, 작품 메타데이터 단일 원본을 관리할 예정이에요.", detailEn: "Once connected, it will manage standard terms, voice cards and one metadata source." },
  { id: "soft-lock-presence", titleKo: "소프트 락과 프레즌스", titleEn: "Soft lock and presence", statusKo: "설정만 저장돼요 · 실제 표시 연결 예정", statusEn: "Settings are saved only · display not connected yet", detailKo: "기본은 꺼져 있어요. 아래 설정에서 켜고 끌 수 있지만, 지금은 설정값만 이 기기에 저장돼요. 편집 중 표시와 충돌 경고는 아직 화면에 나오지 않아요.", detailEn: "Off by default. The toggles below only save the setting on this device; editing presence and conflict warnings do not appear yet." },
  { id: "notification-policy", titleKo: "알림 등급과 조용한 시간", titleEn: "Notification policy", statusKo: "설정만 저장돼요 · 실제 발송 연결 예정", statusEn: "Settings are saved only · delivery not connected yet", detailKo: "아래 설정에서 조용한 시간대를 정할 수 있지만, 지금은 설정값만 이 기기에 저장돼요. 알림 발송에는 아직 쓰이지 않아요.", detailEn: "You can set quiet hours below, but for now the setting is only saved on this device. It does not affect notification delivery yet." },
  { id: "cut-alt-text", titleKo: "컷 대체텍스트와 대사 스크립트", titleEn: "Alt text and dialogue script", statusKo: "지금 쓸 수 있어요 · 아래 컷 대체텍스트", statusEn: "Available now · cut alt text below", detailKo: "아래에서 컷별 대체텍스트 완성도와 누락 컷을 확인하고, 대사 스크립트를 텍스트 파일로 내려받을 수 있어요.", detailEn: "Below, you can check alt-text coverage and missing cuts, and download the dialogue script as a text file." },
  { id: "review-rubric", titleKo: "검수 루브릭과 자기 점검", titleEn: "Review rubric", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 작가 자기 점검과 검수자 평가를 분리해 통과를 판정할 예정이에요.", detailEn: "Once connected, self-checks will stay separate from reviewer scores." },
  { id: "export-manifest", titleKo: "내보내기 매니페스트와 복원 드라이런", titleEn: "Export manifest and restore dry run", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 체크섬으로 파일 무결성을 확인하고 복원 계획을 먼저 세울 예정이에요.", detailEn: "Once connected, it will verify checksums and plan a restore before restoring." },
  { id: "font-license-ledger", titleKo: "폰트 라이선스 원장과 식자 프리셋", titleEn: "Font license ledger", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 사용 범위를 기록하고 모바일 가독성과 화자별 식자 프리셋을 검사할 예정이에요.", detailEn: "Once connected, it will record license scope and check readability and speaker presets." },
  { id: "localization-board", titleKo: "현지화 공정 보드와 팽창률 검사", titleEn: "Localization board", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 회차×언어 공정 상태와 번역문 팽창에 따른 말풍선 넘침 위험을 보여 줄 예정이에요.", detailEn: "Once connected, it will show episode by language stages and text expansion risk." },
  { id: "age-rating", titleKo: "연령 등급 설문과 미리보기 차단", titleEn: "Age rating survey", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 내부 제안 등급을 산정할 예정이에요. 법적 등급 확정이 아니에요.", detailEn: "Once connected, it will suggest an internal rating, not a legal determination." },
  { id: "print-pen-income", titleKo: "인쇄 검사·펜 진단·수입 달력", titleEn: "Print, pen and income tools", ...MODEL_ONLY_STATUS, detailKo: "화면이 연결되면 책등 두께와 인쇄 규격, 필압 곡선, 실수령 역산을 계산할 예정이에요.", detailEn: "Once connected, it will calculate spine width, print specs, pressure curves and net income." },
];

export function ProductionQualityGapsPanel() {
  const bt = useBilingual("ProductionQualityGapsPanel");
  const [openId, setOpenId] = useState<string | null>(null);
  const [state, setState] = useState<QualityToolsState>(() => createDefaultQualityToolsState());
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    const storage = createLocalStorageQualityToolsStorage();
    if (!storage) return;
    const loaded = loadQualityToolsState(storage);
    if (loaded) setState(loaded);
  }, []);

  const handleStateChange = (next: QualityToolsState) => {
    setState(next);
    const storage = createLocalStorageQualityToolsStorage();
    if (storage) setSaveFailed(!saveQualityToolsState(storage, next));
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
          "검수·승인·내보내기 단계의 빈틈을 메우는 도구예요. 지금 조작할 수 있는 건 아래 댓글 트리아지, 컷 대체텍스트와 설정이고, 나머지 도구는 판정 모델만 준비됐어요. 재료가 없으면 통과로 치지 않아요. 지금은 베타 시범 서비스 중이며 정식 서비스와 상업화 이전이에요.",
          "Tools for review, approval and export gaps. The comment triage, cut alt text and settings below work today; the other tools have judgment models ready but no screen yet. Missing material never counts as a pass. This is a beta pilot, before the official commercial launch.",
        )}
      </p>
      {saveFailed ? (
        <p role="alert" className="mt-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs leading-6 text-fg [word-break:keep-all]">
          {bt(
            "이 기기에 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요. 지금 화면의 변경은 새로고침하면 사라질 수 있어요.",
            "Saving on this device failed. Check your browser storage space; changes on this screen may be lost on refresh.",
          )}
        </p>
      ) : null}
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {QUALITY_TOOLS.map((tool) => {
          const open = openId === tool.id;
          const buttonId = `production-quality-tool-${tool.id}-button`;
          const regionId = `production-quality-tool-${tool.id}-detail`;
          return (
            <li key={tool.id} className="rounded-xl border border-line bg-panel">
              <button
                type="button"
                id={buttonId}
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-expanded={open}
                aria-controls={regionId}
                onClick={() => setOpenId(open ? null : tool.id)}
              >
                <span className="min-w-0">
                  <span className="block">{bt(tool.titleKo, tool.titleEn)}</span>
                  <span className="mt-0.5 block text-xs font-normal text-fg-2">
                    {bt(tool.statusKo, tool.statusEn)}
                  </span>
                </span>
                <span aria-hidden="true">{open ? "−" : "+"}</span>
              </button>
              <div id={regionId} role="region" aria-labelledby={buttonId} hidden={!open}>
                <p className="px-3 pb-3 text-xs leading-6 text-fg-2 [word-break:keep-all]">
                  {bt(tool.detailKo, tool.detailEn)}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      <CommentTriageWorkspace state={state} onStateChange={handleStateChange} />
      <CutAltTextWorkspace />
      <QualityToolsSettings state={state} onStateChange={handleStateChange} />
    </section>
  );
}
