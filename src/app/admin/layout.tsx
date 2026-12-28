import { AdminNav } from "@/features/admin/nav";
import { requireAdmin } from "@/server/session";

/** Hides the pages. Layouts don't protect data: every admin query and action checks too. */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();
  return (
    <>
      <AdminNav />
      {children}
    </>
  );
}
