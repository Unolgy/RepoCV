import React, { useRef, useState } from "react";
import { Check, ImagePlus, RotateCcw } from "lucide-react";
import { api } from "../../api/client";
import { useResumeStore } from "../../store/useResumeStore";
import { useVaultStore } from "../../store/useVaultStore";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { getTemplateMeta, LOCAL_TEMPLATES } from "../../engine/templateLoader";

interface StylePopoverProps {
  onClose: () => void;
}

export const StylePopover: React.FC<StylePopoverProps> = ({ onClose }) => {
  const doc = useResumeStore((s) => s.document);
  const updateStyle = useResumeStore((s) => s.updateStyle);
  const updateDocument = useResumeStore((s) => s.updateDocument);
  const switchTemplate = useResumeStore((s) => s.switchTemplate);
  const templates = useWorkbenchStore((s) => s.templates);
  const loadVault = useVaultStore((s) => s.loadVault);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!doc) return null;
  const tplList = templates.length > 0 ? templates : LOCAL_TEMPLATES;
  const activeMeta = getTemplateMeta(doc.style.template_id, tplList);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError("");
    try {
      const res = await api.uploadPhoto(file);
      updateDocument((draft) => {
        draft.basics.photo_asset_id = res.asset_id;
        draft.style.show_photo = true;
      });
      await loadVault();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="w-[340px] rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">模板与版面样式</h3>
        <button
          type="button"
          onClick={() => updateStyle(activeMeta.default_style)}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          恢复默认
        </button>
      </div>

      {/* 5 套模板选择 */}
      <div className="mb-4">
        <div className="mb-1.5 text-xs font-medium text-slate-500">中文 A4 模板（一键切换不丢内容）</div>
        <div className="grid grid-cols-1 gap-1.5">
          {tplList.map((tpl) => {
            const active = tpl.id === doc.style.template_id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => switchTemplate(tpl.id, tpl.default_style)}
                className={`flex items-start justify-between rounded-lg border px-2.5 py-2 text-left transition ${
                  active
                    ? "border-[#0f6eb4] bg-sky-50/70"
                    : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: tpl.default_accent }}
                    />
                    <span className="text-xs font-semibold text-slate-900">{tpl.name}</span>
                    {tpl.ats_friendly && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.2 text-[10px] font-medium text-emerald-700">
                        ATS
                      </span>
                    )}
                    {tpl.supports_photo && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-600">
                        照片位
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">{tpl.tagline}</p>
                </div>
                {active && <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0f6eb4]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 主色 */}
      <div className="mb-3.5">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="font-medium text-slate-500">主强调色</span>
          <span className="font-mono text-[11px] text-slate-600">{doc.style.accent_color}</span>
        </div>
        <div className="flex items-center gap-2">
          {activeMeta.palette.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => updateStyle({ accent_color: color })}
              className={`h-6 w-6 rounded-full border-2 transition ${
                doc.style.accent_color.toLowerCase() === color.toLowerCase()
                  ? "scale-110 border-slate-900"
                  : "border-white ring-1 ring-slate-300"
              }`}
              style={{ backgroundColor: color }}
              title={color}
            />
          ))}
          <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50">
            自定义
            <input
              type="color"
              value={doc.style.accent_color}
              onChange={(e) => updateStyle({ accent_color: e.target.value }, false)}
              className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
            />
          </label>
        </div>
      </div>

      {/* 排版参数滑块 */}
      <div className="space-y-2.5 border-t border-slate-100 pt-3">
        <SliderRow
          label="正文字号（底线 8.2pt）"
          value={doc.style.font_size_pt}
          min={8.2}
          max={11.0}
          step={0.1}
          unit="pt"
          onChange={(v) => updateStyle({ font_size_pt: v }, false)}
        />
        <SliderRow
          label="行高"
          value={doc.style.line_height}
          min={1.2}
          max={1.7}
          step={0.02}
          unit=""
          onChange={(v) => updateStyle({ line_height: v }, false)}
        />
        <SliderRow
          label="上边距"
          value={doc.style.margin_top_mm}
          min={8.0}
          max={20.0}
          step={0.5}
          unit="mm"
          onChange={(v) => updateStyle({ margin_top_mm: v }, false)}
        />
        <SliderRow
          label="下边距"
          value={doc.style.margin_bottom_mm}
          min={8.0}
          max={20.0}
          step={0.5}
          unit="mm"
          onChange={(v) => updateStyle({ margin_bottom_mm: v }, false)}
        />
        <SliderRow
          label="左右边距"
          value={doc.style.margin_x_mm}
          min={9.5}
          max={22.0}
          step={0.5}
          unit="mm"
          onChange={(v) => updateStyle({ margin_x_mm: v }, false)}
        />
        <SliderRow
          label="模块间距"
          value={doc.style.section_gap_px}
          min={4}
          max={18}
          step={0.5}
          unit="px"
          onChange={(v) => updateStyle({ section_gap_px: v }, false)}
        />
      </div>

      {/* 1 寸证件照槽位 */}
      {activeMeta.supports_photo && (
        <div className="mt-3.5 border-t border-slate-100 pt-3">
          <div className="flex items-center justify-between">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={doc.style.show_photo}
                onChange={(e) => updateStyle({ show_photo: e.target.checked })}
                className="rounded border-slate-300 text-[#0f6eb4] focus:ring-[#0f6eb4]"
              />
              显示 1 寸证件照槽位
            </label>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              {uploading ? "裁剪中..." : "上传裁剪"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handlePhotoUpload}
            />
          </div>
          {uploadError && <p className="mt-1 text-[11px] text-rose-600">{uploadError}</p>}
        </div>
      )}

      <div className="mt-3 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
        >
          完成
        </button>
      </div>
    </div>
  );
};

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}) => (
  <div>
    <div className="mb-1 flex items-center justify-between text-[11px]">
      <span className="text-slate-600">{label}</span>
      <span className="font-mono text-slate-800">
        {Number.isInteger(step) ? value : value.toFixed(step < 0.1 ? 2 : 1)}
        {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-[#0f6eb4]"
    />
  </div>
);
