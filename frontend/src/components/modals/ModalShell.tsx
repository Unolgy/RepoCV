import React from "react";
import { X } from "lucide-react";

export const ModalShell: React.FC<{
  title: string;
  widthClass?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, widthClass = "max-w-xl", onClose, children }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
    onClick={onClose}
  >
    <div
      className={`w-full ${widthClass} rounded-2xl border border-slate-200 bg-white shadow-2xl`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[76vh] overflow-y-auto px-5 py-4 rc-scroll">{children}</div>
    </div>
  </div>
);
