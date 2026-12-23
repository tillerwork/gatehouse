/**
 * Centered single-column shell shared by the sign-in and sign-up pages. The
 * site name link comes from the header in the root layout.
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 px-6 py-16">
      {children}
    </main>
  );
}
