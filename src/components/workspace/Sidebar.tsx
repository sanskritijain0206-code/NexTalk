"use client";

import { useState } from "react";
import type { MyChannel, Profile } from "@/lib/types";
import Avatar from "./Avatar";
import { Sparkle } from "./AIPanels";
import type { ModalName } from "./Workspace";

type Props = {
  me: Profile;
  profiles: Record<string, Profile>;
  channels: MyChannel[];
  activeId: string | null;
  online: Set<string>;
  open: boolean;
  onClose: () => void;
  onOpen: (id: string) => void;
  onModal: (m: ModalName) => void;
  onSignOut: () => void;
};

export default function Sidebar({ me, profiles, channels, activeId, online, open, onClose, onOpen, onModal, onSignOut }: Props) {
  const [menu, setMenu] = useState(false);
  const rooms = channels.filter((c) => !c.is_dm);
  const dms = channels
    .filter((c) => c.is_dm)
    .sort((a, b) => (profiles[a.dmUserId ?? ""]?.full_name ?? "").localeCompare(profiles[b.dmUserId ?? ""]?.full_name ?? ""));

  return (
    <>
      <div
        className={`fixed inset-0 z-30 bg-black/50 backdrop-blur-sm transition md:hidden ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={onClose}
      />
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-ink-700 bg-ink-900 transition-transform md:static md:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-2.5 border-b border-ink-700 px-4 py-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" className="h-8 w-8" />
          <span className="font-bold tracking-tight text-white">NexTalk</span>
          <button
            onClick={() => onModal("search")}
            className="ml-auto flex items-center gap-1.5 rounded-lg border border-ink-600 px-2.5 py-1.5 text-xs text-muted hover:border-blush-300/40 hover:text-white"
            title="Search messages (Ctrl/⌘ + K)"
          >
            <SearchIcon /> Search
          </button>
        </div>

        <div className="px-3 pt-3">
          <button
            onClick={() => onModal("ask")}
            title="Ask NexTalk AI about your team's conversations (Ctrl/⌘ + J)"
            className="group flex w-full items-center gap-2 rounded-xl border border-blush-300/30 bg-gradient-to-r from-blush-300/15 to-blush-600/10 px-3 py-2.5 text-left text-sm text-blush-50 transition hover:border-blush-300/60"
          >
            <span className="text-blush-300 transition group-hover:rotate-12"><Sparkle size={15} /></span>
            <span className="flex-1 font-medium">Ask NexTalk AI</span>
            <kbd className="rounded border border-ink-600 px-1.5 text-[10px] text-muted">⌘J</kbd>
          </button>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
          <Section title="Channels" onAdd={() => onModal("create")} addLabel="Create a channel">
            {rooms.map((c) => (
              <Item key={c.id} active={c.id === activeId} unread={c.unread} onClick={() => onOpen(c.id)}>
                <span className="w-4 text-center text-muted">{c.is_private ? <LockIcon /> : "#"}</span>
                <span className="truncate">{c.name}</span>
              </Item>
            ))}
            <button onClick={() => onModal("browse")} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-ink-800 hover:text-white">
              <span className="w-4 text-center">+</span> Browse channels
            </button>
          </Section>

          <Section title="Direct messages" onAdd={() => onModal("dm")} addLabel="New message">
            {dms.map((c) => {
              const p = profiles[c.dmUserId ?? ""];
              const self = c.dmUserId === me.id;
              return (
                <Item key={c.id} active={c.id === activeId} unread={c.unread} onClick={() => onOpen(c.id)}>
                  <Avatar profile={p} size={20} online={online.has(c.dmUserId ?? "")} />
                  <span className="truncate">
                    {p?.full_name ?? "Unknown"}
                    {self && <span className="ml-1 text-muted">(you)</span>}
                  </span>
                </Item>
              );
            })}
            <button onClick={() => onModal("dm")} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-ink-800 hover:text-white">
              <span className="w-4 text-center">+</span> Message someone
            </button>
          </Section>
        </nav>

        <div className="relative border-t border-ink-700 p-3">
          {menu && (
            <div className="absolute bottom-full left-3 right-3 mb-2 animate-pop overflow-hidden rounded-xl border border-ink-600 bg-ink-800 py-1 shadow-2xl">
              <MenuButton onClick={() => { setMenu(false); onModal("profile"); }}>Edit profile</MenuButton>
              <MenuButton
                onClick={() => {
                  setMenu(false);
                  if (typeof Notification !== "undefined") void Notification.requestPermission();
                }}
              >
                Enable notifications
              </MenuButton>
              <MenuButton onClick={onSignOut} danger>Sign out</MenuButton>
            </div>
          )}
          <button onClick={() => setMenu((v) => !v)} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-ink-800">
            <Avatar profile={me} size={36} online />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-white">{me.full_name}</span>
              <span className="block truncate text-xs text-muted">{me.status || `@${me.username}`}</span>
            </span>
            <span className="text-muted">⋯</span>
          </button>
        </div>
      </aside>
    </>
  );
}

function Section({ title, onAdd, addLabel, children }: { title: string; onAdd: () => void; addLabel: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between px-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</p>
        <button onClick={onAdd} title={addLabel} className="flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-ink-700 hover:text-white">
          +
        </button>
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function Item({ active, unread, onClick, children }: { active: boolean; unread: number; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition ${
        active ? "bg-blush-300/15 font-medium text-blush-100" : unread ? "font-semibold text-white hover:bg-ink-800" : "text-mist/80 hover:bg-ink-800 hover:text-white"
      }`}
    >
      {children}
      {unread > 0 && !active && (
        <span className="ml-auto rounded-full bg-blush-300 px-1.5 py-0.5 text-[10px] font-bold leading-none text-ink-950">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </button>
  );
}

function MenuButton({ onClick, danger, children }: { onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`block w-full px-4 py-2 text-left text-sm hover:bg-ink-700 ${danger ? "text-red-300" : "text-mist"}`}>
      {children}
    </button>
  );
}

export function SearchIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function LockIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="inline">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
