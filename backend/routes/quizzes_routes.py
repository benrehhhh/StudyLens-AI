"""Quiz routes."""

from flask import Blueprint

from controllers.quizzes_controller import (
    create_quiz,
    delete_quiz,
    download_quiz_pdf,
    export_quiz_aiken,
    export_quiz_gift,
    get_quizzes,
    get_quiz_review_report,
    import_quiz_from_file,
    review_quiz,
    submit_quiz_attempt,
    update_quiz,
)
from lib.auth import require_auth, require_roles

bp = Blueprint("quizzes", __name__)


@bp.route("/api/quizzes", methods=["GET"])
@require_auth
def get_quizzes_route():
    return get_quizzes()


@bp.route("/api/quizzes/<quiz_id>/download-pdf", methods=["GET"])
@require_auth
def download_quiz_pdf_route(quiz_id):
    return download_quiz_pdf(quiz_id)


@bp.route("/api/quizzes/<quiz_id>/export-aiken", methods=["GET"])
@require_auth
def export_quiz_aiken_route(quiz_id):
    return export_quiz_aiken(quiz_id)


@bp.route("/api/quizzes/<quiz_id>/review", methods=["GET"])
@require_roles("teacher", "admin")
def get_quiz_review_report_route(quiz_id):
    return get_quiz_review_report(quiz_id)


@bp.route("/api/quizzes/<quiz_id>/review", methods=["POST"])
@require_roles("teacher", "admin")
def review_quiz_route(quiz_id):
    return review_quiz(quiz_id)


@bp.route("/api/quizzes/<quiz_id>/export-gift", methods=["GET"])
@require_auth
def export_quiz_gift_route(quiz_id):
    return export_quiz_gift(quiz_id)


@bp.route("/api/quizzes/import", methods=["POST"])
@require_roles("teacher", "admin")
def import_quiz_route():
    return import_quiz_from_file()


@bp.route("/api/quizzes", methods=["POST"])
@require_roles("teacher", "admin", "student")
def create_quiz_route():
    return create_quiz()


@bp.route("/api/quizzes/<quiz_id>", methods=["PUT"])
@require_auth
def update_quiz_route(quiz_id):
    return update_quiz(quiz_id)


@bp.route("/api/quizzes/<quiz_id>", methods=["DELETE"])
@require_auth
def delete_quiz_route(quiz_id):
    return delete_quiz(quiz_id)


@bp.route("/api/quizzes/<quiz_id>/submit", methods=["POST"])
@require_auth
def submit_quiz_attempt_route(quiz_id):
    return submit_quiz_attempt(quiz_id)
