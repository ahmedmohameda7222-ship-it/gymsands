import { CardGridSkeleton } from "@/components/ui/state-views";

export default function PrivateRouteLoading() {
  return <div aria-busy="true"><CardGridSkeleton count={3} rows={3} /></div>;
}
