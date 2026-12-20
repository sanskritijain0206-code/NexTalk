"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Channel, Profile } from "@/lib/types";
import Avatar from "./Avatar";

type Props = {
  channel: Channel;
  me: Profile;
  profiles: Record<string, Profile>;
  online: Set<string>;
  isMember: boolean;
  onLeave: () => Promise<void>;
  onOpenDM: (userId: string) => Promise<void>;
};

export default function DetailsPanel({ channel, me, profiles, online, isMember, onLeave, onOpenDM }: Props) {
  const sb = supabase();
  const [members, setMembers] = useState<string[]>([]);
  const [desc, setDesc] = useState(channel.description);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState("");
  const [error, setError] = useState("");
  const isOwner = channel.created_by === me.id && !channel.is_dm;

  const load = useCallback(async () => {
    const { data, error } = await sb.from("channel_members").select("user_id").eq("channel_id", channel.id);
    if (error) setError(error.message);
    else setMembers((data ?? []).map((r) => r.user_id as string));
  }, [sb, channel.id]);

  useEffect(() => {
    // Initial member load. State is set in the promise callback (not synchronously in the
    // effect), and a stale response is ignored if the channel changes mid-request.
    let cancelled = false;
    sb.from("channel_members")
      .select("user_id")
      .eq("channel_id", channel.id)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) setError(error.message);
        else setMembers((data ?? []).map((r) => r.user_id as string));
      });
    return () => {
      cancelled = true;
    };
  }, [sb, channel.id]);

  async function saveDesc() {
    const { error } = await sb.from("channels").update({ description: desc.trim() }).eq("id", channel.id);
    if (error) setError(error.message);
    else setEditing(false);
  }

  async function addMember() {
    if (!adding) return;
    const { error } = await sb.rpc("add_member", { cid: channel.id, uid: adding });
    if (error) return setError(error.message);
    setAdding("");
    void load();
  }

  const sorted = [...members].sort((a, b) => Number(online.has(b)) - Number(online.has(a)) || (profiles[a]?.full_name ?? "").localeCompare(profiles[b]?.full_name ?? ""));
  const notMembers = Object.values(profiles).filter((p) => !members.includes(p.id));

  return (
    <div className="flex-1 space-y-6 overflow-y-auto p-4">
      {!channel.is_dm && (
        <section>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">About</p>
          {editing ? (
            <div className="space-y-2">
              <textarea
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                rows={3}
                maxLength={250}
                className="w-full resize-none rounded-lg border border-ink-600 bg-ink-850 p-2 text-sm text-white outline-none focus:border-blush-300"
              />
              <div className="flex justify-end gap-2 text-xs">
                <button onClick={() => setEditing(false)} className="px-3 py-1 text-muted">Cancel</button>
                <button onClick={saveDesc} className="rounded-md bg-blush-300 px-3 py-1 font-semibold text-ink-950">Save</button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-ink-700 bg-ink-850 p-3 text-sm">
              <p className="text-mist">{channel.description || "No description."}</p>
              <p className="mt-2 text-xs text-muted">
                {channel.is_private ? "Private" : "Public"} channel · created{" "}
                {channel.created_by ? `by ${profiles[channel.created_by]?.full_name ?? "someone"}` : "with the workspace"} on{" "}
                {new Date(channel.created_at).toLocaleDateString()}
              </p>
              {isOwner && (
                <button onClick={() => setEditing(true)} className="mt-2 text-xs font-medium text-blush-300 hover:underline">
                  Edit description
                </button>
              )}
            </div>
          )}
        </section>
      )}

      <section>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
          Members · {members.length} <span className="normal-case">({members.filter((m) => online.has(m)).length} online)</span>
        </p>
        <div className="space-y-1">
          {sorted.map((id) => {
            const p = profiles[id];
            return (
              <div key={id} className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-ink-850">
                <Avatar profile={p} size={30} online={online.has(id)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">
                    {p?.full_name} {id === me.id && <span className="text-muted">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted">{p?.status || `@${p?.username}`}</p>
                </div>
                {id !== me.id && (
                  <button
                    onClick={() => void onOpenDM(id)}
                    className="hidden rounded-md border border-ink-600 px-2 py-1 text-xs text-mist hover:border-blush-300/50 group-hover:block"
                  >
                    Message
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {channel.is_private && !channel.is_dm && isMember && notMembers.length > 0 && (
          <div className="mt-3 flex gap-2">
            <select value={adding} onChange={(e) => setAdding(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-ink-600 bg-ink-850 px-2 py-1.5 text-sm text-mist outline-none">
              <option value="">Add someone…</option>
              {notMembers.map((p) => (
                <option key={p.id} value={p.id}>{p.full_name} (@{p.username})</option>
              ))}
            </select>
            <button onClick={addMember} className="rounded-lg bg-blush-300 px-3 text-sm font-semibold text-ink-950">Add</button>
          </div>
        )}
      </section>

      {error && <p className="rounded-lg bg-red-400/10 px-3 py-2 text-xs text-red-300">{error}</p>}

      {isMember && !channel.is_dm && !channel.is_default && (
        <button
          onClick={() => {
            if (confirm(`Leave #${channel.name}?`)) void onLeave();
          }}
          className="w-full rounded-lg border border-red-400/30 py-2 text-sm text-red-300 hover:bg-red-400/10"
        >
          Leave channel
        </button>
      )}
    </div>
  );
}
