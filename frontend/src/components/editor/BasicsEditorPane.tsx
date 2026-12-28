import React, { useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  ImagePlus,
  Plus,
  Trash2,
  UserRound,
} from "lucide-react";
import { withAccessTokenUrl } from "../../api/auth";
import { api } from "../../api/client";
import { buildOrderedBasicsMeta } from "../../engine/basicsMeta";
import type {
  HeaderAlign,
  HeaderLayout,
  PhotoPosition,
  PhotoShape,
  ResumeDocument,
  StyleConfig,
} from "../../types/resume";
import { FieldInput } from "./BulletEditorRow";

export interface BasicsEditorPaneProps {
  doc: ResumeDocument;
  expanded: boolean;
  onToggleExpand: () => void;
  updateDocument: (mutator: (draft: ResumeDocument) => void, pushHistory?: boolean) => void;
  updateStyle: (patch: Partial<StyleConfig>, pushHistory?: boolean) => void;
  reorderBasicsMeta: (fromKey: string, toKey: string) => void;
  resetBasicsMetaOrder: () => void;
  setBasicsMetaWidth: (key: string, widthPx: number | null) => void;
  resetBasicsMetaWidths: () => void;
  loadVault: () => Promise<void>;
}

export const BasicsEditorPane: React.FC<BasicsEditorPaneProps> = ({
  doc,
  expanded,
  onToggleExpand,
  updateDocument,
  updateStyle,
  reorderBasicsMeta,
  resetBasicsMetaOrder,
  setBasicsMetaWidth,
  resetBasicsMetaWidths,
  loadVault,
}) => {
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoErr, setPhotoErr] = useState("");
  const [dragMetaKey, setDragMetaKey] = useState<string | null>(null);
  const [dragOverMetaKey, setDragOverMetaKey] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const photoUrl = doc.basics.photo_asset_id
    ? withAccessTokenUrl(`/api/v1/assets/${doc.basics.photo_asset_id}/file?variant=cropped`)
    : "";

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoUploading(true);
    setPhotoErr("");
    try {
      const res = await api.uploadPhoto(file);
      updateDocument((d) => {
        d.basics.photo_asset_id = res.asset_id;
        d.style.show_photo = true;
      });
      await loadVault();
    } catch (err) {
      setPhotoErr(err instanceof Error ? err.message : "上传失败");
    } finally {
      setPhotoUploading(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  };

  return (
    <div
      className={`rounded-lg border bg-white transition ${
        expanded ? "border-[#0f6eb4]/65 ring-2 ring-[#0f6eb4]/15" : "border-slate-200"
      }`}
    >
      <button
        type="button"
        onClick={onToggleExpand}
        className="flex w-full items-center justify-between px-3 py-2.5 text-left"
      >
        <span className={`text-xs font-semibold ${expanded ? "text-[#0f6eb4]" : "text-slate-900"}`}>
          个人信息与照片
        </span>
        {expanded ? (
          <ChevronDown className="h-4 w-4 text-slate-400" />
        ) : (
          <ChevronRight className="h-4 w-4 text-slate-400" />
        )}
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-slate-100 p-3">
          {/* 个人照片上传与显示设置卡片 */}
          <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
            <div
              className={`flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden border border-slate-300 bg-white ${
                doc.style.photo_shape === "circle"
                  ? "h-14 w-14 rounded-full"
                  : doc.style.photo_shape === "rounded"
                  ? "rounded-md"
                  : "rounded-[2px]"
              } ${photoUrl ? "" : "border-dashed text-slate-400"}`}
            >
              {photoUrl ? (
                <img
                  data-testid="basics-photo-preview"
                  src={photoUrl}
                  alt="个人照片"
                  className="h-full w-full object-cover object-top"
                />
              ) : (
                <UserRound className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={photoUploading}
                  onClick={() => photoInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md bg-[#0f6eb4] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0d5e9b] disabled:opacity-50"
                >
                  <ImagePlus className="h-3 w-3" />
                  {photoUploading ? "处理中..." : photoUrl ? "更换照片" : "上传照片"}
                </button>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      updateDocument((d) => {
                        d.basics.photo_asset_id = null;
                        d.style.show_photo = false;
                      })
                    }
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-rose-50 hover:text-rose-600"
                  >
                    移除
                  </button>
                )}
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handlePhotoUpload}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-600">
                <label className="inline-flex cursor-pointer items-center gap-1">
                  <input
                    type="checkbox"
                    checked={doc.style.show_photo}
                    onChange={(e) => updateStyle({ show_photo: e.target.checked })}
                    className="h-3 w-3 rounded border-slate-300 text-[#0f6eb4]"
                  />
                  在简历中显示
                </label>
                <div className="flex items-center gap-1">
                  {(
                    [
                      ["rect", "直角"],
                      ["rounded", "圆角"],
                      ["circle", "圆形"],
                    ] as Array<[PhotoShape, string]>
                  ).map(([shape, label]) => (
                    <button
                      key={shape}
                      type="button"
                      onClick={() => updateStyle({ photo_shape: shape })}
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        (doc.style.photo_shape || "rect") === shape
                          ? "bg-slate-900 text-white"
                          : "bg-white text-slate-500 ring-1 ring-slate-200 hover:text-slate-800"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1 pt-0.5">
                <div className="flex items-center justify-between text-[10px] text-slate-600">
                  <span>照片大小</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-slate-700 tabular-nums">
                      {Math.round((doc.style.photo_scale ?? 1) * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => updateStyle({ photo_scale: 1.0 })}
                      className="rounded border border-slate-200 bg-white px-1 py-0.2 text-[9.5px] text-slate-500 hover:text-slate-800"
                    >
                      重置
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={doc.style.photo_scale ?? 1}
                  onChange={(e) =>
                    updateStyle({ photo_scale: parseFloat(e.target.value) }, false)
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-[#0f6eb4]"
                />
                <div className="text-[9.5px] text-slate-400">
                  也可在右侧画布拖拽照片右下角实时缩放
                </div>
              </div>
              {photoErr && <div className="text-[10px] text-rose-600">{photoErr}</div>}
            </div>
          </div>

          {/* 头部排布、对齐、照片方位与信息项顺序拖拽 */}
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-700">头部排布与位置</span>
              {(doc.basics.meta_order || []).length > 0 && (
                <button
                  type="button"
                  onClick={resetBasicsMetaOrder}
                  className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-slate-800"
                >
                  恢复默认顺序
                </button>
              )}
            </div>

            <div className="space-y-1.5 text-[10.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-slate-500">信息排布</span>
                <div className="flex flex-wrap justify-end gap-1">
                  {(
                    [
                      ["grid3", "3 列网格"],
                      ["grid2", "2 列网格"],
                      ["inline", "紧凑行排"],
                      ["custom", "自定义宽"],
                    ] as Array<[HeaderLayout, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      data-testid={`header-layout-${mode}`}
                      onClick={() => updateStyle({ header_layout: mode })}
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        (doc.style.header_layout || "grid3") === mode
                          ? "bg-[#0f6eb4] text-white"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-slate-500">对齐方式</span>
                <div className="flex gap-1">
                  {(
                    [
                      ["auto", "默认"],
                      ["left", "居左"],
                      ["center", "居中"],
                      ["right", "居右"],
                    ] as Array<[HeaderAlign, string]>
                  ).map(([align, label]) => (
                    <button
                      key={align}
                      type="button"
                      onClick={() => updateStyle({ header_align: align })}
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        (doc.style.header_align || "auto") === align
                          ? "bg-slate-900 text-white"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-slate-500">照片位置</span>
                <div className="flex gap-1">
                  {(
                    [
                      ["left", "居左"],
                      ["right", "居右"],
                    ] as Array<[PhotoPosition, string]>
                  ).map(([pos, label]) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => updateStyle({ photo_position: pos })}
                      className={`rounded px-2 py-0.5 text-[10px] ${
                        (doc.style.photo_position || "right") === pos
                          ? "bg-slate-900 text-white"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1 border-t border-slate-200/70 pt-2">
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>信息顺序（拖动调位）</span>
                <div className="flex items-center gap-1.5">
                  {Object.keys(doc.basics.meta_widths || {}).length > 0 && (
                    <button
                      type="button"
                      data-testid="reset-meta-widths"
                      onClick={resetBasicsMetaWidths}
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[9.5px] text-slate-500 hover:text-slate-800"
                    >
                      重置宽度
                    </button>
                  )}
                  <span className="text-[9.5px] text-slate-400">画布右边缘可拉宽</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {buildOrderedBasicsMeta(doc.basics).map((item) => {
                  const chipText = item.label || item.display.slice(0, 8);
                  const isOver = dragOverMetaKey === item.key;
                  const isDragging = dragMetaKey === item.key;
                  const customW = doc.basics.meta_widths?.[item.key];
                  const showWidthInput =
                    (doc.style.header_layout || "grid3") === "custom" ||
                    typeof customW === "number";
                  return (
                    <div
                      key={item.key}
                      draggable
                      data-meta-chip={item.key}
                      onDragStart={(e) => {
                        setDragMetaKey(item.key);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", item.key);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverMetaKey !== item.key) setDragOverMetaKey(item.key);
                      }}
                      onDragLeave={() => {
                        if (dragOverMetaKey === item.key) setDragOverMetaKey(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromKey = dragMetaKey || e.dataTransfer.getData("text/plain");
                        setDragMetaKey(null);
                        setDragOverMetaKey(null);
                        if (fromKey && fromKey !== item.key) {
                          reorderBasicsMeta(fromKey, item.key);
                        }
                      }}
                      onDragEnd={() => {
                        setDragMetaKey(null);
                        setDragOverMetaKey(null);
                      }}
                      title={`${item.label ? `${item.label}：` : ""}${item.display}`}
                      className={`flex cursor-grab items-center justify-between gap-1 rounded border bg-white px-1.5 py-1 text-[10.5px] transition active:cursor-grabbing ${
                        isOver
                          ? "border-[#0f6eb4] bg-sky-50 text-[#0f6eb4]"
                          : "border-slate-200 text-slate-700 hover:border-slate-300"
                      } ${isDragging ? "opacity-45" : ""}`}
                    >
                      <div className="flex min-w-0 items-center gap-1">
                        <GripVertical className="h-3 w-3 shrink-0 text-slate-400" />
                        <span className="truncate">{chipText}</span>
                      </div>
                      {showWidthInput && (
                        <div
                          className="flex shrink-0 items-center gap-0.5 text-[9.5px] text-slate-400"
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          <input
                            type="number"
                            min={60}
                            max={560}
                            step={10}
                            placeholder="自动"
                            value={typeof customW === "number" ? customW : ""}
                            onDragStart={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (!raw) {
                                setBasicsMetaWidth(item.key, null);
                              } else {
                                const num = Number(raw);
                                if (Number.isFinite(num) && num >= 60) {
                                  setBasicsMetaWidth(item.key, num);
                                }
                              }
                            }}
                            className="w-11 rounded border border-slate-200 bg-slate-50 px-1 py-0 text-right text-[9.5px] text-slate-700 tabular-nums focus:border-[#0f6eb4] focus:bg-white focus:outline-none"
                          />
                          <span>px</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <FieldInput
              label="姓名"
              value={doc.basics.name}
              onChange={(v) => updateDocument((d) => { d.basics.name = v; })}
            />
            <FieldInput
              label="求职意向"
              value={doc.basics.target_role}
              onChange={(v) => updateDocument((d) => { d.basics.target_role = v; })}
            />
            <FieldInput
              label="电话"
              value={doc.basics.phone}
              onChange={(v) => updateDocument((d) => { d.basics.phone = v; })}
            />
            <FieldInput
              label="邮箱"
              value={doc.basics.email}
              onChange={(v) => updateDocument((d) => { d.basics.email = v; })}
            />
            <FieldInput
              label="所在城市"
              value={doc.basics.location}
              onChange={(v) => updateDocument((d) => { d.basics.location = v; })}
            />
            <FieldInput
              label="状态补充"
              value={doc.basics.status_line}
              onChange={(v) => updateDocument((d) => { d.basics.status_line = v; })}
            />
            <FieldInput
              label="性别"
              value={doc.basics.gender || ""}
              onChange={(v) => updateDocument((d) => { d.basics.gender = v; })}
            />
            <FieldInput
              label="年龄 / 出生"
              value={doc.basics.age || ""}
              onChange={(v) => updateDocument((d) => { d.basics.age = v; })}
            />
            <FieldInput
              label="政治面貌"
              value={doc.basics.political_status || ""}
              onChange={(v) => updateDocument((d) => { d.basics.political_status = v; })}
            />
            <div className="col-span-2">
              <FieldInput
                label="个人标语（可选）"
                value={doc.basics.tagline || ""}
                onChange={(v) => updateDocument((d) => { d.basics.tagline = v; })}
              />
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-500">自定义信息项</span>
              <button
                type="button"
                onClick={() =>
                  updateDocument((d) => {
                    if (!d.basics.extra_fields) d.basics.extra_fields = [];
                    d.basics.extra_fields.push({ label: "微信", display: "", url: "" });
                  })
                }
                className="inline-flex items-center gap-0.5 text-[11px] text-[#0f6eb4] hover:underline"
              >
                <Plus className="h-3 w-3" />
                新增信息项
              </button>
            </div>
            {(doc.basics.extra_fields || []).map((ef, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  className="w-16 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                  value={ef.label}
                  placeholder="标签"
                  onChange={(e) =>
                    updateDocument((d) => {
                      if (d.basics.extra_fields) d.basics.extra_fields[idx].label = e.target.value;
                    })
                  }
                />
                <input
                  className="min-w-0 flex-1 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                  value={ef.display}
                  placeholder="内容（如微信号、籍贯、期望城市）"
                  onChange={(e) =>
                    updateDocument((d) => {
                      if (d.basics.extra_fields) d.basics.extra_fields[idx].display = e.target.value;
                    })
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    updateDocument((d) => {
                      d.basics.extra_fields?.splice(idx, 1);
                    })
                  }
                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-500">主页与仓库链接</span>
              <button
                type="button"
                onClick={() =>
                  updateDocument((d) => {
                    d.basics.links.push({ label: "GitHub", display: "", url: "" });
                  })
                }
                className="inline-flex items-center gap-0.5 text-[11px] text-[#0f6eb4] hover:underline"
              >
                <Plus className="h-3 w-3" />
                新增链接
              </button>
            </div>
            {doc.basics.links.map((lk, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  className="w-16 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                  value={lk.label}
                  placeholder="标签"
                  onChange={(e) =>
                    updateDocument((d) => { d.basics.links[idx].label = e.target.value; })
                  }
                />
                <input
                  className="min-w-0 flex-1 rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                  value={lk.display}
                  placeholder="github.com/..."
                  onChange={(e) =>
                    updateDocument((d) => {
                      d.basics.links[idx].display = e.target.value;
                      d.basics.links[idx].url = e.target.value.startsWith("http")
                        ? e.target.value
                        : `https://${e.target.value}`;
                    })
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    updateDocument((d) => { d.basics.links.splice(idx, 1); })
                  }
                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
