import { NewChapterForm } from "@/components/platform/new-chapter-form";
import { TEAMS } from "@/lib/workshop/config";

export const dynamic = "force-dynamic";

export const metadata = { title: "Add a chapter" };

/**
 * The template the form starts from.
 *
 * Deliberately the constant rather than another chapter's seats: a new
 * chapter should begin from a neutral starting point it is expected to edit,
 * not inherit one specific chapter's categories by accident.
 */
export default function NewChapterPage() {
  return <NewChapterForm template={TEAMS} />;
}
