/**
 * 제작 품질 도구 패널 — 검수·승인·내보내기 빈틈을 메우는 모델 묶음의 진입점.
 *
 * 지금 화면에서 실제로 조작할 수 있는 것은 댓글 트리아지, 컷 대체텍스트와 설정이다.
 * 나머지 도구는 아직 화면에 연결되지 않아 "준비 중 도구" 묶음에 접어 두고,
 * 항목마다 그 상태를 그대로 표기한다. 알림·소프트 락
 * 설정은 이 기기에 저장만 되고 실제 발송·표시에는 아직 쓰이지 않는다.
 * 재료가 없으면 통과로 치지 않는 원칙을 도구 설명에도 그대로 적는다.
 * 저장 상태는 계정별 키로 나눠 보관한다. 예전 고정 키 데이터는 공유 기기
 * 누출을 막으려고 이관하지 않는다(quality-tools-state-model 참고). 저장값이
 * 손상됐거나 버전이 다르면 기본값으로 시작하되 그 사실을 알리고, 덮어쓸 때
 * 원본을 백업 키에 남긴다. 다른 탭에서 같은 계정 키가 바뀌면 storage
 * 이벤트로 상태를 다시 읽지만, 이 탭에 저장하지 못한 변경이 있으면 그
 * 변경을 덮지 않고 충돌만 알린다. 교체와 충돌 모두 확인 무효화 신호를
 * 올려, 다른 탭 값을 보지 못한 채 열어 둔 삭제·가져오기·초기화 확인을
 * 닫는다. 댓글 작업 공간은 다시 마운트하지 않아 입력·역할이 남는다.
 * 초기화는 손상 원본 백업까지 지운 뒤 기본값을 저장한다. 저장에 실패하면
 * 화면 상태를 그대로 들고 다시 저장할 수 있고, 초기화가 백업 삭제에서
 * 실패했으면 다음 저장 전에 백업 삭제를 먼저 마친다. 같은 설정으로 가는
 * 이동 링크는 도구마다 이름이 다르고, 앵커 대상은 이름 있는 그룹이라 포커스가
 * 옮겨간 뒤 어디인지 읽힌다.
 *
 * 현재 ToonStudio는 베타 시범 서비스 중이며 정식 서비스와 상업화 이전이다.
 */
import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CommentTriageWorkspace } from "./CommentTriageWorkspace";
import { CutAltTextWorkspace } from "./CutAltTextWorkspace";
import { QualityToolsSettings } from "./QualityToolsSettings";
import {
  clearQualityToolsState,
  createDefaultQualityToolsState,
  createLocalStorageQualityToolsStorage,
  loadQualityToolsStateResult,
  qualityToolsStateBackupStorageKey,
  qualityToolsStateStorageKey,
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
  /** 패널 안 작업 공간 앵커. 지금 쓸 수 있는 도구에만 둔다. */
  readonly anchorId?: string;
  readonly anchorLabelKo?: string;
  readonly anchorLabelEn?: string;
  /** 아직 화면에 연결되지 않은 도구. 접힌 "준비 중 도구" 묶음에 들어간다. */
  readonly preparing?: boolean;
}

const SHORTCUTS: readonly {
  readonly anchorId: string;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { anchorId: "quality-comment-triage", labelKo: "댓글 트리아지", labelEn: "Comment triage" },
  { anchorId: "quality-cut-alt-text", labelKo: "컷 대체텍스트", labelEn: "Cut alt text" },
  { anchorId: "quality-tools-settings", labelKo: "설정", labelEn: "Settings" },
];

const PREPARING_STATUS = {
  preparing: true,
  statusKo: "준비 중 · 화면 연결 예정",
  statusEn: "In preparation · screen not connected yet",
} as const;

const QUALITY_TOOLS: readonly QualityTool[] = [
  { id: "comment-triage", titleKo: "댓글 심각도와 트리아지", titleEn: "Comment severity and triage", statusKo: "지금 쓸 수 있어요 · 아래 댓글 트리아지", statusEn: "Available now · comment triage below", detailKo: "차단·수정 필요·제안으로 나누고, 해결 표시와 검증을 분리해요. 같은 역할로는 검증할 수 없어요. 역할은 직접 고르는 값이에요. 아래 댓글 트리아지에서 바로 등록하고 처리할 수 있어요.", detailEn: "Severity levels with resolution and verification kept separate. The same role cannot verify; the role is a value you pick yourself. You can add and handle comments in the triage section below.", anchorId: "quality-comment-triage", anchorLabelKo: "댓글 트리아지로 이동", anchorLabelEn: "Go to comment triage" },
  { id: "approval-invalidation", titleKo: "승인 무효화 규칙", titleEn: "Approval invalidation", ...PREPARING_STATUS, detailKo: "화면이 연결되면 승인 뒤 컷이 바뀔 때 승인을 해제하고 변경 컷 배지를 보여 줄 예정이에요.", detailEn: "Once connected, changed cuts will lose their approval and get a badge." },
  { id: "dialogue-suggestion", titleKo: "대사·지문 제안 모드", titleEn: "Dialogue suggestions", ...PREPARING_STATUS, detailKo: "화면이 연결되면 원문을 보존한 채 제안 채택·거절·부분 채택 이력을 남길 예정이에요.", detailEn: "Once connected, suggestions will keep the original text and a decision history." },
  { id: "asset-manifest-gate", titleKo: "자산 매니페스트 검증 게이트", titleEn: "Asset manifest gate", ...PREPARING_STATUS, detailKo: "화면이 연결되면 해시·크기·형식·권리 상태를 검사하고 권리 미검증 자산은 정책대로 막을 예정이에요.", detailEn: "Once connected, it will check hash, size, format and rights status before shipping, blocking unverified rights according to policy." },
  { id: "work-style-sheet", titleKo: "스타일 시트·용어집·말투 카드", titleEn: "Style sheet and glossary", ...PREPARING_STATUS, detailKo: "화면이 연결되면 표준 표기와 금지 표기, 캐릭터 말투, 작품 메타데이터 단일 원본을 관리할 예정이에요.", detailEn: "Once connected, it will manage standard terms, voice cards and one metadata source." },
  { id: "soft-lock-presence", titleKo: "소프트 락과 프레즌스", titleEn: "Soft lock and presence", statusKo: "설정만 저장돼요 · 실제 표시 연결 예정", statusEn: "Settings are saved only · display not connected yet", detailKo: "기본은 꺼져 있어요. 아래 설정에서 켜고 끌 수 있지만, 지금은 설정값만 이 기기에 저장돼요. 편집 중 표시와 충돌 경고는 아직 화면에 나오지 않아요.", detailEn: "Off by default. The toggles below only save the setting on this device; editing presence and conflict warnings do not appear yet.", anchorId: "quality-tools-settings", anchorLabelKo: "소프트 락 설정으로 이동", anchorLabelEn: "Go to soft lock settings" },
  { id: "notification-policy", titleKo: "알림 등급과 조용한 시간", titleEn: "Notification policy", statusKo: "설정만 저장돼요 · 실제 발송 연결 예정", statusEn: "Settings are saved only · delivery not connected yet", detailKo: "아래 설정에서 조용한 시간대를 정할 수 있지만, 지금은 설정값만 이 기기에 저장돼요. 알림 발송에는 아직 쓰이지 않아요.", detailEn: "You can set quiet hours below, but for now the setting is only saved on this device. It does not affect notification delivery yet.", anchorId: "quality-tools-settings", anchorLabelKo: "알림 설정으로 이동", anchorLabelEn: "Go to notification settings" },
  { id: "cut-alt-text", titleKo: "컷 대체텍스트와 대사 스크립트", titleEn: "Alt text and dialogue script", statusKo: "지금 쓸 수 있어요 · 아래 컷 대체텍스트", statusEn: "Available now · cut alt text below", detailKo: "아래에서 컷별 대체텍스트 완성도와 누락 컷을 확인하고, 대사 스크립트를 텍스트 파일로 내려받을 수 있어요.", detailEn: "Below, you can check alt-text coverage and missing cuts, and download the dialogue script as a text file.", anchorId: "quality-cut-alt-text", anchorLabelKo: "컷 대체텍스트로 이동", anchorLabelEn: "Go to cut alt text" },
  { id: "review-rubric", titleKo: "검수 루브릭과 자기 점검", titleEn: "Review rubric", ...PREPARING_STATUS, detailKo: "화면이 연결되면 작가 자기 점검과 검수자 평가를 분리해 통과를 판정할 예정이에요.", detailEn: "Once connected, self-checks will stay separate from reviewer scores." },
  { id: "export-manifest", titleKo: "내보내기 매니페스트와 복원 드라이런", titleEn: "Export manifest and restore dry run", ...PREPARING_STATUS, detailKo: "화면이 연결되면 체크섬으로 파일 무결성을 확인하고 복원 계획을 먼저 세울 예정이에요.", detailEn: "Once connected, it will verify checksums and plan a restore before restoring." },
  { id: "font-license-ledger", titleKo: "폰트 라이선스 원장과 식자 프리셋", titleEn: "Font license ledger", ...PREPARING_STATUS, detailKo: "화면이 연결되면 사용 범위를 기록하고 모바일 가독성과 화자별 식자 프리셋을 검사할 예정이에요.", detailEn: "Once connected, it will record license scope and check readability and speaker presets." },
  { id: "localization-board", titleKo: "현지화 공정 보드와 팽창률 검사", titleEn: "Localization board", ...PREPARING_STATUS, detailKo: "화면이 연결되면 회차×언어 공정 상태와 번역문 팽창에 따른 말풍선 넘침 위험을 보여 줄 예정이에요.", detailEn: "Once connected, it will show episode by language stages and text expansion risk." },
  { id: "age-rating", titleKo: "연령 등급 설문과 미리보기 차단", titleEn: "Age rating survey", ...PREPARING_STATUS, detailKo: "화면이 연결되면 내부 제안 등급과 성인 미리보기 차단, 검수 큐 순서를 판정할 예정이에요. 법적 등급 확정이 아니에요.", detailEn: "Once connected, it will suggest an internal rating, block adult previews and order the review queue. Not a legal determination." },
  { id: "print-pen-income", titleKo: "인쇄 검사·펜 진단·수입 달력", titleEn: "Print, pen and income tools", ...PREPARING_STATUS, detailKo: "화면이 연결되면 책등 두께와 입력한 인쇄 요구값 검사, 필압 곡선, 실수령 역산을 계산할 예정이에요. 인쇄소 규격·수수료율은 입력값만 써요.", detailEn: "Once connected, it will calculate spine width, check the print requirements you enter, and work out pressure curves and net income. Print specs and fee rates come only from your inputs." },
];

export function ProductionQualityGapsPanel({
  userId = null,
}: {
  /** 로그인 계정 id. 없으면 게스트 키에 저장한다. */
  readonly userId?: string | null;
}) {
  // 계정이 바뀌면 패널을 새로 마운트해 이전 계정 상태가 잠깐이라도 보이지 않게 한다.
  return <QualityGapsPanelBody key={qualityToolsStateStorageKey(userId)} userId={userId} />;
}

function QualityGapsPanelBody({ userId }: { readonly userId: string | null }) {
  const bt = useBilingual("ProductionQualityGapsPanel");
  const [openId, setOpenId] = useState<string | null>(null);
  const storageKey = qualityToolsStateStorageKey(userId);
  // 저장값을 첫 렌더에서 동기적으로 읽어 기본값이 잠깐 보였다 바뀌는 깜빡임을 없앤다.
  // 없음과 읽을 수 없음을 구분해, 후자일 때만 안내를 띄운다.
  const [initialLoad] = useState(() => {
    const storage = createLocalStorageQualityToolsStorage();
    return storage ? loadQualityToolsStateResult(storage, storageKey) : null;
  });
  const [state, setState] = useState<QualityToolsState>(() =>
    initialLoad?.kind === "loaded" ? initialLoad.state : createDefaultQualityToolsState(),
  );
  const [loadUnreadable, setLoadUnreadable] = useState(initialLoad?.kind === "unreadable");
  const [saveFailed, setSaveFailed] = useState(false);
  // 초기화가 백업 삭제까지 마치지 못했으면 다음 저장 전에 삭제를 마친다.
  // 그러지 않으면 다시 저장에 성공해도 지우기로 한 옛 원본이 남는다.
  const [backupClearPending, setBackupClearPending] = useState(false);
  const [tabConflict, setTabConflict] = useState(false);
  // 다른 탭 값으로 실제로 교체한 횟수. 설정의 지난 안내를 닫을 때 쓴다.
  const [externalReplacementCount, setExternalReplacementCount] = useState(0);
  // 확인 무효화 횟수. 교체뿐 아니라 충돌로 덮지 않은 경우에도 올린다.
  // 다른 탭의 새 값을 보지 못한 확인으로 그 값을 덮지 않기 위해서다.
  const [confirmationInvalidationCount, setConfirmationInvalidationCount] = useState(0);

  // 다른 탭에서 같은 계정 상태가 바뀌면 다시 읽어 두 탭이 어긋나지 않게 한다.
  // key가 null인 이벤트는 저장소 전체 비우기라 이 계정 키도 지워진 것이다.
  // 다만 이 탭에 저장하지 못한 변경이 있으면 그 변경을 덮지 않고 충돌만 알린다.
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== storageKey) return;
      if (saveFailed) {
        setTabConflict(true);
        setConfirmationInvalidationCount((count) => count + 1);
        return;
      }
      const storage = createLocalStorageQualityToolsStorage();
      const loaded = storage ? loadQualityToolsStateResult(storage, storageKey) : null;
      setState(loaded?.kind === "loaded" ? loaded.state : createDefaultQualityToolsState());
      setExternalReplacementCount((count) => count + 1);
      setConfirmationInvalidationCount((count) => count + 1);
      setLoadUnreadable(loaded?.kind === "unreadable");
      setSaveFailed(false);
      setTabConflict(false);
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [saveFailed, storageKey]);

  // 저장 성공 여부를 돌려준다. 반환값을 안 쓰는 작업 공간은 그대로 무시한다.
  const handleStateChange = (next: QualityToolsState): boolean => {
    setState(next);
    const storage = createLocalStorageQualityToolsStorage();
    // 저장소 자체가 없는 환경에서도 변경이 저장되지 않았음을 알린다.
    // 읽을 수 없는 원본이 있으면 saveQualityToolsState가 백업 키에 남기고 덮는다.
    let saved = false;
    if (storage !== null) {
      if (backupClearPending) {
        try {
          storage.removeItem(qualityToolsStateBackupStorageKey(storageKey));
          setBackupClearPending(false);
          saved = saveQualityToolsState(storage, next, storageKey);
        } catch {
          // 지우기로 한 백업을 지우지 못하면 저장 성공으로 치지 않는다.
          saved = false;
        }
      } else {
        saved = saveQualityToolsState(storage, next, storageKey);
      }
    }
    setSaveFailed(!saved);
    if (saved) {
      setLoadUnreadable(false);
      setTabConflict(false);
    }
    return saved;
  };

  // 초기화는 본키와 손상 원본 백업을 먼저 비우고 기본값을 저장한다.
  // 순서가 바뀌면 읽을 수 없는 본키를 덮는 과정에서 백업이 다시 생긴다.
  const handleResetState = (): boolean => {
    const next = createDefaultQualityToolsState();
    setState(next);
    const storage = createLocalStorageQualityToolsStorage();
    const cleared = storage !== null && clearQualityToolsState(storage, storageKey);
    setBackupClearPending(!cleared);
    const saved =
      cleared && storage !== null && saveQualityToolsState(storage, next, storageKey);
    setSaveFailed(!saved);
    if (saved) {
      setLoadUnreadable(false);
      setTabConflict(false);
    }
    return saved;
  };

  // 저장 실패 뒤에는 다른 변경을 만들지 않고 지금 화면 상태를 다시 저장한다.
  // 성공하면 사라지는 버튼에서 패널 제목으로 포커스를 옮겨 잃지 않는다.
  const handleRetrySave = () => {
    if (handleStateChange(state)) {
      document
        .getElementById("production-quality-gaps-title")
        ?.focus({ preventScroll: true });
    }
  };

  const readyTools = QUALITY_TOOLS.filter((tool) => !tool.preparing);
  const preparingTools = QUALITY_TOOLS.filter((tool) => tool.preparing);

  // 앵커 이동은 해시와 스크롤을 브라우저 기본 동작에 맡기고, 키보드·스크린
  // 리더 포커스만 대상 자리로 옮긴다. preventScroll이라 스크롤이 튀지 않는다.
  const focusAnchorTarget = (anchorId: string) => {
    document.getElementById(anchorId)?.focus({ preventScroll: true });
  };

  const renderTool = (tool: QualityTool) => {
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
          <p className="px-3 text-xs leading-6 text-fg-2 [word-break:keep-all]">
            {bt(tool.detailKo, tool.detailEn)}
          </p>
          {tool.anchorId ? (
            <a
              href={`#${tool.anchorId}`}
              onClick={() => focusAnchorTarget(tool.anchorId ?? "")}
              className="mx-3 mb-2 inline-flex min-h-11 items-center rounded-lg text-xs font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {bt(tool.anchorLabelKo ?? "이동", tool.anchorLabelEn ?? "Go")}
            </a>
          ) : (
            <span className="block pb-3" />
          )}
        </div>
      </li>
    );
  };

  return (
    <section
      className="mt-3 rounded-2xl border border-line bg-card p-3 sm:p-4"
      aria-labelledby="production-quality-gaps-title"
    >
      <h2 id="production-quality-gaps-title" tabIndex={-1} className="scroll-mt-24 rounded-lg px-1 text-sm font-semibold text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        {bt("제작 품질 도구", "Production quality tools")}
      </h2>
      <p className="mt-1 px-1 text-xs leading-6 text-fg-2 [word-break:keep-all]">
        {bt(
          "검수·승인·내보내기 단계의 빈틈을 메우는 도구예요. 지금 조작할 수 있는 건 아래 댓글 트리아지, 컷 대체텍스트와 설정이고, 나머지 도구는 아직 준비 중이에요. 재료가 없으면 통과로 치지 않아요. 지금은 베타 시범 서비스 중이며 정식 서비스와 상업화 이전이에요.",
          "Tools for review, approval and export gaps. The comment triage, cut alt text and settings below work today; the other tools are still in preparation and have no screen yet. Missing material never counts as a pass. This is a beta pilot, before the official commercial launch.",
        )}
      </p>
      <nav
        aria-label={bt("품질 도구 바로가기", "Quality tool shortcuts")}
        className="mt-2 flex flex-wrap gap-2 px-1"
      >
        {SHORTCUTS.map((shortcut) => (
          <a
            key={shortcut.anchorId}
            href={`#${shortcut.anchorId}`}
            onClick={() => focusAnchorTarget(shortcut.anchorId)}
            className="inline-flex min-h-11 items-center rounded-full border border-line bg-panel px-3 text-xs font-semibold text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {bt(shortcut.labelKo, shortcut.labelEn)}
          </a>
        ))}
      </nav>
      {loadUnreadable ? (
        <p role="alert" className="mt-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs leading-6 text-fg [word-break:keep-all]">
          {bt(
            "이 기기에 저장된 품질 도구 상태를 읽을 수 없어요. 손상됐거나 버전이 달라 기본값으로 시작했어요. 여기서 바꾸면 원래 저장값은 백업으로 남겨 두고 덮어써요.",
            "The quality tool state saved on this device could not be read. It is damaged or from a different version, so this starts from the defaults. If you change anything here, the original saved value is kept as a backup before it is overwritten.",
          )}
        </p>
      ) : null}
      {saveFailed ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs leading-6 text-fg [word-break:keep-all]">
          <span>
            {bt(
              "이 기기에 저장하지 못했어요. 브라우저 저장 공간을 확인한 뒤 다시 저장해 주세요. 지금 화면의 변경은 새로고침하면 사라질 수 있어요.",
              "Saving on this device failed. Check your browser storage space, then save again; changes on this screen may be lost on refresh.",
            )}
          </span>
          <button
            type="button"
            className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            onClick={handleRetrySave}
          >
            {bt("다시 저장", "Save again")}
          </button>
        </div>
      ) : null}
      {tabConflict ? (
        <p role="alert" className="mt-2 rounded-lg border border-line bg-panel px-3 py-2 text-xs leading-6 text-fg [word-break:keep-all]">
          {bt(
            "다른 탭에서 품질 도구 상태가 바뀌었어요. 이 탭에 아직 저장되지 않은 변경이 있어 덮어쓰지 않았어요. 이 탭에서 다시 저장하거나 다시 바꾸면 저장에 성공할 때 다른 탭의 값을 덮어요.",
            "The quality tool state changed in another tab. This tab has changes that are not saved yet, so they were not overwritten. Saving again or changing something here will overwrite the other tab's value once saving succeeds.",
          )}
        </p>
      ) : null}
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">{readyTools.map(renderTool)}</ul>
      <details className="group/preparing-tools mt-2 rounded-xl border border-line bg-card">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm font-medium text-fg [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span>
            {formatI18nTemplate(
              bt("준비 중 도구 {v0}개", "In preparation · {v0} tools"),
              { v0: preparingTools.length },
            )}
          </span>
          <ChevronDown
            className="size-4 shrink-0 transition-transform group-open/preparing-tools:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </summary>
        <ul className="grid gap-2 px-2 pb-2 sm:grid-cols-2">{preparingTools.map(renderTool)}</ul>
      </details>
      <div id="quality-comment-triage" role="group" aria-label={bt("댓글 트리아지", "Comment triage")} tabIndex={-1} className="scroll-mt-24 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        {/* 신호로 삭제 확인만 닫는다. 다시 마운트하지 않아 입력·역할이 남는다. */}
        <CommentTriageWorkspace
          state={state}
          onStateChange={handleStateChange}
          externalReplacementSignal={confirmationInvalidationCount}
        />
      </div>
      <div id="quality-cut-alt-text" role="group" aria-label={bt("컷 대체텍스트와 대사 스크립트", "Alt text and dialogue script")} tabIndex={-1} className="scroll-mt-24 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        <CutAltTextWorkspace />
      </div>
      <div id="quality-tools-settings" role="group" aria-label={bt("알림과 편집 표시 설정", "Notification and presence settings")} tabIndex={-1} className="scroll-mt-24 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        <QualityToolsSettings
          state={state}
          onStateChange={handleStateChange}
          onResetState={handleResetState}
          externalReplacementSignal={externalReplacementCount}
          confirmationInvalidationSignal={confirmationInvalidationCount}
          saveFailed={saveFailed}
        />
      </div>
    </section>
  );
}
