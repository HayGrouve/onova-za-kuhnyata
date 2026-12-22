"use client";

import { useEffect } from "react";
import { useMutation } from "convex/react";
import { useUser } from "@clerk/nextjs";
import { api } from "../convex/_generated/api";

/** Keeps the Convex profile in step with the Clerk user. */
export function UserSync() {
  const { user } = useUser();
  const storeUser = useMutation(api.users.store);

  useEffect(() => {
    if (user) void storeUser();
  }, [user, storeUser]);

  return null;
}
