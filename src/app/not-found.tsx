import { TextLink } from "@/components/text-link";

export default function NotFound() {
  return (
    <div className="py-16 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">We couldn&apos;t find that page</h1>
      <p className="mt-4">
        <TextLink href="/">Go to the home page</TextLink>
      </p>
    </div>
  );
}
