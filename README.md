<div align="center">

<img src="public/logo.svg" width="72" alt="NexTalk logo" />

# NexTalk

**A real-time team workspace: channels, direct messages, threads, reactions, file sharing, tasks and video huddles.**

[Live demo](https://nex-talk-lemon.vercel.app) · Built with Next.js, TypeScript, Tailwind CSS and Supabase

</div>

---

## About

NexTalk is a Slack-style collaboration platform built as a semester major project. People sign up, join channels, chat in real time, reply in threads, react with emoji, share files, track work on a per-channel task board and jump into video huddles. Every message, reaction, edit and task update appears instantly for everyone, with no refresh.

## Features

| | |
|---|---|
| **Accounts** | Email and password sign-up and sign-in, unique @usernames, editable profile, avatar colour and status |
| **Channels** | Public and private channels, browse and join, channel descriptions, member list, leave a channel |
| **Direct messages** | One-to-one conversations, plus a private notes space with yourself |
| **Real-time chat** | Messages, edits, deletes and reactions sync live through Supabase Realtime |
| **Threads** | Reply to any message in a side panel to keep channels tidy |
| **Reactions** | Emoji reactions with counts and who reacted |
| **Formatting** | `**bold**`, `_italic_`, `~strike~`, `` `code` ``, code blocks, clickable links and `@mentions` with autocomplete |
| **File sharing** | Attach, paste or drag and drop images and files (up to 10 MB) with previews |
| **Presence** | See who is online, plus live "is typing…" indicators |
| **Unread badges** | Per-channel unread counts and optional desktop notifications |
| **Tasks** | A board in every channel: to do, in progress, done, with assignees, due dates and a progress bar |
| **Huddles** | Built-in video and audio calls in any channel or DM: camera, mic, screen sharing, a live "huddle in progress" banner and a minimised mini-player. Peer-to-peer over WebRTC, with Supabase Realtime for signalling. No login or third-party service |
| **Search** | Search every message you can see (Ctrl/⌘ + K) |
| **✨ Catch me up** | One-click AI summary of new messages or a thread: key points, decisions, open questions, action items and what needs *your* attention |
| **✨ Smart replies** | Three suggested replies to any message, ready to edit |
| **✨ Messages → tasks** | The AI spots to-dos in chat and turns them into tasks with assignee and due date ("by Friday" becomes a real date) |
| **✨ Ask NexTalk AI** | Ask questions about your team's history ("what did we decide about the deadline?") and get answers with clickable sources (Ctrl/⌘ + J) |
| **✨ Huddle captions & notes** | Live captions in calls, plus AI meeting notes (summary, decisions, action items) posted to the channel |
| **Responsive** | Works on desktop and mobile |

## Tech stack

- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS
- **Backend:** Supabase: PostgreSQL, Auth, Realtime and Storage
- **Security:** PostgreSQL Row Level Security on every table, so people only ever see channels and messages they are allowed to see
- **Hosting:** Vercel

## Architecture

```
Browser (Next.js + React)
   │  supabase-js
   ├── Auth ───────────── sign up / sign in, sessions
   ├── PostgREST ──────── profiles, channels, members, messages, reactions, tasks
   │                      (guarded by Row Level Security policies)
   ├── Realtime ───────── live inserts/updates/deletes, presence, typing broadcasts,
   │                      and WebRTC signalling for huddles
   ├── Storage ────────── file attachments (attachments bucket)
   └── Edge Function ──── `ai`: verifies the user, reads messages with their own
                          permissions (RLS), calls an LLM (Gemini by default)

Huddles: browser ⇄ browser over WebRTC (peer-to-peer mesh)
```

Database tables: `profiles`, `channels`, `channel_members`, `messages`, `reactions` and `tasks`. Channel creation, direct messages and invites go through Postgres functions (`create_channel`, `get_or_create_dm`, `add_member`) so the rules can't be bypassed from the browser. See [`supabase/schema.sql`](supabase/schema.sql).

## Run it locally

1. Create a free project at [supabase.com](https://supabase.com).
2. In Supabase, open **SQL Editor**, paste the contents of `supabase/schema.sql` and click **Run**.
3. Copy `.env.example` to `.env.local` and fill in your project URL and anon key (from **Project Settings → API**).
4. (Optional, for AI features) Deploy the edge function and set your key:

```bash
supabase functions deploy ai
supabase secrets set AI_API_KEY=your-gemini-key   # free key: aistudio.google.com/apikey
```

5. Install and start:

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

## Project structure

```
src/
  app/
    page.tsx            Landing page
    login/, signup/     Authentication pages
    app/                The workspace
  components/
    AuthForm.tsx        Sign-in and sign-up form
    RichText.tsx        Safe message formatting (no raw HTML)
    workspace/          Sidebar, channel view, messages, composer,
                        threads, tasks, details and dialogs
  lib/                  Supabase client, types and helpers
supabase/schema.sql     Tables, security policies, functions and realtime setup
supabase/functions/ai   NexTalk AI edge function (summaries, replies, tasks, Q&A, notes)
```

## Author

**Sanskriti Jain** · [GitHub](https://github.com/sanskritijain0206-code) · [LinkedIn](https://linkedin.com/in/sanskriti-jain0206)
