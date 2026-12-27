export const TIER_STYLES: Record<string, string> = {
  S: "bg-emerald-50 text-emerald-700 border-emerald-200",
  A: "bg-sky-50 text-[#0f6eb4] border-sky-200",
  B: "bg-slate-100 text-slate-600 border-slate-200",
  skip: "bg-rose-50 text-rose-600 border-rose-200",
};

export const RISK_LABELS: Record<string, { text: string; cls: string }> = {
  green: { text: "常规可发", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  yellow: { text: "建议确认", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  red: { text: "已暂停，等你回复", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

export const PERSONA_LABELS: Record<string, string> = {
  hr: "HR 招聘专员",
  tech_lead: "技术主管 / 架构师",
  headhunter: "猎头顾问",
};

export async function copyText(val: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(val);
      return;
    } catch {
      // fallback
    }
  }
  const ta = document.createElement("textarea");
  ta.value = val;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

export const listToText = (arr?: string[]) => (arr || []).join("、");

export const textToList = (s: string) =>
  s
    .split(/[、,，\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
