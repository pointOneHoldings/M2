import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LibraryPart } from "@/features/parts/library-part";
import { listParts, PARTS_PER_PAGE } from "@/features/parts/queries";
import { getCurrentUser } from "@/server/session";

export const metadata: Metadata = { title: "Your parts" };

const searchSchema = z.object({
  q: z.string().trim().max(100).catch(""),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default async function PartsPage({ searchParams }: PageProps<"/parts">) {
  const { q, page } = searchSchema.parse(await searchParams);
  const user = await getCurrentUser();
  const { parts, total } = user
    ? await listParts({ ownerId: user.id, search: q, page })
    : { parts: [], total: 0 };
  const pages = Math.ceil(total / PARTS_PER_PAGE);
  const pageLink = (to: number) =>
    `/parts?${new URLSearchParams({ ...(q && { q }), page: `${to}` })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Your parts</h1>
        <Button render={<Link href="/" />}>Upload parts</Button>
      </div>
      {user?.isGuest && total > 0 && (
        <p className="text-sm text-muted-foreground">
          These are saved in this browser only.{" "}
          <Link href="/sign-up?next=/parts" className="text-primary underline underline-offset-4">
            Create an account
          </Link>{" "}
          to keep them.
        </p>
      )}
      {(total > 0 || q) && (
        <form className="flex gap-2">
          <Input
            type="search"
            name="q"
            aria-label="Search your parts"
            placeholder="Search by name"
            defaultValue={q}
            maxLength={100}
            className="max-w-sm"
          />
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
      )}
      {parts.length > 0 ? (
        <ul className="space-y-3">
          {parts.map((part) => (
            <li key={part.id}>
              <LibraryPart part={part} />
            </li>
          ))}
        </ul>
      ) : (
        <Card className="text-center text-muted-foreground">
          <CardContent>
            {q
              ? `No parts match “${q}”.`
              : page > 1
                ? "There's nothing on this page."
                : "Nothing here yet. Upload a part to see its price."}
          </CardContent>
        </Card>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
          {page > 1 && (
            <Link href={pageLink(page - 1)} className="text-primary underline underline-offset-4">
              Newer
            </Link>
          )}
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Link href={pageLink(page + 1)} className="text-primary underline underline-offset-4">
              Older
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
