import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/config";
import { AIError, aiConfigured, complete, completeJSON } from "@/lib/ai-server";
import type { Channel, Message, Profile } from "@/lib/types";

export const maxDuration = 60;

// ---------- helpers ----------
const hits = new Map<string, number[]>();
function rateLimited(userId: string) {
  const now = Date.now();
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(userId, recent);
  return recent.length > 30;
}

function fail(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

type Ctx = { sb: SupabaseClient; userId: string; profiles: Record<string, Profile> };

async function loadProfiles(sb: SupabaseClient) {
  const { data } = await sb.from("profiles").select("*");
  return Object.fromEntries(((data ?? []) as Profile[]).map((p) => [p.id, p]));
}

function who(ctx: Ctx, id: string) {
  const p = ctx.profiles[id];
  return p ? `${p.full_name} (@${p.username})` : "Unknown";
}

function line(ctx: Ctx, m: Message, n?: number) {
  const when = new Date(m.created_at).toISOString().slice(0, 16).replace("T", " ");
  const file = m.attachment ? ` [shared file: ${m.attachment.name}]` : "";
  const reply = m.parent_id ? " (thread reply)" : "";
  return `${n !== undefined ? `[${n}] ` : ""}${when} ${who(ctx, m.user_id)}${reply}: ${m.content}${file}`;
}

function clip(s: unknown, max: number) {
  return String(s ?? "").slice(0, max);
}

// ---------- actions ----------
async function catchUp(ctx: Ctx, body: { channelId: string; since?: string; threadId?: string }) {
  let msgs: Message[] = [];
  let scope = "unread";
  if (body.threadId) {
    const { data } = await ctx.sb.from("messages").select("*").or(`id.eq.${body.threadId},parent_id.eq.${body.threadId}`).order("created_at");
    msgs = (data ?? []) as Message[];
    scope = "thread";
  } else {
    if (body.since) {
      const { data } = await ctx.sb.from("messages").select("*").eq("channel_id", body.channelId).gt("created_at", body.since).order("created_at").limit(300);
      msgs = (data ?? []) as Message[];
    }
    if (msgs.length < 3) {
      const { data } = await ctx.sb.from("messages").select("*").eq("channel_id", body.channelId).order("created_at", { ascending: false }).limit(60);
      msgs = ((data ?? []) as Message[]).reverse();
      scope = "recent";
    }
  }
  if (!msgs.length) return { empty: true };

  const me = ctx.profiles[ctx.userId];
  const result = await completeJSON<{
    headline: string;
    bullets: string[];
    decisions: string[];
    questions: string[];
    action_items: { text: string; assignee: string | null; due: string | null }[];
    for_you: string[];
  }>([
    {
      role: "system",
      content:
        "You are NexTalk AI, a concise assistant inside a team chat app. Summarise conversations so a busy teammate can catch up in 20 seconds. " +
        "Use people's first names. Never invent facts that are not in the messages. Reply with JSON only.",
    },
    {
      role: "user",
      content:
        `Catch ${me?.full_name ?? "me"} (@${me?.username ?? ""}) up on these ${scope === "thread" ? "thread" : scope === "unread" ? "unread" : "recent"} messages.\n\n` +
        msgs.map((m) => line(ctx, m)).join("\n") +
        `\n\nReturn JSON: {"headline": one short sentence, "bullets": up to 5 key points, "decisions": decisions made (may be empty), ` +
        `"questions": open questions still unanswered (may be empty), "action_items": [{"text","assignee": @username or null,"due": YYYY-MM-DD or null}] (may be empty), ` +
        `"for_you": things that need ${me?.full_name?.split(" ")[0] ?? "my"}'s attention, e.g. mentions or requests (may be empty)}`,
    },
  ]);
  return { ...result, count: msgs.length, scope };
}

async function smartReplies(ctx: Ctx, body: { messageId: string }) {
  const { data: target } = await ctx.sb.from("messages").select("*").eq("id", body.messageId).single();
  if (!target) throw new AIError("Message not found", 404);
  const m = target as Message;
  let q = ctx.sb.from("messages").select("*").eq("channel_id", m.channel_id).lte("created_at", m.created_at).order("created_at", { ascending: false }).limit(12);
  q = m.parent_id ? q.or(`id.eq.${m.parent_id},parent_id.eq.${m.parent_id}`) : q.is("parent_id", null);
  const { data } = await q;
  const context = ((data ?? []) as Message[]).reverse();
  const me = ctx.profiles[ctx.userId];
  const out = await completeJSON<{ replies: string[] }>([
    {
      role: "system",
      content: "You write short, natural chat replies for a team chat app, in the same tone and language as the conversation. Reply with JSON only.",
    },
    {
      role: "user",
      content:
        `Conversation:\n${context.map((x) => line(ctx, x)).join("\n")}\n\n` +
        `Suggest 3 different replies ${me?.full_name ?? "I"} could send to the last message by ${who(ctx, m.user_id)}. ` +
        `Each under 12 words, varied (e.g. agree / ask a question / decline or defer). Emoji are fine but optional. Return {"replies": [..3 strings]}.`,
    },
  ]);
  return { replies: (out.replies ?? []).slice(0, 3).map((r) => clip(r, 200)) };
}

async function messageToTask(ctx: Ctx, body: { messageId: string; today?: string }) {
  const { data: target } = await ctx.sb.from("messages").select("*").eq("id", body.messageId).single();
  if (!target) throw new AIError("Message not found", 404);
  const m = target as Message;
  const { data: before } = await ctx.sb
    .from("messages")
    .select("*")
    .eq("channel_id", m.channel_id)
    .lt("created_at", m.created_at)
    .order("created_at", { ascending: false })
    .limit(6);
  const { data: members } = await ctx.sb.from("channel_members").select("user_id").eq("channel_id", m.channel_id);
  const people = (members ?? []).map((r) => who(ctx, r.user_id as string)).join(", ");
  const today = /^\d{4}-\d{2}-\d{2}$/.test(body.today ?? "") ? body.today : new Date().toISOString().slice(0, 10);
  const weekday = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

  const out = await completeJSON<{ is_task: boolean; title: string; assignee: string | null; due_date: string | null }>([
    { role: "system", content: "You turn chat messages into clear to-do items for a task board. Reply with JSON only." },
    {
      role: "user",
      content:
        `Today is ${weekday}, ${today}. Channel members: ${people}.\n\nEarlier context:\n${((before ?? []) as Message[]).reverse().map((x) => line(ctx, x)).join("\n")}\n\n` +
        `Message to convert:\n${line(ctx, m)}\n\n` +
        `Return {"is_task": whether this contains a real action item, "title": short imperative task title (max 80 chars), ` +
        `"assignee": the @username of who should do it if clear from the text, otherwise null, "due_date": YYYY-MM-DD if a deadline is mentioned (resolve words like "Friday" or "tomorrow" from today), otherwise null}`,
    },
  ]);
  const uname = (out.assignee ?? "").replace(/^@/, "").toLowerCase();
  const assignee = Object.values(ctx.profiles).find((p) => p.username === uname)?.id ?? null;
  const due = /^\d{4}-\d{2}-\d{2}$/.test(out.due_date ?? "") ? out.due_date : null;
  return { is_task: Boolean(out.is_task), title: clip(out.title, 200), assignee_id: assignee, due_date: due };
}

const STOP = new Set(
  "the a an and or but if then of to in on at for with about from by is are was were be been being do did does have has had what which who whom when where why how we our us you your i me my it its this that these those there their they them did decide decided decision any some all can could should would will shall may might please tell know".split(" "),
);

async function ask(ctx: Ctx, body: { question: string }) {
  const question = clip(body.question, 500).trim();
  if (question.length < 3) throw new AIError("Ask a longer question.", 400);

  const { data: chans } = await ctx.sb.from("channels").select("*");
  const channels = (chans ?? []) as Channel[];
  const { data: myDms } = await ctx.sb.from("channel_members").select("channel_id, user_id").in("channel_id", channels.filter((c) => c.is_dm).map((c) => c.id));
  const chanLabel = (id: string) => {
    const c = channels.find((x) => x.id === id);
    if (!c) return "unknown";
    if (!c.is_dm) return `#${c.name}`;
    const other = (myDms ?? []).find((r) => r.channel_id === id && r.user_id !== ctx.userId);
    return `DM with ${other ? ctx.profiles[other.user_id as string]?.full_name : "yourself"}`;
  };

  const words = [...new Set(question.toLowerCase().match(/[a-z0-9][a-z0-9_.-]{2,}/g) ?? [])].filter((w) => !STOP.has(w)).slice(0, 8);
  const found = new Map<string, Message>();
  await Promise.all(
    words.map(async (w) => {
      const safe = w.replace(/[%_\\]/g, (c) => `\\${c}`);
      const { data } = await ctx.sb.from("messages").select("*").ilike("content", `%${safe}%`).order("created_at", { ascending: false }).limit(40);
      for (const m of (data ?? []) as Message[]) found.set(m.id, m);
    }),
  );
  const { data: recent } = await ctx.sb.from("messages").select("*").order("created_at", { ascending: false }).limit(150);
  for (const m of (recent ?? []) as Message[]) found.set(m.id, m);

  const msgs = [...found.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-260);
  if (!msgs.length) return { answer: "There are no messages in your workspace yet, so I have nothing to search.", sources: [] };

  const out = await completeJSON<{ answer: string; sources: number[] }>([
    {
      role: "system",
      content:
        "You answer questions about a team's chat history in NexTalk. Use ONLY the messages provided. If the answer isn't there, say you couldn't find it. " +
        "Be concise (2-5 sentences or a short list) and cite the messages you used like [3]. Reply with JSON only.",
    },
    {
      role: "user",
      content:
        `Messages (newest last), each tagged with its channel:\n` +
        msgs.map((m, i) => `${line(ctx, m, i + 1)} {in ${chanLabel(m.channel_id)}}`).join("\n") +
        `\n\nQuestion from ${ctx.profiles[ctx.userId]?.full_name ?? "a teammate"}: ${question}\n\nReturn {"answer": string with [n] citations, "sources": [n, ...]}`,
    },
  ]);
  const sources = [...new Set(out.sources ?? [])]
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= msgs.length)
    .slice(0, 6)
    .map((n) => {
      const m = msgs[n - 1];
      return { n, id: m.id, channel_id: m.channel_id, channel: chanLabel(m.channel_id), author: ctx.profiles[m.user_id]?.full_name ?? "Unknown", content: clip(m.content, 160), created_at: m.created_at };
    });
  return { answer: clip(out.answer, 3000), sources };
}

async function huddleSummary(ctx: Ctx, body: { channelId: string; transcript: { name: string; text: string; at: string }[]; minutes?: number }) {
  const { data: ch } = await ctx.sb.from("channels").select("id").eq("id", body.channelId).maybeSingle();
  if (!ch) throw new AIError("Channel not found", 404);
  const lines = (body.transcript ?? []).slice(-1500).map((l) => `${clip(l.at, 8)} ${clip(l.name, 60)}: ${clip(l.text, 600)}`);
  const text = lines.join("\n").slice(-60_000);
  if (!text.trim()) throw new AIError("Nothing was said in the huddle yet, so there's nothing to summarise.", 400);
  const notes = await complete([
    {
      role: "system",
      content:
        "You write meeting notes for a team chat. Format with these exact sections, using '•' bullets and **bold** headings: " +
        "**Summary** (2-3 sentences), **Decisions**, **Action items** (who → what, with deadlines if mentioned), **Open questions**. " +
        "Skip a section if it is empty. Use first names. Do not invent anything. Keep it under 200 words.",
    },
    { role: "user", content: `Transcript of a ${body.minutes ?? "short"}-minute huddle:\n${text}` },
  ]);
  return { notes: clip(notes, 3500) };
}

// ---------- handler ----------
export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return fail("Not signed in", 401);

  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth } = await sb.auth.getUser(token);
  if (!auth.user) return fail("Your session has expired. Please sign in again.", 401);
  if (!aiConfigured) return fail("AI isn't set up yet: the site owner needs to add an AI_API_KEY.", 503);
  if (rateLimited(auth.user.id)) return fail("Slow down a little: too many AI requests in the last minute.", 429);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail("Bad request");
  }

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  for (const k of ["channelId", "threadId", "messageId"]) {
    if (body[k] !== undefined && body[k] !== null && !UUID.test(String(body[k]))) return fail("Bad request");
  }

  const ctx: Ctx = { sb, userId: auth.user.id, profiles: await loadProfiles(sb) };
  try {
    switch (body.action) {
      case "catchup":
        return Response.json(await catchUp(ctx, body as never));
      case "replies":
        return Response.json(await smartReplies(ctx, body as never));
      case "task":
        return Response.json(await messageToTask(ctx, body as never));
      case "ask":
        return Response.json(await ask(ctx, body as never));
      case "huddle_summary":
        return Response.json(await huddleSummary(ctx, body as never));
      default:
        return fail("Unknown action");
    }
  } catch (e) {
    if (e instanceof AIError) return fail(e.message, e.status);
    console.error("[ai] unexpected", e);
    return fail("Something went wrong with the AI request.", 500);
  }
}

export async function GET() {
  return Response.json({ ready: aiConfigured });
}
