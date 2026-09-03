/**
 * Shown when a navigation fails with no connection.
 *
 * Deliberately says nothing about the ledger. Showing a cached balance here
 * would be worse than showing nothing: an amount that is quietly out of date
 * is indistinguishable from one that is current.
 */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 text-center">
      <h1 className="text-xl font-semibold tracking-tight">No connection</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        FlatSplit needs the network to show what everyone owes. Amounts are never served
        from a cache, because a stale one looks exactly like a current one.
      </p>
      <p className="mt-6 text-sm text-muted-foreground">
        Note the meal down and log it when you are back on.
      </p>
    </main>
  );
}
