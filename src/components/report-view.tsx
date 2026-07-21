import { CopyButton } from "@/components/copy-button";
import { credentialVariables } from "@/lib/credentials";
import type { ReadinessReport, RepositoryAnalysis } from "@/lib/schemas";

function duration(milliseconds: number) {
  return milliseconds < 1_000 ? `${milliseconds} ms` : `${(milliseconds / 1_000).toFixed(1)} s`;
}

type Prerequisite = { token: string; name: string; detail: string; required: boolean };

function derivePrerequisites(analysis: RepositoryAnalysis): Prerequisite[] {
  const { signals } = analysis;
  const prerequisites: Prerequisite[] = [];

  if (signals.declaredRuntime) {
    prerequisites.push({
      token: "RT",
      name: `Node.js ${signals.declaredRuntime}`,
      detail: signals.runtimeDocumented ? "Declared and documented" : "Declared in project configuration but not in onboarding docs",
      required: true,
    });
  }
  for (const service of signals.services) {
    prerequisites.push({
      token: service.name.slice(0, 2).toUpperCase(),
      name: `${service.name} (${service.image})`,
      detail: `Required for core startup · declared by the repository's Compose file${signals.servicesDocumented ? "" : " but undocumented"}`,
      required: true,
    });
  }
  for (const name of signals.requiredEnvVariables) {
    prerequisites.push({
      token: "ENV",
      name,
      detail: signals.hasEnvExample ? "Required · an example value is committed" : "Required · no example value is committed",
      required: true,
    });
  }
  // Conventional runtime variables such as NODE_ENV or PORT are configuration, not prerequisites.
  for (const name of credentialVariables(signals.optionalEnvVariables)) {
    prerequisites.push({ token: "OPT", name, detail: "Needed only for an optional feature; core startup does not require it", required: false });
  }
  return prerequisites;
}

export function ReportView({ report, analysis }: { report: ReadinessReport; analysis: RepositoryAnalysis }) {
  const executed = report.verificationMode === "executed";
  const prerequisites = derivePrerequisites(analysis);
  const metrics: Array<[string, string]> = [
    [executed && report.metrics.verificationChecksPassed > 0 ? duration(report.metrics.timeToVerifiedStartupMs) : "—", "Verified startup"],
    [String(report.metrics.commandsAttempted), "Commands attempted"],
    [String(report.metrics.failedCommands), "Failed commands"],
    [String(report.metrics.undocumentedInterventions), "Undocumented interventions"],
    [String(report.metrics.expectedExternalPrerequisites), "External prerequisites"],
    [String(report.metrics.manualDecisions), "Manual decisions"],
    [String(report.metrics.verifiedServices), "Verified services"],
    [String(report.metrics.verificationChecksPassed), "Checks passed"],
  ];
  const technicalEvidence = [...new Map(report.findings.flatMap((finding) => finding.evidence).map((item) => [item.id, item])).values()];

  return (
    <div className="report-view" data-testid="readiness-report">
      <section className="report-hero">
        <div>
          <span className="state-kicker">Readiness conclusion</span>
          <span className="readiness-status" data-testid="readiness-status">{report.status}</span>
        </div>
        <h2 data-testid="readiness-conclusion">{report.conclusion}</h2>
        <p>{report.qualification}</p>
        <div className="report-hero-tags">
          <span className={`mode-tag ${executed ? "executed" : "analysis"}`} data-testid="verification-mode">
            {executed ? "Executed and verified in a controlled runner" : "Static review · no code from this repository was executed"}
          </span>
          {report.generatedBy === "gpt-5.6" ? <span className="mode-tag ai" data-testid="ai-badge">Wording refined by GPT-5.6</span> : null}
        </div>
        {report.baseline ? (
          <details className="ai-baseline" data-testid="ai-baseline">
            <summary>Compare with the deterministic wording</summary>
            <p><strong>Deterministic conclusion.</strong> {report.baseline.conclusion}</p>
            <p><strong>Deterministic qualification.</strong> {report.baseline.qualification}</p>
            <p className="muted">GPT-5.6 may only rewrite wording. Readiness status, categories, severities, evidence, metrics, and the patch are produced by application code and are never model output.</p>
          </details>
        ) : null}
      </section>

      {executed ? (
        <section className="before-after-grid" aria-label="Before and after onboarding outcomes" data-testid="before-after-metrics">
          <article className="before-card">
            <span>Before · documentation only</span>
            <strong>{report.metrics.failedCommands > 0 ? "Startup blocked" : "Unverified"}</strong>
            <p>{report.metrics.manualDecisions} blocking obstacle{report.metrics.manualDecisions === 1 ? "" : "s"} a newcomer would have hit while following the committed instructions.</p>
          </article>
          <span className="outcome-arrow" aria-hidden="true">→</span>
          <article className="after-card">
            <span>After · bounded recovery</span>
            <strong>{report.metrics.verificationChecksPassed > 0 ? "Health verified" : "Stopped before verification"}</strong>
            <p>
              {report.metrics.verifiedServices} service{report.metrics.verifiedServices === 1 ? "" : "s"} verified with {report.metrics.verificationChecksPassed} configured check
              {report.metrics.verificationChecksPassed === 1 ? "" : "s"} passing after {report.metrics.undocumentedInterventions} undocumented step
              {report.metrics.undocumentedInterventions === 1 ? "" : "s"}.
            </p>
          </article>
        </section>
      ) : (
        <section className="before-after-grid analysis-only" aria-label="Review scope" data-testid="before-after-metrics">
          <article className="before-card">
            <span>Scope</span>
            <strong>Committed evidence only</strong>
            <p>RepoReady cloned this repository read-only and reasoned from its documentation, manifests, configuration, and source references.</p>
          </article>
          <span className="outcome-arrow" aria-hidden="true">→</span>
          <article className="after-card">
            <span>Result</span>
            <strong>{report.metrics.manualDecisions} blocking gap{report.metrics.manualDecisions === 1 ? "" : "s"}</strong>
            <p>No success check was executed, so no claim of a working setup is made. The suggested patch fixes only what the evidence proves.</p>
          </article>
        </section>
      )}

      <section className="metric-grid" aria-label="Onboarding metrics" data-testid="onboarding-metrics">
        {metrics.map(([value, label]) => (
          <div key={label}><strong>{value}</strong><span>{label}</span></div>
        ))}
      </section>

      {prerequisites.length > 0 ? (
        <section className="report-section prerequisites-section">
          <div className="report-section-heading">
            <div><span className="state-kicker">Prerequisites</span><h3>Required versus optional</h3></div>
            <p>Derived from the repository&apos;s own configuration, not from assumptions.</p>
          </div>
          <div className="prerequisite-list">
            {prerequisites.map((prerequisite) => (
              <div className="prerequisite-row" key={`${prerequisite.token}-${prerequisite.name}`}>
                <span className={`prerequisite-icon ${prerequisite.required ? "required" : "optional"}`}>{prerequisite.token}</span>
                <div><strong>{prerequisite.name}</strong><p>{prerequisite.detail}</p></div>
                <span className={`requirement-tag ${prerequisite.required ? "" : "optional"}`}>{prerequisite.required ? "Required" : "Optional"}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="report-section findings-section">
        <div className="report-section-heading">
          <div><span className="state-kicker">Evidence-backed diagnosis</span><h3>{report.findings.length} finding{report.findings.length === 1 ? "" : "s"}</h3></div>
          <p>No finding is shown without repository or command evidence.</p>
        </div>
        <div className="finding-list">
          {report.findings.map((finding, index) => (
            <details className={`finding-card ${finding.severity}`} key={finding.id} open={index === 0}>
              <summary>
                <span className="finding-index">{String(index + 1).padStart(2, "0")}</span>
                <span><strong>{finding.title}</strong><small>{finding.category.replaceAll("-", " ")} · {finding.severity}</small></span>
                <span className="details-affordance">+</span>
              </summary>
              <div className="finding-body">
                <div><span>Observed</span><p>{finding.observedFailure}</p></div>
                <div><span>Root cause</span><p>{finding.rootCause}</p></div>
                <div><span>Immediate action</span><p>{finding.immediateAction}</p></div>
                <div><span>Verify</span><p>{finding.verificationStep}</p></div>
                {finding.permanentFix ? <div><span>Permanent fix</span><p>{finding.permanentFix}</p></div> : null}
                <details className="finding-evidence">
                  <summary>Evidence · {finding.evidence.length} record{finding.evidence.length === 1 ? "" : "s"}</summary>
                  {finding.evidence.map((item) => <p key={item.id}><code>{item.reference}</code> {item.detail}</p>)}
                </details>
              </div>
            </details>
          ))}
        </div>
      </section>

      {report.readmePatch ? (
        <section className="report-section patch-section" id="readme-patch">
          <div className="report-section-heading">
            <div><span className="state-kicker">Suggested documentation patch</span><h3>Evidence-backed onboarding improvements</h3></div>
            <CopyButton value={report.readmePatch} label="Copy patch" />
          </div>
          <pre data-testid="readme-patch"><code>{report.readmePatch}</code></pre>
          <p className="patch-note">Save this as <code>onboarding.patch</code> and apply it with <code>git apply onboarding.patch</code>.</p>
        </section>
      ) : null}

      <section className="report-section technical-evidence-section" data-testid="technical-evidence">
        <div className="report-section-heading">
          <div><span className="state-kicker">Technical evidence</span><h3>Observed, not assumed</h3></div>
          <p>{technicalEvidence.length} unique record{technicalEvidence.length === 1 ? "" : "s"} used in this report.</p>
        </div>
        <div className="evidence-table" role="table" aria-label="Technical evidence records">
          {technicalEvidence.map((item) => (
            <div className="evidence-row" role="row" key={item.id}>
              <span role="cell" className={`evidence-source ${item.source}`}>{item.source}</span>
              <code role="cell">{item.reference}</code>
              <p role="cell">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
