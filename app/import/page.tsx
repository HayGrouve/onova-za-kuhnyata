// Recipe import. Accepts ?url= or ?text= to prefill the source, so it can back
// a share target later.
import type { Metadata } from "next";
import { SmartImport } from "@/components/import/SmartImport";

export const metadata: Metadata = {
  title: "Добави рецепта от линк или снимка",
};

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{ url?: string | string[]; text?: string | string[] }>;
}) {
  const params = await searchParams;
  const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);

  // Android's share sheet puts the link inside the text: "Мусака https://..."
  const text = first(params.text);
  const url = first(params.url) || text?.match(/https?:\/\/\S+/)?.[0];

  return (
    <div className="container mx-auto max-w-3xl px-4 pb-16 pt-6 md:pt-10">
      <SmartImport initialUrl={url} initialText={url ? undefined : text} />
    </div>
  );
}
