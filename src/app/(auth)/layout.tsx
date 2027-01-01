import { Card, CardContent } from "@/components/ui/card";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <Card className="mx-auto max-w-md">
      <CardContent>{children}</CardContent>
    </Card>
  );
}
