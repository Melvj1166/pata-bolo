import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { MapContainer, Marker, TileLayer, Tooltip, useMap } from "react-leaflet";
import { haversineKm } from "@pata/core";
import type { CallState, LatLng, Landmark, Scenario } from "@pata/core";
import { INDIA_CENTRE, OSM_ATTRIBUTION, OSM_URL, dotIcon, landmarkIcon, pinIcon } from "./mapIcons";

interface Props {
  scenario: Scenario;
  call: CallState;
  estimate: LatLng | null;
  dispatched: boolean;
  onPinDrag: (p: LatLng) => void;
}

/** Caller GPS first (fit bounds for 1.5 s), then fly in to the village at zoom 16. */
function FlyController({ scenario, villageFound, estimate }: { scenario: Scenario; villageFound: boolean; estimate: LatLng | null }) {
  const map = useMap();
  const flown = useRef(false);
  const settled = useRef(false);
  // Live mode rebuilds the scenario when landmarks arrive; only a new place should fly the map again.
  const latest = useRef(scenario);
  latest.current = scenario;
  const placeKey = `${scenario.village.id}|${scenario.village.centre.lat}|${scenario.village.centre.lng}`;

  useEffect(() => {
    const timers: number[] = [];
    if (!villageFound) {
      flown.current = false;
      settled.current = false;
      map.setView(INDIA_CENTRE, 5, { animate: false });
      return;
    }
    if (flown.current) return;
    flown.current = true;
    const scenario = latest.current;
    const centre = L.latLng(scenario.village.centre.lat, scenario.village.centre.lng);
    const flyIn = () => {
      map.flyTo(centre, 16, { duration: 2 });
      timers.push(window.setTimeout(() => (settled.current = true), 2100));
    };
    if (scenario.callerGps) {
      const gps = L.latLng(scenario.callerGps.lat, scenario.callerGps.lng);
      map.flyToBounds(L.latLngBounds([gps, centre]), { padding: [80, 80], duration: 1 });
      timers.push(window.setTimeout(flyIn, 1500));
    } else {
      flyIn();
    }
    return () => {
      timers.forEach((t) => clearTimeout(t));
      flown.current = false; // allow a re-run (e.g. React StrictMode double effects)
    };
  }, [map, villageFound, placeKey]);

  // Keep the estimate in view once settled in the village.
  useEffect(() => {
    if (!estimate || !settled.current) return;
    const p = L.latLng(estimate.lat, estimate.lng);
    if (!map.getBounds().pad(-0.1).contains(p)) map.panTo(p, { duration: 0.6 });
  }, [map, estimate]);

  return null;
}

const ease = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Blue confidence circle whose centre and radius animate between turns. */
function ConfidenceCircle({ centre, radius }: { centre: LatLng | null; radius: number }) {
  const map = useMap();
  const circle = useRef<L.Circle | null>(null);

  useEffect(() => {
    if (!centre) {
      circle.current?.remove();
      circle.current = null;
      return;
    }
    if (!circle.current) {
      circle.current = L.circle([centre.lat, centre.lng], {
        radius,
        color: "#3B82F6",
        weight: 2,
        fillColor: "#3B82F6",
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(map);
      return;
    }
    const c = circle.current;
    const from = c.getLatLng();
    const fromR = c.getRadius();
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 600);
      const k = ease(t);
      c.setLatLng([from.lat + (centre.lat - from.lat) * k, from.lng + (centre.lng - from.lng) * k]);
      c.setRadius(fromR + (radius - fromR) * k);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [map, centre?.lat, centre?.lng, radius]);

  useEffect(
    () => () => {
      circle.current?.remove();
      circle.current = null;
    },
    [],
  );
  return null;
}

function LandmarkMarker({ lm, scenario, state }: { lm: Landmark; scenario: Scenario; state: "normal" | "candidate" | "greyed" }) {
  const icon = useMemo(() => landmarkIcon(lm, scenario, state), [lm, scenario, state]);
  return <Marker position={[lm.pos.lat, lm.pos.lng]} icon={icon} keyboard={false} />;
}

function PatientPin({ pos, dispatched, onDrag }: { pos: LatLng; dispatched: boolean; onDrag: (p: LatLng) => void }) {
  const icon = useMemo(() => pinIcon(dispatched ? "green" : "blue", "patient-pin"), [dispatched]);
  const handlers = useMemo(
    () => ({
      dragend: (e: L.DragEndEvent) => {
        const ll = (e.target as L.Marker).getLatLng();
        onDrag({ lat: ll.lat, lng: ll.lng });
      },
    }),
    [onDrag],
  );
  return (
    <Marker
      position={[pos.lat, pos.lng]}
      icon={icon}
      draggable={!dispatched}
      eventHandlers={handlers}
      zIndexOffset={1000}
    >
      <Tooltip direction="top">{dispatched ? "Patient (dispatched)" : "Patient pin (drag to adjust)"}</Tooltip>
    </Marker>
  );
}

export default function CallMap({ scenario, call, estimate, dispatched, onPinDrag }: Props) {
  const gpsIcon = useMemo(() => dotIcon("#EF4444", "caller-gps-marker"), []);
  const showPin = estimate !== null && (call.confidence >= 50 || !!scenario.live);
  // Live mode: cap markers to the ~60 nearest the village plus every candidate / greyed instance.
  const shown = useMemo(() => {
    if (!scenario.live) return scenario.landmarks;
    const c = scenario.village.centre;
    const keep = new Set([...call.candidates, ...call.greyed, ...(call.anchorResolvedId ? [call.anchorResolvedId] : [])]);
    const near = [...scenario.landmarks].sort((a, b) => haversineKm(c, a.pos) - haversineKm(c, b.pos)).slice(0, 60);
    near.forEach((l) => keep.add(l.id));
    return scenario.landmarks.filter((l) => keep.has(l.id));
  }, [scenario, call.candidates, call.greyed, call.anchorResolvedId]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl" data-testid="map">
      <MapContainer center={INDIA_CENTRE} zoom={5} className="h-full w-full" zoomSnap={0.25} worldCopyJump>
        <TileLayer url={OSM_URL} attribution={OSM_ATTRIBUTION} maxZoom={19} />
        <FlyController scenario={scenario} villageFound={call.villageFound} estimate={estimate} />
        {scenario.callerGps && (
          <Marker position={[scenario.callerGps.lat, scenario.callerGps.lng]} icon={gpsIcon} keyboard={false}>
            <Tooltip permanent direction="top" className="caller-tip">
              Caller GPS: {scenario.callerGpsLabel}. This is where GPS would send the ambulance
            </Tooltip>
          </Marker>
        )}
        {shown.map((lm) => (
          <LandmarkMarker
            key={lm.id}
            lm={lm}
            scenario={scenario}
            state={call.greyed.includes(lm.id) ? "greyed" : call.candidates.includes(lm.id) ? "candidate" : "normal"}
          />
        ))}
        <ConfidenceCircle centre={estimate} radius={call.radiusM} />
        {showPin && estimate && <PatientPin pos={estimate} dispatched={dispatched} onDrag={onPinDrag} />}
      </MapContainer>

      {!scenario.callerGps && (
        <div
          data-testid="no-gps-chip"
          className="pointer-events-none absolute left-1/2 top-3 z-[1000] -translate-x-1/2 rounded-full border border-alert/60 bg-[#2a1215]/95 px-4 py-1.5 text-sm font-semibold text-alert shadow-lg"
        >
          {scenario.callerGpsLabel}
        </div>
      )}
      <div className="pointer-events-none absolute bottom-1 left-2 z-[1000] rounded bg-bg/80 px-2 py-0.5 text-xs text-muted">
        {scenario.live ? "© OpenStreetMap contributors" : "Fictional demo data"}
      </div>
    </div>
  );
}
