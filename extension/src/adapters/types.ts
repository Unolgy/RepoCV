import type { RawBossJobCard } from "../shared/messages";

export type PageMode = "job_list" | "job_detail" | "chat" | "other";

export interface JobCardRef {
  element: HTMLElement;
  card: RawBossJobCard;
}

export interface ActiveChatSnapshot {
  external_chat_id: string;
  company: string;
  job_title: string;
  hr_name: string;
  hr_title: string;
  latest_hr_message: string;
  latest_hr_message_key: string;
}

export interface UnreadChatItem {
  element: HTMLElement;
  unreadCount: number;
  label: string;
}

export interface SelectorCheckItem {
  key: string;
  label: string;
  matchedCount: number;
  ok: boolean;
}

export interface PlatformAdapter {
  readonly platform: string;
  detectPageMode(url: string): PageMode;
  detectSecurityGate(doc: Document, url: string): { blocked: boolean; reason: string };
  extractJobCards(doc: Document): JobCardRef[];
  extractJobDetail(doc: Document, url: string): RawBossJobCard | null;
  extractActiveChat(doc: Document): ActiveChatSnapshot | null;
  extractUnreadChatItems(doc: Document): UnreadChatItem[];
  fillChatInput(doc: Document, text: string): boolean;
  clickSendButton(doc: Document): boolean;
  clickStartChatButton(doc: Document): boolean;
  runSelectorSelfCheck(doc: Document, url: string): { pageMode: PageMode; items: SelectorCheckItem[] };
}
