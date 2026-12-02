"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type Ref } from "react";
import { supabase } from "@/lib/supabase";
import { fileSize, QUICK_EMOJIS } from "@/lib/format";
import type { Attachment, Profile } from "@/lib/types";
import Avatar from "./Avatar";

const MAX_FILE = 10 * 1024 * 1024;

export type ComposerApi = { setText: (text: string) => void };

type Props = {
  apiRef?: Ref<ComposerApi>;
  me: Profile;
  profiles: Record<string, Profile>;
  placeholder: string;
  small?: boolean;
  onSend: (content: string, attachment: Attachment | null) => Promise<void>;
  onTyping: () => void;
};

export default function Composer({ apiRef, me, profiles, placeholder, small, onSend, onTyping }: Props) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [emoji, setEmoji] = useState(false);
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);
  useImperativeHandle(apiRef, () => ({
    setText(t: string) {
      setText(t);
      requestAnimationFrame(() => {
        area.current?.focus();
        area.current?.setSelectionRange(t.length, t.length);
        resize();
      });
    },
  }));
  const previewUrl = useMemo(() => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const suggestions = mention
    ? Object.values(profiles)
        .filter((p) => p.username.startsWith(mention.query) || p.full_name.toLowerCase().includes(mention.query))
        .slice(0, 6)
    : [];

  function resize() {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }

  function onChange(value: string) {
    setText(value);
    requestAnimationFrame(resize);
    if (Date.now() - lastTyping.current > 2000 && value.trim()) {
      lastTyping.current = Date.now();
      onTyping();
    }
    const caret = area.current?.selectionStart ?? value.length;
    const before = value.slice(0, caret);
    const m = before.match(/(^|\s)@([a-z0-9_.]*)$/i);
    if (m) {
      setMention({ query: m[2].toLowerCase(), start: caret - m[2].length - 1 });
      setMentionIdx(0);
    } else setMention(null);
  }

  function insertMention(p: Profile) {
    if (!mention) return;
    const caret = area.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${p.username} ${text.slice(caret)}`;
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      const pos = mention.start + p.username.length + 2;
      area.current?.focus();
      area.current?.setSelectionRange(pos, pos);
    });
  }

  function insertText(t: string) {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + t + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + t.length, start + t.length);
      resize();
    });
  }

  function pick(f: File | null | undefined) {
    if (!f) return;
    if (f.size > MAX_FILE) {
      setError("Files must be 10 MB or smaller.");
      return;
    }
    setError("");
    setFile(f);
  }

  async function submit() {
    const content = text.trim();
    if ((!content && !file) || busy) return;
    setBusy(true);
    setError("");
    try {
      let attachment: Attachment | null = null;
      if (file) {
        const safe = file.name.replace(/[^\w.\-]+/g, "_");
        const path = `${me.id}/${Date.now()}-${safe}`;
        const { error: upErr } = await supabase().storage.from("attachments").upload(path, file, { contentType: file.type || undefined });
        if (upErr) throw upErr;
        const { data } = supabase().storage.from("attachments").getPublicUrl(path);
        attachment = { url: data.publicUrl, name: file.name, type: file.type || "application/octet-stream", size: file.size };
      }
      await onSend(content, attachment);
      setText("");
      setFile(null);
      setEmoji(false);
      requestAnimationFrame(resize);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Message failed to send.");
    } finally {
      setBusy(false);
      area.current?.focus();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (mention && suggestions.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        return setMentionIdx((i) => (i + 1) % suggestions.length);
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        return setMentionIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        return insertMention(suggestions[mentionIdx]);
      }
      if (e.key === "Escape") return setMention(null);
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  }

  function onPaste(e: ClipboardEvent) {
    const f = Array.from(e.clipboardData.files)[0];
    if (f) {
      e.preventDefault();
      pick(f);
    }
  }

  return (
    <div
      className="relative rounded-xl border border-ink-600 bg-ink-900 transition focus-within:border-blush-300/60 focus-within:ring-4 focus-within:ring-blush-300/10"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        pick(e.dataTransfer.files[0]);
      }}
    >
      {mention && suggestions.length > 0 && (
        <div className="absolute bottom-full left-2 mb-2 w-72 animate-pop overflow-hidden rounded-xl border border-ink-600 bg-ink-800 py-1 shadow-2xl">
          {suggestions.map((p, i) => (
            <button
              key={p.id}
              onMouseDown={(e) => {
                e.preventDefault();
                insertMention(p);
              }}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm ${i === mentionIdx ? "bg-blush-300/15 text-white" : "text-mist"}`}
            >
              <Avatar profile={p} size={22} />
              <span className="font-medium">{p.full_name}</span>
              <span className="text-xs text-muted">@{p.username}</span>
            </button>
          ))}
        </div>
      )}

      {file && (
        <div className="flex items-center gap-3 border-b border-ink-700 px-3 py-2">
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="" className="h-12 w-12 rounded-lg object-cover" />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-blush-300/15 text-xs font-bold uppercase text-blush-200">
              {file.name.split(".").pop()?.slice(0, 4)}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-white">{file.name}</span>
            <span className="text-xs text-muted">{fileSize(file.size)}</span>
          </span>
          <button onClick={() => setFile(null)} className="rounded-md p-1 text-muted hover:text-white" aria-label="Remove file">
            ✕
          </button>
        </div>
      )}

      <textarea
        ref={area}
        value={text}
        rows={1}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        className={`block w-full resize-none bg-transparent px-4 text-[15px] text-white placeholder:text-ink-500 outline-none ${small ? "py-2.5" : "py-3"}`}
      />

      <div className="flex items-center gap-1 px-2 pb-2">
        <input ref={fileInput} type="file" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        <IconButton title="Attach a file" onClick={() => fileInput.current?.click()}>
          <path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
        </IconButton>
        <div className="relative">
          <IconButton title="Emoji" onClick={() => setEmoji((v) => !v)}>
            <circle cx="12" cy="12" r="10" />
            <path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" />
          </IconButton>
          {emoji && (
            <div className="absolute bottom-full left-0 mb-2 grid animate-pop grid-cols-5 gap-1 rounded-xl border border-ink-600 bg-ink-800 p-2 shadow-2xl">
              {QUICK_EMOJIS.map((e) => (
                <button key={e} onClick={() => insertText(e)} className="rounded-lg p-1.5 text-lg hover:bg-ink-700">
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>
        <IconButton title="Mention someone" onClick={() => insertText("@")}>
          <circle cx="12" cy="12" r="4" />
          <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
        </IconButton>
        {!small && (
          <span className="ml-2 hidden text-[11px] text-ink-500 sm:inline">
            **bold** _italic_ `code` · Shift+Enter for a new line
          </span>
        )}
        {error && <span className="ml-2 truncate text-xs text-red-300">{error}</span>}
        <button
          onClick={() => void submit()}
          disabled={busy || (!text.trim() && !file)}
          className="ml-auto flex h-8 items-center gap-1.5 rounded-lg bg-blush-300 px-3 text-sm font-semibold text-ink-950 transition hover:bg-blush-200 disabled:bg-ink-700 disabled:text-ink-500"
          aria-label="Send message"
        >
          {busy ? "Sending…" : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}

function IconButton({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button title={title} onClick={onClick} type="button" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-ink-800 hover:text-white">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  );
}
