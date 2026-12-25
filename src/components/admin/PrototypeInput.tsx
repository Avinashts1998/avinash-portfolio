import { useState } from "react";
import { MousePointerClick } from "lucide-react";
import { parsePrototypeInput } from "../../utils/prototypeEmbed";

/** Paste box for a prototype link or embed code. `onAdd` returns an error to show, or nothing when added. */
export default function PrototypeInput({ onAdd }: { onAdd: (entry: string) => string | void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const parsed = parsePrototypeInput(text);
    const problem = parsed.entry ? onAdd(parsed.entry) : parsed.error;
    setError(problem || null);
    if (!problem) setText("");
  };

  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3 space-y-2">
      <label htmlFor="prototype-embed" className="flex items-center gap-1.5 text-xs font-sans font-semibold text-[var(--ink)]">
        <MousePointerClick size={13} /> Interactive prototype
      </label>
      <div className="flex items-start gap-2">
        <textarea
          id="prototype-embed"
          rows={2}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              add();
            }
          }}
          aria-invalid={Boolean(error)}
          aria-describedby="prototype-embed-help"
          className="flex-1 min-w-0 px-3 py-2 bg-[var(--card)] border border-[var(--line)] rounded-xl text-xs font-mono text-[var(--ink)] resize-none focus:outline-none focus:border-[var(--blue)]"
          placeholder="Paste a prototype link or its <iframe> embed code"
        />
        <button
          type="button"
          onClick={add}
          className="px-4 py-2 rounded-xl text-xs font-sans font-semibold bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
        >
          Add prototype
        </button>
      </div>
      <p id="prototype-embed-help" role={error ? "alert" : undefined} className={`text-[11px] font-sans ${error ? "text-red-500" : "text-[var(--ink-soft)]"}`}>
        {error || "Works with Figma, ProtoPie, Framer and other tools that allow embedding. Set the prototype to be viewable by anyone with the link."}
      </p>
    </div>
  );
}
