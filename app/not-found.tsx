import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col items-center justify-center gap-6 px-6 text-center">
      <p className="rounded-full border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
        Festival not found
      </p>
      <h1 className="text-4xl font-semibold tracking-tight text-white">No festival folder matched this route.</h1>
      <p className="max-w-xl text-base leading-8 text-zinc-400">
        Add a folder under <code>sources/</code> with <code>festival.txt</code>, <code>lineup.txt</code>, and optional <code>timetable.txt</code>, then reload.
      </p>
      <Link
        href="/"
        className="rounded-full border border-cyan-400 bg-cyan-400 px-5 py-3 text-sm font-medium text-slate-950 transition hover:brightness-110"
      >
        Go home
      </Link>
    </main>
  );
}
