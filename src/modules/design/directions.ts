import type { Concept } from "../../contracts/design";

type Spec = Concept["specification"];
type Palette = Spec["palette"];
type Layout = Spec["sections"][number]["layout"];
export const directions = ["editorial", "studio", "immersive"] as const;
export type Direction = (typeof directions)[number];

const palette = (
  background: string,
  surface: string,
  text: string,
  accent: string,
  onAccent = "#ffffff",
): Palette => ({ background, surface, text, accent, onAccent });

const industries = {
  hospitality: {
    subject: "A quiet arrival, with generous space for rooms and amenities",
    labels: ["The Guest Journal", "The Concierge", "The Retreat"],
    palettes: [
      palette("#f8f4e7", "#ece4cf", "#26281e", "#415538"),
      palette("#f1eee7", "#ffffff", "#29241d", "#754b31"),
      palette("#172624", "#253a35", "#f5f0e2", "#e9bb7e", "#172624"),
    ],
  },
  catering: {
    subject: "A menu-led rhythm with room for dish and table photography",
    labels: ["The Menu Book", "The Tasting Counter", "The Banquet"],
    palettes: [
      palette("#fff7e9", "#f5e6ce", "#322318", "#892b2b"),
      palette("#fffbf1", "#f7edcf", "#302510", "#77500c"),
      palette("#35191b", "#4b2929", "#fff0d7", "#f7bd87", "#35191b"),
    ],
  },
  wedding: {
    subject: "An invitation-like pace with space for ceremony and celebration",
    labels: ["The Invitation", "The Planning Atelier", "The Ceremony"],
    palettes: [
      palette("#fff7f3", "#f4e5e4", "#392629", "#853f59"),
      palette("#fbf6f0", "#f0e8e0", "#382a25", "#714d3e"),
      palette("#302334", "#45334a", "#fbeff7", "#edc5d8", "#302334"),
    ],
  },
  travel: {
    subject: "An itinerary-led composition with space for destination views",
    labels: ["The Field Guide", "The Trip Desk", "The Horizon"],
    palettes: [
      palette("#f5f7df", "#e7edcf", "#213226", "#315849"),
      palette("#edf5f1", "#dcece5", "#14342d", "#17604f"),
      palette("#16252e", "#253c47", "#f4f5df", "#e3e993", "#16252e"),
    ],
  },
  laundry: {
    subject:
      "A clear service hierarchy with compact spacing for practical details",
    labels: ["The Care Guide", "The Service Counter", "The Wash House"],
    palettes: [
      palette("#f1f9ff", "#dfedf8", "#162d43", "#224f80"),
      palette("#ecfaf9", "#d6efed", "#122f36", "#14586e"),
      palette("#132a40", "#203d55", "#eaf7ff", "#91e4e2", "#132a40"),
    ],
  },
  education: {
    subject: "A prospectus rhythm with space for programs and study imagery",
    labels: ["The Prospectus", "The Learning Desk", "The Campus"],
    palettes: [
      palette("#fbf6e5", "#efe7cc", "#26273a", "#424586"),
      palette("#f1f0fd", "#e1def8", "#26234a", "#54429c"),
      palette("#25233f", "#383453", "#f8f2ff", "#f4d583", "#25233f"),
    ],
  },
  general: {
    subject: "A clear progression from introduction to practical information",
    labels: ["The Journal", "The Studio", "The Showcase"],
    palettes: [
      palette("#faf4e9", "#eee5d6", "#28241e", "#744431"),
      palette("#f1f5f8", "#dfeaf1", "#1a2d41", "#22567a"),
      palette("#202233", "#32344b", "#f7f1ff", "#eed194", "#202233"),
    ],
  },
};

export function industryFor(value = "") {
  if (/hotel|hospitality|resort|villa|penginapan|homestay/i.test(value))
    return "hospitality";
  if (/cater|katering|food service/i.test(value)) return "catering";
  if (/weddi?ng|pernikahan|bridal/i.test(value)) return "wedding";
  if (/travel|wisata|tour/i.test(value)) return "travel";
  if (/laundry|laundromat|binatu/i.test(value)) return "laundry";
  if (/educat|school|universit|sekolah|pendidikan|training|kursus/i.test(value))
    return "education";
  return "general";
}

type Style = Pick<
  Spec,
  "composition" | "ornaments" | "responsive" | "typography"
> & {
  description: string;
  layouts: Record<"default" | "offerings" | "gallery", Layout>;
};

const viewport = (
  columns: number,
  gapRem: number,
  navigation: "expanded" | "collapsed" = "expanded",
) => ({ columns, gapRem, navigation });
const font = (
  family: Spec["typography"]["heading"]["family"],
  weight: number,
  sizeRem: number,
) => ({ family, weight, sizeRem });

const styles: Record<Direction, Style> = {
  editorial: {
    description:
      "A centered serif opening, ruled dividers and a narrow reading column.",
    composition: {
      hero: "centered",
      contentMaxWidthPx: 1024,
      sectionGapRem: 5,
    },
    ornaments: ["divider"],
    typography: {
      heading: font("system-serif", 400, 5.5),
      body: font("system-serif", 400, 1.125),
    },
    responsive: {
      mobile: viewport(1, 1, "collapsed"),
      tablet: viewport(2, 1.5),
      desktop: viewport(2, 2),
    },
    layouts: { default: "stack", offerings: "stack", gallery: "grid" },
  },
  studio: {
    description:
      "A split opening, geometric sans-serif display and compact framed panels.",
    composition: { hero: "split", contentMaxWidthPx: 1280, sectionGapRem: 2 },
    ornaments: ["border", "rounded-corners"],
    typography: {
      heading: font("system-sans", 800, 4.75),
      body: font("system-sans", 400, 1),
    },
    responsive: {
      mobile: viewport(1, 0.75, "collapsed"),
      tablet: viewport(2, 1),
      desktop: viewport(3, 1.25),
    },
    layouts: { default: "split", offerings: "grid", gallery: "grid" },
  },
  immersive: {
    description:
      "A full-width image opening, offset copy and cinematic alternating bands.",
    composition: {
      hero: "full-bleed",
      contentMaxWidthPx: 1440,
      sectionGapRem: 0.5,
    },
    ornaments: ["shadow"],
    typography: {
      heading: font("system-serif", 700, 6.75),
      body: font("system-sans", 400, 1.125),
    },
    responsive: {
      mobile: viewport(1, 1, "collapsed"),
      tablet: viewport(2, 2, "collapsed"),
      desktop: viewport(4, 2.5),
    },
    layouts: { default: "split", offerings: "grid", gallery: "stack" },
  },
};

export function designFor(
  industry: keyof typeof industries,
  direction: Direction,
) {
  const { layouts, description, composition, typography, ...style } =
    styles[direction];
  const { subject, labels, palettes } = industries[industry];
  const index = directions.indexOf(direction);
  return {
    name: labels[index],
    specification: {
      ...style,
      composition: {
        ...composition,
        sectionGapRem:
          industry === "laundry"
            ? Math.max(0.5, composition.sectionGapRem * 0.65)
            : composition.sectionGapRem,
        contentMaxWidthPx:
          industry === "wedding" && direction === "editorial"
            ? 860
            : composition.contentMaxWidthPx,
      },
      typography:
        industry === "laundry" && direction === "editorial"
          ? { ...typography, body: font("system-sans", 400, 1) }
          : typography,
      palette: palettes[index],
      artDirection: `${description} ${subject}.`,
    },
    layouts,
  };
}
