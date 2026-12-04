import { useMutation } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { authApi, type OAuthProvider } from "../../api/auth";
import { Button } from "../../components/Button";
import { useToast } from "../../context/toast";
import styles from "./auth.module.css";

/* "Continue with Google" / "Continue with Apple". Each is off until its
 * provider is switched on in Supabase (WAITINGONLEDGER 4.0): VITE_GOOGLE_SIGNIN
 * and VITE_APPLE_SIGNIN set to "true" turn them on for a build, so a build
 * without the provider never shows a button that errors. */
export const GOOGLE_SIGNIN_ENABLED = import.meta.env.VITE_GOOGLE_SIGNIN === "true";
export const APPLE_SIGNIN_ENABLED = import.meta.env.VITE_APPLE_SIGNIN === "true";

/* Each provider's mark, at the size its button asks for. Drawn inline rather
 * than as an asset or an <img>: no extra request, and the SVG inherits nothing
 * it should not — Google's is fixed-colour by brand rule, Apple's is
 * currentColor so it follows the button's text colour in light and dark. */
const PROVIDER_MARKS: Record<OAuthProvider, ReactElement> = {
  google: (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  ),
  apple: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M17.05 12.54c-.03-2.62 2.14-3.88 2.24-3.94-1.22-1.78-3.11-2.02-3.78-2.05-1.61-.16-3.14.95-3.96.95-.82 0-2.08-.93-3.42-.9-1.76.03-3.38 1.02-4.28 2.59-1.83 3.17-.47 7.86 1.31 10.43.87 1.26 1.9 2.67 3.26 2.62 1.31-.05 1.8-.84 3.38-.84 1.58 0 2.02.84 3.4.81 1.4-.02 2.29-1.28 3.15-2.55.99-1.45 1.4-2.86 1.42-2.93-.03-.01-2.72-1.04-2.75-4.15zM14.63 4.86c.72-.87 1.2-2.08 1.07-3.29-1.04.04-2.29.69-3.03 1.56-.66.77-1.24 2-1.09 3.18 1.16.09 2.34-.59 3.05-1.45z" />
    </svg>
  ),
};

const PROVIDERS: { id: OAuthProvider; name: string; enabled: boolean }[] = [
  { id: "google", name: "Google", enabled: GOOGLE_SIGNIN_ENABLED },
  { id: "apple", name: "Apple", enabled: APPLE_SIGNIN_ENABLED },
];

export function OAuthSignInButtons({ verb }: { verb: "Continue" | "Sign up" }) {
  const { showToast } = useToast();
  const signIn = useMutation({
    mutationFn: (provider: OAuthProvider) => authApi.loginWithOAuth(provider),
    onError: (error) => showToast((error as Error).message, { error: true }),
  });

  const providers = PROVIDERS.filter((p) => p.enabled);
  if (providers.length === 0) return null;

  return (
    <div className={styles.oauthBlock}>
      {providers.map((p) => (
        <Button
          key={p.id}
          type="button"
          className={styles.submit}
          disabled={signIn.isPending}
          onClick={() => signIn.mutate(p.id)}
        >
          <span className={styles.oauthMark}>{PROVIDER_MARKS[p.id]}</span>
          {signIn.isPending && signIn.variables === p.id
            ? `Opening ${p.name}…`
            : `${verb} with ${p.name}`}
        </Button>
      ))}
      <p className={styles.orDivider} aria-hidden="true">
        or with email
      </p>
    </div>
  );
}
