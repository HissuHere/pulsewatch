import { NextResponse } from "next/server";
import { getMonitor, updateMonitor, deleteMonitor } from "@/lib/repo";
import { incidentsFor, recentChecks } from "@/lib/insights";
import { monitorSchema } from "@/lib/validation";
import { badRequest, notFound, parseId, readJson } from "@/lib/api";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Details for the admin "Details" panel: the latest checks and this monitor's incidents. */
export async function GET(_req: Request, ctx: Ctx) {
  const id = parseId((await ctx.params).id);
  if (!id || !getMonitor(id)) return notFound("Monitor not found");
  return NextResponse.json({ checks: recentChecks(id, 15), incidents: incidentsFor(id, 10) });
}

export async function PUT(req: Request, ctx: Ctx) {
  const id = parseId((await ctx.params).id);
  if (!id) return notFound();
  const body = await readJson(req);
  if (body === undefined) return badRequest("Send a JSON body");
  const parsed = monitorSchema.safeParse(body);
  if (!parsed.success) return badRequest(parsed.error);
  const updated = updateMonitor(id, parsed.data);
  return updated ? NextResponse.json(updated) : notFound("Monitor not found");
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const id = parseId((await ctx.params).id);
  if (!id || !deleteMonitor(id)) return notFound("Monitor not found");
  return new NextResponse(null, { status: 204 });
}
