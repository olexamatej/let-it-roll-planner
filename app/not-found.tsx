import Link from "next/link";

export default function NotFound() {
  return (
    <main className="site-shell mx-auto grid min-h-screen w-full max-w-[1480px] place-items-center px-5 sm:px-8 lg:px-12">
      <section className="hero-grid w-full max-w-3xl border border-white/10 bg-[#11120f] p-8 sm:p-14">
        <p className="eyebrow">404 / Off timetable</p>
        <h1 className="mt-6 max-w-2xl text-4xl font-black leading-[0.95] tracking-[-0.055em] text-white sm:text-6xl">
          This stage doesn’t exist<span className="text-lime-300">.</span>
        </h1>
        <p className="mt-6 max-w-xl text-sm leading-7 text-zinc-500 sm:text-base">
          The festival edition you tried to open isn’t in the planner.
        </p>
        <Link
          href="/"
          className="mt-9 inline-flex bg-lime-300 px-5 py-3 text-xs font-bold uppercase tracking-[0.14em] text-black transition hover:bg-white"
        >
          Back to LIR 2026
        </Link>
      </section>
    </main>
  );
}
