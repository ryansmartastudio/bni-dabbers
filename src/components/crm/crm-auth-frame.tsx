import Image from "next/image";
import { getRequestArea, getRequestChapter } from "@/lib/chapter-request";
import { getChapterBranding } from "@/lib/settings";

/**
 * What sign-in and sign-up sit inside when they are reached on a CRM host.
 *
 * Those two pages live outside both app shells, because Clerk routes them and
 * they have to work for somebody who is not signed in yet. On the marketing
 * host that is fine: they are part of that site and wearing its header and
 * footer is correct.
 *
 * On a chapter's CRM host it was badly wrong. The welcome email's "Set up
 * your sign-in" button sends a member to /sign-up on their own chapter's
 * address -- and that page rendered the marketing site's chrome, which is
 * one particular chapter's. So ten Saltline members were about to be sent to
 * a page headed BNI Dabbers, footed with Dabbers' venue, address and meeting
 * time, to create an account for Saltline's pipeline. The link was right by
 * then; the page it landed on still said somebody else's name three times.
 *
 * So on a CRM host the marketing chrome is suppressed -- `#crm-auth`, the
 * same mechanism and for the same reason as the CRM's own `#crm-root` -- and
 * the chapter says who it is instead. Falling back to no name at all rather
 * than to a default one: saying nothing is a worse page, and naming the
 * wrong chapter is the bug.
 */
export async function CrmAuthFrame({
  children,
}: {
  children: React.ReactNode;
}) {
  const area = await getRequestArea();
  if (area !== "crm") {
    // The marketing site's own sign-in. Unchanged, chrome and all.
    return (
      <div className="flex min-h-[70vh] items-center justify-center px-4 py-12">
        {children}
      </div>
    );
  }

  let name = "";
  let logo: string | null = null;
  try {
    const chapter = await getRequestChapter();
    if (chapter) {
      const branding = await getChapterBranding(chapter.id);
      name = branding.chapterName;
      logo = branding.chapterLogoUrl;
    }
  } catch {
    name = "";
  }

  return (
    <div
      id="crm-auth"
      className="flex min-h-dvh flex-col items-center justify-center bg-surface px-4 py-12"
    >
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        {logo ? (
          <Image
            src={logo}
            alt={name}
            width={1350}
            height={480}
            className="h-9 w-auto"
            priority
            unoptimized
          />
        ) : name ? (
          <p className="text-lg font-bold text-foreground">{name}</p>
        ) : null}
        <p className="text-sm text-muted">
          {name ? `${name} visitor pipeline` : "Visitor pipeline"}
        </p>
      </div>
      {children}
    </div>
  );
}

/** The tab title for those pages, which also named the wrong chapter. */
export async function crmAuthTitle(fallback: string): Promise<string> {
  if ((await getRequestArea()) !== "crm") return fallback;
  try {
    const chapter = await getRequestChapter();
    if (!chapter) return fallback;
    const { chapterName } = await getChapterBranding(chapter.id);
    return chapterName ? `${fallback} · ${chapterName}` : fallback;
  } catch {
    return fallback;
  }
}
