import type { PreviewRendererInput } from "../../contracts/preview";

type Spec = PreviewRendererInput["specification"];
const fonts = {
  "system-serif": "Georgia, 'Times New Roman', serif",
  "system-sans": "system-ui, sans-serif",
  "system-mono": "ui-monospace, monospace",
};

export function previewStyles(spec: Spec) {
  const { heading, body } = spec.typography;
  const { background, surface, text, accent, onAccent } = spec.palette;
  const { contentMaxWidthPx, sectionGapRem } = spec.composition;
  const viewportRules = ({
    columns,
    gapRem,
    navigation,
  }: Spec["responsive"]["mobile"]) => `
    :root { --columns: ${columns}; --gap: ${gapRem}rem; }
    .expanded { display: ${navigation === "expanded" ? "flex" : "none"}; }
    .collapsed { display: ${navigation === "collapsed" ? "block" : "none"}; }
  `;
  return `
:root {
  --background: ${background}; --surface: ${surface}; --text: ${text};
  --accent: ${accent}; --on-accent: ${onAccent}; --width: ${contentMaxWidthPx}px;
  --gutter: clamp(1rem, 5vw, 5rem); --section-gap: ${sectionGapRem}rem;
}
* { box-sizing: border-box; }
body { margin: 0; color: var(--text); background: var(--background);
  font: ${body.weight} ${body.sizeRem}rem/1.55 ${fonts[body.family]};
  overflow-wrap: anywhere; }
h1, h2 { font-family: ${fonts[heading.family]}; font-weight: ${heading.weight};
  line-height: 1.04; margin: 0; }
h1 { font-size: clamp(2rem, 8vw, ${heading.sizeRem}rem); letter-spacing: -.048em; }
h2 { font-size: clamp(1.6rem, 4.5vw, ${heading.sizeRem * 0.58}rem);
  letter-spacing: -.025em; }
p { max-inline-size: 65ch; margin: 1rem 0 0; white-space: pre-wrap; }
a { color: inherit; text-underline-offset: .22em; }
a:focus-visible, summary:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; }
.frame { width: min(100%, var(--width)); margin-inline: auto; padding-inline: var(--gutter); }
.masthead { display: flex; flex-wrap: wrap; align-items: baseline; gap: .75rem 2rem;
  justify-content: space-between; padding-block: 1rem; }
.brand { font-weight: 700; }
nav { min-width: 0; }
nav ul { list-style: none; margin: 0; padding: 0; }
.expanded { flex-wrap: wrap; gap: .25rem 1rem; }
.collapsed li { margin-block: .5rem; }
summary { cursor: pointer; }
.cover { position: relative; padding-block: clamp(2.5rem, 8vw, 8rem); }
.cover-copy, .section-copy { min-width: 0; }
.cover-copy p { font-size: 1.08em; }
.cover-media, .section-media { display: grid; gap: var(--gap); min-width: 0; }
.cover-media { margin-block-start: clamp(1.5rem, 4vw, 3.5rem); }
figure { margin: 0; min-width: 0; }
figure img { display: block; width: 100%; height: auto; aspect-ratio: 4 / 3;
  object-fit: cover; background: var(--surface); }
.sections { padding-block: var(--section-gap); display: grid; gap: var(--section-gap); }
.panel { min-width: 0; padding: clamp(1rem, 4vw, 3rem); }
.panel .section-media { margin-block-start: var(--gap); }
.grid .section-media, .grid .offerings { display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); gap: var(--gap); }
.offerings { list-style: none; padding: 0; margin: 1.25rem 0 0; }
.offerings li { padding: .75rem .85rem; background: var(--surface); }
.stack .offerings li + li { margin-block-start: .25rem; }
.footer { padding-block: 1.5rem; border-block-start: 1px solid currentColor; }
.centered .cover { text-align: center; }
.centered .cover-copy { max-width: 52rem; margin-inline: auto; }
.centered .cover p { margin-inline: auto; }
.centered .cover-copy::before { content: ""; display: block; margin: 0 auto 1.4rem;
  width: 1.15rem; aspect-ratio: 1; border: 1px solid var(--accent); transform: rotate(45deg); }
.centered .cover img { aspect-ratio: 16 / 8; }
.centered .stack .section-copy { max-width: 42rem; margin-inline: auto; }
.hero-split .cover { background: var(--surface); }
.hero-split .cover-inner { display: grid; grid-template-columns: minmax(0, 1fr); align-items: center; gap: var(--gap); }
.hero-split .cover-media { margin: 0; }
.hero-split .cover-media img { aspect-ratio: 1; }
.hero-split .cover-copy::before { content: ""; display: block; width: 3rem; height: .5rem;
  background: var(--accent); margin-block-end: 1.5rem; }
.hero-split .panel { background: var(--surface); }
.hero-split .offerings li { background: var(--background); }
.full-bleed .cover { padding: 0; background: var(--surface); }
.full-bleed .cover-inner { display: grid; grid-template-columns: minmax(0, 1fr); }
.full-bleed .cover-copy { background: var(--accent); color: var(--on-accent);
  padding: clamp(1.25rem, 4vw, 4rem); margin: clamp(1rem, 5vw, 5rem); z-index: 1; }
.full-bleed .cover-media { margin: 0; grid-row: 1; }
.full-bleed .cover-media img { aspect-ratio: 16 / 10; }
.full-bleed .cover-media.deco { min-height: 13rem; }
.full-bleed .panel:nth-child(even) { background: var(--surface); }
.deco { min-height: 12rem; aspect-ratio: 2; background:
  repeating-radial-gradient(ellipse at 75% 100%, transparent 0 14px, var(--accent) 15px 16px, transparent 17px 30px),
  var(--surface); }
.hero-split .deco { aspect-ratio: 1; background:
  linear-gradient(135deg, transparent 50%, var(--accent) 50% 70%, transparent 70%),
  repeating-linear-gradient(90deg, var(--background) 0 1px, var(--surface) 1px 20px); }
.divider .panel { border-block-start: 1px solid var(--accent); }
.border .panel, .border figure { border: 1px solid var(--accent); }
.rounded-corners .panel, .rounded-corners figure, .rounded-corners .deco { border-radius: 1rem; overflow: clip; }
.shadow .cover-copy, .shadow .panel figure { box-shadow: 0 1rem 2rem #0004; }
${viewportRules(spec.responsive.mobile)}
@media (min-width: 768px) {
  ${viewportRules(spec.responsive.tablet)}
  .hero-split .cover-inner, .panel.split.has-media { display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--gap); align-items: center; }
  .panel.split .section-media { margin: 0; }
  .full-bleed .cover-inner { align-items: end; grid-template-columns: repeat(12, minmax(0, 1fr)); }
  .full-bleed .cover-copy { grid-area: 1 / 1 / 2 / 8; }
  .full-bleed .cover-media { grid-area: 1 / 1 / 2 / -1; }
  .full-bleed .cover-media img { max-height: 78svh; }
  .full-bleed .panel.split:nth-child(even) .section-media { grid-column: 1; grid-row: 1; }
  .full-bleed .panel.split:nth-child(even) .section-copy { grid-column: 2; grid-row: 1; }
}
@media (min-width: 1024px) { ${viewportRules(spec.responsive.desktop)} }
`;
}
