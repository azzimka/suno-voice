import { useState } from "react";
import { Button, Glass, Input, ScrollArea, Sheet } from "glisse";
import type { ChatMemory } from "../types/voice";
import { GlassSelect } from "./GlassSelect";
import { PlusIcon, TrashIcon } from "./icons/CustomGlyphs";

interface MemorySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roleName: string;
  memories: ChatMemory[];
  onAddMemory: (category: string, fact: string) => Promise<void>;
  onDeleteMemory: (memoryId: string) => Promise<void>;
  onClearMemories: () => Promise<void>;
}

const CATEGORIES = [
  { value: "identity", label: "Identity" },
  { value: "goal", label: "Goal" },
  { value: "preference", label: "Preference" },
  { value: "project", label: "Project" },
  { value: "context", label: "Context" },
];

export function MemorySheet({
  open,
  onOpenChange,
  roleName,
  memories,
  onAddMemory,
  onDeleteMemory,
  onClearMemories,
}: MemorySheetProps) {
  const [category, setCategory] = useState("context");
  const [fact, setFact] = useState("");
  const [adding, setAdding] = useState(false);

  const handleAdd = async () => {
    const clean = fact.trim();
    if (!clean || adding) return;
    setAdding(true);
    try {
      await onAddMemory(category, clean);
      setFact("");
    } finally {
      setAdding(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Memory · ${roleName}`}
      closeButton
      snapPoints={[0.55, 0.85]}
      action={
        memories.length > 0 ? (
          <Button destructive size="sm" onClick={() => void onClearMemories()}>
            Clear All
          </Button>
        ) : undefined
      }
    >
      <div className="sona-sheet-body">
        <p className="sona-hint" style={{ margin: 0 }}>
          Facts automatically remembered about you in this chat and injected into every turn so{" "}
          {roleName} never loses your context.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAdd();
          }}
          style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
        >
          <GlassSelect
            aria-label="Memory category"
            value={category}
            onValueChange={setCategory}
            options={CATEGORIES}
            style={{ width: 136 }}
          />
          <Input
            aria-label="Add a fact to remember"
            placeholder="Add a fact about yourself..."
            value={fact}
            onValueChange={setFact}
            size="md"
            style={{ flex: 1, minWidth: 180 }}
          />
          <Button
            type="submit"
            variant="filled"
            size="md"
            icon={<PlusIcon />}
            loading={adding}
            disabled={!fact.trim()}
          >
            Add
          </Button>
        </form>

        <ScrollArea style={{ maxHeight: "48vh" }}>
          {memories.length === 0 ? (
            <Glass variant="regular" style={{ borderRadius: 18, padding: 18, textAlign: "center" }}>
              <p className="sona-hint" style={{ margin: 0 }}>
                No facts saved yet. Just talk naturally — Sona extracts important details about you
                in the background with zero delay.
              </p>
            </Glass>
          ) : (
            <ul className="sona-memory-list">
              {memories.map((mem) => (
                <li key={mem.id}>
                  <Glass variant="regular" className="sona-memory-item">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <span className="sona-memory-cat">{mem.category}</span>
                      <p className="sona-memory-text">{mem.fact}</p>
                    </div>
                    <Button
                      size="sm"
                      icon={<TrashIcon />}
                      aria-label={`Delete memory: ${mem.fact}`}
                      onClick={() => void onDeleteMemory(mem.id)}
                    />
                  </Glass>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </div>
    </Sheet>
  );
}
