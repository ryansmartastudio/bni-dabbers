"use client";

import { SignInButton, UserButton, useAuth } from "@clerk/nextjs";

/**
 * Sign in, from the public website.
 *
 * The modal only works while Clerk's primary domain is this website's own.
 * Once it moves to the product domain, a modal here would be talking to a
 * Frontend API on a different root domain with no session to find -- so the
 * button becomes an ordinary link to where signing in actually happens.
 *
 * The destination is worked out on the server and passed in, because the
 * chapter slug it is built from is not a public environment variable and
 * would quietly fall back to a default in the browser.
 */
export function AuthButtons({ appSignInUrl }: { appSignInUrl?: string }) {
  const { isSignedIn } = useAuth();

  if (isSignedIn) {
    return (
      <div className="flex items-center gap-3">
        <UserButton />
      </div>
    );
  }

  const className =
    "rounded-md bg-bni px-4 py-2 text-sm font-medium text-white transition hover:bg-bni-dark";

  if (appSignInUrl) {
    return (
      <div className="flex items-center gap-3">
        <a href={appSignInUrl} className={className}>
          Sign in
        </a>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <SignInButton mode="modal">
        <button className={className}>Sign in</button>
      </SignInButton>
    </div>
  );
}
