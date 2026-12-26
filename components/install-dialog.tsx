"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { sayOffline } from "@/hooks/use-online";
import type { InstallSteps } from "./install-steps";

/** The installing steps, whose drawer is loaded the first time they're opened; `onLoaded` tells when. */
export function InstallDialog({
  onLoaded,
  ...props
}: React.ComponentProps<typeof InstallSteps> & { onLoaded?: () => void }) {
  const [loaded, setLoaded] = useState<{ Steps: typeof InstallSteps }>();
  const { open } = props;
  const isWaiting = open && !loaded;
  const show = useEffectEvent((Steps: typeof InstallSteps) => {
    setLoaded({ Steps });
    onLoaded?.();
  });
  const giveUp = useEffectEvent(() => {
    sayOffline();
    props.onOpenChange(false);
  });

  useEffect(() => {
    if (!isWaiting) return;
    let isGone = false;
    import("./install-steps").then(
      ({ InstallSteps }) => !isGone && show(InstallSteps),
      () => !isGone && giveUp()
    );
    return () => {
      isGone = true;
    };
  }, [isWaiting]);

  return loaded ? <loaded.Steps {...props} /> : null;
}
