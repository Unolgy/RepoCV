import React, { useEffect } from "react";
import type { ResumeDocument, ResumeEntryItem, ResumeModule, StyleConfig } from "../types/resume";
import { buildStyleVars, ensureTemplateStylesInjected, getTemplateMeta } from "./templateLoader";
import type { TemplateMeta } from "../types/template";

import { renderRichInline, sanitizeLinkUrl } from "./richText";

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
export function renderInlineNodes(text: string): React.ReactNode[] {
  return renderRichInline(text);
}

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
}) => {
  useEffect(() => {
    ensureTemplateStylesInjected();
  }, []);

  const activeStyle = style || doc.style;
  const meta = getTemplateMeta(activeStyle.template_id, templates);
  const styleVars = buildStyleVars(activeStyle);
  const orderedModules = [...doc.modules]
    .filter((m) => m.visible)
    .sort((a, b) => a.order - b.order);

  const photoUrl = doc.basics.photo_asset_id
    ? `/api/v1/assets/${doc.basics.photo_asset_id}/file?variant=cropped`
    : null;

  const renderPhotoBox = () => {
    if (!activeStyle.show_photo || !meta.supports_photo) return null;
    if (photoUrl) {
      return (
        <div
          className="rc-photo-box rc-clickable"
          onClick={(e) => {
            e.stopPropagation();
            onSelectModule?.("basics", null);
          }}
        >
          <img src={photoUrl} alt="证件照" />
        </div>
      );
    }
    return (
      <div
        className="rc-photo-box rc-photo-empty rc-clickable"
        onClick={(e) => {
          e.stopPropagation();
          onSelectModule?.("basics", null);
        }}
      >
        个人照片
      </div>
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
          <span className="rc-edu-school">{item.school}</span>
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
          {renderInlineNodes(item.detail)}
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
            <span className="rc-entry-title">{item.title}</span>
            {item.role.trim() && <span className="rc-entry-role">{item.role}</span>}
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
          <div className={`rc-entry-summary${alignCls}`}>{renderInlineNodes(item.summary)}</div>
        )}
        {item.bullets.some((b) => b.text.trim()) && (
          <ul className={`rc-bullets${listMod}${alignCls}`}>
            {item.bullets
              .filter((b) => b.text.trim())
              .map((b) => (
                <li key={b.id}>{renderInlineNodes(b.text)}</li>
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
        body = <p className={`rc-summary${modAlignCls}`}>{renderInlineNodes(mod.content)}</p>;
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
                    <span className="rc-kv-value">{renderInlineNodes(it.detail)}</span>
                  </div>
                ))}
              </div>
            )}
            {mod.content.trim() && (
              <p className={`rc-summary${modAlignCls}`}>{renderInlineNodes(mod.content)}</p>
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
                {it.category.trim() && <strong>{it.category}：</strong>}
                {renderInlineNodes(it.skills_text)}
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
                  {it.title.trim() && <strong>{it.title}</strong>}
                  {it.detail.trim() && <> · {renderInlineNodes(it.detail)}</>}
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
              <p className={`rc-summary${modAlignCls}`}>{renderInlineNodes(mod.content)}</p>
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
          <span>{mod.title}</span>
        </h2>
        {body}
      </section>
    );
  };

  const b = doc.basics;
  const extraParts = (b.extra_fields || [])
    .filter((ef) => ef.display.trim())
    .map((ef) => (ef.label ? `${ef.label}：${ef.display}` : ef.display));
  const row1 = [
    b.gender || "",
    b.age || "",
    b.political_status || "",
    b.phone ? `电话：${b.phone}` : "",
    b.email ? `邮箱：${b.email}` : "",
    b.location,
    b.status_line,
    ...extraParts,
  ].filter(Boolean);

  const photoBoxNode = renderPhotoBox();
  const fontFamily = activeStyle.font_family || "sans";
  const headerStyle = activeStyle.header_style || "template";
  const photoShape = activeStyle.photo_shape || "rect";

  return (
    <div
      className="repocv-doc"
      data-template={meta.id}
      data-font={fontFamily}
      data-header-style={headerStyle}
      data-photo-shape={photoShape}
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
                  {[
                    b.gender || "",
                    b.age || "",
                    b.political_status || "",
                    b.location,
                    b.phone,
                    b.email,
                    b.status_line,
                    ...extraParts,
                  ]
                    .filter(Boolean)
                    .map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  {b.links.map((lk, i) => {
                    const url = sanitizeUrl(lk.url || lk.display);
                    return (
                      <div key={`lk_${i}`}>
                        {url ? (
                          <a href={url} target="_blank" rel="noreferrer">
                            {lk.display}
                          </a>
                        ) : (
                          lk.display
                        )}
                      </div>
                    );
                  })}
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
                  <h1 className="rc-name">{b.name}</h1>
                  {b.target_role && <span className="rc-role-badge">{b.target_role}</span>}
                </div>
                {b.tagline && <div className="rc-tagline">{b.tagline}</div>}
                <div className="rc-meta-lines">
                  {row1.length > 0 && (
                    <div className="rc-meta-row">
                      {row1.map((part, i) => (
                        <span key={i}>{part}</span>
                      ))}
                    </div>
                  )}
                  {b.links.length > 0 && (
                    <div className="rc-meta-row">
                      {b.links.map((lk, i) => {
                        const url = sanitizeUrl(lk.url || lk.display);
                        return (
                          <span key={i}>
                            {lk.label ? `${lk.label}：` : ""}
                            {url ? (
                              <a
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {lk.display}
                              </a>
                            ) : (
                              lk.display
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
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
