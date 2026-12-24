import {describe,it,expect,vi} from "vitest";
import {authenticateMcpRequest,type McpContext} from "./auth";
import {handleMcpPost} from "./server";
import {MCP_SCOPES} from "./scopes";

vi.mock("./auth",()=>({authenticateMcpRequest:vi.fn()}));

describe("authenticated custom exercise MCP request",()=>{
 it("returns actionable role guidance before any idempotency claim or exercise write",async()=>{
  const rpc=vi.fn();
  const insert=vi.fn(async()=>({error:null}));
  const from=vi.fn(()=>({insert}));
  const ctx={supabase:{rpc,from},userId:"11111111-1111-4111-8111-111111111111",connectionId:"22222222-2222-4222-8222-222222222222",scopes:[MCP_SCOPES.workoutsWrite]} as unknown as McpContext;
  vi.mocked(authenticateMcpRequest).mockResolvedValue(ctx);
  const response=await handleMcpPost(new Request("https://plaivra.com/api/mcp",{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"create_custom_exercise",arguments:{
    name:"Fixture only",equipment:"Bodyweight",instructions:"Fixture",confirm:true,idempotency_key:"stabilizer-contract-test",
    muscle_mapping:[
     {muscle_target:"quadriceps.vastus_medialis",role:"primary",contribution:1,side_scope:"bilateral"},
     {muscle_target:"spinal_erectors.lower",role:"stabilizer",contribution:0.25,side_scope:"bilateral"}
    ]
   }}})
  }));
  const body=await response.json();
  expect(response.status).toBe(200);
  expect(body.result.structuredContent).toMatchObject({ok:false,code:"invalid_input",message:expect.stringMatching(/stabilizer[^.]*0/i)});
  expect(rpc).not.toHaveBeenCalled();
  expect(from.mock.calls).toEqual([["mcp_audit_logs"]]);
  expect(insert).toHaveBeenCalledOnce();
 });
});
