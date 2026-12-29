import { FileClock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DraftNotice } from "@/hooks/use-recipe-draft";
import type { RecipeDraft } from "@/lib/recipe-drafts";

const when = new Intl.DateTimeFormat("bg-BG", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

function words({ draft, isRestored, isBehind }: DraftNotice) {
  const at = when.format(draft.savedAt);
  if (isRestored) {
    if (draft.recipeId) return `Върнах незапазените ти промени от ${at}.`;
    return draft.isSent
      ? `Върнах рецептата ти от ${at}. Може вече да е запазена. Ако я промениш и запазиш, ще стане отделна рецепта.`
      : `Върнах недовършената ти рецепта от ${at}.`;
  }
  if (!draft.recipeId) {
    const title = draft.fields.title.trim();
    return `Имаш недовършена рецепта от ${at}${title ? `: „${title}“` : ""}.`;
  }
  return isBehind
    ? `Имаш незапазени промени от ${at}, но рецептата е запазвана и след това. Ако ги върнеш и запазиш, ще заменят новото.`
    : `Имаш незапазени промени от ${at}.`;
}

/** Above the recipe form: what was left unsaved here the last time. */
export function DraftNoticeBar({
  notice,
  photoLost,
  onRestore,
  onStartOver,
  onDecline,
  onDismiss,
}: {
  notice: DraftNotice | null;
  photoLost: boolean;
  onRestore: (draft: RecipeDraft) => void;
  onStartOver: () => void;
  onDecline: (notice: DraftNotice) => void;
  onDismiss: () => void;
}) {
  const isNew = !notice?.draft.recipeId;
  return (
    // Always there, so screen readers hear it appear
    <div role="status" className={notice ? "mb-6" : undefined}>
      {notice && (
        <div className="flex items-start gap-2 rounded-lg bg-muted py-1 pl-3 pr-1 text-sm">
          <FileClock className="mt-2.5 size-4 shrink-0" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
            <p className="min-w-0 py-2 break-words">
              {words(notice)}
              {notice.isRestored && photoLost && " Снимката не се пази, добави я пак."}
            </p>
            <div className="flex flex-wrap gap-2 py-1">
              {notice.isRestored ? (
                <Button type="button" variant="outline" size="sm" onClick={onStartOver}>
                  {isNew ? "Започни начисто" : "Изхвърли промените"}
                </Button>
              ) : (
                <>
                  <Button type="button" size="sm" onClick={() => onRestore(notice.draft)}>
                    {isNew ? "Върни я" : "Върни ги"}
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => onDecline(notice)}>
                    {isNew ? "Изхвърли я" : "Изхвърли ги"}
                  </Button>
                </>
              )}
            </div>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onDismiss} aria-label="Скрий съобщението">
            <X />
          </Button>
        </div>
      )}
    </div>
  );
}
