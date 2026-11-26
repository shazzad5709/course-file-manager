import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { getSlotKey } from "@/lib/progress";
import type { SectionSlotGroup } from "@/lib/section-groups";
import { isRequiredSlot, type SlotDefinition } from "@/lib/slots";
import type { Section } from "@/lib/types";
import styles from "./course-readiness.module.css";

type SectionReadiness = {
  section: Pick<Section, "id" | "section_label">;
  missing: SlotDefinition[];
};

type ReadinessCell = {
  title: string;
  required: number;
  missing: number;
  href: string | null;
};

export function CourseReadiness({
  courseId,
  groups,
  sections,
}: {
  courseId: string;
  groups: SectionSlotGroup[];
  sections: SectionReadiness[];
}) {
  const categories = groups
    .map(({ title, slots }) => ({ title, slots: slots.filter(isRequiredSlot) }))
    .filter(({ slots }) => slots.length);
  if (!sections.length || !categories.length) return null;

  const rows = sections.map(({ section, missing }) => {
    const missingKeys = new Set(missing.map(getSlotKey));
    const cells = categories.map<ReadinessCell>(({ title, slots }) => {
      const gaps = slots.filter((slot) => missingKeys.has(getSlotKey(slot)));
      const target = gaps[0];
      const href = target
        ? `/courses/${courseId}/sections/${section.id}?review=missing&slot=${encodeURIComponent(target.category)}`
        : null;
      return { title, required: slots.length, missing: gaps.length, href };
    });
    return { section, cells, missing: missing.length };
  });
  const incomplete = rows.filter((row) => row.missing > 0);
  const missingCount = incomplete.reduce((total, row) => total + row.missing, 0);

  return (
    <section className={styles.readiness} aria-labelledby="course-readiness-heading">
      <header className={styles.heading}>
        <h2 id="course-readiness-heading">Section readiness</h2>
        <p>
          {missingCount > 0
            ? `${missingCount} required ${missingCount === 1 ? "file" : "files"} missing across ${incomplete.length} ${incomplete.length === 1 ? "section" : "sections"}`
            : "All sections have their required files."}
        </p>
      </header>
      <details className={missingCount ? styles.disclosure : `${styles.disclosure} ${styles.completeDisclosure}`}>
        <summary className={styles.summary}>
          <span className={styles.desktopLabel}>Compare categories by section</span>
          <span className={styles.mobileLabel}>View missing categories</span>
          <ChevronDown aria-hidden="true" size={16} className={styles.chevron} />
        </summary>
        <div className={styles.tableView}>
          {missingCount > 0 && (
            <p className={styles.help}>Select an incomplete count to open the first missing file in that category.</p>
          )}
          <div
            className={styles.tablePort}
            role="region"
            aria-label="Section readiness table"
            tabIndex={0}
          >
            <table className={styles.table}>
              <caption className="sr-only">Required files uploaded by section and category</caption>
              <thead>
                <tr>
                  <th scope="col">Section</th>
                  {categories.map(({ title }) => <th key={title} scope="col">{title}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ section, cells }) => (
                  <tr key={section.id}>
                    <th scope="row">{section.section_label}</th>
                    {cells.map((cell) => {
                      const count = `${cell.required - cell.missing}/${cell.required}`;
                      return (
                        <td key={cell.title}>
                          {cell.href ? (
                            <Link
                              href={cell.href}
                              prefetch={false}
                              scroll={false}
                              className={styles.gapCount}
                              aria-label={`Section ${section.section_label}, ${cell.title}, ${cell.missing} missing, ${count} uploaded. Open first missing file.`}
                            >
                              {count}
                            </Link>
                          ) : <span className={styles.completeCount}>{count}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className={styles.gapList}>
          {incomplete.map(({ section, cells, missing }) => (
            <div key={section.id} className={styles.sectionGaps}>
              <h3>Section {section.section_label}<span>{missing} missing</span></h3>
              <ul>
                {cells.map(({ title, required, missing, href }) => href && (
                  <li key={title}>
                    <Link href={href} prefetch={false} scroll={false}>
                      <span>{title}</span>
                      <span className={styles.gapCount}>
                        {required - missing}/{required}
                        <span className="sr-only"> uploaded · {missing} missing</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
