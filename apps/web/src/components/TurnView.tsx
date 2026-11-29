import { useState } from "react";
import { normalize } from "@pata/core";
import type { Scenario } from "@pata/core";
import type { DisplayTurn } from "../store";

interface Props {
  turn: DisplayTurn;
  scenario: Scenario;
  showNative: boolean;
  onEdit: (id: number, text: string) => void;
}

/** One transcript turn: caller text with amber click-to-edit unclear words, English below. */
export default function TurnView({ turn, scenario, showNative, onEdit }: Props) {
  const [editing, setEditing] = useState<{ index: number; value: string } | null>(null);
  const scripted = turn.scriptIndex !== null ? scenario.turns[turn.scriptIndex] : null;
  const text = scripted ? (showNative ? scripted.native : scripted.roman) : turn.text;
  const parts = text.split(/(\s+)/);
  const unclear = new Set(turn.ex.unclearWords.map(normalize));

  const save = () => {
    if (!editing) return;
    const next = [...parts];
    next[editing.index] = editing.value;
    setEditing(null);
    const joined = next.join("");
    if (joined !== text) onEdit(turn.id, joined);
  };

  return (
    <li data-testid="transcript-turn" data-kind={turn.kind} className="turn-in rounded-lg border border-line bg-bg/50 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[18px] leading-relaxed text-ink">
          {parts.map((p, i) => {
            if (editing && editing.index === i) {
              return (
                <input
                  key={i}
                  data-testid="unclear-edit-input"
                  autoFocus
                  value={editing.value}
                  onChange={(e) => setEditing({ index: i, value: e.target.value })}
                  onBlur={save}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      save();
                    } else if (e.key === "Escape") setEditing(null);
                  }}
                  className="w-32 rounded border border-amber bg-panel px-1 text-[16px] text-ink outline-none"
                />
              );
            }
            const n = normalize(p);
            if (n && unclear.has(n)) {
              return (
                <button
                  key={i}
                  type="button"
                  data-testid="unclear-word"
                  title="Unclear word. Click to correct it"
                  onClick={() => setEditing({ index: i, value: p })}
                  className="cursor-pointer text-amber underline decoration-amber decoration-2 underline-offset-4"
                >
                  {p}
                </button>
              );
            }
            return <span key={i}>{p}</span>;
          })}
        </p>
        <span
          data-testid="turn-source"
          className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted"
        >
          {turn.ex.source === "llm" ? "LLM" : "rules"}
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">{turn.ex.translationEn ?? "English translation needs LLM mode"}</p>
    </li>
  );
}
