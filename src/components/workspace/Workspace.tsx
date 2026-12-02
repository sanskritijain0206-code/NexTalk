"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { isConfigured, supabase } from "@/lib/supabase";
import type { Channel, Message, MyChannel, Profile } from "@/lib/types";
import Sidebar from "./Sidebar";
import ChannelView from "./ChannelView";
import { HuddleAudio, HuddleRoom, useHuddle } from "./Huddle";
import { AskModal } from "./AIPanels";
import { BrowseChannelsModal, CreateChannelModal, NewDMModal, ProfileModal, SearchModal } from "./Modals";

export type ModalName = "create" | "browse" | "dm" | "profile" | "search" | "ask" | null;

export default function Workspace() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [channels, setChannels] = useState<MyChannel[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Channel | null>(null); // a public channel opened without joining
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<ModalName>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [loadError, setError] = useState("");
  const error = isConfigured ? loadError : "NexTalk isn't connected to its database yet.";
  const activeRef = useRef<string | null>(null);
  const profilesRef = useRef(profiles);
  useEffect(() => {
    activeRef.current = activeId;
    profilesRef.current = profiles;
  });

  const me = userId ? profiles[userId] : undefined;
  const huddle = useHuddle(userId ?? "", activeId);
  const [huddleMin, setHuddleMin] = useState(false);

  // ---------- loaders ----------
  const loadProfiles = useCallback(async () => {
    const { data, error } = await supabase().from("profiles").select("*").order("full_name");
    if (error) throw error;
    setProfiles(Object.fromEntries((data as Profile[]).map((p) => [p.id, p])));
  }, []);

  const loadChannels = useCallback(async (uid: string) => {
    const sb = supabase();
    const { data, error } = await sb
      .from("channel_members")
      .select("last_read_at, channels(*)")
      .eq("user_id", uid);
    if (error) throw error;
    const rows = (data ?? []) as unknown as { last_read_at: string; channels: Channel | null }[];
    const list: MyChannel[] = rows
      .filter((r) => r.channels)
      .map((r) => ({ ...(r.channels as Channel), last_read_at: r.last_read_at, unread: 0 }));

    // Who is on the other side of each DM?
    const dmIds = list.filter((c) => c.is_dm).map((c) => c.id);
    if (dmIds.length) {
      const { data: members } = await sb.from("channel_members").select("channel_id, user_id").in("channel_id", dmIds);
      for (const c of list.filter((c) => c.is_dm)) {
        const others = (members ?? []).filter((m) => m.channel_id === c.id && m.user_id !== uid);
        c.dmUserId = others[0]?.user_id ?? uid;
      }
    }

    // Unread counts (top-level messages from others since I last read).
    await Promise.all(
      list.map(async (c) => {
        const { count } = await sb
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("channel_id", c.id)
          .is("parent_id", null)
          .neq("user_id", uid)
          .gt("created_at", c.last_read_at);
        c.unread = count ?? 0;
      }),
    );

    list.sort((a, b) => a.name.localeCompare(b.name));
    setChannels(list);
    return list;
  }, []);

  // ---------- boot ----------
  useEffect(() => {
    if (!isConfigured) return;
    const sb = supabase();
    let cancelled = false;

    (async () => {
      const { data } = await sb.auth.getSession();
      const session = data.session;
      if (!session) {
        router.replace("/login");
        return;
      }
      const uid = session.user.id;
      try {
        await loadProfiles();
        const list = await loadChannels(uid);
        if (cancelled) return;
        setUserId(uid);
        const saved = typeof window !== "undefined" ? localStorage.getItem("nextalk:last") : null;
        const start = list.find((c) => c.id === saved) ?? list.find((c) => c.name === "general") ?? list[0];
        setActiveId(start?.id ?? null);
        setReady(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load your workspace.");
      }
    })();

    const { data: sub } = sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") router.replace("/login");
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [loadChannels, loadProfiles, router]);

  // ---------- realtime: workspace-wide ----------
  useEffect(() => {
    if (!userId) return;
    const sb = supabase();
    // Desktop notification for messages in other channels (if the user allowed it).
    const notify = (m: Message) => {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      const who = profilesRef.current[m.user_id]?.full_name ?? "Someone";
      new Notification(`${who} on NexTalk`, { body: m.content || "Sent a file", icon: "/logo.svg" });
    };
    const rt: RealtimeChannel = sb
      .channel("workspace")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload) => {
        const m = payload.new as Message;
        if (m.parent_id || m.user_id === userId) return;
        setChannels((prev) => {
          if (!prev.some((c) => c.id === m.channel_id)) {
            // Probably a brand-new DM to me: refresh the list.
            void loadChannels(userId);
            return prev;
          }
          if (m.channel_id === activeRef.current && document.visibilityState === "visible") return prev;
          return prev.map((c) => (c.id === m.channel_id ? { ...c, unread: c.unread + 1 } : c));
        });
        if (m.channel_id !== activeRef.current || document.visibilityState !== "visible") notify(m);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "channel_members", filter: `user_id=eq.${userId}` }, () => {
        void loadChannels(userId);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, (payload) => {
        const p = payload.new as Profile;
        if (p?.id) setProfiles((prev) => ({ ...prev, [p.id]: p }));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "channels" }, (payload) => {
        const ch = payload.new as Channel;
        setChannels((prev) => prev.map((c) => (c.id === ch.id ? { ...c, ...ch } : c)));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "channels" }, () => {
        void loadChannels(userId);
      })
      .subscribe();

    const presence = sb.channel("presence:workspace", { config: { presence: { key: userId } } });
    presence
      .on("presence", { event: "sync" }, () => {
        setOnline(new Set(Object.keys(presence.presenceState())));
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") await presence.track({ at: new Date().toISOString() });
      });

    return () => {
      void sb.removeChannel(rt);
      void sb.removeChannel(presence);
    };
  }, [userId, loadChannels]);

  // ---------- actions ----------
  const openChannel = useCallback((id: string) => {
    setPreview(null);
    setActiveId(id);
    setSidebarOpen(false);
    localStorage.setItem("nextalk:last", id);
    setChannels((prev) => prev.map((c) => (c.id === id ? { ...c, unread: 0 } : c)));
  }, []);

  const markRead = useCallback(
    async (id: string) => {
      if (!userId) return;
      setChannels((prev) => prev.map((c) => (c.id === id ? { ...c, unread: 0 } : c)));
      await supabase()
        .from("channel_members")
        .update({ last_read_at: new Date().toISOString() })
        .eq("channel_id", id)
        .eq("user_id", userId);
    },
    [userId],
  );

  const joinChannel = useCallback(
    async (ch: Channel) => {
      if (!userId) return;
      const { error } = await supabase().from("channel_members").insert({ channel_id: ch.id, user_id: userId });
      if (error && !error.message.includes("duplicate")) throw error;
      await loadChannels(userId);
      openChannel(ch.id);
    },
    [userId, loadChannels, openChannel],
  );

  const leaveChannel = useCallback(
    async (ch: Channel) => {
      if (!userId) return;
      await supabase().from("channel_members").delete().eq("channel_id", ch.id).eq("user_id", userId);
      const list = await loadChannels(userId);
      const next = list.find((c) => c.name === "general") ?? list[0];
      if (next) openChannel(next.id);
    },
    [userId, loadChannels, openChannel],
  );

  const openDM = useCallback(
    async (otherId: string) => {
      if (!userId) return;
      const { data, error } = await supabase().rpc("get_or_create_dm", { other: otherId });
      if (error) throw error;
      await loadChannels(userId);
      openChannel(data as string);
    },
    [userId, loadChannels, openChannel],
  );

  const previewChannel = useCallback(
    (ch: Channel) => {
      const mine = channels.find((c) => c.id === ch.id);
      if (mine) return openChannel(ch.id);
      setPreview(ch);
      setActiveId(ch.id);
      setSidebarOpen(false);
    },
    [channels, openChannel],
  );

  const signOut = useCallback(async () => {
    await supabase().auth.signOut();
    localStorage.removeItem("nextalk:last");
    router.replace("/login");
  }, [router]);

  const active: MyChannel | Channel | null = useMemo(
    () => channels.find((c) => c.id === activeId) ?? (preview?.id === activeId ? preview : null),
    [channels, activeId, preview],
  );
  const isMember = channels.some((c) => c.id === activeId);

  // ---------- keyboard shortcuts ----------
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setModal("search");
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setModal("ask");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------- render ----------
  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-ink-700 bg-ink-900 p-8 text-center">
          <p className="text-lg font-semibold text-white">Something went wrong</p>
          <p className="mt-2 text-sm text-muted">{error}</p>
          <button onClick={() => location.reload()} className="mt-6 rounded-lg bg-blush-300 px-4 py-2 font-semibold text-ink-950">
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!ready || !me) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="" className="h-14 w-14 animate-pulse" />
        <p className="text-sm text-muted">Loading your workspace…</p>
      </div>
    );
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-ink-950">
      <Sidebar
        me={me}
        profiles={profiles}
        channels={channels}
        activeId={activeId}
        online={online}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onOpen={openChannel}
        onModal={setModal}
        onSignOut={signOut}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        {active ? (
          <ChannelView
            key={active.id}
            channel={active}
            me={me}
            profiles={profiles}
            online={online}
            isMember={isMember}
            onJoin={() => joinChannel(active)}
            onLeave={() => leaveChannel(active)}
            onMarkRead={() => markRead(active.id)}
            onOpenDM={openDM}
            onMenu={() => setSidebarOpen(true)}
            dmUserId={(active as MyChannel).dmUserId}
            huddle={huddle}
            onShowHuddle={() => setHuddleMin(false)}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-lg font-semibold text-white">No channel selected</p>
            <button onClick={() => setModal("browse")} className="rounded-lg bg-blush-300 px-4 py-2 font-semibold text-ink-950">
              Browse channels
            </button>
          </div>
        )}
      </main>

      <HuddleAudio engine={huddle} />
      <HuddleRoom
        engine={huddle}
        me={me}
        profiles={profiles}
        channel={channels.find((c) => c.id === huddle.channelId) ?? null}
        title={(() => {
          const c = channels.find((x) => x.id === huddle.channelId);
          if (!c) return "this channel";
          return c.is_dm ? profiles[c.dmUserId ?? ""]?.full_name ?? "a DM" : `#${c.name}`;
        })()}
        minimized={huddleMin}
        onMinimize={setHuddleMin}
      />

      {modal === "create" && (
        <CreateChannelModal
          onClose={() => setModal(null)}
          onCreated={async (id) => {
            await loadChannels(me.id);
            openChannel(id);
          }}
        />
      )}
      {modal === "browse" && (
        <BrowseChannelsModal
          myIds={new Set(channels.map((c) => c.id))}
          onClose={() => setModal(null)}
          onOpen={(ch) => {
            setModal(null);
            previewChannel(ch);
          }}
          onJoin={async (ch) => {
            setModal(null);
            await joinChannel(ch);
          }}
        />
      )}
      {modal === "dm" && (
        <NewDMModal
          me={me}
          profiles={profiles}
          online={online}
          onClose={() => setModal(null)}
          onPick={async (id) => {
            setModal(null);
            await openDM(id);
          }}
        />
      )}
      {modal === "profile" && <ProfileModal me={me} onClose={() => setModal(null)} />}
      {modal === "ask" && (
        <AskModal
          profiles={profiles}
          onClose={() => setModal(null)}
          onGo={(channelId) => {
            setModal(null);
            openChannel(channelId);
          }}
        />
      )}
      {modal === "search" && (
        <SearchModal
          profiles={profiles}
          channels={channels}
          onClose={() => setModal(null)}
          onGo={(channelId) => {
            setModal(null);
            openChannel(channelId);
          }}
        />
      )}
    </div>
  );
}
