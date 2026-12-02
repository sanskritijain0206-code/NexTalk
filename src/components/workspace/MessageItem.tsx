"use client";

import { memo, useState } from "react";
import RichText from "@/components/RichText";
import { fileSize, QUICK_EMOJIS, timeOf } from "@/lib/format";
import type { Message, Profile, Reaction } from "@/lib/types";
import Avatar from "./Avatar";
import { Sparkle } from "./AIPanels";
import { looksLikeTask } from "@/lib/ai";

type Props = {
  message: Message;
  compact: boolean;
  me: Profile;
  profiles: Record<string, Profile>;
  usernames: Set<string>;
  reactionsByMsg: Record<string, Reaction[]>;
  replies: Message[];
  inThread?: boolean;
  onReact: (id: string, emoji: string) => void;
  onEdit: (id: string, content: string) => Promise<void>;
  onDelete: (id: string) => void;
  onThread?: () => void;
  onSuggestReplies?: (id: string) => void;
  onMakeTask?: (id: string) => void;
};

function MessageItem({ message: m, compact, me, profiles, usernames, reactionsByMsg, replies, inThread, onReact, onEdit, onDelete, onThread, onSuggestReplies, onMakeTask }: Props) {
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.content);
  const author = profiles[m.user_id];
  const mine = m.user_id === me.id;
  const mentionsMe = new RegExp(`@(${me.username.replace(/\./g, "\\.")}|channel|here)(?![a-z0-9_.])`, "i").test(m.content);

  // Group reactions by emoji.
  const groups: { emoji: string; users: string[] }[] = [];
  for (const r of reactionsByMsg[m.id] ?? []) {
    const g = groups.find((x) => x.emoji === r.emoji);
    if (g) g.users.push(r.user_id);
    else groups.push({ emoji: r.emoji, users: [r.user_id] });
  }

  async function saveEdit() {
    const text = draft.trim();
    if (!text || text === m.content) return setEditing(false);
    await onEdit(m.id, text);
    setEditing(false);
  }

  const replyUsers = [...new Set(replies.map((r) => r.user_id))].slice(0, 4);

  return (
    <div
      className={`group relative flex gap-3 px-4 transition-colors hover:bg-ink-850 ${compact ? "py-0.5" : "pt-2 pb-1"} ${
        mentionsMe && !mine ? "border-l-2 border-blush-300 bg-blush-300/5" : ""
      }`}
      onMouseLeave={() => setPicker(false)}
    >
      <div className="w-9 shrink-0">
        {compact ? (
          <span className="invisible block pt-1 text-right text-[10px] text-muted group-hover:visible">{timeOf(m.created_at)}</span>
        ) : (
          <Avatar profile={author} size={36} />
        )}
      </div>

      <div className="min-w-0 flex-1">
        {!compact && (
          <p className="flex items-baseline gap-2">
            <span className="font-semibold text-white">{author?.full_name ?? "Unknown user"}</span>
            <span className="text-xs text-muted" title={new Date(m.created_at).toLocaleString()}>
              {timeOf(m.created_at)}
            </span>
          </p>
        )}

        {editing ? (
          <div className="mt-1 rounded-xl border border-blush-300/40 bg-ink-850 p-2">
            <textarea
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void saveEdit();
                }
                if (e.key === "Escape") setEditing(false);
              }}
              rows={Math.min(8, draft.split("\n").length)}
              className="w-full resize-none bg-transparent text-sm text-white outline-none"
            />
            <div className="mt-1 flex justify-end gap-2 text-xs">
              <button onClick={() => setEditing(false)} className="rounded-md px-3 py-1 text-muted hover:text-white">Cancel</button>
              <button onClick={saveEdit} className="rounded-md bg-blush-300 px-3 py-1 font-semibold text-ink-950">Save</button>
            </div>
          </div>
        ) : (
          m.content && (
            <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-mist">
              <RichText text={m.content} usernames={usernames} />
              {m.edited_at && <span className="ml-1 text-xs text-muted">(edited)</span>}
            </div>
          )
        )}

        {m.attachment && (
          <div className="mt-1.5">
            {m.attachment.type.startsWith("image/") ? (
              <a href={m.attachment.url} target="_blank" rel="noopener noreferrer" className="inline-block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.attachment.url} alt={m.attachment.name} className="max-h-72 max-w-full rounded-xl border border-ink-700 object-cover" />
              </a>
            ) : (
              <a
                href={m.attachment.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-full items-center gap-3 rounded-xl border border-ink-600 bg-ink-850 px-3 py-2.5 hover:border-blush-300/40"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blush-300/15 text-xs font-bold uppercase text-blush-200">
                  {m.attachment.name.split(".").pop()?.slice(0, 4) ?? "file"}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-white">{m.attachment.name}</span>
                  <span className="block text-xs text-muted">{fileSize(m.attachment.size)}</span>
                </span>
              </a>
            )}
          </div>
        )}

        {groups.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {groups.map((g) => {
              const reacted = g.users.includes(me.id);
              const names = g.users.map((u) => (u === me.id ? "You" : profiles[u]?.full_name ?? "Someone")).join(", ");
              return (
                <button
                  key={g.emoji}
                  onClick={() => onReact(m.id, g.emoji)}
                  title={`${names} reacted with ${g.emoji}`}
                  className={`flex animate-pop items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition ${
                    reacted ? "border-blush-300/60 bg-blush-300/15 text-blush-100" : "border-ink-600 bg-ink-850 text-mist hover:border-ink-500"
                  }`}
                >
                  <span className="text-sm">{g.emoji}</span>
                  <span className="font-medium">{g.users.length}</span>
                </button>
              );
            })}
          </div>
        )}

        {onMakeTask && !editing && m.content && looksLikeTask(m.content) && (
          <button
            onClick={() => onMakeTask(m.id)}
            className="mt-1 inline-flex items-center gap-1 rounded-full border border-blush-300/25 px-2 py-0.5 text-[11px] text-blush-200/80 opacity-70 transition hover:border-blush-300/60 hover:bg-blush-300/10 hover:opacity-100"
          >
            <Sparkle size={10} /> Looks like a to-do · Add to tasks
          </button>
        )}

        {!inThread && replies.length > 0 && (
          <button onClick={onThread} className="mt-1.5 flex items-center gap-2 rounded-lg py-1 pr-3 text-xs hover:bg-ink-800">
            <span className="flex -space-x-1">
              {replyUsers.map((u) => (
                <Avatar key={u} profile={profiles[u]} size={20} />
              ))}
            </span>
            <span className="font-semibold text-blush-300">
              {replies.length} {replies.length === 1 ? "reply" : "replies"}
            </span>
            <span className="text-muted">Last reply {timeOf(replies[replies.length - 1].created_at)}</span>
          </button>
        )}
      </div>

      {/* Hover toolbar */}
      {!editing && (
        <div className="absolute -top-4 right-4 z-10 hidden items-center rounded-lg border border-ink-600 bg-ink-800 p-0.5 shadow-xl group-hover:flex">
          {QUICK_EMOJIS.slice(0, 3).map((e) => (
            <ToolButton key={e} title={`React with ${e}`} onClick={() => onReact(m.id, e)}>
              <span className="text-sm">{e}</span>
            </ToolButton>
          ))}
          <ToolButton title="More reactions" onClick={() => setPicker((v) => !v)}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" /></svg>
          </ToolButton>
          {!inThread && onThread && (
            <ToolButton title="Reply in thread" onClick={onThread}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
            </ToolButton>
          )}
          {!mine && onSuggestReplies && m.content && (
            <ToolButton title="Suggest replies (AI)" onClick={() => onSuggestReplies(m.id)}>
              <span className="text-blush-300"><Sparkle size={14} /></span>
            </ToolButton>
          )}
          {onMakeTask && m.content && (
            <ToolButton title="Turn into a task (AI)" onClick={() => onMakeTask(m.id)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>
            </ToolButton>
          )}
          {mine && m.content && (
            <ToolButton
              title="Edit message"
              onClick={() => {
                setDraft(m.content);
                setEditing(true);
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
            </ToolButton>
          )}
          {mine && (
            <ToolButton title="Delete message" onClick={() => onDelete(m.id)} danger>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></svg>
            </ToolButton>
          )}
          {picker && (
            <div className="absolute right-0 top-full mt-1 grid animate-pop grid-cols-5 gap-1 rounded-xl border border-ink-600 bg-ink-800 p-2 shadow-2xl">
              {QUICK_EMOJIS.map((e) => (
                <button
                  key={e}
                  onClick={() => {
                    onReact(m.id, e);
                    setPicker(false);
                  }}
                  className="rounded-lg p-1.5 text-lg hover:bg-ink-700"
                >
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ToolButton({ title, onClick, danger, children }: { title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-md transition hover:bg-ink-700 ${danger ? "text-red-300" : "text-muted hover:text-white"}`}
    >
      {children}
    </button>
  );
}

export default memo(MessageItem);
