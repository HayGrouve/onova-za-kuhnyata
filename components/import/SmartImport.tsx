"use client";

// Smart Import: source → working → review flow.
import { useEffect, useRef, useState } from "react";
import { useOnlineAction, useOnlineMutation } from "@/hooks/use-online";
import { OfflineNotice } from "@/components/offline/OfflineNotice";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { RecipeDraft } from "@/convex/importRecipe";
import { parsePublicUrl } from "@/convex/publicUrl";
import { compressImage } from "@/lib/image-utils";
import { draftToOpen } from "@/lib/import-drafts";
import { uploadImage } from "@/lib/upload-image";
import { Button } from "@/components/ui/button";
import { SourceStep, type SourceError } from "./SourceStep";
import { WorkingState, type WorkingStage } from "./WorkingState";
import { ReviewStep } from "./ReviewStep";
import {
  AI_COOLDOWN_MS,
  clearSession,
  errorMessage,
  loadSession,
  rateLimitSeconds,
  saveSession,
  toEditor,
  type Editor,
  type SourceKind,
} from "./lib";

type Phase =
  | { name: "source" }
  | { name: "working"; kind: SourceKind; stage: WorkingStage }
  | { name: "review"; editor: Editor };

const DISCARDED_TOAST = "import-discarded";

const NO_COOLDOWN: Record<SourceKind, number> = { link: 0, text: 0, photo: 0 };

export function SmartImport({ initialUrl, initialText }: { initialUrl?: string; initialText?: string }) {
  const fromUrl = useOnlineAction(api.importRecipe.fromUrl);
  const fromText = useOnlineAction(api.importRecipe.fromText);
  const fromPhoto = useOnlineAction(api.importRecipe.fromPhoto);
  const generateUploadUrl = useOnlineMutation(api.recipes.generateUploadUrl, "repeat");

  const [phase, setPhase] = useState<Phase>({ name: "source" });
  const [tab, setTab] = useState<SourceKind>(initialText && !initialUrl ? "text" : "link");
  const [url, setUrl] = useState(initialUrl ?? "");
  const [text, setText] = useState(initialText ?? "");
  const [photo, setPhoto] = useState<{ file: File; previewUrl: string } | null>(null);
  const [textContextUrl, setTextContextUrl] = useState<string | null>(null);
  const [error, setError] = useState<SourceError | null>(null);
  // Unfinished drafts that made way for a shared link
  const [waiting, setWaiting] = useState<Editor[]>([]);

  // AI imports share a 30s per-user cooldown per kind on the backend
  const [cooldownUntil, setCooldownUntil] = useState(NO_COOLDOWN);
  const [now, setNow] = useState(0);
  const cooldown = Object.fromEntries(
    (Object.keys(cooldownUntil) as SourceKind[]).map((k) => [
      k,
      Math.max(0, Math.ceil((cooldownUntil[k] - now) / 1000)),
    ])
  ) as Record<SourceKind, number>;
  const coolingDown = cooldown.link + cooldown.text + cooldown.photo > 0;

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [coolingDown]);

  const startCooldown = (kind: SourceKind, ms: number) => {
    const t = Date.now();
    setNow(t);
    setCooldownUntil((c) => ({ ...c, [kind]: t + ms }));
  };

  // Restore inputs and draft after a reload (see saveSession)
  const saved = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    // One-time sync from sessionStorage, which the server render can't see
    const restored = loadSession();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHydrated(true);
    if (!restored) return;
    // The address loses the shared link once it's stored (below), so one that is
    // still there was shared just now, and a reload comes back to the draft
    const shared = window.location.search ? (initialUrl ?? initialText) : undefined;
    if (!shared) {
      setTab(restored.tab);
      setUrl(restored.url);
      setText(restored.text);
      setTextContextUrl(restored.textContextUrl);
    }
    const { open, waiting } = draftToOpen(restored.editor, restored.waiting, shared);
    setWaiting(waiting);
    if (open) setPhase({ name: "review", editor: open });
  }, [initialUrl, initialText]);

  useEffect(() => {
    // Wait for the restore above, or the empty initial state would overwrite it
    if (!hydrated || saved.current) return;
    const stored = saveSession({
      tab,
      url,
      text,
      textContextUrl,
      editor: phase.name === "review" ? phase.editor : null,
      waiting,
    });
    if (stored && window.location.search) {
      // The copied state keeps Next's router happy
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
  }, [hydrated, phase, tab, url, text, textContextUrl, waiting]);

  // Actions can't be aborted; a newer run (or a cancel) just ignores the old result
  const runId = useRef(0);

  const runImport = async (kind: SourceKind) => {
    const id = ++runId.current;
    const stale = () => runId.current !== id;
    if (kind === "link") {
      try {
        parsePublicUrl(url);
      } catch (err) {
        return setError({ kind, message: errorMessage(err) });
      }
    }
    setError(null);
    setPhase({ name: "working", kind, stage: kind === "photo" ? "uploading" : "reading" });

    try {
      let draft: RecipeDraft;
      let sourcePhoto: { storageId: Id<"_storage">; previewUrl: string } | undefined;

      if (kind === "link") {
        draft = await fromUrl({ url: url.trim() });
      } else if (kind === "text") {
        draft = await fromText({ text });
      } else {
        if (!photo) return;
        // Keep enough resolution for small print on a cookbook page
        const file = await compressImage(photo.file, 1600, 0.85).catch(() => photo.file);
        const storageId = await uploadImage(file, generateUploadUrl);
        if (stale()) return;
        setPhase({ name: "working", kind, stage: "reading" });
        draft = await fromPhoto({ storageId });
        sourcePhoto = { storageId, previewUrl: photo.previewUrl };
      }

      if (stale()) return;
      if (draft.method !== "structured-data") startCooldown(kind, AI_COOLDOWN_MS);
      setPhase({
        name: "review",
        editor: toEditor({
          kind,
          draft,
          sourcePhoto,
          contextUrl: kind === "text" ? (textContextUrl ?? undefined) : kind === "link" ? url.trim() : undefined,
        }),
      });
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (stale()) return;
      let message = errorMessage(err);
      const wait = rateLimitSeconds(message);
      if (wait !== null) {
        startCooldown(kind, wait * 1000);
        message =
          kind === "link"
            ? `Тази страница се чете с AI, а AI чете по една рецепта на 30 секунди. Опитай пак след ${wait} с.`
            : "";
      }
      setError(message ? { kind, message } : null);
      setPhase({ name: "source" });
    }
  };

  const cancel = () => {
    runId.current++;
    setPhase({ name: "source" });
  };

  const startOver = () => {
    if (phase.name !== "review") return;
    const discarded = phase.editor;
    setPhase({ name: "source" });
    window.scrollTo({ top: 0 });
    toast("Черновата е изхвърлена", {
      id: DISCARDED_TOAST,
      action: { label: "Отмени", onClick: () => setPhase({ name: "review", editor: discarded }) },
    });
  };

  const resume = (editor: Editor) => {
    // Its "Отмени" would now put the discarded draft over this one
    toast.dismiss(DISCARDED_TOAST);
    setWaiting((drafts) => drafts.filter((d) => d !== editor));
    setPhase({ name: "review", editor });
    window.scrollTo({ top: 0 });
  };

  const changePhoto = (file: File | null) => {
    if (photo) URL.revokeObjectURL(photo.previewUrl);
    setPhoto(file ? { file, previewUrl: URL.createObjectURL(file) } : null);
    setError((e) => (e?.kind === "photo" ? null : e));
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight md:text-4xl">
          {phase.name === "review" ? "Провери рецептата" : "Добави от линк или снимка"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {phase.name === "review"
            ? "Поправи каквото не е наред и я запази в готварската си книга."
            : "Постави линк, текст или снимка. Ще прегледаш всичко, преди да се запази."}
        </p>
        {phase.name !== "review" && (
          <OfflineNotice className="mt-4">За да прочета рецептата, трябва интернет.</OfflineNotice>
        )}
      </header>

      {phase.name === "source" &&
        waiting.map((editor) => (
          <div
            key={editor.draftId}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border bg-card p-4 text-sm"
          >
            <p id={`waiting-${editor.draftId}`} className="min-w-0 break-words">
              Имаш незапазена рецепта: {editor.form.title.trim() || "без заглавие"}
            </p>
            <Button
              type="button"
              variant="outline"
              aria-describedby={`waiting-${editor.draftId}`}
              onClick={() => resume(editor)}
            >
              Продължи започнатата
            </Button>
          </div>
        ))}

      {phase.name === "source" && (
        <SourceStep
          tab={tab}
          onTabChange={setTab}
          url={url}
          onUrlChange={(v) => {
            setUrl(v);
            if (error?.kind === "link") setError(null);
          }}
          text={text}
          onTextChange={setText}
          photo={photo}
          onPhotoChange={changePhoto}
          textContextUrl={textContextUrl}
          onTextContextUrlChange={setTextContextUrl}
          error={error}
          cooldown={cooldown}
          onImport={runImport}
        />
      )}

      {phase.name === "working" && (
        <WorkingState
          key={`${phase.kind}-${phase.stage}`}
          kind={phase.kind}
          stage={phase.stage}
          onCancel={cancel}
        />
      )}

      {phase.name === "review" && (
        <ReviewStep
          editor={phase.editor}
          onChange={(editor) => setPhase({ name: "review", editor })}
          onSent={(isSent) =>
            setPhase((now) => (now.name === "review" ? { ...now, editor: { ...now.editor, isSent } } : now))
          }
          onStartOver={startOver}
          onSaved={() => {
            saved.current = true;
            clearSession();
            if (waiting.length > 0) {
              saveSession({ tab: "link", url: "", text: "", textContextUrl: null, editor: null, waiting });
            }
          }}
        />
      )}
    </div>
  );
}
