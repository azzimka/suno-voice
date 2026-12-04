export type VoiceStatus = "idle" | "listening" | "transcribing" | "thinking" | "speaking";
export type InputMode = "handsfree" | "ptt";
export type RoleIconKey = "spark" | "compass" | "prism" | "orbit" | "shield" | "wave";

export interface VoiceOption {
  id: string;
  label: string;
  gender: string;
  style: string;
}

export interface ModelOption {
  id: string;
  label: string;
  note: string;
}

export interface AppMeta {
  voices: VoiceOption[];
  models: ModelOption[];
  icons: RoleIconKey[];
}

export interface ChatSession {
  id: string;
  role_name: string;
  role_qualities: string;
  role_tone: string;
  extra_rules: string;
  voice: string;
  model: string;
  icon_key: RoleIconKey;
  notion_page_id?: string;
  notion_page_title?: string;
  notion_page_url?: string;
  created_at: string;
  updated_at: string;
  message_count?: number;
  memory_count?: number;
}

export interface ChatMessage {
  id: string;
  chat_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface ChatMemory {
  id: string;
  chat_id: string;
  category: string;
  fact: string;
  created_at: string;
  updated_at: string;
}

export interface ChatPayload {
  role_name: string;
  role_qualities: string;
  role_tone: string;
  extra_rules: string;
  voice: string;
  model: string;
  icon_key: RoleIconKey;
  notion_page_id?: string;
  notion_page_title?: string;
  notion_page_url?: string;
}

export interface NotionStatus {
  configured: boolean;
  connected: boolean;
  workspace_name: string;
  workspace_icon: string;
  owner_email: string;
}

export interface NotionPageSummary {
  id: string;
  title: string;
  url: string;
  icon: string;
  last_edited_time: string;
}

export interface NotionBlock {
  id: string;
  type: string;
  text: string;
  icon?: string;
  language?: string;
  checked?: boolean;
  has_column_header?: boolean;
  rows?: string[][];
}

export interface NotionUpdateEvent {
  action: "append" | "replace_last";
  heading: string;
  page_id: string;
  page_title: string;
  blocks: NotionBlock[];
  created_block_ids: string[];
}
