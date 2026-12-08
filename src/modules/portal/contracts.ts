import { z } from "zod";
import { id } from "@/contracts/domain";
import { feedback, proposalDecision } from "@/contracts/api";
import { approvedPreviewContent } from "@/contracts/preview";

export const proposalBody = z.object({
  title: z.string().trim().min(1).max(200),
  scope: z.string().trim().min(1).max(8000),
  investment: z.string().trim().min(1).max(200),
  timeline: z.string().trim().min(1).max(200),
});

const version = z.number().int().positive().max(2147483647);
export const actions = {
  selection: z.object({ conceptId: id }),
  revisions: feedback,
  decision: proposalDecision.extend({
    proposalId: id,
    expectedVersion: version,
  }),
  draft: z.object({ body: proposalBody }),
  edit: z.object({
    proposalId: id,
    expectedVersion: version,
    body: proposalBody,
  }),
  send: z.object({ proposalId: id, expectedVersion: version }),
  approveContent: z.object({
    content: approvedPreviewContent,
    permissionsVerified: z.literal(true),
  }),
  release: z.object({ previewId: id }),
  revoke: z.object({ previewId: id }),
  resolve: z.object({ revisionId: id }),
};

export type ProposalBody = z.infer<typeof proposalBody>;
export type Proposal = {
  id: string;
  version: number;
  body: ProposalBody;
  state: "draft" | "sent" | "approved" | "declined";
  decidedAt: string | null;
};

export type ReleasedConcept = {
  id: string;
  name: string;
  direction: string;
  previewUrl: string;
};

export type PortalProject = {
  id: string;
  name: string;
  role: "staff" | "client";
  concepts: ReleasedConcept[];
  selection: string | null;
  revisions: {
    id: string;
    conceptId: string;
    message: string;
    state: "open" | "resolved";
    createdAt: string;
  }[];
  proposal: Proposal | null;
  decisionsEnabled: boolean;
  staff?: {
    proposals: Proposal[];
    previews: {
      id: string;
      name: string;
      released: boolean;
      published: boolean;
    }[];
  };
};
