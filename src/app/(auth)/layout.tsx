import { Card } from "@/components/ui";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <Card className="mx-auto max-w-md">{children}</Card>;
}
