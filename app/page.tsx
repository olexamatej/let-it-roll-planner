import Link from "next/link";

import { listFestivalSummaries } from "@/lib/planner/load-festival";

const PREFERRED_ORDER = ["lir-2025", "lir-2026"];

function sortFestivals<T extends { id: string }>(festivals: T[]) {
  return [...festivals].sort((left, right) => {
    const leftIndex = PREFERRED_ORDER.indexOf(left.id);
    const rightIndex = PREFERRED_ORDER.indexOf(right.id);

    if (leftIndex !== -1 || rightIndex !== -1) {
      return (leftIndex === -1 ? PREFERRED_ORDER.length : leftIndex) -
        (rightIndex === -1 ? PREFERRED_ORDER.length : rightIndex);
    }

    return right.id.localeCompare(left.id);
  });
}

export default async function Home() {
  const festivals = sortFestivals(await listFestivalSummaries());

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-10 px-6 py-10 sm:px-10 lg:px-12">
      <section className="overflow-hidden rounded-[2rem] border border-white/10 bg-[radial-gradient(circle_at_top_left,_rgba(34,211,238,0.16),_transparent_40%),radial-gradient(circle_at_bottom_right,_rgba(99,102,241,0.16),_transparent_28%),rgba(10,10,14,0.96)] p-8 shadow-2xl shadow-black/35 sm:p-10 lg:p-12">
        <div className="max-w-4xl">
          <span className="inline-flex rounded-full border border-cyan-400/25 bg-cyan-500/10 px-4 py-2 text-sm text-cyan-100">
            Let It Roll set planner
          </span>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight text-white sm:text-6xl">
            Decide which LIR sets are actually worth your night.
          </h1>
          <p className="mt-5 max-w-3xl text-base leading-8 text-zinc-300 sm:text-lg">
            Choose a Let It Roll year, import your taste from Last.fm if you want, weight the acts
            you care about, and let the planner resolve the timetable clashes for you.
          </p>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        {festivals.map((festival) => {
          const primaryActionLabel = festival.hasTimetable ? "Open planner" : "Open lineup watchlist";

          return (
            <Link
              key={festival.id}
              href={`/festival/${festival.id}`}
              className="group overflow-hidden rounded-[2rem] border border-white/10 bg-white/5 p-7 transition hover:border-cyan-400/35 hover:bg-white/8"
            >
              <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-400">
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1">
                  {festival.hasTimetable ? "planner ready" : "lineup only"}
                </span>
                <span>{festival.timezone}</span>
              </div>

              <h2 className="mt-5 text-3xl font-semibold text-white transition group-hover:text-cyan-100 sm:text-4xl">
                {festival.name}
              </h2>
              <p className="mt-4 max-w-2xl text-sm leading-7 text-zinc-400 sm:text-base">
                {festival.notes ?? "No notes available yet."}
              </p>

              <div className="mt-6 grid grid-cols-3 gap-3">
                <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                  <p className="text-xs uppercase tracking-[0.22em] text-zinc-500">Acts</p>
                  <p className="mt-2 text-2xl font-semibold text-white">{festival.actCount}</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                  <p className="text-xs uppercase tracking-[0.22em] text-zinc-500">Tracks</p>
                  <p className="mt-2 text-2xl font-semibold text-white">{festival.stageCount}</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
                  <p className="text-xs uppercase tracking-[0.22em] text-zinc-500">Sets</p>
                  <p className="mt-2 text-2xl font-semibold text-white">{festival.setCount}</p>
                </div>
              </div>

              <div className="mt-7 inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-4 py-2 text-sm font-medium text-cyan-100 transition group-hover:border-cyan-300/40 group-hover:bg-cyan-500/14">
                {primaryActionLabel}
                <span aria-hidden="true">→</span>
              </div>
            </Link>
          );
        })}
      </section>

      <section className="grid gap-4 xl:grid-cols-3">
        <div className="rounded-[1.75rem] border border-white/10 bg-white/5 p-6">
          <h3 className="text-xl font-semibold text-white">LIR 2025</h3>
          <p className="mt-3 text-sm leading-7 text-zinc-400">
            Full lineup and multi-day timetable loaded, so this is the best year for testing route
            planning and track visualisation.
          </p>
        </div>
        <div className="rounded-[1.75rem] border border-white/10 bg-white/5 p-6">
          <h3 className="text-xl font-semibold text-white">LIR 2026</h3>
          <p className="mt-3 text-sm leading-7 text-zinc-400">
            Use it as a watchlist now, then drop in the timetable later and the route engine will
            become active immediately.
          </p>
        </div>
        <div className="rounded-[1.75rem] border border-white/10 bg-white/5 p-6">
          <h3 className="text-xl font-semibold text-white">Taste seeding</h3>
          <p className="mt-3 text-sm leading-7 text-zinc-400">
            Last.fm import boosts the acts you already listen to, so the planner starts from your
            actual taste instead of a blank slate.
          </p>
        </div>
      </section>
    </main>
  );
}
