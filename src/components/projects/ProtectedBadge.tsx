import { Lock } from "lucide-react";

/** Solid round lock for the corner of a password-protected project's card, with a tooltip on hover or focus. */
export default function ProtectedBadge() {
  return (
    <span
      role="img"
      aria-label="Project is protected"
      tabIndex={0}
      className="group/lock relative pointer-events-auto inline-flex items-center justify-center w-9 h-9 rounded-full bg-white text-neutral-900 shadow-[0_4px_14px_rgba(0,0,0,0.16)] shrink-0"
    >
      <Lock size={16} strokeWidth={2.2} aria-hidden="true" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-full mt-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 bg-black/75 border border-white/10 backdrop-blur-md text-white text-[12px] font-sans font-medium leading-none opacity-0 -translate-y-1 transition-[opacity,transform] duration-200 group-hover/lock:opacity-100 group-hover/lock:translate-y-0 group-hover/lock:delay-150 group-focus-visible/lock:opacity-100 group-focus-visible/lock:translate-y-0"
      >
        Project is protected
      </span>
    </span>
  );
}
