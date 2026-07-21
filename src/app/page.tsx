import { Brand } from "@/components/brand";
import { CheckIcon } from "@/components/icons";
import { JobForm } from "@/components/job-form";

const proofPoints = [
  "Follows committed setup instructions",
  "Recovers with bounded, visible actions",
  "Backs every diagnosis with evidence",
];

export default function HomePage() {
  return (
    <main className="landing-shell">
      <nav className="site-nav" aria-label="Main navigation">
        <Brand />
        <span className="status-pill"><span aria-hidden="true" /> Deterministic demo</span>
      </nav>

      <section className="hero">
        <div className="eyebrow">Developer onboarding, verified</div>
        <h1>Can a new developer<br />actually run your repository?</h1>
        <p className="hero-copy">
          RepoReady follows your onboarding instructions in a clean environment, diagnoses setup obstacles, and shows exactly how to fix them.
        </p>

        <JobForm />

        <p className="support-note" id="support-note">
          Supports public Node.js repositories using npm or pnpm. The MVP executes the bundled sample in a controlled runner.
        </p>
      </section>

      <section className="proof-row" aria-label="How RepoReady works">
        {proofPoints.map((point) => (
          <div key={point}>
            <span className="proof-icon"><CheckIcon /></span>
            <span>{point}</span>
          </div>
        ))}
      </section>
    </main>
  );
}
