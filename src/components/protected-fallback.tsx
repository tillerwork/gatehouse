/** What protected layouts show while the server checks the session. */
export function ProtectedFallback() {
  return (
    <p role="status" className="text-sm text-zinc-500">
      Checking your session…
    </p>
  );
}
