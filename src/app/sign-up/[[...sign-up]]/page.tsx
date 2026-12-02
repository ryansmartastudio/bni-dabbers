import type { Metadata } from "next";
import { SignUp } from "@clerk/nextjs";
import { CrmAuthFrame, crmAuthTitle } from "@/components/crm/crm-auth-frame";
import { memberSignUpAppearance } from "@/lib/clerk-appearance";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  // On a CRM host this named the chapter whose marketing site this
  // deployment serves, on every other chapter's sign-up page.
  return {
    title: { absolute: await crmAuthTitle("Create your account") },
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

export default function SignUpPage() {
  return (
    <CrmAuthFrame>
      <SignUp
        routing="path"
        path="/sign-up"
        signInUrl="/sign-in"
        fallbackRedirectUrl="/my-profile"
        appearance={memberSignUpAppearance}
      />
    </CrmAuthFrame>
  );
}
