import { CopyButton } from "@/components/copy-button";
import type { ReadinessReport } from "@/lib/schemas";

function duration(milliseconds: number) {
  return milliseconds < 1_000 ? `${milliseconds} ms` : `${(milliseconds / 1_000).toFixed(1)} s`;
}

export function ReportView({ report }: { report: ReadinessReport }) {
  const metrics = [
    [duration(report.metrics.timeToVerifiedStartupMs), "Verified startup"],
    [String(report.metrics.commandsAttempted), "Commands attempted"],
    [String(report.metrics.failedCommands), "Failed commands"],
    [String(report.metrics.undocumentedInterventions), "Undocumented interventions"],
    [String(report.metrics.verifiedServices), "Verified services"],
    [String(report.metrics.verificationChecksPassed), "Checks passed"],
  ];
  const technicalEvidence = [...new Map(report.findings.flatMap((finding) => finding.evidence).map((item) => [item.id, item])).values()];

  return (
    <div className="report-view" data-testid="readiness-report">
      <section className="report-hero">
        <div><span className="state-kicker">Readiness conclusion</span><span className="readiness-status">{report.status}</span></div>
        <h2>{report.conclusion}</h2>
        <p>{report.qualification}</p>
      </section>

      <section className="before-after-grid" aria-label="Before and after onboarding outcomes" data-testid="before-after-metrics">
        <article className="before-card"><span>Before · README only</span><strong>Startup blocked</strong><p>Missing environment setup, database startup, migrations, and a working port.</p></article>
        <span className="outcome-arrow" aria-hidden="true">→</span>
        <article className="after-card"><span>After · bounded recovery</span><strong>Health verified</strong><p>{report.metrics.verifiedServices} services verified with {report.metrics.verificationChecksPassed} configured check passing.</p></article>
      </section>

      <section className="metric-grid" aria-label="Onboarding metrics" data-testid="onboarding-metrics">
        {metrics.map(([value, label]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}
      </section>

      <section className="report-section prerequisites-section">
        <div className="report-section-heading"><div><span className="state-kicker">Prerequisites</span><h3>Required versus optional</h3></div></div>
        <div className="prerequisite-row"><span className="prerequisite-icon required">DB</span><div><strong>PostgreSQL 16</strong><p>Required for core startup · supplied by the repository&apos;s Compose file</p></div><span className="requirement-tag">Required</span></div>
        <div className="prerequisite-row"><span className="prerequisite-icon optional">AI</span><div><strong>OPENAI_API_KEY</strong><p>Needed only for the optional AI summary endpoint</p></div><span className="requirement-tag optional">Optional</span></div>
      </section>

      <section className="report-section findings-section">
        <div className="report-section-heading"><div><span className="state-kicker">Evidence-backed diagnosis</span><h3>{report.findings.length} findings</h3></div><p>No finding is shown without repository or command evidence.</p></div>
        <div className="finding-list">
          {report.findings.map((finding, index) => (
            <details className={`finding-card ${finding.severity}`} key={finding.id} open={index === 0}>
              <summary><span className="finding-index">{String(index + 1).padStart(2, "0")}</span><span><strong>{finding.title}</strong><small>{finding.category.replaceAll("-", " ")} · {finding.severity}</small></span><span className="details-affordance">+</span></summary>
              <div className="finding-body">
                <div><span>Observed</span><p>{finding.observedFailure}</p></div>
                <div><span>Root cause</span><p>{finding.rootCause}</p></div>
                <div><span>Immediate action</span><p>{finding.immediateAction}</p></div>
                <div><span>Verify</span><p>{finding.verificationStep}</p></div>
                {finding.permanentFix ? <div><span>Permanent fix</span><p>{finding.permanentFix}</p></div> : null}
                <details className="finding-evidence"><summary>Evidence · {finding.evidence.length} records</summary>{finding.evidence.map((item) => <p key={item.id}><code>{item.reference}</code> {item.detail}</p>)}</details>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section className="report-section patch-section" id="readme-patch">
        <div className="report-section-heading"><div><span className="state-kicker">Suggested README patch</span><h3>Evidence-backed onboarding improvements</h3></div><CopyButton value={report.readmePatch} label="Copy patch" /></div>
        <pre data-testid="readme-patch"><code>{report.readmePatch}</code></pre>
      </section>

      <section className="report-section technical-evidence-section" data-testid="technical-evidence">
        <div className="report-section-heading"><div><span className="state-kicker">Technical evidence</span><h3>Observed, not assumed</h3></div><p>{technicalEvidence.length} unique records used in this report.</p></div>
        <div className="evidence-table" role="table" aria-label="Technical evidence records">
          {technicalEvidence.map((item) => <div className="evidence-row" role="row" key={item.id}><span role="cell" className={`evidence-source ${item.source}`}>{item.source}</span><code role="cell">{item.reference}</code><p role="cell">{item.detail}</p></div>)}
        </div>
      </section>
    </div>
  );
}
