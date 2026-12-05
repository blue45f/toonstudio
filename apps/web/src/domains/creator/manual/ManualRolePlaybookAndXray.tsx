import { ArrowRight, Box, Check, Cpu, ExternalLink, Layers, MessageSquare, Palette, PenTool, Plug, Terminal, Users, Watch } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  MANUAL_COMPANION_LINKS,
  MANUAL_ROLE_PLAYBOOKS,
  MANUAL_XRAY_LAYERS,
  type ManualCompanionLink,
  type ManualRoleId,
  type XrayLayerId,
} from "./manual-role-playbooks";
import { manualArticleHref } from "./studio-manual-search";

const LAYER_ORDER: readonly XrayLayerId[] = ["bg3d", "ink", "color", "balloon"];

function CompanionLinkIcon({ id }: { readonly id: ManualCompanionLink["id"] }) {
  if (id === "integrations") return <Plug size={16} aria-hidden="true" />;
  if (id === "devices") return <Cpu size={16} aria-hidden="true" />;
  return <Watch size={16} aria-hidden="true" />;
}

function layersUpToDepth(depth: number): Readonly<Record<XrayLayerId, boolean>> {
  return {
    bg3d: depth >= 1,
    ink: depth >= 2,
    color: depth >= 3,
    balloon: depth >= 4,
  };
}

const XRAY_LAYER_DOMAIN: Readonly<Record<XrayLayerId, "3d" | "draw" | "character" | "market">> = {
  bg3d: "3d",
  ink: "draw",
  color: "character",
  balloon: "market",
};

function LayerIcon({ layerId }: { readonly layerId: XrayLayerId }) {
  if (layerId === "bg3d") return <Box size={15} aria-hidden="true" />;
  if (layerId === "ink") return <PenTool size={15} aria-hidden="true" />;
  if (layerId === "color") return <Palette size={15} aria-hidden="true" />;
  return <MessageSquare size={15} aria-hidden="true" />;
}

/**
 * 매뉴얼 홈의 시각 중심 인터랙티브 학습 구역:
 * 1) 직군별 실전 활용 가이드 (5-Role Playbook Switcher)
 * 2) 완성 1컷 4겹 벗겨보기 (4-Layer X-Ray Peel Preview)
 */
export function ManualRolePlaybookAndXray({ onNavigate }: { readonly onNavigate: () => void }) {
  const bt = useBilingual("StudioManualPage.playbooks");
  const [selectedRoleId, setSelectedRoleId] = useState<ManualRoleId>("solo-creator");
  const [peelDepth, setPeelDepth] = useState<number>(4);
  const [activeLayers, setActiveLayers] = useState<Readonly<Record<XrayLayerId, boolean>>>(() =>
    layersUpToDepth(4),
  );

  const activeRole = MANUAL_ROLE_PLAYBOOKS.find((role) => role.id === selectedRoleId) ?? MANUAL_ROLE_PLAYBOOKS[0]!;
  const activeCount = LAYER_ORDER.filter((id) => activeLayers[id]).length;
  const topActiveLayer =
    [...MANUAL_XRAY_LAYERS].reverse().find((layer) => activeLayers[layer.id]) ?? MANUAL_XRAY_LAYERS[0]!;

  function handleDepthChange(nextDepth: number) {
    setPeelDepth(nextDepth);
    setActiveLayers(layersUpToDepth(nextDepth));
  }

  function toggleLayer(layerId: XrayLayerId) {
    setActiveLayers((previous) => {
      const next = { ...previous, [layerId]: !previous[layerId] };
      const count = LAYER_ORDER.filter((id) => next[id]).length;
      setPeelDepth(Math.max(1, count));
      return next;
    });
  }

  return (
    <>
      <section className="manual-roles" aria-labelledby="manual-roles-title">
        <div className="manual-section-heading">
          <span className="manual-eyebrow">Role playbooks</span>
          <h2 id="manual-roles-title">{bt("직군별 실전 활용 가이드", "Role-based playbooks")}</h2>
          <p>{bt("내 역할을 고르면 꼭 필요한 4단계 루트만 바로 보여 드려요.", "Pick your role to see the 4-step workflow tailored to you.")}</p>
        </div>

        <div className="manual-role-tabs" role="tablist" aria-label={bt("창작 직군 선택", "Choose creator role")}>
          {MANUAL_ROLE_PLAYBOOKS.map((role) => {
            const selected = role.id === activeRole.id;
            return (
              <button
                key={role.id}
                type="button"
                role="tab"
                id={`manual-role-tab-${role.id}`}
                aria-selected={selected}
                aria-controls={`manual-role-panel-${role.id}`}
                className="manual-role-tab"
                onClick={() => setSelectedRoleId(role.id)}
              >
                <Users size={14} aria-hidden="true" />
                <span>{bt(role.labelKo, role.labelEn)}</span>
              </button>
            );
          })}
        </div>

        <div
          id={`manual-role-panel-${activeRole.id}`}
          role="tabpanel"
          aria-labelledby={`manual-role-tab-${activeRole.id}`}
          className="manual-role-panel"
        >
          <div className="manual-role-header">
            <div>
              <strong>{bt(activeRole.labelKo, activeRole.labelEn)}</strong>
              <p>{bt(activeRole.summaryKo, activeRole.summaryEn)}</p>
            </div>
            <a
              className="manual-primary"
              href={activeRole.primaryWorkspaceHref}
              target="_blank"
              rel="noopener noreferrer"
            >
              {bt(activeRole.primaryWorkspaceKo, activeRole.primaryWorkspaceEn)}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>

          <ol className="manual-role-steps">
            {activeRole.steps.map((step) => (
              <li key={step.stepNumber}>
                <Link to={manualArticleHref(step.articleId)} onClick={onNavigate}>
                  <span className="manual-step-number" aria-hidden="true">{step.stepNumber}</span>
                  <strong>{bt(step.labelKo, step.labelEn)}</strong>
                  <span>{bt(step.detailKo, step.detailEn)}</span>
                  <ArrowRight size={14} className="manual-step-arrow" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ol>

          {activeRole.cliHint ? (
            <p className="manual-role-cli">
              <Terminal size={14} aria-hidden="true" />
              <span>{bt("터미널 빠른 실행", "CLI shortcut")}:</span>
              <code>{activeRole.cliHint}</code>
            </p>
          ) : null}
        </div>
      </section>

      <section className="manual-xray" aria-labelledby="manual-xray-title">
        <div className="manual-section-heading">
          <span className="manual-eyebrow">4-Layer X-Ray Peel</span>
          <h2 id="manual-xray-title">{bt("완성 1컷 4겹 벗겨보기", "Peel a finished panel in 4 layers")}</h2>
          <p>{bt("슬라이더를 밀거나 겹 버튼을 눌러 3D 배경부터 말풍선까지 3초 만에 확인해 보세요.", "Slide or toggle layers to inspect how 3D set, ink, color, and balloons stack.")}</p>
        </div>

        <div className="manual-xray-shell">
          <div className="manual-xray-stage" role="img" aria-label={bt(`완성 1컷 4겹 미리보기, ${activeCount}개 겹 표시 중`, `4-layer panel preview with ${activeCount} layers active`)}>
            <svg viewBox="0 0 420 250" className="manual-xray-svg" aria-hidden="true">
              {/* 1겹: 3D 배경 원근 그리드 + 옥상 구조 */}
              <g className="manual-xray-layer" data-xray-layer="bg3d" data-active={activeLayers.bg3d ? "true" : "false"}>
                <rect x="12" y="12" width="396" height="226" rx="14" className="manual-xray-bg-frame" />
                <line x1="12" y1="168" x2="408" y2="168" className="manual-xray-grid-horizon" />
                <line x1="210" y1="168" x2="28" y2="238" className="manual-xray-grid-ray" />
                <line x1="210" y1="168" x2="128" y2="238" className="manual-xray-grid-ray" />
                <line x1="210" y1="168" x2="292" y2="238" className="manual-xray-grid-ray" />
                <line x1="210" y1="168" x2="392" y2="238" className="manual-xray-grid-ray" />
                <rect x="34" y="64" width="66" height="104" rx="4" className="manual-xray-building" />
                <rect x="108" y="88" width="54" height="80" rx="4" className="manual-xray-building" />
                <rect x="296" y="52" width="78" height="116" rx="4" className="manual-xray-building" />
                <rect x="24" y="168" width="372" height="16" rx="3" className="manual-xray-parapet" />
                <g className="manual-xray-gizmo">
                  <line x1="364" y1="216" x2="390" y2="216" />
                  <line x1="364" y1="216" x2="364" y2="190" />
                  <circle cx="364" cy="216" r="3" />
                </g>
              </g>

              {/* 3겹: 채색·빛 (선화 아래 톤 볼륨 + 노을 역광) */}
              <g className="manual-xray-layer" data-xray-layer="color" data-active={activeLayers.color ? "true" : "false"}>
                <rect x="14" y="14" width="392" height="154" rx="12" className="manual-xray-sky-tint" />
                <circle cx="236" cy="110" r="44" className="manual-xray-sun-glow" />
                <path d="M148 232 C152 174 176 142 206 142 C236 142 258 174 264 232 Z" className="manual-xray-coat-fill" />
                <circle cx="206" cy="108" r="24" className="manual-xray-skin-fill" />
                <path d="M182 104 C184 78 228 76 232 106 C222 92 192 94 182 104 Z" className="manual-xray-hair-fill" />
                <path d="M226 146 C248 154 260 184 264 232" className="manual-xray-rim-light" />
              </g>

              {/* 2겹: G펜 선화 */}
              <g className="manual-xray-layer" data-xray-layer="ink" data-active={activeLayers.ink ? "true" : "false"}>
                <path d="M148 232 C152 174 176 142 206 142 C236 142 258 174 264 232" className="manual-xray-ink-stroke" />
                <circle cx="206" cy="108" r="24" className="manual-xray-ink-stroke" />
                <path d="M180 105 C182 76 230 74 234 108 C222 93 192 94 180 105 Z" className="manual-xray-ink-stroke" />
                <path d="M196 108 Q200 105 204 108 M211 108 Q215 105 219 108" className="manual-xray-ink-detail" />
                <path d="M202 120 Q207 124 213 120" className="manual-xray-ink-detail" />
                <path d="M174 158 L194 196 M236 158 L218 196" className="manual-xray-ink-detail" />
                <line x1="24" y1="184" x2="396" y2="184" className="manual-xray-ink-horizon" />
              </g>

              {/* 4겹: 말풍선·식자 */}
              <g className="manual-xray-layer" data-xray-layer="balloon" data-active={activeLayers.balloon ? "true" : "false"}>
                <path
                  d="M258 34 H382 A14 14 0 0 1 396 48 V78 A14 14 0 0 1 382 92 H294 L272 110 L278 92 H258 A14 14 0 0 1 244 78 V48 A14 14 0 0 1 258 34 Z"
                  className="manual-xray-balloon-shape"
                />
                <text x="320" y="68" textAnchor="middle" className="manual-xray-balloon-text">
                  {bt("한 컷 완성!", "Panel ready!")}
                </text>
                <rect x="28" y="28" width="82" height="24" rx="12" className="manual-xray-sfx-pill" />
                <text x="69" y="44" textAnchor="middle" className="manual-xray-sfx-text">{bt("휴대폰 OK", "Phone OK")}</text>
              </g>
            </svg>
            <div className="manual-xray-status">
              <span className="manual-xray-count">
                <Layers size={14} aria-hidden="true" />
                {bt(`${activeCount}/4 겹 활성`, `${activeCount}/4 layers active`)}
              </span>
              <span>{bt(topActiveLayer.shortKo, topActiveLayer.shortEn)}</span>
            </div>
          </div>

          <div className="manual-xray-controls">
            <div className="manual-xray-slider-row">
              <label htmlFor="manual-xray-depth">
                <strong>{bt("겹 단계 슬라이더", "Peel depth")}</strong>
                <span>{bt(`${peelDepth}겹까지 보기`, `Up to layer ${peelDepth}`)}</span>
              </label>
              <input
                id="manual-xray-depth"
                type="range"
                min={1}
                max={4}
                step={1}
                value={peelDepth}
                onChange={(event) => handleDepthChange(Number(event.target.value))}
              />
            </div>

            <div className="manual-xray-toggles" role="group" aria-label={bt("개별 레이어 켜고 끄기", "Toggle individual layers")}>
              {MANUAL_XRAY_LAYERS.map((layer) => {
                const active = activeLayers[layer.id];
                return (
                  <button
                    key={layer.id}
                    type="button"
                    className="manual-xray-toggle"
                    data-manual-domain={XRAY_LAYER_DOMAIN[layer.id]}
                    aria-pressed={active}
                    onClick={() => toggleLayer(layer.id)}
                  >
                    <span className="manual-xray-toggle-head">
                      <LayerIcon layerId={layer.id} />
                      <strong>{bt(layer.labelKo, layer.labelEn)}</strong>
                      {active ? <Check size={14} aria-hidden="true" /> : null}
                    </span>
                    <span>{bt(layer.shortKo, layer.shortEn)}</span>
                  </button>
                );
              })}
            </div>

            <div className="manual-xray-quick-actions">
              <button type="button" className="manual-secondary" onClick={() => handleDepthChange(1)}>
                {bt("1겹부터 보기", "Start at layer 1")}
              </button>
              <button type="button" className="manual-secondary" onClick={() => handleDepthChange(4)}>
                {bt("4겹 완성 보기", "Show all 4 layers")}
              </button>
              <Link className="manual-xray-doc-link" to={manualArticleHref(topActiveLayer.articleId)} onClick={onNavigate}>
                {bt(`${topActiveLayer.labelKo} 문서 보기`, `Read ${topActiveLayer.labelEn}`)}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>

        <nav className="manual-companion-strip" aria-label={bt("연동·기기 바로가기", "Integration & device shortcuts")}>
          {MANUAL_COMPANION_LINKS.map((item) => (
            <Link key={item.id} className="manual-companion-card" to={item.href} onClick={onNavigate}>
              <span className="manual-companion-icon"><CompanionLinkIcon id={item.id} /></span>
              <span>
                <strong>{bt(item.titleKo, item.titleEn)}</strong>
                <small>{bt(item.detailKo, item.detailEn)}</small>
              </span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          ))}
        </nav>
      </section>
    </>
  );
}
