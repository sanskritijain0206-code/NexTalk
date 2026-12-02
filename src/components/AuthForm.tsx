"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { isConfigured, supabase } from "@/lib/supabase";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!isConfigured) return;
    supabase()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session) router.replace("/app");
      });
  }, [router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!isConfigured) {
      setError("The app isn't connected to its database yet. Please try again later.");
      return;
    }
    if (mode === "signup") {
      if (!/^[a-z0-9_.]{3,24}$/.test(username)) {
        setError("Username must be 3–24 characters: lowercase letters, numbers, dots or underscores.");
        return;
      }
      if (password.length < 6) {
        setError("Password must be at least 6 characters.");
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        const { data: taken } = await supabase().from("profiles").select("id").eq("username", username).maybeSingle();
        if (taken) throw new Error("That username is already taken.");
        const { data, error } = await supabase().auth.signUp({
          email,
          password,
          options: {
            data: { username, full_name: fullName.trim() || username },
            emailRedirectTo: `${window.location.origin}/app`,
          },
        });
        if (error) throw error;
        if (!data.session) {
          setNotice("Almost there! We sent a confirmation link to your email. Click it, then sign in.");
          return;
        }
      } else {
        const { error } = await supabase().auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      router.replace("/app");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong.";
      setError(msg === "Invalid login credentials" ? "Wrong email or password." : msg);
    } finally {
      setBusy(false);
    }
  }

  const input =
    "w-full rounded-xl border border-ink-600 bg-ink-850 px-4 py-3 text-white placeholder:text-ink-500 outline-none transition focus:border-blush-300 focus:ring-4 focus:ring-blush-300/15";

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12">
      <div className="bg-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <div className="pointer-events-none absolute left-1/2 top-1/3 h-[420px] w-[420px] -translate-x-1/2 rounded-full bg-blush-300/10 blur-3xl" />

      <div className="relative w-full max-w-md animate-rise">
        <Link href="/" className="mb-8 flex items-center justify-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" className="h-10 w-10" />
          <span className="text-xl font-bold text-white">NexTalk</span>
        </Link>

        <div className="rounded-2xl border border-ink-700 bg-ink-900/90 p-8 shadow-2xl backdrop-blur">
          <h1 className="text-2xl font-bold text-white">{mode === "signup" ? "Create your account" : "Welcome back"}</h1>
          <p className="mt-1.5 text-sm text-muted">
            {mode === "signup" ? "Join your team on NexTalk in seconds." : "Sign in to continue to your workspace."}
          </p>

          <form onSubmit={submit} className="mt-7 space-y-4">
            {mode === "signup" && (
              <>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-mist">Full name</span>
                  <input className={input} value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Sanskriti Jain" required maxLength={60} />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-mist">Username</span>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted">@</span>
                    <input
                      className={`${input} pl-9`}
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ""))}
                      placeholder="sanskriti"
                      required
                      maxLength={24}
                    />
                  </div>
                </label>
              </>
            )}
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-mist">Email</span>
              <input className={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required autoComplete="email" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-mist">Password</span>
              <input
                className={input}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "signup" ? "At least 6 characters" : "Your password"}
                required
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
              />
            </label>

            {error && <p className="rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm text-red-300">{error}</p>}
            {notice && <p className="rounded-lg border border-blush-300/30 bg-blush-300/10 px-3 py-2 text-sm text-blush-100">{notice}</p>}

            <button
              disabled={busy}
              className="w-full rounded-xl bg-blush-300 py-3 font-semibold text-ink-950 transition hover:bg-blush-200 disabled:opacity-60"
            >
              {busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-muted">
            {mode === "signup" ? "Already have an account? " : "New to NexTalk? "}
            <Link href={mode === "signup" ? "/login" : "/signup"} className="font-medium text-blush-300 hover:underline">
              {mode === "signup" ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
