import type { SlotDefinition } from "./slots";
import type { CourseType } from "./types";

export type SectionSlotGroup = {
  title: string;
  slots: SlotDefinition[];
};

const GROUP_ORDER = [
  "CER",
  "Mid",
  "Final",
  "Quiz 1",
  "Quiz 2",
  "Quiz 3",
  "Assignment",
  "Presentation",
  "Gradesheet",
  "Attendance report",
  "Class Routine",
  "Lecture Sample",
  "Teacher's Profile",
  "Lab Final",
  "Lab Performance",
  "Lab Reports",
  "Lab Experiment List",
  "Lab Assignment List",
  "Project Final",
  "Project Reports",
  "Project List",
  "Other Documents",
];

const LAB_GROUP_ORDER = [
  "Lab Final",
  "Lab Performance",
  "Lab Report",
  "Gradesheet",
  "Attendance",
  "CER",
  "CV / Teacher Profile",
  "Class Routine",
  "BLC Link",
  "Other Documents",
];

function getGroupTitle(slot: SlotDefinition) {
  const category = slot.category;

  if (category.startsWith("lab_final_")) return "Lab Final";
  if (category.startsWith("lab_performance_")) return "Lab Performance";
  if (category.startsWith("lab_report_")) return "Lab Report";
  if (category === "lab_tabulation_sheet") return "Gradesheet";
  if (category === "lab_attendance_report") return "Attendance";
  if (category === "lab_cer") return "CER";
  if (category === "lab_cv") return "CV / Teacher Profile";
  if (category === "lab_class_schedule") return "Class Routine";
  if (category === "lab_blc_link_record") return "BLC Link";

  if (category.endsWith("_cer")) return "CER";
  if (category.includes("mid_script")) return "Mid";
  if (category.includes("final_script")) return "Final";
  if (category.includes("quiz_1")) return "Quiz 1";
  if (category.includes("quiz_2")) return "Quiz 2";
  if (category.includes("quiz_3")) return "Quiz 3";
  if (category.includes("assignment")) return "Assignment";
  if (category.includes("presentation")) return "Presentation";
  if (category.includes("gradesheet") || category.includes("tabulation")) {
    return "Gradesheet";
  }
  if (category.includes("attendance")) return "Attendance report";
  if (
    category.includes("class_routine") ||
    category.includes("class_schedule")
  ) {
    return "Class Routine";
  }
  if (category.includes("lecture_sample")) {
    return "Lecture Sample";
  }
  if (category.includes("teacher_profile")) {
    return "Teacher's Profile";
  }
  if (category.includes("experiment")) return "Lab Experiment List";
  if (category.includes("assignment_list")) return "Lab Assignment List";
  if (category.includes("project_final")) return "Project Final";
  if (category.includes("project_report")) return "Project Reports";
  if (category.includes("project_list")) return "Project List";

  return "Other Documents";
}

export function getSectionSlotGroups(
  slots: SlotDefinition[],
  courseType: CourseType,
): SectionSlotGroup[] {
  const groups = new Map<string, SlotDefinition[]>();

  for (const slot of slots) {
    const title = getGroupTitle(slot);
    groups.set(title, [...(groups.get(title) ?? []), slot]);
  }

  return Array.from(groups, ([title, groupedSlots]) => ({
    title,
    slots: groupedSlots,
  })).sort((left, right) => {
    const groupOrder = courseType === "Lab" ? LAB_GROUP_ORDER : GROUP_ORDER;
    const leftIndex = groupOrder.indexOf(left.title);
    const rightIndex = groupOrder.indexOf(right.title);

    return (
      (leftIndex === -1 ? groupOrder.length : leftIndex) -
      (rightIndex === -1 ? groupOrder.length : rightIndex)
    );
  });
}
