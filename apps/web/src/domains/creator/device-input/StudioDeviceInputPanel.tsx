/** 보조 기기의 단추를 눌러 보고 할 일을 고르는 화면. 고른 것은 저장되고, 열려 있는 편집기가 바로 따른다. */
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useI18n, useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { loadStudioI18nNamespaces } from "../localization/studio-i18n-priority-loader";
import { STUDIO_EDITOR_FIXED_KEYS } from "../shortcuts/studio-editor-fixed-keys";
import { loadStudioAppSettings, matchStudioShortcut } from "../studio-app-settings";
import { buildStudioDeviceInputCsv, downloadStudioDeviceInputCsv } from "./studio-device-input-csv";
import { STUDIO_DEVICE_TURN_NAMES, studioDeviceActionName, studioDeviceInputName, type StudioDeviceInputId } from "./studio-device-input-labels";
import {
  DEFAULT_STUDIO_DEVICE_INPUT,
  isStudioDeviceAction,
  isStudioDeviceTurn,
  readStudioDeviceInput,
  STUDIO_DEVICE_HOLDS,
  STUDIO_DEVICE_SHORTCUTS,
  STUDIO_DEVICE_STEPS,
  STUDIO_DEVICE_TURNS,
  subscribeStudioDeviceInput,
  writeStudioDeviceInput,
  type StudioDeviceActionId,
  type StudioDeviceInputSettings,
  type StudioDeviceTurnId,
} from "./studio-device-input-settings";
import {
  listenStudioDeviceKeys,
  listenStudioGamepads,
  listenStudioMidi,
  studioMidiAllowed,
  studioMidiSupported,
  type StudioDeviceInputListener,
} from "./studio-device-input-source";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const BUTTON = `inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-card px-3.5 text-sm font-semibold text-fg hover:border-line-strong hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:cursor-default disabled:text-fg-3 ${FOCUS_RING}`;

/** 자판에 없어서 편집기나 브라우저와 겹치지 않는 키. */
const EXTRA_KEY = /^key:F(?:1[3-9]|2[0-4])$/u;
/** 브라우저와 화면 이동에 필요해서 기기에 내주지 않는 키. */
const BROWSER_KEY = /^(?:Tab|(?:Numpad)?Enter|Space|CapsLock|ContextMenu|F5|F12|(?:Shift|Control|Alt|Meta).*)$/u;
/** 스틱과 노브는 떼는 신호가 없어서 잠깐 표시하고 지운다. */
const TURN_SHOWN_MS = 300;

const isTurn = (input: StudioDeviceInputId) => input.startsWith("stick:") || input.startsWith("cc:");
const order = (input: string) => input.replace(/\d+/gu, (digits) => digits.padStart(3, "0"));

function editorUsesKey(event: KeyboardEvent): boolean {
  const chords = [...Object.values(loadStudioAppSettings(window.localStorage).shortcuts), ...STUDIO_EDITOR_FIXED_KEYS.keys()];
  return chords.some((chord) => matchStudioShortcut(chord, event));
}

type MidiState = "unsupported" | "off" | "asking" | "refused" | "on";

export function StudioDeviceInputPanel() {
  const bt = useBilingual("studio.deviceInput");
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const titleId = useId();
  const [settings, setSettings] = useState(() => readStudioDeviceInput());
  const [saved, setSaved] = useState(true);
  const [undoReset, setUndoReset] = useState<StudioDeviceInputSettings | null>(null);
  const [last, setLast] = useState<StudioDeviceInputId | null>(null);
  const [pressed, setPressed] = useState<readonly StudioDeviceInputId[]>([]);
  const [gamepads, setGamepads] = useState<readonly string[]>([]);
  const [midi, setMidi] = useState<MidiState>(() => (studioMidiSupported(window) ? "off" : "unsupported"));
  const [midiNames, setMidiNames] = useState<readonly string[]>([]);
  const [learning, setLearning] = useState(false);
  const [usedKey, setUsedKey] = useState<string | null>(null);

  const latest = useRef({ settings, learning });
  useEffect(() => { latest.current = { settings, learning }; });
  const listenerRef = useRef<StudioDeviceInputListener | null>(null);
  const stopMidiRef = useRef<(() => void) | null>(null);
  const openRef = useRef(true);

  useEffect(() => {
    let turnTimer = 0;
    const show = (input: StudioDeviceInputId, on: boolean) => {
      if (on) { setLast(input); setUsedKey(null); setLearning(false); }
      setPressed((current) => (on === current.includes(input) ? current : on ? [...current, input] : current.filter((other) => other !== input)));
    };
    const turn = (input: StudioDeviceInputId) => {
      show(input, true);
      window.clearTimeout(turnTimer);
      turnTimer = window.setTimeout(() => setPressed((current) => current.filter((other) => !isTurn(other))), TURN_SHOWN_MS);
    };
    listenerRef.current = { button: show, stick: turn, knob: turn };
    const stopKeys = listenStudioDeviceKeys(window, (input, event) => {
      if (latest.current.settings.buttons[input] || EXTRA_KEY.test(input)) return true;
      if (!latest.current.learning || event.shiftKey || BROWSER_KEY.test(event.code)) return false;
      if (!editorUsesKey(event)) return true;
      event.preventDefault();
      setUsedKey(input);
      return false;
    }, show);
    const stopGamepads = listenStudioGamepads(window, listenerRef.current, setGamepads);
    const stopSettings = subscribeStudioDeviceInput(window, () => setSettings(readStudioDeviceInput()));
    return () => {
      window.clearTimeout(turnTimer);
      stopKeys();
      stopGamepads();
      stopSettings();
    };
  }, []);

  // 단축키 이름의 번역은 편집기가 쓰는 묶음에 있어서 이 페이지에서도 불러온다. 한국어 이름은 이미 있다.
  useEffect(() => {
    if (lang.startsWith("ko")) return;
    const controller = new AbortController();
    void loadStudioI18nNamespaces(["settings"], { locale: lang, signal: controller.signal }).catch(() => undefined);
    return () => controller.abort();
  }, [lang]);

  const connectMidi = async () => {
    setMidi("asking");
    try {
      const stop = await listenStudioMidi(window, {
        button: (...signal) => listenerRef.current?.button(...signal),
        knob: (...signal) => listenerRef.current?.knob(...signal),
      }, setMidiNames);
      if (!openRef.current) { stop(); return; }
      stopMidiRef.current?.();
      stopMidiRef.current = stop;
      setMidi("on");
    } catch {
      setMidi("refused");
    }
  };
  const connectMidiRef = useRef(connectMidi);
  useEffect(() => {
    openRef.current = true;
    // 전에 허락했으면 묻지 않고 바로 연결한다.
    if (studioMidiSupported(window)) void studioMidiAllowed(window).then((allowed) => { if (allowed && openRef.current) void connectMidiRef.current(); });
    return () => { openRef.current = false; stopMidiRef.current?.(); stopMidiRef.current = null; };
  }, []);

  const change = (next: StudioDeviceInputSettings) => {
    setSettings(next);
    setSaved(writeStudioDeviceInput(next));
    setUndoReset(null);
  };
  const choose = (input: StudioDeviceInputId, value: string) => {
    const buttons = { ...settings.buttons } as Record<string, StudioDeviceActionId>;
    const turns = { ...settings.turns } as Record<string, StudioDeviceTurnId>;
    delete buttons[input];
    delete turns[input];
    if (isTurn(input) && isStudioDeviceTurn(value)) turns[input] = value;
    else if (!isTurn(input) && isStudioDeviceAction(value)) buttons[input] = value;
    change({ buttons, turns });
  };

  const chosen: Readonly<Record<string, string | undefined>> = { ...settings.buttons, ...settings.turns };
  const nameOf = (input: StudioDeviceInputId) => studioDeviceInputName(input, bt);
  const doesOf = (value: string) => isStudioDeviceTurn(value) ? bt(...(STUDIO_DEVICE_TURN_NAMES[value] as [string, string])) : studioDeviceActionName(value as StudioDeviceActionId, t, bt);
  const picker = (input: StudioDeviceInputId) => (
    <select
      value={chosen[input] ?? ""}
      onChange={(event) => choose(input, event.target.value)}
      aria-label={formatI18nTemplate(bt("{input} · 할 일", "{input} · action"), { input: nameOf(input) })}
      className={`min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 text-sm text-fg ${FOCUS_RING}`}
    >
      <option value="">{bt("쓰지 않기", "Do nothing")}</option>
      {isTurn(input) ? STUDIO_DEVICE_TURNS.map((id) => <option key={id} value={id}>{doesOf(id)}</option>) : <>
        <optgroup label={bt("누르는 동안만", "While held")}>
          {STUDIO_DEVICE_HOLDS.map((id) => <option key={id} value={id}>{doesOf(id)}</option>)}
        </optgroup>
        <optgroup label={bt("한 번 누르면", "On press")}>
          {STUDIO_DEVICE_STEPS.map((id) => <option key={id} value={id}>{doesOf(id)}</option>)}
          {STUDIO_DEVICE_SHORTCUTS.map(({ id }) => <option key={id} value={id}>{doesOf(id)}</option>)}
        </optgroup>
      </>}
    </select>
  );

  const inputs = (Object.keys(chosen) as StudioDeviceInputId[]).sort((a, b) => order(a).localeCompare(order(b)));
  const groups = [
    { id: "key", title: bt("페달·매크로 키", "Pedal and macro keys"), inputs: inputs.filter((input) => input.startsWith("key:")) },
    { id: "pad", title: bt("게임패드", "Gamepad"), inputs: inputs.filter((input) => /^(?:pad|joy|stick):/u.test(input)) },
    { id: "midi", title: "MIDI", inputs: inputs.filter((input) => /^(?:note|cc):/u.test(input)) },
  ].filter((group) => group.inputs.length > 0);

  const lastDoes = last === null ? undefined : chosen[last];
  const heard = usedKey !== null
    ? formatI18nTemplate(bt("{key} · 편집기가 이미 쓰는 키예요. 기기 앱에서 F13~F24 중 하나로 바꿔 주세요.", "{key} · The editor already uses this key. Change it to one of F13–F24 in your device's app."), { key: nameOf(usedKey as StudioDeviceInputId) })
    : learning ? bt("이을 키를 눌러 주세요.", "Press the key to connect.")
      : last === null ? bt("기기의 단추를 눌러 보세요. 신호가 오면 여기에 나와요.", "Press a button on your device. The signal shows up here.")
        : `${nameOf(last)} → ${lastDoes ? doesOf(lastDoes) : bt("할 일을 골라 주세요", "Choose what it does")}`;

  return (
    <section aria-labelledby={titleId} className="space-y-4 rounded-2xl border border-line bg-panel p-4 sm:p-5" data-device-input-panel="true">
      <div className="space-y-1">
        <h2 id={titleId} className="text-lg font-bold text-fg">{bt("편집기에 연결하기", "Connect to the editor")}</h2>
        <p className="text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt("발판 페달, 게임패드, MIDI 기기의 단추마다 편집기에서 할 일을 정해요. 바꾸면 열려 있는 편집기에도 바로 적용돼요.", "Choose what each button on your foot pedal, gamepad or MIDI device does in the editor. Changes apply to open editors right away.")}
        </p>
      </div>

      <div className="rounded-xl border border-line bg-card p-3.5" data-heard={pressed.length > 0 ? "true" : undefined}>
        <p role="status" className="text-base font-semibold text-fg [word-break:keep-all]">{heard}</p>
        {last !== null && lastDoes === undefined && usedKey === null && !learning ? <div className="mt-2 flex">{picker(last)}</div> : null}
      </div>

      <dl className="grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
        <dt className="font-semibold text-fg">{bt("게임패드", "Gamepad")}</dt>
        <dd className="text-fg-2 [word-break:keep-all]">{gamepads.length > 0 ? gamepads.join(", ") : bt("연결한 뒤 단추를 한 번 누르면 이름이 나와요.", "Connect it and press any button to see its name.")}</dd>
        <dt className="font-semibold text-fg">MIDI</dt>
        <dd className="flex flex-wrap items-center gap-2 text-fg-2 [word-break:keep-all]">
          {midi === "unsupported" ? bt("이 브라우저는 MIDI 기기를 지원하지 않아요.", "This browser does not support MIDI devices.")
            : midi === "on" ? (midiNames.length > 0 ? midiNames.join(", ") : bt("허용됐어요. MIDI 기기를 꽂아 주세요.", "Allowed. Plug in a MIDI device."))
              : <>
                <button type="button" className={BUTTON} disabled={midi === "asking"} onClick={() => void connectMidi()}>{bt("MIDI 기기 허용", "Allow MIDI devices")}</button>
                {midi === "refused" ? <span>{bt("허용되지 않았어요. 주소창의 사이트 권한에서 MIDI를 허용해 주세요.", "Not allowed. Allow MIDI in the site permissions next to the address bar.")}</span> : null}
              </>}
        </dd>
        <dt className="font-semibold text-fg">{bt("페달·매크로 키", "Pedal and macro keys")}</dt>
        <dd className="flex flex-wrap items-center gap-2 text-fg-2 [word-break:keep-all]">
          <span>{bt("키보드로 잡혀서 꽂기만 하면 돼요.", "They work as a keyboard, so just plug them in.")}</span>
          <button type="button" className={BUTTON} aria-pressed={learning} onClick={() => { setLearning((on) => !on); setUsedKey(null); }}>{bt("다른 키 잇기", "Connect another key")}</button>
        </dd>
      </dl>

      {groups.map((group) => (
        <div key={group.id} className="space-y-2">
          <h3 className="text-sm font-bold text-fg">{group.title}</h3>
          <ul className="grid gap-2 lg:grid-cols-2">
            {group.inputs.map((input) => (
              <li
                key={input} data-device-input={input}
                className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${pressed.includes(input) ? "border-accent bg-accent-soft" : "border-line bg-card"}`}
              >
                <span className="w-full text-sm font-medium text-fg sm:w-44 [word-break:keep-all]">{nameOf(input)}</span>
                {picker(input)}
                <button
                  type="button" onClick={() => choose(input, "")}
                  aria-label={formatI18nTemplate(bt("{input} · 지우기", "{input} · remove"), { input: nameOf(input) })}
                  className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-fg-2 hover:bg-raised hover:text-fg ${FOCUS_RING}`}
                ><X size={18} aria-hidden /></button>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} onClick={() => { const before = settings; change(DEFAULT_STUDIO_DEVICE_INPUT); setUndoReset(before); }}>{bt("처음 설정으로", "Reset to defaults")}</button>
        <button type="button" className={BUTTON} onClick={() => downloadStudioDeviceInputCsv(buildStudioDeviceInputCsv(settings, {
          gamepadApi: typeof navigator.getGamepads === "function" ? "supported" : "unsupported",
          gamepadNames: gamepads.join(", "), midi, midiNames: midiNames.join(", "), storage: saved ? "saved" : "unsaved",
        }))}>{bt("단축키·호환성 CSV", "Export bindings and compatibility CSV")}</button>
        {undoReset ? <button type="button" className={BUTTON} onClick={() => change(undoReset)}>{bt("바꾸기 전으로", "Undo reset")}</button> : null}
        {saved ? null : <p role="alert" className="text-sm text-bad [word-break:keep-all]">{bt("이 브라우저가 저장을 막아서 편집기에는 적용되지 않아요.", "This browser blocks storage, so the editor will not follow these changes.")}</p>}
      </div>
    </section>
  );
}
