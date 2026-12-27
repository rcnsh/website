import { useEffect, useState } from "react";

type Props = {
  maxLength: number;
  onRemaining: (remaining: number) => void;
};

const DRAFT_KEY = "guestbook:draft";

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function clearDraft(): void {
  storage()?.removeItem(DRAFT_KEY);
}

export default function GuestbookForm({ maxLength, onRemaining }: Props) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const draft = storage()?.getItem(DRAFT_KEY);
    clearDraft();
    if (draft) setMessage(draft.slice(0, maxLength));

    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, [maxLength]);

  const remaining = maxLength - message.length;
  const empty = message.trim().length === 0;

  useEffect(() => {
    onRemaining(remaining);
    return () => onRemaining(maxLength);
  }, [remaining, maxLength, onRemaining]);

  return (
    <form
      method="POST"
      action="/api/guestbook/sign#gb-sign"
      className="mt-4 flex flex-1 flex-col"
      onSubmit={() => {
        try {
          storage()?.setItem(DRAFT_KEY, message);
        } catch {
        }
        setPending(true);
      }}
    >
      <textarea
        name="message"
        value={message}
        onChange={(e) => setMessage(e.target.value.slice(0, maxLength))}
        rows={2}
        maxLength={maxLength}
        placeholder="Leave a message…"
        aria-label="Your guestbook message"
        aria-describedby="gb-remaining"
        className="min-h-[92px] w-full flex-1 resize-none rounded-[6px] border border-line-soft bg-base px-3.5 py-3 text-[0.9375rem] leading-[1.55] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
      />

      <button
        type="submit"
        disabled={pending || empty}
        className="mt-3 inline-flex h-[34px] shrink-0 items-center self-start rounded-[6px] border border-ink bg-ink px-3.5 text-[0.84375rem] font-medium text-(color:--color-base) press hover:bg-white disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-ink"
      >
        {pending ? "Signing…" : "Sign"}
      </button>
    </form>
  );
}
