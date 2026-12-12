import { NextResponse } from "next/server";
import { getRequestMembership } from "@/lib/server-membership";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";

const response = (body:unknown,status=200) => NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});

export async function GET(request:Request) {
  const member = await getRequestMembership(request);
  if ("status" in member) return response({error:member.error},member.status);
  if (!member.userId) return response({error:"Sign in to update Pantry."},401);
  try {
    const {data,error} = await getSupabaseAdminClient().rpc("mealcaddie_inventory_writes_paused");
    if (!error && typeof data === "boolean") return response({paused:data});
  } catch { /* Keep device mutation unavailable when the status cannot be verified. */ }
  return response({error:"Pantry updates are temporarily unavailable. Your saved records are still available."},503);
}
