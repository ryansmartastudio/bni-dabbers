import type { Metadata } from "next";
import { SignIn } from "@clerk/nextjs";
import { CrmAuthFrame, crmAuthTitle } from "@/components/crm/crm-auth-frame";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { absolute: await crmAuthTitle("Sign in") },
    // The root layout's description and preview card describe the marketing
    // site, which is one chapter's. Nothing here is meant to be shared as a
    // link, and a member pasting this to a colleague should not hand them
    // another chapter's preview card.
    description: null,
    openGraph: undefined,
    twitter: undefined,
    robots: { index: false, follow: false },
  };
}

export default function SignInPage() {
  return (
    <CrmAuthFrame>
      <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" />
    </CrmAuthFrame>
  );
}
