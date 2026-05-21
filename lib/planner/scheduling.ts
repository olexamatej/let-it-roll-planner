import type { DayRecommendation, FestivalSet, ScoredSet } from "@/lib/planner/types";

export const QUICK_WEIGHTS = [0, 3, 6, 10] as const;

export function describeWeight(weight: number) {
  if (weight >= 9) return "must";
  if (weight >= 6) return "want";
  if (weight >= 3) return "maybe";
  return "skip";
}

export function scoreSet(set: FestivalSet, weights: Record<string, number>) {
  return weights[set.actId] ?? 0;
}

function overlaps(left: FestivalSet, right: FestivalSet) {
  return left.startMs < right.endMs && right.startMs < left.endMs;
}

export function buildRecommendations(
  sets: FestivalSet[],
  weights: Record<string, number>,
): DayRecommendation[] {
  const days = [...new Set(sets.map((set) => set.day))].sort((left, right) =>
    left.localeCompare(right),
  );

  return days.map((day) => {
    const scoredSets = sets
      .filter((set) => set.day === day)
      .map((set) => ({ ...set, score: scoreSet(set, weights) }))
      .filter((set) => set.score > 0)
      .sort((left, right) => left.endMs - right.endMs || left.startMs - right.startMs);

    if (scoredSets.length === 0) {
      return { day, sets: [], totalScore: 0 };
    }

    const previousCompatibleIndex = scoredSets.map((set, index) => {
      let candidate = index - 1;

      while (candidate >= 0) {
        if (scoredSets[candidate].endMs <= set.startMs) {
          return candidate;
        }

        candidate -= 1;
      }

      return -1;
    });

    const bestScores = new Array<number>(scoredSets.length).fill(0);

    for (let index = 0; index < scoredSets.length; index += 1) {
      const includeScore =
        scoredSets[index].score +
        (previousCompatibleIndex[index] >= 0 ? bestScores[previousCompatibleIndex[index]] : 0);
      const excludeScore = index > 0 ? bestScores[index - 1] : 0;

      bestScores[index] = Math.max(includeScore, excludeScore);
    }

    const chosen: ScoredSet[] = [];

    function collect(index: number) {
      if (index < 0) {
        return;
      }

      const includeScore =
        scoredSets[index].score +
        (previousCompatibleIndex[index] >= 0 ? bestScores[previousCompatibleIndex[index]] : 0);
      const excludeScore = index > 0 ? bestScores[index - 1] : 0;

      if (includeScore >= excludeScore) {
        collect(previousCompatibleIndex[index]);
        chosen.push(scoredSets[index]);
        return;
      }

      collect(index - 1);
    }

    collect(scoredSets.length - 1);

    return {
      day,
      sets: chosen.sort((left, right) => left.startMs - right.startMs),
      totalScore: chosen.reduce((total, set) => total + set.score, 0),
    };
  });
}

export function findClashesForSet(set: FestivalSet, allSets: FestivalSet[], weights: Record<string, number>) {
  return allSets
    .filter((candidate) => candidate.id !== set.id)
    .filter((candidate) => candidate.day === set.day)
    .filter((candidate) => overlaps(set, candidate))
    .map((candidate) => ({ ...candidate, score: scoreSet(candidate, weights) }))
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score || left.startMs - right.startMs);
}
