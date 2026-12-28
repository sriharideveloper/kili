import { useEffect, useRef, useState } from 'react';
import {
  logoutAuth,
  signInGoogle,
  startEmailAuth,
  verifyEmailAuth,
  type AuthMe,
} from '../services/dbClient';
import { CloseIcon } from './Icons';
import { InfoTip } from './InfoTip';
import { KiliLogo } from './KiliLogo';

interface LoginModalProps {
  auth: AuthMe;
  onClose: () => void;
  onSignedIn: () => Promise<void>;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: { client_id: string; callback: (r: { credential: string }) => void }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export function LoginModal({ auth, onClose, onSignedIn }: LoginModalProps) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!auth.googleClientId || !googleBtnRef.current) return;
    const loadGis = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: auth.googleClientId!,
        callback: async (resp) => {
          setBusy(true);
          setErr(null);
          const out = await signInGoogle(resp.credential);
          setBusy(false);
          if (out.ok) {
            await onSignedIn();
            onClose();
          } else {
            setErr(out.error || 'Google sign-in failed.');
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 320,
        text: 'continue_with',
      });
    };

    if (window.google?.accounts?.id) {
      loadGis();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = loadGis;
    document.head.appendChild(script);
  }, [auth.googleClientId, onClose, onSignedIn]);

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || busy) return;
    setBusy(true);
    setErr(null);
    const out = await startEmailAuth(email.trim());
    setBusy(false);
    if (!out.ok) {
      setErr(out.error || 'Could not send code.');
      return;
    }
    if (out.demoCode) {
      setDemoCode(out.demoCode);
      setCode(out.demoCode);
    }
    setStep('code');
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setErr(null);
    const out = await verifyEmailAuth(email.trim(), code.trim(), name.trim());
    setBusy(false);
    if (!out.ok) {
      setErr(out.error || 'Invalid code.');
      return;
    }
    await onSignedIn();
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel login-modal" role="dialog" aria-modal="true" aria-label="Sign in" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="simple-title-row">
            <KiliLogo size={22} />
            <h2>{auth.authenticated ? 'Your Account' : 'Sign in to kili'}</h2>
            <InfoTip
              title="Private Per-Business Data"
              lines={[
                'Each signed-in email gets its own isolated records, scans, and WhatsApp history.',
                'Session uses signed HttpOnly cookies (30 days).',
                auth.googleClientId
                  ? 'Google One-Tap is active.'
                  : 'Add GOOGLE_CLIENT_ID in Vercel env to enable live Google One-Tap.',
                auth.emailProviderConfigured
                  ? 'Email codes delivered via Resend.'
                  : 'No email key set yet — instant one-tap code shown right here so anyone can test immediately.',
              ]}
              align="left"
            />
          </div>
          <button type="button" className="nav-icon" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </div>

        {auth.authenticated && auth.user ? (
          <div className="login-signed">
            <div className="login-avatar">{(auth.user.name || auth.user.email).slice(0, 1).toUpperCase()}</div>
            <div>
              <strong>{auth.user.name}</strong>
              <p className="simple-sub">{auth.user.email} · {auth.user.provider}</p>
            </div>
            <button
              type="button"
              className="btn-secondary"
              style={{ marginLeft: 'auto' }}
              onClick={async () => {
                await logoutAuth();
                await onSignedIn();
                onClose();
              }}
            >
              Sign out
            </button>
          </div>
        ) : (
          <div className="login-body">
            {auth.googleClientId ? (
              <div className="login-google-slot" ref={googleBtnRef} />
            ) : (
              <div className="login-google-hint">
                <span>Google One-Tap ready</span>
                <small>Set <code>GOOGLE_CLIENT_ID</code> in env to activate live button.</small>
              </div>
            )}

            <div className="login-divider"><span>OR EMAIL ONE-TAP</span></div>

            {step === 'email' ? (
              <form className="login-form" onSubmit={(e) => void handleSendCode(e)}>
                <input
                  type="text"
                  className="field-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name (optional)"
                />
                <input
                  type="email"
                  className="field-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@yourshop.com"
                  required
                />
                <button type="submit" className="btn-primary-sm login-submit" disabled={busy}>
                  {busy ? 'Sending…' : 'Continue with Email →'}
                </button>
              </form>
            ) : (
              <form className="login-form" onSubmit={(e) => void handleVerify(e)}>
                {demoCode && (
                  <div className="simple-toast">
                    One-tap code: <strong>{demoCode}</strong> (auto-filled)
                  </div>
                )}
                <input
                  type="text"
                  className="field-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="6-digit code"
                  maxLength={6}
                  required
                />
                <div className="login-btns-row">
                  <button type="button" className="btn-secondary" onClick={() => setStep('email')}>Back</button>
                  <button type="submit" className="btn-primary-sm login-submit" disabled={busy}>
                    {busy ? 'Verifying…' : 'Verify & Sign In'}
                  </button>
                </div>
              </form>
            )}

            {err && <p className="micro-error">{err}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
