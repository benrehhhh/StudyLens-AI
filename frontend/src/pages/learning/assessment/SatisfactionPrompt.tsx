import { useState } from "react";
import { authFetch } from "../../../utils/authFetch";
import type { Quiz } from "../../../types";

export function SatisfactionPrompt({ quiz, onClose }: { quiz: Quiz; onClose: () => void }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (rating < 1) {
      setError("Pick a rating from 1 to 5.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch("/api/satisfaction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: quiz.subjectId,
          quizId: quiz.id,
          phase: quiz.assessmentPhase || "post_test",
          rating,
          comment,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || "Could not save your rating.");
        return;
      }
      onClose();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
      <div>
        <p className="text-sm font-bold text-foreground">How was this assessment experience?</p>
        <p className="text-[11px] text-muted-foreground">
          Your feedback helps instructors improve the pre/post assessment.
        </p>
      </div>
      <div className="flex items-center gap-2">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setRating(value)}
            aria-label={`${value} out of 5`}
            className={`w-9 h-9 rounded-full border text-xs font-bold transition-all cursor-pointer ${
              rating >= value
                ? "bg-primary text-white border-primary"
                : "bg-muted/40 text-foreground border-border hover:bg-muted"
            }`}
          >
            {value}
          </button>
        ))}
        <span className="text-[11px] text-muted-foreground ml-1">
          {rating > 0 ? `${rating} / 5` : "1 = poor, 5 = excellent"}
        </span>
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        rows={2}
        placeholder="Optional comment…"
        className="w-full px-3 py-2 border border-border bg-muted/40 rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y"
      />
      {error && <p className="text-[11px] font-semibold text-rose-600">{error}</p>}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={saving}
          className="px-3 py-1.5 bg-primary text-white text-xs font-bold rounded-xl disabled:opacity-60 cursor-pointer"
        >
          {saving ? "Submitting…" : "Submit rating"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 bg-muted/50 border border-border text-foreground text-xs font-bold rounded-xl hover:bg-muted cursor-pointer"
        >
          Skip
        </button>
      </div>
    </div>
  );
}
