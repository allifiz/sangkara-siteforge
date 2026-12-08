import "server-only";
import { parseEnv } from "./env-schema";

export const getEnv = () => parseEnv(process.env);
