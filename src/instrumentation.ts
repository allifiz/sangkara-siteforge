import { parseEnv } from "./server/env-schema";

export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") parseEnv(process.env);
}
