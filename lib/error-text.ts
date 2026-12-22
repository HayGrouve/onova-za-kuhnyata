import { ConvexError } from "convex/values";

/** What to tell the person: the server's own words when it has some, else what to try. */
export function errorText(error: unknown, otherwise = "Провери връзката и опитай пак."): string {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return otherwise;
}
