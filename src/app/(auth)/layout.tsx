import Link from "next/link";
import { siteConfig } from "@/lib/site";

/** Centered single-column shell shared by the sign-in and sign-up pages. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 px-6 py-16">
      <Link
        href="/"
        className="self-start rounded-sm text-sm font-semibold tracking-tight focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none"
      >
        {siteConfig.name}
      </Link>
      {children}
    </main>
  );
}
