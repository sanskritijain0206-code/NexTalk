"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { HuddleEngine, type CaptionLine } from "@/lib/huddle";
import { ai } from "@/lib/ai";
import type { Channel, Profile } from "@/lib/types";
import Avatar from "./Avatar";

/** One huddle engine for the whole workspace; it watches the active channel's huddle. */
export function useHuddle(meId: string, activeChannelId: string | null) {
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const [engine] = useState(() => new HuddleEngine(supabase(), meId, rerender));
  const joined = engine.joined;

  useEffect(() => {
    if (!meId) return;
    engine.setMe(meId);
    engine.watch(activeChannelId);
  }, [engine, meId, activeChannelId, joined]);

  useEffect(() => {
    const leave = () => void engine.leave();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      void engine.destroy();
    };
  }, [engine]);

  return engine;
}

function Video({ stream, muted, mirror, contain }: { stream: MediaStream; muted?: boolean; mirror?: boolean; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={`h-full w-full ${contain ? "bg-black object-contain" : "object-cover"} ${mirror ? "-scale-x-100" : ""}`} />;
}

function AudioSink({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) {
      ref.current.srcObject = stream;
      void ref.current.play().catch(() => {});
    }
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}

/** Plays everyone's audio, even while the huddle window is minimised. */
export function HuddleAudio({ engine }: { engine: HuddleEngine }) {
  if (!engine.joined) return null;
  return (
    <div className="hidden">
      {[...engine.remotes.entries()].map(([id, s]) => (
        <AudioSink key={id} stream={s} />
      ))}
    </div>
  );
}

/** "Huddle in progress" strip shown under a channel's header. */
export function HuddleBanner({ engine, profiles, onJoin }: { engine: HuddleEngine; profiles: Record<string, Profile>; onJoin: () => void }) {
  if (engine.joined || engine.members.length === 0) return null;
  const n = engine.members.length;
  return (
    <div className="flex animate-pop items-center gap-3 border-b border-blush-300/20 bg-gradient-to-r from-blush-300/15 to-transparent px-4 py-2">
      <span className="relative flex h-2.5 w-2.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
      </span>
      <span className="flex -space-x-1.5">
        {engine.members.slice(0, 4).map((m) => (
          <Avatar key={m.id} profile={profiles[m.id]} size={22} />
        ))}
      </span>
      <span className="text-sm text-mist">
        <span className="font-semibold text-white">Huddle in progress</span> · {n} {n === 1 ? "person" : "people"}
      </span>
      <button onClick={onJoin} className="ml-auto rounded-lg bg-emerald-400 px-3 py-1 text-sm font-semibold text-ink-950 hover:bg-emerald-300">
        Join
      </button>
    </div>
  );
}

type RoomProps = {
  engine: HuddleEngine;
  me: Profile;
  profiles: Record<string, Profile>;
  channel: Channel | null;
  title: string;
  minimized: boolean;
  onMinimize: (v: boolean) => void;
};

export function HuddleRoom({ engine, me, profiles, channel, title, minimized, onMinimize }: RoomProps) {
  const [seconds, setSeconds] = useState(0);
  const [notes, setNotes] = useState<{ busy: boolean; msg: string }>({ busy: false, msg: "" });

  async function postNotes(lines: CaptionLine[], minutes: number) {
    if (!channel) return;
    setNotes({ busy: true, msg: "" });
    try {
      const transcript = lines.map((l) => ({ name: profiles[l.userId]?.full_name ?? "Someone", text: l.text, at: l.at.slice(11, 19) }));
      const { notes: text } = await ai<{ notes: string }>("huddle_summary", { channelId: channel.id, transcript, minutes: Math.max(1, Math.round(minutes)) });
      const { error } = await supabase()
        .from("messages")
        .insert({ channel_id: channel.id, user_id: me.id, content: `📝 **Huddle notes** _(AI summary)_\n\n${text}` });
      if (error) throw error;
      setNotes({ busy: false, msg: "Notes posted to the channel ✓" });
    } catch (e) {
      setNotes({ busy: false, msg: e instanceof Error ? e.message : "Couldn't create notes." });
    }
  }

  async function leave() {
    const alone = engine.members.every((m) => m.id === me.id);
    const lines = [...engine.transcript];
    const minutes = (Date.now() - engine.startedAt) / 60000;
    await engine.leave();
    // The last person out turns the conversation into notes automatically.
    if (alone && lines.length >= 3) await postNotes(lines, minutes);
  }
  useEffect(() => {
    if (!engine.joined) return;
    const start = Date.now();
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, [engine.joined]);

  if (!engine.joined) return null;

  const others = engine.members.filter((m) => m.id !== me.id);
  const meMember = engine.members.find((m) => m.id === me.id);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  const controls = (
    <div className="flex items-center justify-center gap-2">
      <Control on={engine.micOn} onClick={() => void engine.toggleMic()} label={engine.micOn ? "Mute" : "Unmute"}>
        {engine.micOn ? (
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3" />
        ) : (
          <path d="M2 2l20 20M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.9-.6M17 16.9A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.1 1.2M12 19v3" />
        )}
      </Control>
      <Control on={Boolean(engine.video)} onClick={() => void engine.toggleCamera()} label={engine.video ? "Stop video" : "Start video"}>
        {engine.video ? <path d="M15 10l5-3v10l-5-3M4 6h11v12H4z" /> : <path d="M2 2l20 20M15 10l5-3v10l-5-3M10 6h5v5M4 6v12h11v-3" />}
      </Control>
      {!minimized && (
        <Control on={Boolean(engine.screen)} onClick={() => void engine.toggleScreen()} label={engine.screen ? "Stop sharing" : "Share screen"}>
          <path d="M3 4h18v12H3zM8 20h8M12 16v4" />
        </Control>
      )}
      {!minimized && (
        <Control on={!engine.captionsOn} onClick={() => engine.toggleCaptions()} label={engine.captionsOn ? "Turn off live captions" : "Turn on live captions"}>
          <path d="M3 5h18v14H3zM10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" />
        </Control>
      )}
      <button
        onClick={() => void leave()}
        title="Leave huddle"
        className="flex h-11 items-center gap-2 rounded-full bg-red-500 px-5 text-sm font-semibold text-white transition hover:bg-red-400"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10.7 13.3a16 16 0 0 0 3.4 2.6l1.3-1.3a2 2 0 0 1 2.1-.4c.8.3 1.6.5 2.5.6A2 2 0 0 1 22 17v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2 4.2 2 2 0 0 1 4 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.7.6 2.5a2 2 0 0 1-.4 2.1L7.9 9.6" />
          <path d="M22 2 2 22" />
        </svg>
        {!minimized && "Leave"}
      </button>
    </div>
  );

  if (minimized) {
    return (
      <div className="fixed bottom-4 right-4 z-50 w-72 animate-pop rounded-2xl border border-blush-300/30 bg-ink-900/95 p-3 shadow-2xl backdrop-blur">
        <div className="mb-3 flex items-center gap-2">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-white">Huddle · {title}</p>
          <span className="text-xs tabular-nums text-muted">{clock}</span>
          <button onClick={() => onMinimize(false)} title="Expand" className="rounded-md p-1 text-muted hover:bg-ink-800 hover:text-white">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>
          </button>
        </div>
        <div className="mb-3 flex -space-x-1.5">
          {engine.members.map((m) => (
            <Avatar key={m.id} profile={profiles[m.id]} size={28} />
          ))}
        </div>
        {controls}
      </div>
    );
  }

  const tiles = [
    { id: me.id, stream: engine.localStream, member: meMember, local: true },
    ...others.map((m) => ({ id: m.id, stream: engine.remotes.get(m.id) ?? null, member: m, local: false })),
  ];
  const cols = tiles.length <= 1 ? "grid-cols-1" : tiles.length <= 4 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2 lg:grid-cols-3";

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-ink-950/95 backdrop-blur-md">
      <div className="flex items-center gap-3 border-b border-ink-700 px-5 py-3">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-white">Huddle in {title}</p>
          <p className="text-xs text-muted">
            {engine.members.length} {engine.members.length === 1 ? "person" : "people"} · <span className="tabular-nums">{clock}</span>
          </p>
        </div>
        {notes.msg && <span className="hidden text-xs text-muted sm:inline">{notes.msg}</span>}
        <button
          onClick={() => void postNotes(engine.transcript, (Date.now() - engine.startedAt) / 60000)}
          disabled={notes.busy || engine.transcript.length === 0}
          title={engine.transcript.length ? "Summarise this huddle with AI and post the notes in the channel" : "Turn on live captions (CC) so there is something to summarise"}
          className="rounded-lg border border-blush-300/40 bg-blush-300/10 px-3 py-1.5 text-sm font-medium text-blush-100 hover:bg-blush-300/20 disabled:opacity-40"
        >
          {notes.busy ? "Writing notes…" : "✨ AI notes"}
        </button>
        <button onClick={() => onMinimize(true)} className="rounded-lg border border-ink-600 px-3 py-1.5 text-sm text-mist hover:border-blush-300/50 hover:text-white">
          Minimise
        </button>
      </div>

      {engine.error && <p className="mx-5 mt-3 rounded-lg border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-sm text-amber-200">{engine.error}</p>}

      <div className={`grid flex-1 auto-rows-fr gap-3 overflow-y-auto p-5 ${cols}`}>
        {tiles.map((t) => {
          const p = profiles[t.id];
          const hasVideo = Boolean(t.stream?.getVideoTracks().some((v) => v.readyState === "live" && !v.muted)) && (t.local || t.member?.video !== false);
          const state = t.local ? "connected" : engine.peerState.get(t.id) ?? "new";
          return (
            <div key={t.id} className="relative min-h-40 overflow-hidden rounded-2xl border border-ink-700 bg-ink-900">
              {hasVideo && t.stream ? (
                <Video stream={t.stream} muted mirror={t.local && !engine.screen} contain={t.local ? Boolean(engine.screen) : Boolean(t.member?.screen)} />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-800 to-ink-900">
                  <Avatar profile={p} size={88} />
                </div>
              )}
              <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-lg bg-black/55 px-2.5 py-1 text-sm text-white backdrop-blur">
                {t.member && !t.member.audio && (
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fca5a5" strokeWidth="2.5" strokeLinecap="round"><path d="M2 2l20 20M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.9-.6M19 10v2a7 7 0 0 1-.1 1.2M5 10v2a7 7 0 0 0 12 4.9M12 19v3" /></svg>
                )}
                {p?.full_name ?? "Someone"} {t.local && "(you)"}
                {t.member?.screen && <span className="ml-1 rounded bg-blush-300 px-1.5 text-[10px] font-bold text-ink-950">SCREEN</span>}
              </div>
              {!t.local && state !== "connected" && (
                <span className="absolute right-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-xs text-mist">
                  {state === "failed" ? "Reconnecting…" : "Connecting…"}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <Captions engine={engine} profiles={profiles} />

      {others.length === 0 && <p className="pb-2 text-center text-sm text-muted">Waiting for others to join… They&apos;ll see a Join button in the channel.</p>}

      <div className="border-t border-ink-700 py-4">{controls}</div>
    </div>
  );
}

function Control({ on, onClick, label, children }: { on: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={`flex h-11 w-11 items-center justify-center rounded-full transition ${
        on ? "bg-ink-700 text-white hover:bg-ink-600" : "bg-blush-300 text-ink-950 hover:bg-blush-200"
      }`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  );
}

function Captions({ engine, profiles }: { engine: HuddleEngine; profiles: Record<string, Profile> }) {
  // Keep "now" in state and tick it, so render stays pure and old captions still fade out.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const lines = [...engine.live.entries()].filter(([, c]) => now - c.at < 6000).sort((a, b) => a[1].at - b[1].at).slice(-3);
  if (!lines.length) return null;
  return (
    <div className="mx-auto mb-2 w-full max-w-3xl space-y-1 px-5" aria-live="polite">
      {lines.map(([id, c]) => (
        <p key={id} className="animate-pop rounded-lg bg-black/70 px-3 py-1.5 text-center text-[15px] text-white">
          <span className="font-semibold text-blush-200">{profiles[id]?.full_name.split(" ")[0] ?? "Someone"}:</span> {c.text}
        </p>
      ))}
    </div>
  );
}
