"use client";

import { useState, type FormEvent } from "react";
import type { z } from "zod";
import type { ProjectWorkflow } from "../../contracts/api";
import type { Analysis } from "../../contracts/domain";
import { approvedPreviewContent } from "../../contracts/preview";

type Content = z.infer<typeof approvedPreviewContent>;
const businessFields = [
  { name: "name", label: "Business name", max: 200 },
  { name: "industry", label: "Industry", max: 200 },
  { name: "serviceArea", label: "Service area", max: 200 },
] as const;

function resetAttestation(form: HTMLFormElement | null) {
  const rights = form?.elements.namedItem("rights");
  if (rights instanceof HTMLInputElement) rights.checked = false;
}

export function ApprovalForm({
  analysis,
  asset,
  busy,
  approve,
}: {
  analysis: Analysis;
  asset?: ProjectWorkflow["demoAsset"];
  busy: boolean;
  approve(content: Content): Promise<boolean>;
}) {
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = event.currentTarget;
    const values = new FormData(form);
    const read = (key: string) => String(values.get(key) ?? "").trim();
    const sections = analysis.sections.map(({ id, kind }) => ({
      id,
      kind,
      heading: read(`heading-${id}`),
      body: read(`body-${id}`) || undefined,
      assetIds:
        asset && read(`asset-${id}`) === asset.provenance.id
          ? [asset.provenance.id]
          : [],
    }));
    const result = approvedPreviewContent.safeParse({
      schemaVersion: 1,
      business: {
        name: read("name"),
        industry: read("industry") || undefined,
        summary: read("summary") || undefined,
        serviceArea: read("serviceArea") || undefined,
        offerings: read("offerings")
          .split("\n")
          .map((offering) => offering.trim())
          .filter(Boolean),
      },
      sections,
      assets:
        asset && sections.some((item) => item.assetIds.length) ? [asset] : [],
    });
    if (!values.has("rights") || !result.success) {
      setError(
        "Verify the rights, enter a business name and all section headings, and check offering lengths and counts.",
      );
      return;
    }
    if (await approve(result.data)) resetAttestation(form);
  }

  return (
    <form className="sf-approval" onSubmit={submit}>
      <h3>Approve project content</h3>
      <p className="sf-muted">
        Review the business copy and choose which authorized assets can appear
        in previews.
      </p>
      <fieldset
        className="sf-approval-fields"
        disabled={busy}
        onChange={(event) => {
          if (event.target.getAttribute("name") !== "rights") {
            resetAttestation(event.currentTarget.form);
          }
        }}
      >
        <legend>Business copy</legend>
        <div className="sf-approval-grid">
          {businessFields.map((field) => (
            <label key={field.name}>
              {field.label}
              <input
                name={field.name}
                maxLength={field.max}
                required={field.name === "name"}
                defaultValue={analysis.business[field.name]}
              />
            </label>
          ))}
        </div>
        <label>
          Business summary
          <textarea
            rows={3}
            name="summary"
            maxLength={4000}
            defaultValue={analysis.business.summary}
          />
        </label>
        <label>
          Offerings, one per line
          <textarea
            rows={3}
            name="offerings"
            maxLength={6030}
            defaultValue={analysis.business.offerings.join("\n")}
          />
        </label>
        <div className="sf-approval-sections">
          <h4>Website sections</h4>
          {!analysis.sections.length && (
            <p className="sf-muted">
              This analysis has no sections to approve.
            </p>
          )}
          {analysis.sections.map(({ id, kind, heading, body }, index) => (
            <details key={id} className="sf-approval-section">
              <summary>
                {index + 1}. {heading}
              </summary>
              <label>
                Section heading
                <input
                  name={`heading-${id}`}
                  maxLength={200}
                  defaultValue={heading}
                />
              </label>
              <label>
                Section copy
                <textarea
                  name={`body-${id}`}
                  rows={3}
                  maxLength={4000}
                  defaultValue={body}
                />
              </label>
              {asset && (
                <label>
                  Section image
                  <select
                    name={`asset-${id}`}
                    defaultValue={kind === "hero" ? asset.provenance.id : ""}
                  >
                    <option value="">No image</option>
                    <option value={asset.provenance.id}>
                      {asset.alt || "Authorized image"}
                    </option>
                  </select>
                </label>
              )}
            </details>
          ))}
        </div>
        <div className="sf-approval-assets">
          <h4>Authorized assets</h4>
          {asset ? (
            <p>
              {asset.alt || "Authorized image"} ·{" "}
              {asset.provenance.rightsHolder} · {asset.provenance.license}
            </p>
          ) : (
            <p className="sf-muted">
              No authorized assets are available for this snapshot.
            </p>
          )}
        </div>
        <label className="sf-rights">
          <input type="checkbox" name="rights" required />
          <span>
            <strong>Confirm content and asset rights</strong>
            <small>
              I verified this copy and have permission to use every selected
              asset in previews.
            </small>
          </span>
        </label>
      </fieldset>
      {error && (
        <p className="sf-notice sf-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="sf-button"
        disabled={busy || !analysis.sections.length}
      >
        Approve content
      </button>
    </form>
  );
}
