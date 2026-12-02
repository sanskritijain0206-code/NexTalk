import { initials } from "@/lib/format";
import type { Profile } from "@/lib/types";

export default function Avatar({
  profile,
  size = 36,
  online,
}: {
  profile?: Profile;
  size?: number;
  online?: boolean;
}) {
  const name = profile?.full_name || profile?.username || "?";
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <span
        className="flex h-full w-full items-center justify-center rounded-lg font-bold text-ink-950 select-none"
        style={{ background: profile?.avatar_color ?? "#5a4c58", fontSize: Math.max(10, size * 0.38) }}
        title={name}
      >
        {initials(name)}
      </span>
      {online !== undefined && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-ink-900 ${online ? "bg-emerald-400" : "bg-ink-500"}`}
          style={{ width: Math.max(9, size * 0.3), height: Math.max(9, size * 0.3) }}
        />
      )}
    </span>
  );
}
