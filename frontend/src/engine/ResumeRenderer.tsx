import React, { useEffect, useState } from "react";
import type { ResumeDocument, ResumeEntryItem, ResumeModule, StyleConfig } from "../types/resume";
import {
  buildStyleVars,
  ensureTemplateStylesInjected,
  getTemplateMeta,
  resolveEffectiveLayout,
} from "./templateLoader";
import type { TemplateMeta } from "../types/template";

import { renderRichInline, sanitizeLinkUrl, type RichRenderOptions } from "./richText";
import { withAccessTokenUrl } from "../api/auth";
import { buildOrderedBasicsMeta, type BasicsMetaItem } from "./basicsMeta";
import { resolveBulletMarkers } from "./bulletMarkers";

const SIDEBAR_MODULE_TYPES = new Set([
  "skills",
  "education",
  "awards",
  "certifications",
  "job_intent",
  "exam_info",
]);

const SPLIT_SKILL_RE = /[、,，/；;|]+/;

function splitSkillTokens(text: string): string[] {
  return (text || "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .split(SPLIT_SKILL_RE)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 32);
}

function isLeftColumnModule(mod: ResumeModule): boolean {
  if (mod.column === "left") return true;
  if (mod.column === "right") return false;
  return SIDEBAR_MODULE_TYPES.has(mod.type);
}

export function sanitizeUrl(url: string): string {
  return sanitizeLinkUrl(url);
}

/** 安全渲染内联富文本与 【待确认】 提醒标，绝不使用 dangerouslySetInnerHTML。 */
export function renderInlineNodes(
  text: string,
  options?: RichRenderOptions
): React.ReactNode[] {
  return renderRichInline(text, "rt", 0, options);
}

const PHOTO_SCALE_MIN = 0.6;
const PHOTO_SCALE_MAX = 1.6;
const META_WIDTH_MIN = 60;
const META_WIDTH_MAX = 560;

interface ResizablePhotoBoxProps {
  photoUrl: string | null;
  photoShape: string;
  photoScale: number;
  canvasZoom: number;
  onSelect: () => void;
  onResizeScale?: (scale: number) => void;
}

const ResizablePhotoBox: React.FC<ResizablePhotoBoxProps> = ({
  photoUrl,
  photoShape,
  photoScale,
  canvasZoom,
  onSelect,
  onResizeScale,
}) => {
  const [draftScale, setDraftScale] = useState<number | null>(null);
  const currentScale = draftScale ?? photoScale;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onResizeScale) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const zoom = canvasZoom > 0 ? canvasZoom : 1;
    const isCircle = photoShape === "circle";
    // 1mm ≈ 3.7795px (96dpi)
    const baseW = (isCircle ? 26 : 24) * 3.7795;
    const baseH = (isCircle ? 26 : 33.6) * 3.7795;
    let latest = photoScale;
    setDraftScale(latest);

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      const deltaScale = (dx / baseW + dy / baseH) / 2;
      const next = Math.max(
        PHOTO_SCALE_MIN,
        Math.min(PHOTO_SCALE_MAX, Math.round((photoScale + deltaScale) * 100) / 100)
      );
      latest = next;
      setDraftScale(next);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDraftScale(null);
      if (latest !== photoScale) {
        onResizeScale(latest);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      className={`rc-photo-wrap${draftScale !== null ? " rc-resizing" : ""}`}
      style={
        draftScale !== null
          ? ({ "--rc-photo-scale": String(draftScale) } as React.CSSProperties)
          : undefined
      }
    >
      <div
        className={`rc-photo-box rc-clickable${photoUrl ? "" : " rc-photo-empty"}`}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        {photoUrl ? (
          <img src={photoUrl} alt="证件照" draggable={false} />
        ) : (
          "个人照片"
        )}
      </div>
      {onResizeScale && (
        <div
          className="rc-resize-handle rc-no-print"
          data-resize-role="photo"
          title="拖拽缩放个人照片（双击恢复 100%）"
          onPointerDown={handlePointerDown}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onResizeScale(1.0);
          }}
        />
      )}
      {draftScale !== null && (
        <span className="rc-resize-badge rc-no-print">
          {Math.round(currentScale * 100)}%
        </span>
      )}
    </div>
  );
};

export type InlineEditTarget =
  | { kind: "basics"; field: "name" | "target_role" | "tagline" }
  | { kind: "module"; moduleId: string; field: "title" | "content" }
  | {
      kind: "entry";
      moduleId: string;
      entryId: string;
      field: "school" | "title" | "role" | "detail" | "summary" | "category" | "skills_text";
    }
  | { kind: "bullet"; moduleId: string; entryId: string; bulletId: string };

interface InlineEditableProps {
  value: string;
  target: InlineEditTarget;
  multiline?: boolean;
  enabled: boolean;
  onCommit?: (target: InlineEditTarget, value: string) => void;
  children: React.ReactNode;
}

const InlineEditable: React.FC<InlineEditableProps> = ({
  value,
  target,
  multiline = false,
  enabled,
  onCommit,
  children,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  if (!enabled || !onCommit) {
    return <>{children}</>;
  }

  const commit = () => {
    setEditing(false);
    if (draft !== value) {
      onCommit(target, draft);
    }
  };

  if (editing) {
    if (multiline) {
      return (
        <textarea
          className="rc-inline-edit-textarea rc-no-print"
          value={draft}
          rows={Math.max(2, Math.min(6, Math.ceil(draft.length / 44)))}
          autoFocus
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setDraft(value);
              setEditing(false);
            } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
        />
      );
    }
    return (
      <input
        type="text"
        className="rc-inline-edit-input rc-no-print"
        value={draft}
        autoFocus
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setDraft(value);
            setEditing(false);
          } else if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
      />
    );
  }

  return (
    <span
      className="rc-inline-editable"
      data-inline-editable="true"
      title="双击直接修改文字"
      onDoubleClick={(e) => {
        e.stopPropagation();
        setDraft(value);
        setEditing(true);
      }}
    >
      {children}
    </span>
  );
};

interface ResumeRendererProps {
  doc: ResumeDocument;
  style?: StyleConfig;
  templates?: TemplateMeta[];
  selectedModuleId?: string | null;
  selectedEntryId?: string | null;
  onSelectModule?: (moduleId: string, entryId?: string | null) => void;
  pageRef?: React.RefObject<HTMLDivElement | null>;
  minPages?: number;
  embedded?: boolean;
  canvasZoom?: number;
  onResizePhotoScale?: (scale: number) => void;
  onResizeInlineImage?: (src: string, widthPx: number | null) => void;
  onReorderMeta?: (fromKey: string, toKey: string) => void;
  onResizeMetaWidth?: (key: string, widthPx: number | null) => void;
  onInlineEdit?: (target: InlineEditTarget, value: string) => void;
  breakSpacers?: Record<string, number>;
}

export const ResumeRenderer: React.FC<ResumeRendererProps> = ({
  doc,
  style,
  templates,
  selectedModuleId,
  selectedEntryId,
  onSelectModule,
  pageRef,
  minPages = 1,
  embedded = false,
  canvasZoom = 1,
  onResizePhotoScale,
  onResizeInlineImage,
  onReorderMeta,
  onResizeMetaWidth,
  onInlineEdit,
  breakSpacers,
}) => {
  const inlineEnabled = Boolean(onInlineEdit);
  const [draggingMetaKey, setDraggingMetaKey] = useState<string | null>(null);
  const [dragOverMetaKey, setDragOverMetaKey] = useState<string | null>(null);
  const [resizingMeta, setResizingMeta] = useState<{ key: string; width: number } | null>(null);

  useEffect(() => {
    ensureTemplateStylesInjected();
  }, []);

  const activeStyle = style || doc.style;
  const meta = getTemplateMeta(activeStyle.template_id, templates);
  const styleVars = buildStyleVars(activeStyle);
  const richOpts: RichRenderOptions = { canvasZoom, onResizeInlineImage };
  const orderedModules = [...doc.modules]
    .filter((m) => m.visible)
    .sort((a, b) => a.order - b.order);

  const photoUrl = doc.basics.photo_asset_id
    ? withAccessTokenUrl(`/api/v1/assets/${doc.basics.photo_asset_id}/file?variant=cropped`)
    : null;

  const photoShape = activeStyle.photo_shape || "rect";
  const photoScale = activeStyle.photo_scale ?? 1.0;

  const renderPhotoBox = () => {
    if (!activeStyle.show_photo || !meta.supports_photo) return null;
    return (
      <ResizablePhotoBox
        photoUrl={photoUrl}
        photoShape={photoShape}
        photoScale={photoScale}
        canvasZoom={canvasZoom}
        onSelect={() => onSelectModule?.("basics", null)}
        onResizeScale={onResizePhotoScale}
      />
    );
  };

  const renderBreakSpacer = (breakKey: string, label: string, asListItem = false) => {
    const heightPx = breakSpacers?.[breakKey] ?? 0;
    if (asListItem) {
      return (
        <li
          key={`bs_${breakKey}`}
          className="rc-page-break-spacer rc-no-print"
          data-break-spacer-for={breakKey}
          style={{ height: `${heightPx}px` }}
          aria-hidden="true"
        >
          <span className="rc-page-break-tag">{label}</span>
        </li>
      );
    }
    return (
      <div
        key={`bs_${breakKey}`}
        className="rc-page-break-spacer rc-no-print"
        data-break-spacer-for={breakKey}
        style={{ height: `${heightPx}px` }}
        aria-hidden="true"
      >
        <span className="rc-page-break-tag">{label}</span>
      </div>
    );
  };

  const renderEduItem = (modId: string, item: ResumeEntryItem) => (
    <React.Fragment key={item.id}>
      {item.page_break_before &&
        renderBreakSpacer(
          `entry:${item.id}`,
          `「${item.school || item.title || "此条目"}」已移至下一页 ↓`
        )}
      <div
        className={`rc-edu-item${item.page_break_before ? " rc-page-break-before" : ""} rc-clickable${
          selectedEntryId === item.id ? " rc-clickable-active" : ""
        }`}
        onClick={(e) => {
          e.stopPropagation();
          onSelectModule?.(modId, item.id);
        }}
      >
      <div className="rc-edu-row">
        <div>
          <InlineEditable
            value={item.school}
            target={{ kind: "entry", moduleId: modId, entryId: item.id, field: "school" }}
            enabled={inlineEnabled}
            onCommit={onInlineEdit}
          >
            <span className="rc-edu-school">{item.school}</span>
          </InlineEditable>
          {item.tags
            .filter((t) => t.trim())
            .map((t, i) => (
              <span key={i} className="rc-edu-tag">
                {t}
              </span>
            ))}
          {(item.major.trim() || item.degree.trim()) && (
            <span className="rc-edu-major">
              {[item.major.trim(), item.degree.trim()].filter(Boolean).join(" · ")}
            </span>
          )}
        </div>
        {item.date_range && <span className="rc-date">{item.date_range}</span>}
      </div>
      {item.detail.trim() && (
        <div
          className={`rc-edu-detail${
            item.text_align && item.text_align !== "left" ? ` rc-align-${item.text_align}` : ""
          }`}
        >
          <InlineEditable
            value={item.detail}
            target={{ kind: "entry", moduleId: modId, entryId: item.id, field: "detail" }}
            multiline
            enabled={inlineEnabled}
            onCommit={onInlineEdit}
          >
            {renderInlineNodes(item.detail, richOpts)}
          </InlineEditable>
        </div>
      )}
      </div>
    </React.Fragment>
  );

  const renderEntryItem = (modId: string, item: ResumeEntryItem) => {
    const safeUrl = sanitizeUrl(item.link_url || item.link_display);
    const alignCls =
      item.text_align && item.text_align !== "left" ? ` rc-align-${item.text_align}` : "";
    const listMod =
      item.bullets_style === "decimal"
        ? " rc-bullets-decimal"
        : item.bullets_style === "none"
        ? " rc-bullets-none"
        : "";
    return (
      <React.Fragment key={item.id}>
        {item.page_break_before &&
          renderBreakSpacer(
            `entry:${item.id}`,
            `「${item.title || "此条目"}」已移至下一页 ↓`
          )}
        <div
          className={`rc-entry${item.page_break_before ? " rc-page-break-before" : ""} rc-clickable${
            selectedEntryId === item.id ? " rc-clickable-active" : ""
          }`}
          onClick={(e) => {
            e.stopPropagation();
            onSelectModule?.(modId, item.id);
          }}
        >
        <div className="rc-entry-bar">
          <div className="rc-entry-bar-left">
            <InlineEditable
              value={item.title}
              target={{ kind: "entry", moduleId: modId, entryId: item.id, field: "title" }}
              enabled={inlineEnabled}
              onCommit={onInlineEdit}
            >
              <span className="rc-entry-title">{item.title}</span>
            </InlineEditable>
            {item.role.trim() && (
              <InlineEditable
                value={item.role}
                target={{ kind: "entry", moduleId: modId, entryId: item.id, field: "role" }}
                enabled={inlineEnabled}
                onCommit={onInlineEdit}
              >
                <span className="rc-entry-role">{item.role}</span>
              </InlineEditable>
            )}
            {item.link_display.trim() &&
              (safeUrl ? (
                <a
                  className="rc-entry-link"
                  href={safeUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                >
                  {item.link_display}
                </a>
              ) : (
                <span className="rc-entry-link">{item.link_display}</span>
              ))}
          </div>
          {item.date_range && <span className="rc-date">{item.date_range}</span>}
        </div>
        {item.tech_tags && item.tech_tags.filter((t) => t.trim()).length > 0 && (
          <div className="rc-tech-tags">
            {item.tech_tags
              .filter((t) => t.trim())
              .map((tag, i) => (
                <span key={i} className="rc-tech-tag">
                  {tag.trim()}
                </span>
              ))}
          </div>
        )}
        {item.summary.trim() && (
          <div className={`rc-entry-summary${alignCls}`}>
            <InlineEditable
              value={item.summary}
              target={{ kind: "entry", moduleId: modId, entryId: item.id, field: "summary" }}
              multiline
              enabled={inlineEnabled}
              onCommit={onInlineEdit}
            >
              {renderInlineNodes(item.summary, richOpts)}
            </InlineEditable>
          </div>
        )}
        {item.bullets.some((b) => b.text.trim()) && (() => {
          const visibleBullets = item.bullets.filter((b) => b.text.trim());
          const resolved = resolveBulletMarkers(
            visibleBullets,
            activeStyle.bullet_level_markers,
            item.bullets_style
          );
          return (
            <ul className={`rc-bullets${listMod}${alignCls}`}>
              {visibleBullets.map((b, bi) => {
                const indentLvl = b.indent === 2 ? 2 : b.indent === 1 ? 1 : 0;
                const indentCls =
                  indentLvl === 2 ? "rc-bullet-l2" : indentLvl === 1 ? "rc-bullet-l1" : undefined;
                const rm = resolved[bi];
                return (
                  <li
                    key={b.id}
                    className={indentCls}
                    data-indent={indentLvl}
                    data-marker={rm.text !== null ? rm.text : undefined}
                    data-marker-wide={rm.wide ? "true" : undefined}
                  >
                    <InlineEditable
                      value={b.text}
                      target={{ kind: "bullet", moduleId: modId, entryId: item.id, bulletId: b.id }}
                      multiline
                      enabled={inlineEnabled}
                      onCommit={onInlineEdit}
                    >
                      {renderInlineNodes(b.text, richOpts)}
                    </InlineEditable>
                  </li>
                );
              })}
            </ul>
          );
        })()}
        </div>
      </React.Fragment>
    );
  };

  const renderModule = (mod: ResumeModule) => {
    const isActive = selectedModuleId === mod.id && !selectedEntryId;
    const visibleItems = mod.items.filter((it) => !it.hidden);
    const allowBreak =
      mod.type === "experience" ||
      mod.type === "work" ||
      mod.type === "projects" ||
      mod.type === "campus" ||
      visibleItems.some((it) => it.page_break_before);
    const modAlignCls =
      mod.text_align && mod.text_align !== "left" ? ` rc-align-${mod.text_align}` : "";
    let body: React.ReactNode = null;

    if (mod.type === "summary" || mod.type === "hobbies") {
      if (mod.content.trim()) {
        body = (
          <p className={`rc-summary${modAlignCls}`}>
            <InlineEditable
              value={mod.content}
              target={{ kind: "module", moduleId: mod.id, field: "content" }}
              multiline
              enabled={inlineEnabled}
              onCommit={onInlineEdit}
            >
              {renderInlineNodes(mod.content, richOpts)}
            </InlineEditable>
          </p>
        );
      }
    } else if (mod.type === "job_intent" || mod.type === "exam_info") {
      const kvItems = visibleItems.filter((it) => it.title.trim() || it.detail.trim());
      if (kvItems.length > 0 || mod.content.trim()) {
        body = (
          <>
            {kvItems.length > 0 && (
              <div className="rc-kv-grid">
                {kvItems.map((it) => (
                  <div key={it.id} className="rc-kv-item">
                    <span className="rc-kv-label">{it.title}：</span>
                    <span className="rc-kv-value">{renderInlineNodes(it.detail, richOpts)}</span>
                  </div>
                ))}
              </div>
            )}
            {mod.content.trim() && (
              <p className={`rc-summary${modAlignCls}`}>
                {renderInlineNodes(mod.content, richOpts)}
              </p>
            )}
          </>
        );
      }
    } else if (mod.type === "education") {
      if (visibleItems.length > 0) body = visibleItems.map((it) => renderEduItem(mod.id, it));
    } else if (mod.type === "skills") {
      if (visibleItems.length > 0) {
        if (mod.display_mode === "pills") {
          body = (
            <div className="rc-skill-pills-wrap" data-display-mode="pills">
              {visibleItems.map((it) => {
                const tokens = splitSkillTokens(it.skills_text);
                return (
                  <React.Fragment key={it.id}>
                    {it.page_break_before &&
                      renderBreakSpacer(
                        `entry:${it.id}`,
                        `「${it.category || "此技能"}」已移至下一页 ↓`
                      )}
                    <div
                      className={`rc-skill-pill-row${
                        it.page_break_before ? " rc-page-break-before" : ""
                      }`}
                    >
                      {it.category.trim() && (
                        <span className="rc-skill-pill-cat">{it.category}：</span>
                      )}
                      <div className="rc-skill-pills">
                        {(tokens.length > 0 ? tokens : [it.skills_text]).map((tk, i) => (
                          <span key={i} className="rc-skill-pill">
                            {tk}
                          </span>
                        ))}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          );
        } else {
          body = (
            <ul
              className={`rc-skill-list${mod.display_mode === "grid2" ? " rc-skill-grid2" : ""}`}
              data-display-mode={mod.display_mode || "default"}
            >
              {visibleItems.map((it) => (
                <React.Fragment key={it.id}>
                  {it.page_break_before &&
                    renderBreakSpacer(
                      `entry:${it.id}`,
                      `「${it.category || "此技能"}」已移至下一页 ↓`,
                      true
                    )}
                  <li className={it.page_break_before ? "rc-page-break-before" : undefined}>
                    {it.category.trim() && (
                      <InlineEditable
                        value={it.category}
                        target={{ kind: "entry", moduleId: mod.id, entryId: it.id, field: "category" }}
                        enabled={inlineEnabled}
                        onCommit={onInlineEdit}
                      >
                        <strong>{it.category}：</strong>
                      </InlineEditable>
                    )}
                    <InlineEditable
                      value={it.skills_text}
                      target={{ kind: "entry", moduleId: mod.id, entryId: it.id, field: "skills_text" }}
                      multiline
                      enabled={inlineEnabled}
                      onCommit={onInlineEdit}
                    >
                      {renderInlineNodes(it.skills_text, richOpts)}
                    </InlineEditable>
                  </li>
                </React.Fragment>
              ))}
            </ul>
          );
        }
      }
    } else if (
      mod.type === "experience" ||
      mod.type === "work" ||
      mod.type === "projects" ||
      mod.type === "campus"
    ) {
      if (visibleItems.length > 0) body = visibleItems.map((it) => renderEntryItem(mod.id, it));
    } else if (mod.type === "awards" || mod.type === "certifications") {
      if (visibleItems.length > 0) {
        body = (
          <ul
            className={`rc-compact-list${mod.display_mode === "grid2" ? " rc-compact-grid2" : ""}`}
            data-display-mode={mod.display_mode || "default"}
          >
            {visibleItems.map((it) => (
              <React.Fragment key={it.id}>
                {it.page_break_before &&
                  renderBreakSpacer(
                    `entry:${it.id}`,
                    `「${it.title || "此荣誉"}」已移至下一页 ↓`,
                    true
                  )}
                <li className={it.page_break_before ? "rc-page-break-before" : undefined}>
                  <span>
                    {it.title.trim() && (
                      <InlineEditable
                        value={it.title}
                        target={{ kind: "entry", moduleId: mod.id, entryId: it.id, field: "title" }}
                        enabled={inlineEnabled}
                        onCommit={onInlineEdit}
                      >
                        <strong>{it.title}</strong>
                      </InlineEditable>
                    )}
                    {it.detail.trim() && (
                      <>
                        {" · "}
                        <InlineEditable
                          value={it.detail}
                          target={{ kind: "entry", moduleId: mod.id, entryId: it.id, field: "detail" }}
                          enabled={inlineEnabled}
                          onCommit={onInlineEdit}
                        >
                          {renderInlineNodes(it.detail, richOpts)}
                        </InlineEditable>
                      </>
                    )}
                  </span>
                  {it.date_range && <span className="rc-date">{it.date_range}</span>}
                </li>
              </React.Fragment>
            ))}
          </ul>
        );
      }
    } else {
      if (mod.content.trim() || visibleItems.length > 0) {
        body = (
          <>
            {mod.content.trim() && (
              <p className={`rc-summary${modAlignCls}`}>
                {renderInlineNodes(mod.content, richOpts)}
              </p>
            )}
            {visibleItems.map((it) => renderEntryItem(mod.id, it))}
          </>
        );
      }
    }

    if (!body) return null;

    return (
      <div key={mod.id} className="rc-break-group">
        {mod.page_break_before &&
          renderBreakSpacer(
            `mod:${mod.id}`,
            `「${mod.title}」模块已移至下一页 ↓`
          )}
        <section
          className={`rc-section${allowBreak ? " rc-allow-break" : ""}${
            mod.page_break_before ? " rc-page-break-before" : ""
          } rc-clickable${isActive ? " rc-clickable-active" : ""}`}
          onClick={() => onSelectModule?.(mod.id, null)}
        >
          <h2 className="rc-sec-title">
            <InlineEditable
              value={mod.title}
              target={{ kind: "module", moduleId: mod.id, field: "title" }}
              enabled={inlineEnabled}
              onCommit={onInlineEdit}
            >
              <span>{mod.title}</span>
            </InlineEditable>
          </h2>
          <div className="rc-sec-body">{body}</div>
        </section>
      </div>
    );
  };

  const b = doc.basics;
  const metaItems = buildOrderedBasicsMeta(b);
  const photoBoxNode = renderPhotoBox();
  const fontFamily = activeStyle.font_family || "sans";
  const headerStyle = activeStyle.header_style || "template";
  const headerLayout = activeStyle.header_layout || "grid3";
  const headerAlign = activeStyle.header_align || "auto";
  const photoPosition = activeStyle.photo_position || "right";

  const renderMetaContent = (item: BasicsMetaItem) => (
    <>
      {item.label ? <span className="rc-meta-cell-label">{item.label}：</span> : null}
      {item.url ? (
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
        >
          {item.display}
        </a>
      ) : (
        item.display
      )}
    </>
  );

  const handleMetaResizePointerDown = (
    key: string,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!onResizeMetaWidth) return;
    e.preventDefault();
    e.stopPropagation();

    const cellEl = e.currentTarget.closest(".rc-meta-cell") as HTMLElement | null;
    const zoom = canvasZoom > 0 ? canvasZoom : 1;
    const savedW = b.meta_widths?.[key];
    const measuredW = cellEl ? cellEl.getBoundingClientRect().width / zoom : 160;
    const startW =
      typeof savedW === "number" && savedW >= META_WIDTH_MIN
        ? savedW
        : Math.round(measuredW);
    const startX = e.clientX;
    let latest = Math.max(META_WIDTH_MIN, Math.min(META_WIDTH_MAX, Math.round(startW)));
    setResizingMeta({ key, width: latest });

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      latest = Math.max(
        META_WIDTH_MIN,
        Math.min(META_WIDTH_MAX, Math.round(startW + dx))
      );
      setResizingMeta({ key, width: latest });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setResizingMeta(null);
      onResizeMetaWidth(key, latest);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const renderMetaResizeHandle = (key: string) => {
    if (!onResizeMetaWidth) return null;
    return (
      <>
        <div
          className="rc-meta-resize-handle rc-no-print"
          data-resize-role="meta-width"
          data-meta-resize={key}
          draggable={false}
          title="左右拖拽调整宽度（高度固定，双击恢复自动宽度）"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDragStart={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onPointerDown={(e) => handleMetaResizePointerDown(key, e)}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onResizeMetaWidth(key, null);
          }}
        />
        {resizingMeta?.key === key && (
          <span className="rc-meta-width-badge rc-no-print">
            {resizingMeta.width}px
          </span>
        )}
      </>
    );
  };

  const buildDragProps = (key: string) => {
    if (!onReorderMeta) return {};
    return {
      draggable: !resizingMeta,
      "data-meta-key": key,
      title: "按住拖拽与其他信息项互换位置",
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
      onDragStart: (e: React.DragEvent) => {
        if (resizingMeta) {
          e.preventDefault();
          return;
        }
        e.stopPropagation();
        setDraggingMetaKey(key);
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", key);
      },
      onDragOver: (e: React.DragEvent) => {
        if (!draggingMetaKey && !e.dataTransfer.types.includes("text/plain")) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        if (dragOverMetaKey !== key) setDragOverMetaKey(key);
      },
      onDragLeave: () => {
        if (dragOverMetaKey === key) setDragOverMetaKey(null);
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const fromKey = draggingMetaKey || e.dataTransfer.getData("text/plain");
        setDraggingMetaKey(null);
        setDragOverMetaKey(null);
        if (fromKey && fromKey !== key) {
          onReorderMeta(fromKey, key);
        }
      },
      onDragEnd: () => {
        setDraggingMetaKey(null);
        setDragOverMetaKey(null);
      },
    };
  };

  const effectiveLayout = resolveEffectiveLayout(activeStyle, meta);

  const renderSingleHeaderNode = () => (
    <header
      className={`rc-header rc-clickable${photoBoxNode ? " rc-has-photo" : ""}${
        selectedModuleId === "basics" ? " rc-clickable-active" : ""
      }`}
      onClick={() => onSelectModule?.("basics", null)}
    >
      <div className="rc-header-main">
        <div className="rc-name-row">
          <InlineEditable
            value={b.name}
            target={{ kind: "basics", field: "name" }}
            enabled={inlineEnabled}
            onCommit={onInlineEdit}
          >
            <h1 className="rc-name">{b.name}</h1>
          </InlineEditable>
          {b.target_role && (
            <InlineEditable
              value={b.target_role}
              target={{ kind: "basics", field: "target_role" }}
              enabled={inlineEnabled}
              onCommit={onInlineEdit}
            >
              <span className="rc-role-badge">{b.target_role}</span>
            </InlineEditable>
          )}
        </div>
        {b.tagline && (
          <InlineEditable
            value={b.tagline}
            target={{ kind: "basics", field: "tagline" }}
            enabled={inlineEnabled}
            onCommit={onInlineEdit}
          >
            <div className="rc-tagline">{b.tagline}</div>
          </InlineEditable>
        )}
        <div className="rc-meta-lines">
          {metaItems.length > 0 && (() => {
            const effectiveHeaderLayout = resizingMeta ? "custom" : headerLayout;
            const getCellCustomStyle = (key: string): React.CSSProperties | undefined => {
              if (effectiveHeaderLayout !== "custom") return undefined;
              const w = resizingMeta?.key === key ? resizingMeta.width : b.meta_widths?.[key];
              if (typeof w === "number" && w >= META_WIDTH_MIN) {
                return {
                  width: `${Math.min(META_WIDTH_MAX, Math.round(w))}px`,
                  maxWidth: "100%",
                  flexShrink: 0,
                };
              }
              return undefined;
            };
            const cellClassName = (key: string) =>
              `rc-meta-cell${onReorderMeta ? " rc-meta-cell-draggable" : ""}${
                onResizeMetaWidth ? " rc-meta-cell-resizable" : ""
              }${dragOverMetaKey === key ? " rc-meta-cell-dragover" : ""}${
                draggingMetaKey === key ? " rc-meta-cell-dragging" : ""
              }${resizingMeta?.key === key ? " rc-meta-cell-resizing" : ""}`;

            if (effectiveHeaderLayout === "inline") {
              return (
                <div className="rc-meta-row">
                  {metaItems.map((item) => (
                    <span
                      key={item.key}
                      data-meta-key={item.key}
                      className={cellClassName(item.key)}
                      {...buildDragProps(item.key)}
                    >
                      {renderMetaContent(item)}
                      {renderMetaResizeHandle(item.key)}
                    </span>
                  ))}
                </div>
              );
            }
            if (effectiveHeaderLayout === "custom") {
              return (
                <div className="rc-meta-custom">
                  {metaItems.map((item) => (
                    <div
                      key={item.key}
                      data-meta-key={item.key}
                      className={cellClassName(item.key)}
                      style={getCellCustomStyle(item.key)}
                      {...buildDragProps(item.key)}
                    >
                      {renderMetaContent(item)}
                      {renderMetaResizeHandle(item.key)}
                    </div>
                  ))}
                </div>
              );
            }
            return (
              <div
                className={`rc-meta-grid ${
                  effectiveHeaderLayout === "grid2" ? "rc-meta-grid-2" : "rc-meta-grid-3"
                }`}
              >
                {metaItems.map((item) => (
                  <div
                    key={item.key}
                    data-meta-key={item.key}
                    className={cellClassName(item.key)}
                    {...buildDragProps(item.key)}
                  >
                    {renderMetaContent(item)}
                    {renderMetaResizeHandle(item.key)}
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      </div>
      {photoBoxNode}
    </header>
  );

  return (
    <div
      className="repocv-doc"
      data-template={meta.id}
      data-layout={effectiveLayout}
      data-font={fontFamily}
      data-header-style={headerStyle}
      data-photo-shape={photoShape}
      data-header-layout={headerLayout}
      data-header-align={headerAlign}
      data-photo-position={photoPosition}
      style={styleVars}
    >
      <div
        className={`rc-page${embedded ? "" : " rc-paper-shadow"}`}
        ref={pageRef}
        style={{ minHeight: `${Math.max(1, minPages) * 297}mm` }}
      >
        {effectiveLayout === "sidebar" ? (
          <>
            <aside className="rc-sidebar">
              {photoBoxNode && <div className="rc-side-photo-wrap">{photoBoxNode}</div>}
              <div>
                <h1 className="rc-name">{b.name}</h1>
                {b.target_role && <span className="rc-role-badge">{b.target_role}</span>}
              </div>
              <div>
                <div className="rc-side-block-title">联系方式</div>
                <div className="rc-side-meta">
                  {metaItems.map((item) => (
                    <div
                      key={item.key}
                      className={
                        onReorderMeta
                          ? `rc-meta-cell rc-meta-cell-draggable${
                              dragOverMetaKey === item.key ? " rc-meta-cell-dragover" : ""
                            }${draggingMetaKey === item.key ? " rc-meta-cell-dragging" : ""}`
                          : "rc-meta-cell"
                      }
                      {...buildDragProps(item.key)}
                    >
                      {renderMetaContent(item)}
                    </div>
                  ))}
                </div>
              </div>
              {orderedModules.filter((m) => isLeftColumnModule(m)).map((m) => renderModule(m))}
            </aside>
            <main className="rc-main">
              {orderedModules.filter((m) => !isLeftColumnModule(m)).map((m) => renderModule(m))}
            </main>
          </>
        ) : effectiveLayout === "banner_two_col" ? (
          <>
            {renderSingleHeaderNode()}
            <div className="rc-banner-grid">
              <aside className="rc-banner-left">
                {orderedModules.filter((m) => isLeftColumnModule(m)).map((m) => renderModule(m))}
              </aside>
              <main className="rc-banner-right">
                {orderedModules.filter((m) => !isLeftColumnModule(m)).map((m) => renderModule(m))}
              </main>
            </div>
          </>
        ) : (
          <>
            {renderSingleHeaderNode()}
            <main className="rc-main">{orderedModules.map((m) => renderModule(m))}</main>
          </>
        )}
      </div>
    </div>
  );
};
