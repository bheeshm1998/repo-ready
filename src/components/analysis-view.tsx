import type { RepositoryAnalysis } from "@/lib/schemas";

const provenanceCopy = {
  documented: { label: "Documented", hint: "Present in onboarding docs" },
  inferred: { label: "Inferred", hint: "Detected from repository files" },
  missing: { label: "Missing", hint: "Required detail absent or inconsistent" },
} as const;

export function AnalysisView({ analysis }: { analysis: RepositoryAnalysis }) {
  const counts = analysis.facts.reduce(
    (current, fact) => ({ ...current, [fact.provenance]: current[fact.provenance] + 1 }),
    { documented: 0, inferred: 0, missing: 0 },
  );

  return (
    <>
      <section className="analysis-summary" aria-label="Analysis provenance summary">
        {(Object.keys(provenanceCopy) as Array<keyof typeof provenanceCopy>).map((provenance) => (
          <div key={provenance} className={`summary-stat ${provenance}`}>
            <span className="summary-count">{counts[provenance]}</span>
            <span><strong>{provenanceCopy[provenance].label}</strong><small>{provenanceCopy[provenance].hint}</small></span>
          </div>
        ))}
        <div className="summary-stat files">
          <span className="summary-count">{analysis.analyzedFiles.length}</span>
          <span><strong>Files inspected</strong><small>Bounded repository allowlist</small></span>
        </div>
      </section>

      <section className="analysis-section">
        <div className="section-heading">
          <div><span className="state-kicker">Static repository analysis</span><h2>What the repository tells a newcomer</h2></div>
          <p>{analysis.supportNote}</p>
        </div>
        <div className="fact-grid">
          {analysis.facts.map((fact) => {
            const relatedEvidence = analysis.evidence.filter((item) => fact.evidenceIds.includes(item.id));
            return (
              <article className="fact-card" data-testid="analysis-fact" data-fact-label={fact.label} key={fact.label}>
                <div className="fact-topline">
                  <span className="fact-label">{fact.label}</span>
                  <span className={`provenance-badge ${fact.provenance}`}>{provenanceCopy[fact.provenance].label}</span>
                </div>
                <strong className="fact-value">{fact.value}</strong>
                {relatedEvidence[0] ? (
                  <p className="fact-evidence"><code>{relatedEvidence[0].reference}</code> {relatedEvidence[0].detail}</p>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>

      <details className="inspected-files">
        <summary>View inspected repository files <span>{analysis.analyzedFiles.length}</span></summary>
        <div>{analysis.analyzedFiles.map((file) => <code key={file}>{file}</code>)}</div>
      </details>
    </>
  );
}
