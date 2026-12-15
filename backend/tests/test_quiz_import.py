"""Quiz import tests: Aiken, GIFT, CSV parsers and the import route."""

import io
import json

from app import UserModel, db
from lib.quiz_import import parse_quiz_file, parse_aiken, parse_gift, parse_csv
from tests.conftest import auth_headers_for

AIKEN_CONTENT = """Which data structure uses FIFO order?
A) Stack
B) Queue
C) Heap
D) Tree
ANSWER: B

A stack follows LIFO order.
A) True
B) False
ANSWER: A
"""

GIFT_CONTENT = """::question-1:: Which data structure uses FIFO order?
{
=Queue
~Stack
~Heap
~Tree
}

::question-2:: A stack follows LIFO order?
{
=TRUE
}

::question-3:: Name the algorithm that visits nodes level by level?
{
=BFS
}
"""

CSV_CONTENT = """question,type,option_a,option_b,option_c,option_d,correct_answer
Which data structure uses FIFO order?,multiple_choice,Stack,Queue,Heap,Tree,Queue
A stack follows LIFO order?,true_false,True,False,,,True
Name the algorithm?,identification,,,,,BFS
"""


def test_parse_aiken_returns_mcq_and_truefalse():
    questions, warnings = parse_aiken(AIKEN_CONTENT)
    assert len(questions) == 2
    assert len(warnings) == 0
    assert questions[0]["type"] == "multiple_choice"
    assert questions[0]["question"] == "Which data structure uses FIFO order?"
    assert questions[0]["options"] == ["Stack", "Queue", "Heap", "Tree"]
    assert questions[0]["correctAnswer"] == 1  # Queue
    assert questions[1]["type"] == "true_false"
    assert questions[1]["question"] == "A stack follows LIFO order."
    assert questions[1]["correctAnswer"] == 0  # True


def test_parse_gift_returns_all_types():
    questions, warnings = parse_gift(GIFT_CONTENT)
    assert len(questions) == 3
    assert len(warnings) == 0
    assert questions[0]["type"] == "multiple_choice"
    assert questions[0]["correctAnswer"] == 0  # Queue
    assert questions[1]["type"] == "true_false"
    assert questions[1]["correctAnswer"] == 0  # TRUE
    assert questions[2]["type"] == "identification"
    assert questions[2]["correctAnswer"] == "BFS"


def test_parse_csv_returns_all_types():
    questions, warnings = parse_csv(CSV_CONTENT)
    assert len(questions) == 3
    assert len(warnings) == 0
    assert questions[0]["type"] == "multiple_choice"
    assert questions[0]["correctAnswer"] == 1  # Queue
    assert questions[1]["type"] == "true_false"
    assert questions[1]["correctAnswer"] == 0  # True
    assert questions[2]["type"] == "identification"
    assert questions[2]["correctAnswer"] == "BFS"


def test_parse_quiz_file_dispatch():
    q, w, fmt = parse_quiz_file("quiz.txt", AIKEN_CONTENT)
    assert fmt == "aiken"
    assert len(q) == 2

    q, w, fmt = parse_quiz_file("quiz.gift", GIFT_CONTENT)
    assert fmt == "gift"
    assert len(q) == 3

    q, w, fmt = parse_quiz_file("quiz.csv", CSV_CONTENT)
    assert fmt == "csv"
    assert len(q) == 3

    # Unsupported extension
    q, w, fmt = parse_quiz_file("quiz.md", "# Some content")
    assert fmt is None
    assert len(q) == 0
    assert len(w) == 1


def test_import_route_creates_quiz_from_aiken(client, init_database, app_instance):
    with app_instance.app_context():
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    data = {
        "file": (io.BytesIO(AIKEN_CONTENT.encode("utf-8")), "quiz.txt"),
        "title": "Imported Aiken Quiz",
        "subjectId": "sub-1",
        "subjectName": "CS101 - Intro to CS",
    }
    resp = client.post(
        "/api/quizzes/import",
        data=data,
        content_type="multipart/form-data",
        headers=headers,
    )
    assert resp.status_code == 201, resp.get_data(as_text=True)
    body = resp.get_json()
    assert body["title"] == "Imported Aiken Quiz"
    assert body["importFormat"] == "aiken"
    assert len(body["questions"]) == 2
    assert body["importWarnings"] == []


def test_import_route_creates_quiz_from_gift(client, init_database, app_instance):
    with app_instance.app_context():
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    data = {
        "file": (io.BytesIO(GIFT_CONTENT.encode("utf-8")), "quiz.gift"),
        "title": "Imported GIFT Quiz",
    }
    resp = client.post(
        "/api/quizzes/import",
        data=data,
        content_type="multipart/form-data",
        headers=headers,
    )
    assert resp.status_code == 201, resp.get_data(as_text=True)
    body = resp.get_json()
    assert body["title"] == "Imported GIFT Quiz"
    assert body["importFormat"] == "gift"
    assert len(body["questions"]) == 3


def test_import_route_creates_quiz_from_csv(client, init_database, app_instance):
    with app_instance.app_context():
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    data = {
        "file": (io.BytesIO(CSV_CONTENT.encode("utf-8")), "quiz.csv"),
        "title": "Imported CSV Quiz",
        "subjectId": "sub-1",
    }
    resp = client.post(
        "/api/quizzes/import",
        data=data,
        content_type="multipart/form-data",
        headers=headers,
    )
    assert resp.status_code == 201, resp.get_data(as_text=True)
    body = resp.get_json()
    assert body["importFormat"] == "csv"
    assert len(body["questions"]) == 3


def test_import_route_rejects_no_file(client, init_database, app_instance):
    with app_instance.app_context():
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    resp = client.post(
        "/api/quizzes/import",
        data={"title": "No File"},
        content_type="multipart/form-data",
        headers=headers,
    )
    assert resp.status_code == 400
    body = resp.get_json()
    assert body["code"] == "BAD_REQUEST"


def test_import_route_rejects_empty_content(client, init_database, app_instance):
    with app_instance.app_context():
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    data = {
        "file": (io.BytesIO(b""), "empty.txt"),
        "title": "Empty Quiz",
    }
    resp = client.post(
        "/api/quizzes/import",
        data=data,
        content_type="multipart/form-data",
        headers=headers,
    )
    assert resp.status_code == 400
    body = resp.get_json()
    assert body["code"] == "NO_PARSEABLE_QUESTIONS"


def test_import_route_rejects_student(client, init_database, app_instance):
    with app_instance.app_context():
        student = db.session.get(UserModel, "stu-1")
        headers = auth_headers_for(student)

    data = {
        "file": (io.BytesIO(AIKEN_CONTENT.encode("utf-8")), "quiz.txt"),
        "title": "Student Import",
    }
    resp = client.post(
        "/api/quizzes/import",
        data=data,
        content_type="multipart/form-data",
        headers=headers,
    )
    assert resp.status_code == 403
    body = resp.get_json()
    assert body["code"] == "FORBIDDEN"
