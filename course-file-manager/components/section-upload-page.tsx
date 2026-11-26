"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, FileArchive } from "lucide-react";
import { toast } from "sonner";

import {
  deleteFile,
  getFileEntriesBySection,
  replaceFile,
  uploadFile,
} from "@/lib/actions/files";
import { getUploadExtensionOverride } from "@/lib/file-extensions";
import {
  generateFilename,
  getAlreadyFormattedQuizQuestionFilename,
} from "@/lib/naming";
import { isRequiredSlot, type SlotDefinition } from "@/lib/slots";
import { getFileEntryKey, getSlotKey } from "@/lib/progress";
import { getSectionSlotGroups, type SectionSlotGroup } from "@/lib/section-groups";
import type { Course, FileEntry, Section } from "@/lib/types";
import {
  buildSectionZip,
  downloadBlob,
  getSectionZipFilename,
} from "@/lib/zip";
import { SlotCard } from "@/components/slot-card";
import {
  getRepresentativeSlots,
  RepresentativeBatchButton,
  RepresentativeBatchUpload,
  type RepresentativeUpload,
  type RepresentativeUploadResult,
} from "@/components/representative-batch-upload";
import { TheorySectionWorkspace } from "@/components/theory-section-workspace";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress";

type SectionUploadPageProps = {
  course: Course;
  section: Section;
  slots: SlotDefinition[];
  fileEntries: FileEntry[];
};


const RECORD_GROUP_TITLES = new Set(["Gradesheet", "Attendance report"]);

const DOCUMENT_GROUP_TITLES = new Set([
  "Class Routine",
  "Lecture Sample",
  "Teacher's Profile",
]);

function getDefaultQuizQuestionSlotKey(slot: SlotDefinition) {
  const match = slot.category.match(/^theory_quiz_([123])_question_set_b$/);

  if (!match) {
    return null;
  }

  return `theory_quiz_${match[1]}_question::${slot.quizNumber ?? ""}`;
}

function isQuizQuestionSlot(slot: SlotDefinition) {
  return (
    slot.category.startsWith("theory_quiz_") &&
    (slot.category.endsWith("_question") ||
      slot.category.endsWith("_question_set_b"))
  );
}

function isQuizGroup(group: SectionSlotGroup) {
  return group.title.startsWith("Quiz ");
}

function getQuizQuestionSetForPreview(
  slot: SlotDefinition,
): "B" | null | undefined {
  const match = slot.category.match(/^theory_quiz_([123])_question(_set_b)?$/);

  if (!match) {
    return undefined;
  }

  if (match[2]) {
    return "B";
  }

  return null;
}

function isGroupComplete(
  group: SectionSlotGroup,
  entryBySlotKey: Map<string, FileEntry>,
) {
  const requiredSlots = group.slots.filter(isRequiredSlot);

  return requiredSlots.every((slot) => entryBySlotKey.has(getSlotKey(slot)));
}

function isCompactGroup(group: SectionSlotGroup) {
  return DOCUMENT_GROUP_TITLES.has(group.title) && group.slots.length === 1;
}

function isRecordGroup(group: SectionSlotGroup) {
  return RECORD_GROUP_TITLES.has(group.title) && group.slots.length === 1;
}

function getGroupUploadedCount(
  group: SectionSlotGroup,
  entryBySlotKey: Map<string, FileEntry>,
) {
  return group.slots
    .filter(isRequiredSlot)
    .filter((slot) => entryBySlotKey.has(getSlotKey(slot))).length;
}

function getGroupRequiredCount(group: SectionSlotGroup) {
  return group.slots.filter(isRequiredSlot).length;
}

function getSectionPeople(section: Section) {
  const people = [`Teacher: ${section.teacher_initial}`];

  if (section.role === "Module Leader" || section.role === "Both") {
    people.push(`Module Leader: ${section.teacher_initial}`);
  }

  return people.join(" | ");
}

function renderGroupSlots(
  group: SectionSlotGroup,
  displayEntryBySlotKey: Map<string, FileEntry>,
  completedEntryBySlotKey: Map<string, FileEntry>,
  handleUpload: (slot: SlotDefinition, file: File) => Promise<FileEntry>,
  handleDelete: (fileEntry: FileEntry) => Promise<void>,
) {
  const nodes = [];
  const scriptSlotsBeforeQuestions = group.slots.filter(
    (slot) => !isQuizQuestionSlot(slot),
  ).length;
  let addedQuizQuestionSpacer = false;

  for (const slot of group.slots) {
    if (
      isQuizGroup(group) &&
      isQuizQuestionSlot(slot) &&
      scriptSlotsBeforeQuestions % 2 === 1 &&
      !addedQuizQuestionSpacer
    ) {
      nodes.push(
        <div
          key={`${group.title}-question-spacer`}
          className="hidden lg:block"
          aria-hidden="true"
        />,
      );
      addedQuizQuestionSpacer = true;
    }

    const defaultQuizQuestionSlotKey = getDefaultQuizQuestionSlotKey(slot);
    const disabledReason =
      defaultQuizQuestionSlotKey &&
      !completedEntryBySlotKey.has(defaultQuizQuestionSlotKey)
        ? "Upload Set A first"
        : undefined;

    nodes.push(
      <div
        key={getSlotKey(slot)}
        id={`lab-slot-${slot.category}`}
        role="group"
        aria-label={slot.label}
        tabIndex={-1}
        className="grid min-w-0 scroll-mt-4 rounded-lg focus:outline-2 focus:outline-offset-2 focus:outline-[var(--ring)]"
      >
        <SlotCard
          slot={slot}
          fileEntry={displayEntryBySlotKey.get(getSlotKey(slot)) ?? null}
          disabledReason={disabledReason}
          onUpload={handleUpload}
          onDelete={handleDelete}
        />
      </div>,
    );
  }

  return nodes;
}

export function SectionUploadPage({
  course,
  section,
  slots,
  fileEntries,
}: SectionUploadPageProps) {
  const [entries, setEntries] = useState(fileEntries);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [pendingOperations, setPendingOperations] = useState(0);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchGroup, setBatchGroup] = useState<SectionSlotGroup | null>(null);
  const pendingOperationsRef = useRef(0);
  const batchLocked = useRef(false);
  const exportingRef = useRef(false);
  const uploadingSlots = useRef(new Set<string>());
  const batchTrigger = useRef<HTMLButtonElement | null>(null);

  function changePendingOperations(change: number) {
    pendingOperationsRef.current += change;
    setPendingOperations(pendingOperationsRef.current);
  }
  const displayEntryBySlotKey = useMemo(() => {
    const map = new Map<string, FileEntry>();

    for (const entry of entries) {
      map.set(getFileEntryKey(entry), entry);
    }

    return map;
  }, [entries]);
  const completedEntryBySlotKey = useMemo(() => {
    const map = new Map<string, FileEntry>();

    for (const entry of entries) {
      if (!entry.id.startsWith("optimistic:")) {
        map.set(getFileEntryKey(entry), entry);
      }
    }

    return map;
  }, [entries]);
  const uploadedCount = slots.filter((slot) =>
    isRequiredSlot(slot) && completedEntryBySlotKey.has(getSlotKey(slot)),
  ).length;
  const requiredSlotCount = slots.filter(isRequiredSlot).length;
  const progress =
    requiredSlotCount > 0 ? (uploadedCount / requiredSlotCount) * 100 : 0;
  const isLabCourse = course.course_type === "Lab";
  const searchParams = useSearchParams();
  const requestedSlot = isLabCourse && searchParams.get("review") === "missing"
    ? searchParams.get("slot")
    : null;
  const readinessSlot = slots.find((slot) => slot.category === requestedSlot && isRequiredSlot(slot))?.category;
  useEffect(() => {
    if (!readinessSlot) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(`lab-slot-${readinessSlot}`);
      target?.scrollIntoView({ block: "start", behavior: "instant" });
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [readinessSlot, section.id]);
  const groupedSlots = useMemo(
    () => getSectionSlotGroups(slots, course.course_type),
    [course.course_type, slots],
  );
  const isProjectCourse = course.course_type === "Project";
  const regularGroups = groupedSlots.filter(
    (group) =>
      isLabCourse || (!isCompactGroup(group) && !isRecordGroup(group)),
  );
  const recordGroups = isLabCourse
    ? []
    : groupedSlots.filter(isRecordGroup);
  const compactGroups = isLabCourse
    ? []
    : groupedSlots.filter(isCompactGroup);
  const sectionDocumentsComplete =
    compactGroups.length > 0 &&
    compactGroups.every((group) =>
      isGroupComplete(group, completedEntryBySlotKey),
    );

  if (isProjectCourse) {
    return (
      <div className="space-y-8">
        <div className="space-y-4">
          <Breadcrumb
            items={[
              { label: "Dashboard", href: "/" },
              { label: course.course_code, href: `/courses/${course.id}` },
              { label: `Section ${section.section_label}` },
            ]}
          />
          <div>
            <h1 className="text-3xl font-semibold tracking-normal">
              <span className="font-mono text-[.88em]">{course.course_code}</span>
              {" - "}Section {section.section_label}
            </h1>
            <p className="mt-2 text-sm text-[var(--text-faded)]">
              {getSectionPeople(section)}
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--elevated)] p-8">
          <p className="text-sm font-medium text-[var(--text-faded)]">
            Project section workflow
          </p>
          <h2 className="mt-2 text-2xl font-semibold">Coming soon...</h2>
          <p className="mt-3 max-w-xl text-sm leading-6 text-[var(--text-faded)]">
            Project section uploads are paused while the folder structure and
            file distribution are finalized.
          </p>
        </div>
      </div>
    );
  }

  function getUploadFilename(slot: SlotDefinition, file: File) {
    const filenameParams = {
      courseCode: course.course_code,
      sectionLabel: section.section_label,
      teacherInitial: section.teacher_initial,
      semester: course.semester,
      quizQuestionSet: getQuizQuestionSetForPreview(slot),
      extensionOverride: getUploadExtensionOverride(slot, file.name),
    };
    return getAlreadyFormattedQuizQuestionFilename(slot, {
      ...filenameParams,
      originalFilename: file.name,
    }) ?? generateFilename(slot, filenameParams);
  }

  async function handleUpload(slot: SlotDefinition, file: File, partOfBatch = false) {
    if (batchLocked.current && !partOfBatch) {
      throw new Error("Wait for the representative uploads to finish.");
    }
    const slotKey = getSlotKey(slot);
    if (uploadingSlots.current.has(slotKey) || displayEntryBySlotKey.has(slotKey)) {
      throw new Error("This slot already has a file or an upload in progress.");
    }
    const optimisticEntry: FileEntry = {
      id: `optimistic:${slotKey}`,
      course_id: course.id,
      section_id: section.id,
      document_category: slot.category,
      sub_category: slot.subCategory,
      quiz_number: slot.quizNumber,
      original_filename: file.name,
      renamed_filename: getUploadFilename(slot, file),
      storage_path: "",
      storage_url: "",
      uploaded_at: new Date().toISOString(),
    };

    uploadingSlots.current.add(slotKey);
    changePendingOperations(1);
    setEntries((current) => [
      optimisticEntry,
      ...current.filter((entry) => getFileEntryKey(entry) !== slotKey),
    ]);

    try {
      const uploadedEntry = await uploadFile(
        file,
        slot,
        course.id,
        section.id,
        course,
        section,
      );

      setEntries((current) => [
        uploadedEntry,
        ...current.filter((entry) => getFileEntryKey(entry) !== slotKey),
      ]);
      if (!partOfBatch) toast.success("File uploaded.");

      return uploadedEntry;
    } catch (error) {
      try {
        const refreshedEntries = await getFileEntriesBySection(section.id);
        setEntries((current) => [
          ...current.filter((entry) => getFileEntryKey(entry) !== slotKey),
          ...refreshedEntries.filter((entry) => getFileEntryKey(entry) === slotKey),
        ]);
      } catch {
        setEntries((current) =>
          current.filter((entry) => entry.id !== optimisticEntry.id),
        );
      }
      throw error;
    } finally {
      uploadingSlots.current.delete(slotKey);
      changePendingOperations(-1);
    }
  }

  function openRepresentativeBatch(title: string, representatives: SlotDefinition[], button: HTMLButtonElement) {
    if (pendingOperationsRef.current || exportingRef.current) return;
    batchTrigger.current = button;
    setBatchGroup({ title, slots: representatives });
    setBatchOpen(true);
  }

  async function handleBatchUpload(
    uploads: RepresentativeUpload[],
    onStart: (index: number) => void,
    onFinish: (index: number, result: RepresentativeUploadResult) => void,
  ) {
    if (pendingOperationsRef.current || exportingRef.current) {
      throw new Error("Wait for the current file action to finish and try again.");
    }
    batchLocked.current = true;
    changePendingOperations(1);
    try {
      for (const [index, { slot, file }] of uploads.entries()) {
        onStart(index);
        try {
          const entry = await handleUpload(slot, file, true);
          onFinish(index, { savedFilename: entry.renamed_filename });
        } catch (error) {
          onFinish(index, {
            error: error instanceof Error && error.message ? error.message : "Upload failed. Try again.",
          });
        }
      }
    } finally {
      batchLocked.current = false;
      changePendingOperations(-1);
    }
  }

  async function handleReplace(_slot: SlotDefinition, file: File, fileEntry: FileEntry) {
    if (batchLocked.current) throw new Error("Wait for the representative uploads to finish.");
    changePendingOperations(1);
    try {
      const replacement = await replaceFile(file, fileEntry);
      setEntries((current) => current.map((entry) =>
        entry.id === fileEntry.id ? replacement : entry,
      ));
      return replacement;
    } finally {
      changePendingOperations(-1);
    }
  }

  async function handleDelete(fileEntry: FileEntry) {
    if (batchLocked.current) throw new Error("Wait for the representative uploads to finish.");
    changePendingOperations(1);
    try {
      await deleteFile(fileEntry.id, fileEntry.storage_path);
      setEntries((current) => current.filter((entry) => entry.id !== fileEntry.id));
    } finally {
      changePendingOperations(-1);
    }
  }

  async function handleExportSectionZip() {
    if (exportingRef.current || pendingOperationsRef.current > 0) {
      if (course.course_type === "Theory") throw new Error("Wait for file changes to finish before exporting.");
      return;
    }

    const exportEntries = entries.filter(
      (entry) => !entry.id.startsWith("optimistic:"),
    );

    if (exportEntries.length === 0) {
      if (course.course_type === "Theory") throw new Error("No uploaded files to export.");
      toast.error("No uploaded files to export.");
      return;
    }

    exportingRef.current = true;
    setIsExportingZip(true);

    try {
      const blob = await buildSectionZip({
        section,
        fileEntries: exportEntries,
      });

      downloadBlob(blob, getSectionZipFilename(section));
      toast.success("Section ZIP exported.");
    } catch (error) {
      if (course.course_type === "Theory") throw error;
      toast.error(
        error instanceof Error ? error.message : "ZIP export failed.",
      );
    } finally {
      exportingRef.current = false;
      setIsExportingZip(false);
    }
  }

  const batchDialog = batchGroup && (
    <RepresentativeBatchUpload
      title={batchGroup.title}
      slots={batchGroup.slots}
      availableSlots={batchGroup.slots.filter((slot) => !displayEntryBySlotKey.has(getSlotKey(slot)))}
      open={batchOpen}
      onClose={() => setBatchOpen(false)}
      finalFocus={() => {
        const trigger = batchTrigger.current;
        return trigger?.isConnected && !trigger.disabled
          ? trigger
          : document.querySelector<HTMLElement>("[data-batch-focus-fallback]");
      }}
      getFilename={getUploadFilename}
      onUpload={handleBatchUpload}
    />
  );

  if (course.course_type === "Theory") {
    return (
      <>
        <TheorySectionWorkspace
          course={course}
          section={section}
          groups={groupedSlots}
          displayEntries={displayEntryBySlotKey}
          completedEntries={completedEntryBySlotKey}
          uploadedCount={uploadedCount}
          requiredCount={requiredSlotCount}
          isExporting={isExportingZip}
          pendingOperations={pendingOperations > 0}
          onReplace={handleReplace}
          onExport={handleExportSectionZip}
          onUpload={handleUpload}
          onDelete={handleDelete}
          onOpenBatch={openRepresentativeBatch}
        />
        {batchDialog}
      </>
    );
  }

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <Breadcrumb
          items={[
            { label: "Dashboard", href: "/" },
            { label: course.course_code, href: `/courses/${course.id}` },
            { label: `Section ${section.section_label}` },
          ]}
        />
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h1 className="text-3xl font-semibold tracking-normal" tabIndex={-1} data-batch-focus-fallback>
              <span className="font-mono text-[.88em]">{course.course_code}</span>
              {" - "}Section {section.section_label}
            </h1>
            <p className="mt-2 text-sm text-[var(--text-faded)]">
              {getSectionPeople(section)}
            </p>
          </div>
          <Button
            variant="outline"
            onClick={handleExportSectionZip}
            disabled={isExportingZip || pendingOperations > 0}
          >
            <FileArchive />
            {isExportingZip ? "Exporting..." : "Export Section ZIP"}
          </Button>
        </div>
        <div className="rounded-lg border border-[var(--border)] bg-[var(--elevated)] p-4">
          <Progress value={progress}>
            <ProgressLabel>
              {uploadedCount} of {requiredSlotCount} required files uploaded
            </ProgressLabel>
            <ProgressValue />
          </Progress>
        </div>
        {uploadedCount === 0 ? (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--background-alt)] p-4 text-sm text-[var(--text-faded)]">
            Drag files onto the matching document slots below, or click a slot
            to browse. The app renames each file automatically before uploading.
          </div>
        ) : null}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px] xl:items-start">
        <div className="space-y-8">
          {regularGroups.map((group) => {
            const isComplete = isGroupComplete(group, completedEntryBySlotKey);
            const representatives = getRepresentativeSlots(group.slots);
            const hasOpenRepresentativeSlot = representatives.some(
              (slot) => !displayEntryBySlotKey.has(getSlotKey(slot)),
            );

            return (
              <section key={group.title} className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">{group.title}</h2>
                  {isComplete ? (
                    <span className="flex size-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                      <Check className="size-3" />
                    </span>
                  ) : null}
                  {hasOpenRepresentativeSlot && (
                    <RepresentativeBatchButton
                      title={group.title}
                      disabled={pendingOperations > 0 || isExportingZip}
                      onClick={(button) => openRepresentativeBatch(group.title, representatives, button)}
                    />
                  )}
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  {renderGroupSlots(
                    group,
                    displayEntryBySlotKey,
                    completedEntryBySlotKey,
                    handleUpload,
                    handleDelete,
                  )}
                </div>
              </section>
            );
          })}

          {recordGroups.map((group) => {
            const isComplete = isGroupComplete(group, completedEntryBySlotKey);

            return (
              <section key={group.title} className="space-y-3">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold">{group.title}</h2>
                  {isComplete ? (
                    <span className="flex size-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                      <Check className="size-3" />
                    </span>
                  ) : null}
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  {renderGroupSlots(
                    group,
                    displayEntryBySlotKey,
                    completedEntryBySlotKey,
                    handleUpload,
                    handleDelete,
                  )}
                </div>
              </section>
            );
          })}

          {compactGroups.length > 0 ? (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold">Section Documents</h2>
                {sectionDocumentsComplete ? (
                  <span className="flex size-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <Check className="size-3" />
                  </span>
                ) : null}
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                {compactGroups.flatMap((group) =>
                  renderGroupSlots(
                    group,
                    displayEntryBySlotKey,
                    completedEntryBySlotKey,
                    handleUpload,
                    handleDelete,
                  ),
                )}
              </div>
            </section>
          ) : null}
        </div>

        <aside className="rounded-lg border border-[var(--border)] bg-[var(--elevated)] p-4 xl:sticky xl:top-20">
          <div>
            <h2 className="text-sm font-semibold">Upload checklist</h2>
            <p className="mt-1 text-xs text-[var(--text-faded)]">
              Track which upload sections are complete.
            </p>
          </div>
          <ul className="mt-4 space-y-2">
            {groupedSlots.map((group) => {
              const groupUploadedCount = getGroupUploadedCount(
                group,
                completedEntryBySlotKey,
              );
              const groupRequiredCount = getGroupRequiredCount(group);
              const isComplete = groupUploadedCount === groupRequiredCount;

              return (
                <li key={group.title}>
                  <div className="flex items-start gap-2 rounded-md px-2 py-1.5">
                    <span
                      className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border text-[10px] ${
                        isComplete
                          ? "border-emerald-500 bg-emerald-500 text-white"
                          : "border-[var(--border)] text-[var(--text-faded)]"
                      }`}
                    >
                      {isComplete ? <Check className="size-3" /> : null}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs font-medium ${
                          isComplete
                            ? "text-[var(--text-faded)]"
                            : "text-[var(--text-default)]"
                        }`}
                      >
                        {group.title}
                      </p>
                      <p className="text-xs text-[var(--text-faded)]">
                        {groupUploadedCount}/{groupRequiredCount}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
      {batchDialog}
    </div>
  );
}
