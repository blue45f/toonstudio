/**
 * 직군 고르개: 검색 → 분야 6(바닥 칸과 같은 아이콘·같은 3×2 순서) → 고른 분야의 직군 라디오.
 * 검색어가 있으면 분야와 상관없이 이름(ko·en)·설명으로 거른 직군을 바로 보인다.
 * 라디오는 APG 방식: 묶음 안에서 화살표로 옮기면 바로 고르고, Tab은 고른 하나에만 멈춘다.
 */

import { Check } from "lucide-react";
import { createElement, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { PlazaCastPortrait } from "./avatar/PlazaCastPortrait";
import { resolveArchetypeForRole } from "./avatar/plaza-avatar-catalog";
import { usePlazaCopy } from "./plaza-copy";
import { PLAZA_GUILD_ICONS, PLAZA_ZONE_ORDER, PLAZA_ZONE_PIGMENT, zoneOfRole } from "./plaza-guild-icons";
import { rolesInZone, searchRoles } from "./plaza-people-model";
import { PLAZA_ZONE_ROOM_ART } from "./plaza-room-art-catalog";
import type { ExtendedWebtoonRoleCode, PlazaZoneId } from "./plaza-types";

export interface PlazaRolePickerProps {
  readonly value: ExtendedWebtoonRoleCode | null;
  readonly onChange: (code: ExtendedWebtoonRoleCode) => void;
  /** 칸 카드에서 왔을 때 그 분야를 펼친 채로. */
  readonly initialZone?: PlazaZoneId | null;
  readonly compact?: boolean;
  readonly idPrefix: string;
}

function initialOpenZone(value: ExtendedWebtoonRoleCode | null, initialZone: PlazaZoneId | null | undefined): PlazaZoneId | null {
  if (initialZone) return initialZone;
  return value ? zoneOfRole(value) : null;
}

export function PlazaRolePicker({ value, onChange, initialZone, compact = false, idPrefix }: PlazaRolePickerProps) {
  const { pc, pair, roleLabel, roleSummary, zoneLabel } = usePlazaCopy();
  const bt = (ko: string, en: string) => pair({ ko, en });
  const [zone, setZone] = useState<PlazaZoneId | null>(() => initialOpenZone(value, initialZone));
  const [query, setQuery] = useState("");
  const radioRefs = useRef(new Map<ExtendedWebtoonRoleCode, HTMLButtonElement>());
  const reactId = useId();
  const base = `${idPrefix}-role-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const searching = query.trim().length > 0;
  const options = searching ? searchRoles(query) : zone ? rolesInZone(zone) : [];
  const focusable = options.includes(value as ExtendedWebtoonRoleCode) ? value : (options[0] ?? null);

  const onRadioKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    let next = -1;
    if (delta !== 0) next = (index + delta + options.length) % options.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const code = options[next];
    onChange(code);
    radioRefs.current.get(code)?.focus();
  };

  const listLabel = searching ? bt("찾은 직군", "Matching roles") : zone ? zoneLabel(zone) : "";

  return (
    <div data-testid="plaza-role-picker" data-compact={compact ? "true" : "false"} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${base}-search`} className="text-sm text-fg-2 [word-break:keep-all]">
          {pc("compose.find")}
        </label>
        <input
          id={`${base}-search`}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoComplete="off"
          className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-base text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </div>

      {searching ? null : (
        <div role="group" aria-label={bt("분야", "Area")} className="grid grid-cols-2 gap-2">
          {PLAZA_ZONE_ORDER.map((z) => {
            const pressed = zone === z;
            const roomArt = PLAZA_ZONE_ROOM_ART[z];
            const pigment = PLAZA_ZONE_PIGMENT[z];
            return (
              <button
                key={z}
                type="button"
                aria-pressed={pressed}
                data-plaza-zone-option={z}
                onClick={() => setZone(pressed ? null : z)}
                className={`relative flex min-h-14 items-center gap-2 overflow-hidden rounded-xl border p-1.5 pl-2.5 text-left transition-colors duration-150 [word-break:keep-all] motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  pressed
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:text-fg"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-1.5 left-1 w-1 rounded-full"
                  style={{ backgroundColor: pigment }}
                />
                <span
                  aria-hidden="true"
                  data-plaza-zone-thumb={z}
                  className="h-10 w-14 shrink-0 rounded-lg border border-line bg-panel bg-cover bg-center [forced-colors:hidden]"
                  style={{ backgroundImage: `url('${roomArt.src}')` }}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  {createElement(PLAZA_GUILD_ICONS[z], { size: 13, strokeWidth: 1.6, "aria-hidden": true, className: "shrink-0 text-fg-2" })}
                  <span className={`leading-snug ${compact ? "text-xs font-medium" : "text-xs font-semibold"}`}>{zoneLabel(z)}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {searching && options.length === 0 ? (
        <p className="text-sm text-fg-3 [word-break:keep-all]" role="status">
          {bt("맞는 직군이 없어요", "No matching roles")}
        </p>
      ) : null}

      {options.length > 0 ? (
        <div role="radiogroup" aria-label={listLabel} id={`${base}-list`} className="flex flex-col">
          {options.map((code, index) => {
            const checked = value === code;
            return (
              <button
                key={code}
                ref={(node) => {
                  if (node) radioRefs.current.set(code, node);
                  else radioRefs.current.delete(code);
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={code === focusable ? 0 : -1}
                data-plaza-role-option={code}
                onClick={() => onChange(code)}
                onKeyDown={(event) => onRadioKey(event, index)}
                className={`flex min-h-11 items-start gap-2.5 border-b border-line px-1 py-2 text-left last:border-b-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent ${
                  checked ? "text-fg" : "text-fg-2 hover:text-fg"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border ${
                    checked ? "border-fg" : "border-line-strong"
                  }`}
                >
                  {checked ? <Check size={12} strokeWidth={2} /> : null}
                </span>
                <PlazaCastPortrait archetypeId={resolveArchetypeForRole(code)} size={24} className="mt-0.5 rounded-md" />
                <span className="flex min-w-0 flex-col">
                  <span className={`text-sm [word-break:keep-all] ${checked ? "font-semibold" : ""}`}>{roleLabel(code)}</span>
                  {compact ? null : <span className="text-xs text-fg-3 [word-break:keep-all]">{roleSummary(code)}</span>}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

