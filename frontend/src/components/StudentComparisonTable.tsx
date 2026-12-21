import type { PrePostStudentRow, PrePostStudentStatus } from "../types";

const STATUS_META: Record<PrePostStudentStatus, { label: string; className: string }> = {
  both: {
    label: "Completed both",
    className: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
  },
  pre_only: {
    label: "Pre-test only",
    className: "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30",
  },
  post_only: {
    label: "Post-test only",
    className: "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/30",
  },
  not_started: {
    label: "Not started",
    className: "text-muted-foreground bg-muted/40 border-border",
  },
};

export function StudentComparisonTable({
  students,
  matchedStudents,
}: {
  students: PrePostStudentRow[];
  matchedStudents: number;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Student comparison
        </p>
        <p className="text-[10px] text-muted-foreground">
          {matchedStudents} of {students.length} student{students.length === 1 ? "" : "s"} completed both
          pre- and post-test
        </p>
      </div>
      <div className="max-h-80 overflow-y-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-[11px]">
          <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur">
            <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2 font-semibold">Student</th>
              <th className="px-3 py-2 font-semibold text-right">Pre-test</th>
              <th className="px-3 py-2 font-semibold text-right">Post-test</th>
              <th className="px-3 py-2 font-semibold text-right">Gain</th>
              <th className="px-3 py-2 font-semibold text-right">Normalized gain</th>
              <th className="px-3 py-2 font-semibold text-right">Status</th>
            </tr>
          </thead>
          <tbody>
            {students.map((row) => {
              const status = STATUS_META[row.status] ?? STATUS_META.not_started;
              return (
                <tr key={row.studentId} className="border-t border-border/60">
                  <td className="px-3 py-2 font-bold text-foreground">{row.studentName}</td>
                  <td
                    className="px-3 py-2 text-right tabular-nums text-foreground"
                    title={
                      row.preSubmittedAt
                        ? new Date(row.preSubmittedAt).toLocaleString()
                        : undefined
                    }
                  >
                    {row.preScore !== null ? `${row.preScore}%` : "—"}
                  </td>
                  <td
                    className="px-3 py-2 text-right tabular-nums text-foreground"
                    title={
                      row.postSubmittedAt
                        ? new Date(row.postSubmittedAt).toLocaleString()
                        : undefined
                    }
                  >
                    {row.postScore !== null ? `${row.postScore}%` : "—"}
                  </td>
                  <td
                    className={`px-3 py-2 text-right font-bold tabular-nums ${
                      row.gain === null
                        ? "text-muted-foreground"
                        : row.gain >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600"
                    }`}
                  >
                    {row.gain !== null
                      ? `${row.gain >= 0 ? "+" : ""}${row.gain} pts`
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-foreground">
                    {row.normalizedGain !== null
                      ? `${Math.round(row.normalizedGain * 100)}%`
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span
                      className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${status.className}`}
                    >
                      {status.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
