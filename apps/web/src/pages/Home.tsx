import { useNavigate } from "react-router-dom";
import { useStore } from "../store";
import { LANG_BADGE } from "../labels";

export default function Home() {
  const scenarios = useStore((s) => s.scenarios);
  const resetCall = useStore((s) => s.resetCall);
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-6xl px-6 py-12">
      <section className="mb-10">
        <h1 className="max-w-4xl text-4xl font-bold leading-tight md:text-5xl">
          GPS tells the ambulance where the caller is.{" "}
          <span className="text-accent">Pata Bolo tells it where the patient is.</span>
        </h1>
        <p className="mt-4 max-w-3xl text-lg text-muted">
          Indian emergency callers are often not with the patient. Pata Bolo turns spoken landmarks into a confirmed pin.
        </p>
      </section>

      <div className="grid gap-6 md:grid-cols-3">
        {scenarios.map((s) => (
          <article
            key={s.id}
            data-testid={`scenario-card-${s.id}`}
            className="flex flex-col rounded-xl border border-line bg-panel p-6 shadow-lg shadow-black/20 transition-colors duration-300 hover:border-accent/60"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-muted">Scenario {s.id}</span>
              <span className="rounded-full border border-accent/50 bg-accent/10 px-3 py-0.5 text-sm text-accent">
                {LANG_BADGE[s.lang]}
              </span>
            </div>
            <h2 className="text-xl font-semibold">{s.title}</h2>
            <p className="mt-2 flex-1 text-muted">{s.callerStory}</p>
            <p className={`mt-3 text-sm ${s.callerGps ? "text-alert" : "text-amber"}`}>
              {s.callerGps ? `Caller GPS: ${s.callerGpsLabel}` : s.callerGpsLabel}
            </p>
            <button
              type="button"
              data-testid={`start-call-${s.id}`}
              onClick={() => {
                resetCall(s.id);
                navigate(`/console/${s.id}`);
              }}
              className="mt-5 rounded-lg bg-accent px-4 py-2.5 font-semibold text-white transition-opacity duration-300 hover:opacity-90"
            >
              Start call
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
