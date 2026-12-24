import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { JobPilotModal } from "../components/career/JobPilotModal";
import { api } from "../api/client";

describe("JobPilotModal", () => {
  it("loads strategy, switches tabs, generates pitches, and simulates HR message", async () => {
    vi.spyOn(api, "getPilotStatus").mockResolvedValue({
      connected: true,
      platform: "boss",
      automation_level: "L2",
      quota: {
        today_greeted: 2,
        daily_limit: 35,
        hour_greeted: 1,
        hourly_limit: 10,
        within_active_hours: true,
        can_auto_greet: true,
        block_reason: "",
      },
      resume_count: 2,
      pitch_count: 0,
      discovered_job_count: 0,
      paused_conversation_count: 0,
      llm_configured: true,
      llm_model: "mock-model",
    });
    vi.spyOn(api, "getPilotToken").mockResolvedValue({ token: "rcv_test_1234567890abcdef" });
    vi.spyOn(api, "getPilotPreferences").mockResolvedValue({
      id: "default",
      automation_level: "L2",
      auto_greet_min_score: 75,
      yellow_auto_send_sec: 0,
      target_roles_json: ["后端开发"],
      target_cities_json: ["杭州"],
      salary_min_k: 15,
      exclude_keywords_json: ["外包"],
      exclude_companies_json: [],
      min_hr_active_days: 14,
      availability_text: "随时到岗",
      salary_expectation_text: "",
      daily_greet_limit: 35,
      hourly_greet_limit: 10,
      active_hours_start: 9,
      active_hours_end: 21,
      default_resume_id: null,
      boss_attachment_map_json: {},
    });
    vi.spyOn(api, "listPilotPitches").mockResolvedValue([]);
    vi.spyOn(api, "generatePilotPitches").mockResolvedValue([
      {
        id: "pitch_1",
        project_name: "PulseTrace",
        repo_full_name: "",
        role: "核心开发者",
        tech_keywords_json: ["Go", "ClickHouse"],
        metrics_json: ["18,000 spans/s"],
        pitch_15s: "主导开发 PulseTrace 链路追踪系统。",
        pitch_60s: "完整介绍 PulseTrace 架构与收益。",
        deep_dive: "通过 Go 协程池与 ring buffer 降低延迟。",
        honest_boundary: "主力栈为 Go 与 Python。",
        source_fact_ids_json: [],
        verified_by_user: true,
      },
    ]);
    vi.spyOn(api, "listPilotJobs").mockResolvedValue({
      total: 0,
      counts_by_tier: {},
      items: [],
    });
    vi.spyOn(api, "listPilotConversations").mockResolvedValue([]);
    vi.spyOn(api, "getPilotConversation").mockResolvedValue({
      conversation: {
        id: "conv_1",
        platform: "boss",
        source_channel: "manual",
        external_chat_id: "",
        discovered_job_id: null,
        company: "示例科技",
        job_title: "后端开发",
        hr_name: "陈先生",
        hr_title: "招聘专员",
        hr_persona: "hr",
        state: "interview_invited",
        risk_level: "red",
        risk_reason: "涉及面试邀约",
        paused_for_human: true,
        resume_id_sent: null,
        extracted_interview_json: { raw_time_hint: "周四下午3点", meeting_tool: "腾讯会议" },
        unread_count: 1,
      },
      messages: [],
    });
    vi.spyOn(api, "sendIncomingHrMessage").mockResolvedValue({
      conversation: {
        id: "conv_1",
        platform: "boss",
        source_channel: "manual",
        external_chat_id: "",
        discovered_job_id: null,
        company: "示例科技",
        job_title: "后端开发",
        hr_name: "陈先生",
        hr_title: "招聘专员",
        hr_persona: "hr",
        state: "interview_invited",
        risk_level: "red",
        risk_reason: "涉及面试邀约，已暂停",
        paused_for_human: true,
        resume_id_sent: null,
        extracted_interview_json: { raw_time_hint: "周四下午3点", meeting_tool: "腾讯会议" },
        unread_count: 1,
      },
      hr_message: {
        id: "m1",
        conversation_id: "conv_1",
        sender: "hr",
        content: "周四下午3点腾讯会议一面方便吗？",
        intent: "interview_invite",
        risk_level: "red",
        cited_sources_json: [],
        delivery_status: "received",
      },
      persona: "hr",
      intent: "interview_invite",
      risk_level: "red",
      risk_reason: "涉及面试邀约，已暂停",
      auto_send_allowed: false,
      recommended_delay_sec: 0,
      recommended_attachment_label: "",
      bubbles: ["没问题，周四下午3点我确认下日程回复您。"],
      reply_options: [
        {
          label: "稳妥待确认版",
          content: "没问题，周四下午3点我确认下日程回复您。",
          bubbles: ["没问题，周四下午3点我确认下日程回复您。"],
          style: "polite",
        },
      ],
      cited_sources: [],
      ungrounded_terms: [],
      extracted_interview: { raw_time_hint: "周四下午3点", meeting_tool: "腾讯会议" },
      generation_mode: "llm",
      ai_error: "",
    });

    render(<JobPilotModal onClose={vi.fn()} />);

    await waitFor(() => expect(screen.getByTestId("pilot-save-prefs")).toBeTruthy());

    // 切换到项目讲解话术并一键生成
    fireEvent.click(screen.getByTestId("pilot-tab-pitches"));
    fireEvent.click(screen.getByTestId("pilot-generate-pitches"));
    await waitFor(() => expect(screen.getByDisplayValue("主导开发 PulseTrace 链路追踪系统。")).toBeTruthy());

    // 切换到对话模拟器并测试面试邀约暂停提醒
    fireEvent.click(screen.getByTestId("pilot-tab-chat"));
    fireEvent.change(screen.getByTestId("pilot-sim-input"), {
      target: { value: "周四下午3点腾讯会议一面方便吗？" },
    });
    fireEvent.click(screen.getByTestId("pilot-sim-submit"));
    await waitFor(() => expect(screen.getByTestId("pilot-decision-card")).toBeTruthy());
    expect(screen.getByText(/已暂停，等你回复/)).toBeTruthy();
  });
});
