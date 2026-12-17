import { pgTable, serial, varchar, integer, timestamp, text } from "drizzle-orm/pg-core";

export const mergeJobs = pgTable("merge_jobs", {
  id: serial("id").primaryKey(),
  fileName: varchar("file_name", { length: 512 }).notNull(),
  format: varchar("format", { length: 32 }).notNull(),
  layout: varchar("layout", { length: 32 }).notNull(),
  fileCount: integer("file_count").notNull(),
  outputWidth: integer("output_width"),
  outputHeight: integer("output_height"),
  sizeBytes: integer("size_bytes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type MergeJob = typeof mergeJobs.$inferSelect;
export type NewMergeJob = typeof mergeJobs.$inferInsert;
