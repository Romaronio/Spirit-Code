import { Link } from 'react-router-dom'
import type { Assignment, User } from '../../types'
import styles from './Assingment.module.css'
import { StatusBadge } from '../AnswerStatus/AnswerStatus'
import { canReview } from '../../utils/roles'
import LessonAccessButton from '../LessonAccess/LessonAccessButton'

interface Props {
  assignment: Assignment
  user: User
  onDelete?: (id: number) => void
  onAccess?: () => void
}

// '2026-10-25' → '25.10.2026'
function formatDeadline(value: string) {
  const [year, month, day] = value.split('-')
  return day && month && year ? `${day}.${month}.${year}` : value
}

function AssignmentCard({ assignment, user, onDelete, onAccess }: Props) {
  const isTeacher = canReview(user.role) // учитель и куратор: карточка без своего ответа
  const accessButton = user.role === 'teacher' ? onAccess : undefined
  // Ученику сервер присылает только его собственный ответ
  const myAnswer = isTeacher ? undefined : assignment.student_homeworks?.[0]

  function handleDelete(e: React.MouseEvent) {
    e.preventDefault()
    e.stopPropagation()

    if (window.confirm(`Удалить задание "${assignment.title}"?`)) {
      onDelete?.(assignment.id!)
    }
  }

  return (
    <div className={`${styles.cardWrapper} ${accessButton ? styles.withAccess : ''}`}>
      <Link
        to={`/assignment/${assignment.id}`}
        state={user}
        className={`${styles.card} ${styles.cardLink} ${!isTeacher && !myAnswer ? styles.needsWork : ''} ${accessButton && assignment.published === false ? styles.closedCard : ''}`}
      >
        <div className={`${styles.top} ${isTeacher && onDelete ? styles.withDelete : ''}`}>
          <span className={styles.subject} title={assignment.subject}>{assignment.subject}</span>
          {!isTeacher &&
            (myAnswer ? (
              <StatusBadge answer={myAnswer} />
            ) : (
              <span className={styles.notSent}>Не отправлено</span>
            ))}
        </div>

        {/* Заголовок всегда занимает ровно две строки, длинный обрезается */}
        <h3 className={styles.title} title={assignment.title}>
          {assignment.exam_minutes ? '⏱ ' : ''}
          {assignment.title}
        </h3>

        <div className={styles.footer}>
          {assignment.deadline && (
            <span className={styles.deadline}>до {formatDeadline(assignment.deadline)}</span>
          )}
          <span className={styles.open}>Открыть →</span>
        </div>
      </Link>
      {isTeacher && onDelete && (
        <button
          type="button"
          className={styles.deleteButton}
          onClick={handleDelete}
          title="Удалить задание"
        >
          ✕
        </button>
      )}
      {accessButton && (
        <LessonAccessButton lesson={assignment} className={styles.accessButton} onClick={accessButton} />
      )}
    </div>
  )
}

export default AssignmentCard
