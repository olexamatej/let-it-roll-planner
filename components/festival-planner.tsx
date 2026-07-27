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

type BckrmsPreset = {
  weights: WeightMap;
  owners: Record<string, string[]>;
  profiles: LastFmImportResult[];
};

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
const BCKRMS_MEMBERS = [
  {
    username: "metjuas",
    short: "M",
    dotClass: "bg-cyan-400 text-cyan-950",
    chipClass: "border-cyan-400/30 bg-cyan-400/10 text-cyan-200",
  },
  {
    username: "JosefKuchar",
    short: "J",
    dotClass: "bg-fuchsia-400 text-fuchsia-950",
    chipClass: "border-fuchsia-400/30 bg-fuchsia-400/10 text-fuchsia-200",
  },
  {
    username: "MrStinky237",
    short: "S",
    dotClass: "bg-amber-300 text-amber-950",
    chipClass: "border-amber-300/30 bg-amber-300/10 text-amber-100",
  },
  {
    username: "LufyCZ",
    short: "L",
    dotClass: "bg-violet-400 text-violet-950",
    chipClass: "border-violet-400/30 bg-violet-400/10 text-violet-200",
  },
] as const;

/* ─── helpers ─── */

function formatDay(day: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
}

function formatFullDay(day: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
}

function formatFestivalRange(startDate?: string, endDate?: string) {
  if (!startDate || !endDate) return null;

  const start = new Date(`${startDate}T12:00:00Z`);
  const end = new Date(`${endDate}T12:00:00Z`);
  const startLabel = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(start);
  const endLabel = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(end);

  return `${startLabel} — ${endLabel}`;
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

function getBckrmsMember(username: string) {
  return BCKRMS_MEMBERS.find((member) => member.username === username);
}

function OwnerMarkers({ usernames }: { usernames: string[] }) {
  if (usernames.length === 0) return null;

  return (
    <span className="flex flex-wrap items-center gap-1" aria-label={`Picked by ${usernames.join(", ")}`}>
      {usernames.map((username) => {
        const member = getBckrmsMember(username);
        if (!member) return null;

        return (
          <span
            key={username}
            title={username}
            className={`grid h-4 w-4 place-items-center text-[8px] font-black ${member.dotClass}`}
          >
            {member.short}
          </span>
        );
      })}
    </span>
  );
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
  // The server cannot access localStorage, so the first client render must use
  // the same empty snapshot. Saved ratings are restored immediately after mount.
  const [weights, setWeights] = useState<WeightMap>({});

  useEffect(() => {
    const hydrationTimer = window.setTimeout(() => {
      setWeights(readWeights(storageKey));
    }, 0);

    const handler = (e: StorageEvent) => {
      if (e.key && e.key !== storageKey) return;
      setWeights(readWeights(storageKey));
    };
    window.addEventListener("storage", handler);
    return () => {
      window.clearTimeout(hydrationTimer);
      window.removeEventListener("storage", handler);
    };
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
  disabled = false,
}: {
  value: number;
  onChange: (stars: number) => void;
  size?: "sm" | "md";
  disabled?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const starSize = size === "sm" ? "w-4 h-4" : "w-5 h-5";
  const pad = size === "sm" ? "p-0.5" : "p-1";
  const active = hover ?? value;

  return (
    <div
      className="flex items-center"
      onMouseLeave={() => setHover(null)}
      aria-label={disabled ? "Artist rating (locked)" : "Artist rating"}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          aria-label={`${i} star`}
          disabled={disabled}
          className={`${pad} touch-manipulation transition-transform ${
            disabled ? "cursor-default" : "hover:scale-110"
          }`}
          onMouseEnter={() => {
            if (!disabled) setHover(i);
          }}
          onClick={() => onChange(i === value ? i - 1 : i)}
        >
          <svg
            viewBox="0 0 24 24"
            className={`${starSize} transition-colors ${i <= active ? "text-lime-300" : "text-zinc-700"}`}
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
  const bckrmsStorageKey = `lir-planner:${festival.meta.id}:bckrms-edit`;
  const [weights, persistWeights] = useStoredWeights(storageKey);
  const [savedBckrmsWeights, persistSavedBckrmsWeights] = useStoredWeights(bckrmsStorageKey);
  const [selectedDay, setSelectedDay] = useState<string | null>(() => festival.sets[0]?.day ?? null);
  const [search, setSearch] = useState("");
  const [showLineup, setShowLineup] = useState(false);
  const [lastFmUsername, setLastFmUsername] = useState("");
  const [lastFmError, setLastFmError] = useState<string | null>(null);
  const [lastFmResult, setLastFmResult] = useState<LastFmImportResult | null>(null);
  const [isImportingLastFm, setIsImportingLastFm] = useState(false);
  const [showLastFm, setShowLastFm] = useState(false);
  const [bckrmsPreset, setBckrmsPreset] = useState<BckrmsPreset | null>(null);
  const [isBckrmsActive, setIsBckrmsActive] = useState(false);
  const [isLoadingBckrms, setIsLoadingBckrms] = useState(false);
  const [bckrmsError, setBckrmsError] = useState<string | null>(null);
  const [bckrmsVersion, setBckrmsVersion] = useState<"original" | "edited">("original");
  const [bckrmsDraft, setBckrmsDraft] = useState<WeightMap>({});
  const [isEditingBckrms, setIsEditingBckrms] = useState(false);
  const [editingSourceVersion, setEditingSourceVersion] = useState<"original" | "edited">("original");
  const [showBckrmsPassword, setShowBckrmsPassword] = useState(false);
  const [bckrmsPassword, setBckrmsPassword] = useState("");
  const [bckrmsPasswordError, setBckrmsPasswordError] = useState<string | null>(null);
  const [isUnlockingBckrms, setIsUnlockingBckrms] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lineupRef = useRef<HTMLDivElement>(null);

  const groupedDays = useMemo(() => groupFestivalDays(festival.sets), [festival.sets]);
  const activeSelectedDay = selectedDay && groupedDays.some((day) => day.day === selectedDay)
    ? selectedDay
    : (groupedDays[0]?.day ?? null);

  const hasSavedBckrmsEdit = Object.keys(savedBckrmsWeights).length > 0;
  const activeWeights = useMemo(() => {
    if (!isBckrmsActive) return weights;
    if (isEditingBckrms) return bckrmsDraft;
    if (bckrmsVersion === "edited" && hasSavedBckrmsEdit) return savedBckrmsWeights;
    return bckrmsPreset?.weights ?? {};
  }, [
    bckrmsDraft,
    bckrmsPreset,
    bckrmsVersion,
    hasSavedBckrmsEdit,
    isBckrmsActive,
    isEditingBckrms,
    savedBckrmsWeights,
    weights,
  ]);
  const ratingsEditable = !isBckrmsActive || isEditingBckrms;

  const setWeight = (actId: string, value: number) => {
    if (isBckrmsActive) {
      if (!isEditingBckrms) return;

      setBckrmsDraft((current) => {
        const next = { ...current };
        const safeValue = clampWeight(value);

        if (safeValue <= 0) delete next[actId];
        else next[actId] = safeValue;

        return next;
      });
      return;
    }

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

  const toggleBckrms = async () => {
    if (isBckrmsActive) {
      setIsBckrmsActive(false);
      setIsEditingBckrms(false);
      setShowBckrmsPassword(false);
      return;
    }

    if (bckrmsPreset) {
      setBckrmsVersion("original");
      setIsBckrmsActive(true);
      return;
    }

    setIsLoadingBckrms(true);
    setBckrmsError(null);

    try {
      const profileResults = await Promise.all(
        BCKRMS_MEMBERS.map(async (member) => {
          const response = await fetch("/api/lastfm/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              festivalId: festival.meta.id,
              username: member.username,
            }),
          });
          const data = (await response.json()) as LastFmImportResult | { error?: string };

          if (!response.ok || !("matches" in data)) {
            throw new Error("error" in data ? data.error : `Could not import ${member.username}.`);
          }

          return data;
        }),
      );

      const mergedWeights: WeightMap = {};
      const owners: Record<string, string[]> = {};

      profileResults.forEach((profile, profileIndex) => {
        const username = BCKRMS_MEMBERS[profileIndex].username;

        profile.matches.forEach((match) => {
          mergedWeights[match.actId] = Math.max(
            mergedWeights[match.actId] ?? 0,
            clampWeight(match.importedWeight),
          );
          const actOwners = owners[match.actId] ?? [];

          if (!actOwners.includes(username)) {
            actOwners.push(username);
          }

          owners[match.actId] = actOwners;
        });
      });

      setBckrmsPreset({
        weights: mergedWeights,
        owners,
        profiles: profileResults,
      });
      setBckrmsVersion("original");
      setIsBckrmsActive(true);
    } catch (error) {
      setBckrmsError(error instanceof Error ? error.message : "Could not build the bckrms preset.");
    } finally {
      setIsLoadingBckrms(false);
    }
  };

  const unlockBckrmsEditing = async () => {
    if (!bckrmsPreset || !bckrmsPassword) {
      setBckrmsPasswordError("Enter the edit password.");
      return;
    }

    setIsUnlockingBckrms(true);
    setBckrmsPasswordError(null);

    try {
      const response = await fetch("/api/bckrms/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: bckrmsPassword }),
      });
      const data = (await response.json()) as { unlocked?: boolean; error?: string };

      if (!response.ok || !data.unlocked) {
        throw new Error(data.error ?? "Incorrect password.");
      }

      const sourceWeights =
        bckrmsVersion === "edited" && hasSavedBckrmsEdit
          ? savedBckrmsWeights
          : bckrmsPreset.weights;

      setEditingSourceVersion(bckrmsVersion);
      setBckrmsDraft({ ...sourceWeights });
      setIsEditingBckrms(true);
      setShowBckrmsPassword(false);
      setBckrmsPassword("");
    } catch (error) {
      setBckrmsPasswordError(error instanceof Error ? error.message : "Could not unlock editing.");
    } finally {
      setIsUnlockingBckrms(false);
    }
  };

  const saveBckrmsEdit = () => {
    persistSavedBckrmsWeights(bckrmsDraft);
    setBckrmsVersion("edited");
    setIsEditingBckrms(false);
  };

  const cancelBckrmsEdit = () => {
    setIsEditingBckrms(false);
    setBckrmsVersion(editingSourceVersion);
    setBckrmsDraft({});
  };

  const weightedActs = useMemo(
    () =>
      festival.acts
        .map((act) => ({ ...act, weight: activeWeights[act.id] ?? 0 }))
        .sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name)),
    [activeWeights, festival.acts],
  );

  const filteredActs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return weightedActs.filter((act) => (q ? act.name.toLowerCase().includes(q) : true));
  }, [weightedActs, search]);

  const pickedActs = useMemo(() => weightedActs.filter((a) => a.weight > 0), [weightedActs]);
  const recommendations = useMemo(
    () => buildRecommendations(festival.sets, activeWeights),
    [activeWeights, festival.sets],
  );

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
  const eventYear = festival.meta.name.match(/20\d{2}/)?.[0];
  const eventName = eventYear
    ? festival.meta.name.replace(eventYear, "").trim()
    : festival.meta.name;
  const dateRange = formatFestivalRange(festival.meta.startDate, festival.meta.endDate);

  const openLineup = () => {
    setShowLineup(true);
    window.requestAnimationFrame(() => {
      lineupRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  return (
    <div className="space-y-8">
      <section className="relative isolate overflow-hidden border border-white/10 bg-[#11120f]">
        <div className="hero-grid pointer-events-none absolute inset-0 -z-10 opacity-30" />
        <div className="grid lg:grid-cols-[1fr_420px]">
          <div className="p-7 sm:p-10 lg:p-12">
            <div className="flex flex-wrap items-center gap-3">
              <span className="status-dot">
                <span className="h-1.5 w-1.5 rounded-full bg-lime-300 shadow-[0_0_10px_#bef264]" />
                Planner ready
              </span>
              {dateRange ? (
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-500">
                  {dateRange}
                </span>
              ) : null}
            </div>

            <h1 className="mt-10 max-w-3xl text-[clamp(3rem,7vw,6.5rem)] font-black leading-[0.84] tracking-[-0.075em] text-white">
              {eventName}
              {eventYear ? (
                <>
                  <br />
                  <span className="text-lime-300">{eventYear}</span>
                </>
              ) : null}
            </h1>

            <p className="mt-7 max-w-xl text-sm leading-6 text-zinc-400 sm:text-base">
              Star the acts you want to see. Your route updates instantly and keeps the best
              possible set when times overlap.
            </p>
          </div>

          <div className="flex flex-col border-t border-white/10 bg-black/20 lg:border-l lg:border-t-0">
            <div className="grid flex-1 grid-cols-3 lg:grid-cols-1">
              {[
                ["Artists", festival.acts.length],
                ["Live sets", festival.sets.length],
                ["Your picks", pickedActs.length],
              ].map(([label, value], index) => (
                <div
                  key={label}
                  className={`flex flex-col items-start justify-between gap-2 p-3 sm:p-5 lg:flex-row lg:items-center lg:p-6 ${
                    index > 0 ? "border-l border-white/10 lg:border-l-0 lg:border-t" : ""
                  }`}
                >
                  <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-600">
                    {label}
                  </span>
                  <strong className={`text-2xl ${label === "Your picks" ? "text-lime-300" : "text-white"}`}>
                    {value}
                  </strong>
                </div>
              ))}
            </div>
            <div className="flex border-t border-white/10">
              <button
                type="button"
                onClick={() => void toggleBckrms()}
                disabled={isLoadingBckrms}
                className={`border-r border-white/10 px-4 py-4 text-xs font-black uppercase tracking-[0.12em] transition disabled:opacity-50 ${
                  isBckrmsActive
                    ? "bg-white text-black"
                    : "bg-violet-400/10 text-violet-200 hover:bg-violet-400 hover:text-violet-950"
                }`}
              >
                {isLoadingBckrms ? "loading…" : "bckrms"}
              </button>
              <button
                type="button"
                onClick={openLineup}
                className="flex-1 bg-lime-300 px-5 py-4 text-xs font-bold uppercase tracking-[0.14em] text-black transition hover:bg-white"
              >
                Rate the lineup
              </button>
              {pickedActs.length > 0 && !isBckrmsActive ? (
                <button
                  type="button"
                  onClick={resetWeights}
                  className="border-l border-black/20 px-5 py-4 text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500 transition hover:bg-white/5 hover:text-white"
                >
                  Reset
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {bckrmsError ? (
        <div className="flex items-center justify-between gap-4 border border-rose-400/25 bg-rose-400/[0.06] px-4 py-3">
          <p className="text-xs text-rose-200">{bckrmsError}</p>
          <button
            type="button"
            onClick={() => void toggleBckrms()}
            className="text-xs font-bold uppercase tracking-[0.12em] text-white"
          >
            Retry
          </button>
        </div>
      ) : null}

      {isBckrmsActive && bckrmsPreset ? (
        <section className="border border-violet-400/25 bg-violet-400/[0.035]">
          <div className="flex flex-col gap-5 border-b border-white/10 p-5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-violet-300">
                  bckrms preset
                </p>
                {isEditingBckrms ? (
                  <span className="bg-lime-300 px-2 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-black">
                    Editing
                  </span>
                ) : null}
              </div>
              <h2 className="mt-2 text-xl font-bold tracking-tight text-white">
                Four profiles, one route
              </h2>
              <p className="mt-2 max-w-2xl text-xs leading-5 text-zinc-500">
                The original merge is always preserved. Your password-protected edit is saved
                separately on this device.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setBckrmsVersion("original");
                  setIsEditingBckrms(false);
                }}
                className={`border px-3 py-2 text-[10px] font-bold uppercase tracking-[0.12em] transition ${
                  bckrmsVersion === "original" && !isEditingBckrms
                    ? "border-white bg-white text-black"
                    : "border-white/10 text-zinc-500 hover:text-white"
                }`}
              >
                Original merge
              </button>
              {hasSavedBckrmsEdit ? (
                <button
                  type="button"
                  onClick={() => {
                    setBckrmsVersion("edited");
                    setIsEditingBckrms(false);
                  }}
                  className={`border px-3 py-2 text-[10px] font-bold uppercase tracking-[0.12em] transition ${
                    bckrmsVersion === "edited" && !isEditingBckrms
                      ? "border-lime-300 bg-lime-300 text-black"
                      : "border-white/10 text-zinc-500 hover:text-white"
                  }`}
                >
                  Saved edit
                </button>
              ) : null}
              {!isEditingBckrms ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowBckrmsPassword(true);
                    setBckrmsPasswordError(null);
                  }}
                  className="border border-violet-400/40 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.12em] text-violet-200 transition hover:bg-violet-400 hover:text-violet-950"
                >
                  Edit
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={cancelBckrmsEdit}
                    className="border border-white/10 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-400 transition hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={saveBckrmsEdit}
                    className="bg-lime-300 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.12em] text-black transition hover:bg-white"
                  >
                    Save edit
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="grid gap-px bg-white/[0.06] sm:grid-cols-2 lg:grid-cols-4">
            {BCKRMS_MEMBERS.map((member, index) => {
              const profile = bckrmsPreset.profiles[index];

              return (
                <div key={member.username} className="flex items-center justify-between gap-3 bg-[#11120f] p-4">
                  <span className={`inline-flex items-center gap-2 border px-2.5 py-1.5 text-xs font-semibold ${member.chipClass}`}>
                    <span className={`grid h-4 w-4 place-items-center text-[8px] font-black ${member.dotClass}`}>
                      {member.short}
                    </span>
                    {member.username}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-600">
                    {profile.matchedActCount} picks
                  </span>
                </div>
              );
            })}
          </div>

          {showBckrmsPassword && !isEditingBckrms ? (
            <div className="border-t border-white/10 p-5">
              <form
                className="flex max-w-xl flex-col gap-2 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  void unlockBckrmsEditing();
                }}
              >
                <input
                  type="password"
                  value={bckrmsPassword}
                  onChange={(event) => setBckrmsPassword(event.target.value)}
                  placeholder="Edit password"
                  aria-label="bckrms edit password"
                  autoFocus
                  className="min-w-0 flex-1 border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-zinc-700 focus:border-violet-400"
                />
                <button
                  type="submit"
                  disabled={isUnlockingBckrms}
                  className="bg-violet-400 px-5 py-2.5 text-xs font-bold uppercase tracking-[0.1em] text-violet-950 transition hover:bg-white disabled:opacity-50"
                >
                  {isUnlockingBckrms ? "Checking…" : "Unlock edit"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowBckrmsPassword(false);
                    setBckrmsPassword("");
                    setBckrmsPasswordError(null);
                  }}
                  className="px-3 py-2.5 text-xs text-zinc-500 transition hover:text-white"
                >
                  Cancel
                </button>
              </form>
              {bckrmsPasswordError ? (
                <p className="mt-2 text-xs text-rose-400">{bckrmsPasswordError}</p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {festival.warnings.length > 0 && (
        <details className="border border-amber-400/20 bg-amber-400/[0.06] px-4 py-3">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.12em] text-amber-200">
            {festival.warnings.length} data {festival.warnings.length === 1 ? "note" : "notes"}
          </summary>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-5 text-amber-100/70">
            {festival.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      {groupedDays.length > 1 && (
        <div>
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Select a day</p>
              <h2 className="mt-2 text-2xl font-bold tracking-[-0.03em] text-white">Festival timetable</h2>
            </div>
            <p className="hidden font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600 sm:block">
              Times shown in {festival.meta.timezone}
            </p>
          </div>
          <div className="thin-scrollbar flex overflow-x-auto border border-white/10 bg-white/[0.02]">
            {groupedDays.map((day, index) => {
              const active = day.day === activeSelectedDay;
              return (
                <button
                  key={day.day}
                  type="button"
                  onClick={() => setSelectedDay(day.day)}
                  className={`min-w-[180px] flex-1 border-l px-5 py-4 text-left transition first:border-l-0 ${
                    active
                      ? "border-white/10 bg-lime-300 text-black"
                      : "border-white/10 text-zinc-500 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <span className={`font-mono text-[10px] uppercase tracking-[0.15em] ${active ? "text-black/55" : "text-zinc-600"}`}>
                    Day {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="mt-1 block text-sm font-semibold">{formatDay(day.day)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activeDay && activeTimeline ? (
        <section className="overflow-hidden border border-white/10 bg-[#0c0d0b]">
          <div className="flex flex-col gap-3 border-b border-white/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white">{formatFullDay(activeDay.day)}</h3>
              <p className="mt-1 text-xs text-zinc-600">
                {activeDay.sets.length} sets across {activeDay.stages.length} stages
              </p>
            </div>
            <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
              <span className="grid h-4 w-4 place-items-center bg-lime-300 text-black">
                <CheckIcon className="h-3 w-3" />
              </span>
              Added to your best route
            </div>
          </div>
          <div ref={scrollRef} className="thin-scrollbar relative overflow-x-auto">
          <div className="min-w-[720px] p-3 md:p-5">
            <div
              className="grid"
              style={{
                gridTemplateColumns: `56px repeat(${activeDay.stages.length}, minmax(190px, 1fr))`,
                gridTemplateRows: `auto repeat(${activeTimeline.slotCount}, ${TIMELINE_ROW_HEIGHT}px)`,
              }}
            >
              <div />

              {activeDay.stages.map((stage) => {
                const accent = getStageAccent(stage.stage);
                return (
                  <div
                    key={stage.stage}
                    className={`mx-1 mb-2 border-t-2 ${accent.border} ${accent.bg} px-3 py-2.5 text-center text-[11px] font-bold uppercase tracking-[0.12em] ${accent.text}`}
                  >
                    {stage.stage}
                    {stage.stageTheme ? (
                      <span className="mt-0.5 block text-[9px] font-normal tracking-normal opacity-60">{stage.stageTheme}</span>
                    ) : null}
                  </div>
                );
              })}

              {activeTimeline.slots.map((slot, i) => {
                const row = i + 2;
                const hour = isHour(slot);
                return (
                  <div key={slot} className="contents">
                    <div
                      className={`sticky left-0 z-20 border-t bg-[#0c0d0b] pr-2 pt-2 text-right font-mono text-[10px] ${
                        hour ? "border-white/12 text-zinc-400" : "border-white/5 text-zinc-700"
                      }`}
                      style={{ gridColumn: 1, gridRow: row }}
                    >
                      {hour ? formatClockFromMs(slot) : ""}
                    </div>
                    {activeDay.stages.map((stage, stageIndex) => (
                      <div
                        key={`${slot}-${stage.stage}`}
                        className={`border-l border-t ${hour ? "border-white/10" : "border-white/[0.045]"}`}
                        style={{ gridColumn: stageIndex + 2, gridRow: row }}
                      />
                    ))}
                  </div>
                );
              })}

              {activeDay.sets.map((set) => {
                const col = activeTimeline.stageIndex.get(set.stage);
                if (col === undefined) return null;

                const score = scoreSet(set, activeWeights);
                const stars = weightToStars(score);
                const isRec = recommendedIdsForDay.has(set.id);
                const accent = getStageAccent(set.stage);
                const rowStart = Math.floor((set.startMs - activeTimeline.startMs) / TIMELINE_SLOT_MS) + 2;
                const rowSpan = Math.max(1, Math.round((set.endMs - set.startMs) / TIMELINE_SLOT_MS));

                return (
                  <article
                    key={set.id}
                    className={`z-10 m-1 flex flex-col justify-between border border-white/[0.07] border-l-[3px] ${accent.border} bg-[#181917] p-3 shadow-xl shadow-black/30 transition hover:z-20 hover:-translate-y-0.5 hover:bg-[#20221d] ${
                      isRec ? "ring-1 ring-lime-300/70" : ""
                    } ${score > 0 ? "opacity-100" : "opacity-75 hover:opacity-100"}`}
                    style={{
                      gridColumn: col + 2,
                      gridRow: `${rowStart} / span ${rowSpan}`,
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="line-clamp-2 text-sm font-semibold leading-snug text-white" title={set.actName}>
                          {set.actName}
                        </h4>
                        {isBckrmsActive ? (
                          <span className="mt-2 block">
                            <OwnerMarkers usernames={bckrmsPreset?.owners[set.actId] ?? []} />
                          </span>
                        ) : null}
                      </div>
                      {isRec ? (
                        <span className="grid h-4 w-4 shrink-0 place-items-center bg-lime-300 text-black">
                          <CheckIcon className="h-3 w-3" />
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-auto pt-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] text-zinc-500">{formatTimeRange(set)}</span>
                        <StarRating
                          value={stars}
                          onChange={(s) => setWeight(set.actId, starsToWeight(s))}
                          size="sm"
                          disabled={!ratingsEditable}
                        />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
          </div>
        </section>
      ) : (
        <div className="border border-white/10 bg-white/[0.025] p-8 text-sm leading-6 text-zinc-400">
          No timetable data is available yet. Rate the lineup below and your picks will be ready
          when the schedule lands.
        </div>
      )}

      {selectedRec ? (
        <section className="border border-white/10">
          <div className="flex flex-col gap-3 border-b border-white/10 bg-white/[0.025] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="eyebrow">Your route</p>
              <h3 className="mt-1 text-lg font-bold tracking-tight text-white">
                {formatFullDay(selectedRec.day)}
              </h3>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
              {selectedRec.sets.length} selected {selectedRec.sets.length === 1 ? "set" : "sets"}
            </span>
          </div>

          {selectedRec.sets.length === 0 ? (
            <div className="flex flex-col items-start justify-between gap-5 p-6 sm:flex-row sm:items-center">
              <p className="text-sm text-zinc-500">
                No route yet. Rate a few artists and the planner will build it here.
              </p>
              <button
                type="button"
                onClick={openLineup}
                className="border border-lime-300/40 px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-lime-300 transition hover:bg-lime-300 hover:text-black"
              >
                Pick artists
              </button>
            </div>
          ) : (
            <div className="thin-scrollbar flex overflow-x-auto">
              {selectedRec.sets.map((set, index) => {
                const accent = getStageAccent(set.stage);
                return (
                  <div
                    key={set.id}
                    className="min-w-[220px] flex-1 border-l border-white/10 p-5 first:border-l-0"
                  >
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 ${accent.bg.replace("/10", "")}`} />
                      <span className="font-mono text-[10px] text-zinc-600">
                        {String(index + 1).padStart(2, "0")} / {set.start}
                      </span>
                    </div>
                    <p className="mt-4 text-sm font-semibold text-white">{set.actName}</p>
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <p className={`text-[10px] font-semibold uppercase tracking-[0.12em] ${accent.text}`}>
                        {set.stage}
                      </p>
                      {isBckrmsActive ? (
                        <OwnerMarkers usernames={bckrmsPreset?.owners[set.actId] ?? []} />
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {selectedRec && selectedRec.sets.length > 0 ? (
        <details className="border border-white/10 bg-white/[0.02]">
          <summary className="flex cursor-pointer items-center justify-between px-5 py-4 text-xs font-semibold uppercase tracking-[0.13em] text-zinc-400">
            Review timetable clashes
            <span className="font-mono text-[10px] font-normal text-zinc-600">best 2 per set</span>
          </summary>
          <div className="space-y-3 border-t border-white/10 p-5">
            {selectedRec.sets.map((set) => {
              const clashes = findClashesForSet(set, festival.sets, activeWeights).slice(0, 2);
              if (clashes.length === 0) return null;
              return (
                <div key={set.id} className="grid gap-1 border-b border-white/[0.06] pb-3 last:border-0 last:pb-0 sm:grid-cols-[180px_1fr]">
                  <span className="text-xs font-semibold text-white">{set.actName}</span>
                  <span className="text-xs leading-5 text-zinc-600">
                    overlaps{" "}
                    {clashes.map((clash) => (
                      <span key={clash.id} className="mr-2 inline-block text-zinc-400">
                        {clash.actName} ({clash.stage} · {formatTimeRange(clash)} · {weightToStars(clash.score)}★)
                      </span>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
        </details>
      ) : null}

      <section className="grid gap-4 lg:grid-cols-2">
      <div className={`border border-white/10 bg-white/[0.025] ${showLastFm ? "lg:col-span-2" : ""}`}>
        <button
          type="button"
          onClick={() => setShowLastFm((s) => !s)}
          className="flex w-full items-center justify-between p-5 text-left"
          aria-expanded={showLastFm}
        >
          <span>
            <span className="eyebrow block">Optional shortcut</span>
            <span className="mt-2 block text-sm font-semibold text-white">Import taste from Last.fm</span>
          </span>
          <span className={`text-xl text-zinc-600 transition ${showLastFm ? "rotate-45" : ""}`}>+</span>
        </button>

        {showLastFm && (
          <div className="border-t border-white/10 p-5">
            <p className="mb-4 text-xs leading-5 text-zinc-500">
              Match your top artists against this edition and pre-fill your ratings.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={lastFmUsername}
                onChange={(e) => setLastFmUsername(e.target.value)}
                placeholder="Last.fm username"
                aria-label="Last.fm username"
                autoCapitalize="off"
                autoComplete="nickname"
                autoCorrect="off"
                maxLength={32}
                spellCheck={false}
                className="min-w-0 flex-1 border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-zinc-700 focus:border-lime-300"
              />
              <button
                type="button"
                onClick={() => void importFromLastFm()}
                disabled={isImportingLastFm}
                className="bg-lime-300 px-5 py-2.5 text-xs font-bold uppercase tracking-[0.1em] text-black transition hover:bg-white disabled:opacity-50"
              >
                {isImportingLastFm ? "Importing…" : "Import"}
              </button>
            </div>

            {lastFmError && (
              <p className="mt-3 text-xs text-rose-400">{lastFmError}</p>
            )}

            {lastFmResult && (
              <p className="mt-3 text-xs text-lime-300">
                Matched {lastFmResult.matchedActCount} acts · {lastFmResult.matchedArtistCount} artists
              </p>
            )}
          </div>
        )}
      </div>

      <div
        ref={lineupRef}
        className={`scroll-mt-5 border border-white/10 bg-white/[0.025] ${showLineup ? "lg:col-span-2" : ""}`}
      >
        <button
          type="button"
          onClick={() => setShowLineup((s) => !s)}
          className="flex w-full items-center justify-between p-5 text-left"
          aria-expanded={showLineup}
        >
          <span>
            <span className="eyebrow block">Fine tune</span>
            <span className="mt-2 block text-sm font-semibold text-white">
              Rate the full lineup {showLineup ? `(${filteredActs.length})` : ""}
            </span>
          </span>
          <span className={`text-xl text-zinc-600 transition ${showLineup ? "rotate-45" : ""}`}>+</span>
        </button>

        {showLineup && (
          <div className="border-t border-white/10 p-5">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search artists…"
              aria-label="Search artists"
              className="mb-4 w-full border border-white/10 bg-black/30 px-3 py-3 text-sm text-white outline-none transition placeholder:text-zinc-700 focus:border-lime-300"
            />

            <div className="thin-scrollbar grid max-h-[560px] gap-px overflow-y-auto bg-white/[0.06] md:grid-cols-2">
              {filteredActs.map((act) => {
                const stars = weightToStars(act.weight);
                return (
                  <div
                    key={act.id}
                    className={`flex items-center justify-between gap-3 bg-[#11120f] p-4 transition ${
                      stars > 0 ? "bg-lime-300/[0.04]" : "hover:bg-[#181917]"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{act.name}</p>
                      <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.12em] text-zinc-700">
                        {sourceLabel(act.source)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2">
                      {isBckrmsActive ? (
                        <OwnerMarkers usernames={bckrmsPreset?.owners[act.id] ?? []} />
                      ) : null}
                      <StarRating
                        value={stars}
                        onChange={(s) => setWeight(act.id, starsToWeight(s))}
                        disabled={!ratingsEditable}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredActs.length === 0 && (
              <p className="py-8 text-center text-sm text-zinc-500">No artists match that search.</p>
            )}
          </div>
        )}
      </div>
      </section>

      <div className="flex flex-col gap-2 border-t border-white/10 pt-5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-700 sm:flex-row sm:justify-between">
        <span>Ratings save automatically on this device</span>
        <span>{festival.meta.timezone}</span>
      </div>
    </div>
  );
}
