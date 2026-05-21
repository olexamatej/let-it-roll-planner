export type FestivalMeta = {
  id: string;
  name: string;
  timezone: string;
  startDate?: string;
  endDate?: string;
  notes?: string;
};

export type FestivalAct = {
  id: string;
  name: string;
  source: "lineup" | "timetable" | "both";
};

export type FestivalSet = {
  id: string;
  actId: string;
  actName: string;
  stage: string;
  stageTheme?: string;
  day: string;
  start: string;
  end: string;
  startMs: number;
  endMs: number;
};

export type FestivalData = {
  meta: FestivalMeta;
  acts: FestivalAct[];
  stages: string[];
  sets: FestivalSet[];
  warnings: string[];
};

export type FestivalSummary = {
  id: string;
  name: string;
  timezone: string;
  notes?: string;
  actCount: number;
  setCount: number;
  stageCount: number;
  hasTimetable: boolean;
  warnings: string[];
};

export type ScoredSet = FestivalSet & {
  score: number;
};

export type DayRecommendation = {
  day: string;
  sets: ScoredSet[];
  totalScore: number;
};
