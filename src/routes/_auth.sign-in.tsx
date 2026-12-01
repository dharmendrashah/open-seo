import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Button } from "@/client/components/ui/button";
import {
  AuthPageCard,
  AuthMethodChooser,
  TermsAgreementNotice,
  authInputClassName,
  authSubmitClassName,
  authRedirectSearchSchema,
  useAuthPageState,
} from "@/client/features/auth/AuthPage";
import { AuthentikSignIn } from "@/client/features/auth/AuthentikSignIn";
import { useSocialAuth } from "@/client/features/auth/useSocialAuth";
import { getFormError } from "@/client/lib/forms";
import { captureClientEvent } from "@/client/lib/posthog";
import { authClient } from "@/lib/auth-client";
import { isAuthentikClientAuthMode } from "@/lib/auth-mode";
import {
  getSignInSearch,
  getVerifyEmailSearch,
  toAuthCallbackURL,
} from "@/lib/auth-redirect";
import { asksForChatGptSignIn } from "@/shared/chatgpt-sign-in";
import { z } from "zod";
import { pageHead } from "@/client/lib/pageHead";

const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

const CHATGPT_AUTO_STARTED_KEY = "chatgpt-sign-in-auto-started";

export const Route = createFileRoute("/_auth/sign-in")({
  head: () => pageHead("Sign in"),
  validateSearch: authRedirectSearchSchema,
  component: SignInPage,
});

function SignInPage() {
  const { redirect } = Route.useSearch();
  return isAuthentikClientAuthMode() ? (
    <AuthentikSignIn redirect={redirect} />
  ) : (
    <EmailSignInPage />
  );
}

function EmailSignInPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { redirectTo, oauthQuery, isHostedMode, chatGptEnabled } =
    useAuthPageState(search.redirect);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const emailFormVisible = showEmailForm;
  const google = useSocialAuth("google", { redirectTo });
  const chatGpt = useSocialAuth("chatgpt", { redirectTo });
  // Someone who chose "Continue with ChatGPT" in ChatGPT's connect window has
  // already picked how to sign in, so start it without another click. Once
  // per connection: coming back here (the browser's back button) shows the
  // buttons, so nobody is trapped bouncing to ChatGPT.
  useEffect(() => {
    if (!chatGptEnabled || !asksForChatGptSignIn(redirectTo)) return;
    try {
      if (sessionStorage.getItem(CHATGPT_AUTO_STARTED_KEY) === redirectTo) {
        return;
      }
      sessionStorage.setItem(CHATGPT_AUTO_STARTED_KEY, redirectTo);
    } catch {
      // Without sessionStorage nothing stops the bounce, so leave the click.
      return;
    }
    void chatGpt.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start is a new function each render
  }, [chatGptEnabled, redirectTo]);
  const form = useAppForm({
    defaultValues: {
      email: "",
      password: "",
    },
    validators: {
      onSubmit: signInSchema,
    },
    onSubmit: async ({ formApi, value }) => {
      try {
        const email = value.email.trim();
        captureClientEvent("auth:sign_in_submit", {
          redirect_to: redirectTo,
        });

        const result = await authClient.signIn.email({
          email,
          password: value.password,
          callbackURL: toAuthCallbackURL(redirectTo),
          ...(oauthQuery ? { oauth_query: oauthQuery } : {}),
        });

        if (!result.error) {
          captureClientEvent("auth:sign_in_success", {
            redirect_to: redirectTo,
          });
          return;
        }

        if (result.error.status === 403) {
          captureClientEvent("auth:sign_in_block_unverified", {
            redirect_to: redirectTo,
          });
          // Email not verified yet: send them to the verification page (which
          // shows "check your inbox" + resend) instead of leaving them on a
          // sign-in form that will keep rejecting them.
          void navigate({
            to: "/verify-email",
            search: getVerifyEmailSearch(email, redirectTo),
          });
          return;
        }

        formApi.setErrorMap({
          onSubmit: {
            form: result.error.message || "We couldn't sign you in.",
            fields: {},
          },
        });
      } catch {
        formApi.setErrorMap({
          onSubmit: {
            form: "Unable to sign in right now. Please try again.",
            fields: {},
          },
        });
      }
    },
  });

  return (
    <AuthPageCard
      title="Sign in"
      footer={
        isHostedMode ? (
          <div
            className={
              showEmailForm
                ? "flex w-full justify-between text-sm text-foreground/50"
                : "w-full text-sm text-foreground/50"
            }
          >
            {showEmailForm ? (
              <Link
                to="/forgot-password"
                search={getSignInSearch(redirectTo)}
                className="text-foreground underline underline-offset-2 hover:text-foreground/80 transition-colors"
              >
                Forgot password?
              </Link>
            ) : null}
            <Link
              to="/sign-up"
              search={getSignInSearch(redirectTo)}
              className="text-foreground underline underline-offset-2 hover:text-foreground/80 transition-colors"
            >
              Create account
            </Link>
          </div>
        ) : null
      }
    >
      {!emailFormVisible ? (
        <>
          <AuthMethodChooser
            googleLabel="Continue with Google"
            disabled={!isHostedMode}
            google={google}
            chatGpt={chatGptEnabled ? chatGpt : undefined}
            onContinueWithEmail={() => {
              setShowEmailForm(true);
              google.clearError();
              chatGpt.clearError();
            }}
          />
          {isHostedMode ? (
            <TermsAgreementNotice
              action={
                chatGptEnabled
                  ? "By continuing with Google or ChatGPT"
                  : "By continuing with Google"
              }
            />
          ) : null}
          {(google.error ?? chatGpt.error) ? (
            <p className="text-sm text-destructive">
              {google.error ?? chatGpt.error}
            </p>
          ) : null}
        </>
      ) : (
        <form.AppForm>
          <form.Form className="space-y-4">
            <form.AppField name="email">
              {(field) => (
                <field.TextField
                  label="Email address"
                  hideLabel
                  className={authInputClassName}
                  type="email"
                  placeholder="Email address..."
                  autoComplete="email"
                  required
                />
              )}
            </form.AppField>
            <form.AppField name="password">
              {(field) => (
                <field.TextField
                  label="Password"
                  hideLabel
                  className={authInputClassName}
                  type="password"
                  placeholder="Password..."
                  autoComplete="current-password"
                  required
                />
              )}
            </form.AppField>

            <form.Subscribe
              selector={(state) => ({
                submitError: state.errorMap.onSubmit,
                isSubmitting: state.isSubmitting,
              })}
            >
              {({ submitError, isSubmitting }) => {
                const errorMessage = getFormError(submitError);
                return (
                  <>
                    {errorMessage ? (
                      <p className="text-sm text-destructive">{errorMessage}</p>
                    ) : null}
                    <Button
                      type="submit"
                      variant="secondary"
                      className={authSubmitClassName}
                      pending={isSubmitting}
                    >
                      {isSubmitting ? "Signing in..." : "Sign in"}
                    </Button>
                  </>
                );
              }}
            </form.Subscribe>
          </form.Form>
        </form.AppForm>
      )}
    </AuthPageCard>
  );
}
