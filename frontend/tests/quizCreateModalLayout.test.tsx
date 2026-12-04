import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuizCreateModal } from "../src/components/QuizCreateModal";

vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

afterEach(cleanup);

describe("QuizCreateModal layout controls", () => {
  it("shows Questions Per Page only when the Paged layout is selected", () => {
    render(
      <QuizCreateModal
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
        subjects={[]}
        currentUserId="tea-1"
        currentUserName="Bob Teacher"
        canManageCourseQuizzes
        defaultScope="teacher"
      />
    );

    const layoutSelect = screen.getByDisplayValue("Paged (questions split across pages)");
    expect(screen.getByText("Questions Per Page")).toBeTruthy();

    fireEvent.change(layoutSelect, { target: { value: "scroll" } });
    expect(screen.queryByText("Questions Per Page")).toBeNull();

    fireEvent.change(layoutSelect, { target: { value: "one" } });
    expect(screen.queryByText("Questions Per Page")).toBeNull();

    fireEvent.change(layoutSelect, { target: { value: "paged" } });
    expect(screen.getByText("Questions Per Page")).toBeTruthy();
  });
});
