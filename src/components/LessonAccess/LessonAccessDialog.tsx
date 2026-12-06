import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { Account, Assignment, LessonAccess } from '../../types'
import styles from './LessonAccess.module.css'

export default function LessonAccessDialog({ lesson, students, onSave, onClose }: {
  lesson: Assignment
  students: Account[]
  onSave: (access: LessonAccess) => Promise<void>
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [mode, setMode] = useState(
    lesson.published !== false ? 'open' : lesson.allowed_student == null ? 'closed' : 'personal',
  )
  const [studentId, setStudentId] = useState(lesson.allowed_student?.toString() ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const selectedStudent = students.find((student) => String(student.id) === studentId)

  useLayoutEffect(() => {
    dialog.current?.showModal()
  }, [])

  async function saveAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || (mode === 'personal' && selectedStudent?.id == null)) return
    setSaving(true)
    setError('')
    try {
      await onSave({ published: mode === 'open', allowed_student: mode === 'personal' ? selectedStudent?.id ?? null : null })
      dialog.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить доступ')
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className={styles.accessDialog}
      aria-labelledby={headingId}
      onClose={onClose}
      onCancel={(event) => { if (saving) event.preventDefault() }}
    >
      <h2 id={headingId}>Доступ к уроку</h2>
      <p>{lesson.title}</p>
      <form className={styles.accessForm} onSubmit={saveAccess}>
        <fieldset disabled={saving}>
          <legend className={styles.visuallyHidden}>Кому доступен урок</legend>
          <label>
            <input type="radio" name="access-mode" checked={mode === 'open'} onChange={() => setMode('open')} />
            Открыть всем ученикам по предметам урока
          </label>
          <label>
            <input type="radio" name="access-mode" checked={mode === 'personal'} onChange={() => setMode('personal')} />
            Открыть одному ученику
          </label>
          {mode === 'personal' && (
            <select aria-label="Ученик" required value={studentId} onChange={(event) => setStudentId(event.target.value)}>
              <option value="">Выберите ученика</option>
              {students.map((student) => <option key={student.id} value={student.id}>{student.name}</option>)}
            </select>
          )}
          <label>
            <input type="radio" name="access-mode" checked={mode === 'closed'} onChange={() => setMode('closed')} />
            Закрыть для всех учеников
          </label>
        </fieldset>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.accessActions}>
          <button type="button" className={styles.accessCancel} onClick={() => dialog.current?.close()} disabled={saving}>
            Отмена
          </button>
          <button type="submit" className={styles.primary} disabled={saving || (mode === 'personal' && !selectedStudent)}>
            {saving ? 'Сохранение…' : 'Сохранить'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
