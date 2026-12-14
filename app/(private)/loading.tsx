/** A cheap, data-free shell while the App Router streams private content. */
export default function PrivateRouteLoading() {
  return (
    <div data-private-route-loading role="status" aria-busy="true" aria-label="Loading content" className="space-y-4" >
      <div aria-hidden="true" className="space-y-3">
        <div className="h-7 w-40 max-w-full rounded-lg bg-muted" />
        <div className="h-4 w-56 max-w-full rounded-md bg-muted" />
      </div>
      <div aria-hidden="true" className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <div className="h-5 w-32 rounded-md bg-muted" />
        <div className="h-4 w-full rounded-md bg-muted" />
        <div className="h-4 w-2/3 rounded-md bg-muted" />
      </div>
    </div>
  );
}
