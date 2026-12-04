import { memo, useEffect, useState } from "react";
import { Button, Dialog, Input, Sheet } from "glisse";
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

export const MemorySheet = memo(function MemorySheet({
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
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    if (!open) setConfirmClearOpen(false);
  }, [open]);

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

  const handleConfirmClear = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      await onClearMemories();
      setConfirmClearOpen(false);
    } finally {
      setClearing(false);
    }
  };

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title="Memory"
        closeButton
        snapPoints={[0.88]}
        action={
          memories.length > 0 ? (
            <Button destructive size="sm" onClick={() => setConfirmClearOpen(true)}>
              Clear All
            </Button>
          ) : undefined
        }
      >
      <div className="sona-sheet-body" data-lg-no-drag="">
        <div className="sona-transcript-subtitle" title={roleName}>
          {roleName}
        </div>

        <p className="sona-hint" style={{ margin: 0 }}>
          Facts automatically remembered about you in this chat and injected into every turn so{" "}
          {roleName} never loses your context.
        </p>

        <form
          className="sona-memory-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleAdd();
          }}
        >
          <div className="sona-memory-form-input">
            <Input
              aria-label="Add a fact to remember"
              placeholder="Add a fact about yourself..."
              value={fact}
              onValueChange={setFact}
              size="md"
              style={{ width: "100%" }}
            />
          </div>
          <div className="sona-memory-form-controls">
            <div className="sona-memory-cat-select">
              <GlassSelect
                aria-label="Memory category"
                value={category}
                onValueChange={setCategory}
                options={CATEGORIES}
                style={{ width: "100%" }}
              />
            </div>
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
          </div>
        </form>

        {memories.length === 0 ? (
          <div className="sona-transcript-empty">
            No facts saved yet. Just talk naturally — Sona extracts important details about you
            in the background with zero delay.
          </div>
        ) : (
          <ul className="sona-memory-list">
            {memories.map((mem) => (
              <li key={mem.id} className="sona-memory-item">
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
              </li>
            ))}
          </ul>
        )}

        <div className="sona-transcript-spacer" aria-hidden="true" />
      </div>
    </Sheet>

      <Dialog
        open={confirmClearOpen}
        onOpenChange={(next) => {
          if (!clearing) setConfirmClearOpen(next);
        }}
        title="Clear all memory?"
        description={`Are you sure you want to delete all saved context and facts for “${roleName}”? This action cannot be undone.`}
        actions={
          <>
            <Button onClick={() => setConfirmClearOpen(false)} disabled={clearing}>
              Cancel
            </Button>
            <Button
              destructive
              loading={clearing}
              onClick={() => void handleConfirmClear()}
            >
              Clear All
            </Button>
          </>
        }
      />
    </>
  );
});
