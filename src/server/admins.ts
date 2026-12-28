import { and, eq } from "drizzle-orm";
import { account, db, session, user } from "@/db";

/**
 * Makes an account an admin and removes its password and sessions. Anyone can sign up with an
 * address that isn't theirs, so the owner has to choose a new password through their inbox.
 * Returns false when there is no such account.
 */
export async function grantAdmin(email: string) {
  return db().transaction(async (tx) => {
    const [admin] = await tx
      .update(user)
      .set({ role: "admin" })
      .where(and(eq(user.email, email.trim().toLowerCase()), eq(user.isAnonymous, false)))
      .returning();
    if (!admin) return false;
    await tx.delete(session).where(eq(session.userId, admin.id));
    await tx.delete(account).where(eq(account.userId, admin.id));
    return true;
  });
}
