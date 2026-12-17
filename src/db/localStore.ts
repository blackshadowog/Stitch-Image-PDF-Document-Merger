import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface LocalMergeJob {
  id: number;
  fileName: string;
  format: string;
  layout: string;
  fileCount: number;
  outputWidth: number | null;
  outputHeight: number | null;
  sizeBytes: number | null;
  createdAt: string;
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "merge-jobs.json");

async function readAllJobs(): Promise<LocalMergeJob[]> {
  try {
    const raw = await readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function listLocalJobs(limit = 24): Promise<LocalMergeJob[]> {
  const jobs = await readAllJobs();
  return jobs.slice(0, limit);
}

export async function insertLocalJob(
  input: Omit<LocalMergeJob, "id" | "createdAt">
): Promise<LocalMergeJob> {
  const jobs = await readAllJobs();
  const nextId = jobs.reduce((max, j) => Math.max(max, Number(j.id) || 0), 0) + 1;
  const row: LocalMergeJob = {
    id: nextId,
    ...input,
    createdAt: new Date().toISOString(),
  };
  const updated = [row, ...jobs].slice(0, 50);
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(DATA_FILE, JSON.stringify(updated, null, 2), "utf8");
  return row;
}
