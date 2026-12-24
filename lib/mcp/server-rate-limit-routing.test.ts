import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";
import { authenticateMcpRequest } from "./auth";
import { handleMcpGet, handleMcpPost } from "./server";
import { mcpTools } from "./public-surface";

vi.mock("./auth", () => ({ authenticateMcpRequest:vi.fn(async () => NextResponse.json({error:"limited"}, {status:429})) }));
const mockedAuth=vi.mocked(authenticateMcpRequest);
const url="https://plaivra.com/api/mcp";
function post(body:unknown) { return handleMcpPost(new Request(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})); }

describe("MCP server-owned rate-limit lane",()=>{
 beforeEach(()=>vi.clearAllMocks());
 it.each(mcpTools.map(t=>[t.name,t.annotations.readOnlyHint?"read":"write"]))("classifies %s from the actual registered tool, not caller fields",async(name,lane)=>{
   await post({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:{rate_limit_lane:"read",readOnlyHint:true}}});
   expect(mockedAuth).toHaveBeenLastCalledWith(expect.any(Request),lane);
 });
 it("keeps authenticated discovery in the read lane",async()=>{
   await handleMcpGet(new Request(url));
   expect(mockedAuth).toHaveBeenLastCalledWith(expect.any(Request),"read");
   await post({jsonrpc:"2.0",id:1,method:"tools/list"});
   expect(mockedAuth).toHaveBeenLastCalledWith(expect.any(Request),"read");
 });
 it.each([{method:"tools/call",params:{name:"unknown"}},{method:"tools/call",params:{}}])("charges rejected unknown tool calls to read, never to the write budget",async(body)=>{
   await post({jsonrpc:"2.0",id:1,...body});
   expect(mockedAuth).toHaveBeenLastCalledWith(expect.any(Request),"read");
 });
 it.each(["notifications/initialized","notifications/cancelled"])("acknowledges data-free protocol notification %s without consuming either tool budget",async(method)=>{
   const response=await post({jsonrpc:"2.0",method});
   expect(response.status).toBe(202);
   expect(await response.text()).toBe("");
   expect(mockedAuth).not.toHaveBeenCalled();
 });
 it("answers stateless protocol ping without a user-data call",async()=>{
   const response=await post({jsonrpc:"2.0",id:1,method:"ping"});
   expect(response.status).toBe(200);
   expect(await response.json()).toMatchObject({jsonrpc:"2.0",id:1,result:{}});
   expect(mockedAuth).not.toHaveBeenCalled();
 });
 it.each(["resources/list","prompts/list","unknown"])("rejects unsupported protocol method %s before touching account state",async(method)=>{
   const response=await post({jsonrpc:"2.0",id:1,method});
   expect(response.status).toBe(404);
   expect(mockedAuth).not.toHaveBeenCalled();
 });
});
