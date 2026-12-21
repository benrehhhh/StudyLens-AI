import { TrendingUp } from "lucide-react";
import type { StudentLearningImpact } from "../types";

export function StudentLearningImpactCard({
  impact,
  scopeLabel,
}: {
  impact: StudentLearningImpact;
  scopeLabel: string;
}) {
  const hasBoth =
    impact.hasPre &&
    impact.hasPost &&
    impact.preScore !== null &&
    impact.postScore !== null;

  return (
    <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-primary" />
          <p className="text-xs font-bold text-foreground">Your Learning Impact</p>
        </div>
        <p className="text-[10px] text-muted-foreground">
          Pre-test vs post-test in {scopeLabel}
        </p>
      </div>

      {hasBoth ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Pre-test</p>
              <p className="text-lg font-black text-foreground tabular-nums">{impact.preScore}%</p>
              {impact.preQuizTitle && (
                <p className="text-[10px] text-muted-foreground truncate">{impact.preQuizTitle}</p>
              )}
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Post-test</p>
              <p className="text-lg font-black text-foreground tabular-nums">{impact.postScore}%</p>
              {impact.postQuizTitle && (
                <p className="text-[10px] text-muted-foreground truncate">{impact.postQuizTitle}</p>
              )}
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Gain</p>
              <p
                className={`text-lg font-black tabular-nums ${
                  (impact.gain ?? 0) >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600"
                }`}
              >
                {(impact.gain ?? 0) >= 0 ? "+" : ""}
                {impact.gain} pts
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Normalized gain</p>
              <p className="text-lg font-black text-foreground tabular-nums">
                {Math.round((impact.normalizedGain ?? 0) * 100)}%
              </p>
              <p className="text-[10px] text-muted-foreground">of the possible improvement</p>
            </div>
          </div>

          {impact.perTopic.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Topic growth</p>
              <div className="space-y-1.5">
                {impact.perTopic.map((row) => (
                  <div
                    key={row.topic}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2"
                  >
                    <p className="text-[11px] font-bold text-foreground truncate">{row.topic}</p>
                    <p className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                      {row.preAccuracy !== null ? `${row.preAccuracy}%` : "—"} →{" "}
                      {row.postAccuracy !== null ? `${row.postAccuracy}%` : "—"}
                      {row.gain !== null && (
                        <span
                          className={`ml-2 font-bold ${
                            row.gain >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600"
                          }`}
                        >
                          {row.gain >= 0 ? "+" : ""}
                          {row.gain} pts
                        </span>
                      )}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : impact.hasPost ? (
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          You scored {impact.postScore}% on the post-test. No pre-test baseline was recorded for this
          subject yet, so growth can't be calculated.
        </p>
      ) : impact.hasPre ? (
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Your pre-test baseline is {impact.preScore}%. Take the post-test to see your learning gain.
        </p>
      ) : (
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          No pre-test or post-test attempts yet. Complete both to see your learning impact here.
        </p>
      )}
    </div>
  );
}
