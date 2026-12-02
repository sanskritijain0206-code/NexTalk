import Link from "next/link";

const features = [
  { icon: "#", title: "Channels", text: "Public and private channels keep every topic and team organised." },
  { icon: "@", title: "Direct messages", text: "Private one-to-one conversations with anyone in the workspace." },
  { icon: "↳", title: "Threads", text: "Reply in a thread so the main channel stays clean and focused." },
  { icon: "⚡", title: "Real-time", text: "Messages, reactions and edits appear instantly for everyone." },
  { icon: "☺", title: "Reactions", text: "Respond in a click with emoji reactions on any message." },
  { icon: "⇪", title: "File sharing", text: "Drop images and files straight into the conversation." },
  { icon: "✓", title: "Tasks", text: "A task board in every channel: to do, in progress and done." },
  { icon: "◉", title: "Huddles", text: "Start a video call from any channel with one click." },
];

const demo = [
  { who: "Sanskriti", color: "#f4a7c0", text: "Pushed the new login flow 🚀", delay: "0.2s" },
  { who: "Aarav", color: "#7dd3fc", text: "Looks great! Reviewing the PR now 👀", delay: "0.9s" },
  { who: "Meera", color: "#86efac", text: "Starting a huddle for the demo at 4 →", delay: "1.6s" },
];

export default function Landing() {
  return (
    <main className="relative min-h-screen overflow-hidden">
      <div className="bg-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
      <div className="pointer-events-none absolute -top-40 right-[-10%] h-[520px] w-[520px] rounded-full bg-blush-300/15 blur-3xl" />
      <div className="pointer-events-none absolute bottom-[-20%] left-[-10%] h-[420px] w-[420px] rounded-full bg-blush-600/10 blur-3xl" />

      <nav className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" className="h-9 w-9" />
          <span className="text-lg font-bold tracking-tight text-white">NexTalk</span>
        </Link>
        <div className="flex items-center gap-2">
          <Link href="/login" className="rounded-lg px-4 py-2 text-sm font-medium text-mist hover:text-white">
            Sign in
          </Link>
          <Link
            href="/signup"
            className="rounded-lg bg-blush-300 px-4 py-2 text-sm font-semibold text-ink-950 transition hover:bg-blush-200"
          >
            Get started
          </Link>
        </div>
      </nav>

      <section className="relative z-10 mx-auto grid max-w-6xl items-center gap-14 px-6 pb-20 pt-10 lg:grid-cols-2 lg:pt-20">
        <div className="animate-rise">
          <span className="inline-flex items-center gap-2 rounded-full border border-blush-300/30 bg-blush-300/10 px-3 py-1 text-xs font-medium text-blush-200">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blush-300" /> Real-time team workspace
          </span>
          <h1 className="mt-6 text-5xl font-bold leading-[1.05] tracking-tight text-white sm:text-6xl">
            Where teams <span className="glow-text text-blush-200">talk</span>, plan and ship.
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-muted">
            NexTalk brings your team&apos;s conversations, files, tasks and calls into one place, with every
            message delivered the moment it&apos;s sent.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link
              href="/signup"
              className="rounded-xl bg-blush-300 px-6 py-3 font-semibold text-ink-950 shadow-[0_0_40px_-8px] shadow-blush-300/60 transition hover:-translate-y-0.5 hover:bg-blush-200"
            >
              Create your account
            </Link>
            <Link
              href="/login"
              className="rounded-xl border border-ink-600 px-6 py-3 font-semibold text-mist transition hover:border-blush-300/50 hover:text-white"
            >
              I already have one
            </Link>
          </div>
        </div>

        <div className="relative animate-float">
          <div className="absolute -inset-4 rounded-3xl bg-blush-300/10 blur-2xl" />
          <div className="relative overflow-hidden rounded-2xl border border-ink-700 bg-ink-900 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-ink-700 bg-ink-850 px-4 py-3">
              <span className="h-3 w-3 rounded-full bg-blush-300" />
              <span className="h-3 w-3 rounded-full bg-blush-600" />
              <span className="h-3 w-3 rounded-full bg-ink-600" />
              <span className="ml-3 text-sm font-semibold text-white"># product-launch</span>
              <span className="ml-auto flex items-center gap-1.5 text-xs text-muted">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> 8 online
              </span>
            </div>
            <div className="flex">
              <div className="hidden w-40 shrink-0 space-y-1 border-r border-ink-700 bg-ink-850 p-3 text-sm sm:block">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Channels</p>
                {["general", "product-launch", "design", "random"].map((c) => (
                  <p
                    key={c}
                    className={`rounded-md px-2 py-1 ${c === "product-launch" ? "bg-blush-300/15 text-blush-200" : "text-muted"}`}
                  >
                    # {c}
                  </p>
                ))}
              </div>
              <div className="flex-1 space-y-4 p-5">
                {demo.map((m) => (
                  <div key={m.who} className="flex animate-rise gap-3" style={{ animationDelay: m.delay }}>
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-ink-950"
                      style={{ background: m.color }}
                    >
                      {m.who[0]}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {m.who} <span className="ml-1 text-xs font-normal text-muted">just now</span>
                      </p>
                      <p className="text-sm text-mist">{m.text}</p>
                    </div>
                  </div>
                ))}
                <div className="flex animate-rise items-center gap-2 text-xs text-muted" style={{ animationDelay: "2.3s" }}>
                  <span className="flex gap-0.5">
                    <span className="typing-dot h-1.5 w-1.5 rounded-full bg-blush-300" />
                    <span className="typing-dot h-1.5 w-1.5 rounded-full bg-blush-300" />
                    <span className="typing-dot h-1.5 w-1.5 rounded-full bg-blush-300" />
                  </span>
                  Aarav is typing…
                </div>
                <div className="rounded-xl border border-ink-600 bg-ink-850 px-4 py-3 text-sm text-muted">
                  Message #product-launch
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="relative z-10 mx-auto max-w-6xl px-6 pb-24">
        <h2 className="text-center text-3xl font-bold tracking-tight text-white">Everything your team needs</h2>
        <p className="mx-auto mt-3 max-w-xl text-center text-muted">
          Built for students and teams who want one place to collaborate.
        </p>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f, i) => (
            <div
              key={f.title}
              className="group animate-rise rounded-2xl border border-ink-700 bg-ink-900/70 p-6 transition hover:-translate-y-1 hover:border-blush-300/40"
              style={{ animationDelay: `${0.05 * i}s` }}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blush-300/10 text-lg font-bold text-blush-200 transition group-hover:bg-blush-300 group-hover:text-ink-950">
                {f.icon}
              </div>
              <h3 className="mt-4 font-semibold text-white">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="relative z-10 mx-auto max-w-6xl px-6 pb-24">
        <div className="relative overflow-hidden rounded-3xl border border-blush-300/20 bg-gradient-to-br from-ink-800 to-ink-900 px-8 py-14 text-center">
          <div className="pointer-events-none absolute inset-0 bg-blush-300/5" />
          <h2 className="relative text-3xl font-bold tracking-tight text-white">Ready to bring your team together?</h2>
          <p className="relative mt-3 text-muted">Sign up in seconds. No credit card, no setup.</p>
          <Link
            href="/signup"
            className="relative mt-8 inline-block rounded-xl bg-blush-300 px-7 py-3 font-semibold text-ink-950 transition hover:bg-blush-200"
          >
            Launch your workspace
          </Link>
        </div>
      </section>

      <footer className="relative z-10 border-t border-ink-700 py-8 text-center text-sm text-muted">
        © 2026 NexTalk · Built by{" "}
        <a href="https://github.com/sanskritijain0206-code" className="text-blush-300 hover:underline">
          Sanskriti Jain
        </a>
      </footer>
    </main>
  );
}
