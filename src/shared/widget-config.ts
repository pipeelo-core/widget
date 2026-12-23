export interface WidgetConfig {
  name: string;
  widget_color: string | null;
  welcome_message: string | null;
  theme?: string | null;
  message_preview?: string | null;
  display_mode?: string | null;
  pre_chat_form?: { fields?: string[] | null } | null;
  launcher_image?: string | null;
  logo?: string | null;
  customer_can_close?: boolean | null;
  push_public_key?: string | null;
  show_ai?: boolean | null;
  ai_name?: string | null;
  ai_avatar_url?: string | null;
}

export type DisplayMode = 'floating' | 'fullscreen';

export function normalizeDisplayMode(value: unknown): DisplayMode {
  return value === 'fullscreen' ? 'fullscreen' : 'floating';
}
