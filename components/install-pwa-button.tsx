"use client";

import { useState, useSyncExternalStore } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { install, installWay, subscribeInstall } from "@/lib/install-offer";
import { InstallDialog } from "./install-dialog";

/** Shown only where pressing it does something: iOS gets the steps to follow. */
export function InstallPwaButton(props: Pick<React.ComponentProps<typeof Button>, "variant" | "className">) {
  const way = useSyncExternalStore(subscribeInstall, installWay, () => null);
  const [open, setOpen] = useState(false);
  if (!way) return null;

  return (
    <>
      <Button size="sm" {...props} onClick={() => (way === "ios" ? setOpen(true) : install())}>
        <Download /> Инсталирай
      </Button>
      <InstallDialog open={open} onOpenChange={setOpen} isIOS onInstall={install} />
    </>
  );
}
