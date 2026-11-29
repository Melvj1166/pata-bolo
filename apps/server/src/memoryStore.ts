import fs from "fs";
import path from "path";
import { getScenario, type LatLng, type Scenario } from "@pata/core";

export interface MemoryEntry {
  id: string;
  scenarioId: Scenario["id"];
  landmarkId: string;
  label: string;
  pos: LatLng;
  confirmedCount: number;
  lastConfirmedAt: number;
}

export function dataDir(): string {
  return process.env.DATA_DIR || path.resolve(process.cwd(), "data");
}

function file(): string {
  return path.join(dataDir(), "memory.json");
}

function writeAtomic(entries: MemoryEntry[]): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = `${file()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(entries, null, 2));
  fs.renameSync(tmp, file());
}

export function listMemory(): MemoryEntry[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), "utf8"));
    if (Array.isArray(parsed)) return parsed as MemoryEntry[];
  } catch {
    // missing or corrupt: start empty
  }
  writeAtomic([]);
  return [];
}

/** Returns null if scenario/landmark is unknown. */
export function upsertMemory(
  scenarioId: Scenario["id"],
  landmarkId: string,
  now = Date.now(),
): MemoryEntry | null {
  const lm = getScenario(scenarioId).landmarks.find((l) => l.id === landmarkId);
  if (!lm) return null;
  const entries = listMemory();
  const id = `${scenarioId}:${landmarkId}`;
  let entry = entries.find((e) => e.id === id);
  if (!entry) {
    entry = {
      id,
      scenarioId,
      landmarkId,
      label: lm.name.en,
      pos: lm.pos,
      confirmedCount: 0,
      lastConfirmedAt: now,
    };
    entries.push(entry);
  }
  entry.confirmedCount += 1;
  entry.lastConfirmedAt = now;
  writeAtomic(entries);
  return entry;
}

export function resetMemory(): void {
  writeAtomic([]);
}
