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

/** Calls the NexTalk AI route with the signed-in user's session. */
export async function ai<T>(action: string, payload: Record<string, unknown>): Promise<T> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Please sign in again.");
  const res = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, ...payload }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "The AI request failed.");
  return json as T;
}

/** Today's date in the user's own time zone, as YYYY-MM-DD. */
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Cheap check for messages that look like action items, to offer "Make a task". */
export function looksLikeTask(text: string) {
  return /\b(can (some|any)one|could you|can you|please|todo|to-do|need(s)? to|has to|have to|must|should|by (mon|tues|wednes|thurs|fri|satur|sun)day|by tomorrow|by tonight|by eod|deadline|due|assign|fix|finish|submit|review|prepare|send|update|deploy|let'?s)\b/i.test(
    text,
  );
}
