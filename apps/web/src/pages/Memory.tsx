import { useCallback, useEffect, useMemo, useState } from "react";
import L from "leaflet";
import { MapContainer, Marker, TileLayer, Tooltip, useMap } from "react-leaflet";
import { getScenario } from "@pata/core";
import { fetchMemory, resetMemory } from "../api";
import type { MemoryEntry } from "../api";
import { Modal, Panel } from "../components/Layout";
import { INDIA_CENTRE, OSM_ATTRIBUTION, OSM_URL, dotIcon } from "../components/mapIcons";
import { useStore } from "../store";

function relativeTime(t: number | string): string {
  const ms = typeof t === "number" ? t : Date.parse(t);
  if (!Number.isFinite(ms)) return "—";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

function villageOf(e: MemoryEntry): string {
  if (e.scenarioId === "LIVE") return e.village ?? "Live place";
  try {
    return getScenario(e.scenarioId).village.display;
  } catch {
    return e.scenarioId;
  }
}

function FitEntries({ entries }: { entries: MemoryEntry[] }) {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize();
    if (entries.length === 0) map.setView(INDIA_CENTRE, 5, { animate: false });
    else if (entries.length === 1) map.setView([entries[0].pos.lat, entries[0].pos.lng], 15, { animate: false });
    else
      map.fitBounds(L.latLngBounds(entries.map((e) => [e.pos.lat, e.pos.lng])), {
        padding: [40, 40],
        maxZoom: 15,
        animate: false,
      });
  }, [map, entries]);
  return null;
}

export default function Memory() {
  const [entries, setEntries] = useState<MemoryEntry[] | null>(null);
  const [error, setError] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const toast = useStore((s) => s.toast);
  const icon = useMemo(() => dotIcon("#22C55E", "memory-marker"), []);

  const load = useCallback(async () => {
    try {
      setEntries(await fetchMemory());
      setError(false);
    } catch {
      setEntries([]);
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const doReset = async () => {
    setConfirming(false);
    try {
      await resetMemory();
      toast("Landmark Memory reset");
    } catch {
      toast("Could not reset memory (server unavailable)", "warn");
    }
    await load();
  };

  const list = entries ?? [];
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Landmark Memory</h1>
          <p className="mt-1 text-lg text-muted">Every confirmed call teaches Pata Bolo a village landmark that no map has.</p>
        </div>
        <button
          type="button"
          data-testid="reset-memory"
          onClick={() => setConfirming(true)}
          className="rounded-lg border border-alert/60 px-4 py-2 font-semibold text-alert hover:bg-alert/10"
        >
          Reset memory
        </button>
      </div>

      {error && (
        <p data-testid="memory-error" className="mb-4 rounded-lg border border-amber/60 bg-amber/10 p-3 text-amber">
          Landmark Memory is unavailable (server not reachable).
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <Panel className="overflow-hidden">
          <table data-testid="memory-table" className="w-full text-left">
            <thead className="border-b border-line text-sm uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3">Landmark</th>
                <th className="px-4 py-3">Village</th>
                <th className="px-4 py-3 text-right">Times confirmed</th>
                <th className="px-4 py-3">Last confirmed</th>
              </tr>
            </thead>
            <tbody>
              {entries !== null && list.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-muted" data-testid="memory-empty">
                    No confirmed landmarks yet. Dispatch a call to teach Pata Bolo.
                  </td>
                </tr>
              )}
              {list.map((e) => (
                <tr key={e.id} data-testid="memory-row" data-landmark={e.landmarkId} className="border-b border-line/60 last:border-0">
                  <td className="px-4 py-3 font-semibold">{e.label}</td>
                  <td className="px-4 py-3 text-muted">{villageOf(e)}</td>
                  <td className="px-4 py-3 text-right tabular-nums" data-testid="memory-count">
                    {e.confirmedCount}
                  </td>
                  <td className="px-4 py-3 text-muted">{relativeTime(e.lastConfirmedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel className="h-[420px] overflow-hidden">
          <div className="relative h-full" data-testid="memory-map">
            <MapContainer center={INDIA_CENTRE} zoom={5} className="h-full w-full">
              <TileLayer url={OSM_URL} attribution={OSM_ATTRIBUTION} maxZoom={19} />
              <FitEntries entries={list} />
              {list.map((e) => (
                <Marker key={e.id} position={[e.pos.lat, e.pos.lng]} icon={icon}>
                  <Tooltip direction="top">
                    {e.label} ({e.confirmedCount})
                  </Tooltip>
                </Marker>
              ))}
            </MapContainer>
            <div className="pointer-events-none absolute bottom-1 left-2 z-[1000] rounded bg-bg/80 px-2 py-0.5 text-xs text-muted">
              {list.some((e) => e.scenarioId === "LIVE") ? "© OpenStreetMap contributors · seed entries are fictional" : "Fictional demo data"}
            </div>
          </div>
        </Panel>
      </div>

      {confirming && (
        <Modal onClose={() => setConfirming(false)}>
          <div data-testid="reset-modal">
            <h2 className="text-xl font-semibold">Reset Landmark Memory?</h2>
            <p className="mt-2 text-muted">This removes every confirmed landmark. It cannot be undone.</p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setConfirming(false)} className="rounded-lg border border-line px-4 py-2">
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-reset"
                onClick={() => void doReset()}
                className="rounded-lg bg-alert px-4 py-2 font-semibold text-white"
              >
                Reset
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
