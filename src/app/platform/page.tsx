import Link from "next/link";
import { listChapters } from "@/lib/platform/list-chapters";

export const dynamic = "force-dynamic";

function when(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Every chapter on one page.
 *
 * The reason to open this is "is anybody stuck", so the columns are the
 * answers to that -- members, how many have ever signed in, pipeline size,
 * whether a workshop is live right now -- rather than a tour of the schema.
 * Anything genuinely unfinished gets said in words instead of being left for
 * somebody to infer from a zero.
 */
export default async function PlatformPage() {
  const chapters = await listChapters();
  const live = chapters.filter((chapter) => chapter.isActive).length;

  return (
    <div className="px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="mb-5">
          <h1 className="text-xl font-bold text-foreground">
            {chapters.length} {chapters.length === 1 ? "chapter" : "chapters"}
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            {live === chapters.length
              ? "All running."
              : `${live} running, ${chapters.length - live} switched off.`}{" "}
            Each has its own members, pipeline and workshop, and can see
            nobody else&rsquo;s.
          </p>
        </header>

        {chapters.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-white p-8 text-center">
            <p className="text-base font-semibold text-foreground">
              No chapters yet.
            </p>
            <Link
              href="/platform/new"
              className="mt-3 inline-block rounded-xl bg-bni px-4 py-2.5 text-sm font-bold text-white"
            >
              Add the first one
            </Link>
          </div>
        ) : (
          <ul className="space-y-2">
            {chapters.map((chapter) => {
              const unfinished = [
                chapter.hasSettings ? null : "no meeting details",
                chapter.hasSeats ? null : "no seats",
                chapter.members === 0 ? "no members" : null,
              ].filter(Boolean) as string[];

              return (
                <li
                  key={chapter.id}
                  className="rounded-2xl border border-border bg-white p-4"
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2 className="text-base font-bold text-foreground">
                      <Link
                        href={`/platform/${chapter.slug}`}
                        className="underline-offset-2 hover:underline"
                      >
                        {chapter.name}
                      </Link>
                    </h2>
                    <span className="text-xs font-semibold text-ink-muted">
                      {chapter.slug}
                    </span>
                    {chapter.liveWorkshop ? (
                      <span className="rounded-lg bg-bni px-2 py-0.5 text-[11px] font-bold text-white">
                        Workshop live
                      </span>
                    ) : null}
                    {chapter.isActive ? null : (
                      <span className="rounded-lg border border-border px-2 py-0.5 text-[11px] font-bold text-muted">
                        Switched off
                      </span>
                    )}
                    <span className="ml-auto text-[11px] text-muted">
                      added {when(chapter.createdAt)}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Figure value={chapter.members} label="members" />
                    <Figure value={chapter.signedIn} label="have signed in" />
                    <Figure value={chapter.visitors} label="in the pipeline" />
                    <Figure
                      value={chapter.hasSecret ? "Set" : "Shared"}
                      label="workshop key"
                    />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <a
                      href={`https://${chapter.crmHost}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-foreground underline underline-offset-2"
                    >
                      {chapter.crmHost}
                    </a>
                    <a
                      href={`https://${chapter.workshopHost}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-foreground underline underline-offset-2"
                    >
                      {chapter.workshopHost}
                    </a>
                  </div>

                  {unfinished.length > 0 ? (
                    <p className="mt-2 text-xs font-semibold text-bni">
                      Not finished: {unfinished.join(", ")}.
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function Figure({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface-muted px-3 py-2">
      <p className="text-lg font-bold tabular-nums leading-none text-foreground">
        {value}
      </p>
      <p className="mt-0.5 text-[11px] font-semibold text-muted">{label}</p>
    </div>
  );
}
