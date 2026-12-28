import { ArrowRightIcon } from './Icons';
import { KiliLogo } from './KiliLogo';

interface LandingPageProps {
  daysLeft: number;
  dailyLimit: number;
  trialActive: boolean;
  onSignIn: () => void;
}

/**
 * zero.university-inspired light architectural landing page.
 * Shown to every logged-out visitor — sign in required to enter the workspace.
 */
export function LandingPage({ daysLeft, dailyLimit, trialActive, onSignIn }: LandingPageProps) {
  return (
    <div className="lp-shell">
      {/* Crisp black top strip */}
      <div className="zbar">
        <div className="zbar-items">
          <span className="zbar-dot is-live" />
          <span>
            {trialActive
              ? `FREE SARVAM AI · ${daysLeft} DAY${daysLeft === 1 ? '' : 'S'} LEFT · ${dailyLimit} CHECKS/DAY`
              : '100% BYOK · BRING YOUR OWN SARVAM & SIMLI KEY'}
          </span>
        </div>
        <span className="zbar-hint">UPSTASH REDIS · PRIVATE PER ACCOUNT</span>
      </div>

      {/* Architectural White Header */}
      <header className="lp-header">
        <div className="brand">
          <KiliLogo size={26} />
          <span className="brand-name">kili</span>
          <span className="brand-tag"><i />Business</span>
        </div>
        <div className="lp-nav-right">
          <a className="lp-nav-link" href="#how">How it works</a>
          <a className="lp-nav-link" href="#pricing">Pricing</a>
          <button type="button" className="lp-cta-sm" onClick={onSignIn}>
            Sign in →
          </button>
        </div>
      </header>

      <main className="lp-main">
        {/* Monumental Hero */}
        <section className="lp-hero">
          <div className="lp-hero-left">
            <span className="lp-eyebrow">
              <i />
              {trialActive ? `OPEN LAUNCH · FREE FOR ${daysLeft} MORE DAYS` : 'OPEN SOURCE · BYOK'}
            </span>
            <h1 className="lp-h1">
              Know where your business leaks money.<br />
              <span>Just ask.</span>
            </h1>
            <p className="lp-lead">
              A calm, zero-clutter AI Chief of Staff for Indian shops, D2C brands, and freelancers.
              Track real records, spot overdue cash and thin margins, draft WhatsApp &amp; GST invoices —
              spoken aloud in 11 Indian languages.
            </p>
            <div className="lp-actions">
              <button type="button" className="lp-cta-lg" onClick={onSignIn}>
                <span>Continue with Google or Email</span>
                <ArrowRightIcon />
              </button>
              <a className="lp-ghost-lg" href="#how">
                See what&apos;s inside
              </a>
            </div>
            <p className="lp-fine">
              {trialActive
                ? `No API key needed for the next ${daysLeft} days (${dailyLimit} AI checks/day free). After that, plug in your own key anytime.`
                : 'Sign in with Google or email, then add your own Sarvam API key to use unlimited.'}
            </p>
          </div>

          {/* Crisp architectural preview card (matches zero.university gallery feel) */}
          <div className="lp-preview" aria-label="Sample Pulse preview">
            <div className="lp-preview-top">
              <span className="section-label">SAMPLE BRIEF</span>
              <span className="biz-tag">₹2.33L FOUND</span>
            </div>
            <div className="lp-preview-kpis">
              <div><small>STATUS</small><strong className="txt-danger">ALERT</strong></div>
              <div><small>HEALTH</small><strong>38%</strong></div>
              <div><small>OVERDUE</small><strong className="txt-danger">₹2.33L</strong></div>
            </div>
            <div className="lp-preview-body">
              <div className="lp-preview-row">
                <span className="pulse-sev is-high">HIGH</span>
                <div>
                  <strong>Zenith Hospitality · 42 days late</strong>
                  <small>₹1,85,000 stuck past Net-15 terms</small>
                </div>
              </div>
              <div className="lp-preview-row">
                <span className="pulse-sev is-med">MED</span>
                <div>
                  <strong>Cold Brew Can margin dropped to 11%</strong>
                  <small>Well below your 28% policy floor</small>
                </div>
              </div>
              <div className="lp-preview-row">
                <span className="pulse-sev is-low">DONE</span>
                <div>
                  <strong>HTML Quotation &amp; WhatsApp reminder ready</strong>
                  <small>Exact 18% GST split verified deterministically</small>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Architectural Feature Grid (0px hairline borders like zero.university) */}
        <section id="how" className="lp-section">
          <div className="lp-sec-head">
            <span className="section-label">BUILT FOR REAL HUSTLE</span>
            <h2 className="lp-h2">Four sharp tools. Zero dashboard overload.</h2>
          </div>
          <div className="lp-grid-4">
            <article className="lp-cell">
              <span className="lp-num">01</span>
              <h3>Pulse Check</h3>
              <p>Ask &ldquo;How&apos;s my shop today?&rdquo; Deterministic math checks every row first, then ranks the exact issues costing you cash.</p>
            </article>
            <article className="lp-cell">
              <span className="lp-num">02</span>
              <h3>Private Records</h3>
              <p>Your own isolated cloud database on Upstash Redis. Add daily sales, upload CSVs, and mark invoices paid in one click.</p>
            </article>
            <article className="lp-cell">
              <span className="lp-num">03</span>
              <h3>Invoices &amp; Quotes</h3>
              <p>Compare vendor quotes with freight &amp; GST, draft overdue reminders, and export print-ready HTML/PDF quotations.</p>
            </article>
            <article className="lp-cell">
              <span className="lp-num">04</span>
              <h3>Voice in 11 Languages</h3>
              <p>Hear crisp briefings in English, Hindi, Malayalam, Tamil, Telugu, Kannada, and more — powered by Sarvam AI.</p>
            </article>
          </div>
        </section>

        {/* Transparent Launch & BYOK Pricing */}
        <section id="pricing" className="lp-section">
          <div className="lp-sec-head">
            <span className="section-label">SIMPLE &amp; HONEST</span>
            <h2 className="lp-h2">Free launch window, then 100% BYOK.</h2>
          </div>
          <div className="lp-grid-3">
            <article className="lp-cell is-featured">
              <span className="biz-tag">{trialActive ? `${daysLeft} DAYS LEFT` : 'ENDED'}</span>
              <h3>Sarvam AI (Hosted)</h3>
              <strong className="lp-price">₹0</strong>
              <p>Free capped access ({dailyLimit} AI checks/day per account) using our hosted Sarvam key during the 10-day launch. Switches to BYOK after {trialActive ? `${daysLeft} days` : 'the launch window'}.</p>
            </article>
            <article className="lp-cell">
              <span className="section-label">UNLIMITED</span>
              <h3>Sarvam AI (Your Key)</h3>
              <strong className="lp-price">BYOK</strong>
              <p>Paste your own Sarvam key anytime in Studio to unlock unlimited checks, zero caps, and direct billing with zero markup.</p>
            </article>
            <article className="lp-cell">
              <span className="section-label">VIDEO AVATAR</span>
              <h3>Simli Lip-Sync</h3>
              <strong className="lp-price">100% BYOK</strong>
              <p>Always bring your own Simli API key (50 free min/mo at app.simli.com). Completely optional — audio &amp; Aura mode work without it.</p>
            </article>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="lp-final">
          <div>
            <h2>Stop guessing your margins.</h2>
            <p>Sign in with Google or Email and get your first business brief in under 15 seconds.</p>
          </div>
          <button type="button" className="lp-cta-lg" onClick={onSignIn}>
            <span>Start Free →</span>
          </button>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="brand">
          <KiliLogo size={18} />
          <strong>kili</strong>
          <span>· Open-source BYOK friendly</span>
        </div>
        <a href="https://github.com/sriharideveloper/kili" target="_blank" rel="noreferrer">
          GitHub ↗
        </a>
      </footer>
    </div>
  );
}
