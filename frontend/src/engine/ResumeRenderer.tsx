import React, { useEffect, useState } from "react";
import type { ResumeDocument, ResumeEntryItem, ResumeModule, StyleConfig } from "../types/resume";
import { buildStyleVars, ensureTemplateStylesInjected, getTemplateMeta } from "./templateLoader";
import type { TemplateMeta } from "../types/template";

import { renderRichInline, sanitizeLinkUrl, type RichRenderOptions } from "./richText";
import { buildOrderedBasicsMeta, type BasicsMetaItem } from "./basicsMeta";

const SIDEBAR_MODULE_TYPES = new Set([
  "skills",
  "education",
  "awards",
  "certifications",
  "job_intent",
  "exam_info",
]);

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
  onInlineEdit?: (target: InlineEditTarget, value: string) => void;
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
  onInlineEdit,
}) => {
  const inlineEnabled = Boolean(onInlineEdit);
  const [draggingMetaKey, setDraggingMetaKey] = useState<string | null>(null);
  const [dragOverMetaKey, setDragOverMetaKey] = useState<string | null>(null);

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
    ? `/api/v1/assets/${doc.basics.photo_asset_id}/file?variant=cropped`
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

  const renderEduItem = (modId: string, item: ResumeEntryItem) => (
    <div
      key={item.id}
      className={`rc-edu-item rc-clickable${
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
      <div
        key={item.id}
        className={`rc-entry rc-clickable${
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
        {item.bullets.some((b) => b.text.trim()) && (
          <ul className={`rc-bullets${listMod}${alignCls}`}>
            {item.bullets
              .filter((b) => b.text.trim())
              .map((b) => (
                <li key={b.id}>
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
              ))}
          </ul>
        )}
      </div>
    );
  };

  const renderModule = (mod: ResumeModule) => {
    const allowBreak =
      mod.type === "experience" ||
      mod.type === "work" ||
      mod.type === "projects" ||
      mod.type === "campus";
    const isActive = selectedModuleId === mod.id && !selectedEntryId;
    const visibleItems = mod.items.filter((it) => !it.hidden);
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
        body = (
          <ul className="rc-skill-list">
            {visibleItems.map((it) => (
              <li key={it.id}>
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
            ))}
          </ul>
        );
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
          <ul className="rc-compact-list">
            {visibleItems.map((it) => (
              <li key={it.id}>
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
      <section
        key={mod.id}
        className={`rc-section${allowBreak ? " rc-allow-break" : ""} rc-clickable${
          isActive ? " rc-clickable-active" : ""
        }`}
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
        {body}
      </section>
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

  const buildDragProps = (key: string) => {
    if (!onReorderMeta) return {};
    return {
      draggable: true,
      "data-meta-key": key,
      title: "按住拖拽与其他信息项互换位置",
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
      onDragStart: (e: React.DragEvent) => {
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

  return (
    <div
      className="repocv-doc"
      data-template={meta.id}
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
        {meta.layout === "sidebar" ? (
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
              {orderedModules
                .filter((m) => SIDEBAR_MODULE_TYPES.has(m.type))
                .map((m) => renderModule(m))}
            </aside>
            <main className="rc-main">
              {orderedModules
                .filter((m) => !SIDEBAR_MODULE_TYPES.has(m.type))
                .map((m) => renderModule(m))}
            </main>
          </>
        ) : (
          <>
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
                  {metaItems.length > 0 &&
                    (headerLayout === "inline" ? (
                      <div className="rc-meta-row">
                        {metaItems.map((item) => (
                          <span
                            key={item.key}
                            className={`rc-meta-cell${
                              onReorderMeta ? " rc-meta-cell-draggable" : ""
                            }${dragOverMetaKey === item.key ? " rc-meta-cell-dragover" : ""}${
                              draggingMetaKey === item.key ? " rc-meta-cell-dragging" : ""
                            }`}
                            {...buildDragProps(item.key)}
                          >
                            {renderMetaContent(item)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div
                        className={`rc-meta-grid ${
                          headerLayout === "grid2" ? "rc-meta-grid-2" : "rc-meta-grid-3"
                        }`}
                      >
                        {metaItems.map((item) => (
                          <div
                            key={item.key}
                            className={`rc-meta-cell${
                              onReorderMeta ? " rc-meta-cell-draggable" : ""
                            }${dragOverMetaKey === item.key ? " rc-meta-cell-dragover" : ""}${
                              draggingMetaKey === item.key ? " rc-meta-cell-dragging" : ""
                            }`}
                            {...buildDragProps(item.key)}
                          >
                            {renderMetaContent(item)}
                          </div>
                        ))}
                      </div>
                    ))}
                </div>
              </div>
              {photoBoxNode}
            </header>
            <main className="rc-main">{orderedModules.map((m) => renderModule(m))}</main>
          </>
        )}
      </div>
    </div>
  );
};
