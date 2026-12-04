// Simple geometric marks for each provider. They hold the logo slots the layout
// expects (sidebar, cards, tables, diagrams) without reproducing vendor logos.

type MarkProps = { id: string; size?: number; className?: string };

const MARKS: Record<string, { color: string; body: React.ReactNode }> = {
  local: {
    color: "#e8a33c",
    body: (
      <>
        <rect x="2" y="3" width="12" height="8" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M1 13h14" stroke="currentColor" strokeWidth="1.8" />
        <path d="M6 7h1M8 6v3M10 6.5v2" stroke="currentColor" strokeWidth="1.2" />
      </>
    ),
  },
  openai: {
    color: "#f5f5f5",
    body: (
      <>
        <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="8" cy="8" r="2.2" fill="currentColor" />
      </>
    ),
  },
  deepgram: {
    color: "#13ef93",
    body: <path d="M3 2h5a6 6 0 010 12H3V9.5h5a1.5 1.5 0 000-3H3z" fill="currentColor" />,
  },
  elevenlabs: {
    color: "#f5f5f5",
    body: <path d="M4.5 2h2.4v12H4.5zM9.1 2h2.4v12H9.1z" fill="currentColor" />,
  },
  cartesia: {
    color: "#7b8cff",
    body: <path d="M1 8c2-5 4-5 6 0s4 5 6 0 1.5-2 2-2" fill="none" stroke="currentColor" strokeWidth="2" />,
  },
  assemblyai: {
    color: "#2f6bff",
    body: <path d="M8 2 14 14h-3l-3-6.5L5 14H2z" fill="currentColor" />,
  },
  google: {
    color: "#4285f4",
    body: (
      <>
        <rect x="1.5" y="6" width="3" height="4" fill="#4285f4" />
        <rect x="5" y="4" width="3" height="8" fill="#ea4335" />
        <rect x="8.5" y="5" width="3" height="6" fill="#fbbc05" />
        <rect x="12" y="6.5" width="3" height="3" fill="#34a853" />
      </>
    ),
  },
  azure: {
    color: "#3d8bff",
    body: <path d="M2 13 7 3h3l4 10zM6.5 10.5h4.5L8.7 6z" fill="currentColor" fillRule="evenodd" />,
  },
  aws: {
    color: "#ff9900",
    body: (
      <>
        <path d="M2 10c3.5 2.6 8.5 2.6 12 0" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M11.5 9.2 14.4 9.6l-.6 2.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M4 3h8v4H4z" fill="currentColor" opacity=".7" />
      </>
    ),
  },
  gladia: {
    color: "#ff4fb8",
    body: (
      <>
        <circle cx="8" cy="8" r="3" fill="currentColor" />
        <path
          d="M8 1v2.5M8 12.5V15M1 8h2.5M12.5 8H15M3 3l1.8 1.8M11.2 11.2 13 13M13 3l-1.8 1.8M4.8 11.2 3 13"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </>
    ),
  },
  speechmatics: {
    color: "#2ed3c6",
    body: <path d="M2 3h12v8H7l-3 3v-3H2z" fill="currentColor" />,
  },
  rime: {
    color: "#b8f34a",
    body: (
      <>
        <rect x="4.5" y="1.5" width="7" height="13" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M7 12h2" stroke="currentColor" strokeWidth="1.4" />
      </>
    ),
  },
  "ai-sdk": {
    color: "#f5f5f5",
    body: <path d="M8 2.5 14 13.5H2z" fill="currentColor" />,
  },
  mastra: {
    color: "#f5f5f5",
    body: <path d="M1.5 12 4.5 4l2.5 6 2.5-6 3 8h-2l-1-2.8L8 12H6L4.5 8.2 3.5 12z" fill="currentColor" />,
  },
  "openai-agents": {
    color: "#f5f5f5",
    body: (
      <>
        <circle cx="8" cy="8" r="5.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8 4.2v7.6M4.2 8h7.6" stroke="currentColor" strokeWidth="1.4" />
      </>
    ),
  },
  mcp: {
    color: "#e8a33c",
    body: (
      <path d="M5.5 1.5v4M10.5 1.5v4M3.5 5.5h9v2.5a4.5 4.5 0 01-9 0zM8 12.5v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    ),
  },
  twilio: {
    color: "#f22f46",
    body: (
      <>
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="6" cy="6" r="1.2" fill="currentColor" />
        <circle cx="10" cy="6" r="1.2" fill="currentColor" />
        <circle cx="6" cy="10" r="1.2" fill="currentColor" />
        <circle cx="10" cy="10" r="1.2" fill="currentColor" />
      </>
    ),
  },
  livekit: {
    color: "#f5f5f5",
    body: <path d="M3 2h2.5v9.5H11V14H3zM11 7.5h2.5V10H11z" fill="currentColor" />,
  },
};

export function hasMark(id: string) {
  return id in MARKS;
}

export function markColor(id: string) {
  return MARKS[id]?.color ?? "#8d8e93";
}

export function ProviderMark({ id, size = 14, className }: MarkProps) {
  const mark = MARKS[id];
  if (!mark) return null;
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
      style={{ color: mark.color, flexShrink: 0 }}
    >
      {mark.body}
    </svg>
  );
}
