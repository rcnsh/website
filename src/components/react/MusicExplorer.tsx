import { useEffect, useRef, useState } from "react";
import type { Artist, TimeRange, Track } from "@/lib/spotify";
import { formatClock } from "@/lib/clock";
import { cn } from "@/lib/utils";

const RANGES: { id: TimeRange; label: string }[] = [
  { id: "short_term", label: "4 weeks" },
  { id: "medium_term", label: "6 months" },
  { id: "long_term", label: "all time" },
];

type Props = {
  initialRange: TimeRange;
  initialTracks: Track[];
  initialArtists: Artist[];
  initialFailed: boolean;
};

type Bucket = { tracks: Track[]; artists: Artist[]; failed: boolean };

export default function MusicExplorer({
  initialRange,
  initialTracks,
  initialArtists,
  initialFailed,
}: Props) {
  const [range, setRange] = useState<TimeRange>(initialRange);
  const [view, setView] = useState<"tracks" | "artists">("tracks");
  const initial: Bucket = { tracks: initialTracks, artists: initialArtists, failed: initialFailed };
  const [cache, setCache] = useState<Partial<Record<TimeRange, Bucket>>>({ [initialRange]: initial });

  const choose = (next: TimeRange) => {
    setCache((prev) => (prev[next]?.failed ? { ...prev, [next]: undefined } : prev));
    setRange(next);
  };

  useEffect(() => {
    if (cache[range]) return;

    let alive = true;

    fetch(`/api/spotify/top?range=${range}`)
      .then((r) => r.json() as Promise<{ tracks: Track[]; artists: Artist[]; error?: boolean }>)
      .then((data) => {
        if (!alive) return;
        setCache((prev) => ({
          ...prev,
          [range]: {
            tracks: data.tracks,
            artists: data.artists,
            failed: Boolean(data.error),
          },
        }));
      })
      .catch(() => {
        if (alive)
          setCache((prev) => ({
            ...prev,
            [range]: { tracks: [], artists: [], failed: true },
          }));
      });

    return () => {
      alive = false;
    };
  }, [range, cache]);

  const bucket = cache[range];

  const lastResolved = useRef(initial);
  useEffect(() => {
    if (bucket) lastResolved.current = bucket;
  }, [bucket]);

  const shown = bucket ?? lastResolved.current;
  const items = view === "tracks" ? shown.tracks : shown.artists;
  const stale = !bucket;

  return (
    <>
      <div className="mb-4 flex min-h-4 items-center">
        <h2 className="label">Top</h2>
      </div>

      <div className="mb-[18px] flex flex-wrap items-baseline gap-x-6 gap-y-3 font-mono text-xs">
        <div className="flex gap-4">
          {(["tracks", "artists"] as const).map((option) => (
            <Switch key={option} pressed={view === option} onClick={() => setView(option)}>
              {option}
            </Switch>
          ))}
        </div>

        <span aria-hidden="true" className="hidden text-line-strong sm:inline">/</span>

        <div className="flex gap-4">
          {RANGES.map((option) => (
            <Switch key={option.id} pressed={range === option.id} onClick={() => choose(option.id)}>
              {option.label}
            </Switch>
          ))}
        </div>

        {stale && <span className="text-ink-faint">loading…</span>}
      </div>

      <div
        className={cn(
          "transition-opacity duration-200",
          stale && "pointer-events-none opacity-40",
        )}
        aria-busy={stale || undefined}
      >
        {items.length === 0 ? (
          <p className="py-6 text-sm text-ink-faint">
            {shown.failed
              ? "Couldn't reach Spotify just now."
              : `Nothing listened to in this period.`}
          </p>
        ) : view === "tracks" ? (
          <ol className="divide-y divide-line-soft border-t border-line-soft">
            {/* biome-ignore-start lint/suspicious/noArrayIndexKey: the index
              disambiguates repeated titles. Switching range replaces the whole
              list, so rows never reorder in place. */}
            {shown.tracks.map((track, i) => (
              <li
                key={`${track.title}-${i}`}
                className={cn("flex items-center gap-3.5 py-2.5", track.url && "row-mark group")}
              >
                  <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-ink-faint">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {track.image ? (
                    <img
                      src={track.image}
                      alt=""
                      width={36}
                      height={36}
                      loading="lazy"
                      className="h-9 w-9 shrink-0 rounded-xs bg-raised object-cover"
                    />
                  ) : (
                    <div className="h-9 w-9 shrink-0 rounded-xs bg-raised" />
                  )}
                  <div className="min-w-0 flex-1">
                    <SpotifyLink
                      url={track.url}
                      className={cn(
                        "block truncate text-[0.9375rem] text-ink transition-colors group-hover:text-brand-alt",
                        track.url && "after:absolute after:inset-0",
                      )}
                    >
                      {track.title}
                    </SpotifyLink>
                    <span className="mt-px block truncate text-[12.5px] text-ink-dim">
                      {track.artists}
                    </span>
                  </div>
                  {track.durationMs && (
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-faint">
                      {formatClock(track.durationMs / 1000)}
                    </span>
                  )}
              </li>
            ))}
            {/* biome-ignore-end lint/suspicious/noArrayIndexKey: see above */}
          </ol>
        ) : (
          <ul className="grid grid-cols-2 gap-x-4 gap-y-[22px] sm:grid-cols-4">
            {/* biome-ignore-start lint/suspicious/noArrayIndexKey: as above —
              repeated names, and the list is replaced wholesale. */}
            {shown.artists.map((artist, i) => (
              <li key={`${artist.name}-${i}`}>
                <SpotifyLink url={artist.url} className={cn("block", artist.url && "group")}>
                  <div className="aspect-square overflow-hidden rounded-card bg-raised">
                    {artist.image && (
                      <img
                        src={artist.image}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover transition-opacity duration-300 group-hover:opacity-80"
                      />
                    )}
                  </div>
                  <p className="mt-2 truncate text-sm text-ink transition-colors group-hover:text-brand-alt">
                    {artist.name}
                  </p>
                  <p className="font-mono text-[10.5px] tabular-nums text-ink-faint">
                    {String(i + 1).padStart(2, "0")}
                  </p>
                </SpotifyLink>
              </li>
            ))}
            {/* biome-ignore-end lint/suspicious/noArrayIndexKey: see above */}
          </ul>
        )}
      </div>
    </>
  );
}

function SpotifyLink({
  url,
  className,
  children,
}: {
  url: string | null;
  className: string;
  children: React.ReactNode;
}) {
  if (!url) return <div className={className}>{children}</div>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

function Switch({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "relative border-b pb-0.5 transition-colors after:absolute after:inset-x-0 after:-inset-y-[0.625rem]",
        pressed
          ? "border-brand text-ink"
          : "border-transparent text-ink-faint hover:text-ink-dim",
      )}
    >
      {children}
    </button>
  );
}
