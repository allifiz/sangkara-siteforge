import type { NextConfig } from "next";
import { parseEnv } from "./src/server/env-schema";

parseEnv(process.env);

const config: NextConfig = { serverExternalPackages: ["@electric-sql/pglite"] };

export default config;
