import React, { useEffect } from "react";
import type { ResumeDocument, ResumeEntryItem, ResumeModule, StyleConfig } from "../types/resume";
import { buildStyleVars, ensureTemplateStylesInjected, getTemplateMeta } from "./templateLoader";
import type { TemplateMeta } from "../types/template";

const SIDEBAR_MODULE_TYPES = new Set(["skills", "education", "awards", "certifications"]);

export function sanitizeUrl(url: string): string {
  const clean = (url || "").trim();
  if (!clean) return "";
  if (/^(https?:\/\/|mailto:|tel:)/i.test(clean)) return clean;
  if (clean.includes(".") && !clean.includes(" ")) return `https://${clean}`;
  return "";
}

/** 安全渲染内联 **加粗** 与 【待确认】 提醒标，绝不使用 dangerouslySetInnerHTML。 */
export function renderInlineNodes(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const boldRegex = /\*\*([^*]+)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  const pushPlainWithUnconfirmed = (chunk: string) => {
    const markerRegex = /(【待确认】|\[待确认\])/g;
    let mLast = 0;
    let m: RegExpExecArray | null;
    while ((m = markerRegex.exec(chunk)) !== null) {
      if (m.index > mLast) parts.push(chunk.slice(mLast, m.index));
      parts.push(
        <span key={`uc_${keyIdx++}`} className="rc-unconfirmed">
          {m[0]}
        </span>
      );
      mLast = m.index + m[0].length;
    }
    if (mLast < chunk.length) parts.push(chunk.slice(mLast));
  };

  while ((match = boldRegex.exec(text || "")) !== null) {
    if (match.index > lastIndex) {
      pushPlainWithUnconfirmed(text.slice(lastIndex, match.index));
    }
    parts.push(<strong key={`b_${keyIdx++}`}>{renderUnconfirmedOnly(match[1], `bi_${keyIdx}`)}</strong>);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < (text || "").length) {
    pushPlainWithUnconfirmed(text.slice(lastIndex));
  }
  return parts;
}

function renderUnconfirmedOnly(chunk: string, prefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const markerRegex = /(【待确认】|\[待确认\])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = markerRegex.exec(chunk)) !== null) {
    if (m.index > last) out.push(chunk.slice(last, m.index));
    out.push(
      <span key={`${prefix}_${i++}`} className="rc-unconfirmed">
        {m[0]}
      </span>
    );
    last = m.index + m[0].length;
  }
  if (last < chunk.length) out.push(chunk.slice(last));
  return out;
}

interface ResumeRendererProps {
  doc: ResumeDocument;
  style?: StyleConfig;
  templates?: TemplateMeta[];
  selectedModuleId?: string | null;
  onSelectModule?: (moduleId: string, entryId?: string | null) => void;
  pageRef?: React.RefObject<HTMLDivElement | null>;
}

export const ResumeRenderer: React.FC<ResumeRendererProps> = ({
  doc,
  style,
  templates,
  selectedModuleId,
  onSelectModule,
  pageRef,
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
        <div className="rc-photo-box">
          <img src={photoUrl} alt="证件照" />
        </div>
      );
    }
    return <div className="rc-photo-box rc-photo-empty">1 寸证件照</div>;
  };

  const renderEduItem = (modId: string, item: ResumeEntryItem) => (
    <div
      key={item.id}
      className="rc-edu-item rc-clickable"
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
      {item.detail.trim() && <div className="rc-edu-detail">{renderInlineNodes(item.detail)}</div>}
    </div>
  );

  const renderEntryItem = (modId: string, item: ResumeEntryItem) => {
    const safeUrl = sanitizeUrl(item.link_url || item.link_display);
    return (
      <div
        key={item.id}
        className="rc-entry rc-clickable"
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
          <div className="rc-entry-summary">{renderInlineNodes(item.summary)}</div>
        )}
        {item.bullets.some((b) => b.text.trim()) && (
          <ul className="rc-bullets">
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
    const allowBreak = mod.type === "experience" || mod.type === "projects";
    const isActive = selectedModuleId === mod.id;
    let body: React.ReactNode = null;

    if (mod.type === "summary") {
      if (mod.content.trim()) body = <p className="rc-summary">{renderInlineNodes(mod.content)}</p>;
    } else if (mod.type === "education") {
      if (mod.items.length > 0) body = mod.items.map((it) => renderEduItem(mod.id, it));
    } else if (mod.type === "skills") {
      if (mod.items.length > 0) {
        body = (
          <ul className="rc-skill-list">
            {mod.items.map((it) => (
              <li key={it.id}>
                {it.category.trim() && <strong>{it.category}：</strong>}
                {renderInlineNodes(it.skills_text)}
              </li>
            ))}
          </ul>
        );
      }
    } else if (mod.type === "experience" || mod.type === "projects") {
      if (mod.items.length > 0) body = mod.items.map((it) => renderEntryItem(mod.id, it));
    } else if (mod.type === "awards" || mod.type === "certifications") {
      if (mod.items.length > 0) {
        body = (
          <ul className="rc-compact-list">
            {mod.items.map((it) => (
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
      body = (
        <>
          {mod.content.trim() && <p className="rc-summary">{renderInlineNodes(mod.content)}</p>}
          {mod.items.map((it) => renderEntryItem(mod.id, it))}
        </>
      );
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
  const row1 = [
    b.phone ? `电话：${b.phone}` : "",
    b.email ? `邮箱：${b.email}` : "",
    b.location,
    b.status_line,
  ].filter(Boolean);

  return (
    <div className="repocv-doc" data-template={meta.id} style={styleVars}>
      <div className="rc-page rc-paper-shadow" ref={pageRef}>
        {meta.layout === "sidebar" ? (
          <>
            <aside className="rc-sidebar">
              {renderPhotoBox() && <div className="rc-side-photo-wrap">{renderPhotoBox()}</div>}
              <div>
                <h1 className="rc-name">{b.name}</h1>
                {b.target_role && <span className="rc-role-badge">{b.target_role}</span>}
              </div>
              <div>
                <div className="rc-side-block-title">联系方式</div>
                <div className="rc-side-meta">
                  {[b.location, b.phone, b.email, b.status_line]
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
              className="rc-header rc-clickable"
              onClick={() => onSelectModule?.("basics", null)}
            >
              <div className="rc-header-main">
                <div className="rc-name-row">
                  <h1 className="rc-name">{b.name}</h1>
                  {b.target_role && <span className="rc-role-badge">{b.target_role}</span>}
                </div>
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
              {renderPhotoBox()}
            </header>
            <main className="rc-main">{orderedModules.map((m) => renderModule(m))}</main>
          </>
        )}
      </div>
    </div>
  );
};
