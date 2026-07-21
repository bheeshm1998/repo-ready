import Link from "next/link";

export default function NotFound() {
  return (
    <main className="center-state">
      <span className="state-kicker">404 · Not found</span>
      <h1>That onboarding check does not exist.</h1>
      <p>It may have expired or the address may be incomplete.</p>
      <Link className="primary-button" href="/">Start a new check</Link>
    </main>
  );
}
