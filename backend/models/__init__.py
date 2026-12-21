"""ORM models grouped by domain."""

from models.audit import (
    ActivityLogArchiveModel,
    ActivityLogModel,
    SystemSettingModel,
)
from models.auth_session import AuthSessionModel
from models.communication import AnnouncementModel, NotificationModel
from models.refresh_token import RefreshTokenModel
from models.material import (
    AIGeneratedContentModel,
    MaterialFlagModel,
    MaterialModel,
)
from models.progress import StudentProgressModel
from models.quiz import QuizAttemptModel, QuizModel, QuizQuestionModel
from models.report import ReportModel
from models.student_topic_mastery import StudentTopicMasteryModel
from models.subject import StudentSubjectModel, SubjectModel
from models.topic import TopicModel
from models.user import RoleModel, UserModel

__all__ = [
    "AIGeneratedContentModel",
    "ActivityLogArchiveModel",
    "ActivityLogModel",
    "AnnouncementModel",
    "AuthSessionModel",
    "RefreshTokenModel",
    "MaterialFlagModel",
    "MaterialModel",
    "NotificationModel",
    "QuizAttemptModel",
    "QuizModel",
    "QuizQuestionModel",
    "ReportModel",
    "RoleModel",
    "StudentProgressModel",
    "StudentSubjectModel",
    "StudentTopicMasteryModel",
    "SubjectModel",
    "SystemSettingModel",
    "TopicModel",
    "UserModel",
]
