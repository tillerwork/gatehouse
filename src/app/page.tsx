import { siteConfig } from "@/lib/site";

const features = [
  "GitHub and Google OAuth",
  "Email and password with verification",
  "Two-factor authentication",
  "Organizations, invitations and roles",
  "Protected routes and server-side session checks",
  "Rate limiting and secure cookie defaults",
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 px-6 py-24">
      <div className="flex flex-col gap-3">
        <h1 className="text-4xl font-semibold tracking-tight">
          {siteConfig.name}
        </h1>
        <p className="text-lg text-zinc-600 dark:text-zinc-400">
          {siteConfig.description}
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {features.map((feature) => (
          <li
            key={feature}
            className="rounded-lg border border-zinc-200 px-4 py-3 text-sm dark:border-zinc-800"
          >
            {feature}
          </li>
        ))}
      </ul>
      <p className="text-sm text-zinc-500">
        Work in progress. See the{" "}
        <a
          className="underline"
          href={`${siteConfig.repo}/blob/main/ROADMAP.md`}
        >
          roadmap
        </a>
        .
      </p>
    </main>
  );
}
