"""Per-topic knowledge state for a student, maintained by Bayesian Knowledge Tracing.

Each row is one (student, subject, topic) triple. ``p_known`` is the posterior
probability the student knows the topic, updated after every quiz attempt that
touches the topic. BKT parameters (learn/slip/guess) are stored per row so they
can be tuned per student/topic in the future without migrating data.
"""

from extensions import db


class StudentTopicMasteryModel(db.Model):
    __tablename__ = "student_topic_mastery"
    state_id = db.Column(db.String(64), primary_key=True)
    student_id = db.Column(
        db.String(64), db.ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False
    )
    subject_id = db.Column(
        db.String(64), db.ForeignKey("subjects.subject_id", ondelete="CASCADE"), nullable=False
    )
    topic_id = db.Column(
        db.String(64), db.ForeignKey("topics.topic_id", ondelete="CASCADE"), nullable=False
    )
    # Posterior probability the student knows the topic (0.0 - 1.0).
    p_known = db.Column(db.Float, nullable=False, default=0.25)
    # BKT hyperparameters.
    p_learn = db.Column(db.Float, nullable=False, default=0.30)
    p_slip = db.Column(db.Float, nullable=False, default=0.10)
    p_guess = db.Column(db.Float, nullable=False, default=0.25)
    attempt_count = db.Column(db.Integer, nullable=False, default=0)
    correct_count = db.Column(db.Integer, nullable=False, default=0)
    last_updated_at = db.Column(db.String(64), nullable=False)

    __table_args__ = (
        db.UniqueConstraint("student_id", "subject_id", "topic_id", name="uq_student_subject_topic"),
    )

    def to_dict(self):
        return {
            "id": self.state_id,
            "studentId": self.student_id,
            "subjectId": self.subject_id,
            "topicId": self.topic_id,
            "pKnown": self.p_known,
            "masteryPct": round((self.p_known or 0.0) * 100, 1),
            "pLearn": self.p_learn,
            "pSlip": self.p_slip,
            "pGuess": self.p_guess,
            "attemptCount": self.attempt_count,
            "correctCount": self.correct_count,
            "lastUpdatedAt": self.last_updated_at or "",
        }
