"use client";

import { supabase } from "./supabase";

export type CatchUp = {
  empty?: boolean;
  headline: string;
  bullets: string[];
  decisions: string[];
  questions: string[];
  action_items: { text: string; assignee: string | null; due: string | null }[];
  for_you: string[];
  count: number;
  scope: "unread" | "recent" | "thread";
};

export type TaskDraft = { is_task: boolean; title: string; assignee_id: string | null; due_date: string | null };

export type AskResult = {
  answer: string;
  sources: { n: number; id: string; channel_id: string; channel: string; author: string; content: string; created_at: string }[];
};

/** Calls the NexTalk AI edge function with the signed-in user's session. */
export async function ai<T>(action: string, payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().functions.invoke("ai", {
    body: { action, ...payload },
    signal: AbortSignal.timeout(90_000),
  });
  if (error) {
    let message = "The AI request failed.";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const body = await ctx.json().catch(() => null);
      if (body?.error) message = body.error;
    } else if (/abort|timeout/i.test(String(error.message ?? error.name))) {
      message = "The AI took too long to answer. Please try again.";
    } else if (error.message?.includes("Failed to send")) {
      message = "Couldn't reach NexTalk AI. Check your connection and try again.";
    }
    throw new Error(message);
  }
  return data as T;
}

/** Today's date in the user's own time zone, as YYYY-MM-DD. */
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Cheap check for messages that look like action items, to offer "Add to tasks". */
export function looksLikeTask(text: string) {
  const request = /\b(can|could|would) (you|someone|somebody|anyone|we)\b[^?]*\b(fix|do|make|send|share|review|check|finish|update|prepare|write|add|create|book|call|look into|handle|take care)\b/i;
  const explicit = /\b(todo|to-do|action item|don'?t forget|remind (me|us)|please (fix|send|share|review|check|finish|update|prepare|add|create)|need(s)? to|has to|have to|must)\b/i;
  const deadline = /\b(by|before|due) (mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(by|before|due) (tomorrow|tonight|eod|end of (the )?(day|week)|next week|\d{1,2}(st|nd|rd|th)?\b)/i;
  return request.test(text) || explicit.test(text) || deadline.test(text);
}
