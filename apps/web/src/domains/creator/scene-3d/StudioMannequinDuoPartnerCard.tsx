/**
 * 3D 데생 인형 2인 구도 — 상대 인형 카드와 뷰포트 조작 대상 전환(B-02).
 *
 * 카드(포즈 탭)는 배치 요약·조작 대상 전환·상대 되돌리기·두 인형 프레이밍·상대 제거를,
 * 뷰포트 상단의 전환 칩은 어느 탭에서든 주인공 ↔ 상대 전환을 맡는다. 상대가 없으면 둘 다
 * 그리지 않는다. 상태는 use-studio-mannequin-duo-partner 훅이 소유한다.
 */

import { Eye, Focus, Redo2, Undo2, UserMinus, UserRound, Users } from "lucide-react";
import { useId, useState, type ReactElement } from "react";

import { studioSegmentChipClass } from "../studio-panel-ui";

import { describeStudioMannequinDuoPlacement } from "./studio-mannequin-duo-composition";
import "./studio-mannequin-duo-i18n";

import type { StudioMannequinDuoPartnerController } from "./use-studio-mannequin-duo-partner";
import type { StudioMannequinFigureId } from "./studio-mannequin-scene";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

type DuoView = Pick<
  StudioMannequinDuoPartnerController,
  | "partner"
  | "placement"
  | "activeFigure"
  | "history"
  | "setActiveFigure"
  | "undoPartner"
  | "redoPartner"
  | "frameBoth"
  | "removePartner"
>;

const FIGURES: readonly StudioMannequinFigureId[] = ["lead", "partner"];

function FigureToggle({
  duo,
  labelId,
  compact,
}: {
  readonly duo: DuoView;
  readonly labelId?: string;
  readonly compact?: boolean;
}): ReactElement {
  const t = useT();
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-label={labelId ? undefined : t("studio.mannequinDuo.target", "조작할 인형")}
      className={cn("flex items-center gap-1", compact && "pointer-events-none absolute left-3 top-3 z-10 max-lg:flex-col max-lg:items-stretch max-lg:gap-2 lg:gap-3")}
    >
      {FIGURES.map((figure) => (
        <button
          key={figure}
          type="button"
          aria-pressed={duo.activeFigure === figure}
          data-studio-mannequin-duo-figure={figure}
          onClick={() => duo.setActiveFigure(figure)}
          className={cn(studioSegmentChipClass(duo.activeFigure === figure), "min-h-11 min-w-11", compact && "pointer-events-auto shadow-sm ring-4 ring-panel/80")}
        >
          {figure === "lead" ? <UserRound size={12} aria-hidden /> : <Users size={12} aria-hidden />}
          {figure === "lead"
            ? t("studio.mannequinDuo.lead", "주인공")
            : t("studio.mannequinDuo.partner", "상대")}
        </button>
      ))}
    </div>
  );
}

/** 좁은 화면에서는 두 배역을 왼쪽 위에 모아 오른쪽 실행 취소와 가운데 드래그 영역을 비운다. */
export function StudioMannequinDuoFigureSwitch({ duo }: { readonly duo: DuoView }): ReactElement | null {
  if (!duo.partner) return null;
  return <FigureToggle duo={duo} compact />;
}

type MatchGaze = () => ReturnType<StudioMannequinDuoPartnerController["matchGaze"]>;

/** 포즈 탭의 2인 구도 카드. */
export function StudioMannequinDuoPartnerCard({ duo, onMatchGaze, gazeDisabled }: {
  readonly duo: DuoView;
  readonly onMatchGaze?: MatchGaze;
  readonly gazeDisabled?: boolean;
}): ReactElement | null {
  const t = useT();
  const titleId = useId();
  const targetLabelId = useId();
  const gazeHintId = useId();
  const [notice, setNotice] = useState<{ action: MatchGaze; result: ReturnType<MatchGaze> } | null>(null);
  const gazeResult = notice?.action === onMatchGaze ? notice?.result : undefined;
  const { partner, placement } = duo;
  if (!partner) return null;
  const actionClass = buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 min-w-11 gap-1 text-xs" });
  return (
    <section
      aria-labelledby={titleId}
      data-studio-mannequin-duo-placement={placement?.compositionId ?? "restored"}
      className="mb-3 space-y-2 rounded-xl border border-line bg-card px-3 py-2.5 [word-break:keep-all]"
    >
      <h3 id={titleId} className="text-xs font-bold text-fg">
        {t("studio.mannequinDuo.title", "2인 구도: 상대 인형")}
      </h3>
      <p role="status" className="text-xs leading-relaxed text-fg-2">
        {placement
          ? describeStudioMannequinDuoPlacement(placement)
          : t("studio.mannequinDuo.restored", "저장된 2인 구도예요. 상대 인형도 함께 그려지고 캡처에 담겨요.")}
      </p>
      <p className="text-xs leading-relaxed text-fg-3">
        {t(
          "studio.mannequinDuo.position",
          { z: partner.offset[2].toFixed(2), x: partner.offset[0].toFixed(2) },
          "상대 위치: 앞뒤 {z}m, 좌우 {x}m",
        )}
        {placement?.warnings[0] ? ` — ${placement.warnings[0]}` : ""}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span id={targetLabelId} className="text-xs font-semibold text-fg-2">
          {t("studio.mannequinDuo.target", "조작할 인형")}
        </span>
        <FigureToggle duo={duo} labelId={targetLabelId} />
      </div>
      <p className="text-xs leading-relaxed text-fg-3">
        {t(
          "studio.mannequinDuo.hint",
          "상대를 고르면 뷰포트의 IK 핸들·관절 드래그와 1인 포즈 프리셋이 상대에게 적용돼요. 뷰포트에서 인형을 눌러도 바뀌어요.",
        )}
      </p>
      {onMatchGaze ? (
        <div className="space-y-1">
          <button
            type="button"
            disabled={gazeDisabled}
            aria-describedby={gazeHintId}
            onClick={() => setNotice({ action: onMatchGaze, result: onMatchGaze() })}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 min-w-11 w-full gap-1.5" })}
          >
            <Eye size={15} aria-hidden />
            {t("studio.mannequinDuo.matchGaze", "서로 바라보기")}
          </button>
          <p id={gazeHintId} aria-live="polite" className="text-xs leading-relaxed text-fg-2">
            {gazeResult === "blocked"
              ? t("studio.mannequinDuo.gazeBlocked", "시선을 맞출 수 없어요. 두 인형의 간격과 몸 방향, 목·머리 잠금을 확인해 주세요.")
              : gazeResult === "aligned"
                ? t("studio.mannequinDuo.gazeAligned", "이미 서로 바라보고 있어요.")
                : t("studio.mannequinDuo.gazeHint", "팔과 손은 그대로 두고 두 인형의 목과 머리만 돌려요.")}
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={duo.undoPartner} disabled={!duo.history.canUndo} className={actionClass}>
          <Undo2 size={12} aria-hidden />
          {t("studio.mannequinDuo.undo", "상대 되돌리기")}
        </button>
        <button type="button" onClick={duo.redoPartner} disabled={!duo.history.canRedo} className={actionClass}>
          <Redo2 size={12} aria-hidden />
          {t("studio.mannequinDuo.redo", "상대 다시 실행")}
        </button>
        <button type="button" onClick={duo.frameBoth} className={actionClass}>
          <Focus size={12} aria-hidden />
          {t("studio.mannequinDuo.frame", "두 인형 모두 보기")}
        </button>
        <button type="button" onClick={duo.removePartner} className={actionClass}>
          <UserMinus size={12} aria-hidden />
          {t("studio.mannequinDuo.remove", "상대 제거")}
        </button>
      </div>
    </section>
  );
}
