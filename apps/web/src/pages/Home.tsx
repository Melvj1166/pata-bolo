import { useRef, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Lang } from "@pata/core";
import { useStore } from "../store";
import { CALLER_LINE, LANG_NAME } from "../labels";
import { getRecognitionCtor } from "../voice/useBrowserSpeech";
import { ModeBadge } from "../components/Layout";
import PatientVisual, { MicGlyph } from "../components/PatientVisual";

/** Language names in their own script for the Home page. */
const NATIVE: Record<Lang, string> = { hi: "हिन्दी", ta: "தமிழ்", ml: "മലയാളം", en: "English" };
const VOICE_LANGS: Lang[] = ["hi", "ta", "ml"];

const STEPS: { title: string; body: string; icon: ReactNode }[] = [
  {
    title: "Listen",
    body: "Each caller turn is transcribed live, in Hindi, Tamil or Malayalam, as the call-taker speaks it.",
    icon: (
      <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
    ),
  },
  {
    title: "Locate",
    body: "Landmarks become candidates on the map, with the one question that removes the doubt.",
    icon: (
      <>
        <path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" />
        <circle cx="12" cy="10" r="2.2" />
      </>
    ),
  },
  {
    title: "Confirm",
    body: "The call-taker reads the spot back and confirms the pin. Nothing is dispatched without them.",
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12.5l2.7 2.7L16 9.8" />
      </>
    ),
  },
];

export default function Home() {
  const scenarios = useStore((s) => s.scenarios);
  const resetCall = useStore((s) => s.resetCall);
  const navigate = useNavigate();
  const voiceOk = getRecognitionCtor() !== null;
  const pickerHeading = useRef<HTMLHeadingElement>(null);

  const goToPicker = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pickerHeading.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    pickerHeading.current?.focus({ preventScroll: true });
  };

  return (
    <div className="home-glow">
      <div className="mx-auto max-w-[1200px] px-6 md:px-10">
        {/* ---------- Hero ---------- */}
        <section className="grid items-center gap-12 pb-16 pt-12 lg:grid-cols-[1.15fr_1fr] lg:gap-14 lg:pb-16 lg:pt-16">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">
              Voice AI for 108 / 112 call-takers
            </p>
            <h1 className="mt-5 text-[36px] font-bold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[44px] xl:text-[50px]">
              <span className="block text-ink/75">
                GPS tells the ambulance where the <span className="text-alert">caller</span> is.
              </span>
              <span className="mt-1 block">
                Pata Bolo tells it where the <span className="text-accent">patient</span> is.
              </span>
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-muted lg:text-xl">
              Indian emergency callers are often not with the patient. Pata Bolo turns spoken landmarks into a
              confirmed pin.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-4">
              <button
                type="button"
                onClick={goToPicker}
                className="inline-flex items-center gap-2.5 rounded-xl bg-accent px-6 py-3.5 text-base font-semibold text-white shadow-lg shadow-accent/20 transition-[background-color,transform] duration-300 hover:-translate-y-px hover:bg-[#4d8ff7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
              >
                <MicGlyph className="h-[18px] w-[18px]" />
                Take a practice call
              </button>
              <Link
                to="/memory"
                className="group inline-flex items-center gap-1.5 rounded-md text-base font-semibold text-ink/85 transition-colors duration-300 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
              >
                See Landmark Memory
                <span aria-hidden="true" className="transition-transform duration-300 group-hover:translate-x-0.5">
                  →
                </span>
              </Link>
            </div>

            {/* Voice-first */}
            <div className="mt-10 border-t border-line/70 pt-6">
              <p className="flex items-center gap-2.5 text-base font-semibold text-ink">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-line text-accent">
                  <MicGlyph className="h-3.5 w-3.5" />
                </span>
                Speak the address. Pata Bolo listens.
              </p>
              <ul className="mt-4 flex flex-wrap gap-2" aria-label="Supported languages">
                {VOICE_LANGS.map((l) => (
                  <li
                    key={l}
                    lang={l}
                    className="flex items-baseline gap-2 rounded-full border border-line/80 bg-panel/70 px-3.5 py-1.5"
                  >
                    <span className="text-[15px] text-ink">{NATIVE[l]}</span>
                    <span className="text-xs text-muted" lang="en">
                      {LANG_NAME[l]}
                    </span>
                  </li>
                ))}
              </ul>
              <p data-testid="voice-note" className="mt-4 flex items-start gap-2 text-sm text-muted">
                <span className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${voiceOk ? "bg-ok" : "bg-amber"}`} />
                {voiceOk
                  ? "Runs in Chrome with live speech recognition. Press P on the console for the caller's script."
                  : "Live speech needs Chrome or Edge. Here you can type, or play scripted lines with N."}
              </p>
            </div>
          </div>

          <PatientVisual />
        </section>

        {/* ---------- How it works ---------- */}
        <section aria-labelledby="how-heading" className="border-t border-line/60 py-14 lg:py-16">
          <h2 id="how-heading" className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">
            How it works
          </h2>
          <ol className="mt-8 grid gap-10 md:grid-cols-3 md:gap-8">
            {STEPS.map((step, i) => (
              <li key={step.title} className="relative">
                <div className="flex items-center gap-4">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-panel text-accent">
                    <svg
                      viewBox="0 0 24 24"
                      className="h-5 w-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      {step.icon}
                    </svg>
                  </span>
                  <span className="font-mono text-sm text-muted">0{i + 1}</span>
                  {i < STEPS.length - 1 && <span aria-hidden="true" className="hidden h-px flex-1 bg-line md:block" />}
                </div>
                <h3 className="mt-5 text-xl font-semibold text-ink">{step.title}</h3>
                <p className="mt-2 max-w-[22rem] leading-relaxed text-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ---------- Scenario picker ---------- */}
        <section id="practice" aria-labelledby="practice-heading" className="scroll-mt-6 border-t border-line/60 pb-14 pt-14 lg:pb-16 lg:pt-16">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2
                id="practice-heading"
                ref={pickerHeading}
                tabIndex={-1}
                className="text-[28px] font-bold tracking-[-0.01em] text-ink outline-none"
              >
                Take a practice call
              </h2>
              <p className="mt-2 text-muted">Three incoming calls. You are the call-taker.</p>
            </div>
            <ModeBadge testId={null} />
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {scenarios.map((s) => (
              <article
                key={s.id}
                data-testid={`scenario-card-${s.id}`}
                className="group relative flex flex-col rounded-2xl border border-line/80 bg-panel p-6 transition-[border-color,transform,box-shadow] duration-300 has-[:focus-visible]:border-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/60 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-xl hover:shadow-black/30"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-sm tabular-nums text-muted">{CALLER_LINE[s.id]}</span>
                  <span lang={s.lang} className="rounded-full bg-accent/10 px-3 py-1 text-sm text-accent">
                    {NATIVE[s.lang]}
                  </span>
                </div>
                <h3 className="mt-5 text-xl font-semibold leading-snug text-ink">{s.title}</h3>
                <p className="mt-2 flex-1 leading-relaxed text-muted">{s.callerStory}</p>
                <p
                  className={`mt-5 flex items-center gap-2 border-t border-line/70 pt-4 text-sm ${
                    s.callerGps ? "text-alert" : "text-amber"
                  }`}
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${s.callerGps ? "bg-alert" : "bg-amber"}`} />
                  {s.callerGps ? `Caller GPS: ${s.callerGpsLabel}` : s.callerGpsLabel}
                </p>
                <button
                  type="button"
                  data-testid={`start-call-${s.id}`}
                  onClick={() => {
                    resetCall(s.id);
                    navigate(`/console/${s.id}`);
                  }}
                  className="mt-5 flex items-center justify-center gap-2 rounded-xl bg-accent/90 px-4 py-3 font-semibold text-white transition-colors duration-300 after:absolute after:inset-0 after:rounded-2xl after:content-[''] hover:bg-accent focus-visible:outline-none group-hover:bg-accent"
                >
                  Start a practice call
                  <span aria-hidden="true">→</span>
                </button>
              </article>
            ))}
          </div>

          <button
            type="button"
            data-testid="live-mode-card"
            onClick={() => {
              useStore.getState().setLiveScenario(null);
              navigate("/live");
            }}
            className="mt-6 flex w-full flex-col items-start rounded-2xl border border-ok/50 bg-panel p-6 text-left transition-colors duration-300 hover:border-ok hover:bg-ok/[0.06]"
          >
            <span className="text-xl font-semibold text-ok">Any place in India (live) →</span>
            <span className="mt-2 text-lg text-ink">Just say where the patient is.</span>
            <span className="mt-1 text-muted">
              The call opens with the mic ready. Speak the village, town or locality and a nearby landmark; Pata Bolo finds the
              place and its real landmarks. You can still type the place.
            </span>
            <span className="mt-2 text-sm text-muted/80">
              Uses OpenStreetMap data. Landmark coverage varies; rural areas may be sparse.
            </span>
          </button>

          <p className="mt-6 text-sm text-muted/80">
            Fictional demo data: every village, caller and phone number here is made up.
          </p>
        </section>
      </div>
    </div>
  );
}
