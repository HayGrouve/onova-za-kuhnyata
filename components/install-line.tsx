"use client";

import { useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { answerInstallOffer, install, installOffered, installWay, subscribeInstall } from "@/lib/install-offer";
import { InstallDialog } from "./install-dialog";

/** One line on home after the first saved recipe, until it's answered. */
export function InstallLine() {
  const offered = useSyncExternalStore(subscribeInstall, installOffered, () => false);
  const [showSteps, setShowSteps] = useState(false);
  if (!offered && !showSteps) return null;

  const accept = () => {
    // Without a connection the steps may not open, and then the offer stays
    if (installWay() === "ios") return setShowSteps(true);
    install();
    answerInstallOffer();
  };

  return (
    <>
      {offered && (
        <div className="mb-6 flex items-center gap-1 rounded-2xl bg-muted py-1.5 pl-4 pr-1.5 text-sm">
          <p className="flex-1">Сложи Кухнята на началния екран.</p>
          <Button variant="outline" className="h-11" onClick={accept}>
            Инсталирай
          </Button>
          <Button variant="ghost" size="icon" className="size-11" onClick={answerInstallOffer} aria-label="Не сега">
            <X />
          </Button>
        </div>
      )}
      <InstallDialog
        open={showSteps}
        onOpenChange={setShowSteps}
        isIOS
        onInstall={install}
        onLoaded={answerInstallOffer}
      />
    </>
  );
}
