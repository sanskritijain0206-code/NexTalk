"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { dayLabel, sameDay } from "@/lib/format";
import type { Attachment, Channel, Message, Profile, Reaction } from "@/lib/types";
import Avatar from "./Avatar";
import Composer, { type ComposerApi } from "./Composer";
import { CatchUpPanel, SmartReplies, Sparkle, TaskDialog } from "./AIPanels";
import type { TaskDraft } from "@/lib/ai";
import MessageItem from "./MessageItem";
import TasksPanel from "./TasksPanel";
import DetailsPanel from "./DetailsPanel";
import { LockIcon } from "./Sidebar";
import { HuddleBanner } from "./Huddle";
import type { HuddleEngine } from "@/lib/huddle";

const PAGE = 50;

type Props = {
  channel: Channel;
  me: Profile;
  profiles: Record<string, Profile>;
  online: Set<string>;
  isMember: boolean;
  dmUserId?: string;
  onJoin: () => Promise<void>;
  onLeave: () => Promise<void>;
  onMarkRead: () => void;
  onOpenDM: (userId: string) => Promise<void>;
  onMenu: () => void;
  huddle: HuddleEngine;
  onShowHuddle: () => void;
};

type Panel = "thread" | "tasks" | "details" | "ai" | null;

export default function ChannelView(props: Props) {
  const { channel, me, profiles, online, isMember, dmUserId, onJoin, onLeave, onMarkRead, onOpenDM, onMenu, huddle, onShowHuddle } = props;
  const sb = supabase();

  const [messages, setMessages] = useState<Message[]>([]);
  const [replies, setReplies] = useState<Message[]>([]); // every reply in this channel's loaded threads
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [newBelow, setNewBelow] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  // AI
  const [since] = useState(() => ("last_read_at" in channel ? (channel as { last_read_at: string }).last_read_at : new Date(0).toISOString()));
  const [aiThread, setAiThread] = useState<string | null>(null);
  const [taskSource, setTaskSource] = useState<{ messageId?: string; draft?: TaskDraft } | null>(null);
  const [replyFor, setReplyFor] = useState<{ id: string; author: string; inThread: boolean } | null>(null);
  const [toast, setToast] = useState("");
  const composerApi = useRef<ComposerApi>(null);
  const threadComposerApi = useRef<ComposerApi>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const room = useRef<RealtimeChannel | null>(null);
  const prevHeight = useRef<number | null>(null);
  const markReadRef = useRef(onMarkRead);
  useEffect(() => {
    markReadRef.current = onMarkRead;
  });

  const dmPartner = channel.is_dm ? profiles[dmUserId ?? ""] : undefined;
  const title = channel.is_dm ? dmPartner?.full_name ?? "Direct message" : channel.name;
  const usernames = useMemo(() => new Set(Object.values(profiles).map((p) => p.username)), [profiles]);

  // ---------- data ----------
  const loadReactionsFor = useCallback(
    async (ids: string[]) => {
      if (!ids.length) return;
      const { data } = await sb.from("reactions").select("*").in("message_id", ids);
      setReactions((prev) => {
        const keep = prev.filter((r) => !ids.includes(r.message_id));
        return [...keep, ...((data ?? []) as Reaction[])];
      });
    },
    [sb],
  );

  const loadRepliesFor = useCallback(
    async (parentIds: string[]) => {
      if (!parentIds.length) return [] as Message[];
      const { data } = await sb.from("messages").select("*").in("parent_id", parentIds).order("created_at");
      const rows = (data ?? []) as Message[];
      setReplies((prev) => {
        const keep = prev.filter((r) => !parentIds.includes(r.parent_id ?? ""));
        return [...keep, ...rows];
      });
      return rows;
    },
    [sb],
  );

  const loadPage = useCallback(
    async (before?: string) => {
      let q = sb.from("messages").select("*").eq("channel_id", channel.id).is("parent_id", null).order("created_at", { ascending: false }).limit(PAGE);
      if (before) q = q.lt("created_at", before);
      const { data, error } = await q;
      if (error) {
        setError(error.message);
        return;
      }
      const page = ((data ?? []) as Message[]).reverse();
      setHasMore(page.length === PAGE);
      setMessages((prev) => (before ? [...page, ...prev] : page));
      const rep = await loadRepliesFor(page.map((m) => m.id));
      await loadReactionsFor([...page.map((m) => m.id), ...rep.map((r) => r.id)]);
    },
    [sb, channel.id, loadRepliesFor, loadReactionsFor],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadPage();
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadPage]);

  useEffect(() => {
    if (isMember) markReadRef.current();
  }, [channel.id, isMember]);

  // ---------- realtime ----------
  useEffect(() => {
    const upsert = (list: Message[], m: Message) => {
      const i = list.findIndex((x) => x.id === m.id);
      if (i === -1) return [...list, m].sort((a, b) => a.created_at.localeCompare(b.created_at));
      const copy = list.slice();
      copy[i] = m;
      return copy;
    };

    const rt = sb
      .channel(`room:${channel.id}`, { config: { broadcast: { self: false } } })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `channel_id=eq.${channel.id}` }, (p) => {
        const m = p.new as Message;
        if (m.parent_id) setReplies((prev) => upsert(prev, m));
        else {
          setMessages((prev) => upsert(prev, m));
          if (!stick.current && m.user_id !== me.id) setNewBelow(true);
          if (document.visibilityState === "visible") markReadRef.current();
        }
        setTyping((t) => {
          const c = { ...t };
          delete c[m.user_id];
          return c;
        });
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `channel_id=eq.${channel.id}` }, (p) => {
        const m = p.new as Message;
        if (m.parent_id) setReplies((prev) => prev.map((x) => (x.id === m.id ? m : x)));
        else setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, (p) => {
        const id = (p.old as Partial<Message>).id;
        if (!id) return;
        setMessages((prev) => prev.filter((x) => x.id !== id));
        setReplies((prev) => prev.filter((x) => x.id !== id && x.parent_id !== id));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "reactions" }, (p) => {
        const r = p.new as Reaction;
        setReactions((prev) =>
          prev.some((x) => x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji) ? prev : [...prev, r],
        );
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "reactions" }, (p) => {
        const r = p.old as Reaction;
        setReactions((prev) => prev.filter((x) => !(x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji)));
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const uid = payload?.user_id as string | undefined;
        if (uid && uid !== me.id) setTyping((t) => ({ ...t, [uid]: Date.now() }));
      })
      .subscribe();
    room.current = rt;

    const tick = setInterval(() => {
      setTyping((t) => {
        const now = Date.now();
        const next = Object.fromEntries(Object.entries(t).filter(([, at]) => now - at < 4000));
        return Object.keys(next).length === Object.keys(t).length ? t : next;
      });
    }, 1000);

    return () => {
      clearInterval(tick);
      room.current = null;
      void sb.removeChannel(rt);
    };
  }, [sb, channel.id, me.id]);

  // ---------- scrolling ----------
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (prevHeight.current !== null) {
      // Older messages were prepended: keep the view where it was.
      el.scrollTop = el.scrollHeight - prevHeight.current;
      prevHeight.current = null;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, replies, reactions, loading]);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (stick.current) setNewBelow(false);
  }

  function jumpToBottom() {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    setNewBelow(false);
  }

  async function loadOlder() {
    if (!messages.length) return;
    prevHeight.current = scroller.current?.scrollHeight ?? null;
    await loadPage(messages[0].created_at);
  }

  // ---------- actions ----------
  const send = useCallback(
    async (content: string, attachment: Attachment | null, parentId: string | null = null) => {
      setError("");
      const { data, error } = await sb
        .from("messages")
        .insert({ channel_id: channel.id, user_id: me.id, content, attachment, parent_id: parentId })
        .select()
        .single();
      if (error) {
        setError(error.message);
        throw error;
      }
      const m = data as Message;
      if (m.parent_id) setReplies((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      else {
        stick.current = true;
        setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      }
    },
    [sb, channel.id, me.id],
  );

  const sendTyping = useCallback(() => {
    void room.current?.send({ type: "broadcast", event: "typing", payload: { user_id: me.id } });
  }, [me.id]);

  const toggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      const mine = reactions.find((r) => r.message_id === messageId && r.user_id === me.id && r.emoji === emoji);
      if (mine) {
        setReactions((prev) => prev.filter((r) => r !== mine));
        await sb.from("reactions").delete().match({ message_id: messageId, user_id: me.id, emoji });
      } else {
        const r: Reaction = { message_id: messageId, user_id: me.id, emoji, created_at: new Date().toISOString() };
        setReactions((prev) => [...prev, r]);
        const { error } = await sb.from("reactions").insert({ message_id: messageId, user_id: me.id, emoji });
        if (error) {
          setReactions((prev) => prev.filter((x) => x !== r));
          setError(error.message);
        }
      }
    },
    [sb, reactions, me.id],
  );

  const editMessage = useCallback(
    async (id: string, content: string) => {
      const { error } = await sb.from("messages").update({ content, edited_at: new Date().toISOString() }).eq("id", id);
      if (error) setError(error.message);
      else {
        const patch = (m: Message) => (m.id === id ? { ...m, content, edited_at: new Date().toISOString() } : m);
        setMessages((prev) => prev.map(patch));
        setReplies((prev) => prev.map(patch));
      }
    },
    [sb],
  );

  const deleteMessage = useCallback(
    async (id: string) => {
      if (!confirm("Delete this message? This can't be undone.")) return;
      const { error } = await sb.from("messages").delete().eq("id", id);
      if (error) return setError(error.message);
      setMessages((prev) => prev.filter((m) => m.id !== id));
      setReplies((prev) => prev.filter((m) => m.id !== id && m.parent_id !== id));
      if (threadId === id) {
        setThreadId(null);
        setPanel(null);
      }
    },
    [sb, threadId],
  );

  const watchingHuddle = huddle.channelId === channel.id;
  const inThisHuddle = watchingHuddle && huddle.joined;
  const huddleCount = watchingHuddle ? huddle.members.length : 0;

  async function startHuddle() {
    if (huddle.joined) {
      onShowHuddle();
      if (inThisHuddle) return;
      if (!confirm("Leave your current huddle and join this one?")) return;
      await huddle.leave();
    }
    if (huddle.channelId !== channel.id) return;
    const first = huddle.members.length === 0;
    onShowHuddle();
    await huddle.join();
    if (first && isMember) await send("📞 Started a huddle. Click **Join** at the top of the channel to hop in.", null).catch(() => {});
  }

  function showToast(t: string) {
    setToast(t);
    setTimeout(() => setToast(""), 3500);
  }

  function openCatchUp(threadId: string | null = null) {
    setAiThread(threadId);
    setPanel("ai");
  }

  function suggestReplies(id: string) {
    const m = messages.find((x) => x.id === id) ?? replies.find((x) => x.id === id);
    if (!m) return;
    setReplyFor({ id, author: profiles[m.user_id]?.full_name.split(" ")[0] ?? "them", inThread: Boolean(m.parent_id) });
  }

  function openThread(id: string) {
    setThreadId(id);
    setPanel("thread");
    void loadReactionsFor(replies.filter((r) => r.parent_id === id).map((r) => r.id));
  }

  // ---------- derived ----------
  const reactionsByMsg = useMemo(() => {
    const map: Record<string, Reaction[]> = {};
    for (const r of reactions) (map[r.message_id] ??= []).push(r);
    return map;
  }, [reactions]);

  const repliesByParent = useMemo(() => {
    const map: Record<string, Message[]> = {};
    for (const r of replies) if (r.parent_id) (map[r.parent_id] ??= []).push(r);
    return map;
  }, [replies]);

  const typers = Object.keys(typing)
    .map((id) => profiles[id]?.full_name?.split(" ")[0])
    .filter(Boolean) as string[];

  const threadRoot = threadId ? messages.find((m) => m.id === threadId) : undefined;
  const placeholder = channel.is_dm ? `Message ${dmPartner?.full_name ?? ""}` : `Message #${channel.name}`;

  const itemProps = {
    me,
    profiles,
    usernames,
    reactionsByMsg,
    onReact: toggleReaction,
    onEdit: editMessage,
    onDelete: deleteMessage,
    onSuggestReplies: isMember ? suggestReplies : undefined,
    onMakeTask: isMember && !channel.is_dm ? (id: string) => setTaskSource({ messageId: id }) : undefined,
  };

  const newSince = messages.filter((m) => m.created_at > since && m.user_id !== me.id).length;
  const lastTop = messages[messages.length - 1];
  const canSuggest = isMember && lastTop && lastTop.user_id !== me.id && Boolean(lastTop.content);

  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="flex items-center gap-3 border-b border-ink-700 bg-ink-900/60 px-4 py-3 backdrop-blur">
          <button onClick={onMenu} className="rounded-lg p-1.5 text-muted hover:bg-ink-800 hover:text-white md:hidden" aria-label="Open menu">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 truncate font-bold text-white">
              {channel.is_dm ? (
                <Avatar profile={dmPartner} size={24} online={online.has(dmUserId ?? "")} />
              ) : channel.is_private ? (
                <span className="text-muted"><LockIcon /></span>
              ) : (
                <span className="text-muted">#</span>
              )}
              <span className="truncate">{title}</span>
            </h1>
            <p className="truncate text-xs text-muted">
              {channel.is_dm
                ? dmPartner?.status || `@${dmPartner?.username ?? ""}`
                : channel.description || "No description yet"}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => (panel === "ai" && !aiThread ? setPanel(null) : openCatchUp(null))}
              title="Summarise this conversation with AI"
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition ${
                panel === "ai" && !aiThread ? "bg-blush-300 text-ink-950" : "bg-blush-300/10 text-blush-100 hover:bg-blush-300/20"
              }`}
            >
              <Sparkle /> <span className="hidden lg:inline">Catch me up</span>
            </button>
            <HeaderButton
              onClick={() => void startHuddle()}
              title={inThisHuddle ? "Open huddle" : huddleCount ? "Join the huddle" : "Start a video huddle"}
              label={inThisHuddle ? "In huddle" : huddleCount ? `Join huddle (${huddleCount})` : "Huddle"}
              active={inThisHuddle}
            >
              <path d="M15 10l5-3v10l-5-3M4 6h11v12H4z" />
            </HeaderButton>
            {!channel.is_dm && (
              <HeaderButton onClick={() => setPanel(panel === "tasks" ? null : "tasks")} title="Tasks" label="Tasks" active={panel === "tasks"}>
                <path d="M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
              </HeaderButton>
            )}
            <HeaderButton onClick={() => setPanel(panel === "details" ? null : "details")} title="Details and members" label="Details" active={panel === "details"}>
              <path d="M12 16v-4M12 8h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z" />
            </HeaderButton>
          </div>
        </header>
        {watchingHuddle && <HuddleBanner engine={huddle} profiles={profiles} onJoin={() => void startHuddle()} />}
        {newSince >= 3 && panel !== "ai" && (
          <button
            onClick={() => openCatchUp(null)}
            className="flex animate-pop items-center gap-2 border-b border-blush-300/20 bg-blush-300/10 px-4 py-2 text-left text-sm text-blush-50 hover:bg-blush-300/15"
          >
            <span className="text-blush-300"><Sparkle /></span>
            You have <span className="font-semibold text-white">{newSince} new messages</span> here. Catch me up in one click
            <span className="ml-auto text-xs font-semibold text-blush-200">Summarise →</span>
          </button>
        )}

        {/* Messages */}
        <div ref={scroller} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <div className="space-y-5 p-6">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex animate-pulse gap-3">
                  <div className="h-9 w-9 rounded-lg bg-ink-800" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-32 rounded bg-ink-800" />
                    <div className="h-3 w-2/3 rounded bg-ink-800" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="pb-4">
              {hasMore ? (
                <div className="py-4 text-center">
                  <button onClick={loadOlder} className="rounded-full border border-ink-600 px-4 py-1.5 text-xs text-muted hover:border-blush-300/40 hover:text-white">
                    Load older messages
                  </button>
                </div>
              ) : (
                <Intro channel={channel} partner={dmPartner} isSelf={dmUserId === me.id} />
              )}
              {messages.map((m, i) => {
                const prev = messages[i - 1];
                const newDay = !prev || !sameDay(prev.created_at, m.created_at);
                const compact =
                  !newDay &&
                  prev.user_id === m.user_id &&
                  new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60 * 1000;
                return (
                  <div key={m.id}>
                    {newDay && (
                      <div className="relative my-4 flex items-center px-4">
                        <div className="h-px flex-1 bg-ink-700" />
                        <span className="mx-3 rounded-full border border-ink-700 bg-ink-900 px-3 py-0.5 text-xs font-medium text-muted">
                          {dayLabel(m.created_at)}
                        </span>
                        <div className="h-px flex-1 bg-ink-700" />
                      </div>
                    )}
                    <MessageItem {...itemProps} message={m} compact={compact} replies={repliesByParent[m.id] ?? []} onThread={() => openThread(m.id)} />
                  </div>
                );
              })}
            </div>
          )}
          {newBelow && (
            <button
              onClick={jumpToBottom}
              className="sticky bottom-3 left-1/2 z-10 -translate-x-1/2 animate-pop rounded-full bg-blush-300 px-4 py-1.5 text-xs font-semibold text-ink-950 shadow-lg"
            >
              New messages ↓
            </button>
          )}
        </div>

        {/* Composer */}
        <div className="px-4 pb-4">
          <div className="h-5 px-1 text-xs text-muted">
            {typers.length > 0 && (
              <span className="flex items-center gap-1.5">
                <span className="flex gap-0.5">
                  <span className="typing-dot h-1 w-1 rounded-full bg-blush-300" />
                  <span className="typing-dot h-1 w-1 rounded-full bg-blush-300" />
                  <span className="typing-dot h-1 w-1 rounded-full bg-blush-300" />
                </span>
                {typers.length === 1 ? `${typers[0]} is typing…` : `${typers.slice(0, 2).join(" and ")}${typers.length > 2 ? " and others" : ""} are typing…`}
              </span>
            )}
          </div>
          {error && (
            <p className="mb-2 flex items-center justify-between rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm text-red-300">
              {error}
              <button onClick={() => setError("")} className="ml-3 text-red-200">✕</button>
            </p>
          )}
          {isMember && replyFor && !replyFor.inThread && (
            <SmartReplies
              key={replyFor.id}
              messageId={replyFor.id}
              author={replyFor.author}
              onPick={(t) => {
                composerApi.current?.setText(t);
                setReplyFor(null);
              }}
              onClose={() => setReplyFor(null)}
            />
          )}
          {isMember && !replyFor && canSuggest && (
            <button
              onClick={() => suggestReplies(lastTop.id)}
              className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-blush-300/30 px-3 py-1 text-xs text-blush-200 hover:bg-blush-300/10"
            >
              <Sparkle size={12} /> Suggest replies to {profiles[lastTop.user_id]?.full_name.split(" ")[0] ?? "them"}
            </button>
          )}
          {isMember ? (
            <Composer apiRef={composerApi} me={me} profiles={profiles} placeholder={placeholder} onSend={(c, a) => send(c, a)} onTyping={sendTyping} />
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-ink-600 bg-ink-900 px-4 py-5 text-center sm:flex-row sm:justify-between sm:text-left">
              <p className="text-sm text-mist">
                You&apos;re viewing <span className="font-semibold text-white">#{channel.name}</span>. Join to send messages.
              </p>
              <button
                disabled={joining}
                onClick={async () => {
                  setJoining(true);
                  try {
                    await onJoin();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Could not join");
                  } finally {
                    setJoining(false);
                  }
                }}
                className="rounded-lg bg-blush-300 px-5 py-2 text-sm font-semibold text-ink-950 hover:bg-blush-200 disabled:opacity-60"
              >
                {joining ? "Joining…" : "Join channel"}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Right panel */}
      {panel && (
        <aside className="fixed inset-0 z-40 flex w-full flex-col border-l border-ink-700 bg-ink-900 sm:static sm:z-auto sm:w-[380px] sm:shrink-0">
          {panel === "thread" && threadRoot && (
            <>
              <PanelHeader title="Thread" subtitle={channel.is_dm ? title : `#${channel.name}`} onClose={() => setPanel(null)} />
              {(repliesByParent[threadRoot.id] ?? []).length >= 2 && (
                <button
                  onClick={() => openCatchUp(threadRoot.id)}
                  className="mx-4 mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-blush-300/10 py-1.5 text-xs font-medium text-blush-100 hover:bg-blush-300/20"
                >
                  <Sparkle size={12} /> Summarise this thread
                </button>
              )}
              <div className="flex-1 overflow-y-auto pb-4">
                <MessageItem {...itemProps} message={threadRoot} compact={false} replies={[]} inThread />
                <div className="my-2 flex items-center gap-3 px-4 text-xs text-muted">
                  <span>{(repliesByParent[threadRoot.id] ?? []).length} {(repliesByParent[threadRoot.id] ?? []).length === 1 ? "reply" : "replies"}</span>
                  <div className="h-px flex-1 bg-ink-700" />
                </div>
                {(repliesByParent[threadRoot.id] ?? []).map((r) => (
                  <MessageItem key={r.id} {...itemProps} message={r} compact={false} replies={[]} inThread />
                ))}
              </div>
              {isMember && (
                <div className="p-4">
                  {replyFor?.inThread && (
                    <SmartReplies
                      key={replyFor.id}
                      messageId={replyFor.id}
                      author={replyFor.author}
                      onPick={(t) => {
                        threadComposerApi.current?.setText(t);
                        setReplyFor(null);
                      }}
                      onClose={() => setReplyFor(null)}
                    />
                  )}
                  <Composer apiRef={threadComposerApi} me={me} profiles={profiles} placeholder="Reply…" onSend={(c, a) => send(c, a, threadRoot.id)} onTyping={sendTyping} small />
                </div>
              )}
            </>
          )}
          {panel === "thread" && !threadRoot && (
            <PanelHeader title="Thread" subtitle="This message is no longer available" onClose={() => setPanel(null)} />
          )}
          {panel === "ai" && (
            <>
              <PanelHeader
                title={aiThread ? "Thread summary" : "Catch me up"}
                subtitle={aiThread ? "AI summary of the thread" : channel.is_dm ? title : `#${channel.name}`}
                onClose={() => (aiThread ? setPanel("thread") : setPanel(null))}
              />
              <CatchUpPanel
                key={`${aiThread ?? "channel"}`}
                channelId={channel.id}
                since={since}
                threadId={aiThread}
                profiles={profiles}
                canAddTasks={isMember && !channel.is_dm}
                onAddTask={(draft) => setTaskSource({ draft })}
              />
            </>
          )}
          {panel === "tasks" && (
            <>
              <PanelHeader title="Tasks" subtitle={`#${channel.name}`} onClose={() => setPanel(null)} />
              <TasksPanel channelId={channel.id} me={me} profiles={profiles} canEdit={isMember} />
            </>
          )}
          {panel === "details" && (
            <>
              <PanelHeader title="Details" subtitle={channel.is_dm ? title : `#${channel.name}`} onClose={() => setPanel(null)} />
              <DetailsPanel channel={channel} me={me} profiles={profiles} online={online} isMember={isMember} onLeave={onLeave} onOpenDM={onOpenDM} />
            </>
          )}
        </aside>
      )}

      {taskSource && (
        <TaskDialog
          channelId={channel.id}
          me={me}
          profiles={profiles}
          source={taskSource}
          onClose={() => setTaskSource(null)}
          onAdded={() => {
            setTaskSource(null);
            showToast("Added to Tasks ✓");
          }}
        />
      )}
      {toast && (
        <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 animate-pop items-center gap-3 rounded-xl border border-blush-300/40 bg-ink-800 px-4 py-2.5 text-sm text-white shadow-2xl">
          {toast}
          {toast.startsWith("Added to Tasks") && (
            <button onClick={() => setPanel("tasks")} className="font-semibold text-blush-300 hover:underline">
              Open board
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Intro({ channel, partner, isSelf }: { channel: Channel; partner?: Profile; isSelf: boolean }) {
  return (
    <div className="px-6 pb-4 pt-10">
      {channel.is_dm ? (
        <>
          <Avatar profile={partner} size={64} />
          <h2 className="mt-4 text-2xl font-bold text-white">{partner?.full_name}</h2>
          <p className="mt-1 text-sm text-muted">
            {isSelf
              ? "This is your space. Draft messages, make to-do lists or keep links handy."
              : `This is the very beginning of your direct message history with @${partner?.username}.`}
          </p>
        </>
      ) : (
        <>
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-blush-300/15 text-3xl font-bold text-blush-200">#</div>
          <h2 className="mt-4 text-2xl font-bold text-white">Welcome to #{channel.name}</h2>
          <p className="mt-1 text-sm text-muted">
            This is the start of the <span className="text-blush-200">#{channel.name}</span> channel. {channel.description}
          </p>
        </>
      )}
    </div>
  );
}

function HeaderButton({ onClick, title, label, active, children }: { onClick: () => void; title: string; label: string; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition ${
        active ? "bg-blush-300/15 text-blush-100" : "text-muted hover:bg-ink-800 hover:text-white"
      }`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
      <span className="hidden lg:inline">{label}</span>
    </button>
  );
}

function PanelHeader({ title, subtitle, onClose }: { title: string; subtitle: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between border-b border-ink-700 px-4 py-3">
      <div>
        <p className="font-bold text-white">{title}</p>
        <p className="text-xs text-muted">{subtitle}</p>
      </div>
      <button onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-ink-800 hover:text-white" aria-label="Close panel">
        ✕
      </button>
    </div>
  );
}
