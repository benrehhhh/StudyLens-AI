"""Student progress, recommendations and analytics routes."""

from flask import Blueprint

from controllers.analytics_controller import (
    create_satisfaction_response,
    get_admin_analytics,
    get_pre_post_analytics,
    get_quiz_item_analysis,
    get_satisfaction_summary,
    get_student_progress,
    get_student_recommendations,
    get_teacher_analytics,
)
from lib.auth import require_auth

bp = Blueprint("analytics", __name__)


@bp.route("/api/progress/<student_id>", methods=["GET"])
@require_auth
def get_student_progress_route(student_id):
    return get_student_progress(student_id)


@bp.route("/api/recommendations/<student_id>", methods=["GET"])
@require_auth
def get_student_recommendations_route(student_id):
    return get_student_recommendations(student_id)


@bp.route("/api/analytics/teacher", methods=["GET"])
@require_auth
def get_teacher_analytics_route():
    return get_teacher_analytics()


@bp.route("/api/analytics/admin", methods=["GET"])
@require_auth
def get_admin_analytics_route():
    return get_admin_analytics()


@bp.route("/api/analytics/pre-post/<subject_id>", methods=["GET"])
@require_auth
def get_pre_post_analytics_route(subject_id):
    return get_pre_post_analytics(subject_id)


@bp.route("/api/analytics/quizzes/<quiz_id>/item-analysis", methods=["GET"])
@require_auth
def get_quiz_item_analysis_route(quiz_id):
    return get_quiz_item_analysis(quiz_id)


@bp.route("/api/satisfaction", methods=["POST"])
@require_auth
def create_satisfaction_response_route():
    return create_satisfaction_response()


@bp.route("/api/analytics/satisfaction/<subject_id>", methods=["GET"])
@require_auth
def get_satisfaction_summary_route(subject_id):
    return get_satisfaction_summary(subject_id)
