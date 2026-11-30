import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import L from "leaflet";
import { MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import { buildLiveDirections, getScenario, haversineKm } from "@pata/core";
import type { Lang, LatLng } from "@pata/core";
import { useStore } from "../store";
import { LANG_LABEL, TTS_LANG, isScenarioId } from "../labels";
import { OSM_ATTRIBUTION, OSM_URL, pinIcon } from "../components/mapIcons";

function FitBounds({ a, b }: { a: LatLng; b: LatLng }) {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(L.latLngBounds([a.lat, a.lng], [b.lat, b.lng]), { padding: [40, 40], animate: false });
  }, [map, a, b]);
  return null;
}

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis;
  const now = synth.getVoices();
  if (now.length > 0) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      synth.removeEventListener("voiceschanged", done);
      resolve(synth.getVoices());
    };
    synth.addEventListener("voiceschanged", done);
    setTimeout(done, 1000);
  });
}

export default function Driver() {
  const { scenarioId } = useParams();
  const live = useStore((s) => (s.scenarioId === "LIVE" ? s.liveScenario : null));
  if (scenarioId === "LIVE") return live ? <DriverInner id="LIVE" /> : <Navigate to="/live" replace />;
  if (!isScenarioId(scenarioId)) return <Navigate to="/" replace />;
  return <DriverInner id={scenarioId} />;
}

function DriverInner({ id }: { id: "A" | "B" | "C" | "LIVE" }) {
  const scenarios = useStore((s) => s.scenarios);
  const liveScenario = useStore((s) => s.liveScenario);
  const call = useStore((s) => s.call);
  const scenario = id === "LIVE" && liveScenario ? liveScenario : (scenarios.find((s) => s.id === id) ?? getScenario(id));
  const directions = useMemo(
    () => (scenario.live ? buildLiveDirections(scenario, call) : scenario.driverDirections),
    [scenario, call],
  );
  const storeScenario = useStore((s) => s.scenarioId);
  const manual = useStore((s) => s.manualPin);
  const estimate = useStore((s) => s.call.estimate);
  const dispatched = useStore((s) => s.dispatched);
  const toast = useStore((s) => s.toast);

  // Patient position: this call's pin if it belongs to this scenario, else the seed residence.
  const residence = scenario.landmarks.find((l) => l.id === scenario.targetResidenceId);
  const patient: LatLng = (storeScenario === id ? (manual ?? estimate) : null) ?? residence?.pos ?? scenario.village.centre;
  const start = scenario.ambulanceStart;
  const km = haversineKm(start, patient);

  const langs = useMemo(() => {
    const list: Lang[] = ["en", "hi"];
    if (!list.includes(scenario.lang)) list.push(scenario.lang);
    return list.filter((l) => directions[l]);
  }, [scenario, directions]);
  const [lang, setLang] = useState<Lang>(langs.includes(scenario.lang) ? scenario.lang : "en");
  const [speaking, setSpeaking] = useState(false);
  const text = directions[lang] ?? directions.en ?? "";

  const ambIcon = useMemo(() => pinIcon("amb", "ambulance-marker"), []);
  const patIcon = useMemo(() => pinIcon(dispatched ? "green" : "blue", "driver-patient-pin"), [dispatched]);

  useEffect(() => () => {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  }, []);

  const readAloud = async () => {
    try {
      if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
        toast("No voice installed for this language on this device", "warn");
        return;
      }
      const code = TTS_LANG[lang];
      const voices = await loadVoices();
      const voice =
        voices.find((v) => v.lang.replace("_", "-").toLowerCase() === code.toLowerCase()) ??
        voices.find((v) => v.lang.toLowerCase().startsWith(lang));
      if (!voice) {
        toast("No voice installed for this language on this device", "warn");
        return;
      }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = code;
      u.voice = voice;
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      setSpeaking(true);
      window.speechSynthesis.speak(u);
    } catch {
      setSpeaking(false);
      toast("No voice installed for this language on this device", "warn");
    }
  };

  return (
    <div className="flex justify-center px-4 py-8">
      <div
        data-testid="driver-phone"
        className="w-full max-w-[420px] overflow-hidden rounded-[36px] border-[6px] border-line bg-panel shadow-2xl shadow-black/40"
      >
        <div className="flex items-center justify-between bg-bg px-5 py-3">
          <span className="font-semibold">Ambulance · Driver</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${dispatched ? "bg-ok/20 text-ok" : "bg-amber/20 text-amber"}`}>
            {dispatched ? "Dispatched" : "Preview"}
          </span>
        </div>

        <div className="space-y-4 p-4">
          <div>
            <p className="text-sm text-muted">Destination</p>
            <p className="text-lg font-semibold">{scenario.village.display}</p>
          </div>

          <div className="relative h-56 overflow-hidden rounded-xl border border-line" data-testid="driver-map">
            <MapContainer center={[patient.lat, patient.lng]} zoom={14} className="h-full w-full" zoomControl={false}>
              <TileLayer url={OSM_URL} attribution={OSM_ATTRIBUTION} maxZoom={19} />
              <FitBounds a={start} b={patient} />
              <Polyline
                positions={[
                  [start.lat, start.lng],
                  [patient.lat, patient.lng],
                ]}
                pathOptions={{ color: "#3B82F6", weight: 4, dashArray: "8 10" }}
              />
              <Marker position={[start.lat, start.lng]} icon={ambIcon}>
                <Tooltip direction="top">Ambulance</Tooltip>
              </Marker>
              <Marker position={[patient.lat, patient.lng]} icon={patIcon}>
                <Tooltip direction="top">Patient</Tooltip>
              </Marker>
            </MapContainer>
            <div
              data-testid="driver-distance"
              className="pointer-events-none absolute right-2 top-2 z-[1000] rounded-full bg-bg/90 px-3 py-1 text-sm font-bold text-ink"
            >
              {km.toFixed(1)} km
            </div>
          </div>

          <label className="block text-sm text-muted">
            Language
            <select
              data-testid="driver-lang-select"
              value={lang}
              onChange={(e) => setLang(e.target.value as Lang)}
              className="mt-1 block w-full rounded-lg border border-line bg-bg px-3 py-2 text-base text-ink"
            >
              {langs.map((l) => (
                <option key={l} value={l}>
                  {l === "en" ? "English" : l === "hi" ? "Hindi · हिन्दी" : LANG_LABEL[l]}
                </option>
              ))}
            </select>
          </label>

          <div data-testid="driver-directions" lang={lang} className="rounded-xl border border-line bg-bg p-4 text-xl leading-relaxed">
            {text}
          </div>

          <button
            type="button"
            data-testid="read-aloud"
            onClick={() => void readAloud()}
            className="w-full rounded-lg bg-accent px-4 py-3 text-lg font-semibold text-white transition-opacity duration-300 hover:opacity-90"
          >
            {speaking ? "Reading…" : "Read aloud"}
          </button>

          <Link to={`/console/${id}`} className="block text-center text-sm text-muted hover:text-ink">
            Back to console
          </Link>
        </div>
      </div>
    </div>
  );
}
