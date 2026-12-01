import type { Metadata } from "next";
import { ChapterTeamsProvider } from "@/components/workshop/teams-context";
import { WorkshopFooter } from "@/components/workshop/workshop-footer";
import { getRequestChapterId } from "@/lib/chapter-request";
import { chapterUsesPowerTeams } from "@/lib/workshop/power-teams";
import { getChapterTeams } from "@/lib/workshop/seats";

/**
 * Belt and braces on indexing: the proxy sets `X-Robots-Tag` on every workshop
 * response and serves a `Disallow: /` robots.txt on the subdomain; this adds
 * the meta tag so the page is self-describing wherever it is reached from.
 */
export const metadata: Metadata = {
  title: {
    default: "Visitor workshop",
    template: "%s · BNI Dabbers growth workshop",
  },
  description: "An interactive session for members of BNI Dabbers.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
  alternates: { canonical: null },
  openGraph: undefined,
  twitter: undefined,
};

export default async function WorkshopLayout({
  children,
}: LayoutProps<"/workshop">) {
  // Fetched once for the whole night rather than per component. Seats do not
  // change mid-session, and every screen below needs them.
  const chapterId = await getRequestChapterId();
  const [teams, powerTeams] = await Promise.all([
    getChapterTeams(chapterId),
    chapterUsesPowerTeams(chapterId),
  ]);

  return (
    <div id="workshop-root" className="relative flex min-h-dvh flex-col bg-surface">
      <ChapterTeamsProvider teams={teams} powerTeams={powerTeams}>
        <div className="flex-1">{children}</div>
      </ChapterTeamsProvider>
      <WorkshopFooter />
    </div>
  );
}
