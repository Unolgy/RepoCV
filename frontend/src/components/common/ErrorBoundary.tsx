import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorBoundaryProps {
  fallbackTitle?: string;
  onReset?: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "界面渲染出现意外错误",
    };
  }

  componentDidCatch(error: Error): void {
    // 保留控制台记录便于本地调试排查
    console.error("[RepoCV ErrorBoundary]", error);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: "" });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div
        role="alert"
        className="flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center"
      >
        <AlertTriangle className="h-6 w-6 text-rose-500" />
        <div className="space-y-1">
          <div className="text-sm font-semibold text-rose-900">
            {this.props.fallbackTitle || "页面模块渲染出错"}
          </div>
          <p className="max-w-md text-xs text-rose-700">{this.state.errorMessage}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            返回重试
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
          >
            刷新页面
          </button>
        </div>
      </div>
    );
  }
}
