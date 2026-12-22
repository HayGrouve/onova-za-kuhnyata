"use client";

// Smart Import: pick a source (link, text or photo).
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Camera,
  ClipboardPaste,
  ExternalLink,
  ImageIcon,
  Link2,
  Sparkles,
  TextQuote,
  Timer,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn, hasFinePointer } from "@/lib/utils";
import { sourceHost } from "@/lib/source-url";
import { EXAMPLE_CAPTION, looksLikeUrl, suggestsPastingText, type SourceKind } from "./lib";

export type SourceError = { kind: SourceKind; message: string };

type Props = {
  tab: SourceKind;
  onTabChange: (tab: SourceKind) => void;
  url: string;
  onUrlChange: (url: string) => void;
  text: string;
  onTextChange: (text: string) => void;
  photo: { file: File; previewUrl: string } | null;
  onPhotoChange: (file: File | null) => void;
  /** Link the user couldn't import and is now pasting as text. */
  textContextUrl: string | null;
  onTextContextUrlChange: (url: string | null) => void;
  error: SourceError | null;
  /** Seconds until each AI import can run again. */
  cooldown: Record<SourceKind, number>;
  onImport: (kind: SourceKind) => void;
};

export function SourceStep(props: Props) {
  const { tab, onTabChange } = props;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-4 shadow-xs md:p-6">
        <Tabs value={tab} onValueChange={(v) => onTabChange(v as SourceKind)}>
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="link" className="gap-1.5">
              <Link2 className="h-4 w-4" /> Линк
            </TabsTrigger>
            <TabsTrigger value="text" className="gap-1.5">
              <TextQuote className="h-4 w-4" /> Текст
            </TabsTrigger>
            <TabsTrigger value="photo" className="gap-1.5">
              <Camera className="h-4 w-4" /> Снимка
            </TabsTrigger>
          </TabsList>

          <TabsContent value="link" className="mt-4">
            <LinkSource {...props} />
          </TabsContent>
          <TabsContent value="text" className="mt-4">
            <TextSource {...props} />
          </TabsContent>
          <TabsContent value="photo" className="mt-4">
            <PhotoSource {...props} />
          </TabsContent>
        </Tabs>
      </div>

      <p className="text-center text-sm text-muted-foreground">
        Нямаш откъде?{" "}
        <Link href="/create" className="font-medium text-foreground underline-offset-4 hover:underline">
          Напиши я
        </Link>
      </p>
    </div>
  );
}

// --- Link --------------------------------------------------------------------

/** Focus on mount, but only with a mouse: on phones it would pop the keyboard over the page. */
function useDesktopAutoFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (hasFinePointer()) ref.current?.focus();
  }, []);
  return ref;
}

function LinkSource({ url, onUrlChange, onTextChange, onTabChange, onTextContextUrlChange, error, onImport }: Props) {
  const inputRef = useDesktopAutoFocus<HTMLInputElement>();
  const [empty, setEmpty] = useState(false);

  const pasteFromClipboard = async () => {
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) return;
      if (looksLikeUrl(clip)) {
        onUrlChange(clip);
      } else if (clip.length > 40) {
        // Not a link, but it could be the recipe itself
        onTextChange(clip);
        onTabChange("text");
        toast("Това прилича на текст на рецепта, затова е в „Текст“.");
      } else {
        onUrlChange(clip);
      }
    } catch {
      // Clipboard permission denied or unsupported: the input still works
    }
  };

  const linkError = error?.kind === "link" ? error : null;
  const canPasteText = linkError && suggestsPastingText(linkError.message) && url.trim();

  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (url.trim()) return onImport("link");
        setEmpty(true);
        inputRef.current?.focus();
      }}
    >
      <div className="flex gap-2">
        <Input
          ref={inputRef}
          type="url"
          inputMode="url"
          name="url"
          autoComplete="off"
          spellCheck={false}
          value={url}
          onChange={(e) => {
            setEmpty(false);
            onUrlChange(e.target.value);
          }}
          placeholder="https://…"
          aria-label="Линк към рецептата"
          aria-invalid={empty || undefined}
          aria-describedby={empty ? "link-empty" : undefined}
        />
        <Button
          type="button"
          variant="outline"
          className="shrink-0"
          onClick={pasteFromClipboard}
          aria-label="Постави линк"
        >
          <ClipboardPaste className="h-4 w-4" />
          <span className="hidden sm:inline">Постави</span>
        </Button>
      </div>
      {empty && (
        <p id="link-empty" className="text-sm text-destructive">
          Първо постави линк към рецепта.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Става с повечето сайтове за рецепти. Линкове от Instagram и TikTok стават, когато рецептата е в описанието.
      </p>

      {linkError && (
        <ErrorCallout message={linkError.message}>
          {canPasteText && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onTextContextUrlChange(url.trim());
                onTabChange("text");
              }}
            >
              <TextQuote className="h-4 w-4" /> Постави текста
            </Button>
          )}
        </ErrorCallout>
      )}

      <Button type="submit" className="w-full">
        Добави <ArrowRight className="h-4 w-4" />
      </Button>
    </form>
  );
}

// --- Text --------------------------------------------------------------------

function TextSource({ text, onTextChange, textContextUrl, onTextContextUrlChange, error, cooldown, onImport }: Props) {
  const wait = cooldown.text;
  const textError = error?.kind === "text" ? error : null;
  const textareaRef = useDesktopAutoFocus<HTMLTextAreaElement>();
  const [empty, setEmpty] = useState(false);

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (wait) return;
        if (text.trim()) return onImport("text");
        setEmpty(true);
        textareaRef.current?.focus();
      }}
    >
      {textContextUrl && (
        <div className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-sm">
          <p className="min-w-0 flex-1">
            Отвори{" "}
            <a
              href={textContextUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
            >
              {sourceHost(textContextUrl)} <ExternalLink className="h-3 w-3" />
            </a>
            , копирай съставките и стъпките и ги постави отдолу.
          </p>
          <button
            type="button"
            aria-label="Скрий съвета"
            className="-m-1 grid place-items-center rounded-full p-1 text-muted-foreground hover:bg-foreground/10 hover:text-foreground touch:-m-3 touch:size-11"
            onClick={() => onTextContextUrlChange(null)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <Textarea
        ref={textareaRef}
        name="text"
        value={text}
        onChange={(e) => {
          setEmpty(false);
          onTextChange(e.target.value);
        }}
        placeholder="Постави рецепта от съобщение, бележка или описание…"
        aria-label="Текст на рецептата"
        aria-invalid={empty || undefined}
        aria-describedby={empty ? "text-empty" : undefined}
        className="min-h-44 max-h-[50vh]"
      />
      {empty && (
        <p id="text-empty" className="text-sm text-destructive">
          Първо постави текста на рецептата или пробвай примера.
        </p>
      )}
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>AI го подрежда на съставки и стъпки.</span>
        {!text.trim() && (
          <button
            type="button"
            className="shrink-0 font-medium text-primary hover:underline touch:-my-2 touch:min-h-11"
            onClick={() => {
              // The example isn't from the blocked link, so don't credit it
              onTextContextUrlChange(null);
              onTextChange(EXAMPLE_CAPTION);
            }}
          >
            Пробвай пример
          </button>
        )}
      </div>

      {textError && <ErrorCallout message={textError.message} />}

      <ImportButton wait={wait} label="Прочети рецептата" />
    </form>
  );
}

// --- Photo -------------------------------------------------------------------

function PhotoSource({ photo, onPhotoChange, error, cooldown, onImport }: Props) {
  const libraryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const wait = cooldown.photo;
  const photoError = error?.kind === "photo" ? error : null;

  const pick = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Това не е снимка. Избери снимка.");
      return;
    }
    onPhotoChange(file);
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (photo && !wait) onImport("photo");
      }}
    >
      <input
        ref={libraryRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {photo ? (
        <div className="relative overflow-hidden rounded-lg border bg-muted/40">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img src={photo.previewUrl} alt="Избраната снимка на рецепта" className="mx-auto h-80 w-full object-contain" />
          <div className="absolute right-2 top-2 flex gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => libraryRef.current?.click()}>
              Смени
            </Button>
            <Button
              type="button"
              size="icon"
              variant="secondary"
              aria-label="Махни снимката"
              onClick={() => onPhotoChange(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => libraryRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pick(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-10 text-center transition-colors hover:bg-accent/50",
            dragging && "border-primary bg-primary/5"
          )}
        >
          <ImageIcon className="h-9 w-9 text-muted-foreground" />
          <span className="font-medium">Избери снимка</span>
          <span className="text-xs text-muted-foreground">
            Страница от готварска книга, рецепта на ръка или скрийншот
            <span className="hidden md:inline"> · или я пусни тук</span>
          </span>
        </button>
      )}

      {!photo && (
        <Button type="button" variant="outline" className="w-full md:hidden" onClick={() => cameraRef.current?.click()}>
          <Camera className="h-4 w-4" /> Снимай
        </Button>
      )}

      {photoError && <ErrorCallout message={photoError.message} />}

      {photo && <ImportButton wait={wait} label="Прочети рецептата" />}
    </form>
  );
}

// --- Shared ------------------------------------------------------------------

function ImportButton({ wait, label }: { wait: number; label: string }) {
  return (
    <div className="space-y-1.5">
      {/* Only the rate limit disables it; empty input is explained on submit. */}
      <Button type="submit" className="w-full" disabled={wait > 0}>
        {wait > 0 ? (
          <>
            <Timer className="h-4 w-4" /> Отново след {wait} с
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4" /> {label}
          </>
        )}
      </Button>
      {wait > 0 && (
        <p className="text-center text-xs text-muted-foreground">
          AI чете по една рецепта на 30 секунди.
        </p>
      )}
    </div>
  );
}

function ErrorCallout({ message, children }: { message: string; children?: React.ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1 space-y-2">
        <p>{message}</p>
        {children}
      </div>
    </div>
  );
}
