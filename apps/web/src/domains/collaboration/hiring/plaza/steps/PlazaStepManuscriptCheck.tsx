/**
 * 진행 4 · 원고 점검: 넘겨받은 원고 파일의 가로·해상도·색 모드·고친 레이어·남은 수정 핀을 시작 묶음 기준과 대조한다.
 * 서버 점검이 안 되면 같은 규칙으로 이 기기에서 대조하고 그렇다고 밝힌다. 서버 한글 문장은 쓰지 않는다.
 */

import { Check } from "lucide-react";
import { useState } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";
import type { ManuscriptColorProfileView } from "@/platform/studio-ecosystem-client";

import { usePlazaCopy } from "../plaza-copy";
import { plazaPrimaryProps } from "../plaza-primary-action";

import { preflightIssueText, runLocalPreflight } from "./plaza-preflight-copy";
import type { PreflightOutcome } from "./plaza-preflight-copy";
import { BLANK_KIT, KIT_COLOR_PROFILES } from "./plaza-starter-kit";
import { STEP_BUTTON, STEP_FIELD, STEP_LABEL, STEP_NOTE } from "./plaza-step-ui";
import type { PlazaStepProps } from "./plaza-step-ui";

type Basis = "server" | "local-kit" | "server-failed";

export function PlazaStepManuscriptCheck({ post, slot, primaryId, progress }: PlazaStepProps) {
  const { isKo, pc } = usePlazaCopy();
  const L = (ko: string, en: string) => (isKo ? ko : en);
  const kit = progress.record.kit ?? BLANK_KIT;
  const [fileName, setFileName] = useState("");
  const [width, setWidth] = useState(kit.canvasWidthPx);
  const [dpi, setDpi] = useState(kit.dpi);
  const [profile, setProfile] = useState<ManuscriptColorProfileView>(kit.colorProfile);
  const [layers, setLayers] = useState("");
  const [pins, setPins] = useState(0);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ outcome: PreflightOutcome; basis: Basis } | null>(null);

  const layerNames = layers.split(",").map((name) => name.trim()).filter((name) => name.length > 0);
  const useServer = post.provenance === "server" && progress.record.kitSaved !== "local";

  const run = async () => {
    if (running) return;
    setRunning(true);
    const local = () => runLocalPreflight(kit, { widthPx: width, dpi, colorProfile: profile, changedLayers: layerNames.length, unresolvedPins: pins });
    let next: { outcome: PreflightOutcome; basis: Basis };
    if (useServer) {
      try {
        const res = await studioEcosystemClient.inspectManuscriptPreflight({
          partyId: post.postId,
          fileName: fileName.trim() || "manuscript",
          reportedWidthPx: width,
          reportedDpi: dpi,
          reportedColorProfile: profile,
          changedLayerNames: layerNames,
          unresolvedMandatoryPinCount: pins,
        });
        next = {
          basis: "server",
          outcome: {
            passed: res.passed,
            issues: res.issues.map((issue) => ({ code: issue.code, severity: issue.severity })),
            expected: { widthPx: res.expectedWidthPx, dpi: res.expectedDpi, colorProfile: res.expectedColorProfile },
            detected: { widthPx: res.detectedWidthPx, dpi: res.detectedDpi, colorProfile: res.detectedColorProfile },
            unresolvedPins: res.unresolvedMandatoryPinCount,
          },
        };
      } catch {
        next = { basis: "server-failed", outcome: local() };
      }
    } else {
      next = { basis: "local-kit", outcome: local() };
    }
    setResult(next);
    setRunning(false);
    if (next.outcome.passed) progress.complete(4, { checkPassed: true });
    else progress.keepOpen(4, { checkPassed: false });
  };

  const id = `plaza-check-${post.postId}-${slot.slotId}`;
  const primary = plazaPrimaryProps(primaryId, "step-4");
  const blockers = result ? result.outcome.issues.filter((issue) => issue.severity === "blocker").length : 0;

  return (
    <div className="flex flex-col gap-3" data-testid="plaza-step-manuscript-check">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={`${STEP_LABEL} sm:col-span-2`} htmlFor={`${id}-file`}>
          {L("파일 이름", "File name")}
          <input id={`${id}-file`} className={STEP_FIELD} placeholder="ep12_cut08.psd" value={fileName} data-user-content onChange={(e) => setFileName(e.target.value)} />
        </label>
        <label className={STEP_LABEL} htmlFor={`${id}-width`}>
          {L("가로(px)", "Width (px)")}
          <input id={`${id}-width`} type="number" inputMode="numeric" className={`${STEP_FIELD} tabular-nums`} value={width} onChange={(e) => setWidth(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
        </label>
        <label className={STEP_LABEL} htmlFor={`${id}-dpi`}>
          {L("해상도(dpi)", "Resolution (dpi)")}
          <input id={`${id}-dpi`} type="number" inputMode="numeric" className={`${STEP_FIELD} tabular-nums`} value={dpi} onChange={(e) => setDpi(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
        </label>
        <label className={STEP_LABEL} htmlFor={`${id}-profile`}>
          {L("색 모드", "Color mode")}
          <select id={`${id}-profile`} className={STEP_FIELD} value={profile} onChange={(e) => setProfile(e.target.value as ManuscriptColorProfileView)}>
            {KIT_COLOR_PROFILES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className={STEP_LABEL} htmlFor={`${id}-pins`}>
          {L("남은 수정 핀", "Open fix pins")}
          <input id={`${id}-pins`} type="number" min={0} inputMode="numeric" className={`${STEP_FIELD} tabular-nums`} value={pins} onChange={(e) => setPins(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
        </label>
        <label className={`${STEP_LABEL} sm:col-span-2`} htmlFor={`${id}-layers`}>
          {L("고친 레이어 이름(쉼표로 나눠요)", "Changed layers (comma-separated)")}
          <input id={`${id}-layers`} className={STEP_FIELD} value={layers} data-user-content onChange={(e) => setLayers(e.target.value)} />
        </label>
      </div>
      <p className={`${STEP_NOTE} tabular-nums`}>
        {useServer
          ? L("서버에 저장된 시작 묶음과 대조해요", "Checked against the starter pack saved on the server")
          : L(`이 기기 시작 묶음과 대조해요 · ${kit.canvasWidthPx}px · ${kit.dpi}dpi · ${kit.colorProfile}`, `Checked against the pack on this device · ${kit.canvasWidthPx} px · ${kit.dpi} dpi · ${kit.colorProfile}`)}
      </p>
      <div>
        <button type="button" data-testid="run-manuscript-preflight-btn" disabled={running} className={`${STEP_BUTTON} ${primary.className}`} data-plaza-primary={primary["data-plaza-primary"]} onClick={() => void run()}>
          {running ? L("점검하는 중", "Checking") : pc("step.checkRun")}
        </button>
      </div>
      {result ? (
        <div data-testid="preflight-result-banner" data-passed={result.outcome.passed ? "true" : "false"} className="flex flex-col gap-2 rounded-lg border border-line bg-canvas p-3 text-sm" role="status">
          {result.basis === "server-failed" ? <p className="text-xs text-fg-2">{pc("step.checkLocal")}</p> : null}
          <p className="flex items-center gap-2 font-medium text-fg tabular-nums">
            {result.outcome.passed ? <Check className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" /> : <span aria-hidden="true" className="size-4 shrink-0 rounded-full border-2 border-bad" />}
            {result.outcome.passed
              ? L(`규격이 맞아요 · 기준 ${result.outcome.expected.widthPx}px · ${result.outcome.expected.dpi}dpi · ${result.outcome.expected.colorProfile}`, `Matches the spec · ${result.outcome.expected.widthPx} px · ${result.outcome.expected.dpi} dpi · ${result.outcome.expected.colorProfile}`)
              : L(`보류 · 꼭 고칠 것 ${blockers}개`, `On hold · ${blockers} must-fix`)}
          </p>
          {result.outcome.issues.length > 0 ? (
            <ul className="flex flex-col gap-1 text-xs text-fg-2">
              {result.outcome.issues.map((issue) => (
                <li key={issue.code} className="flex gap-2 [word-break:keep-all]">
                  <span className={issue.severity === "blocker" ? "shrink-0 font-medium text-bad" : "shrink-0 text-fg-3"}>{issue.severity === "blocker" ? L("꼭", "Must") : L("참고", "Note")}</span>
                  <span>{preflightIssueText(issue, result.outcome, isKo)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
