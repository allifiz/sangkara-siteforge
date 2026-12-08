import type { PortalProject } from "./contracts";

export const demoProject: PortalProject = {
  id: "ee9697fb-ad66-4faa-b450-9ddd44b3a12c",
  name: "Aruna Retreat",
  role: "client",
  concepts: [
    {
      id: "ecde3de9-67a1-45b8-a2c2-401e27f29d0d",
      name: "Wild Stillness",
      direction:
        "An immersive, image-led direction that brings the landscape to the foreground.",
      previewUrl: "/portal/demo/preview/wild-stillness",
    },
    {
      id: "099ed7cd-1565-402d-a168-9cea0889c22e",
      name: "A Slower Rhythm",
      direction:
        "An editorial composition with warm neutrals, generous space, and intimate details.",
      previewUrl: "/portal/demo/preview/a-slower-rhythm",
    },
    {
      id: "2411f84e-d65a-42b2-a480-d1512e6c5bd1",
      name: "Rooted in Bali",
      direction:
        "A grounded palette and bold typography draw attention to place and craftsmanship.",
      previewUrl: "/portal/demo/preview/rooted-in-bali",
    },
  ],
  selection: null,
  revisions: [],
  proposal: {
    id: "2a995a10-9d77-4dc8-a08a-a94cd60ac437",
    version: 1,
    state: "sent",
    decidedAt: null,
    body: {
      title: "Aruna Retreat website",
      scope:
        "A responsive retreat website with accommodation, experiences, and enquiry pages. Includes design refinement, accessibility review, and launch handoff.",
      investment: "IDR 28,000,000",
      timeline: "Four weeks from concept confirmation",
    },
  },
  decisionsEnabled: true,
};
