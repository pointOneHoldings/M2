import Link from "next/link";

export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">We couldn&apos;t find that page</h1>
      <p className="mt-4">
        <Link href="/" className="text-primary underline underline-offset-4">
          Go to the home page
        </Link>
      </p>
    </div>
  );
}
