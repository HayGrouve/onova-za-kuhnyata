"use client";

// Last resort: the layout itself failed, so there are no styles, fonts or
// providers to lean on. Everything here is inline.
import { useEffect } from "react";

const button = {
  display: "inline-block",
  margin: "0 4px",
  padding: "12px 20px",
  borderRadius: 999,
  border: "1px solid currentColor",
  background: "transparent",
  color: "inherit",
  font: "inherit",
  textDecoration: "none",
  cursor: "pointer",
} as const;

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);

  return (
    <html lang="bg" style={{ colorScheme: "light dark" }}>
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif" }}>
        <title>Нещо се обърка | Онова за кухнята</title>
        <main style={{ maxWidth: 420, margin: "0 auto", padding: "96px 16px", textAlign: "center" }}>
          <h1 style={{ fontSize: 24 }}>Нещо се обърка</h1>
          <p>Рецептите ти са на мястото си. Опитай пак или се върни в началото.</p>
          <p style={{ marginTop: 24 }}>
            <button type="button" onClick={reset} style={button}>
              Опитай пак
            </button>
            {/* A full load on purpose: the app that would navigate just broke */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={button}>
              Към рецептите
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
