"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ai, localToday, type AskResult, type CatchUp, type TaskDraft } from "@/lib/ai";
import { supabase } from "@/lib/supabase";
import { dayLabel, timeOf } from "@/lib/format";
import type { Profile } from "@/lib/types";
import Avatar from "./Avatar";

export function Sparkle({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2l1.8 5.6L19.5 9.5l-5.7 1.9L12 17l-1.8-5.6L4.5 9.5l5.7-1.9zM19 14l.9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9zM5 15l.7 1.8 1.8.7-1.8.7L5 20l-.7-1.8-1.8-.7 1.8-.7z" />
    </svg>
  );
}

function Shimmer() {
  return (
    <div className="space-y-3">
      {[90, 75, 82, 60, 70].map((w, i) => (
        <div key={i} className="h-3 animate-pulse rounded bg-gradient-to-r from-blush-300/20 via-blush-300/10 to-blush-300/20" style={{ width: `${w}%`, animationDelay: `${i * 0.1}s` }} />
      ))}
    </div>
  );
}

// ---------- Catch me up ----------
export function CatchUpPanel({
  channelId,
  since,
  threadId,
  profiles,
  canAddTasks,
  onAddTask,
}: {
  channelId: string;
  since: string;
  threadId?: string | null;
  profiles: Record<string, Profile>;
  canAddTasks: boolean;
  onAddTask: (draft: TaskDraft) => void;
}) {
  const [data, setData] = useState<CatchUp | null>(null);
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    ai<CatchUp>("catchup", { channelId, since, threadId: threadId ?? undefined, today: localToday() })
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Something went wrong."));
    return () => {
      alive = false;
    };
  }, [channelId, since, threadId, nonce]);

  const byUsername = (u: string | null) => Object.values(profiles).find((p) => p.username === (u ?? "").replace(/^@/, "").toLowerCase());

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4">
      {!data && !error && (
        <div className="rounded-2xl border border-blush-300/20 bg-gradient-to-br from-blush-300/10 to-transparent p-4">
          <p className="mb-4 flex items-center gap-2 text-sm text-blush-100">
            <span className="animate-pulse"><Sparkle /></span> Reading the conversation…
          </p>
          <Shimmer />
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">
          {error}
          <button onClick={() => { setError(""); setData(null); setNonce((n) => n + 1); }} className="mt-2 block font-semibold text-red-100 underline">
            Try again
          </button>
        </div>
      )}
      {data?.empty && <p className="py-8 text-center text-sm text-muted">There&apos;s nothing to catch up on yet.</p>}
      {data && !data.empty && (
        <>
          <div className="animate-rise rounded-2xl border border-blush-300/25 bg-gradient-to-br from-blush-300/15 to-transparent p-4">
            <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-blush-200">
              <Sparkle size={12} /> {data.scope === "thread" ? "Thread summary" : data.scope === "unread" ? `${data.count} new messages` : `Last ${data.count} messages`}
            </p>
            <p className="font-semibold leading-snug text-white">{data.headline}</p>
          </div>

          <Section title="Key points" items={data.bullets} />
          {data.for_you?.length > 0 && <Section title="Needs your attention" items={data.for_you} accent />}
          <Section title="Decisions" items={data.decisions} icon="✓" />
          <Section title="Open questions" items={data.questions} icon="?" />

          {data.action_items?.length > 0 && (
            <section className="animate-rise">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Action items</p>
              <div className="space-y-2">
                {data.action_items.map((a, i) => {
                  const who = byUsername(a.assignee);
                  return (
                    <div key={i} className="rounded-xl border border-ink-700 bg-ink-850 p-3">
                      <p className="text-sm text-white">{a.text}</p>
                      <div className="mt-2 flex items-center gap-2 text-xs text-muted">
                        {who && (
                          <span className="flex items-center gap-1">
                            <Avatar profile={who} size={16} /> {who.full_name.split(" ")[0]}
                          </span>
                        )}
                        {a.due && <span>· due {a.due}</span>}
                        {canAddTasks && (
                          <button
                            onClick={() => onAddTask({ is_task: true, title: a.text.slice(0, 200), assignee_id: who?.id ?? null, due_date: /^\d{4}-\d{2}-\d{2}$/.test(a.due ?? "") ? a.due : null })}
                            className="ml-auto rounded-md border border-blush-300/40 px-2 py-0.5 font-medium text-blush-200 hover:bg-blush-300/10"
                          >
                            + Add to tasks
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          <p className="text-center text-[11px] text-ink-500">AI summaries can make mistakes. Check important details in the conversation.</p>
        </>
      )}
    </div>
  );
}

function Section({ title, items, icon, accent }: { title: string; items?: string[]; icon?: string; accent?: boolean }) {
  if (!items?.length) return null;
  return (
    <section className="animate-rise">
      <p className={`mb-2 text-xs font-semibold uppercase tracking-wider ${accent ? "text-blush-200" : "text-muted"}`}>{title}</p>
      <ul className="space-y-1.5">
        {items.map((t, i) => (
          <li key={i} className={`flex gap-2 text-sm leading-relaxed ${accent ? "rounded-lg bg-blush-300/10 px-2 py-1 text-blush-50" : "text-mist"}`}>
            <span className="mt-0.5 shrink-0 text-blush-300">{icon ?? "•"}</span>
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- Message → task dialog ----------
export function TaskDialog({
  channelId,
  me,
  profiles,
  source,
  onClose,
  onAdded,
}: {
  channelId: string;
  me: Profile;
  profiles: Record<string, Profile>;
  source: { messageId?: string; draft?: TaskDraft };
  onClose: () => void;
  onAdded: () => void;
}) {
  const [draft, setDraft] = useState<TaskDraft | null>(source.draft ?? null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (source.draft || !source.messageId) return;
    let alive = true;
    ai<TaskDraft>("task", { messageId: source.messageId, today: localToday() })
      .then((d) => alive && setDraft(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Couldn't read that message."));
    return () => {
      alive = false;
    };
  }, [source]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft?.title.trim()) return;
    setBusy(true);
    const { error } = await supabase()
      .from("tasks")
      .insert({ channel_id: channelId, title: draft.title.trim(), assignee_id: draft.assignee_id, due_date: draft.due_date, created_by: me.id });
    setBusy(false);
    if (error) return setError(error.message);
    onAdded();
  }

  const input = "w-full rounded-lg border border-ink-600 bg-ink-850 px-3 py-2 text-sm text-white outline-none focus:border-blush-300";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[14vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div className="w-full max-w-md animate-pop rounded-2xl border border-ink-600 bg-ink-900 p-5 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <p className="flex items-center gap-2 text-lg font-bold text-white">
          <span className="text-blush-300"><Sparkle size={16} /></span> Add to Tasks
        </p>
        {!draft && !error && (
          <div className="mt-4">
            <p className="mb-3 text-sm text-muted">Turning this message into a task…</p>
            <Shimmer />
          </div>
        )}
        {error && <p className="mt-3 rounded-lg bg-red-400/10 px-3 py-2 text-sm text-red-200">{error}</p>}
        {draft && (
          <form onSubmit={save} className="mt-4 space-y-3">
            {!draft.is_task && <p className="rounded-lg bg-amber-300/10 px-3 py-2 text-xs text-amber-200">This doesn&apos;t look like a clear task, but you can still add it.</p>}
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted">Task</span>
              <input autoFocus className={input} value={draft.title} maxLength={200} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </label>
            <div className="flex gap-2">
              <label className="block flex-1">
                <span className="mb-1 block text-xs font-medium text-muted">Assignee</span>
                <select className={input} value={draft.assignee_id ?? ""} onChange={(e) => setDraft({ ...draft, assignee_id: e.target.value || null })}>
                  <option value="">Unassigned</option>
                  {Object.values(profiles)
                    .sort((a, b) => a.full_name.localeCompare(b.full_name))
                    .map((p) => (
                      <option key={p.id} value={p.id}>{p.full_name}</option>
                    ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-muted">Due</span>
                <input type="date" className={`${input} [color-scheme:dark]`} value={draft.due_date ?? ""} onChange={(e) => setDraft({ ...draft, due_date: e.target.value || null })} />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-muted hover:text-white">Cancel</button>
              <button disabled={busy} className="rounded-lg bg-blush-300 px-5 py-2 text-sm font-semibold text-ink-950 hover:bg-blush-200 disabled:opacity-60">
                {busy ? "Adding…" : "Add task"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ---------- Smart replies ----------
export function SmartReplies({ messageId, author, onPick, onClose }: { messageId: string; author: string; onPick: (text: string) => void; onClose: () => void }) {
  const [replies, setReplies] = useState<string[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    ai<{ replies: string[] }>("replies", { messageId })
      .then((d) => alive && setReplies(d.replies))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Couldn't suggest replies."));
    return () => {
      alive = false;
    };
  }, [messageId]);

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <span className="flex items-center gap-1 text-xs text-blush-200">
        <Sparkle size={12} /> Reply to {author}:
      </span>
      {!replies && !error && [0, 1, 2].map((i) => <span key={i} className="h-7 w-28 animate-pulse rounded-full bg-blush-300/10" />)}
      {error && <span className="text-xs text-red-300">{error}</span>}
      {replies?.map((r, i) => (
        <button
          key={i}
          onClick={() => onPick(r)}
          className="animate-pop rounded-full border border-blush-300/40 bg-blush-300/10 px-3 py-1 text-sm text-blush-50 transition hover:bg-blush-300/25"
          style={{ animationDelay: `${i * 0.06}s` }}
        >
          {r}
        </button>
      ))}
      <button onClick={onClose} className="ml-auto text-xs text-muted hover:text-white" aria-label="Hide suggestions">✕</button>
    </div>
  );
}

// ---------- Ask the workspace ----------
const EXAMPLES = ["What did we decide about the project deadline?", "What is everyone working on this week?", "Who asked for help recently?"];

export function AskModal({ profiles, onClose, onGo }: { profiles: Record<string, Profile>; onClose: () => void; onGo: (channelId: string) => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AskResult | null>(null);
  const [asked, setAsked] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function run(question: string) {
    if (question.trim().length < 3 || busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    setAsked(question.trim());
    try {
      setResult(await ai<AskResult>("ask", { question }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const byName = (name: string) => Object.values(profiles).find((p) => p.full_name === name);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[8vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div className="w-full max-w-2xl animate-pop overflow-hidden rounded-2xl border border-blush-300/30 bg-ink-900 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(q);
          }}
          className="flex items-center gap-3 border-b border-ink-700 px-5 py-4"
        >
          <span className="text-blush-300"><Sparkle size={18} /></span>
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ask anything about your team's conversations…"
            maxLength={500}
            className="flex-1 bg-transparent text-white placeholder:text-ink-500 outline-none"
          />
          <button disabled={busy || q.trim().length < 3} className="rounded-lg bg-blush-300 px-4 py-1.5 text-sm font-semibold text-ink-950 disabled:opacity-40">
            {busy ? "Thinking…" : "Ask"}
          </button>
        </form>

        <div className="max-h-[60vh] overflow-y-auto p-5">
          {!result && !busy && !error && (
            <div>
              <p className="mb-3 text-sm text-muted">NexTalk AI searches every channel and DM you can see, and answers with links to the messages.</p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((e) => (
                  <button key={e} onClick={() => { setQ(e); void run(e); }} className="rounded-full border border-ink-600 px-3 py-1.5 text-sm text-mist hover:border-blush-300/50 hover:text-white">
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}
          {busy && (
            <div>
              <p className="mb-4 text-sm text-blush-100">Searching your workspace for “{asked}”…</p>
              <Shimmer />
            </div>
          )}
          {error && <p className="rounded-lg bg-red-400/10 px-3 py-2 text-sm text-red-200">{error}</p>}
          {result && (
            <div className="animate-rise space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">{asked}</p>
              <p className="whitespace-pre-wrap leading-relaxed text-white">
                {result.answer.split(/(\[\d+\])/g).map((part, i) =>
                  /^\[\d+\]$/.test(part) ? (
                    <sup key={i} className="mx-0.5 rounded bg-blush-300/20 px-1 text-[10px] font-bold text-blush-200">{part.slice(1, -1)}</sup>
                  ) : (
                    part
                  ),
                )}
              </p>
              {result.sources.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Sources</p>
                  <div className="space-y-1.5">
                    {result.sources.map((s) => (
                      <button key={s.id} onClick={() => onGo(s.channel_id)} className="flex w-full gap-3 rounded-xl border border-ink-700 bg-ink-850 p-3 text-left hover:border-blush-300/40">
                        <span className="mt-0.5 rounded bg-blush-300/20 px-1.5 text-[10px] font-bold text-blush-200">{s.n}</span>
                        <Avatar profile={byName(s.author)} size={26} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs text-muted">
                            <span className="font-semibold text-white">{s.author}</span> · {s.channel} · {dayLabel(s.created_at)} {timeOf(s.created_at)}
                          </span>
                          <span className="block truncate text-sm text-mist">{s.content}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <p className="text-[11px] text-ink-500">AI answers can make mistakes. Check the source messages.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
