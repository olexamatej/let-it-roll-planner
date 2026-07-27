import Link from "next/link";
import { notFound } from "next/navigation";

import { FestivalPlanner } from "@/components/festival-planner";
import { listFestivalSummaries, loadFestival } from "@/lib/planner/load-festival";

const PRIMARY_FESTIVAL_ID = "lir-2026";
const PREFERRED_ORDER = ["lir-2026", "lir-2025"];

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
  const [festival, summaries] = await Promise.all([
    loadFestival(PRIMARY_FESTIVAL_ID),
    listFestivalSummaries(),
  ]);

  if (!festival) {
    notFound();
  }

  const festivals = sortFestivals(summaries);

  return (
    <main className="site-shell mx-auto flex min-h-screen w-full max-w-[1480px] flex-col px-5 pb-12 sm:px-8 lg:px-12">
      <header className="flex min-h-20 flex-col justify-center gap-3 border-b border-white/10 py-4 sm:flex-row sm:items-center sm:justify-between">
        <Link href="/" className="flex items-center gap-4" aria-label="Let It Roll 2026 planner">
          <span className="grid h-9 w-9 place-items-center bg-lime-300 text-[11px] font-black tracking-[-0.08em] text-black transition hover:rotate-3">
            LIR
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white">
              2026 set planner
            </p>
            <p className="mt-0.5 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
              <span className="h-1.5 w-1.5 rounded-full bg-lime-300" />
              Timetable live
            </p>
          </div>
        </Link>

        <nav
          className="flex gap-1 border border-white/10 bg-white/[0.025] p-1"
          aria-label="Festival editions"
        >
          {festivals.map((item) => {
            const active = item.id === PRIMARY_FESTIVAL_ID;
            const year = item.name.match(/20\d{2}/)?.[0] ?? item.name;

            return (
              <Link
                key={item.id}
                href={active ? "/" : `/festival/${item.id}`}
                aria-current={active ? "page" : undefined}
                className={`flex-1 px-4 py-2 text-center text-xs font-semibold uppercase tracking-[0.14em] transition sm:flex-none ${
                  active
                    ? "bg-lime-300 text-black"
                    : "text-zinc-500 hover:bg-white/5 hover:text-white"
                }`}
              >
                {year}
              </Link>
            );
          })}
        </nav>
      </header>

      <div className="pt-7 sm:pt-10">
        <FestivalPlanner festival={festival} />
      </div>
    </main>
  );
}
