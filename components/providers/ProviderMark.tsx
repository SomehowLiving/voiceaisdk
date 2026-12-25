// Simple geometric marks for each provider. They hold the logo slots the layout
// expects (sidebar, cards, tables, diagrams) without reproducing vendor logos.

type MarkProps = { id: string; size?: number; className?: string };

const MARKS: Record<string, { color: string; body: React.ReactNode }> = {
  deepgram: {
    color: "#13ef93",
    body: <path d="M3 2h5a6 6 0 010 12H3V9.5h5a1.5 1.5 0 000-3H3z" fill="currentColor" />,
  },
  elevenlabs: {
    color: "#f2eee6",
    body: <path d="M4 2h2.6v12H4zM9.4 5H12v6H9.4z" fill="currentColor" />,
  },
  cartesia: {
    color: "#9d8bff",
    body: <path d="M2 2h1.6v10.4H14V14H2zM6 9.5 9 5l2 2.4L13.6 3v7H6z" fill="currentColor" />,
  },
  assemblyai: {
    color: "#4aa8ff",
    body: <path d="M8 2l6 12h-3.2L8 8.2 5.2 14H2z" fill="currentColor" />,
  },
  openai: {
    color: "#c9ccd1",
    body: <path d="M8 1.5 13.6 4.8v6.4L8 14.5 2.4 11.2V4.8zM8 5a3 3 0 100 6 3 3 0 000-6z" fill="currentColor" fillRule="evenodd" />,
  },
  groq: {
    color: "#ff5a36",
    body: <path d="M9.5 1 3 9h4l-1 6 7-8.5H8.6z" fill="currentColor" />,
  },
  sarvam: {
    color: "#ff8a3d",
    body: <path d="M8 1.5a6.5 6.5 0 106.5 6.5H11a3 3 0 11-3-3zM10 1.8V6h4.2A6.5 6.5 0 0010 1.8z" fill="currentColor" />,
  },
  whisper: {
    color: "#e8a33c",
    body: (
      <>
        <rect x="2" y="3" width="12" height="8" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M1 13h14" stroke="currentColor" strokeWidth="1.8" />
        <path d="M6 7h1M8 6v3M10 6.5v2" stroke="currentColor" strokeWidth="1.2" />
      </>
    ),
  },
  moonshine: {
    color: "#5b8cff",
    body: <path d="M10.5 1.8a6.4 6.4 0 103.7 9.4 5.6 5.6 0 01-3.7-9.4z" fill="currentColor" />,
  },
  kokoro: {
    color: "#f5f5f5",
    body: <path d="M2 6.5h2v3H2zM5.3 4h2v8h-2zM8.7 2h2v12h-2zM12 5.5h2v5h-2z" fill="currentColor" />,
  },
  silero: {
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
  mock: {
    color: "#2ed3c6",
    body: <path d="M2 3h12v8H7l-3 3v-3H2z" fill="currentColor" />,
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
