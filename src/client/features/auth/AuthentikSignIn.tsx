import { useEffect, useRef, useState } from "react";
import { Button } from "@/client/components/ui/button";
import {
  AuthPageCard,
  authSubmitClassName,
  useAuthPageState,
} from "@/client/features/auth/AuthPage";
import { authClient } from "@/lib/auth-client";
import { toAuthCallbackURL } from "@/lib/auth-redirect";
import { AUTHENTIK_PROVIDER_ID } from "@/shared/authentik";

const AUTO_STARTED_KEY = "authentik-sign-in-auto-started";
const FAILED_MESSAGE = "Sign-in with Authentik is not available right now.";

/**
 * Sign-in for AUTH_MODE=authentik: a full-page redirect to Authentik. Starts
 * on its own, once per destination, so people are not asked to click a button
 * that is the only thing on the page. Coming back here (the browser's back
 * button) shows the button instead of bouncing them again.
 */
export function AuthentikSignIn({
  redirect,
}: {
  redirect: string | undefined;
}) {
  const { redirectTo } = useAuthPageState(redirect);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoStarted = useRef(false);

  async function start() {
    setError(null);
    setIsStarting(true);
    try {
      const result = await authClient.signIn.oauth2({
        providerId: AUTHENTIK_PROVIDER_ID,
        callbackURL: toAuthCallbackURL(redirectTo),
      });
      if (!result.error) return;
      setError(result.error.message || FAILED_MESSAGE);
    } catch {
      setError(FAILED_MESSAGE);
    }
    setIsStarting(false);
  }

  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    try {
      if (sessionStorage.getItem(AUTO_STARTED_KEY) === redirectTo) return;
      sessionStorage.setItem(AUTO_STARTED_KEY, redirectTo);
    } catch {
      // Without sessionStorage nothing stops the bounce, so leave the click.
      return;
    }
    void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start is a new function each render
  }, [redirectTo]);

  return (
    <AuthPageCard
      title="Sign in"
      helperText="OpenSEO uses your organization's Authentik account."
    >
      <div className="space-y-3">
        <Button
          type="button"
          variant="secondary"
          className={authSubmitClassName}
          pending={isStarting}
          onClick={() => void start()}
        >
          {isStarting ? "Opening Authentik..." : "Continue with Authentik"}
        </Button>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </div>
    </AuthPageCard>
  );
}
