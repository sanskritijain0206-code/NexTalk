"use client";

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

/**
 * In-app video huddles.
 *
 * Media flows peer-to-peer over WebRTC (a full mesh, fine for small groups).
 * Supabase Realtime is only used for signalling: presence tells everyone who is
 * in the huddle, and broadcast messages carry the WebRTC offers, answers and
 * ICE candidates between two people. For every pair, the person with the
 * smaller user id starts the connection, so two people never call each other
 * at the same time.
 */

export type HuddleMember = { id: string; audio: boolean; video: boolean; screen: boolean; at: string };

type Signal =
  | { from: string; to: string; type: "offer" | "answer"; sdp: RTCSessionDescriptionInit }
  | { from: string; to: string; type: "ice"; candidate: RTCIceCandidateInit };

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  { urls: "stun:global.stun.twilio.com:3478" },
];

export class HuddleEngine {
  /** Channel whose huddle we are watching (and maybe in). */
  channelId: string | null = null;
  joined = false;
  members: HuddleMember[] = [];
  remotes = new Map<string, MediaStream>();
  peerState = new Map<string, RTCPeerConnectionState>();
  localStream: MediaStream | null = null;
  audio: MediaStreamTrack | null = null;
  video: MediaStreamTrack | null = null;
  screen: MediaStreamTrack | null = null;
  error = "";

  private rt: RealtimeChannel | null = null;
  private pcs = new Map<string, RTCPeerConnection>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();
  private joinedAt = "";

  constructor(
    private sb: SupabaseClient,
    public meId: string,
    private emit: () => void,
  ) {}

  setMe(id: string) {
    this.meId = id;
  }

  // ---------- watching (see who is in a channel's huddle) ----------
  watch(channelId: string | null) {
    if (!this.meId || this.joined || this.channelId === channelId) return;
    this.unwatch();
    this.channelId = channelId;
    if (!channelId) return;
    const rt = this.sb.channel(`huddle:${channelId}`, {
      config: { broadcast: { self: false }, presence: { key: this.meId } },
    });
    rt.on("presence", { event: "sync" }, () => this.onSync())
      .on("broadcast", { event: "signal" }, ({ payload }) => void this.onSignal(payload as Signal))
      .subscribe();
    this.rt = rt;
  }

  unwatch() {
    if (this.rt) void this.sb.removeChannel(this.rt);
    this.rt = null;
    this.channelId = null;
    this.members = [];
    this.emit();
  }

  private onSync() {
    if (!this.rt) return;
    const state = this.rt.presenceState<Omit<HuddleMember, "id">>();
    this.members = Object.entries(state)
      .map(([id, metas]) => {
        const m = metas[0] as Partial<HuddleMember>;
        return { id, audio: Boolean(m.audio), video: Boolean(m.video), screen: Boolean(m.screen), at: m.at ?? "" };
      })
      .sort((a, b) => a.at.localeCompare(b.at));
    if (this.joined) {
      for (const m of this.members) {
        if (m.id !== this.meId && !this.pcs.has(m.id) && this.meId < m.id) void this.call(m.id);
      }
      for (const id of [...this.pcs.keys()]) if (!this.members.some((m) => m.id === id)) this.dropPeer(id);
    }
    this.emit();
  }

  // ---------- joining and leaving ----------
  async join() {
    if (!this.rt || this.joined) return;
    this.error = "";
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: { width: { ideal: 640 }, height: { ideal: 360 } },
      });
      this.audio = s.getAudioTracks()[0] ?? null;
      this.video = s.getVideoTracks()[0] ?? null;
    } catch {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.audio = s.getAudioTracks()[0] ?? null;
        this.error = "Camera not available, so you joined with audio only.";
      } catch {
        this.error = "NexTalk couldn't use your microphone or camera. Allow access in your browser to talk; you can still see and hear others.";
      }
    }
    this.joined = true;
    this.joinedAt = new Date().toISOString();
    this.rebuildLocal();
    await this.publish();
    this.emit();
  }

  async leave() {
    if (!this.joined) return;
    this.joined = false;
    try {
      await this.rt?.untrack();
    } catch {
      /* already disconnected */
    }
    for (const id of [...this.pcs.keys()]) this.dropPeer(id);
    for (const t of [this.audio, this.video, this.screen]) t?.stop();
    this.audio = this.video = this.screen = null;
    this.localStream = null;
    this.error = "";
    this.emit();
  }

  async destroy() {
    await this.leave();
    this.unwatch();
  }

  // ---------- controls ----------
  async toggleMic() {
    if (!this.audio) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.audio = s.getAudioTracks()[0];
        await this.replaceAll("audio", this.audio);
        this.error = "";
      } catch {
        this.error = "Microphone access was blocked.";
      }
    } else {
      this.audio.enabled = !this.audio.enabled;
    }
    await this.publish();
    this.emit();
  }

  async toggleCamera() {
    if (this.video) {
      this.video.stop();
      this.video = null;
      if (!this.screen) await this.replaceAll("video", null);
    } else {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 } } });
        this.video = s.getVideoTracks()[0];
        if (!this.screen) await this.replaceAll("video", this.video);
        this.error = "";
      } catch {
        this.error = "Camera access was blocked.";
      }
    }
    this.rebuildLocal();
    await this.publish();
    this.emit();
  }

  async toggleScreen() {
    if (this.screen) return this.stopScreen();
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true });
      this.screen = s.getVideoTracks()[0];
      this.screen.onended = () => void this.stopScreen();
      await this.replaceAll("video", this.screen);
      this.rebuildLocal();
      await this.publish();
      this.emit();
    } catch {
      /* the person cancelled the screen picker */
    }
  }

  private async stopScreen() {
    if (!this.screen) return;
    this.screen.stop();
    this.screen = null;
    await this.replaceAll("video", this.video);
    this.rebuildLocal();
    await this.publish();
    this.emit();
  }

  get micOn() {
    return Boolean(this.audio?.enabled);
  }

  // ---------- WebRTC ----------
  private publish() {
    if (!this.joined || !this.rt) return Promise.resolve();
    return this.rt.track({
      audio: this.micOn,
      video: Boolean(this.video || this.screen),
      screen: Boolean(this.screen),
      at: this.joinedAt,
    });
  }

  private rebuildLocal() {
    const v = this.screen ?? this.video;
    this.localStream = v ? new MediaStream([v]) : null;
  }

  private send(to: string, payload: Record<string, unknown>) {
    void this.rt?.send({ type: "broadcast", event: "signal", payload: { ...payload, from: this.meId, to } });
  }

  private transceiver(pc: RTCPeerConnection, kind: "audio" | "video") {
    return pc.getTransceivers().find((t) => t.receiver.track?.kind === kind);
  }

  private async attachTracks(pc: RTCPeerConnection) {
    const a = this.transceiver(pc, "audio");
    const v = this.transceiver(pc, "video");
    if (a) {
      a.direction = "sendrecv";
      await a.sender.replaceTrack(this.audio);
    }
    if (v) {
      v.direction = "sendrecv";
      await v.sender.replaceTrack(this.screen ?? this.video);
    }
  }

  private async replaceAll(kind: "audio" | "video", track: MediaStreamTrack | null) {
    await Promise.all([...this.pcs.values()].map((pc) => this.transceiver(pc, kind)?.sender.replaceTrack(track)));
  }

  private makePeer(id: string) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pcs.set(id, pc);
    this.peerState.set(id, "new");
    pc.ontrack = (e) => {
      const prev = this.remotes.get(id);
      const tracks = (prev?.getTracks() ?? []).filter((t) => t.kind !== e.track.kind);
      this.remotes.set(id, new MediaStream([...tracks, e.track]));
      e.track.onunmute = () => this.emit();
      e.track.onmute = () => this.emit();
      this.emit();
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) this.send(id, { type: "ice", candidate: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      this.peerState.set(id, pc.connectionState);
      if (pc.connectionState === "failed" && this.meId < id && this.joined) {
        this.dropPeer(id);
        void this.call(id);
      }
      this.emit();
    };
    return pc;
  }

  private async call(id: string) {
    const pc = this.makePeer(id);
    pc.addTransceiver("audio", { direction: "sendrecv" });
    pc.addTransceiver("video", { direction: "sendrecv" });
    await this.attachTracks(pc);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.send(id, { type: "offer", sdp: { type: offer.type, sdp: offer.sdp } });
  }

  private async onSignal(s: Signal) {
    if (!this.joined || s.to !== this.meId) return;
    try {
      if (s.type === "offer") {
        let pc = this.pcs.get(s.from);
        if (pc && pc.signalingState !== "stable") {
          this.dropPeer(s.from);
          pc = undefined;
        }
        pc ??= this.makePeer(s.from);
        await pc.setRemoteDescription(s.sdp);
        await this.attachTracks(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.send(s.from, { type: "answer", sdp: { type: answer.type, sdp: answer.sdp } });
        await this.flushIce(s.from, pc);
      } else if (s.type === "answer") {
        const pc = this.pcs.get(s.from);
        if (pc?.signalingState === "have-local-offer") {
          await pc.setRemoteDescription(s.sdp);
          await this.flushIce(s.from, pc);
        }
      } else if (s.type === "ice") {
        const pc = this.pcs.get(s.from);
        if (pc?.remoteDescription) await pc.addIceCandidate(s.candidate).catch(() => {});
        else this.pendingIce.set(s.from, [...(this.pendingIce.get(s.from) ?? []), s.candidate]);
      }
    } catch (e) {
      console.warn("[huddle] signalling error", e);
    }
  }

  private async flushIce(id: string, pc: RTCPeerConnection) {
    const queued = this.pendingIce.get(id) ?? [];
    this.pendingIce.delete(id);
    for (const c of queued) await pc.addIceCandidate(c).catch(() => {});
  }

  private dropPeer(id: string) {
    this.pcs.get(id)?.close();
    this.pcs.delete(id);
    this.pendingIce.delete(id);
    this.remotes.delete(id);
    this.peerState.delete(id);
  }
}
