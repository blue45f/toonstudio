import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PANEL_IMPORT_RIGHTS_STATEMENT_KO } from "@toonstudio/contracts/panel-import-rights";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { PanelDetectSensitivity } from "../../panel-detect/panel-detect-types";
import { MAX_STORY_CHAPTERS, MAX_STORY_SCRIPT_CHARS } from "../story-adaptation";
import { propName } from "../story-prop-thread";
import { trackReferenceProp } from "./reference-prop";
import type { ReferenceMotif } from "./reference-motifs";
import type { ReferenceEpisode } from "./episode-reference";
import type { ImageProgress } from "./read-image-reference";
import { createScriptRecovery, type RecoveredScript } from "./recovered-script";
import { ReferenceCheck } from "./ReferenceCheck";
import type { ComparisonSession } from "./script-comparison";
import { referenceButton, referenceField } from "./reference-styles";
import { StudioReferencePlan, type ReferenceDestination } from "./StudioReferencePlan";
import { RecoveredEditor, StudioRecoveredScript } from "./StudioRecoveredScript";
import { groupImageFiles, type PageGrouping } from "./reference-image-groups";
import { StudioPageGroups } from "./StudioPageGroups";

interface Props extends ReferenceDestination {
  readonly title: string;
  readonly body: string;
}

type Input = "current" | "paste" | "images" | "recovered";

export function StudioEpisodeReference({ title, body, ...destination }: Props) {
  const t = useBilingual("StudioEpisodeSequence");
  const [mode, setMode] = useState<Input>("current");
  const scriptHint = useId();
  const propHint = useId();
  const [propText, setPropText] = useState("");
  const [tracked, setTracked] = useState<ReferenceMotif>();
  const [payoffs, setPayoffs] = useState<readonly ReferenceMotif[]>([]);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<readonly File[]>([]);
  const [licensed, setLicensed] = useState(false);
  const [recognize, setRecognize] = useState(false);
  const [recover, setRecover] = useState(false);
  const [transcript, setTranscript] = useState<RecoveredScript>();
  const [recovered, setRecovered] = useState<string | null>(null);
  const [compare, setCompare] = useState<"none" | "current" | "paste">("none");
  const [grouping, setGrouping] = useState<PageGrouping>("together");
  const [sensitivity, setSensitivity] = useState<PanelDetectSensitivity>("normal");
  const [episodes, setEpisodes] = useState<readonly ReferenceEpisode[]>([]);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<ImageProgress>();
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const task = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => {
    task.current?.abort();
    task.current = null;
  }, []);

  const reset = () => {
    setTracked(undefined);
    setPayoffs([]);
    setTranscript(undefined);
    setEpisodes([]);
    setError("");
    setCancelled(false);
  };
  const select = (next: Input) => {
    if (mode === next || task.current) return;
    reset();
    setMode(next);
    setPropText("");
    setFiles([]);
    setLicensed(false);
    setRecognize(false);
    setRecover(false);
    setCompare("none");
  };
  const comparing = mode === "images" && compare !== "none";
  const script = mode === "recovered" ? recovered ?? ""
    : mode === "current" || (comparing && compare === "current") ? body : text;
  const tooManyFiles = mode === "images" && files.length > MAX_STORY_CHAPTERS;
  const pagePlan = useMemo(() => groupImageFiles(tooManyFiles ? [] : files, grouping, destination.ko),
    [files, grouping, tooManyFiles, destination.ko]);
  const overLimit = tooManyFiles || ((mode !== "images" || comparing) && script.length > MAX_STORY_SCRIPT_CHARS);
  const canTrack = mode !== "images" || recognize;
  const prop = canTrack ? propName(propText) : "";
  const invalidProp = canTrack && Boolean(propText.trim() && !prop);
  const ready = !invalidProp && (mode === "images"
    ? files.length && licensed && !("error" in pagePlan) && (!comparing || script.trim()) : script.trim());
  const analyze = async () => {
    if (task.current || overLimit || !ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    task.current = controller;
    reset();
    setBusy(true);
    let fileIndex = 0;
    const tracker = prop ? trackReferenceProp(prop) : undefined;
    try {
      if (mode === "images") {
        if ("error" in pagePlan) return;
        const { groups, numbers } = pagePlan;
        let comparison: ComparisonSession | undefined;
        if (comparing) {
          const { prepareScriptComparison } = await import("./script-comparison");
          if (signal.aborted) return;
          const result = prepareScriptComparison(script, numbers ?? groups.length, recognize, recover);
          if ("error" in result) {
            setError({
              script: t("대조할 대본의 회차 구분과 본문을 확인해 주세요.", "Check the episode headings and text in your comparison script."),
              order: t(`대본도 파일과 같은 회차 순서로 적어 주세요. 선택한 원고는 ${numbers?.join(", ")}화예요.`,
                `Use the same episode numbers in the script, in order. Selected episodes are ${numbers?.join(", ")}.`),
              count: t("이미지 묶음과 대본의 편수가 달라요. 파일을 묶는 방식이나 대본의 회차 구분을 확인해 주세요.",
                "Image groups and script episodes differ in number. Check the grouping or the episode headings."),
              numbering: t("컷 번호를 표시할 때는 회차마다 1컷부터 차례로 쓰고 대사는 컷 번호 뒤에 적어 주세요.",
                "Number panels from 1 in each episode and put each line of dialogue after its panel number."),
              size: t("대조할 대본은 한 줄 4,096자, 한 화 8,000줄까지 읽어요.", "Use at most 4,096 characters per line and 8,000 lines per episode."),
            }[result.error]);
            return;
          }
          comparison = result.session;
        }
        const { readImageReference, imageFailure } = await import("./read-image-reference");
        if (signal.aborted) return;
        try {
          const recovery = licensed && recognize && recover ? createScriptRecovery() : undefined;
          const result = await readImageReference(groups, {
            onDialogue: recovery || tracker ? (i, panel, line) => {
              recovery?.read(i, panel, line);
              tracker?.read(i, panel, line);
            } : undefined,
            signal, licensed, sensitivity, recognize, comparison,
            onProgress(value) {
              if (signal.aborted) return;
              fileIndex = value.index;
              setProgress(value);
            },
          });
          if (!signal.aborted) {
            setEpisodes(result);
            setTracked(tracker?.result());
            setTranscript(recovery?.finish(result.map(item => item.count), destination.ko, comparison?.speakerFor, numbers));
          }
        } catch (cause) {
          if (signal.aborted) return;
          const name = groups.flatMap(group => group.files)[fileIndex]?.name ?? "";
          const issue = imageFailure(cause);
          const detail = issue === "file-too-large" || issue === "too-many-pixels"
            ? t("이 기기에서 읽기엔 이미지가 커요. 여러 장으로 나눠 주세요.", "The image is too large for this device. Split it into smaller pages.")
            : issue === "empty" || issue === "unsupported-format" || issue === "decode-failed"
              ? t("열 수 있는 PNG, JPG, WebP 파일인지 확인해 주세요.", "Choose a readable PNG, JPG or WebP file.")
              : t("컷을 찾지 못했어요. 파일과 감도를 확인하고 다시 시도해 주세요.", "Could not detect panels. Check the file and sensitivity and try again.");
          setError(`${name} · ${detail}`);
        }
      } else {
        const { readScriptReference } = await import("./read-script-reference");
        if (signal.aborted) return;
        const name = mode === "current" ? title : mode === "recovered"
          ? t("복원 대본", "Recovered script") : t("붙여 넣은 대본", "Pasted script");
        const result = readScriptReference(script, name, mode !== "current", undefined, tracker?.read);
        if ("episodes" in result) {
          setEpisodes(result.episodes);
          setPayoffs(result.payoffs);
          setTracked(tracker?.result());
        } else setError({
          empty: t("분석할 대본을 넣어 주세요.", "Provide a script to analyze."),
          size: t("한 줄은 4,096자, 한 화는 8,000줄까지 읽을 수 있어요. 대본을 나눠 주세요.",
            "Split the script into lines of at most 4,096 characters and episodes of at most 8,000 lines."),
          episodes: t(`한 번에 ${MAX_STORY_CHAPTERS}편까지 분석할 수 있어요.`, `Analyze up to ${MAX_STORY_CHAPTERS} scripts at once.`),
          "empty-episode": t("제목만 있는 회차가 있어요. 회차 구분과 본문을 확인해 주세요.", "An episode is empty. Check the headings and script."),
        }[result.error]);
      }
    } catch {
      if (!signal.aborted) setError(t("분석을 마치지 못했어요. 원고를 나눠 다시 시도해 주세요.", "Analysis failed. Try a smaller manuscript."));
    } finally {
      if (task.current === controller) {
        task.current = null;
        setProgress(undefined);
        setBusy(false);
        setStopping(false);
        setCancelled(signal.aborted);
      }
    }
  };

  const stage = progress?.stage;
  const status = !stage ? t("컷 찾는 중", "Finding panels")
    : stage.phase === "loading" ? t("글자 인식 준비 중", "Preparing text recognition")
      : stage.phase === "detect" ? t(`말풍선 찾는 중 ${stage.done}/${stage.total}`, `Finding bubbles ${stage.done}/${stage.total}`)
        : t(`글자 읽는 중 ${stage.done}/${stage.total}`, `Reading text ${stage.done}/${stage.total}`);
  const sources = { current: t("현재 대본", "Current script"), paste: t("여러 화 붙여넣기", "Paste scripts"), images: t("웹툰 이미지", "Webtoon images") };
  return <section aria-label={t("원고 분석", "Manuscript analysis")} className="min-w-0 space-y-3 text-fg"
    onChange={event => event.stopPropagation()}>
    <p className="leading-6">{t("이 기기에서만 분석해요. 새 화에는 고른 분량과 소재, 사건, 연출 지문을 쓸 수 있어요. 이미지에서 읽은 대사를 그대로 넣지 않아요.",
      "Analysis stays on this device. Use the lengths, motifs, events and stage directions you choose. Recognized dialogue is not copied into new episodes.")}</p>
    <fieldset disabled={busy} className="min-w-0 space-y-2">
      <legend className="sr-only">{t("분석할 원고", "Source material")}</legend>
      <div className="flex flex-wrap gap-2">
        {(["current", "paste", "images"] as const).map(key => <button type="button" key={key} className={referenceButton}
          aria-pressed={mode === key} onClick={() => select(key)}>{sources[key]}</button>)}
        {recovered !== null && <button type="button" className={referenceButton}
          aria-pressed={mode === "recovered"} onClick={() => select("recovered")}>{t("복원 대본", "Recovered script")}</button>}
      </div>
      {mode === "recovered" && recovered !== null && <RecoveredEditor value={recovered}
        onChange={value => { reset(); setRecovered(value); }}
        onDiscard={() => { select("current"); setRecovered(null); }} />}
      {mode === "current" && !body.trim() && <p>{t("현재 대본이 비어 있어요. 다른 대본이나 이미지를 골라 주세요.",
        "The current script is empty. Choose another script or image.")}</p>}
      {mode === "images" && <label className="block font-semibold">{t("이미지와 대조할 대본", "Compare images with")}
        <select className={referenceField} value={compare} onChange={event => {
          const value = event.target.value;
          if (value === "none" || value === "current" || value === "paste") { reset(); setCompare(value); }
        }}>
          <option value="none">{t("이미지만 분석", "Images only")}</option>
          <option value="current" disabled={!body.trim()}>{t("현재 대본", "Current script")}</option>
          <option value="paste">{t("붙여 넣은 대본", "Pasted scripts")}</option>
        </select>
      </label>}
      {(mode === "paste" || (comparing && compare === "paste")) && <div>
        <label className="block font-semibold">{comparing ? t("대조할 대본 본문", "Comparison scripts") : t("분석할 대본", "Reference scripts")}
        <textarea className={referenceField} rows={5} value={text} spellCheck={false} autoComplete="off" aria-describedby={scriptHint}
          placeholder={t("1화\n컷 1 창문이 열린다.\n컷 2 하은: 누구야?\n2화\n컷 1 새벽의 부두.", "Ep. 1\nPanel 1 A window opens.\nPanel 2 Mira: Who's there?\nEp. 2\nPanel 1 Dawn on the pier.")}
          onChange={event => { reset(); setText(event.target.value); }} />
        </label>
        <span id={scriptHint} className="block text-sm font-normal leading-6">{t("회차는 ‘1화’, ‘2화’로 나누고 컷은 ‘컷 1’이나 ‘1컷’으로 시작해 주세요.",
          "Use Ep. 1 and Ep. 2 on separate lines. Begin panels with Panel 1 or Cut 1.")}</span>
      </div>}
      {mode === "images" && <>
        <label className="block font-semibold">{t("원고 이미지 선택", "Choose manuscript images")}
          <input type="file" className={`${referenceField} max-w-full truncate`} accept="image/png,image/jpeg,image/webp"
            multiple onChange={event => {
              const list = Array.from(event.currentTarget.files ?? []);
              reset();
              setLicensed(false);
              setRecover(false);
              if (list.length < 2) setGrouping("together");
              setFiles(list);
            }} />
        </label>
        <p className="leading-6">{t("PNG, JPG, WebP · 한 장에 48MB까지 · 파일 이름의 숫자 순으로 한 장씩 읽어요.",
          "PNG, JPG, WebP · Up to 48 MB per image. Files are read in numeric filename order, one at a time.")}</p>
        {files.length > 1 && !tooManyFiles && <StudioPageGroups mode={grouping} plan={pagePlan}
          onChange={value => { reset(); setGrouping(value); }} />}
        <label className="block font-semibold">{t("컷 경계 감도", "Panel detection sensitivity")}
          <select className={referenceField} value={sensitivity} onChange={event => {
            const value = event.target.value;
            if (value === "normal" || value === "fine" || value === "coarse") { reset(); setSensitivity(value); }
          }}>
            <option value="normal">{t("보통", "Normal")}</option>
            <option value="fine">{t("좁은 틈도 나누기", "Include narrow gutters")}</option>
            <option value="coarse">{t("넓은 틈만 나누기", "Wide gutters only")}</option>
          </select>
        </label>
        <ReferenceCheck label={t("기기에서 말풍선 글자도 읽기", "Read bubble text on this device")} checked={recognize}
          onChange={value => { reset(); setRecognize(value); setRecover(false); if (!value) setPropText(""); }} />
        {recognize && <ReferenceCheck label={t("읽은 대사를 컷별 대본으로 정리", "Build a script from recognized dialogue")}
          checked={recover} onChange={value => { reset(); setRecover(value); }} />}
        {comparing && <p className="text-sm leading-6">{grouping === "numbered"
          ? t("파일의 회차 번호와 대본에 적은 회차 번호를 순서대로 맞춰요.", "Match the episode numbers in the files and script, in order.")
          : grouping === "together"
          ? t("여러 장을 한 화로 이어 대본 한 편과 비교해요.", "Compare all pages as one episode with a single script.")
          : t("파일 이름의 숫자 순서와 대본의 회차 순서대로 한 편씩 비교해요.", "Compare files in numeric filename order with scripts in the order entered.")}
          {" "}{recognize
            ? t("같은 대사가 나온 컷을 찾아요. 대본에 컷 번호가 없으면 대사 순서로 표시해요.", "Find matching lines by panel number or dialogue order if panels are unnumbered.")
            : t("말풍선 글자를 읽으면 같은 대사가 나온 컷도 찾을 수 있어요.", "Enable text recognition to locate matching dialogue.")}
        </p>}
        {recognize && <p className="leading-6">{t("처음엔 글자 인식 모델 약 24.5MB와 실행 파일을 받아요. 원고는 전송하지 않아요. 세로쓰기는 건너뛰어요.",
          "First use downloads about 24.5 MB of model data plus the runtime. Images stay here. Vertical text is skipped.")}</p>}
        <ReferenceCheck label={t(PANEL_IMPORT_RIGHTS_STATEMENT_KO, "I own or have permission to use these images.")}
          checked={licensed} onChange={value => { reset(); setLicensed(value); if (!value) setRecover(false); }} />
      </>}
      {canTrack && <details>
        <summary className="min-h-11 cursor-pointer py-3 font-semibold leading-5 [overflow-wrap:anywhere]">
          {t("내 소품 찾기", "Find my prop")}{prop && ` · ${prop}`}
        </summary>
        <label className="block font-semibold">{t("찾을 소품 이름", "Prop name")}
          <input className={referenceField} spellCheck={false} autoComplete="off" aria-describedby={propHint}
            aria-invalid={invalidProp} value={propText} placeholder={t("예) 유리팽이", "e.g. Glass top")}
            onChange={event => { reset(); setPropText(event.target.value); }} />
        </label>
        <p className="text-sm leading-6" id={propHint}>{mode === "images"
          ? t("손에 들 만한 물건 하나를 적어 주세요. 그림 속 물건은 구별하지 않고, 읽힌 말풍선에서만 이름을 찾아요.",
            "Name a handheld prop. We look for its name in recognized speech bubbles only. Drawn objects are not detected.")
          : t("손에 들 만한 물건 하나를 적어 주세요. 대사와 지문에서 이름을 찾아요. 비워 두면 건너뛰어요.",
            "Name a handheld prop to find in dialogue and action lines. Leave blank to skip.")}</p>
      </details>}
      {invalidProp && <p role="alert">{t("소품 이름은 한글이나 영문을 포함해 24자까지 적어 주세요. 숫자, 띄어쓰기, 붙임표도 쓸 수 있어요.",
        "Use up to 24 characters including Korean or English letters. Digits, spaces and hyphens are allowed.")}</p>}
      {overLimit && <p role="alert">{tooManyFiles ? t(`한 번에 ${MAX_STORY_CHAPTERS}장까지 골라 주세요.`,
        `Choose up to ${MAX_STORY_CHAPTERS} images at once.`) : t("한 번에 12만 자까지 읽을 수 있어요.", "Supply up to 120,000 characters at once.")}</p>}
    </fieldset>
    {busy ? <div className="flex flex-wrap items-center gap-2">
      <p role="status">{stopping ? t("분석 멈추는 중…", "Stopping…")
        : mode === "images" ? `${(progress?.index ?? 0) + 1}/${files.length} · ${status}` : t("대본 분석 중…", "Reading script…")}</p>
      <button type="button" className={referenceButton} disabled={stopping} onClick={() => {
        setStopping(true);
        task.current?.abort();
      }}>{t("분석 취소", "Cancel analysis")}</button>
    </div> : <button type="button" className={referenceButton} disabled={overLimit || !ready} onClick={() => void analyze()}>
      {episodes.length ? t("다시 분석하기", "Analyze again") : t("원고 분석하기", "Analyze manuscript")}
    </button>}
    {cancelled && <p role="status">{t("분석을 취소했어요. 기획과 대본은 그대로예요.", "Analysis cancelled. Plans and scripts are unchanged.")}</p>}
    {error && <p role="alert">{error}</p>}
    {mode === "images" && licensed && recognize && recover && transcript && <StudioRecoveredScript result={transcript}
      onOpen={recovered === null ? value => { setRecovered(value); select("recovered"); } : undefined} />}
    {episodes.length > 0 && <StudioReferencePlan {...destination} episodes={episodes} tracked={tracked} payoffs={payoffs} />}
  </section>;
}
