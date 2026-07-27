import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { FestivalPlanner } from "@/components/festival-planner";
import { listFestivalSummaries, loadFestival } from "@/lib/planner/load-festival";

const PREFERRED_ORDER = ["lir-2026", "lir-2025"];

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

  if (festivalId === "lir-2026") {
    redirect("/");
  }

  const [festival, summaries] = await Promise.all([loadFestival(festivalId), listFestivalSummaries()]);

  if (!festival) {
    notFound();
  }

  const festivals = sortFestivals(summaries);

  return (
    <main className="site-shell mx-auto flex min-h-screen w-full max-w-[1480px] flex-col px-5 pb-12 sm:px-8 lg:px-12">
      <header className="flex min-h-20 flex-col justify-center gap-3 border-b border-white/10 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="grid h-9 w-9 place-items-center bg-lime-300 text-[11px] font-black tracking-[-0.08em] text-black transition hover:rotate-3"
            aria-label="LIR Planner home"
          >
            LIR
          </Link>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white">Set planner</p>
            <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
              Choose your edition
            </p>
          </div>
        </div>

        <nav className="flex gap-1 border border-white/10 bg-white/[0.025] p-1">
          {festivals.map((item) => {
            const active = item.id === festival.meta.id;
            const year = item.name.match(/20\d{2}/)?.[0] ?? item.name;

            return (
              <Link
                key={item.id}
                href={item.id === "lir-2026" ? "/" : `/festival/${item.id}`}
                aria-current={active ? "page" : undefined}
                className={`px-4 py-2 text-xs font-semibold uppercase tracking-[0.14em] transition ${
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
        <FestivalPlanner key={festival.meta.id} festival={festival} />
      </div>
    </main>
  );
}
