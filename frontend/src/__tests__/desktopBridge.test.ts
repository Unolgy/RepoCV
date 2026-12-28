import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getDesktopInfo,
  isDesktopApp,
  openDataFolder,
  pickDirectory,
} from "../utils/desktopBridge";

describe("desktopBridge", () => {
  afterEach(() => {
    delete window.__TAURI__;
    delete window.__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it("Web 模式下安全降级且不抛错", async () => {
    expect(isDesktopApp()).toBe(false);
    expect(await pickDirectory("选择目录")).toBeNull();
    expect(await openDataFolder()).toBe(false);
    expect(await getDesktopInfo()).toBeNull();
  });

  it("Tauri 2 环境下正确调用原生命令", async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "pick_directory") return "D:\\Code\\RepoCV";
      if (cmd === "open_data_folder") return undefined;
      if (cmd === "get_desktop_info") {
        return { version: "0.2.0", port: 8765, data_dir: "C:\\Users\\demo\\AppData\\Local\\RepoCV\\data" };
      }
      return null;
    });
    window.__TAURI__ = { core: { invoke: invoke as unknown as <T>(cmd: string, args?: Record<string, unknown>) => Promise<T> } };

    expect(isDesktopApp()).toBe(true);
    expect(await pickDirectory("选择代码目录")).toBe("D:\\Code\\RepoCV");
    expect(invoke).toHaveBeenCalledWith("pick_directory", { title: "选择代码目录" });

    expect(await openDataFolder()).toBe(true);
    expect(invoke).toHaveBeenCalledWith("open_data_folder");

    expect(await getDesktopInfo()).toEqual({
      version: "0.2.0",
      port: 8765,
      data_dir: "C:\\Users\\demo\\AppData\\Local\\RepoCV\\data",
    });
  });

  it("兼容 __TAURI_INTERNALS__.invoke 入口", async () => {
    const invoke = vi.fn(async () => "C:\\Docs");
    window.__TAURI_INTERNALS__ = { invoke: invoke as unknown as <T>(cmd: string, args?: Record<string, unknown>) => Promise<T> };
    expect(isDesktopApp()).toBe(true);
    expect(await pickDirectory()).toBe("C:\\Docs");
  });
});
