import type { Assignment } from '../../types'
import styles from './LessonAccess.module.css'

export default function LessonAccessButton({ lesson, className, onClick }: {
  lesson: Assignment
  className: string
  onClick: () => void
}) {
  const closed = lesson.published === false
  const status = closed ? (lesson.allowed_student == null ? 'Закрыт' : 'Персональный доступ') : 'Открыт'

  return (
    <button
      type="button"
      className={`${styles.accessButton} ${className}`}
      title={`${status} · Настроить доступ`}
      aria-label={`Доступ к уроку «${lesson.title}». ${status}`}
      onClick={onClick}
    >
      <span aria-hidden="true">{closed ? '🔒' : '🔓'}</span>
    </button>
  )
}
