import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DraftNoticeBar } from "./DraftNoticeBar";

test("a draft that is back in the form says when its photo has to be added again", () => {
  const fields = { title: "Мусака", description: "", ingredients: [], steps: [], tags: [], isPublic: true };
  const none = () => {};
  const show = (photoLost: boolean, isRestored = true) =>
    renderToStaticMarkup(
      <DraftNoticeBar
        notice={{ draft: { draftId: "d1", fields, savedAt: 0 }, isRestored, isBehind: false }}
        photoLost={photoLost}
        onRestore={none}
        onStartOver={none}
        onDecline={none}
        onDismiss={none}
      />
    );
  expect(show(true)).toContain("Снимката не се пази, добави я пак.");
  expect(show(false)).not.toContain("Снимката");
  expect(show(true, false)).not.toContain("Снимката");
});
