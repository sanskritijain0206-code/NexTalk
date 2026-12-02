import { Fragment, type ReactNode } from "react";

/**
 * Renders a small, safe subset of Markdown used in chat messages:
 * ```code blocks```, `inline code`, **bold**, _italic_, ~strike~, links and @mentions.
 * Everything is rendered as React elements, never raw HTML.
 */
export default function RichText({ text, usernames }: { text: string; usernames: Set<string> }) {
  const blocks = text.split(/```/);
  return (
    <>
      {blocks.map((block, i) =>
        i % 2 === 1 ? (
          <pre
            key={i}
            className="my-1 overflow-x-auto rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 font-mono text-[13px] text-blush-100"
          >
            {block.replace(/^\n/, "")}
          </pre>
        ) : (
          <Fragment key={i}>{inline(block, usernames)}</Fragment>
        ),
      )}
    </>
  );
}

const TOKEN =
  /(`[^`\n]+`|\*\*[^*\n]+\*\*|(?<![\w])_[^_\n]+_(?![\w])|~[^~\n]+~|https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]|@[a-z0-9_.]{3,24})/gi;

function inline(text: string, usernames: Set<string>): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(TOKEN)) {
    const tok = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    last = at + tok.length;
    const key = `t${k++}`;
    if (tok.startsWith("`")) {
      out.push(
        <code key={key} className="rounded bg-ink-950 px-1.5 py-0.5 font-mono text-[13px] text-blush-200">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**")) {
      out.push(<strong key={key} className="font-semibold text-white">{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("_")) {
      out.push(<em key={key}>{tok.slice(1, -1)}</em>);
    } else if (tok.startsWith("~")) {
      out.push(<s key={key} className="opacity-70">{tok.slice(1, -1)}</s>);
    } else if (tok.startsWith("@")) {
      const name = tok.slice(1).toLowerCase();
      out.push(
        usernames.has(name) || name === "channel" || name === "here" ? (
          <span key={key} className="rounded bg-blush-300/15 px-1 font-medium text-blush-200">
            {tok}
          </span>
        ) : (
          tok
        ),
      );
    } else {
      out.push(
        <a
          key={key}
          href={tok}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all text-blush-300 underline decoration-blush-300/40 underline-offset-2 hover:decoration-blush-300"
        >
          {tok}
        </a>,
      );
    }
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
