import type { ResumeDocument } from "../types/resume";

function maskPhone(raw: string): string {
  const s = (raw || "").trim();
  if (!s) return "";
  const digits = s.replace(/\D/g, "");
  if (digits.length >= 11) {
    return `${digits.slice(0, 3)}-****-${digits.slice(-4)}`;
  }
  if (digits.length >= 6) {
    return `${digits.slice(0, 2)}****${digits.slice(-2)}`;
  }
  return "****";
}

function maskEmail(raw: string): string {
  const s = (raw || "").trim();
  if (!s) return "";
  const at = s.indexOf("@");
  if (at <= 0) return "***@***";
  return `${s[0]}***${s.slice(at)}`;
}

function maskName(raw: string): string {
  const s = (raw || "").trim();
  if (!s) return "";
  return `${s[0]}某`;
}

const ORG_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * 纯视图层隐私脱敏生成器（绝不修改原 ResumeDocument）。
 * - 默认脱敏手机号、邮箱、自定义信息项及外链地址；
 * - maskIdentity = true 时额外隐去姓名、学校、公司名及证件照。
 */
export function maskResumeDocument(
  source: ResumeDocument,
  maskIdentity = false
): ResumeDocument {
  const doc = JSON.parse(JSON.stringify(source)) as ResumeDocument;

  doc.basics.phone = maskPhone(doc.basics.phone);
  doc.basics.email = maskEmail(doc.basics.email);
  doc.basics.links = (doc.basics.links || []).map((lk) => ({
    ...lk,
    display: lk.display ? "***" : "",
    url: "",
  }));
  doc.basics.extra_fields = (doc.basics.extra_fields || []).map((ef) => ({
    ...ef,
    display: ef.display ? "***" : "",
    url: "",
  }));

  if (maskIdentity) {
    doc.basics.name = maskName(doc.basics.name);
    doc.basics.photo_asset_id = null;

    let schoolIdx = 0;
    let companyIdx = 0;
    for (const mod of doc.modules) {
      if (mod.type === "education") {
        for (const item of mod.items) {
          if (item.school.trim()) {
            item.school =
              schoolIdx === 0 ? "某知名高校" : `某高校 ${ORG_LETTERS[schoolIdx % ORG_LETTERS.length]}`;
            schoolIdx += 1;
          }
        }
      } else if (mod.type === "experience" || mod.type === "work") {
        for (const item of mod.items) {
          if (item.title.trim()) {
            item.title = `某科技公司 ${ORG_LETTERS[companyIdx % ORG_LETTERS.length]}`;
            companyIdx += 1;
          }
        }
      }
    }
  }

  return doc;
}
