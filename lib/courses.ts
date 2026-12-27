import "server-only";
import fs from "fs";
import path from "path";
import { v4 as uuid } from "uuid";
import { getSupabaseAdmin, isSupabaseEnabled } from "./supabaseServer";

export interface CourseItem {
  id: string;
  name: string;
}

export interface CoursesResult {
  courses: CourseItem[];
  needsMigration?: boolean;
}

const DEFAULT_COURSE_NAMES = [
  "B.Tech CSE",
  "B.Tech AI/ML",
  "B.Tech Data Science",
  "B.Tech ECE",
  "BCA",
  "BBA",
  "B.Pharm",
  "MBA",
  "MCA",
];

const LOCAL_FILE = path.join(process.cwd(), ".saitm-courses.json");

let coursesCache: { at: number; result: CoursesResult } | null = null;
const CACHE_TTL_MS = 60_000;

export function invalidateCoursesCache() {
  coursesCache = null;
}

function defaultCourseItems(): CourseItem[] {
  return DEFAULT_COURSE_NAMES.map((name) => ({ id: name, name }));
}

function loadLocal(): CourseItem[] {
  try {
    if (fs.existsSync(LOCAL_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_FILE, "utf8")) as CourseItem[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Fall back to defaults
  }
  const seeded = defaultCourseItems();
  saveLocal(seeded);
  return seeded;
}

function saveLocal(items: CourseItem[]): void {
  try {
    fs.writeFileSync(LOCAL_FILE, JSON.stringify(items, null, 2), "utf8");
  } catch {
    // Ignore write failure on read-only filesystems
  }
}

export async function listCourses(): Promise<CoursesResult> {
  if (coursesCache && Date.now() - coursesCache.at < CACHE_TTL_MS) {
    return coursesCache.result;
  }

  if (!isSupabaseEnabled()) {
    const result = { courses: loadLocal().sort((a, b) => a.name.localeCompare(b.name)) };
    coursesCache = { at: Date.now(), result };
    return result;
  }

  try {
    const sb = getSupabaseAdmin();
    const { data, error } = await sb
      .from("courses")
      .select("id, name")
      .order("name", { ascending: true });
    if (error) {
      // Table not created yet — return defaults gracefully with needsMigration hint
      return { courses: defaultCourseItems(), needsMigration: true };
    }
    const result = {
      courses: (data || []).map((r) => ({ id: r.id, name: r.name })),
    };
    coursesCache = { at: Date.now(), result };
    return result;
  } catch {
    return { courses: defaultCourseItems(), needsMigration: true };
  }
}

export async function addCourse(name: string, createdBy: string): Promise<CourseItem> {
  const clean = name.trim();
  if (!clean) throw new Error("Course name is required.");

  if (!isSupabaseEnabled()) {
    const list = loadLocal();
    const dup = list.find((c) => c.name.toLowerCase() === clean.toLowerCase());
    if (dup) throw new Error(`Course "${clean}" already exists.`);
    const item: CourseItem = { id: uuid(), name: clean };
    list.push(item);
    saveLocal(list);
    invalidateCoursesCache();
    return item;
  }

  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("courses")
    .insert({ name: clean, created_by: createdBy })
    .select("id, name")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new Error(`Course "${clean}" already exists.`);
    }
    throw error;
  }
  invalidateCoursesCache();
  return { id: data.id, name: data.name };
}

export async function deleteCourse(id: string): Promise<boolean> {
  if (!isSupabaseEnabled()) {
    const list = loadLocal();
    const next = list.filter((c) => c.id !== id && c.name !== id);
    if (next.length === list.length) return false;
    saveLocal(next);
    invalidateCoursesCache();
    return true;
  }

  const sb = getSupabaseAdmin();
  const { error, count } = await sb
    .from("courses")
    .delete({ count: "exact" })
    .eq("id", id);
  if (error) throw error;
  invalidateCoursesCache();
  return (count || 0) > 0;
}
