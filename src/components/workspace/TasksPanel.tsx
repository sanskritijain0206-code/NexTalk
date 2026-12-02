"use client";

import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import type { Profile, Task } from "@/lib/types";
import Avatar from "./Avatar";

const COLUMNS: { key: Task["status"]; label: string; dot: string }[] = [
  { key: "todo", label: "To do", dot: "bg-ink-500" },
  { key: "doing", label: "In progress", dot: "bg-blush-300" },
  { key: "done", label: "Done", dot: "bg-emerald-400" },
];

export default function TasksPanel({ channelId, me, profiles, canEdit }: { channelId: string; me: Profile; profiles: Record<string, Profile>; canEdit: boolean }) {
  const sb = supabase();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    sb.from("tasks")
      .select("*")
      .eq("channel_id", channelId)
      .order("created_at")
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setError(error.message);
        else setTasks((data ?? []) as Task[]);
      });

    const rt = sb
      .channel(`tasks:${channelId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `channel_id=eq.${channelId}` }, (p) => {
        if (p.eventType === "DELETE") {
          const id = (p.old as Partial<Task>).id;
          setTasks((prev) => prev.filter((t) => t.id !== id));
        } else {
          const t = p.new as Task;
          setTasks((prev) => (prev.some((x) => x.id === t.id) ? prev.map((x) => (x.id === t.id ? t : x)) : [...prev, t]));
        }
      })
      .subscribe();
    return () => {
      alive = false;
      void sb.removeChannel(rt);
    };
  }, [sb, channelId]);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    const { data, error } = await sb
      .from("tasks")
      .insert({ channel_id: channelId, title: title.trim(), created_by: me.id, assignee_id: assignee || null, due_date: due || null })
      .select()
      .single();
    if (error) return setError(error.message);
    setTasks((prev) => (prev.some((t) => t.id === data.id) ? prev : [...prev, data as Task]));
    setTitle("");
    setAssignee("");
    setDue("");
  }

  async function update(t: Task, patch: Partial<Task>) {
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    const { error } = await sb.from("tasks").update(patch).eq("id", t.id);
    if (error) setError(error.message);
  }

  async function remove(t: Task) {
    setTasks((prev) => prev.filter((x) => x.id !== t.id));
    const { error } = await sb.from("tasks").delete().eq("id", t.id);
    if (error) setError(error.message);
  }

  const people = Object.values(profiles).sort((a, b) => a.full_name.localeCompare(b.full_name));
  const done = tasks.filter((t) => t.status === "done").length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {tasks.length > 0 && (
        <div className="px-4 pt-4">
          <div className="flex justify-between text-xs text-muted">
            <span>Progress</span>
            <span>{done}/{tasks.length} done</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-800">
            <div className="h-full rounded-full bg-gradient-to-r from-blush-300 to-blush-200 transition-all duration-500" style={{ width: `${(done / tasks.length) * 100}%` }} />
          </div>
        </div>
      )}

      {canEdit && (
        <form onSubmit={add} className="space-y-2 border-b border-ink-700 p-4">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add a task…"
            maxLength={200}
            className="w-full rounded-lg border border-ink-600 bg-ink-850 px-3 py-2 text-sm text-white placeholder:text-ink-500 outline-none focus:border-blush-300"
          />
          <div className="flex gap-2">
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-ink-600 bg-ink-850 px-2 py-1.5 text-xs text-mist outline-none">
              <option value="">Unassigned</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.full_name}</option>
              ))}
            </select>
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="rounded-lg border border-ink-600 bg-ink-850 px-2 py-1.5 text-xs text-mist outline-none [color-scheme:dark]" />
            <button className="rounded-lg bg-blush-300 px-3 text-sm font-semibold text-ink-950 hover:bg-blush-200">Add</button>
          </div>
        </form>
      )}
      {error && <p className="mx-4 mt-3 rounded-lg bg-red-400/10 px-3 py-2 text-xs text-red-300">{error}</p>}

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {tasks.length === 0 && <p className="py-10 text-center text-sm text-muted">No tasks yet. Add the first one above.</p>}
        {COLUMNS.map((col) => {
          const list = tasks.filter((t) => t.status === col.key);
          if (!list.length) return null;
          return (
            <div key={col.key}>
              <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
                <span className={`h-2 w-2 rounded-full ${col.dot}`} /> {col.label} · {list.length}
              </p>
              <div className="space-y-2">
                {list.map((t) => {
                  const overdue = t.due_date && t.status !== "done" && new Date(t.due_date) < new Date(new Date().toDateString());
                  return (
                    <div key={t.id} className="group animate-pop rounded-xl border border-ink-700 bg-ink-850 p-3 transition hover:border-ink-600">
                      <div className="flex items-start gap-2">
                        <button
                          disabled={!canEdit}
                          onClick={() => update(t, { status: t.status === "done" ? "todo" : t.status === "todo" ? "doing" : "done" })}
                          title="Move to next stage"
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                            t.status === "done" ? "border-emerald-400 bg-emerald-400 text-ink-950" : t.status === "doing" ? "border-blush-300 bg-blush-300/30" : "border-ink-500"
                          }`}
                        >
                          {t.status === "done" ? "✓" : ""}
                        </button>
                        <p className={`flex-1 text-sm ${t.status === "done" ? "text-muted line-through" : "text-white"}`}>{t.title}</p>
                        {canEdit && (
                          <button onClick={() => remove(t)} className="hidden text-xs text-muted hover:text-red-300 group-hover:block" aria-label="Delete task">
                            ✕
                          </button>
                        )}
                      </div>
                      <div className="mt-2 flex items-center gap-2 pl-6 text-xs text-muted">
                        {t.assignee_id ? (
                          <span className="flex items-center gap-1.5">
                            <Avatar profile={profiles[t.assignee_id]} size={16} />
                            {profiles[t.assignee_id]?.full_name.split(" ")[0]}
                          </span>
                        ) : (
                          <span>Unassigned</span>
                        )}
                        {t.due_date && (
                          <span className={overdue ? "text-red-300" : ""}>
                            · Due {new Date(t.due_date + "T00:00").toLocaleDateString([], { month: "short", day: "numeric" })}
                          </span>
                        )}
                        {canEdit && (
                          <select
                            value={t.status}
                            onChange={(e) => update(t, { status: e.target.value as Task["status"] })}
                            className="ml-auto rounded-md border border-ink-600 bg-ink-900 px-1.5 py-0.5 text-[11px] text-mist outline-none"
                          >
                            {COLUMNS.map((c) => (
                              <option key={c.key} value={c.key}>{c.label}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
