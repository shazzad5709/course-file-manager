"use server";

import { revalidatePath, unstable_cache, updateTag } from "next/cache";

import {
  FILE_ENTRY_CACHE_TAG,
  READ_CACHE_SECONDS,
} from "@/lib/cache";
import {
  assertUploadExtension,
  getAcceptedExtensions,
  getUploadExtensionOverride,
} from "@/lib/file-extensions";
import {
  generateFilename,
  getAlreadyFormattedQuizQuestionFilename,
} from "@/lib/naming";
import { getSlotsForCourse, type SlotDefinition } from "@/lib/slots";
import { supabase } from "@/lib/supabase";
import type { Course, FileEntry, Section } from "@/lib/types";

const STORAGE_BUCKET = "course-files";
const FILE_ENTRY_SELECT =
  "id, course_id, section_id, document_category, sub_category, quiz_number, original_filename, renamed_filename, storage_path, storage_url, uploaded_at";

type FileEntryRow = FileEntry;
type NewFileEntry = Omit<FileEntryRow, "id" | "storage_url" | "uploaded_at">;

const SLOT_OCCUPIED_MESSAGE = "This slot already has an uploaded file. Refresh the page.";
const SLOT_INDEXES = ["file_entries_section_slot_uidx", "file_entries_course_slot_uidx"];

const getCachedFileEntriesBySection = unstable_cache(
  async (sectionId: string) => {
    const { data, error } = await supabase
      .from("file_entries")
      .select(FILE_ENTRY_SELECT)
      .eq("section_id", sectionId)
      .order("uploaded_at", { ascending: false });

    if (error) {
      throw new Error(`Unable to load files: ${error.message}`);
    }

    return (data ?? []) as FileEntryRow[];
  },
  ["cfm", "file-entries-by-section"],
  {
    revalidate: READ_CACHE_SECONDS,
    tags: [FILE_ENTRY_CACHE_TAG],
  },
);

const getCachedFileEntriesByCourse = unstable_cache(
  async (courseId: string, sectionId: string | null = null) => {
    let query = supabase
      .from("file_entries")
      .select(FILE_ENTRY_SELECT)
      .eq("course_id", courseId);

    query =
      sectionId === null
        ? query.is("section_id", null)
        : query.eq("section_id", sectionId);

    const { data, error } = await query.order("uploaded_at", {
      ascending: false,
    });

    if (error) {
      throw new Error(`Unable to load files: ${error.message}`);
    }

    return (data ?? []) as FileEntryRow[];
  },
  ["cfm", "file-entries-by-course"],
  {
    revalidate: READ_CACHE_SECONDS,
    tags: [FILE_ENTRY_CACHE_TAG],
  },
);

const getCachedAllFileEntriesByCourse = unstable_cache(
  async (courseId: string) => {
    const { data, error } = await supabase
      .from("file_entries")
      .select(FILE_ENTRY_SELECT)
      .eq("course_id", courseId)
      .order("uploaded_at", { ascending: false });

    if (error) {
      throw new Error(`Unable to load files: ${error.message}`);
    }

    return (data ?? []) as FileEntryRow[];
  },
  ["cfm", "all-file-entries-by-course"],
  {
    revalidate: READ_CACHE_SECONDS,
    tags: [FILE_ENTRY_CACHE_TAG],
  },
);

const getCachedAllFileEntriesByCourseIds = unstable_cache(
  async (courseIds: string[]) => {
    const { data, error } = await supabase
      .from("file_entries")
      .select(FILE_ENTRY_SELECT)
      .in("course_id", courseIds)
      .order("uploaded_at", { ascending: false });

    if (error) {
      throw new Error(`Unable to load files: ${error.message}`);
    }

    return (data ?? []) as FileEntryRow[];
  },
  ["cfm", "all-file-entries-by-course-ids"],
  {
    revalidate: READ_CACHE_SECONDS,
    tags: [FILE_ENTRY_CACHE_TAG],
  },
);

function assertSafeStorageSegment(value: string, label: string) {
  if (
    !value ||
    value.includes("/") ||
    value.includes("\\") ||
    /[\u0000-\u001f]/.test(value)
  ) {
    throw new Error(`${label} contains invalid storage path characters.`);
  }
}

function assertSafeStoragePath(value: string) {
  const segments = value.split("/");

  if (segments.length !== 3) {
    throw new Error("Storage path does not match the expected bucket layout.");
  }

  assertSafeStorageSegment(segments[0], "Storage course id");
  assertSafeStorageSegment(segments[1], "Storage section id");
  assertSafeStorageSegment(segments[2], "Storage file");
}

function assertMatchingCourseContext(courseId: string, course: Course) {
  if (course.id !== courseId) {
    throw new Error("Course context does not match the upload course id.");
  }
}

function assertMatchingContext(
  courseId: string,
  sectionId: string,
  course: Course,
  section: Section,
) {
  if (course.id !== courseId) {
    throw new Error("Course context does not match the upload course id.");
  }

  if (section.id !== sectionId || section.course_id !== courseId) {
    throw new Error("Section context does not match the upload course id.");
  }
}

function getSlotKey(slot: SlotDefinition) {
  return `${slot.category}:${slot.subCategory ?? ""}:${slot.quizNumber ?? ""}`;
}

type QuizQuestionInfo = {
  quizNumber: 1 | 2 | 3;
  setLabel: "A" | "B";
  defaultCategory: string;
  setBCategory: string;
};

function getQuizQuestionInfo(category: string): QuizQuestionInfo | null {
  const match = category.match(/^theory_quiz_([123])_question(_set_b)?$/);

  if (!match) {
    return null;
  }

  const quizNumber = Number(match[1]) as 1 | 2 | 3;

  return {
    quizNumber,
    setLabel: match[2] ? "B" : "A",
    defaultCategory: `theory_quiz_${quizNumber}_question`,
    setBCategory: `theory_quiz_${quizNumber}_question_set_b`,
  };
}

function getCanonicalSectionSlot(course: Course, slot: SlotDefinition) {
  const canonicalSlot = getSlotsForCourse(course.course_type, "section").find(
    (candidate) => getSlotKey(candidate) === getSlotKey(slot),
  );

  if (!canonicalSlot) {
    throw new Error("Slot does not belong to this course type.");
  }

  return canonicalSlot;
}

function getCanonicalCourseSlot(course: Course, slot: SlotDefinition) {
  const canonicalSlot = getSlotsForCourse(course.course_type, "course").find(
    (candidate) => getSlotKey(candidate) === getSlotKey(slot),
  );

  if (!canonicalSlot) {
    throw new Error("Slot does not belong to this course type.");
  }

  return canonicalSlot;
}

async function getTrustedCourseContext(courseId: string) {
  if (!courseId) {
    throw new Error("Course id is required.");
  }

  const { data: course, error } = await supabase
    .from("courses")
    .select(
      "id, course_code, course_name, course_type, semester, coordinator_initial, created_at",
    )
    .eq("id", courseId)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load course: ${error.message}`);
  }

  if (!course) {
    throw new Error("Course was not found.");
  }

  return course as Course;
}

async function getTrustedUploadContext(courseId: string, sectionId: string) {
  if (!courseId) {
    throw new Error("Course id is required.");
  }

  if (!sectionId) {
    throw new Error("Section id is required.");
  }

  const course = await getTrustedCourseContext(courseId);

  const { data: section, error: sectionError } = await supabase
    .from("sections")
    .select("id, course_id, section_label, teacher_initial, role, created_at")
    .eq("id", sectionId)
    .maybeSingle();

  if (sectionError) {
    throw new Error(`Unable to load section: ${sectionError.message}`);
  }

  if (!section) {
    throw new Error("Section was not found.");
  }

  if (section.course_id !== course.id) {
    throw new Error("Section does not belong to this course.");
  }

  return {
    course,
    section: section as Section,
  };
}

async function getQuizQuestionEntries(
  sectionId: string,
  quizInfo: QuizQuestionInfo,
) {
  const { data, error } = await supabase
    .from("file_entries")
    .select(FILE_ENTRY_SELECT)
    .eq("section_id", sectionId)
    .in("document_category", [
      quizInfo.defaultCategory,
      quizInfo.setBCategory,
    ]);

  if (error) {
    throw new Error(`Unable to load quiz question files: ${error.message}`);
  }

  return (data ?? []) as FileEntryRow[];
}

function getSectionStoragePath(
  courseId: string,
  sectionId: string,
  renamedFilename: string,
) {
  assertSafeStorageSegment(courseId, "Course id");
  assertSafeStorageSegment(sectionId, "Section id");
  assertSafeStorageSegment(renamedFilename, "Renamed filename");

  return `${courseId}/${sectionId}/${renamedFilename}`;
}

function isStorageConflict(error: {
  message?: string;
  statusCode?: string | number;
}) {
  return (
    String(error.statusCode) === "409" ||
    error.message?.toLowerCase().includes("already exists") ||
    false
  );
}

function rejectOccupiedSlot(): never {
  updateTag(FILE_ENTRY_CACHE_TAG);
  throw new Error(SLOT_OCCUPIED_MESSAGE);
}

async function assertSlotEmpty(
  courseId: string,
  sectionId: string | null,
  category: string,
) {
  const query = supabase
    .from("file_entries")
    .select("id")
    .eq("course_id", courseId)
    .eq("document_category", category);
  const scopedQuery = sectionId === null
    ? query.is("section_id", null)
    : query.eq("section_id", sectionId);
  const { data, error } = await scopedQuery.limit(1);

  if (error || !data) {
    throw new Error("Unable to confirm this slot is empty. Try again.");
  }
  if (data.length > 0) {
    rejectOccupiedSlot();
  }
}

async function uploadNewFile(file: File, entry: NewFileEntry) {
  const storagePath = entry.storage_path;
  const bucket = supabase.storage.from(STORAGE_BUCKET);
  const upload = await bucket.upload(storagePath, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type || undefined,
  });

  if (upload.error) {
    if (isStorageConflict(upload.error)) {
      // A conflicting object may be owned by an upload still saving its row.
      throw new Error("A file already exists at this location. Refresh the page before trying again.");
    }
    throw new Error(`Unable to upload file: ${upload.error.message}`);
  }

  const id = crypto.randomUUID();
  const { data: { publicUrl } } = bucket.getPublicUrl(storagePath);
  return saveUploadedFile({ ...entry, id, storage_url: publicUrl });
}

async function saveUploadedFile(entry: Omit<FileEntryRow, "uploaded_at">): Promise<FileEntryRow> {
  const insert = await supabase
    .from("file_entries")
    .insert(entry)
    .select(FILE_ENTRY_SELECT)
    .single();

  if (!insert.error && insert.data) {
    return insert.data as FileEntryRow;
  }

  const { storage_path: storagePath, id } = entry;
  const { data: saved, error: readError } = await supabase
    .from("file_entries")
    .select(FILE_ENTRY_SELECT)
    .eq("storage_path", storagePath)
    .maybeSingle();
  if (!readError && saved?.id === id) {
    return saved as FileEntryRow;
  }

  const insertError = insert.error;
  const slotOccupied = insertError?.code === "23505" &&
    SLOT_INDEXES.some((name) => insertError.message.includes(name));

  // Clean up only after both a confirmed rejection and a successful read
  // showing the uploaded object has no attached file record.
  if (insertError?.code.startsWith("23") && !readError && !saved) {
    await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
  }

  if (slotOccupied) {
    rejectOccupiedSlot();
  }
  throw new Error("Could not save or confirm this upload. Refresh the page before trying again.");
}

export async function getFileEntriesBySection(
  sectionId: string,
): Promise<FileEntry[]> {
  if (!sectionId) {
    throw new Error("Section id is required.");
  }

  return getCachedFileEntriesBySection(sectionId);
}

export async function getFileEntriesByCourse(
  courseId: string,
  sectionId: string | null = null,
): Promise<FileEntry[]> {
  if (!courseId) {
    throw new Error("Course id is required.");
  }

  return getCachedFileEntriesByCourse(courseId, sectionId);
}

export async function getAllFileEntriesByCourse(
  courseId: string,
): Promise<FileEntry[]> {
  if (!courseId) {
    throw new Error("Course id is required.");
  }

  return getCachedAllFileEntriesByCourse(courseId);
}

export async function getAllFileEntriesByCourseIds(
  courseIds: string[],
): Promise<FileEntry[]> {
  const uniqueCourseIds = Array.from(new Set(courseIds.filter(Boolean)));

  if (uniqueCourseIds.length === 0) {
    return [];
  }

  return getCachedAllFileEntriesByCourseIds(uniqueCourseIds);
}

export async function uploadFile(
  file: File,
  slot: SlotDefinition,
  courseId: string,
  sectionId: string,
  clientCourse: Course,
  clientSection: Section,
): Promise<FileEntry> {
  if (slot.level !== "section") {
    throw new Error("Only section-level slots can be uploaded here.");
  }

  if (!file || file.size === 0) {
    throw new Error("Choose a non-empty file to upload.");
  }

  assertMatchingContext(courseId, sectionId, clientCourse, clientSection);

  const { course, section } = await getTrustedUploadContext(
    courseId,
    sectionId,
  );
  const canonicalSlot = getCanonicalSectionSlot(course, slot);

  assertMatchingContext(courseId, sectionId, course, section);
  assertUploadExtension(canonicalSlot, file.name);

  const quizInfo = getQuizQuestionInfo(canonicalSlot.category);
  if (quizInfo) {
    const quizEntries = await getQuizQuestionEntries(sectionId, quizInfo);
    if (
      quizInfo.setLabel === "B" &&
      !quizEntries.some((entry) => entry.document_category === quizInfo.defaultCategory)
    ) {
      throw new Error("Upload Set A before Set B.");
    }
    if (quizEntries.some((entry) => entry.document_category === canonicalSlot.category)) {
      rejectOccupiedSlot();
    }
  } else {
    await assertSlotEmpty(course.id, section.id, canonicalSlot.category);
  }

  const quizQuestionSet: "B" | null =
    quizInfo?.setLabel === "B" ? "B" : null;
  const filenameParams = {
    courseCode: course.course_code,
    sectionLabel: section.section_label,
    teacherInitial: section.teacher_initial,
    semester: course.semester,
    quizQuestionSet,
    extensionOverride: getUploadExtensionOverride(canonicalSlot, file.name),
  };
  const renamedFilename =
    getAlreadyFormattedQuizQuestionFilename(canonicalSlot, {
      ...filenameParams,
      originalFilename: file.name,
    }) ?? generateFilename(canonicalSlot, filenameParams);

  const storagePath = getSectionStoragePath(
    courseId,
    sectionId,
    renamedFilename,
  );

  const entry = await uploadNewFile(file, {
    course_id: courseId,
    section_id: sectionId,
    document_category: canonicalSlot.category,
    sub_category: canonicalSlot.subCategory,
    quiz_number: canonicalSlot.quizNumber,
    original_filename: file.name,
    renamed_filename: renamedFilename,
    storage_path: storagePath,
  });

  updateTag(FILE_ENTRY_CACHE_TAG);
  revalidatePath("/");
  revalidatePath(`/courses/${courseId}`);
  revalidatePath(`/courses/${courseId}/sections/${sectionId}`);

  return entry;
}

export async function replaceFile(
  file: File,
  expected: Pick<FileEntry, "id" | "storage_path" | "uploaded_at">,
): Promise<FileEntry> {
  if (!file || file.size === 0) {
    throw new Error("Choose a non-empty file to upload.");
  }
  if (!expected?.id || !expected.storage_path || !expected.uploaded_at) {
    throw new Error("The file record is incomplete. Refresh the page.");
  }

  const { data: existing, error: loadError } = await supabase
    .from("file_entries")
    .select(FILE_ENTRY_SELECT)
    .eq("id", expected.id)
    .maybeSingle();
  if (loadError) {
    throw new Error(`Unable to load file record: ${loadError.message}`);
  }
  if (
    !existing ||
    existing.storage_path !== expected.storage_path ||
    existing.uploaded_at !== expected.uploaded_at
  ) {
    throw new Error("This file has changed. Refresh the page and try again.");
  }
  if (!existing.section_id) {
    throw new Error("Only Theory section files can be replaced here.");
  }

  const { course, section } = await getTrustedUploadContext(
    existing.course_id,
    existing.section_id,
  );
  if (course.course_type !== "Theory") {
    throw new Error("Only Theory section files can be replaced here.");
  }
  const canonicalSlot = getSlotsForCourse(course.course_type, "section").find(
    (slot) =>
      slot.category === existing.document_category &&
      (slot.subCategory ?? null) === existing.sub_category &&
      (slot.quizNumber ?? null) === existing.quiz_number,
  );
  if (!canonicalSlot) {
    throw new Error("File record does not match a valid section slot.");
  }
  const extension = file.name.trim().match(/\.[^.]+$/)?.[0].toLowerCase() ?? "";
  if (!getAcceptedExtensions(canonicalSlot).includes(extension)) {
    throw new Error(
      `${canonicalSlot.label} files must be ${getAcceptedExtensions(canonicalSlot).join(" or ")}.`,
    );
  }
  assertUploadExtension(canonicalSlot, file.name);

  const quizInfo = getQuizQuestionInfo(canonicalSlot.category);
  if (quizInfo?.setLabel === "B") {
    const quizEntries = await getQuizQuestionEntries(section.id, quizInfo);
    if (
      !quizEntries.some(
        (entry) => entry.document_category === quizInfo.defaultCategory,
      )
    ) {
      throw new Error("Upload Set A before Set B.");
    }
  }
  const filenameParams = {
    courseCode: course.course_code,
    sectionLabel: section.section_label,
    teacherInitial: section.teacher_initial,
    semester: course.semester,
    quizQuestionSet: quizInfo?.setLabel === "B" ? "B" as const : null,
    extensionOverride: getUploadExtensionOverride(canonicalSlot, file.name),
  };
  const renamedFilename =
    getAlreadyFormattedQuizQuestionFilename(canonicalSlot, {
      ...filenameParams,
      originalFilename: file.name,
    }) ?? generateFilename(canonicalSlot, filenameParams);
  const storagePath = getSectionStoragePath(
    course.id,
    section.id,
    `${crypto.randomUUID()}--${renamedFilename}`,
  );
  const upload = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type || undefined,
    });
  if (upload.error) {
    throw new Error(`Unable to upload replacement: ${upload.error.message}`);
  }
  const {
    data: { publicUrl },
  } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);

  let saved: FileEntryRow | null = null;
  let updateFailed = false;
  try {
    const result = await supabase
      .from("file_entries")
      .update({
        original_filename: file.name,
        renamed_filename: renamedFilename,
        storage_path: storagePath,
        storage_url: publicUrl,
        uploaded_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .eq("storage_path", existing.storage_path)
      .eq("uploaded_at", existing.uploaded_at)
      .select(FILE_ENTRY_SELECT)
      .maybeSingle();
    if (result.error) {
      updateFailed = true;
    } else if (result.data) {
      saved = result.data as FileEntryRow;
    } else {
      await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
      throw new Error("This file has changed. Refresh the page and try again.");
    }
  } catch (error) {
    if (
      !updateFailed &&
      error instanceof Error &&
      error.message.startsWith("This file has changed")
    ) {
      throw error;
    }
    updateFailed = true;
  }
  if (updateFailed) {
    try {
      const readback = await supabase
        .from("file_entries")
        .select(FILE_ENTRY_SELECT)
        .eq("id", existing.id)
        .maybeSingle();
      if (readback.error) throw readback.error;
      if (readback.data?.storage_path === storagePath) {
        saved = readback.data as FileEntryRow;
      }
    } catch {
      // An update with an uncertain outcome may still commit after this read.
    }
    if (!saved) {
      throw new Error(
        "Could not confirm whether the replacement was saved. Refresh the page before trying again; its uploaded copy was retained.",
      );
    }
  }
  updateTag(FILE_ENTRY_CACHE_TAG);
  revalidatePath("/");
  revalidatePath(`/courses/${course.id}`);
  revalidatePath(`/courses/${course.id}/sections/${section.id}`);
  try {
    await supabase.storage.from(STORAGE_BUCKET).remove([existing.storage_path]);
  } catch {
    // Saved replacement remains valid.
  }
  return saved!;
}

export async function uploadCourseFile(
  file: File,
  slot: SlotDefinition,
  courseId: string,
  clientCourse: Course,
): Promise<FileEntry> {
  if (slot.level !== "course") {
    throw new Error("Only course-level slots can be uploaded here.");
  }

  if (!file || file.size === 0) {
    throw new Error("Choose a non-empty file to upload.");
  }

  assertMatchingCourseContext(courseId, clientCourse);

  const course = await getTrustedCourseContext(courseId);
  const canonicalSlot = getCanonicalCourseSlot(course, slot);

  assertMatchingCourseContext(courseId, course);

  const renamedFilename = generateFilename(canonicalSlot, {
    courseCode: course.course_code,
    coordinatorInitial: course.coordinator_initial,
    semester: course.semester,
  });

  assertSafeStorageSegment(courseId, "Course id");
  assertSafeStorageSegment(renamedFilename, "Renamed filename");

  await assertSlotEmpty(course.id, null, canonicalSlot.category);
  const entry = await uploadNewFile(file, {
    course_id: courseId,
    section_id: null,
    document_category: canonicalSlot.category,
    sub_category: canonicalSlot.subCategory,
    quiz_number: canonicalSlot.quizNumber,
    original_filename: file.name,
    renamed_filename: renamedFilename,
    storage_path: `${courseId}/course-level/${renamedFilename}`,
  });

  updateTag(FILE_ENTRY_CACHE_TAG);
  revalidatePath("/");
  revalidatePath(`/courses/${courseId}`);

  return entry;
}

export async function deleteFile(
  fileEntryId: string,
  storagePath: string,
): Promise<void> {
  if (!fileEntryId) {
    throw new Error("File entry id is required.");
  }

  assertSafeStoragePath(storagePath);

  const { data: entry, error: entryError } = await supabase
    .from("file_entries")
    .select(FILE_ENTRY_SELECT)
    .eq("id", fileEntryId)
    .single();

  if (entryError) {
    throw new Error(`Unable to load file record: ${entryError.message}`);
  }

  if (entry.storage_path !== storagePath) {
    throw new Error("Storage path does not match file record.");
  }

  const { error: storageError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .remove([storagePath]);

  if (storageError) {
    throw new Error(`Unable to delete stored file: ${storageError.message}`);
  }

  const { data: deleted, error: deleteError } = await supabase
    .from("file_entries")
    .delete()
    .eq("id", fileEntryId)
    .eq("storage_path", entry.storage_path)
    .eq("uploaded_at", entry.uploaded_at)
    .select("id");

  if (deleteError) {
    throw new Error(`Unable to delete file record: ${deleteError.message}`);
  }

  if (!deleted?.length) {
    throw new Error("This file has changed. Refresh the page and try again.");
  }

  updateTag(FILE_ENTRY_CACHE_TAG);

  if (entry.section_id) {
    revalidatePath(`/courses/${entry.course_id}/sections/${entry.section_id}`);
  }

  revalidatePath("/");
  revalidatePath(`/courses/${entry.course_id}`);
}
