import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { App } from "../App";
import { ACCESS_TOKEN_KEY } from "../api/auth";
import { api } from "../api/client";
import { useResumeStore } from "../store/useResumeStore";
import { useVaultStore } from "../store/useVaultStore";
import type { ResumeDocument, ResumeVersion } from "../types/resume";

function makeDoc(name: string): ResumeDocument {
  return {
    schema_version: "1.0",
    basics: {
      name,
      target_role: "后端工程师",
      phone: "139-0000-0001",
      email: "dev@example.com",
      location: "杭州",
      status_line: "",
      links: [],
      photo_asset_id: null,
      fact_refs: [],
    },
    modules: [],
    style: {
      template_id: "classic-blue",
      accent_color: "#0f6eb4",
      font_size_pt: 9.4,
      line_height: 1.4,
      margin_top_mm: 11,
      margin_bottom_mm: 10,
      margin_x_mm: 13,
      section_gap_px: 8.5,
      entry_gap_px: 6.5,
      show_photo: false,
    },
  };
}

function makeVersion(id: string, title: string, doc: ResumeDocument): ResumeVersion {
  return {
    id,
    title,
    slug: id,
    target_role: "后端工程师",
    target_pages: 1,
    is_master: id === "res_a",
    parent_version_id: null,
    template_id: "classic-blue",
    style_config_json: structuredClone(doc.style),
    document_json: structuredClone(doc),
    unconfirmed_count: 0,
    anti_slop_score: 100,
    created_at: "2026-12-28T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
  };
}

describe("自动保存与未保存关闭保护", () => {
  const docA = makeDoc("张三");
  const docB = makeDoc("李四");
  const verA = makeVersion("res_a", "主简历", docA);
  const verB = makeVersion("res_b", "定向版", docB);

  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    if (!("ResizeObserver" in globalThis)) {
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        }
      );
    }
    useResumeStore.setState({
      versions: [
        {
          id: verA.id,
          title: verA.title,
          slug: verA.slug,
          target_role: verA.target_role,
          target_pages: verA.target_pages,
          is_master: verA.is_master,
          parent_version_id: null,
          template_id: verA.template_id,
          unconfirmed_count: 0,
          anti_slop_score: 100,
          created_at: verA.created_at,
          updated_at: verA.updated_at,
        },
        {
          id: verB.id,
          title: verB.title,
          slug: verB.slug,
          target_role: verB.target_role,
          target_pages: verB.target_pages,
          is_master: verB.is_master,
          parent_version_id: null,
          template_id: verB.template_id,
          unconfirmed_count: 0,
          anti_slop_score: 100,
          created_at: verB.created_at,
          updated_at: verB.updated_at,
        },
      ],
      activeVersion: structuredClone(verA),
      document: structuredClone(docA),
      past: [],
      future: [],
      snapshots: [],
      lintReport: null,
      saveStatus: "saved",
      saveError: "",
      loading: false,
      pendingLocalDraft: null,
    });
    vi.spyOn(useVaultStore.getState(), "loadVault").mockResolvedValue();
    vi.spyOn(api, "lintResume").mockResolvedValue({
      score: 100,
      unconfirmed_count: 0,
      error_count: 0,
      warning_count: 0,
      info_count: 0,
      issues: [],
    });
    vi.spyOn(api, "listSnapshots").mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("编辑后立即 flushSave 会清除防抖定时器，避免重复提交", async () => {
    vi.useFakeTimers();
    const updateSpy = vi.spyOn(api, "updateResume").mockImplementation(async (id, body) => ({
      ...verA,
      id,
      document_json: body.document_json ? structuredClone(body.document_json) : verA.document_json,
    }));

    expect(useResumeStore.getState().hasPendingSave()).toBe(false);

    useResumeStore.getState().updateDocument((draft) => {
      draft.basics.name = "张三-已修改";
    });
    expect(useResumeStore.getState().hasPendingSave()).toBe(true);

    await useResumeStore.getState().flushSave();
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(useResumeStore.getState().hasPendingSave()).toBe(false);
    expect(useResumeStore.getState().saveStatus).toBe("saved");

    await vi.advanceTimersByTimeAsync(1000);
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it("selectVersion 在切换前自动落盘当前未保存修改", async () => {
    const callOrder: string[] = [];
    vi.spyOn(api, "updateResume").mockImplementation(async (id, body) => {
      callOrder.push(`update:${id}`);
      return {
        ...verA,
        id,
        document_json: body.document_json ? structuredClone(body.document_json) : verA.document_json,
      };
    });
    vi.spyOn(api, "getResume").mockImplementation(async (id) => {
      callOrder.push(`get:${id}`);
      return structuredClone(verB);
    });

    useResumeStore.getState().updateDocument((draft) => {
      draft.basics.name = "切换前改动";
    });

    await useResumeStore.getState().selectVersion("res_b");
    expect(callOrder).toEqual(["update:res_a", "get:res_b"]);
    expect(useResumeStore.getState().activeVersion?.id).toBe("res_b");
    expect(useResumeStore.getState().saveStatus).toBe("saved");
  });

  it("importFromJson 在导入并切换前自动落盘当前未保存修改", async () => {
    const callOrder: string[] = [];
    const importedDoc = makeDoc("导入用户");
    const importedVer = makeVersion("res_imported", "导入简历", importedDoc);

    vi.spyOn(api, "updateResume").mockImplementation(async (id, body) => {
      callOrder.push(`update:${id}`);
      return {
        ...verA,
        id,
        document_json: body.document_json ? structuredClone(body.document_json) : verA.document_json,
      };
    });
    vi.spyOn(api, "importJson").mockImplementation(async () => {
      callOrder.push("import");
      return importedVer;
    });
    vi.spyOn(api, "listResumes").mockResolvedValue([]);

    useResumeStore.getState().updateDocument((draft) => {
      draft.basics.name = "导入前改动";
    });

    await useResumeStore.getState().importFromJson(JSON.stringify({ document_json: importedDoc }));
    expect(callOrder).toEqual(["update:res_a", "import"]);
    expect(useResumeStore.getState().activeVersion?.id).toBe("res_imported");
  });

  it("flushOnUnload 同步写入本地草稿并发起 keepalive PUT（带访问令牌）", () => {
    window.localStorage.setItem(ACCESS_TOKEN_KEY, "secret-token-123");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify(verA), { status: 200 }));

    useResumeStore.getState().updateDocument((draft) => {
      draft.basics.name = "卸载瞬间修改";
    });
    useResumeStore.getState().flushOnUnload();

    const savedRaw = window.localStorage.getItem("repocv_unsaved_draft_res_a");
    expect(savedRaw).toBeTruthy();
    expect(JSON.parse(savedRaw || "{}").document.basics.name).toBe("卸载瞬间修改");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("/api/v1/resumes/res_a");
    expect(init?.method).toBe("PUT");
    expect(init?.keepalive).toBe(true);
    expect((init?.headers as Record<string, string>)["X-RepoCV-Access-Token"]).toBe(
      "secret-token-123"
    );
  });

  it("selectVersion 自动清理与服务端完全一致的冗余草稿，并保留有差异的草稿", async () => {
    vi.spyOn(api, "getResume").mockResolvedValue(structuredClone(verB));

    // 一致草稿 -> 静默清理
    window.localStorage.setItem(
      "repocv_unsaved_draft_res_b",
      JSON.stringify({ updatedAt: Date.now(), savedAt: "2026/12/28", document: docB })
    );
    await useResumeStore.getState().selectVersion("res_b");
    expect(useResumeStore.getState().pendingLocalDraft).toBeNull();
    expect(window.localStorage.getItem("repocv_unsaved_draft_res_b")).toBeNull();

    // 差异草稿 -> 保留提示
    const diffDocB = makeDoc("李四-离线新版");
    window.localStorage.setItem(
      "repocv_unsaved_draft_res_b",
      JSON.stringify({ updatedAt: Date.now(), savedAt: "2026/12/28", document: diffDocB })
    );
    await useResumeStore.getState().selectVersion("res_b");
    expect(useResumeStore.getState().pendingLocalDraft?.document.basics.name).toBe("李四-离线新版");
  });

  it("App 生命周期监听：未保存拦截关闭并兜底落盘，切后台立即保存，已保存不拦截", async () => {
    vi.spyOn(api, "listTemplates").mockResolvedValue([]);
    vi.spyOn(useResumeStore.getState(), "loadInitial").mockResolvedValue();
    const flushSaveSpy = vi.spyOn(useResumeStore.getState(), "flushSave").mockResolvedValue();
    const flushUnloadSpy = vi
      .spyOn(useResumeStore.getState(), "flushOnUnload")
      .mockImplementation(() => {});

    render(<App />);
    await act(async () => {
      await Promise.resolve();
    });

    // 已保存状态关闭页面 -> 不拦截
    const cleanEvt = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(cleanEvt);
    expect(cleanEvt.defaultPrevented).toBe(false);
    expect(flushUnloadSpy).not.toHaveBeenCalled();

    // 制造未保存状态
    useResumeStore.setState({ saveStatus: "saving" });

    // 切后台 -> 立即 flushSave
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(flushSaveSpy).toHaveBeenCalledTimes(1);

    // beforeunload -> 拦截并 flushOnUnload
    const dirtyEvt = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(dirtyEvt);
    expect(dirtyEvt.defaultPrevented).toBe(true);
    expect(flushUnloadSpy).toHaveBeenCalledTimes(1);

    // pagehide -> 兜底 flushOnUnload
    window.dispatchEvent(new Event("pagehide"));
    expect(flushUnloadSpy).toHaveBeenCalledTimes(2);
  });
});
