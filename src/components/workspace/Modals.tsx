"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { dayLabel, timeOf } from "@/lib/format";
import type { Channel, Message, MyChannel, Profile } from "@/lib/types";
import Avatar from "./Avatar";
import { LockIcon, SearchIcon } from "./Sidebar";

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[10vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div
        className={`w-full ${wide ? "max-w-2xl" : "max-w-md"} animate-pop overflow-hidden rounded-2xl border border-ink-600 bg-ink-900 shadow-2xl`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-ink-700 px-5 py-4">
          <h2 className="text-lg font-bold text-white">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-muted hover:bg-ink-800 hover:text-white" aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-xl border border-ink-600 bg-ink-850 px-3.5 py-2.5 text-sm text-white placeholder:text-ink-500 outline-none focus:border-blush-300 focus:ring-4 focus:ring-blush-300/10";

// ---------- Create channel ----------
export function CreateChannelModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPrivate, setPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = name.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9_-]/g, "");
    if (!clean) return setError("Give your channel a name.");
    setBusy(true);
    const { data, error } = await supabase().rpc("create_channel", { p_name: clean, p_description: description.trim(), p_private: isPrivate });
    setBusy(false);
    if (error) return setError(error.message.includes("duplicate") ? "A channel with that name already exists." : error.message);
    onClose();
    await onCreated(data as string);
  }

  return (
    <Modal title="Create a channel" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-5">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-mist">Name</span>
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted">#</span>
            <input autoFocus className={`${inputCls} pl-8`} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. design-team" />
          </div>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-mist">
            Description <span className="text-muted">(optional)</span>
          </span>
          <input className={inputCls} value={description} maxLength={250} onChange={(e) => setDescription(e.target.value)} placeholder="What's this channel about?" />
        </label>
        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-ink-700 bg-ink-850 p-3.5">
          <span>
            <span className="flex items-center gap-1.5 text-sm font-medium text-white"><LockIcon /> Make private</span>
            <span className="block text-xs text-muted">Only people you add can see and join it.</span>
          </span>
          <input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} className="h-5 w-5 accent-[#f4a7c0]" />
        </label>
        {error && <p className="text-sm text-red-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-muted hover:text-white">Cancel</button>
          <button disabled={busy} className="rounded-lg bg-blush-300 px-5 py-2 text-sm font-semibold text-ink-950 hover:bg-blush-200 disabled:opacity-60">
            {busy ? "Creating…" : "Create"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- Browse channels ----------
export function BrowseChannelsModal({
  myIds,
  onClose,
  onOpen,
  onJoin,
}: {
  myIds: Set<string>;
  onClose: () => void;
  onOpen: (ch: Channel) => void;
  onJoin: (ch: Channel) => Promise<void>;
}) {
  const [list, setList] = useState<(Channel & { members: number })[] | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    (async () => {
      const sb = supabase();
      const { data } = await sb.from("channels").select("*").eq("is_dm", false).order("name");
      const chans = (data ?? []) as Channel[];
      const { data: mem } = await sb.from("channel_members").select("channel_id").in("channel_id", chans.map((c) => c.id));
      const counts: Record<string, number> = {};
      for (const m of mem ?? []) counts[m.channel_id] = (counts[m.channel_id] ?? 0) + 1;
      setList(chans.map((c) => ({ ...c, members: counts[c.id] ?? 0 })));
    })();
  }, []);

  const shown = (list ?? []).filter((c) => c.name.includes(q.toLowerCase()) || c.description.toLowerCase().includes(q.toLowerCase()));

  return (
    <Modal title="Browse channels" onClose={onClose} wide>
      <div className="p-5">
        <input autoFocus className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search channels" />
        <div className="mt-4 max-h-[50vh] space-y-1 overflow-y-auto">
          {list === null && <p className="py-6 text-center text-sm text-muted">Loading…</p>}
          {list !== null && shown.length === 0 && <p className="py-6 text-center text-sm text-muted">No channels found.</p>}
          {shown.map((c) => {
            const joined = myIds.has(c.id);
            return (
              <div key={c.id} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-ink-850">
                <button onClick={() => onOpen(c)} className="min-w-0 flex-1 text-left">
                  <p className="flex items-center gap-1.5 font-semibold text-white">
                    <span className="text-muted">{c.is_private ? <LockIcon /> : "#"}</span> {c.name}
                    {joined && <span className="ml-1 text-xs font-medium text-emerald-400">✓ Joined</span>}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {c.members} {c.members === 1 ? "member" : "members"}
                    {c.description && ` · ${c.description}`}
                  </p>
                </button>
                {joined ? (
                  <button onClick={() => onOpen(c)} className="rounded-lg border border-ink-600 px-3 py-1.5 text-xs text-mist hover:border-blush-300/50">
                    Open
                  </button>
                ) : (
                  <button onClick={() => void onJoin(c)} className="rounded-lg bg-blush-300 px-3 py-1.5 text-xs font-semibold text-ink-950 hover:bg-blush-200">
                    Join
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

// ---------- New direct message ----------
export function NewDMModal({
  me,
  profiles,
  online,
  onClose,
  onPick,
}: {
  me: Profile;
  profiles: Record<string, Profile>;
  online: Set<string>;
  onClose: () => void;
  onPick: (id: string) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const people = Object.values(profiles)
    .filter((p) => p.full_name.toLowerCase().includes(q.toLowerCase()) || p.username.includes(q.toLowerCase()))
    .sort((a, b) => Number(online.has(b.id)) - Number(online.has(a.id)) || a.full_name.localeCompare(b.full_name));

  return (
    <Modal title="New message" onClose={onClose}>
      <div className="p-5">
        <input autoFocus className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people by name or @username" />
        <div className="mt-4 max-h-[50vh] space-y-1 overflow-y-auto">
          {people.map((p) => (
            <button key={p.id} onClick={() => void onPick(p.id)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-ink-850">
              <Avatar profile={p} size={34} online={online.has(p.id)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-white">
                  {p.full_name} {p.id === me.id && <span className="text-muted">(you)</span>}
                </span>
                <span className="block truncate text-xs text-muted">@{p.username}{p.status && ` · ${p.status}`}</span>
              </span>
            </button>
          ))}
          {people.length === 0 && <p className="py-6 text-center text-sm text-muted">Nobody matches “{q}”.</p>}
        </div>
      </div>
    </Modal>
  );
}

// ---------- Profile ----------
const COLORS = ["#f4a7c0", "#d68aa8", "#b9789a", "#a78bfa", "#7dd3fc", "#86efac", "#fcd34d", "#fda4af"];
const STATUSES = ["🎯 Focusing", "💻 Coding", "📚 In class", "🍵 On a break", "🌴 Away"];

export function ProfileModal({ me, onClose }: { me: Profile; onClose: () => void }) {
  const [fullName, setFullName] = useState(me.full_name);
  const [status, setStatus] = useState(me.status);
  const [color, setColor] = useState(me.avatar_color);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!fullName.trim()) return setError("Name can't be empty.");
    setBusy(true);
    const { error } = await supabase().from("profiles").update({ full_name: fullName.trim(), status: status.trim(), avatar_color: color }).eq("id", me.id);
    setBusy(false);
    if (error) return setError(error.message);
    onClose();
  }

  return (
    <Modal title="Your profile" onClose={onClose}>
      <form onSubmit={save} className="space-y-4 p-5">
        <div className="flex items-center gap-4">
          <Avatar profile={{ ...me, full_name: fullName || me.username, avatar_color: color }} size={64} />
          <div>
            <p className="font-semibold text-white">@{me.username}</p>
            <div className="mt-2 flex gap-1.5">
              {COLORS.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setColor(c)}
                  className={`h-6 w-6 rounded-full transition ${color === c ? "ring-2 ring-white ring-offset-2 ring-offset-ink-900" : "hover:scale-110"}`}
                  style={{ background: c }}
                  aria-label={`Avatar color ${c}`}
                />
              ))}
            </div>
          </div>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-mist">Full name</span>
          <input className={inputCls} value={fullName} maxLength={60} onChange={(e) => setFullName(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-mist">Status</span>
          <input className={inputCls} value={status} maxLength={60} onChange={(e) => setStatus(e.target.value)} placeholder="What are you up to?" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <button type="button" key={s} onClick={() => setStatus(s)} className="rounded-full border border-ink-600 px-2.5 py-1 text-xs text-mist hover:border-blush-300/50">
                {s}
              </button>
            ))}
            {status && (
              <button type="button" onClick={() => setStatus("")} className="rounded-full px-2.5 py-1 text-xs text-muted hover:text-white">
                Clear
              </button>
            )}
          </div>
        </label>
        {error && <p className="text-sm text-red-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-muted hover:text-white">Cancel</button>
          <button disabled={busy} className="rounded-lg bg-blush-300 px-5 py-2 text-sm font-semibold text-ink-950 hover:bg-blush-200 disabled:opacity-60">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------- Search ----------
export function SearchModal({
  profiles,
  channels,
  onClose,
  onGo,
}: {
  profiles: Record<string, Profile>;
  channels: MyChannel[];
  onClose: () => void;
  onGo: (channelId: string) => void;
}) {
  const [q, setQ] = useState("");
  const [found, setResults] = useState<{ term: string; rows: Message[] } | null>(null);
  const results = q.trim().length < 2 ? null : found && found.term === q.trim() ? found.rows : found?.rows ?? null;

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const t = setTimeout(async () => {
      const safe = term.replace(/[%_\\]/g, (c) => `\\${c}`);
      const { data } = await supabase()
        .from("messages")
        .select("*")
        .in("channel_id", channels.map((c) => c.id))
        .ilike("content", `%${safe}%`)
        .order("created_at", { ascending: false })
        .limit(30);
      setResults({ term, rows: (data ?? []) as Message[] });
    }, 250);
    return () => clearTimeout(t);
  }, [q, channels]);

  const chanName = (id: string) => {
    const c = channels.find((x) => x.id === id);
    if (!c) return "";
    return c.is_dm ? `DM with ${profiles[c.dmUserId ?? ""]?.full_name ?? "someone"}` : `#${c.name}`;
  };

  return (
    <Modal title="Search messages" onClose={onClose} wide>
      <div className="p-5">
        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"><SearchIcon /></span>
          <input autoFocus className={`${inputCls} pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search across your channels and DMs" />
        </div>
        <div className="mt-4 max-h-[55vh] space-y-1 overflow-y-auto">
          {results === null && <p className="py-6 text-center text-sm text-muted">Type at least 2 characters.</p>}
          {results?.length === 0 && <p className="py-6 text-center text-sm text-muted">No messages match “{q}”.</p>}
          {results?.map((m) => (
            <button key={m.id} onClick={() => onGo(m.channel_id)} className="flex w-full gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-ink-850">
              <Avatar profile={profiles[m.user_id]} size={32} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2 text-xs text-muted">
                  <span className="text-sm font-semibold text-white">{profiles[m.user_id]?.full_name}</span>
                  {chanName(m.channel_id)} · {dayLabel(m.created_at)} {timeOf(m.created_at)}
                </span>
                <span className="line-clamp-2 block text-sm text-mist">{highlight(m.content, q.trim())}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function highlight(text: string, term: string) {
  if (!term) return text;
  const i = text.toLowerCase().indexOf(term.toLowerCase());
  if (i === -1) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-blush-300/30 px-0.5 text-white">{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  );
}
