from extensions import db


class SatisfactionResponseModel(db.Model):
    """Post-assessment satisfaction rating (1-5) plus an optional comment.

    Paired with learning-impact analytics so instructors can see whether a gain
    in scores is matched by how students felt about the assessment experience.
    """

    __tablename__ = "satisfaction_responses"
    response_id = db.Column(db.String(64), primary_key=True)
    student_id = db.Column(db.String(64), db.ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False)
    subject_id = db.Column(db.String(64), db.ForeignKey("subjects.subject_id", ondelete="CASCADE"), nullable=False)
    quiz_id = db.Column(db.String(64), db.ForeignKey("quizzes.quiz_id", ondelete="SET NULL"), nullable=True)
    phase = db.Column(db.String(20), nullable=True)
    rating = db.Column(db.Integer, nullable=False)
    comment = db.Column(db.Text, nullable=True)
    submitted_at = db.Column(db.String(64), nullable=False)

    def to_dict(self):
        return {
            "id": self.response_id,
            "studentId": self.student_id,
            "subjectId": self.subject_id,
            "quizId": self.quiz_id,
            "phase": self.phase or "",
            "rating": self.rating,
            "comment": self.comment or "",
            "submittedAt": self.submitted_at or "",
        }
