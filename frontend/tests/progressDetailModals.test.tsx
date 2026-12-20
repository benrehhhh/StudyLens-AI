import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AttemptsDetail, AveragePerformanceDetail } from "../src/components/CardDetailModal";
import type { TopicPerformance } from "../src/types";

afterEach(cleanup);

const performances: TopicPerformance[] = [
  { topic: "Algorithms", totalQuestions: 10, correctAnswers: 4, accuracyPercentage: 40 },
  { topic: "Data Structures", totalQuestions: 10, correctAnswers: 9, accuracyPercentage: 90 },
];

describe("progress detail modal content", () => {
  it("renders a performance summary instead of the attempts list", () => {
    render(
      <AveragePerformanceDetail
        averageScore={70}
        quizzesCompleted={2}
        performances={performances}
        passingMark={70}
      />
    );

    expect(screen.getByText("Latest-attempt average")).toBeTruthy();
    expect(screen.getByText("Above passing mark")).toBeTruthy();
    expect(screen.getByText("Highest · 90%")).toBeTruthy();
    expect(screen.getByText("Focus · 40%")).toBeTruthy();
    expect(screen.queryByText("No assessment attempts recorded yet.")).toBeNull();
  });

  it("explains how many points remain below the passing mark", () => {
    render(
      <AveragePerformanceDetail
        averageScore={55}
        quizzesCompleted={1}
        performances={[performances[0]]}
        passingMark={70}
      />
    );

    expect(screen.getByText("Below passing mark")).toBeTruthy();
    expect(
      screen.getByText("You need 15 more points to reach the 70% passing mark.")
    ).toBeTruthy();
  });

  it("renders assessment attempts in the attempts list", () => {
    render(<AttemptsDetail attempts={[]} />);

    expect(screen.getByText("No assessment attempts recorded yet.")).toBeTruthy();
    expect(screen.queryByText("Latest-attempt average")).toBeNull();
  });
});
