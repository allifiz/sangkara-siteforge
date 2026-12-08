const namedEntities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  copy: "©",
  reg: "®",
  trade: "™",
};

function decode(value: string) {
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, entity: string) => {
      if (!entity.startsWith("#"))
        return Object.hasOwn(namedEntities, entity)
          ? namedEntities[entity]
          : match;
      const hex = entity[1].toLowerCase() === "x";
      const point = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return point > 0 &&
        point <= 0x10ffff &&
        !(point >= 0xd800 && point <= 0xdfff)
        ? String.fromCodePoint(point)
        : "�";
    },
  );
}

export function plain(value: string, length: number) {
  return value
    .replace(/[\u0000-\u001f\u007f]|\s/gu, " ")
    .replace(/ +/g, " ")
    .trim()
    .slice(0, length)
    .trimEnd();
}

export type PageSection = {
  level: number;
  heading: string;
  body: string;
  images: string[];
};
export type Page = {
  title: string;
  language: string;
  meta: Map<string, string>;
  canonical: string;
  sections: PageSection[];
  links: { href: string; label: string }[];
  images: { src: string; alt: string }[];
  jsonLd: unknown[];
  intro: string;
};

const voidTags = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(
    " ",
  ),
);
const rawTags = new Set([
  "script",
  "style",
  "textarea",
  "title",
  "iframe",
  "xmp",
  "noscript",
]);
const suppressed = new Set([
  "head",
  "template",
  "svg",
  "nav",
  "footer",
  "aside",
]);
const blockTags =
  /^(?:article|section|div|main|p|li|ul|ol|br|address|blockquote|h[1-6])$/;

export function parseHtml(html: string): Page {
  const page: Page = {
    title: "",
    language: "",
    meta: new Map(),
    canonical: "",
    sections: [],
    links: [],
    images: [],
    jsonLd: [],
    intro: "",
  };
  const tokens =
    /<!--[\s\S]*?(?:-->|$)|<![^<>]*>|<\/?([a-z][a-z0-9:-]*)\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>|[^<]+|</gi;
  const rawEnd = /<\/([a-z]+)\s*>/gi;
  const stack: { tag: string; suppressed: boolean; hidden: boolean }[] = [];
  let section: PageSection | undefined;
  let heading = false;
  let link: Page["links"][number] | undefined;

  const append = (text: string) => {
    if (stack.at(-1)?.suppressed) return;
    if (section) {
      if (heading) section.heading = (section.heading + text).slice(0, 400);
      else section.body = (section.body + text).slice(0, 4200);
    } else page.intro = (page.intro + text).slice(0, 4200);
  };

  for (let token; (token = tokens.exec(html));) {
    const [literal, rawTag, attrs] = token;
    if (literal.startsWith("<!")) continue;
    if (!rawTag) {
      const content = decode(literal);
      append(content);
      if (link) link.label = (link.label + content).slice(0, 200);
      continue;
    }

    const tag = rawTag.toLowerCase();
    if (literal.startsWith("</")) {
      const index = stack.findLastIndex((entry) => entry.tag === tag);
      if (index < 0) continue;
      stack.length = index;
      if (tag === "a") link = undefined;
      if (/^h[1-6]$/.test(tag)) heading = false;
      if (blockTags.test(tag)) append(" ");
      continue;
    }

    const attributes = new Map<string, string>();
    for (const match of attrs.matchAll(
      /([^\s=/<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s<>]+)))?/g,
    )) {
      const key = match[1].toLowerCase();
      if (!attributes.has(key))
        attributes.set(key, decode(match[2] ?? match[3] ?? match[4] ?? ""));
    }
    const attr = (name: string) => attributes.get(name) ?? "";
    const hidden = Boolean(
      stack.at(-1)?.hidden ||
      tag === "template" ||
      attributes.has("hidden") ||
      attr("aria-hidden") === "true",
    );
    const inSuppressed = hidden || Boolean(stack.at(-1)?.suppressed);
    if (rawTags.has(tag)) {
      rawEnd.lastIndex = tokens.lastIndex;
      let end;
      do end = rawEnd.exec(html);
      while (end && end[1].toLowerCase() !== tag);
      const content = html.slice(tokens.lastIndex, end?.index ?? html.length);
      tokens.lastIndex = end ? rawEnd.lastIndex : html.length;
      if (!hidden && tag === "title" && !page.title)
        page.title = plain(decode(content), 200);
      if (
        !hidden &&
        tag === "script" &&
        attr("type").trim().toLowerCase() === "application/ld+json" &&
        content.length <= 48000 &&
        page.jsonLd.length < 12
      ) {
        try {
          page.jsonLd.push(JSON.parse(content));
        } catch {
          // Invalid structured data contributes no facts.
        }
      }
      continue;
    }

    if (!hidden && tag === "html") page.language = plain(attr("lang"), 40);
    if (!hidden && tag === "meta") {
      const key = (attr("name") || attr("property")).toLowerCase();
      if (key && !page.meta.has(key) && page.meta.size < 100)
        page.meta.set(key, plain(attr("content"), 4000));
    }
    if (
      !hidden &&
      tag === "link" &&
      attr("rel").toLowerCase().split(/\s+/).includes("canonical")
    )
      page.canonical ||= attr("href");
    if (!hidden && tag === "a") {
      link = undefined;
      if (attr("href") && page.links.length < 200) {
        link = { href: attr("href"), label: attr("aria-label") };
        page.links.push(link);
      }
    }
    if (!inSuppressed && tag === "img" && page.images.length < 60) {
      const src = attr("src") || attr("data-src");
      if (src) {
        page.images.push({ src, alt: plain(attr("alt"), 200) });
        if (section && section.images.length < 12) section.images.push(src);
      }
    }
    if (blockTags.test(tag)) append(" ");
    if (!inSuppressed && /^h[1-6]$/.test(tag) && page.sections.length < 30) {
      section = { level: Number(tag[1]), heading: "", body: "", images: [] };
      page.sections.push(section);
      heading = true;
    }
    if (!voidTags.has(tag)) {
      if (stack.length >= 256) break;
      stack.push({
        tag,
        hidden,
        suppressed: inSuppressed || suppressed.has(tag),
      });
    }
  }
  return page;
}
