import Link from "next/link";

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[var(--canvas-bg)] text-[var(--text-primary)] flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-primary)] p-7 text-center space-y-4 shadow-sm">
        <div className="text-3xl font-bold font-mono text-[var(--accent-gold-text)]">404</div>
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-[var(--text-primary)]">
            Page Not Found
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            The requested showroom route does not exist or has moved.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[var(--accent-cta)] text-[var(--accent-cta-text)] text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            Return to Dashboard
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs font-medium hover:text-[var(--text-primary)] transition-colors"
          >
            JewelBill Home
          </Link>
        </div>
      </div>
    </div>
  );
}
