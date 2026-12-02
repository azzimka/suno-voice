import { Button, Glass, ScrollArea, Sheet } from "glisse";
import type { ChatMessage } from "../types/voice";

interface TranscriptSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roleName: string;
  messages: ChatMessage[];
  onClearHistory: () => Promise<void>;
}

export function TranscriptSheet({
  open,
  onOpenChange,
  roleName,
  messages,
  onClearHistory,
}: TranscriptSheetProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Transcript · ${roleName}`}
      closeButton
      snapPoints={[0.6, 0.9]}
      action={
        messages.length > 0 ? (
          <Button destructive size="sm" onClick={() => void onClearHistory()}>
            Clear
          </Button>
        ) : undefined
      }
    >
      <div className="sona-sheet-body">
        <ScrollArea style={{ maxHeight: "62vh" }}>
          {messages.length === 0 ? (
            <Glass variant="regular" style={{ borderRadius: 18, padding: 18, textAlign: "center" }}>
              <p className="sona-hint" style={{ margin: 0 }}>
                Your conversation history will appear here as you speak.
              </p>
            </Glass>
          ) : (
            <ul className="sona-message-list">
              {messages.map((msg) => (
                <li key={msg.id}>
                  <Glass
                    variant="regular"
                    className="sona-msg-bubble"
                    tint={msg.role === "user" ? "rgba(0, 122, 255, 0.08)" : undefined}
                  >
                    <span className="sona-msg-role">
                      {msg.role === "user" ? "You" : roleName}
                    </span>
                    <p className="sona-msg-content">{msg.content}</p>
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
