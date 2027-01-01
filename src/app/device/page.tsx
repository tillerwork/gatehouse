import type { Metadata } from "next";
import { DeviceApproval } from "@/components/device/device-approval";
import { devicePagePath } from "@/lib/device-authorization";
import { requireSession } from "@/lib/session";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: `Sign in a device · ${siteConfig.name}`,
};

/**
 * Where a user approves a sign-in from a command-line tool or another
 * device without a browser (see `device-authorization.ts`). Signed-out
 * visitors are sent to sign in and back here with the code still filled
 * in. The code from `?user_code=` is only filled in: nothing is looked up
 * or approved until the user asks.
 */
export default async function DevicePage({
  searchParams,
}: PageProps<"/device">) {
  const { user_code: userCode } = await searchParams;
  const code = typeof userCode === "string" ? userCode : "";
  const session = await requireSession({ callbackURL: devicePagePath(code) });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          Sign in a device
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Enter the code your command-line tool or device shows, check which app
          asked, then approve or deny it.
        </p>
      </div>
      <DeviceApproval initialCode={code} signedInAs={session.user.email} />
    </div>
  );
}
