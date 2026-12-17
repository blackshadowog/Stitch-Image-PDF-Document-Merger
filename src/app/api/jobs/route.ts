import { db } from "@/db";
import { insertLocalJob, listLocalJobs } from "@/db/localStore";
import { mergeJobs } from "@/db/schema";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  if (db) {
    try {
      const rows = await db
        .select()
        .from(mergeJobs)
        .orderBy(desc(mergeJobs.createdAt))
        .limit(24);
      return NextResponse.json({ jobs: rows, storage: "postgres" });
    } catch {
      // Fall back to local JSON store when Postgres is unavailable
    }
  }
  const jobs = await listLocalJobs(24);
  return NextResponse.json({ jobs, storage: "local" });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const payload = {
      fileName: String(body.fileName ?? "merged.png").slice(0, 512),
      format: String(body.format ?? "png").slice(0, 32),
      layout: String(body.layout ?? "vertical").slice(0, 32),
      fileCount: Number(body.fileCount ?? 0),
      outputWidth: body.outputWidth ? Number(body.outputWidth) : null,
      outputHeight: body.outputHeight ? Number(body.outputHeight) : null,
      sizeBytes: body.sizeBytes ? Number(body.sizeBytes) : null,
    };

    if (db) {
      try {
        const [row] = await db.insert(mergeJobs).values(payload).returning();
        return NextResponse.json({ job: row, storage: "postgres" });
      } catch {
        // Fall back to local JSON store when Postgres is unavailable
      }
    }

    const row = await insertLocalJob(payload);
    return NextResponse.json({ job: row, storage: "local" });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 400 });
  }
}
