import "server-only";

import type { FestivalAct } from "@/lib/planner/types";
import type { LastFmImportMatch, LastFmImportResult } from "@/lib/lastfm/types";

type LastFmPeriod = "1month" | "3month" | "6month" | "12month" | "overall";

type LastFmTopArtist = {
  name: string;
  playcount: number;
  rank: number;
};

type AggregatedArtist = {
  name: string;
  score: number;
  periods: LastFmPeriod[];
};

type ActCandidate = {
  value: string;
  strength: number;
};

const LASTFM_API_BASE_URL = "https://ws.audioscrobbler.com/2.0/";
const TOP_ARTISTS_LIMIT = 100;
const LASTFM_REQUEST_TIMEOUT_MS = 8_000;
const LASTFM_USERNAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,31})$/;
const PERIOD_WEIGHTS: Record<LastFmPeriod, number> = {
  "1month": 5,
  "3month": 4,
  "6month": 3,
  "12month": 2,
  overall: 1,
};

function normalizeWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

export function isValidLastFmUsername(value: string) {
  return LASTFM_USERNAME_PATTERN.test(value);
}

function normalizeName(value: string) {
  return normalizeWhitespace(
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/æ/gi, "ae")
      .replace(/œ/gi, "oe")
      .replace(/&/g, " and ")
      .replace(/\[([^\]]+)\]/g, " $1 ")
      .replace(/[’']/g, "")
      .replace(/[^a-zA-Z0-9]+/g, " ")
      .toLowerCase(),
  );
}

function compactName(value: string) {
  return normalizeName(value).replace(/\s+/g, "");
}

function splitRaw(value: string, pattern: RegExp) {
  return value.split(pattern).map(normalizeWhitespace).filter(Boolean);
}

function stripFormatSuffixes(value: string) {
  return normalizeWhitespace(
    value.replace(
      /\s+(?:dj\s+set|live|soundsystem|sound system|special\s+set|extended\s+set)$/i,
      "",
    ),
  );
}

function collectCandidate(map: Map<string, ActCandidate>, value: string, strength: number) {
  const trimmed = normalizeWhitespace(value);

  if (!trimmed) {
    return;
  }

  const normalized = normalizeName(trimmed);

  if (!normalized) {
    return;
  }

  const existing = map.get(normalized);

  if (!existing || strength > existing.strength) {
    map.set(normalized, {
      value: trimmed,
      strength,
    });
  }
}

function collectJoinedSegments(
  map: Map<string, ActCandidate>,
  parts: string[],
  joiner: string,
  soloStrength: number,
  pairStrength: number,
) {
  if (parts.length <= 1) {
    return;
  }

  for (const part of parts) {
    collectCandidate(map, part, soloStrength);
  }

  for (let length = 2; length < parts.length; length += 1) {
    for (let start = 0; start + length <= parts.length; start += 1) {
      const segment = parts.slice(start, start + length).join(joiner);
      collectCandidate(map, segment, pairStrength);
    }
  }
}

function buildActCandidates(actName: string) {
  const map = new Map<string, ActCandidate>();
  const baseName = stripFormatSuffixes(actName);

  collectCandidate(map, actName, 1);
  collectCandidate(map, baseName, 0.98);

  const colonParts = splitRaw(baseName, /\s*:\s*/);
  if (colonParts.length > 1) {
    collectCandidate(map, colonParts[0], 0.95);
    collectCandidate(map, colonParts.slice(1).join(": "), 0.78);
  }

  const presentsParts = splitRaw(baseName, /\s+presents\s*:??\s*/i);
  if (presentsParts.length > 1) {
    collectCandidate(map, presentsParts[0], 0.95);
    for (const part of presentsParts.slice(1)) {
      collectCandidate(map, part, 0.72);
    }
  }

  const featuringParts = splitRaw(baseName, /\s+(?:feat\.?|featuring|ft\.?)\s+/i);
  if (featuringParts.length > 1) {
    collectCandidate(map, featuringParts[0], 0.9);
    for (const part of featuringParts.slice(1)) {
      collectCandidate(map, part, 0.82);
    }
  }

  const b2bParts = splitRaw(baseName, /\s+b2b\s+/i);
  collectJoinedSegments(map, b2bParts, " B2B ", 0.92, 0.95);

  const commaParts = splitRaw(baseName, /\s*,\s*/);
  for (const part of commaParts) {
    collectCandidate(map, part, 0.86);
  }

  const slashParts = splitRaw(baseName, /\s*\/\s*/);
  for (const part of slashParts) {
    collectCandidate(map, part, 0.86);
  }

  const ampersandParts = splitRaw(baseName, /\s*&\s*|\s+and\s+/i);
  collectJoinedSegments(map, ampersandParts, " & ", 0.68, 0.9);

  const xParts = splitRaw(baseName, /\s+x\s+/i);
  for (const part of xParts) {
    collectCandidate(map, part, 0.78);
  }

  return [...map.entries()].map(([normalized, candidate]) => ({
    normalized,
    compact: compactName(candidate.value),
    strength: candidate.strength,
  }));
}

function scoreImportedArtist(score: number) {
  return Math.min(10, Math.max(4, Math.ceil(4 + (Math.min(score, 12) / 12) * 6)));
}

function scorePeriodEntry(rank: number, period: LastFmPeriod) {
  const periodWeight = PERIOD_WEIGHTS[period];
  const rankPosition = Math.min(TOP_ARTISTS_LIMIT, Math.max(1, rank));
  const rankFactor = (TOP_ARTISTS_LIMIT - rankPosition + 1) / TOP_ARTISTS_LIMIT;

  return periodWeight * rankFactor;
}

async function fetchTopArtistsForPeriod(username: string, period: LastFmPeriod, apiKey: string) {
  const url = new URL(LASTFM_API_BASE_URL);
  url.searchParams.set("method", "user.gettopartists");
  url.searchParams.set("user", username);
  url.searchParams.set("period", period);
  url.searchParams.set("limit", String(TOP_ARTISTS_LIMIT));
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("format", "json");

  let response: Response;

  try {
    response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(LASTFM_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) {
      throw new Error("Last.fm request timed out.");
    }

    throw error;
  }
  const data = (await response.json()) as {
    error?: number;
    message?: string;
    topartists?: {
      artist?: Array<{
        name?: string;
        playcount?: string;
        ["@attr"]?: {
          rank?: string;
        };
      }>;
    };
  };

  if (!response.ok || data.error) {
    throw new Error(data.message ?? `Last.fm request failed for period ${period}.`);
  }

  return (data.topartists?.artist ?? [])
    .map((artist, index): LastFmTopArtist | null => {
      const name = normalizeWhitespace(artist.name ?? "");

      if (!name) {
        return null;
      }

      return {
        name,
        playcount: Number(artist.playcount ?? 0),
        rank: Number(artist["@attr"]?.rank ?? index + 1),
      };
    })
    .filter((artist): artist is LastFmTopArtist => Boolean(artist));
}

async function aggregateTopArtists(username: string, apiKey: string) {
  const periods = Object.keys(PERIOD_WEIGHTS) as LastFmPeriod[];
  const lists = await Promise.all(periods.map((period) => fetchTopArtistsForPeriod(username, period, apiKey)));
  const aggregated = new Map<string, AggregatedArtist>();

  lists.forEach((artists, index) => {
    const period = periods[index];

    artists.forEach((artist) => {
      const normalized = normalizeName(artist.name);

      if (!normalized) {
        return;
      }

      const existing = aggregated.get(normalized);
      const contribution = scorePeriodEntry(artist.rank, period);

      if (!existing) {
        aggregated.set(normalized, {
          name: artist.name,
          score: contribution,
          periods: [period],
        });
        return;
      }

      existing.score += contribution;
      if (!existing.periods.includes(period)) {
        existing.periods.push(period);
      }
    });
  });

  return [...aggregated.values()].sort((left, right) => right.score - left.score || left.name.localeCompare(right.name));
}

function buildImportMatches(acts: FestivalAct[], topArtists: AggregatedArtist[]): LastFmImportResult["matches"] {
  const matches: LastFmImportMatch[] = acts
    .map((act) => {
      const candidates = buildActCandidates(act.name);
      const matchedArtists = new Map<string, number>();
      let totalScore = 0;

      for (const artist of topArtists) {
        const artistNormalized = normalizeName(artist.name);
        const artistCompact = compactName(artist.name);

        let bestMatchStrength = 0;

        for (const candidate of candidates) {
          const exactMatch = candidate.normalized === artistNormalized || candidate.compact === artistCompact;
          const containsMatch =
            !exactMatch &&
            artistNormalized.length >= 5 &&
            candidate.normalized.length >= 5 &&
            (candidate.normalized.includes(artistNormalized) || artistNormalized.includes(candidate.normalized));

          if (!exactMatch && !containsMatch) {
            continue;
          }

          const matchStrength = containsMatch ? candidate.strength * 0.86 : candidate.strength;

          if (matchStrength > bestMatchStrength) {
            bestMatchStrength = matchStrength;
          }
        }

        if (bestMatchStrength <= 0) {
          continue;
        }

        const matchedScore = artist.score * bestMatchStrength;
        totalScore += matchedScore;
        matchedArtists.set(artist.name, matchedScore);
      }

      if (totalScore <= 0) {
        return null;
      }

      return {
        actId: act.id,
        actName: act.name,
        importedWeight: scoreImportedArtist(totalScore),
        matchScore: Number(totalScore.toFixed(2)),
        matchedArtists: [...matchedArtists.entries()]
          .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
          .map(([artistName]) => artistName),
      } satisfies LastFmImportMatch;
    })
    .filter((match): match is LastFmImportMatch => Boolean(match))
    .sort((left, right) => right.importedWeight - left.importedWeight || right.matchScore - left.matchScore);

  return matches;
}

export async function importLastFmProfileForFestival(
  username: string,
  acts: FestivalAct[],
): Promise<LastFmImportResult> {
  const apiKey = process.env.LASTFM_API_KEY;

  if (!apiKey) {
    throw new Error("Missing LASTFM_API_KEY on the server.");
  }

  const trimmedUsername = normalizeWhitespace(username);

  if (!trimmedUsername) {
    throw new Error("Missing Last.fm username.");
  }

  if (!isValidLastFmUsername(trimmedUsername)) {
    throw new Error("Invalid Last.fm username.");
  }

  const topArtists = await aggregateTopArtists(trimmedUsername, apiKey);
  const matches = buildImportMatches(acts, topArtists);
  const matchedArtistNames = new Set(matches.flatMap((match) => match.matchedArtists));
  const unmatchedTopArtists = topArtists
    .filter((artist) => !matchedArtistNames.has(artist.name))
    .slice(0, 12)
    .map((artist) => artist.name);

  return {
    username: trimmedUsername,
    matchedActCount: matches.length,
    matchedArtistCount: matchedArtistNames.size,
    topArtistsConsidered: topArtists.length,
    matches,
    unmatchedTopArtists,
  };
}
