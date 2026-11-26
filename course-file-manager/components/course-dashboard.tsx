"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";

import { deleteCourse } from "@/lib/actions/courses";
import type { CompletionSummary } from "@/lib/progress";
import { COURSE_TYPES, type Course, type CourseType } from "@/lib/types";
import { CourseDialog } from "@/components/course-dialog";
import { ResumeSectionLink, type ResumeSection } from "@/components/section-resume";
import { WorkspaceProgress } from "@/components/workspace-progress";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import shell from "@/components/workspace-shell.module.css";
import styles from "@/components/course-dashboard.module.css";

type CourseDashboardProps = {
  courses: CourseDashboardItem[];
  sections: ResumeSection[];
};
type CourseDashboardItem = Course & { completion: CompletionSummary };
type TypeFilter = CourseType | "all";
type CourseSort = "default" | "most-missing";

const TYPE_FILTER_STORAGE_KEY = "course-file-manager-type-filter";
const SEMESTER_FILTER_STORAGE_KEY = "course-file-manager-semester-filter";
const INCOMPLETE_FILTER_STORAGE_KEY = "course-file-manager-incomplete-filter";
const SORT_STORAGE_KEY = "course-file-manager-course-sort";
const SORT_LABELS: Record<CourseSort, string> = {
  default: "Default order",
  "most-missing": "Most files missing",
};

function countMissingFiles({ required, uploaded }: CompletionSummary) {
  return Math.max(0, required - uploaded);
}

function storeFilter(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Filtering remains available when browser storage is disabled.
  }
}

export function CourseDashboard({ courses, sections }: CourseDashboardProps) {
  const router = useRouter();
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [semesterFilter, setSemesterFilter] = useState("all");
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const [courseSort, setCourseSort] = useState<CourseSort>("default");
  const [query, setQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [deletingCourse, setDeletingCourse] = useState<Course | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const deleteInFlight = useRef(false);

  const semesters = useMemo(
    () => Array.from(new Set(courses.map((course) => course.semester))).sort((a, b) => a.localeCompare(b)),
    [courses],
  );
  const initialSemesters = useRef(semesters);
  const effectiveSemester = semesterFilter === "all" || semesters.includes(semesterFilter) ? semesterFilter : "all";
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredCourses = courses.filter((course) => {
    const matchesSearch = !normalizedQuery || [course.course_code, course.course_name, course.coordinator_initial]
      .some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
    return matchesSearch && (typeFilter === "all" || course.course_type === typeFilter)
      && (effectiveSemester === "all" || course.semester === effectiveSemester)
      && (!incompleteOnly || countMissingFiles(course.completion) > 0);
  });
  if (courseSort === "most-missing") {
    filteredCourses.sort((a, b) => countMissingFiles(b.completion) - countMissingFiles(a.completion));
  }
  const filtersActive = Boolean(normalizedQuery) || typeFilter !== "all" || effectiveSemester !== "all" || incompleteOnly;
  const hasResults = filteredCourses.length > 0;

  useEffect(() => {
    let storedType: string | null = null;
    let storedSemester: string | null = null;
    let storedIncomplete: string | null = null;
    let storedSort: string | null = null;
    try {
      storedType = localStorage.getItem(TYPE_FILTER_STORAGE_KEY);
      storedSemester = localStorage.getItem(SEMESTER_FILTER_STORAGE_KEY);
      storedIncomplete = localStorage.getItem(INCOMPLETE_FILTER_STORAGE_KEY);
      storedSort = localStorage.getItem(SORT_STORAGE_KEY);
    } catch {
      // The default filters work without storage.
    }
    const timeout = window.setTimeout(() => {
      if (storedType === "all" || COURSE_TYPES.includes(storedType as CourseType)) {
        setTypeFilter(storedType as TypeFilter);
      }
      if (storedSemester && (storedSemester === "all" || initialSemesters.current.includes(storedSemester))) {
        setSemesterFilter(storedSemester);
      } else if (storedSemester) {
        storeFilter(SEMESTER_FILTER_STORAGE_KEY, "all");
      }
      setIncompleteOnly(storedIncomplete === "true");
      if (storedSort === "default" || storedSort === "most-missing") {
        setCourseSort(storedSort);
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  function updateTypeFilter(value: TypeFilter) {
    setTypeFilter(value);
    storeFilter(TYPE_FILTER_STORAGE_KEY, value);
  }
  function updateSemesterFilter(value: string) {
    setSemesterFilter(value);
    storeFilter(SEMESTER_FILTER_STORAGE_KEY, value);
  }
  function updateIncompleteFilter(value: boolean) {
    setIncompleteOnly(value);
    storeFilter(INCOMPLETE_FILTER_STORAGE_KEY, String(value));
  }
  function updateCourseSort(value: string | null) {
    if (value === "default" || value === "most-missing") {
      setCourseSort(value);
      storeFilter(SORT_STORAGE_KEY, value);
    }
  }
  function clearSearch() {
    setQuery("");
    searchInput.current?.focus();
  }
  function clearFilters() {
    clearSearch();
    updateTypeFilter("all");
    updateSemesterFilter("all");
    updateIncompleteFilter(false);
  }
  function openCreateDialog() {
    setEditingCourse(null);
    setDialogOpen(true);
  }
  function openEditDialog(course: Course) {
    setEditingCourse(course);
    setDialogOpen(true);
  }
  async function confirmDelete() {
    if (!deletingCourse || deleteInFlight.current) return;
    deleteInFlight.current = true;
    setDeletePending(true);
    try {
      await deleteCourse(deletingCourse.id);
      setDeletingCourse(null);
      toast.success("Course deleted.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to delete course.");
    } finally {
      deleteInFlight.current = false;
      setDeletePending(false);
    }
  }

  return (
    <div className={`${shell.workspace} ${styles.dashboard}`}>
      <div className={styles.headingRow}>
        <div className={shell.heading}>
          <h1>Courses</h1>
          <p className={styles.subtitle}>Manage course records and track document progress.</p>
        </div>
        <div className={styles.headingActions}>
          <ResumeSectionLink courses={courses} sections={sections} />
          <Button className={shell.primaryButton} onClick={openCreateDialog}><Plus /> Add Course</Button>
        </div>
      </div>

      <div className={styles.filters}>
        <div className={styles.filterControls}>
          <div className={styles.search}>
            <Search aria-hidden="true" className={styles.searchIcon} />
            <Input
              ref={searchInput}
              aria-label="Search courses"
              placeholder="Search courses"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={styles.searchInput}
            />
            {query && <button type="button" className={styles.clearSearch} aria-label="Clear search" onClick={clearSearch}><X aria-hidden="true" /></button>}
          </div>
          <Select value={effectiveSemester} onValueChange={(value) => { if (value) updateSemesterFilter(value); }}>
            <SelectTrigger aria-label="Filter by semester" className={styles.semesterSelect}>
              <SelectValue>{effectiveSemester === "all" ? "All semesters" : effectiveSemester}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All semesters</SelectItem>
              {semesters.map((semester) => <SelectItem key={semester} value={semester}>{semester}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className={styles.segmented} role="group" aria-label="Filter by course type">
            {(["all", ...COURSE_TYPES] as TypeFilter[]).map((type) => (
              <button key={type} type="button" aria-pressed={typeFilter === type} onClick={() => updateTypeFilter(type)}>{type === "all" ? "All" : type}</button>
            ))}
          </div>
        </div>
        <div className={styles.resultsBar}>
          <div className={styles.results}>
            <span role="status">
              {filtersActive && courses.length > 0
                ? `${filteredCourses.length} of ${courses.length} ${courses.length === 1 ? "course" : "courses"}`
                : `${courses.length} ${courses.length === 1 ? "course" : "courses"}`}
            </span>
            {filtersActive && hasResults && <button type="button" className={styles.clearFilters} onClick={clearFilters}>Clear filters</button>}
          </div>
          <div className={styles.viewControls}>
            <label className={styles.incompleteFilter}>
              <input
                type="checkbox"
                checked={incompleteOnly}
                onChange={(event) => updateIncompleteFilter(event.target.checked)}
              />
              Incomplete only
            </label>
            <Select value={courseSort} onValueChange={updateCourseSort}>
              <SelectTrigger aria-label="Sort courses" className={styles.sortSelect}>
                <SelectValue>{SORT_LABELS[courseSort]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">{SORT_LABELS.default}</SelectItem>
                <SelectItem value="most-missing">{SORT_LABELS["most-missing"]}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {hasResults ? (
        <div className={styles.grid}>
          {filteredCourses.map((course) => (
            <article key={course.id} className={styles.card}>
              <Link href={`/courses/${course.id}`} className={styles.cardLink}>
                <div className={styles.cardHeading}>
                  <h2 className="font-mono">{course.course_code}</h2>
                  <p>{course.course_name}</p>
                </div>
                <div className={styles.metadata}>
                  <span className={shell.badge}>{course.course_type}</span>
                  <span>{course.semester}</span>
                </div>
                <WorkspaceProgress
                  label="Files uploaded"
                  uploaded={course.completion.uploaded}
                  required={course.completion.required}
                  showRemaining={incompleteOnly || courseSort === "most-missing"}
                  inLink
                />
              </Link>
              <div className={styles.cardActions}>
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button aria-label={`Open actions for ${course.course_code}`} variant="ghost" size="icon" className={shell.iconButton} />}><MoreHorizontal /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-32">
                    <DropdownMenuItem onClick={() => openEditDialog(course)}>Edit</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setDeletingCourse(course)}>Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className={`${shell.empty} ${styles.empty}`}>
          <h2>{courses.length === 0 ? "No courses yet" : "No courses match these filters"}</h2>
          <p>{courses.length === 0 ? "Add your first course to start organizing its documents." : "Try another search or clear your filters to see more courses."}</p>
          {courses.length === 0 ? <Button className={shell.primaryButton} onClick={openCreateDialog}><Plus /> Add your first course</Button> : <Button variant="outline" className={shell.secondaryButton} onClick={clearFilters}>Clear filters</Button>}
        </div>
      )}

      {dialogOpen && <CourseDialog key={editingCourse?.id ?? "new-course"} course={editingCourse} open={dialogOpen} onOpenChange={setDialogOpen} onSaved={() => router.refresh()} />}
      <AlertDialog open={Boolean(deletingCourse)} onOpenChange={(open) => { if (!open && !deletePending) setDeletingCourse(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete course?</AlertDialogTitle>
            <AlertDialogDescription>This will delete {deletingCourse?.course_code} and any related sections or file records. This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={deletePending} className="bg-destructive text-white hover:bg-destructive/90" onClick={confirmDelete}>{deletePending ? "Deleting…" : "Delete"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
