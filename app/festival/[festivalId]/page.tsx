import Link from "next/link";
import { notFound } from "next/navigation";

import { FestivalPlanner } from "@/components/festival-planner";
import { listFestivalSummaries, loadFestival } from "@/lib/planner/load-festival";

const PREFERRED_ORDER = ["lir-2025", "lir-2026"];

export const dynamicParams = false;

type PageProps = {
  params: Promise<{
    festivalId: string;
  }>;
};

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

export async function generateStaticParams() {
  const festivals = await listFestivalSummaries();

  return festivals.map((festival) => ({
    festivalId: festival.id,
  }));
}

export async function generateMetadata({ params }: PageProps) {
  const { festivalId } = await params;
  const festival = await loadFestival(festivalId);

  if (!festival) {
    return {
      title: "Festival not found · LIR Planner",
    };
  }

  return {
    title: `${festival.meta.name} · LIR Planner`,
    description: `Let It Roll set planning for ${festival.meta.name}`,
  };
}

export default async function FestivalPage({ params }: PageProps) {
  const { festivalId } = await params;
  const [festival, summaries] = await Promise.all([loadFestival(festivalId), listFestivalSummaries()]);

  if (!festival) {
    notFound();
  }

  const festivals = sortFestivals(summaries);

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 px-6 py-8 sm:px-10 lg:px-12">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/"
            className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-zinc-300 transition hover:border-white/20 hover:bg-white/10"
          >
            ← LIR home
          </Link>
          <span className="text-sm text-zinc-500">Choose your year:</span>
        </div>

        <nav className="flex flex-wrap gap-3">
          {festivals.map((item) => {
            const active = item.id === festival.meta.id;

            return (
              <Link
                key={item.id}
                href={`/festival/${item.id}`}
                className={`rounded-full border px-4 py-2 text-sm transition ${
                  active
                    ? "border-cyan-400 bg-cyan-400 text-slate-950"
                    : "border-white/10 bg-white/5 text-zinc-300 hover:border-white/20 hover:bg-white/10"
                }`}
              >
                {item.name}
              </Link>
            );
          })}
        </nav>
      </div>

      <FestivalPlanner key={festival.meta.id} festival={festival} />
    </main>
  );
}
