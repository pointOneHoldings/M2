import { Button as ButtonPrimitive, type ButtonProps } from "@ui-sdk/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/** How a link looks inside text. `TextLink` shares it. */
const linkStyle = "text-primary underline underline-offset-4 hover:no-underline";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60 data-pending:opacity-60 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/85",
        destructive: "bg-destructive text-primary-foreground hover:bg-destructive/85",
        outline: "border border-input bg-card hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/70",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: linkStyle,
      },
      size: {
        default: "h-11 px-5",
        sm: "h-9 px-3",
        icon: "size-9",
        /** As tall as the words around it, for a link variant inside text. */
        inline: "h-auto p-0 font-normal",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

/** To look like a button and go somewhere, pass `render={<Link href="…" />}`. */
function Button({
  className,
  variant,
  size,
  ...props
}: Omit<ButtonProps, "className"> & { className?: string } & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}

export { Button, buttonVariants, linkStyle };
