import { z } from "zod";

export const id = z.uuid();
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

export const analysis = z.object({
  schemaVersion: z.literal(1),
  identity: z.string(),
  content: z.array(z.string()),
  seo: z.array(z.string()),
  usability: z.array(z.string()),
});

export const concept = z.object({
  id,
  projectId: id,
  name: z.string().trim().min(1),
  layout: z.string().trim().min(1),
  typography: z.string().trim().min(1),
  artDirection: z.string().trim().min(1),
});

export const conceptSet = z
  .tuple([concept, concept, concept])
  .superRefine((items, ctx) => {
    if (
      new Set(items.map((item) => item.id)).size !== 3 ||
      new Set(items.map((item) => item.projectId)).size !== 1
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Expected three unique concepts for one project",
      });
    }
  });

export type ProjectRole = z.infer<typeof projectRole>;
export type CreateProject = z.infer<typeof createProject>;
export type ProjectSummary = z.infer<typeof projectSummary>;
export type Analysis = z.infer<typeof analysis>;
export type Concept = z.infer<typeof concept>;
