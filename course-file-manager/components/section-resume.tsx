"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import type { Course, Section } from "@/lib/types";
import shell from "./workspace-shell.module.css";
import styles from "./course-dashboard.module.css";

const STORAGE_KEY = "course-file-manager-last-section";
const CHANGE_EVENT = "course-file-manager:last-section-changed";

export type ResumeSection = Pick<Section, "id" | "course_id" | "section_label">;

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("pageshow", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("pageshow", onChange);
  };
}

function readLastSection() {
  try {
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function readServerSnapshot() {
  return null;
}

export function RememberSectionVisit({ sectionId }: { sectionId: string }) {
  useEffect(() => {
    function remember() {
      try {
        sessionStorage.setItem(STORAGE_KEY, sectionId);
      } catch {
        return;
      }
      window.dispatchEvent(new Event(CHANGE_EVENT));
    }

    remember();
    window.addEventListener("pageshow", remember);
    return () => window.removeEventListener("pageshow", remember);
  }, [sectionId]);

  return null;
}

export function ResumeSectionLink({
  courses,
  sections,
}: {
  courses: Pick<Course, "id" | "course_code" | "course_type">[];
  sections: ResumeSection[];
}) {
  const lastSectionId = useSyncExternalStore(subscribe, readLastSection, readServerSnapshot);
  const section = sections.find(({ id }) => id === lastSectionId);
  const course = courses.find(({ id }) => id === section?.course_id);

  if (!section || !course || course.course_type === "Project") {
    return null;
  }

  return (
    <Link
      href={`/courses/${course.id}/sections/${section.id}`}
      className={`${shell.secondaryButton} ${styles.resumeLink}`}
    >
      <span>Resume</span>
      <span className={styles.resumeLocation}>
        <span className="font-mono">{course.course_code}</span> · Section {section.section_label}
      </span>
      <ArrowRight size={14} aria-hidden="true" />
    </Link>
  );
}
