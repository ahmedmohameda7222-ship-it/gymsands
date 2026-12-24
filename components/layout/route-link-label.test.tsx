import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
const mocks=vi.hoisted(()=>({pending:false}));
vi.mock("next/link",()=>({useLinkStatus:()=>({pending:mocks.pending})}));
import { RouteLinkLabel } from "./route-link-label";
describe("route link feedback",()=>{
  it("keeps normal labels unchanged and marks only pending navigation",()=>{
    mocks.pending=false;
    const steady=renderToStaticMarkup(<RouteLinkLabel>Today</RouteLinkLabel>);
    expect(steady).toContain("Today");
    expect(steady).not.toContain('aria-busy="true"');
    mocks.pending=true;
    const pending=renderToStaticMarkup(<RouteLinkLabel>Today</RouteLinkLabel>);
    expect(pending).toContain('aria-busy="true"');
    expect(pending).toContain("motion-safe:animate-pulse");
    expect(pending).toContain("Today");
  });
});
