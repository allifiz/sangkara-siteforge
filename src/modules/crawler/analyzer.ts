import { createHash } from "node:crypto";
import { analysis, type Analysis } from "../../contracts/analysis";
import type { SiteAnalyzer } from "../../contracts/providers";
import { parseHtml, plain, type Page } from "./html";
import {
  CrawlError,
  crawlLimits,
  fetchHtml,
  nodeNetwork,
  webDestination,
  type CrawlNetwork,
} from "./network";

type Source = Analysis["evidence"][number]["source"];
type Business = Analysis["business"];
type SectionKind = Analysis["sections"][number]["kind"];

function stableId(...parts: string[]) {
  const hash = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return hash.replace(
    /^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/,
    "$1-$2-8$3-8$4-$5",
  );
}

function sectionKind(heading: string, first: boolean): SectionKind {
  if (/\b(faq|questions|tanya jawab)\b/i.test(heading)) return "faq";
  if (/\b(contact|kontak|hubungi)\b/i.test(heading)) return "contact";
  if (/\b(about|tentang|profil)\b/i.test(heading)) return "about";
  if (/\b(gallery|galeri|portfolio|portofolio)\b/i.test(heading))
    return "gallery";
  if (/\b(services?|offerings?|products?|layanan|produk|jasa)\b/i.test(heading))
    return "offerings";
  return first ? "hero" : "custom";
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringField(value: unknown, limit = 200) {
  return typeof value === "string" ? plain(value, limit) : "";
}

function businessNode(page: Page) {
  const pending = [...page.jsonLd];
  for (let index = 0; index < pending.length && index < 250; index++) {
    const value = pending[index];
    if (Array.isArray(value)) {
      pending.push(...value.slice(0, 100));
      continue;
    }
    const node = record(value);
    if (Array.isArray(node["@graph"]))
      pending.push(...node["@graph"].slice(0, 100));
    const types = [node["@type"]]
      .flat()
      .map((type) => stringField(type).split("/").at(-1));
    if (
      stringField(node.name) &&
      types.some(
        (type) =>
          type &&
          /^(?:Organization|.*Organization|LocalBusiness|.*Business|ProfessionalService|Restaurant|Store|Bakery|CafeOrCoffeeShop|Dentist|Hotel|LodgingBusiness|LegalService|RealEstateAgent|TravelAgency|MedicalClinic|HairSalon|AutoRepair|Electrician|Plumber|FoodEstablishment)$/u.test(
            type,
          ),
      )
    )
      return node;
  }
  return {};
}

function offeringsFrom(node: Record<string, unknown>) {
  const pending = [node.makesOffer, node.hasOfferCatalog];
  const names: string[] = [];
  for (
    let index = 0;
    index < pending.length && index < 200 && names.length < 30;
    index++
  ) {
    const value = pending[index];
    if (Array.isArray(value)) {
      pending.push(...value.slice(0, 100));
      continue;
    }
    const item = record(value);
    if (item.itemListElement) pending.push(item.itemListElement);
    if (item.itemOffered) pending.push(item.itemOffered);
    const name = stringField(item.name);
    if (name && !item.itemListElement && !item.itemOffered) names.push(name);
  }
  return names;
}

function candidateUrl(value: string, base: URL): URL | undefined {
  if (!value.trim() || value.startsWith("#")) return undefined;
  try {
    return webDestination(value, base);
  } catch {
    return undefined;
  }
}

export function createSiteAnalyzer(
  network: CrawlNetwork = nodeNetwork,
): SiteAnalyzer {
  return {
    async analyze(project, { signal }) {
      signal = AbortSignal.any([
        signal,
        AbortSignal.timeout(crawlLimits.milliseconds),
      ]);
      if (signal.aborted) throw new CrawlError("CRAWL_ABORTED");
      const result: Analysis = {
        schemaVersion: 1,
        business: { name: project.name, offerings: [] },
        sections: [],
        evidence: [],
        unknowns: [],
        identity: [],
        seo: [],
        usability: [],
        assets: [],
      };
      const addEvidence = (source: Source, value: string) => {
        const excerpt = plain(value, 1000);
        if (!excerpt) return undefined;
        const id = stableId(project.id, JSON.stringify(source), excerpt);
        if (result.evidence.some((entry) => entry.id === id)) return id;
        if (result.evidence.length >= 100) return undefined;
        result.evidence.push({ id, source, excerpt });
        return id;
      };
      const finding = (
        category: "identity" | "seo" | "usability",
        summary: string,
        evidenceId?: string,
      ) => {
        if (evidenceId && result[category].length < 30)
          result[category].push({ summary, evidenceIds: [evidenceId] });
      };
      const addSection = (
        heading: string,
        body: string,
        kind: SectionKind,
        source: Source,
        assetIds: string[] = [],
      ) => {
        if (!heading || result.sections.length >= 30) return;
        const evidenceId = addEvidence(
          source,
          [heading, body].filter(Boolean).join(" "),
        );
        if (!evidenceId) return;
        result.sections.push({
          id: stableId(
            project.id,
            "section",
            String(result.sections.length),
            heading,
          ),
          heading,
          kind,
          body: body || undefined,
          assetIds: [...new Set(assetIds)],
          evidenceIds: [evidenceId],
        });
      };
      const setFact = (
        field: "name" | "industry" | "summary" | "serviceArea",
        value: string,
        source: Source,
      ) => {
        if (!value) return;
        const evidenceId = addEvidence(source, value);
        if (!evidenceId) return;
        result.business[field] = value;
        finding(
          "identity",
          "Source states business " +
            {
              name: "name",
              industry: "industry",
              summary: "summary",
              serviceArea: "service area",
            }[field] +
            ".",
          evidenceId,
        );
      };
      const addOffering = (value: string, source: Source) => {
        if (
          !value ||
          result.business.offerings.length >= 30 ||
          result.business.offerings.some(
            (name) => name.toLowerCase() === value.toLowerCase(),
          )
        )
          return;
        const evidenceId = addEvidence(source, value);
        if (!evidenceId) return;
        result.business.offerings.push(value);
        finding("identity", "Source lists an offering.", evidenceId);
      };

      let verifiedName = false;
      const gaps: string[] = [];
      if (project.input.kind === "manual") {
        const heading =
          /^(?:#{1,6}\s+(.+)|([\p{L}][\p{L} /_-]{0,40}):\s*(.*))$/u;
        const fields = new Map<string, keyof Business>([
          ["name", "name"],
          ["business name", "name"],
          ["nama bisnis", "name"],
          ["industry", "industry"],
          ["industri", "industry"],
          ["summary", "summary"],
          ["description", "summary"],
          ["deskripsi", "summary"],
          ["service area", "serviceArea"],
          ["area layanan", "serviceArea"],
          ["offerings", "offerings"],
          ["services", "offerings"],
          ["products", "offerings"],
          ["layanan", "offerings"],
          ["produk", "offerings"],
        ]);
        let current = { label: "Brief", lines: [] as string[] };
        const blocks = [current];
        for (const line of project.input.description.split(/\r?\n/)) {
          const match = heading.exec(line.trim());
          if (match) {
            current = {
              label: plain(match[1] || match[2], 200),
              lines: match[3] ? [match[3]] : [],
            };
            blocks.push(current);
          } else current.lines.push(line);
        }

        for (const { label, lines } of blocks) {
          if (!label) continue;
          const source: Source = {
            kind: "manual",
            field: label === "Brief" ? "description" : label,
          };
          const field = fields.get(label.toLowerCase());
          const body = plain(lines.join(" "), 4000);
          if (!body) continue;
          if (field === "offerings") {
            for (const item of lines.join("\n").split(/[,;\n]/))
              addOffering(
                plain(item.replace(/^\s*(?:[-*•]|\d+\.)\s+/, ""), 200),
                source,
              );
          } else if (field) {
            setFact(
              field,
              plain(body, field === "summary" ? 4000 : 200),
              source,
            );
            if (field === "name") verifiedName = true;
          } else if (label === "Brief" && !result.business.summary) {
            setFact("summary", body, source);
          }
          addSection(
            label,
            body,
            sectionKind(label, !result.sections.length),
            source,
          );
        }
        result.unknowns.push({
          field: "website",
          reason:
            "Manual source provides no website for SEO, usability, or asset inspection.",
        });
      } else {
        const root = await fetchHtml(
          webDestination(project.input.url),
          network,
          signal,
        );
        const page = parseHtml(root.html);
        const linked = page.links
          .map(({ href, label }) => ({
            url: candidateUrl(href, root.url),
            label,
          }))
          .filter(
            ({ url, label }) =>
              url?.origin === root.url.origin &&
              /\b(?:about|tentang|profil|services?|products?|layanan|produk|jasa|contact|kontak|hubungi)\b/i.test(
                url.pathname.replace(/[/_-]/g, " ") + " " + label,
              ),
          );
        const visited = new Set([root.url.href]);
        const pages = [{ url: root.url, page }];
        for (const { url } of linked) {
          if (!url || visited.has(url.href)) continue;
          if (visited.size >= crawlLimits.pages || signal.aborted) break;
          visited.add(url.href);
          try {
            const next = await fetchHtml(url, network, signal, root.url.origin);
            if (!pages.some((entry) => entry.url.href === next.url.href))
              pages.push({ url: next.url, page: parseHtml(next.html) });
          } catch (error) {
            gaps.push(
              error instanceof CrawlError ? error.code : "FETCH_FAILED",
            );
          }
        }
        // An explicit worker abort must never commit a partial result.
        if (signal.aborted) throw new CrawlError("CRAWL_ABORTED");

        for (const [index, { url, page }] of pages.entries()) {
          const source: Source = { kind: "website", url: url.href };
          const node = businessNode(page);
          const name = stringField(node.name) || page.meta.get("og:site_name");
          if (!verifiedName && name) {
            setFact("name", plain(name, 200), source);
            verifiedName = true;
          }
          if (!result.business.industry)
            setFact(
              "industry",
              stringField(node.industry ?? node.category),
              source,
            );
          if (!result.business.summary)
            setFact(
              "summary",
              stringField(node.description, 4000) ||
                page.meta.get("description") ||
                page.meta.get("og:description") ||
                "",
              source,
            );
          if (!result.business.serviceArea) {
            const areas = [node.areaServed]
              .flat()
              .slice(0, 10)
              .map(
                (area) => stringField(area) || stringField(record(area).name),
              )
              .filter(Boolean);
            setFact("serviceArea", plain(areas.join(", "), 200), source);
          }
          for (const offering of offeringsFrom(node))
            addOffering(offering, source);

          const observed = addEvidence(
            source,
            "Static HTML inspected for title, description, canonical, language, viewport, headings, and image alternatives.",
          );
          const title = page.title;
          finding(
            "seo",
            title ? "Page title is present." : "Page title is missing.",
            addEvidence(source, title) ?? observed,
          );
          const description = page.meta.get("description");
          finding(
            "seo",
            description
              ? "Meta description is present."
              : "Meta description is missing.",
            addEvidence(source, description ?? "") ?? observed,
          );
          const canonical = candidateUrl(page.canonical, url);
          finding(
            "seo",
            canonical
              ? "Canonical link is present."
              : "No valid canonical link was observed.",
            addEvidence(source, canonical?.href ?? "") ?? observed,
          );
          const headings = page.sections
            .map(({ level, heading }) => ({
              level,
              heading: plain(heading, 200),
            }))
            .filter(({ heading }) => heading);
          const h1 = headings.filter(({ level }) => level === 1);
          if (h1.length !== 1)
            finding(
              "seo",
              "Observed " + h1.length + " nonempty H1 headings.",
              addEvidence(
                source,
                h1.map(({ heading }) => heading).join(" | "),
              ) ?? observed,
            );
          if (
            headings.some(
              ({ level }, i) => level > (headings[i - 1]?.level ?? 0) + 1,
            )
          ) {
            finding(
              "usability",
              "Heading levels skip a level.",
              addEvidence(
                source,
                headings
                  .map(({ level, heading }) => "H" + level + " " + heading)
                  .join(" | "),
              ) ?? observed,
            );
          }
          if (!page.language)
            finding("usability", "Document language is missing.", observed);
          if (!page.meta.get("viewport"))
            finding("usability", "Viewport metadata is missing.", observed);
          const withoutAlt = page.images.filter(({ alt }) => !alt);
          if (withoutAlt.length)
            finding(
              "usability",
              withoutAlt.length +
                " observed images have no nonempty alt text. Check whether each image is decorative.",
              observed,
            );

          const assets = new Map<string, string>();
          for (const { src } of page.images) {
            const assetUrl = candidateUrl(src, url);
            if (!assetUrl) continue;
            const id = stableId(project.id, "asset", assetUrl.href);
            if (!result.assets.some((entry) => entry.id === id)) {
              if (result.assets.length >= 60) continue;
              result.assets.push({
                id,
                origin: { kind: "website", url: assetUrl.href },
                rightsStatus: "unknown",
              });
            }
            assets.set(src, id);
          }

          const intro = plain(page.intro, 4000);
          if (intro && (title || name))
            addSection(
              plain(title || name || "", 200),
              intro,
              index === 0 ? "hero" : "custom",
              source,
            );
          let parentOfferingLevel = 0;
          for (const item of page.sections) {
            const heading = plain(item.heading, 200);
            if (!heading) continue;
            const kind = sectionKind(
              heading,
              index === 0 && !result.sections.length,
            );
            if (item.level <= parentOfferingLevel) parentOfferingLevel = 0;
            if (kind === "offerings") parentOfferingLevel = item.level;
            else if (kind === "custom" && parentOfferingLevel)
              addOffering(heading, source);
            addSection(
              heading,
              plain(item.body, 4000),
              kind,
              source,
              item.images.flatMap((src) => assets.get(src) ?? []),
            );
          }
        }
        if (gaps.length)
          result.unknowns.push({
            field: "linkedPages",
            reason:
              "Some selected pages could not be inspected (" +
              [...new Set(gaps)].join(", ") +
              ").",
          });
      }

      if (!verifiedName)
        result.unknowns.push({
          field: "business.name",
          reason:
            "Business name was not explicit in the inspected source. Using the project name.",
        });
      for (const field of [
        "industry",
        "summary",
        "serviceArea",
        "offerings",
      ] as const) {
        const value = result.business[field];
        if (!value?.length)
          result.unknowns.push({
            field: "business." + field,
            reason: "The inspected source did not provide an explicit value.",
          });
      }
      if (result.assets.length)
        result.unknowns.push({
          field: "assets.rights",
          reason:
            "Website asset rights require separate review and authorization.",
        });
      return analysis.parse(result);
    },
  };
}
