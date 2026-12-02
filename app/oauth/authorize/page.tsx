import { Suspense } from "react";
import { OAuthConsent } from "@/components/auth/oauth-consent";

export default function OAuthAuthorizePage() {
  return (
    <Suspense fallback={<main data-ios-auth-flow="oauth-authorize" data-ios-auth-state="loading" className="flex min-h-screen items-center justify-center text-sm text-muted-foreground"><p role="status">Loading authorization request...</p></main>}>
      <OAuthConsent />
    </Suspense>
  );
}
