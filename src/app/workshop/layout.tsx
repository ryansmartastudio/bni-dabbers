import type { Metadata } from "next";
import { ChapterTeamsProvider } from "@/components/workshop/teams-context";
import { WorkshopFooter } from "@/components/workshop/workshop-footer";
import { getRequestChapterId } from "@/lib/chapter-request";
import { getChapterBranding } from "@/lib/settings";
import { getBoardOptions } from "@/lib/workshop/board-options";
import { getChapterTeams } from "@/lib/workshop/seats";

/**
 * Belt and braces on indexing: the proxy sets `X-Robots-Tag` on every workshop
 * response and serves a `Disallow: /` robots.txt on the subdomain; this adds
 * the meta tag so the page is self-describing wherever it is reached from.
 */
const base: Metadata = {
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

export async function generateMetadata(): Promise<Metadata> {
  // Read per request: the title named one chapter, on every chapter's tab.
  let name = "";
  try {
    name = (await getChapterBranding(await getRequestChapterId())).chapterName;
  } catch {
    name = "";
  }
  return {
    ...base,
    title: {
      default: "Visitor workshop",
      template: name ? `%s · ${name} growth workshop` : "%s · Growth workshop",
    },
    description: name
      ? `An interactive session for members of ${name}.`
      : "An interactive session for chapter members.",
  };
}

export default async function WorkshopLayout({
  children,
}: LayoutProps<"/workshop">) {
  // Fetched once for the whole night rather than per component. Seats do not
  // change mid-session, and every screen below needs them.
  const chapterId = await getRequestChapterId();
  const [teams, options, branding] = await Promise.all([
    getChapterTeams(chapterId),
    getBoardOptions(chapterId),
    getChapterBranding(chapterId),
  ]);

  return (
    <div id="workshop-root" className="relative flex min-h-dvh flex-col bg-surface">
      <ChapterTeamsProvider
        teams={teams}
        powerTeams={options.powerTeams}
        seatCategories={options.seatCategories}
        leaderboard={options.leaderboard}
        categoryRound={options.categoryRound}
        chapterName={branding.chapterName}
      >
        <div className="flex-1">{children}</div>
        {/* Inside the provider, not after it. The footer reads the chapter's
            name from context, and outside it the hook returned the default --
            so every chapter's footer said "Growth workshop" while the header
            two inches above it said the chapter's name. */}
        <WorkshopFooter />
      </ChapterTeamsProvider>
    </div>
  );
}
