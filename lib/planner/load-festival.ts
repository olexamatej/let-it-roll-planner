import "server-only";

import { promises as fs } from "fs";
import path from "path";

import type {
  FestivalAct,
  FestivalData,
  FestivalMeta,
  FestivalSet,
  FestivalSummary,
} from "@/lib/planner/types";

const SOURCES_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "sources");
const MINUTE_MS = 60 * 1000;
const FESTIVAL_ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$/i;

function normalizeWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeActName(value: string) {
  return normalizeWhitespace(value);
}

function normalizeFestivalId(value: string) {
  const normalized = normalizeWhitespace(value);

  if (!FESTIVAL_ID_PATTERN.test(normalized)) {
    return null;
  }

  return normalized;
}

function resolveFestivalFolder(festivalId: string) {
  const normalizedFestivalId = normalizeFestivalId(festivalId);

  if (!normalizedFestivalId) {
    return null;
  }

  const folderPath = path.join(SOURCES_DIR, normalizedFestivalId);
  const relativeFolderPath = path.relative(SOURCES_DIR, folderPath);

  if (relativeFolderPath.startsWith("..") || path.isAbsolute(relativeFolderPath)) {
    return null;
  }

  return {
    festivalId: normalizedFestivalId,
    folderPath,
  };
}

function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "item";
}

function humanizeId(value: string) {
  return value
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}

function inferFestivalName(festivalId: string) {
  const yearMatch = festivalId.match(/20\d{2}/)?.[0];

  if (festivalId.startsWith("lir-") && yearMatch) {
    return `Let It Roll ${yearMatch}`;
  }

  return humanizeId(festivalId);
}

function parseKeyValueText(content: string) {
  const entries = new Map<string, string>();

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf(":");

    if (separatorIndex === -1) {
      continue;
    }

    const key = normalizeWhitespace(line.slice(0, separatorIndex)).toLowerCase();
    const value = normalizeWhitespace(line.slice(separatorIndex + 1));

    if (key && value) {
      entries.set(key, value);
    }
  }

  return entries;
}

function normalizeTime(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);

  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  if (hours > 23 || minutes > 59) {
    return null;
  }

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function buildTimeValue(day: string, time: string) {
  const [year, month, date] = day.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);

  return Date.UTC(year, month - 1, date, hours, minutes, 0, 0);
}

function formatMinutesOfDay(totalMinutes: number) {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function uniquePushWarning(warnings: string[], warning: string) {
  if (!warnings.includes(warning)) {
    warnings.push(warning);
  }
}

function parseFestivalMeta(festivalId: string, content: string | null, warnings: string[]): FestivalMeta {
  const parsed = content ? parseKeyValueText(content) : new Map<string, string>();

  if (!content) {
    warnings.push("Missing festival.txt, using inferred festival metadata.");
  }

  return {
    id: festivalId,
    name: parsed.get("name") ?? inferFestivalName(festivalId),
    timezone: parsed.get("timezone") ?? "Europe/Prague",
    startDate: parsed.get("startdate") ?? parsed.get("start_date"),
    endDate: parsed.get("enddate") ?? parsed.get("end_date"),
    notes: parsed.get("notes"),
  };
}

function isLineupSectionHeader(line: string) {
  return /^(headliners\b|a-z lineup\b|additional lineup\b|hosted by\b)/i.test(line);
}

function parseLineup(content: string | null, warnings: string[]) {
  if (!content) {
    warnings.push("Missing lineup.txt.");
    return [] as string[];
  }

  const seen = new Set<string>();
  const acts: string[] = [];

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith("#") || isLineupSectionHeader(line)) {
      continue;
    }

    const normalized = normalizeActName(line);
    const dedupeKey = normalized.toLowerCase();

    if (seen.has(dedupeKey)) {
      warnings.push(`Duplicate lineup act ignored: ${normalized}`);
      continue;
    }

    seen.add(dedupeKey);
    acts.push(normalized);
  }

  return acts;
}

function parsePipeTimetable(fileName: string, content: string, warnings: string[]) {
  type RawPipeSet = {
    day: string;
    stage: string;
    start: string;
    end: string;
    actName: string;
    startAbsoluteMinutes: number;
    endAbsoluteMinutes: number;
  };

  const rawSets: RawPipeSet[] = [];
  const stageDayOffsets = new Map<string, { dayOffset: number; previousLocalMinutes: number }>();

  content.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();

    if (!line || line.startsWith("#")) {
      return;
    }

    const parts = line.split("|").map((part) => normalizeWhitespace(part));

    if (parts.length !== 5) {
      warnings.push(
        `Invalid timetable line ${index + 1} in ${fileName}: expected 5 pipe-separated columns, got ${parts.length}.`,
      );
      return;
    }

    const [day, stage, rawStart, rawEnd, rawActName] = parts;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      warnings.push(`Invalid date on timetable line ${index + 1} in ${fileName}: ${day}`);
      return;
    }

    const start = normalizeTime(rawStart);
    const end = normalizeTime(rawEnd);
    const actName = normalizeActName(rawActName);

    if (!stage || !actName || !start || !end) {
      warnings.push(`Invalid timetable line ${index + 1} in ${fileName}.`);
      return;
    }

    const stageDayKey = `${day}\u0000${stage}`;
    const stageDayOffset = stageDayOffsets.get(stageDayKey) ?? {
      dayOffset: 0,
      previousLocalMinutes: -1,
    };
    const [startHours, startMinutes] = start.split(":").map(Number);
    const [endHours, endMinutes] = end.split(":").map(Number);
    const startLocalMinutes = startHours * 60 + startMinutes;
    const endLocalMinutes = endHours * 60 + endMinutes;

    if (stageDayOffset.previousLocalMinutes >= 0 && startLocalMinutes < stageDayOffset.previousLocalMinutes) {
      stageDayOffset.dayOffset += 1;
    }

    stageDayOffset.previousLocalMinutes = startLocalMinutes;
    stageDayOffsets.set(stageDayKey, stageDayOffset);

    const startAbsoluteMinutes = startLocalMinutes + stageDayOffset.dayOffset * 24 * 60;
    let endAbsoluteMinutes = endLocalMinutes + stageDayOffset.dayOffset * 24 * 60;

    if (endAbsoluteMinutes <= startAbsoluteMinutes) {
      endAbsoluteMinutes += 24 * 60;
    }

    rawSets.push({
      day,
      stage,
      start,
      end,
      actName,
      startAbsoluteMinutes,
      endAbsoluteMinutes,
    });
  });

  const sets: FestivalSet[] = [];
  const seenIds = new Set<string>();

  rawSets.forEach((rawSet) => {
    const actId = slugify(rawSet.actName);
    let id = slugify(`${rawSet.day}-${rawSet.stage}-${rawSet.start}-${rawSet.actName}`);
    let duplicateIndex = 1;

    while (seenIds.has(id)) {
      duplicateIndex += 1;
      id = `${slugify(`${rawSet.day}-${rawSet.stage}-${rawSet.start}-${rawSet.actName}`)}-${duplicateIndex}`;
    }

    seenIds.add(id);

    sets.push({
      id,
      actId,
      actName: rawSet.actName,
      stage: rawSet.stage,
      day: rawSet.day,
      start: rawSet.start,
      end: rawSet.end,
      startMs: buildTimeValue(rawSet.day, "00:00") + rawSet.startAbsoluteMinutes * MINUTE_MS,
      endMs: buildTimeValue(rawSet.day, "00:00") + rawSet.endAbsoluteMinutes * MINUTE_MS,
    });
  });

  return sets;
}

type LegacyStageBlock = {
  stage: string;
  stageTheme?: string;
  entries: Array<{
    time: string;
    actName: string;
  }>;
};

function parseLegacyStageHeader(line: string) {
  const [rawStage, ...rawTheme] = line.split(/\s+-\s+/);
  const stage = normalizeWhitespace(rawStage);
  const stageTheme = rawTheme.length > 0 ? normalizeWhitespace(rawTheme.join(" - ")) : undefined;

  return {
    stage,
    stageTheme,
  };
}

function parseLegacyDay(content: string, fileName: string, fallbackYear: number, warnings: string[]) {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const year = Number(content.match(/20\d{2}/)?.[0] ?? fallbackYear);
  const dateLine = lines.find((line) => /\/\/\s*\d{1,2}\.\d{1,2}\.?/.test(line));
  const dateMatch = dateLine?.match(/(\d{1,2})\.(\d{1,2})\.?/);

  if (!dateMatch) {
    warnings.push(`Could not find a schedule date in ${fileName}.`);
    return [] as FestivalSet[];
  }

  const scheduleDay = `${year}-${String(Number(dateMatch[2])).padStart(2, "0")}-${String(
    Number(dateMatch[1]),
  ).padStart(2, "0")}`;
  const dayStartMs = buildTimeValue(scheduleDay, "00:00");
  const stageBlocks: LegacyStageBlock[] = [];
  let currentStageBlock: LegacyStageBlock | null = null;

  for (const line of lines) {
    if (
      line === dateLine ||
      /^LET IT ROLL/i.test(line) ||
      /^Hosted by\s*:/i.test(line) ||
      /^(Thursday|Friday|Saturday|Sunday|Pondeli|Utery|Streda|Ctvrtek|Patek|Sobota|Nedele)\b/i.test(line)
    ) {
      continue;
    }

    const setMatch = line.match(/^(\d{1,2}:\d{2})\s*-\s*(.+)$/);

    if (setMatch) {
      const start = normalizeTime(setMatch[1]);
      const actName = normalizeActName(setMatch[2]);

      if (!start || !actName) {
        warnings.push(`Invalid set row in ${fileName}: ${line}`);
        continue;
      }

      if (!currentStageBlock) {
        warnings.push(`Found a set before a stage header in ${fileName}: ${line}`);
        continue;
      }

      currentStageBlock.entries.push({
        time: start,
        actName,
      });
      continue;
    }

    const stageHeader = parseLegacyStageHeader(line);

    if (!stageHeader.stage) {
      continue;
    }

    currentStageBlock = {
      stage: stageHeader.stage,
      stageTheme: stageHeader.stageTheme,
      entries: [],
    };
    stageBlocks.push(currentStageBlock);
  }

  const sets: FestivalSet[] = [];
  const seenIds = new Set<string>();

  for (const block of stageBlocks) {
    if (block.entries.length === 0) {
      continue;
    }

    let dayOffsetMinutes = 0;
    let previousLocalMinutes = -1;
    const absoluteStarts = block.entries.map((entry) => {
      const [hours, minutes] = entry.time.split(":").map(Number);
      const localMinutes = hours * 60 + minutes;

      if (previousLocalMinutes >= 0 && localMinutes < previousLocalMinutes) {
        dayOffsetMinutes += 24 * 60;
      }

      previousLocalMinutes = localMinutes;
      return localMinutes + dayOffsetMinutes;
    });

    block.entries.forEach((entry, index) => {
      const startAbsoluteMinutes = absoluteStarts[index];
      const nextAbsoluteMinutes = absoluteStarts[index + 1];
      const previousGap = index > 0 ? startAbsoluteMinutes - absoluteStarts[index - 1] : 60;
      const durationMinutes = Math.max(30, nextAbsoluteMinutes ? nextAbsoluteMinutes - startAbsoluteMinutes : previousGap || 60);
      const endAbsoluteMinutes = startAbsoluteMinutes + durationMinutes;
      const actId = slugify(entry.actName);
      let id = slugify(`${scheduleDay}-${block.stage}-${entry.time}-${entry.actName}`);
      let duplicateIndex = 1;

      while (seenIds.has(id)) {
        duplicateIndex += 1;
        id = `${slugify(`${scheduleDay}-${block.stage}-${entry.time}-${entry.actName}`)}-${duplicateIndex}`;
      }

      seenIds.add(id);

      sets.push({
        id,
        actId,
        actName: entry.actName,
        stage: block.stage,
        stageTheme: block.stageTheme,
        day: scheduleDay,
        start: formatMinutesOfDay(startAbsoluteMinutes),
        end: formatMinutesOfDay(endAbsoluteMinutes),
        startMs: dayStartMs + startAbsoluteMinutes * MINUTE_MS,
        endMs: dayStartMs + endAbsoluteMinutes * MINUTE_MS,
      });
    });
  }

  if (sets.length === 0) {
    uniquePushWarning(warnings, `No timetable rows could be parsed from ${fileName}.`);
  }

  return sets;
}

function parseTimetableFiles(files: Array<{ name: string; content: string }>, fallbackYear: number, warnings: string[]) {
  if (files.length === 0) {
    warnings.push("Missing timetable source files.");
    return [] as FestivalSet[];
  }

  const sets = files.flatMap((file) => {
    const hasPipeRows = file.content.split(/\r?\n/).some((line) => line.includes("|"));

    if (hasPipeRows) {
      return parsePipeTimetable(file.name, file.content, warnings);
    }

    return parseLegacyDay(file.content, file.name, fallbackYear, warnings);
  });

  return sets.sort((left, right) => left.startMs - right.startMs || left.stage.localeCompare(right.stage));
}

function mergeActs(lineupActs: string[], sets: FestivalSet[]) {
  const actMap = new Map<string, FestivalAct>();

  for (const name of lineupActs) {
    const id = slugify(name);

    actMap.set(id, {
      id,
      name,
      source: "lineup",
    });
  }

  for (const set of sets) {
    const existing = actMap.get(set.actId);

    if (!existing) {
      actMap.set(set.actId, {
        id: set.actId,
        name: set.actName,
        source: "timetable",
      });
      continue;
    }

    actMap.set(set.actId, {
      ...existing,
      source: existing.source === "lineup" ? "both" : existing.source,
    });
  }

  return [...actMap.values()].sort((left, right) => left.name.localeCompare(right.name));
}

export async function loadFestival(festivalId: string): Promise<FestivalData | null> {
  const resolvedFestival = resolveFestivalFolder(festivalId);

  if (!resolvedFestival) {
    return null;
  }

  const { festivalId: normalizedFestivalId, folderPath } = resolvedFestival;

  try {
    const stat = await fs.stat(/* turbopackIgnore: true */ folderPath);

    if (!stat.isDirectory()) {
      return null;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }

    throw error;
  }

  const entries = await fs.readdir(/* turbopackIgnore: true */ folderPath, { withFileTypes: true });
  const textFileNames = entries.filter((entry) => entry.isFile() && entry.name.endsWith(".txt")).map((entry) => entry.name);
  const [festivalText, lineupText, ...timetableTexts] = await Promise.all([
    textFileNames.includes("festival.txt")
      ? fs.readFile(/* turbopackIgnore: true */ path.join(folderPath, "festival.txt"), "utf8")
      : Promise.resolve(null),
    textFileNames.includes("lineup.txt")
      ? fs.readFile(/* turbopackIgnore: true */ path.join(folderPath, "lineup.txt"), "utf8")
      : Promise.resolve(null),
    ...textFileNames
      .filter((fileName) => fileName !== "festival.txt" && fileName !== "lineup.txt" && /timetable|schedule/i.test(fileName))
      .sort((left, right) => left.localeCompare(right))
      .map((fileName) => fs.readFile(/* turbopackIgnore: true */ path.join(folderPath, fileName), "utf8")),
  ]);

  const timetableFileNames = textFileNames
    .filter((fileName) => fileName !== "festival.txt" && fileName !== "lineup.txt" && /timetable|schedule/i.test(fileName))
    .sort((left, right) => left.localeCompare(right));
  const warnings: string[] = [];
  const meta = parseFestivalMeta(normalizedFestivalId, festivalText, warnings);
  const lineupActs = parseLineup(lineupText, warnings);
  const fallbackYear = Number(
    meta.startDate?.slice(0, 4) ??
      normalizedFestivalId.match(/20\d{2}/)?.[0] ??
      new Date().getUTCFullYear(),
  );
  const sets = parseTimetableFiles(
    timetableTexts.map((content, index) => ({
      name: timetableFileNames[index],
      content,
    })),
    fallbackYear,
    warnings,
  );
  const acts = mergeActs(lineupActs, sets);
  const stages = [...new Set(sets.map((set) => set.stage))].sort((left, right) => left.localeCompare(right));

  return {
    meta,
    acts,
    stages,
    sets,
    warnings,
  };
}

export async function listFestivalSummaries(): Promise<FestivalSummary[]> {
  try {
    const entries = await fs.readdir(/* turbopackIgnore: true */ SOURCES_DIR, { withFileTypes: true });
    const festivalIds = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    const festivals = await Promise.all(festivalIds.map((festivalId) => loadFestival(festivalId)));

    return festivals
      .filter((festival): festival is FestivalData => Boolean(festival))
      .map((festival) => ({
        id: festival.meta.id,
        name: festival.meta.name,
        timezone: festival.meta.timezone,
        notes: festival.meta.notes,
        actCount: festival.acts.length,
        setCount: festival.sets.length,
        stageCount: festival.stages.length,
        hasTimetable: festival.sets.length > 0,
        warnings: festival.warnings,
      }))
      .sort((left, right) => right.id.localeCompare(left.id));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }

    throw error;
  }
}
