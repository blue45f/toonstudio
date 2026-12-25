/**
 * 진행 1 · 시작 묶음: 원고 가로 px·dpi·색 모드·브러시·투시·컬러칩을 정하고 서버에 저장하거나 JSON으로 내려받는다.
 * 서버가 만든 기본 묶음은 '아직 저장하지 않았어요' + 빈 양식으로 보인다. 모집을 올린 사람만 고친다.
 */

import { Download, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";
import type { ManuscriptColorProfileView } from "@/platform/studio-ecosystem-client";

import { usePlazaCopy } from "../plaza-copy";
import { plazaPrimaryProps } from "../plaza-primary-action";

import {
  BLANK_KIT,
  KIT_COLOR_PROFILES,
  KIT_MAX_CHIPS,
  downloadKitFile,
  isServerDefaultStarterKit,
  kitFromServer,
  kitProblems,
  kitToPayload,
} from "./plaza-starter-kit";
import type { KitDraft, KitProblem } from "./plaza-starter-kit";
import { STEP_BUTTON, STEP_FIELD, STEP_LABEL, STEP_NOTE, STEP_QUIET_BUTTON, STEP_TEXT_BUTTON } from "./plaza-step-ui";
import type { PlazaStepProps } from "./plaza-step-ui";

type Remote = { kind: "idle" } | { kind: "loading" } | { kind: "saved"; kit: KitDraft; updatedAt: string } | { kind: "unsaved" } | { kind: "failed" };

const PROBLEM_COPY: Readonly<Record<KitProblem, readonly [string, string]>> = {
  title: ["작품명", "title"],
  width: ["가로 400–10,000px", "width 400–10,000 px"],
  dpi: ["해상도 72–1,200dpi", "resolution 72–1,200 dpi"],
  brush: ["브러시", "brush"],
  perspective: ["투시", "perspective"],
  chips: ["컬러칩 하나 이상", "at least one color chip"],
};

export function PlazaStepStarterPack({ post, primaryId, progress }: PlazaStepProps) {
  const { isKo, pc } = usePlazaCopy();
  const L = (ko: string, en: string) => (isKo ? ko : en);
  const onServer = post.provenance === "server";
  const [remote, setRemote] = useState<Remote>(onServer ? { kind: "loading" } : { kind: "idle" });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { record, update, complete, keepOpen } = progress;

  useEffect(() => {
    if (!onServer) return;
    let active = true;
    setRemote({ kind: "loading" });
    studioEcosystemClient.getPartyStarterKit(post.postId).then(
      (view) => {
        if (!active) return;
        setRemote(isServerDefaultStarterKit(view) ? { kind: "unsaved" } : { kind: "saved", kit: kitFromServer(view), updatedAt: view.updatedAt });
      },
      () => {
        if (active) setRemote({ kind: "failed" });
      },
    );
    return () => {
      active = false;
    };
  }, [onServer, post.postId, reloadKey]);

  const kit: KitDraft = record.kit ?? (remote.kind === "saved" ? remote.kit : BLANK_KIT);
  const editable = post.mine;
  const problems = kitProblems(kit);
  const setKit = (patch: Partial<KitDraft>) => update({ kit: { ...kit, ...patch } });

  const save = async () => {
    if (problems.length > 0 || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const saved = await studioEcosystemClient.savePartyStarterKit(post.postId, kitToPayload(kit));
      setRemote({ kind: "saved", kit: kitFromServer(saved), updatedAt: saved.updatedAt });
      complete(1, { kit, kitSaved: "server" });
    } catch {
      keepOpen(1, { kit, kitSaved: "local" });
      setNotice("fail");
    } finally {
      setSaving(false);
    }
  };

  const download = () => {
    const started = downloadKitFile(post.postId, kit);
    setNotice(started ? "downloaded" : "noDownload");
    if (!editable) complete(1);
  };

  const status =
    remote.kind === "loading"
      ? L("불러오는 중", "Loading")
      : remote.kind === "saved" && record.kitSaved !== "local"
        ? L("서버에 저장돼 있어요", "Saved on the server")
        : remote.kind === "failed"
          ? L("서버에서 불러오지 못했어요", "Couldn't load from the server")
          : record.kitSaved === "local"
            ? pc("step.kitSaveFail")
            : pc("step.kitUnsaved");

  const field = (id: keyof KitDraft) => `plaza-kit-${post.postId}-${String(id)}`;
  const primary = plazaPrimaryProps(primaryId, "step-1");

  return (
    <div className="flex flex-col gap-3" data-testid="plaza-step-starter-pack">
      <p className="flex flex-wrap items-center gap-2 text-xs text-fg-2" data-plaza-kit-status={record.kitSaved ?? remote.kind}>
        <span>{status}</span>
        {remote.kind === "failed" ? (
          <button type="button" className={STEP_TEXT_BUTTON} onClick={() => setReloadKey((n) => n + 1)}>
            {L("다시 불러오기", "Reload")}
          </button>
        ) : null}
      </p>
      <fieldset disabled={!editable} className="grid gap-3 sm:grid-cols-2">
        <label className={`${STEP_LABEL} sm:col-span-2`} htmlFor={field("workTitle")}>
          {L("작품명", "Series title")}
          <input id={field("workTitle")} className={STEP_FIELD} value={kit.workTitle} data-user-content onChange={(e) => setKit({ workTitle: e.target.value })} />
        </label>
        <label className={STEP_LABEL} htmlFor={field("canvasWidthPx")}>
          {L("원고 가로(px)", "Canvas width (px)")}
          <input id={field("canvasWidthPx")} type="number" inputMode="numeric" className={`${STEP_FIELD} tabular-nums`} value={kit.canvasWidthPx} onChange={(e) => setKit({ canvasWidthPx: Number(e.target.value) || 0 })} />
        </label>
        <label className={STEP_LABEL} htmlFor={field("dpi")}>
          {L("해상도(dpi)", "Resolution (dpi)")}
          <input id={field("dpi")} type="number" inputMode="numeric" className={`${STEP_FIELD} tabular-nums`} value={kit.dpi} onChange={(e) => setKit({ dpi: Number(e.target.value) || 0 })} />
        </label>
        <label className={STEP_LABEL} htmlFor={field("colorProfile")}>
          {L("색 모드", "Color mode")}
          <select id={field("colorProfile")} className={STEP_FIELD} value={kit.colorProfile} onChange={(e) => setKit({ colorProfile: e.target.value as ManuscriptColorProfileView })}>
            {KIT_COLOR_PROFILES.map((profile) => (
              <option key={profile} value={profile}>
                {profile}
              </option>
            ))}
          </select>
        </label>
        <label className={STEP_LABEL} htmlFor={field("brushSpec")}>
          {L("브러시", "Brush")}
          <input id={field("brushSpec")} className={STEP_FIELD} placeholder={L("예: G펜 7px, 필압 35% 이상", "e.g. G-pen 7 px, pressure 35%+")} value={kit.brushSpec} data-user-content onChange={(e) => setKit({ brushSpec: e.target.value })} />
        </label>
        <label className={`${STEP_LABEL} sm:col-span-2`} htmlFor={field("perspectiveGuide")}>
          {L("투시", "Perspective")}
          <input id={field("perspectiveGuide")} className={STEP_FIELD} placeholder={L("예: 실내 2점 투시, 눈높이 42%", "e.g. two-point interior, eye level 42%")} value={kit.perspectiveGuide} data-user-content onChange={(e) => setKit({ perspectiveGuide: e.target.value })} />
        </label>
        <div className="flex flex-col gap-2 sm:col-span-2">
          <span className="text-xs text-fg-2">{L("컬러칩", "Color chips")}</span>
          {kit.chips.length === 0 ? <p className={STEP_NOTE}>{L("아직 칩이 없어요", "No chips yet")}</p> : null}
          <ul className="flex flex-col gap-2">
            {kit.chips.map((chip, index) => (
              <li key={index} className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={L(`칩 ${index + 1} 색`, `Chip ${index + 1} color`)}
                  className="h-11 w-11 shrink-0 cursor-pointer rounded-lg border border-line bg-canvas p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
                  value={chip.hex}
                  onChange={(e) => setKit({ chips: kit.chips.map((c, i) => (i === index ? { ...c, hex: e.target.value } : c)) })}
                />
                <input
                  aria-label={L(`칩 ${index + 1} 쓰임`, `Chip ${index + 1} use`)}
                  placeholder={L("예: 주인공 눈동자", "e.g. lead's eyes")}
                  className={STEP_FIELD}
                  value={chip.role}
                  data-user-content
                  onChange={(e) => setKit({ chips: kit.chips.map((c, i) => (i === index ? { ...c, role: e.target.value } : c)) })}
                />
                <span className="w-20 shrink-0 font-mono text-xs uppercase tabular-nums text-fg-3">{chip.hex}</span>
                <button type="button" aria-label={L(`칩 ${index + 1} 빼기`, `Remove chip ${index + 1}`)} className={`${STEP_QUIET_BUTTON} px-0`} onClick={() => setKit({ chips: kit.chips.filter((_, i) => i !== index) })}>
                  <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {editable && kit.chips.length < KIT_MAX_CHIPS ? (
            <button type="button" className={`${STEP_QUIET_BUTTON} self-start`} onClick={() => setKit({ chips: [...kit.chips, { role: "", hex: "#000000" }] })}>
              <Plus className="size-4" strokeWidth={1.5} aria-hidden="true" />
              {L("칩 더하기", "Add chip")}
            </button>
          ) : null}
        </div>
      </fieldset>
      {editable && problems.length > 0 ? (
        <p className={STEP_NOTE} data-plaza-kit-problems>
          {L("서버에 저장하려면 채워 주세요: ", "To save on the server, fill in: ")}
          {problems.map((p) => (isKo ? PROBLEM_COPY[p][0] : PROBLEM_COPY[p][1])).join(", ")}
        </p>
      ) : null}
      {!editable ? <p className={STEP_NOTE}>{L("모집을 올린 사람이 정한 묶음이에요. 고치려면 대화로 이야기해 주세요.", "The person who posted this opening sets the pack. Ask in chat to change it.")}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {editable && onServer ? (
          <button type="button" className={`${STEP_BUTTON} ${primary.className}`} data-plaza-primary={primary["data-plaza-primary"]} disabled={problems.length > 0 || saving} onClick={() => void save()}>
            {saving ? L("저장하는 중", "Saving") : L("묶음 저장", "Save pack")}
          </button>
        ) : null}
        <button
          type="button"
          data-testid="download-starter-kit-btn"
          className={`${STEP_BUTTON} ${editable && onServer ? "border border-line bg-panel text-fg hover:bg-card" : primary.className}`}
          data-plaza-primary={editable && onServer ? undefined : primary["data-plaza-primary"]}
          onClick={download}
        >
          <Download className="size-4" strokeWidth={1.5} aria-hidden="true" />
          {pc("step.kitDownload")}
        </button>
      </div>
      {notice ? (
        <p role="status" className={notice === "fail" ? "text-xs text-bad" : "text-xs text-fg-2"}>
          {notice === "fail"
            ? pc("step.kitSaveFail")
            : notice === "downloaded"
              ? L("묶음 파일을 내려받았어요", "Pack file downloaded")
              : L("이 브라우저에서는 내려받을 수 없어요", "This browser can't download the file")}
        </p>
      ) : null}
    </div>
  );
}
