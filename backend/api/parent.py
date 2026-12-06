"""Страница родителя: по секретной ссылке видно, как ученик выполняет домашние задания.

Учитель выдаёт ссылку на странице ученика (/api/accounts/<id>/parent-link/), родитель
открывает /parent/<token> без входа. Видно только название урока, срок, процент выполнения
ДЗ и отметку учителя — ни заданий, ни ответов, ни переписки.
"""
import secrets

from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .answer_check import short_answer, task_checks, wrong_tasks
from .models import Account, Assignment, StudentHomework

TOKEN_BYTES = 24  # 32 знака в ссылке — не подобрать


def new_parent_token():
    return secrets.token_urlsafe(TOKEN_BYTES)


def completion_percent(done, total):
    return 100 if done == total else min(99, round(done * 100 / total))


def homework_tasks(homework):
    """Задания ДЗ, которые видит ученик (ключи как в StudentHomework.task_answers).
    Номер без текста и файлов ученику не показывается — его не считаем"""
    numbers_with_files = set(homework.files.exclude(task_number=None).values_list('task_number', flat=True))
    keys = [
        f"hw-{t['number']}" for t in homework.numbered_tasks or []
        if (t.get('latex') or '').strip() or t['number'] in numbers_with_files
    ]
    if (homework.tasks_latex or '').strip():
        keys.append('homework')
    return keys


def homework_progress(student):
    """Домашки ученика по его предметам, новые сверху: сколько заданий выполнено и отметка учителя"""
    lessons = Assignment.objects.for_student(student).select_related('homework').prefetch_related('homework__files')
    answers = {
        sh.assignment_id: sh
        for sh in StudentHomework.objects.filter(student=student).select_related('assignment__homework').prefetch_related('files')
    }
    rows = []
    for lesson in lessons:
        homework = getattr(lesson, 'homework', None)
        tasks = homework_tasks(homework) if homework else []
        if not tasks:
            continue  # ДЗ нет — выполнять нечего
        sh = answers.get(lesson.id)
        done = 0
        if sh:
            texts = sh.task_answers or {}
            with_files = {f.task_key for f in sh.files.all()}
            checks = task_checks(sh, for_teacher=True)
            wrong = set(wrong_tasks(sh))
            for key in tasks:
                if key in wrong:
                    continue
                answer = texts.get(key) or ''
                if sh.status == 'accepted' and not short_answer(answer):
                    done += 1  # Учитель мог принять решение вне платформы.
                elif checks.get(key, answer.strip() or key in with_files):
                    done += 1
        rows.append({
            'id': lesson.id,
            'title': lesson.title,
            'subject': lesson.subject,
            'date': (lesson.deadline or lesson.created_at.date()).isoformat(),
            'has_deadline': lesson.deadline is not None,
            'total': len(tasks),
            'done': done,
            'percent': completion_percent(done, len(tasks)),
            # accepted — учитель отметил «Сдано», rejected — «Не сдано», null — ещё не проверено
            'review': sh.status if sh and sh.status in ('accepted', 'rejected') else None,
        })
    return rows


class ParentView(APIView):
    """GET /api/parent/<token>/ — статистика ученика для родителя, без входа"""
    permission_classes = [AllowAny]
    authentication_classes = []  # токен входа здесь не нужен (и просроченный не мешает)
    throttle_scope = 'parent'

    def get(self, request, token):
        student = Account.objects.filter(role='student', parent_token=token).first() if token else None
        if student is None:
            return Response({'error': 'Ссылка недействительна. Попросите у учителя новую.'}, status=404)
        rows = homework_progress(student)
        return Response({
            'student': student.name,
            'average': completion_percent(sum(r['percent'] for r in rows), 100 * len(rows)) if rows else None,
            'homeworks': rows,
        })
