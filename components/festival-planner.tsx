"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { LastFmImportResult } from "@/lib/lastfm/types";
import {
  buildRecommendations,
  findClashesForSet,
  scoreSet,
} from "@/lib/planner/scheduling";
import type { FestivalAct, FestivalData, FestivalSet } from "@/lib/planner/types";

type Props = {
  festival: FestivalData;
};

type WeightMap = Record<string, number>;

type GroupedStage = {
  stage: string;
  stageTheme?: string;
  sets: FestivalSet[];
};

type GroupedDay = {
  day: string;
  stages: GroupedStage[];
  sets: FestivalSet[];
};

const STAGE_ORDER = [
  "GENERATOR",
  "FACTORY",
  "SOUND GARDEN",
  "ARCHIVE",
  "BASS SHELTER",
  "PORT STAGE",
  "SAURUS",
  "GENESIS",
  "HIVE",
  "CIRCLE",
  "BOOMBOX",
  "PORT",
  "RED BULL SAURUS",
];
const TIMELINE_SLOT_MS = 30 * 60 * 1000;
const TIMELINE_ROW_HEIGHT = 80;
const MIN_WEIGHT = 0;
const MAX_WEIGHT = 10;

/* ─── helpers ─── */

function formatDay(day: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
}

function formatClockFromMs(value: number) {
  const date = new Date(value);
  return `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
}

function formatTimeRange(set: FestivalSet) {
  return `${set.start}–${set.end}`;
}

function sourceLabel(source: FestivalAct["source"]) {
  if (source === "both") return "lineup + timetable";
  if (source === "timetable") return "timetable only";
  return "lineup only";
}

function getStageOrder(stage: string) {
  const index = STAGE_ORDER.indexOf(stage.toUpperCase());
  return index === -1 ? STAGE_ORDER.length + 1 : index;
}

function sortStages(left: string, right: string) {
  const leftOrder = getStageOrder(left);
  const rightOrder = getStageOrder(right);
  if (leftOrder !== rightOrder) return leftOrder - rightOrder;
  return left.localeCompare(right);
}

function getStageAccent(stage: string) {
  const upper = stage.toUpperCase();
  if (upper.includes("GENESIS") || upper === "GENERATOR")
    return { border: "border-cyan-400", text: "text-cyan-400", bg: "bg-cyan-400/10" };
  if (upper === "FACTORY" || /\bHIVE\b/.test(upper))
    return { border: "border-fuchsia-400", text: "text-fuchsia-400", bg: "bg-fuchsia-400/10" };
  if (upper === "SOUND GARDEN" || upper.includes("CIRCLE"))
    return { border: "border-emerald-400", text: "text-emerald-400", bg: "bg-emerald-400/10" };
  if (upper === "ARCHIVE" || upper.includes("BOOMBOX"))
    return { border: "border-amber-400", text: "text-amber-400", bg: "bg-amber-400/10" };
  if (upper === "BASS SHELTER")
    return { border: "border-lime-400", text: "text-lime-400", bg: "bg-lime-400/10" };
  if (upper.includes("PORT"))
    return { border: "border-rose-400", text: "text-rose-400", bg: "bg-rose-400/10" };
  if (upper.includes("SAURUS"))
    return { border: "border-red-400", text: "text-red-400", bg: "bg-red-400/10" };
  return { border: "border-zinc-500", text: "text-zinc-400", bg: "bg-zinc-500/10" };
}

function floorToSlot(value: number) {
  return Math.floor(value / TIMELINE_SLOT_MS) * TIMELINE_SLOT_MS;
}

function ceilToSlot(value: number) {
  return Math.ceil(value / TIMELINE_SLOT_MS) * TIMELINE_SLOT_MS;
}

function isHour(slotMs: number) {
  return new Date(slotMs).getUTCMinutes() === 0;
}

/* ─── weight ↔ stars ─── */

function weightToStars(weight: number): number {
  if (weight <= 0) return 0;
  if (weight <= 2) return 1;
  if (weight <= 4) return 2;
  if (weight <= 6) return 3;
  if (weight <= 8) return 4;
  return 5;
}

function starsToWeight(stars: number): number {
  switch (stars) {
    case 1:
      return 2;
    case 2:
      return 4;
    case 3:
      return 6;
    case 4:
      return 8;
    case 5:
      return 10;
    default:
      return 0;
  }
}

function clampWeight(value: number) {
  return Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, Math.round(value)));
}

function sanitizeWeightMap(value: unknown): WeightMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const next: WeightMap = {};

  for (const [key, rawValue] of Object.entries(value)) {
    if (typeof rawValue !== "number" || !Number.isFinite(rawValue)) {
      continue;
    }

    const weight = clampWeight(rawValue);

    if (weight > 0) {
      next[key] = weight;
    }
  }

  return next;
}

/* ─── storage ─── */

function readWeights(storageKey: string): WeightMap {
  if (typeof window === "undefined") return {};

  try {
    const raw = window.localStorage.getItem(storageKey);

    return raw ? sanitizeWeightMap(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

function writeWeights(storageKey: string, weights: WeightMap) {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(sanitizeWeightMap(weights)));
  } catch {
    // Ignore storage write failures (private mode, quota exceeded, etc.)
  }
}

function useStoredWeights(storageKey: string) {
  const [weights, setWeights] = useState<WeightMap>(() => readWeights(storageKey));

  useEffect(() => {
    const handler = (e: StorageEvent) => {
      if (e.key && e.key !== storageKey) return;
      setWeights(readWeights(storageKey));
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  }, [storageKey]);

  const persistWeights = (next: WeightMap | ((current: WeightMap) => WeightMap)) => {
    setWeights((current) => {
      const resolved = typeof next === "function" ? next(current) : next;
      const sanitized = sanitizeWeightMap(resolved);
      writeWeights(storageKey, sanitized);
      return sanitized;
    });
  };

  return [weights, persistWeights] as const;
}

/* ─── grouping ─── */

function groupFestivalDays(sets: FestivalSet[]) {
  const dayMap = new Map<string, Map<string, GroupedStage>>();

  for (const set of sets) {
    const dayBucket = dayMap.get(set.day) ?? new Map<string, GroupedStage>();
    const stageBucket = dayBucket.get(set.stage) ?? {
      stage: set.stage,
      stageTheme: set.stageTheme,
      sets: [],
    };

    stageBucket.sets.push(set);
    if (!stageBucket.stageTheme && set.stageTheme) stageBucket.stageTheme = set.stageTheme;

    dayBucket.set(set.stage, stageBucket);
    dayMap.set(set.day, dayBucket);
  }

  return [...dayMap.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([day, stages]) => ({
      day,
      stages: [...stages.values()]
        .map((s) => ({ ...s, sets: [...s.sets].sort((a, b) => a.startMs - b.startMs) }))
        .sort((a, b) => sortStages(a.stage, b.stage)),
      sets: [...stages.values()].flatMap((s) => s.sets).sort((a, b) => a.startMs - b.startMs),
    }));
}

function buildDayTimeline(day: GroupedDay) {
  const startMs = floorToSlot(Math.min(...day.sets.map((s) => s.startMs)));
  const endMs = ceilToSlot(Math.max(...day.sets.map((s) => s.endMs)));
  const slotCount = Math.max(1, Math.round((endMs - startMs) / TIMELINE_SLOT_MS));
  const slots = Array.from({ length: slotCount }, (_, i) => startMs + i * TIMELINE_SLOT_MS);
  const stageIndex = new Map(day.stages.map((s, i) => [s.stage, i]));
  return { startMs, endMs, slotCount, slots, stageIndex };
}

/* ─── StarRating component ─── */

function StarRating({
  value,
  onChange,
  size = "md",
}: {
  value: number;
  onChange: (stars: number) => void;
  size?: "sm" | "md";
}) {
  const [hover, setHover] = useState<number | null>(null);
  const starSize = size === "sm" ? "w-4 h-4" : "w-5 h-5";
  const pad = size === "sm" ? "p-0.5" : "p-1";
  const active = hover ?? value;

  return (
    <div className="flex items-center" onMouseLeave={() => setHover(null)}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          aria-label={`${i} star`}
          className={`${pad} touch-manipulation`}
          onMouseEnter={() => setHover(i)}
          onClick={() => onChange(i === value ? i - 1 : i)}
        >
          <svg
            viewBox="0 0 24 24"
            className={`${starSize} ${i <= active ? "text-amber-400" : "text-zinc-600"}`}
            fill={i <= active ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 0 0 .95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 0 0-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 0 0-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 0 0-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 0 0 .951-.69l1.519-4.674Z"
            />
          </svg>
        </button>
      ))}
    </div>
  );
}

/* ─── CheckIcon ─── */

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className={className ?? "h-4 w-4"}>
      <path
        fillRule="evenodd"
        d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

/* ─── Planner ─── */

export function FestivalPlanner({ festival }: Props) {
  const storageKey = `lir-planner:${festival.meta.id}:weights`;
  const [weights, persistWeights] = useStoredWeights(storageKey);
  const [selectedDay, setSelectedDay] = useState<string | null>(() => festival.sets[0]?.day ?? null);
  const [search, setSearch] = useState("");
  const [showLineup, setShowLineup] = useState(false);
  const [lastFmUsername, setLastFmUsername] = useState("");
  const [lastFmError, setLastFmError] = useState<string | null>(null);
  const [lastFmResult, setLastFmResult] = useState<LastFmImportResult | null>(null);
  const [isImportingLastFm, setIsImportingLastFm] = useState(false);
  const [showLastFm, setShowLastFm] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const groupedDays = useMemo(() => groupFestivalDays(festival.sets), [festival.sets]);
  const activeSelectedDay = selectedDay && groupedDays.some((day) => day.day === selectedDay)
    ? selectedDay
    : (groupedDays[0]?.day ?? null);

  const setWeight = (actId: string, value: number) => {
    persistWeights((current) => {
      const next = { ...current };
      const safeValue = clampWeight(value);

      if (safeValue <= 0) delete next[actId];
      else next[actId] = safeValue;

      return next;
    });
  };

  const resetWeights = () => persistWeights({});

  const importFromLastFm = async () => {
    if (!lastFmUsername.trim()) {
      setLastFmError("Enter your Last.fm username first.");
      return;
    }
    setIsImportingLastFm(true);
    setLastFmError(null);
    try {
      const res = await fetch("/api/lastfm/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ festivalId: festival.meta.id, username: lastFmUsername.trim() }),
      });
      const data = (await res.json()) as LastFmImportResult | { error?: string };
      if (!res.ok || !("matches" in data)) {
        throw new Error("error" in data ? data.error : "Last.fm import failed.");
      }
      persistWeights((current) => {
        const next = { ...current };
        for (const match of data.matches) {
          next[match.actId] = Math.max(next[match.actId] ?? 0, clampWeight(match.importedWeight));
        }
        return next;
      });
      setLastFmResult(data);
    } catch (err) {
      setLastFmError(err instanceof Error ? err.message : "Last.fm import failed.");
    } finally {
      setIsImportingLastFm(false);
    }
  };

  const weightedActs = useMemo(
    () =>
      festival.acts
        .map((act) => ({ ...act, weight: weights[act.id] ?? 0 }))
        .sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name)),
    [festival.acts, weights],
  );

  const filteredActs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return weightedActs.filter((act) => (q ? act.name.toLowerCase().includes(q) : true));
  }, [weightedActs, search]);

  const pickedActs = useMemo(() => weightedActs.filter((a) => a.weight > 0), [weightedActs]);
  const recommendations = useMemo(() => buildRecommendations(festival.sets, weights), [festival.sets, weights]);

  const activeDay = useMemo(
    () => groupedDays.find((d) => d.day === activeSelectedDay),
    [activeSelectedDay, groupedDays],
  );
  const activeTimeline = useMemo(() => (activeDay ? buildDayTimeline(activeDay) : null), [activeDay]);

  const selectedRec = useMemo(
    () => recommendations.find((r) => r.day === activeSelectedDay),
    [activeSelectedDay, recommendations],
  );
  const recommendedIdsForDay = useMemo(
    () => new Set(selectedRec?.sets.map((s) => s.id) ?? []),
    [selectedRec],
  );

  return (
    <div className="space-y-6">
      {/* header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">{festival.meta.name}</h1>
          <p className="mt-1 text-sm text-zinc-400">
            {festival.meta.timezone}
            {festival.sets.length > 0 ? ` · ${groupedDays.length} days · ${festival.sets.length} sets` : " · lineup only"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pickedActs.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-800 px-3 py-1 text-sm text-zinc-300">
              {pickedActs.length} picked
            </span>
          )}
          <span className="rounded-full bg-zinc-800 px-3 py-1 text-sm text-zinc-500">{festival.acts.length} acts</span>
          {pickedActs.length > 0 && (
            <button
              type="button"
              onClick={resetWeights}
              className="rounded-full bg-zinc-800 px-3 py-1 text-sm text-zinc-400 transition hover:bg-zinc-700 hover:text-zinc-200"
            >
              reset
            </button>
          )}
        </div>
      </div>

      {/* warnings */}
      {festival.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-4">
          <h2 className="text-sm font-semibold text-amber-100">Parser notes</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-50/85">
            {festival.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* day tabs */}
      {groupedDays.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {groupedDays.map((day) => {
            const active = day.day === activeSelectedDay;
            return (
              <button
                key={day.day}
                type="button"
                onClick={() => setSelectedDay(day.day)}
                className={`shrink-0 rounded-full border px-4 py-2 text-sm font-medium transition ${
                  active
                    ? "border-white bg-white text-black"
                    : "border-white/10 bg-zinc-900 text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                }`}
              >
                {formatDay(day.day)}
              </button>
            );
          })}
        </div>
      )}

      {/* timetable */}
      {activeDay && activeTimeline ? (
        <div
          ref={scrollRef}
          className="relative overflow-x-auto rounded-xl border border-white/5 bg-zinc-950/60"
        >
          <div className="min-w-[640px] p-3 md:p-4">
            {/* grid container */}
            <div
              className="grid"
              style={{
                gridTemplateColumns: `52px repeat(${activeDay.stages.length}, minmax(180px, 1fr))`,
                gridTemplateRows: `auto repeat(${activeTimeline.slotCount}, ${TIMELINE_ROW_HEIGHT}px)`,
              }}
            >
              {/* top-left corner */}
              <div />

              {/* stage headers */}
              {activeDay.stages.map((stage) => {
                const accent = getStageAccent(stage.stage);
                return (
                  <div
                    key={stage.stage}
                    className={`mb-2 rounded-md ${accent.bg} p-2 text-center text-xs font-semibold uppercase tracking-wider ${accent.text}`}
                  >
                    {stage.stage}
                    {stage.stageTheme ? (
                      <span className="ml-1.5 text-[10px] font-normal opacity-70">{stage.stageTheme}</span>
                    ) : null}
                  </div>
                );
              })}

              {/* time rows */}
              {activeTimeline.slots.map((slot, i) => {
                const row = i + 2; // header is row 1
                const hour = isHour(slot);
                return (
                  <div key={slot} className="contents">
                    <div
                      className={`sticky left-0 z-20 border-t pr-2 pt-2 text-right text-xs font-mono ${
                        hour ? "border-white/10 text-zinc-400" : "border-white/5 text-zinc-600"
                      }`}
                      style={{ gridColumn: 1, gridRow: row }}
                    >
                      {hour ? formatClockFromMs(slot) : ""}
                    </div>
                    {activeDay.stages.map((stage, si) => (
                      <div
                        key={`${slot}-${stage.stage}`}
                        className={`border-l border-t ${hour ? "border-white/10" : "border-white/5"}`}
                        style={{ gridColumn: si + 2, gridRow: row }}
                      />
                    ))}
                  </div>
                );
              })}

              {/* set cards */}
              {activeDay.sets.map((set) => {
                const col = activeTimeline.stageIndex.get(set.stage);
                if (col === undefined) return null;

                const score = scoreSet(set, weights);
                const stars = weightToStars(score);
                const isRec = recommendedIdsForDay.has(set.id);
                const rowStart = Math.floor((set.startMs - activeTimeline.startMs) / TIMELINE_SLOT_MS) + 2;
                const rowSpan = Math.max(1, Math.round((set.endMs - set.startMs) / TIMELINE_SLOT_MS));

                return (
                  <article
                    key={set.id}
                    className={`z-10 m-1 flex flex-col justify-between rounded-lg border-l-4 bg-zinc-900 p-3 shadow-lg transition hover:bg-zinc-800 ${
                      isRec ? "ring-1 ring-white/40" : ""
                    } ${score > 0 ? "opacity-100" : "opacity-80"}`}
                    style={{
                      gridColumn: col + 2,
                      gridRow: `${rowStart} / span ${rowSpan}`,
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="line-clamp-2 text-sm font-semibold leading-snug text-white" title={set.actName}>
                        {set.actName}
                      </h4>
                      {isRec && <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />}
                    </div>

                    <div className="mt-auto pt-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono text-zinc-500">{formatTimeRange(set)}</span>
                        <StarRating
                          value={stars}
                          onChange={(s) => setWeight(set.actId, starsToWeight(s))}
                          size="sm"
                        />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-white/5 bg-zinc-900 p-6 text-sm text-zinc-400">
          No timetable data available yet — rate the lineup below and come back when the timetable drops.
        </div>
      )}

      {/* summary chips for the active day */}
      {selectedRec && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-zinc-500">Route for {formatDay(selectedRec.day)}:</span>
          {selectedRec.sets.length === 0 ? (
            <span className="text-xs text-zinc-500">No picks yet</span>
          ) : (
            selectedRec.sets.map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${getStageAccent(s.stage).bg.replace("/10", "")}`} />
                {s.actName} · {s.start}
              </span>
            ))
          )}
        </div>
      )}

      {/* clash info for recommended sets */}
      {selectedRec && selectedRec.sets.length > 0 && (
        <div className="rounded-xl border border-white/5 bg-zinc-900 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Clashes</h3>
          <div className="mt-3 space-y-2">
            {selectedRec.sets.map((set) => {
              const clashes = findClashesForSet(set, festival.sets, weights).slice(0, 2);
              if (clashes.length === 0) return null;
              return (
                <div key={set.id} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
                  <span className="min-w-[8rem] text-xs font-medium text-white">{set.actName}</span>
                  <span className="text-xs text-zinc-500">
                    vs{" "}
                    {clashes.map((c) => (
                      <span key={c.id} className="mr-2 inline-block text-zinc-400">
                        {c.actName} ({c.stage} · {formatTimeRange(c)} · {weightToStars(c.score)}★)
                      </span>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* collapsed Last.fm */}
      <div className="rounded-xl border border-white/5 bg-zinc-900">
        <button
          type="button"
          onClick={() => setShowLastFm((s) => !s)}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-zinc-300"
        >
          <span>Import taste from Last.fm</span>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className={`h-4 w-4 text-zinc-500 transition ${showLastFm ? "rotate-180" : ""}`}
          >
            <path
              fillRule="evenodd"
              d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
              clipRule="evenodd"
            />
          </svg>
        </button>

        {showLastFm && (
          <div className="border-t border-white/5 px-4 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                value={lastFmUsername}
                onChange={(e) => setLastFmUsername(e.target.value)}
                placeholder="Last.fm username"
                autoCapitalize="off"
                autoComplete="nickname"
                autoCorrect="off"
                maxLength={32}
                spellCheck={false}
                className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none transition focus:border-cyan-400 sm:max-w-xs"
              />
              <button
                type="button"
                onClick={() => void importFromLastFm()}
                disabled={isImportingLastFm}
                className="rounded-lg border border-cyan-400 bg-cyan-400 px-4 py-2 text-sm font-medium text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isImportingLastFm ? "Importing…" : "Import"}
              </button>
            </div>

            {lastFmError && (
              <p className="mt-3 text-xs text-rose-400">{lastFmError}</p>
            )}

            {lastFmResult && (
              <p className="mt-3 text-xs text-emerald-400">
                Matched {lastFmResult.matchedActCount} acts · {lastFmResult.matchedArtistCount} artists
              </p>
            )}
          </div>
        )}
      </div>

      {/* collapsible lineup list for bulk editing / non-timetable acts */}
      <div className="rounded-xl border border-white/5 bg-zinc-900">
        <button
          type="button"
          onClick={() => setShowLineup((s) => !s)}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-zinc-300"
        >
          <span>Rate lineup {showLineup ? `(${filteredActs.length})` : ""}</span>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className={`h-4 w-4 text-zinc-500 transition ${showLineup ? "rotate-180" : ""}`}
          >
            <path
              fillRule="evenodd"
              d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
              clipRule="evenodd"
            />
          </svg>
        </button>

        {showLineup && (
          <div className="border-t border-white/5 px-4 py-4">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search acts…"
              className="mb-3 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none transition focus:border-cyan-400"
            />

            <div className="grid gap-2 md:grid-cols-2">
              {filteredActs.map((act) => {
                const stars = weightToStars(act.weight);
                return (
                  <div
                    key={act.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-black/20 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{act.name}</p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-wider text-zinc-600">
                        {sourceLabel(act.source)}
                      </p>
                    </div>
                    <StarRating value={stars} onChange={(s) => setWeight(act.id, starsToWeight(s))} />
                  </div>
                );
              })}
            </div>

            {filteredActs.length === 0 && (
              <p className="py-4 text-center text-sm text-zinc-500">No acts match your search.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
