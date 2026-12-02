import { memo, useEffect, useState } from "react";
import { Button, Input, Modal, SegmentedControl } from "glisse";
import type { AppMeta, ChatPayload, ChatSession } from "../types/voice";
import { GlassSelect } from "./GlassSelect";
import { PauseAudioIcon, PlayAudioIcon } from "./icons/CustomGlyphs";

interface RoleSetupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meta: AppMeta;
  editingChat?: ChatSession | null;
  saving: boolean;
  loadingVoiceId: string | null;
  playingVoiceId: string | null;
  onTogglePreviewVoice: (voiceId: string) => void;
  onStopPreviewVoice: () => void;
  onSubmit: (payload: ChatPayload) => Promise<void>;
}

export const RoleSetupModal = memo(function RoleSetupModal({
  open,
  onOpenChange,
  meta,
  editingChat,
  saving,
  loadingVoiceId,
  playingVoiceId,
  onTogglePreviewVoice,
  onStopPreviewVoice,
  onSubmit,
}: RoleSetupModalProps) {
  const [roleName, setRoleName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [voice, setVoice] = useState("troy");
  const [model, setModel] = useState("openai/gpt-oss-120b");

  useEffect(() => {
    if (!open) {
      onStopPreviewVoice();
      return;
    }
    if (editingChat) {
      setRoleName(editingChat.role_name);
      setInstructions(editingChat.role_qualities);
      setVoice(editingChat.voice);
      setModel(editingChat.model);
    } else {
      setRoleName("");
      setInstructions("");
      setVoice(meta.voices[0]?.id ?? "troy");
      setModel(meta.models[0]?.id ?? "openai/gpt-oss-120b");
    }
  }, [open, editingChat, meta, onStopPreviewVoice]);

  const canSubmit = roleName.trim().length > 0 && instructions.trim().length > 0;

  const handleSave = async () => {
    if (!canSubmit || saving) return;
    onStopPreviewVoice();
    await onSubmit({
      role_name: roleName.trim(),
      role_qualities: instructions.trim(),
      role_tone: "",
      extra_rules: "",
      voice,
      model,
      icon_key: editingChat?.icon_key ?? "spark",
    });
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} size="md">
      <Modal.Header>
        <Modal.Title>{editingChat ? "Edit Persona" : "Define Your AI Persona"}</Modal.Title>
        <Modal.Close />
      </Modal.Header>

      <Modal.Body>
        <div className="sona-form">
          <div className="sona-field">
            <label htmlFor="sona-role-name" className="sona-label">
              Specify the AI role
            </label>
            <Input
              id="sona-role-name"
              placeholder="e.g. Startup Founder, Debate Partner, English Mentor..."
              value={roleName}
              onValueChange={setRoleName}
              clearable
              style={{ width: "100%", maxWidth: "100%" }}
            />
          </div>

          <div className="sona-field">
            <label htmlFor="sona-role-instructions" className="sona-label">
              Give the AI the instructions
            </label>
            <span id="sona-instructions-hint" className="sona-hint">
              Describe who they are, their qualities, tone of voice, and how they should talk with you.
            </span>
            <div className="sona-textarea-glass">
              <textarea
                id="sona-role-instructions"
                aria-describedby="sona-instructions-hint"
                className="sona-textarea"
                placeholder="Describe their character, expertise, tone, and any rules..."
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
              />
            </div>
          </div>

          <div className="sona-voice-model-row">
            <div className="sona-field" style={{ flex: 1, minWidth: 0 }}>
              <span className="sona-label">Voice</span>
              <GlassSelect
                aria-label="Voice"
                value={voice}
                onValueChange={setVoice}
                onOpenChange={(isOpen) => {
                  if (!isOpen) onStopPreviewVoice();
                }}
                options={meta.voices.map((v) => ({
                  value: v.id,
                  label: `${v.label} (${v.gender})`,
                  sublabel: v.style,
                }))}
                renderOptionAction={(opt) => {
                  const isLoading = loadingVoiceId === opt.value;
                  const isPlaying = playingVoiceId === opt.value;
                  return (
                    <button
                      type="button"
                      className="sona-voice-play-btn"
                      data-playing={isPlaying ? "true" : "false"}
                      data-loading={isLoading ? "true" : "false"}
                      aria-label={
                        isPlaying
                          ? `Pause ${opt.label} preview`
                          : `Play ${opt.label} preview`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePreviewVoice(opt.value);
                      }}
                    >
                      {isPlaying ? <PauseAudioIcon /> : <PlayAudioIcon />}
                    </button>
                  );
                }}
              />
              <span className="sona-hint">
                {meta.voices.find((v) => v.id === voice)?.style ?? ""}
              </span>
            </div>

            <div className="sona-field sona-model-field">
              <span className="sona-label">AI Model</span>
              <SegmentedControl
                aria-label="AI Model"
                value={model}
                onValueChange={setModel}
                style={{ width: "fit-content" }}
                items={meta.models.map((m) => ({
                  value: m.id,
                  label: (
                    <span style={{ whiteSpace: "nowrap" }}>
                      {m.id.includes("120b") ? "GPT-4" : "Qwen 3.8"}
                    </span>
                  ),
                }))}
              />
              <span className="sona-hint">
                {meta.models.find((m) => m.id === model)?.note ?? ""}
              </span>
            </div>
          </div>
        </div>
      </Modal.Body>

      <Modal.Footer>
        <Modal.Close>Cancel</Modal.Close>
        <Button
          variant="filled"
          loading={saving}
          disabled={!canSubmit}
          onClick={handleSave}
        >
          {editingChat ? "Save Persona" : "Start Conversation"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
});
