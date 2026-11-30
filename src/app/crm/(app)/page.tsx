import { PipelineBoard } from "@/components/crm/pipeline-board";
import { listPipeline } from "@/lib/crm/visitors";
import { getChapterTeams } from "@/lib/workshop/seats";
import { requireChapterMember } from "@/lib/member-access";

export const dynamic = "force-dynamic";

const SCOPES = ["all", "mine", "unclaimed"] as const;
type Scope = (typeof SCOPES)[number];

function readScope(value: string | string[] | undefined): Scope {
  return SCOPES.includes(value as Scope) ? (value as Scope) : "all";
}

export default async function CrmPage({ searchParams }: PageProps<"/crm">) {
  // The chapter comes from the member, so the query below cannot be widened
  // by anything in the URL.
  const { member } = await requireChapterMember();
  const { scope, view } = await searchParams;
  // The chapter's own seat names, not the constant. The map files a trade by
  // its seat, so matching another chapter's visitors against this chapter's
  // twenty categories would put most of their pipeline under "Other trades".
  const [visitors, teams] = await Promise.all([
    listPipeline(member.chapterId),
    getChapterTeams(member.chapterId),
  ]);

  return (
    <PipelineBoard
      visitors={visitors}
      teams={teams}
      meId={member.id}
      meName={`${member.firstName} ${member.lastName}`.trim()}
      scope={readScope(scope)}
      // The map is the default: it answers "which seats are still empty"
      // at a glance, which is the question the pipeline exists for. The board
      // is a click away and stays in the URL once chosen.
      view={view === "board" ? "board" : "map"}
    />
  );
}
