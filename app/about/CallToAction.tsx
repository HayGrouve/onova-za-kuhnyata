"use client";

import Link from "next/link";
import { useConvexAuth } from "convex/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** The static page asks you to sign in; someone who has gets a way to their recipes. */
export function CallToAction() {
  const { isAuthenticated } = useConvexAuth();
  return (
    <>
      {/* Both texts take up the same space, so the page doesn't move when one replaces the other */}
      <div className="grid text-lg mb-8 max-w-xl mx-auto *:[grid-area:1/1]">
        <p className={cn(isAuthenticated && "invisible")}>
          Влез с Акаунта си в онова за и започни своята готварска книга.
        </p>
        <p className={cn(!isAuthenticated && "invisible")}>
          Рецептите ти те чакат. Избери една или добави нова в книгата.
        </p>
      </div>
      <Button asChild size="lg" variant="secondary" className="h-11 font-semibold">
        {isAuthenticated ? <Link href="/?myRecipes=true">Моите рецепти</Link> : <Link href="/sign-in">Вход</Link>}
      </Button>
    </>
  );
}
