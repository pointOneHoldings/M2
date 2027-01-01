import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { linkStyle } from "./ui/button";

/** An underlined link to another page of the store. */
export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link className={cn(linkStyle, className)} {...props} />;
}

/** The same look for what Next shouldn't load ahead: email addresses, files and other sites. */
export function TextAnchor({ className, ...props }: ComponentProps<"a">) {
  return <a className={cn(linkStyle, className)} {...props} />;
}
