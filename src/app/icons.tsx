import type { StateKey } from "@/lib/format";

const base = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect width="24" height="24" rx="6" fill="var(--primary)" />
      <path d="M3 13h4l2-5 3 9 2.5-6H21" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StateIcon({ state }: { state: StateKey }) {
  if (state === "up") return <svg {...base}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
  if (state === "down") return <svg {...base}><path d="M12 6v7" /><path d="M12 17.5v.01" /></svg>;
  if (state === "paused") return <svg {...base}><path d="M9 6v12" /><path d="M15 6v12" /></svg>;
  return <svg {...base}><circle cx="12" cy="12" r="7" /><path d="M12 8v4l2.5 1.5" /></svg>;
}

export function ChevronDown() {
  return <svg {...base} width={14} height={14}><path d="m6 9 6 6 6-6" /></svg>;
}

export function Megaphone() {
  return (
    <svg {...base} width={18} height={18}>
      <path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z" />
      <path d="M15.5 9a4 4 0 0 1 0 6" />
    </svg>
  );
}
