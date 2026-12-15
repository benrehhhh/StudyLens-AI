"""Hierarchical topic taxonomy derived from uploaded learning materials.

Each row is one topic node (e.g. a chapter or a lesson/activity). Nodes are
linked with ``parent_id`` to form a tree so analytics can roll a student's
per-topic mastery up to the chapter level. ``normalized_key`` is the canonical
comparison key used to dedupe near-identical AI tags ("Cell Structure" vs
"cell structure") without discarding the human-readable ``name``.
"""

from extensions import db


class TopicModel(db.Model):
    __tablename__ = "topics"
    topic_id = db.Column(db.String(64), primary_key=True)
    material_id = db.Column(
        db.String(64),
        db.ForeignKey("learning_materials.material_id", ondelete="CASCADE"),
        nullable=True,
    )
    subject_id = db.Column(
        db.String(64),
        db.ForeignKey("subjects.subject_id", ondelete="SET NULL"),
        nullable=True,
    )
    # Self-referential parent link. Kept as a plain column (no FK constraint) so
    # creation/deletion ordering never deadlocks on MySQL/TiDB; the service
    # always writes parents before children and clears children before parents.
    parent_id = db.Column(db.String(64), nullable=True)
    name = db.Column(db.String(255), nullable=False)
    normalized_key = db.Column(db.String(255), nullable=False, default="")
    source_ref = db.Column(db.Text, nullable=True)
    # Grounded source excerpt for this node (one chapter/lesson). Storing text
    # per topic lets a large book be processed chapter-by-chapter instead of
    # forcing the whole book into one TEXT column.
    content_text = db.Column(db.Text, nullable=True)
    order_index = db.Column(db.Integer, default=0)
    created_at = db.Column(db.String(64), nullable=False)

    def to_dict(self):
        return {
            "id": self.topic_id,
            "materialId": self.material_id,
            "subjectId": self.subject_id,
            "parentId": self.parent_id,
            "name": self.name,
            "normalizedKey": self.normalized_key,
            "sourceRef": self.source_ref or "",
            "orderIndex": self.order_index or 0,
            "hasContent": bool(self.content_text),
            "createdAt": self.created_at or "",
        }
