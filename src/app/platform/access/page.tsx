import type { Metadata } from "next";
import { DownloadAccessReport } from "@/components/platform/download-access-report";
import {
  getMemberAccessReport,
  invitedWhen,
  ukDate,
  type ChapterAccess,
  type MemberAccess,
} from "@/lib/platform/member-access-report";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Who has used the CRM" };

/**
 * Harry's question, on a screen, so it stops being a favour somebody asks.
 *
 * The page is laid out as the question rather than as the query: each live
 * chapter gets its figures, and under them the names of the people who have
 * never signed in -- because the figures are what gets reported upwards and
 * the names are what somebody actually does something about.
 *
 * Two columns on that list are there to stop a member being chased unfairly,
 * and neither is decoration. "Answered a reminder" catches somebody who is
 * doing the work every week from the morning email, which needs no sign-in
 * at all. "Welcome email sent" catches the opposite mistake: chasing
 * somebody nobody ever told about the thing.
 *
 * Gated by the layout on `platform_admins`, which is what makes showing
 * every chapter's members here defensible. A chapter admin must never reach
 * this page.
 */
export default async function MemberAccessPage() {
  const report = await getMemberAccessReport();

  return (
    <div className="px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="mb-5 flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-foreground">
              {report.yetToSignIn} of {report.activeMembers} active members have
              never signed in
            </h1>
            <p className="mt-0.5 text-sm text-muted">
              Across {report.chapters.length}{" "}
              {report.chapters.length === 1 ? "live chapter" : "live chapters"},
              as at {ukDate(report.generatedAt)}.
            </p>
          </div>
          <div className="ml-auto">
            <DownloadAccessReport />
          </div>
        </header>

        <p className="mb-5 rounded-2xl border border-border bg-surface-muted px-4 py-3 text-xs leading-relaxed text-ink-muted">
          <strong className="font-bold text-foreground">
            What this can and cannot say.
          </strong>{" "}
          Signing in is recorded for certain, and nothing clears it, so
          &ldquo;never signed in&rdquo; is reliable. There is no session log,
          so this cannot tell you who signed in once in October and never came
          back &mdash; what each member has <em>done</em> is the honest
          substitute. And answering a reminder needs no sign-in: the link in
          the morning email carries its own token, so somebody can be ticking
          jobs off every week and still appear below. Check the last two
          columns before you chase anybody.
        </p>

        {report.chapters.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-white p-8 text-center">
            <p className="text-base font-semibold text-foreground">
              No live chapters with members yet.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {report.chapters.map((chapter) => (
              <ChapterCard key={chapter.chapterId} chapter={chapter} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ChapterCard({ chapter }: { chapter: ChapterAccess }) {
  return (
    <section className="rounded-2xl border border-border bg-white p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-base font-bold text-foreground">
          {chapter.chapterName}
        </h2>
        <span className="text-xs font-semibold text-ink-muted">
          {chapter.chapterSlug}
        </span>
        <span className="ml-auto text-[11px] font-semibold text-muted">
          {chapter.percentSignedIn === null
            ? "no active members"
            : `${chapter.percentSignedIn}% signed in`}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Figure value={chapter.activeMembers} label="active members" />
        <Figure value={chapter.signedIn} label="have signed in" />
        <Figure value={chapter.yetToSignIn} label="yet to sign in" />
        <Figure value={chapter.haveDoneSomething} label="have done something" />
        <Figure value={chapter.neverInvited} label="never invited" />
      </div>

      {chapter.waiting.length === 0 ? (
        <p className="mt-3 text-sm font-semibold text-foreground">
          Everybody active has been in. Nothing to chase here.
        </p>
      ) : (
        <>
          <h3 className="mt-4 text-sm font-bold text-foreground">
            Yet to sign in
          </h3>
          <div className="mt-2 overflow-x-auto rounded-xl border border-border">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-border bg-surface-muted text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Company</th>
                  <th className="px-3 py-2">BNI seat</th>
                  <th className="px-3 py-2">Email</th>
                  <th className="px-3 py-2">Welcome email sent</th>
                  <th className="px-3 py-2">Answered a reminder</th>
                  <th className="px-3 py-2">At a workshop</th>
                </tr>
              </thead>
              <tbody>
                {chapter.waiting.map((one) => (
                  <WaitingRow key={`${one.chapterId}:${one.email}`} member={one} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function WaitingRow({ member }: { member: MemberAccess }) {
  const invited = invitedWhen(member);
  const never = invited === "Never invited";

  return (
    <tr className="border-b border-border last:border-0">
      <td className="px-3 py-2 font-medium text-foreground">{member.name}</td>
      <td className="px-3 py-2">{member.company || "—"}</td>
      <td className="px-3 py-2">{member.bniSeat || "—"}</td>
      <td className="px-3 py-2">{member.email}</td>
      {/* Said in red because it is the chaser's mistake, not the member's. */}
      <td className={`px-3 py-2 ${never ? "font-semibold text-bni" : ""}`}>
        {invited}
      </td>
      <td className="px-3 py-2">
        {member.remindersAnswered > 0 ? (
          <span className="font-semibold text-foreground">
            Yes ({member.remindersAnswered})
          </span>
        ) : (
          "No"
        )}
      </td>
      <td className="px-3 py-2">{member.atWorkshop ? "Yes" : "No"}</td>
    </tr>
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
