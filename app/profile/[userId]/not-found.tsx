import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ProfileNotFound() {
  return (
    <div className="container mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="font-display text-2xl font-bold">Няма такъв готвач</h1>
      <p className="mt-2 text-muted-foreground">Страницата не съществува или е изтрита.</p>
      <Button asChild variant="outline" className="mt-6">
        <Link href="/">
          <ArrowLeft /> Към рецептите
        </Link>
      </Button>
    </div>
  );
}
