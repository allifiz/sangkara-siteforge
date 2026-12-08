import { z } from "zod";

export const id = z.uuid();
export const label = z.string().trim().min(1).max(200);
export const text = z.string().trim().min(1).max(4000);
export const webUrl = z.url({ protocol: /^https?$/ }).max(2048);
