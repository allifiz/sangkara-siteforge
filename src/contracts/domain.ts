import { z } from "zod";

import { id } from "./primitives";

export { id } from "./primitives";
export { analysis, type Analysis } from "./analysis";
export { concept, conceptSet, type Concept, type ConceptSet } from "./design";
export const projectRole = z.enum(["staff", "client"]);
export const projectInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("website"),
    url: z.url({ protocol: /^https?$/ }).max(2048),
  }),
  z.object({
    kind: z.literal("manual"),
    description: z.string().trim().min(1).max(10000),
  }),
]);
export const createProject = z.object({
  name: z.string().trim().min(1).max(200),
  input: projectInput,
});
export const projectSummary = createProject.extend({
  id,
  createdAt: z.iso.datetime(),
  sourceVersion: z.number().int().positive(),
});

export type ProjectRole = z.infer<typeof projectRole>;
export type CreateProject = z.infer<typeof createProject>;
export type ProjectSummary = z.infer<typeof projectSummary>;
