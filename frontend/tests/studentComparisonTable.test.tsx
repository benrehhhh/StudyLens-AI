import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StudentComparisonTable } from "../src/components/StudentComparisonTable";
import type { PrePostStudentRow } from "../src/types";

afterEach(cleanup);

const row = (overrides: Partial<PrePostStudentRow> = {}): PrePostStudentRow => ({
  studentId: "stu-1",
  studentName: "Alice Smith",
  groupTag: "",
  preScore: 40,
  postScore: 80,
  gain: 40,
  normalizedGain: 0.667,
  preSubmittedAt: "2026-01-01T10:00:00Z",
  postSubmittedAt: "2026-02-01T10:00:00Z",
  status: "both",
  ...overrides,
});

describe("StudentComparisonTable", () => {
  it("lists every student with scores, gain, normalized gain, and completion status", () => {
    const students: PrePostStudentRow[] = [
      row(),
      row({
        studentId: "stu-2",
        studentName: "Bob Jones",
        preScore: 50,
        postScore: 60,
        gain: 10,
        normalizedGain: 0.2,
        status: "both",
      }),
      row({
        studentId: "stu-3",
        studentName: "Erin PreOnly",
        preScore: 55,
        postScore: null,
        gain: null,
        normalizedGain: null,
        postSubmittedAt: null,
        status: "pre_only",
      }),
      row({
        studentId: "stu-4",
        studentName: "Frank PostOnly",
        preScore: null,
        postScore: 75,
        gain: null,
        normalizedGain: null,
        preSubmittedAt: null,
        status: "post_only",
      }),
      row({
        studentId: "stu-5",
        studentName: "Grace NotStarted",
        preScore: null,
        postScore: null,
        gain: null,
        normalizedGain: null,
        preSubmittedAt: null,
        postSubmittedAt: null,
        status: "not_started",
      }),
    ];

    render(<StudentComparisonTable students={students} matchedStudents={2} />);

    expect(screen.getByText("Student comparison")).toBeInTheDocument();
    expect(screen.getByText("2 of 5 students completed both pre- and post-test")).toBeInTheDocument();
    expect(screen.getByText("Alice Smith")).toBeInTheDocument();
    expect(screen.getByText("Bob Jones")).toBeInTheDocument();
    expect(screen.getByText("Erin PreOnly")).toBeInTheDocument();
    expect(screen.getByText("Frank PostOnly")).toBeInTheDocument();
    expect(screen.getByText("Grace NotStarted")).toBeInTheDocument();

    expect(screen.getAllByText("Completed both")).toHaveLength(2);
    expect(screen.getByText("Pre-test only")).toBeInTheDocument();
    expect(screen.getByText("Post-test only")).toBeInTheDocument();
    expect(screen.getByText("Not started")).toBeInTheDocument();

    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("+40 pts")).toBeInTheDocument();
    expect(screen.getByText("+10 pts")).toBeInTheDocument();
    expect(screen.getByText("67%")).toBeInTheDocument();
    expect(screen.getByText("20%")).toBeInTheDocument();
    expect(screen.getByText("55%")).toBeInTheDocument();
    expect(screen.getAllByText("—")).toHaveLength(10);
  });

  it("shows a no-completions summary when nobody has taken both tests", () => {
    render(
      <StudentComparisonTable
        students={[
          row({
            studentId: "stu-3",
            studentName: "Erin PreOnly",
            postScore: null,
            gain: null,
            normalizedGain: null,
            postSubmittedAt: null,
            status: "pre_only",
          }),
          row({
            studentId: "stu-5",
            studentName: "Grace NotStarted",
            preScore: null,
            postScore: null,
            gain: null,
            normalizedGain: null,
            preSubmittedAt: null,
            postSubmittedAt: null,
            status: "not_started",
          }),
        ]}
        matchedStudents={0}
      />,
    );

    expect(screen.getByText("0 of 2 students completed both pre- and post-test")).toBeInTheDocument();
    expect(screen.getByText("Pre-test only")).toBeInTheDocument();
    expect(screen.getByText("Not started")).toBeInTheDocument();
  });
});
