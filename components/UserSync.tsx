"use client";

import { useMutation } from "convex/react";
import { api } from "../convex/_generated/api";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useUser } from "@clerk/nextjs";
import { install, installWay, onInstallOffer, subscribeInstall } from "@/lib/install-offer";
import { InstallDialog } from "./install-dialog";

/**
 * Keeps the Convex profile in step with the Clerk user, and offers to install
 * the app once, after the first recipe saved on this device.
 */
export function UserSync() {
  const { user } = useUser();
  const storeUser = useMutation(api.users.store);
  const [open, setOpen] = useState(false);
  const way = useSyncExternalStore(subscribeInstall, installWay, () => null);

  useEffect(() => {
    if (user) void storeUser();
  }, [user, storeUser]);

  useEffect(() => onInstallOffer(() => setOpen(true)), []);

  return (
    <InstallDialog
      open={open && way !== null}
      onOpenChange={setOpen}
      isIOS={way === "ios"}
      onInstall={() => {
        install();
        setOpen(false);
      }}
    />
  );
}
