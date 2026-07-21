import Link from "next/link";

export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="RepoReady home">
      <span className="brand-mark" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span>RepoReady</span>
    </Link>
  );
}
