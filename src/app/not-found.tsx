import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-ink-50 p-6 text-center">
      <h1 className="text-2xl font-medium text-ink-800">404 — Page Not Found</h1>
      <p className="mt-2 text-sm text-ink-500">
        The page you are looking for does not exist.
      </p>
      <Link
        href="/"
        className="mt-5 rounded-lg bg-brand-gradient px-4 py-2 text-sm font-medium text-white hover:opacity-90"
      >
        Back to Dashboard
      </Link>
    </div>
  );
}
