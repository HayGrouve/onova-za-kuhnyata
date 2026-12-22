"use client";

// The timers on screen: a row under cook mode's header, and one line above
// the tab bar everywhere else.
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import { BellRing, Pause, Play, Plus, Timer as TimerIcon, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/recipe-text";
import { cn } from "@/lib/utils";
import { mostUrgent, remainingSeconds, timerHref, type CookTimer } from "@/lib/cook-timers";
import { CookLink } from "./CookLink";
import { cookTimers, useCookTimers } from "./timer-store";

// --- Tray -------------------------------------------------------------------

function TimerCard({ timer, now, recipeId }: { timer: CookTimer; now: number; recipeId: string }) {
  const left = remainingSeconds(timer, now);
  const done = timer.status === "done";
  const paused = timer.status === "paused";
  const words = (
    <>
      <span className={cn("block truncate text-xs", !done && "text-muted-foreground")}>
        {timer.recipeId !== recipeId && `${timer.recipeTitle}: `}
        {timer.label}
      </span>
      <span className={cn("block text-lg font-semibold leading-tight", !done && "font-mono tabular-nums", paused && "opacity-60")}>
        {done ? "Готово!" : formatDuration(left)}
      </span>
    </>
  );
  return (
    <div
      role="status"
      aria-live={done ? "assertive" : "off"}
      className={cn(
        "flex w-full min-w-0 items-center rounded-lg border bg-card py-1 pl-3 pr-1 shadow-sm sm:w-84",
        // Only the bell moves: fading the card would take the words with it
        done && "border-primary bg-primary text-primary-foreground ring-3 ring-primary/30"
      )}
    >
      {done ? <BellRing className="h-4 w-4 shrink-0 motion-safe:animate-bounce" /> : <TimerIcon className="h-4 w-4 shrink-0 text-muted-foreground" />}
      {timer.recipeId === recipeId ? (
        <div className="ml-2 min-w-0 flex-1">{words}</div>
      ) : (
        <CookLink
          href={timerHref(timer)}
          className="ml-2 flex min-w-0 flex-1 flex-col justify-center underline-offset-2 hover:underline touch:min-h-11"
        >
          {words}
        </CookLink>
      )}
      {!done &&
        (paused ? (
          <Button variant="ghost" size="icon" className="size-11" onClick={() => cookTimers.resume(timer.id)} aria-label={`Продължи ${timer.label}`}>
            <Play className="h-4 w-4 fill-current" />
          </Button>
        ) : (
          <Button variant="ghost" size="icon" className="size-11" onClick={() => cookTimers.pause(timer.id)} aria-label={`Пауза ${timer.label}`}>
            <Pause className="h-4 w-4 fill-current" />
          </Button>
        ))}
      <Button
        variant="ghost"
        size="sm"
        className={cn("h-11 px-2 text-xs has-[>svg]:px-2", done && "hover:bg-primary-foreground/15 hover:text-primary-foreground")}
        onClick={() => cookTimers.addMinute(timer.id)}
        aria-label={`Още минута за ${timer.label}`}
      >
        <Plus className="h-3 w-3" />1&nbsp;мин
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className={cn("size-11", done && "hover:bg-primary-foreground/15 hover:text-primary-foreground")}
        onClick={() => cookTimers.dismiss(timer.id)}
        aria-label={`Махни ${timer.label}`}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

/** All timers, one under another on phones. Ones from another recipe lead back to it. */
export function TimerTray({ recipeId, className }: { recipeId: string; className?: string }) {
  const { timers, now } = useCookTimers();
  if (timers.length === 0) return null;
  return (
    <div data-no-swipe className={className}>
      {timers.map((t) => (
        <TimerCard key={t.id} timer={t} now={now} recipeId={recipeId} />
      ))}
    </div>
  );
}

// --- Bar --------------------------------------------------------------------

/**
 * Outside cook mode, the timer that rings next (or has rung), above the tab
 * bar. Tapping it goes back to the step it belongs to.
 */
export function CookTimerBar() {
  const pathname = usePathname();
  const { timers, now } = useCookTimers();
  const { isLoaded, isSignedIn } = useAuth();
  const signedOut = isLoaded && !isSignedIn;

  // The next person on this device shouldn't inherit them
  useEffect(() => {
    if (signedOut && timers.length > 0) cookTimers.clear();
  }, [signedOut, timers.length]);

  const timer = mostUrgent(timers);
  if (!timer || signedOut || pathname.endsWith("/cook")) return null;

  const done = timer.status === "done";
  const time = done ? "Готово!" : formatDuration(remainingSeconds(timer, now));
  const others = timers.length - 1;

  return (
    <section
      aria-label="Таймери"
      data-timer-bar
      className={cn(
        "fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 flex h-14 items-center border-t bg-card shadow-sm print:hidden",
        "md:inset-x-auto md:bottom-4 md:right-4 md:w-96 md:rounded-xl md:border md:shadow-lg",
        done && "border-primary bg-primary text-primary-foreground"
      )}
    >
      <CookLink
        href={timerHref(timer)}
        className="flex h-full min-w-0 flex-1 items-center gap-3 px-4 outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50"
      >
        {done ? (
          <BellRing className="size-5 shrink-0 motion-safe:animate-bounce" />
        ) : (
          <TimerIcon className="size-5 shrink-0 text-primary" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{timer.label}</span>
          <span className={cn("block truncate text-xs", !done && "text-muted-foreground")}>
            {timer.recipeTitle}
            {others > 0 && ` · и още ${others}`}
          </span>
        </span>
        <span className={cn("shrink-0 text-lg font-semibold", !done && "font-mono tabular-nums")}>
          {time}
          {timer.status === "paused" && <span className="sr-only">, на пауза</span>}
        </span>
      </CookLink>
      {done && (
        <Button
          variant="ghost"
          size="icon"
          className="mr-1.5 size-11 hover:bg-primary-foreground/15 hover:text-primary-foreground"
          onClick={() => cookTimers.dismiss(timer.id)}
          aria-label={`Махни ${timer.label}`}
        >
          <X />
        </Button>
      )}
      {/* The countdown itself would be read out every second */}
      <span className="sr-only" role="status">
        {done ? `${timer.label}: готово` : ""}
      </span>
    </section>
  );
}
