"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";

import { deleteCourse } from "@/lib/actions/courses";
import { deleteFile, uploadCourseFile } from "@/lib/actions/files";
import { deleteSection } from "@/lib/actions/sections";
import {
  calculateSlotCompletion,
  getFileEntryKey,
  getSlotKey,
  hasCourseLevelRequirements,
} from "@/lib/progress";
import { getSectionSlotGroups } from "@/lib/section-groups";
import { getSlotsForCourse, isRequiredSlot, type SlotDefinition } from "@/lib/slots";
import type {
  Course,
  FileEntry,
  Section,
} from "@/lib/types";
import {
  buildCourseZip,
  downloadBlob,
  getCourseZipFilename,
} from "@/lib/zip";
import { CourseDialog } from "@/components/course-dialog";
import { CourseExportReview } from "@/components/course-export-review";
import { CourseReadiness } from "@/components/course-readiness";
import { SectionDialog } from "@/components/section-dialog";
import { TheoryDocumentRow } from "@/components/theory-document-row";
import { WorkspaceProgress } from "@/components/workspace-progress";
import shell from "@/components/workspace-shell.module.css";
import styles from "@/components/course-detail.module.css";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type CourseDetailProps = {
  course: Course;
  sections: Section[];
  courseLevelSlots: SlotDefinition[];
  courseLevelFileEntries: FileEntry[];
  allFileEntries: FileEntry[];
};

type CourseSlotGroup = {
  title: string;
  slots: SlotDefinition[];
};

const COURSE_LEVEL_GROUP_ORDER = [
  "Reports",
  "Mid",
  "Final",
  "Outline",
  "Other Documents",
];

function getCourseLevelGroupTitle(slot: SlotDefinition) {
  const category = slot.category;

  if (category.includes("combined_cer") || category.includes("course_report")) {
    return "Reports";
  }

  if (category.includes("mid")) {
    return "Mid";
  }

  if (category.includes("final")) {
    return "Final";
  }

  if (
    category.includes("course_outline") ||
    category.includes("assessment_criteria") ||
    category.includes("manual") ||
    category.includes("obe")
  ) {
    return "Outline";
  }

  return "Other Documents";
}

function groupCourseLevelSlots(slots: SlotDefinition[]): CourseSlotGroup[] {
  const groups = new Map<string, SlotDefinition[]>();

  for (const slot of slots) {
    const title = getCourseLevelGroupTitle(slot);
    groups.set(title, [...(groups.get(title) ?? []), slot]);
  }

  return Array.from(groups, ([title, groupedSlots]) => ({
    title,
    slots: groupedSlots,
  })).sort(
    (left, right) =>
      COURSE_LEVEL_GROUP_ORDER.indexOf(left.title) -
      COURSE_LEVEL_GROUP_ORDER.indexOf(right.title),
  );
}

function courseFileId(slot: SlotDefinition) {
  return `course-file-${slot.category}`;
}

export function CourseDetail({
  course,
  sections,
  courseLevelSlots,
  courseLevelFileEntries,
  allFileEntries,
}: CourseDetailProps) {
  const router = useRouter();
  const [courseDialogOpen, setCourseDialogOpen] = useState(false);
  const [deleteCourseOpen, setDeleteCourseOpen] = useState(false);
  const [sectionDialogOpen, setSectionDialogOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<Section | null>(null);
  const [deletingSection, setDeletingSection] = useState<Section | null>(null);
  const [isDeletingCourse, setIsDeletingCourse] = useState(false);
  const [isDeletingSection, setIsDeletingSection] = useState(false);
  const deleteCoursePending = useRef(false);
  const deleteSectionPending = useRef(false);
  const [sectionSearch, setSectionSearch] = useState("");
  const sectionSearchInput = useRef<HTMLInputElement>(null);
  const [courseEntries, setCourseEntries] = useState(courseLevelFileEntries);
  const [pendingCourseFiles, setPendingCourseFiles] = useState(0);
  const pendingCourseFilesRef = useRef(0);
  const sectionSlots = useMemo(
    () => getSlotsForCourse(course.course_type, "section"),
    [course.course_type],
  );
  const sectionSlotGroups = useMemo(
    () => getSectionSlotGroups(sectionSlots, course.course_type),
    [sectionSlots, course.course_type],
  );
  const courseLevelGroups = useMemo(
    () => groupCourseLevelSlots(courseLevelSlots),
    [courseLevelSlots],
  );
  const courseEntryBySlotKey = useMemo(() => {
    const map = new Map<string, FileEntry>();

    for (const entry of courseEntries) {
      map.set(getFileEntryKey(entry), entry);
    }

    return map;
  }, [courseEntries]);
  const showCourseLevelDocuments = hasCourseLevelRequirements(course, sections);
  const isProjectCourse = course.course_type === "Project";
  const courseLevelCompletion = calculateSlotCompletion(
    showCourseLevelDocuments ? courseLevelSlots : [],
    courseEntries,
  );

  function openCreateSectionDialog() {
    setEditingSection(null);
    setSectionDialogOpen(true);
  }

  function openEditSectionDialog(section: Section) {
    setEditingSection(section);
    setSectionDialogOpen(true);
  }

  async function confirmDeleteCourse() {
    if (deleteCoursePending.current) return;
    deleteCoursePending.current = true;
    setIsDeletingCourse(true);
    try {
      await deleteCourse(course.id);
      setDeleteCourseOpen(false);
      toast.success("Course deleted.");
      router.push("/");
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to delete course.",
      );
    } finally {
      deleteCoursePending.current = false;
      setIsDeletingCourse(false);
    }
  }

  async function confirmDeleteSection() {
    if (!deletingSection || deleteSectionPending.current) {
      return;
    }

    deleteSectionPending.current = true;
    setIsDeletingSection(true);
    try {
      await deleteSection(deletingSection.id, course.id);
      setDeletingSection(null);
      toast.success("Section deleted.");
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to delete section.",
      );
    } finally {
      deleteSectionPending.current = false;
      setIsDeletingSection(false);
    }
  }

  async function handleCourseFileUpload(slot: SlotDefinition, file: File) {
    const slotKey = getSlotKey(slot);
    trackCourseFiles(1);
    try {
      const uploadedEntry = await uploadCourseFile(
        file,
        slot,
        course.id,
        course,
      );

      toast.success("File uploaded.");
      setCourseEntries((current) => [
        uploadedEntry,
        ...current.filter((entry) => getFileEntryKey(entry) !== slotKey),
      ]);

      return uploadedEntry;
    } finally {
      trackCourseFiles(-1);
    }
  }

  function trackCourseFiles(change: 1 | -1) {
    pendingCourseFilesRef.current += change;
    setPendingCourseFiles(pendingCourseFilesRef.current);
  }

  async function handleCourseFileDelete(fileEntry: FileEntry) {
    trackCourseFiles(1);
    try {
      await deleteFile(fileEntry.id, fileEntry.storage_path);
      setCourseEntries((current) => current.filter((entry) => entry.id !== fileEntry.id));
    } finally {
      trackCourseFiles(-1);
    }
  }

  async function handleExportZip() {
    if (pendingCourseFilesRef.current > 0) {
      throw new Error("Wait for uploads and deletions to finish before exporting.");
    }
    const blob = await buildCourseZip({ course, sections, fileEntries: exportEntries });
    downloadBlob(blob, getCourseZipFilename(course));
    toast.success("Course ZIP exported.");
  }

  const sectionCompletions = sections.map((section) => {
    const entries = allFileEntries.filter((entry) => entry.section_id === section.id);
    const uploadedSlots = new Set(entries.map(getFileEntryKey));
    return {
      section,
      entries,
      completion: calculateSlotCompletion(sectionSlots, entries),
      missing: sectionSlots.filter((slot) => isRequiredSlot(slot) && !uploadedSlots.has(getSlotKey(slot))),
    };
  });
  const exportEntries = [...courseEntries, ...sectionCompletions.flatMap(({ entries }) => entries)];
  const missingSections = sectionCompletions.flatMap(({ section, missing }) =>
    missing.length ? [{
      id: section.id,
      label: section.section_label,
      href: `/courses/${course.id}/sections/${section.id}${course.course_type === "Theory" ? "?review=missing" : ""}`,
      labels: missing.map((slot) => slot.label),
    }] : [],
  );
  const missingCourseFiles = showCourseLevelDocuments
    ? courseLevelSlots.filter((slot) => isRequiredSlot(slot) && !courseEntryBySlotKey.has(getSlotKey(slot)))
      .map((slot) => ({ id: courseFileId(slot), label: slot.label }))
    : [];
  const requiredUploaded = sectionCompletions.reduce(
    (total, { completion }) => total + completion.uploaded,
    courseLevelCompletion.uploaded,
  );
  const completedSections = sectionCompletions.filter(
    ({ completion }) => completion.required > 0 && completion.uploaded >= completion.required,
  ).length;
  const normalizedSectionSearch = sections.length > 4 ? sectionSearch.trim().toLowerCase() : "";
  const visibleSections = sectionCompletions.filter(({ section }) =>
    `${section.section_label} ${section.teacher_initial} ${section.role}`
      .toLowerCase()
      .includes(normalizedSectionSearch),
  );

  function clearSectionSearch() {
    setSectionSearch("");
    sectionSearchInput.current?.focus();
  }

  return (
    <div className={shell.workspace}>
      <div className={shell.toolbar}>
        <Breadcrumb items={[{ label: "Dashboard", href: "/" }, { label: course.course_code }]} />
        <div className={shell.toolbarMain}>
          <div className={`${shell.heading} ${styles.heading}`}>
            <h1>
              <span className="font-mono text-[.88em]">{course.course_code}</span>{" "}
              <span className={styles.courseName}>{course.course_name}</span>
            </h1>
            <p>{course.semester} <span aria-hidden="true"> · </span> Coordinator: {course.coordinator_initial} <span aria-hidden="true"> · </span> {course.course_type}</p>
          </div>
          <div className={shell.toolbarActions}>
            {!isProjectCourse ? (
              <CourseExportReview
                requiredUploaded={requiredUploaded}
                fileCount={exportEntries.length}
                pendingFiles={pendingCourseFiles > 0}
                missingSections={missingSections}
                missingCourseFiles={missingCourseFiles}
                onExport={handleExportZip}
              />
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button aria-label="Course actions" variant="ghost" size="icon" className={shell.iconButton} />}>
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setCourseDialogOpen(true)}>Edit course</DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={() => setDeleteCourseOpen(true)}>Delete course</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {isProjectCourse ? (
        <section className={`${shell.surface} ${styles.project}`}>
          <h2>Coming soon...</h2>
          <p>Project course uploads and exports are paused while the folder structure and file distribution are finalized. You can still edit or delete this course for now.</p>
        </section>
      ) : (
        <div className={styles.content}>
          <section className={styles.sections}>
            <div className={`${shell.sectionHeader} ${styles.sectionHeading}`}>
              <div>
                <h2>Sections</h2>
                <p>{sections.length} {sections.length === 1 ? "section" : "sections"}{sections.length > 0 ? ` · ${completedSections} complete · ${sections.length - completedSections} remaining` : ""}</p>
              </div>
              <Button className={shell.primaryButton} onClick={openCreateSectionDialog}><Plus /> Add Section</Button>
            </div>
            {sections.length > 4 ? (
              <div className={styles.search}>
                <label htmlFor="section-search">Find section</label>
                <input
                  ref={sectionSearchInput}
                  id="section-search"
                  type="search"
                  value={sectionSearch}
                  onChange={(event) => setSectionSearch(event.target.value)}
                  placeholder="Search sections or teachers"
                />
                <span className={styles.searchCount} role="status">
                  {normalizedSectionSearch ? `${visibleSections.length} of ${sections.length} sections` : ""}
                </span>
              </div>
            ) : null}
            {sections.length === 0 ? (
              <div className={shell.empty}>
                <h3>No sections yet</h3>
                <p>Add the first section to start uploading section-level course files.</p>
                <Button className={shell.primaryButton} onClick={openCreateSectionDialog}><Plus /> Add your first section</Button>
              </div>
            ) : visibleSections.length === 0 ? (
              <div className={shell.empty}>
                <h3>No matching sections</h3>
                <p>Try another section label, teacher initial, or role.</p>
                <Button variant="outline" className={shell.secondaryButton} onClick={clearSectionSearch}>Clear search</Button>
              </div>
            ) : (
              <div className={styles.sectionList}>
                {visibleSections.map(({ section, completion }) => (
                  <div key={section.id} className={styles.sectionRow}>
                    <Link href={`/courses/${course.id}/sections/${section.id}`} className={styles.sectionLink}>
                      <div className={styles.sectionIdentity}>
                        <h3>Section {section.section_label}</h3>
                        <p>Teacher: {section.teacher_initial}{section.role === "Module Leader" || section.role === "Both" ? ` · Module Leader: ${section.teacher_initial}` : ""}</p>
                      </div>
                      <div className={styles.sectionProgress}><WorkspaceProgress uploaded={completion.uploaded} required={completion.required} compact showRemaining inLink /></div>
                    </Link>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button aria-label={`Open actions for section ${section.section_label}`} variant="ghost" size="icon" className={shell.iconButton} />}><MoreHorizontal /></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-32">
                        <DropdownMenuItem onClick={() => openEditSectionDialog(section)}>Edit</DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onClick={() => setDeletingSection(section)}>Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ))}
              </div>
            )}
          </section>
          <CourseReadiness courseId={course.id} groups={sectionSlotGroups} sections={sectionCompletions} />
          {showCourseLevelDocuments ? (
            <section className={styles.documents}>
              <div className={`${shell.sectionHeader} ${styles.sectionHeading}`}>
                <div><h2>Course-level documents</h2><p>Module Leader files</p></div>
                <div className={styles.courseProgress}><WorkspaceProgress uploaded={courseLevelCompletion.uploaded} required={courseLevelCompletion.required} label="Course-level files" compact showRemaining /></div>
              </div>
              <div className={styles.groups}>
                {courseLevelGroups.map((group) => {
                  const completion = calculateSlotCompletion(group.slots, courseEntries);
                  return (
                    <section key={group.title} className={styles.documentGroup}>
                      <header className={styles.documentGroupHeading}>
                        <h3>{group.title}</h3>
                        <span>{completion.uploaded} / {completion.required} required</span>
                      </header>
                      {group.slots.map((slot) => {
                        const key = getSlotKey(slot);
                        return (
                          <div
                            key={key}
                            id={courseFileId(slot)}
                            tabIndex={-1}
                            aria-label={slot.label}
                            role="group"
                            data-document-row-target
                            className={styles.documentTarget}
                          >
                            <TheoryDocumentRow
                              slot={slot}
                              fileEntry={courseEntryBySlotKey.get(key) ?? null}
                              onUpload={handleCourseFileUpload}
                              onDelete={handleCourseFileDelete}
                            />
                          </div>
                        );
                      })}
                    </section>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      )}

      {courseDialogOpen ? (
        <CourseDialog
          key={course.id}
          course={course}
          open={courseDialogOpen}
          onOpenChange={setCourseDialogOpen}
          onSaved={() => router.refresh()}
        />
      ) : null}

      {sectionDialogOpen ? (
        <SectionDialog
          key={editingSection?.id ?? "new-section"}
          courseId={course.id}
          section={editingSection}
          open={sectionDialogOpen}
          onOpenChange={setSectionDialogOpen}
          onSaved={() => router.refresh()}
        />
      ) : null}

      <AlertDialog open={deleteCourseOpen} onOpenChange={(open) => { if (!deleteCoursePending.current) setDeleteCourseOpen(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete course?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete {course.course_code}, its sections, and related
              file records. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingCourse}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={isDeletingCourse}
              onClick={confirmDeleteCourse}
            >
              {isDeletingCourse ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(deletingSection)}
        onOpenChange={(open) => {
          if (!open && !deleteSectionPending.current) {
            setDeletingSection(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete section?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete Section {deletingSection?.section_label} and any
              related file records. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingSection}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={isDeletingSection}
              onClick={confirmDeleteSection}
            >
              {isDeletingSection ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
