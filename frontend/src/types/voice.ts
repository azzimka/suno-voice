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
}
