import { useState } from "react";
import { Glass, Spinner } from "glisse";

interface AuthScreenProps {
  loading: boolean;
  onSignInGoogle: () => Promise<void>;
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.82-.07-1.64-.22-2.43H12v4.6h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.55-5.17 3.55-8.79Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.08.72-2.46 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29a7.21 7.21 0 0 1 0-4.58V6.62H1.28a12 12 0 0 0 0 10.76l4-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09C6.23 6.87 8.88 4.76 12 4.76Z"
      />
    </svg>
  );
}

export function AuthScreen({ loading, onSignInGoogle }: AuthScreenProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async () => {
    if (signingIn) return;
    setError(null);
    setSigningIn(true);
    try {
      await onSignInGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in with Google.");
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <main className="sona-auth-stage">
      <Glass variant="regular" className="sona-auth-card">
        <div className="sona-auth-orb" aria-hidden="true">
          <img src="/sona-logo.png" alt="Sona" className="sona-auth-logo" />
        </div>

        <h1 className="sona-auth-title">Welcome to Sona</h1>
        <p className="sona-auth-desc">
          Talk naturally with your own AI voice partner in real time. Sign in to keep your personas,
          conversations, and memory synced across devices.
        </p>

        {loading ? (
          <div className="sona-auth-loading">
            <Spinner size="md" />
          </div>
        ) : (
          <button
            type="button"
            className="sona-google-btn"
            disabled={signingIn}
            onClick={() => void handleClick()}
          >
            {signingIn ? <Spinner size="sm" /> : <GoogleMark />}
            <span>{signingIn ? "Signing in..." : "Continue with Google"}</span>
          </button>
        )}

        {error ? (
          <p className="sona-auth-error" role="alert">
            {error}
          </p>
        ) : null}
      </Glass>
    </main>
  );
}
