import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import styles from './CallsBar.module.css'
import * as api from '../../services/api'
import type { Account, Assignment } from '../../types'
import { hasSubject, lessonForSubjects, normalize, uniqueSubjects } from '../../utils/subjects'

export interface LessonStartOptions {
  subjects: string[]
  students: Account[]
  lessons: Assignment[]
}

const STUDENT_PREFIX = 'student:'
const ALL_INFORMATICS = 'group:informatics'

export default function StartLessonDialog({ subjects, students, lessons, onClose }: LessonStartOptions & {
  onClose: () => void
}) {
  const navigate = useNavigate()
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [audience, setAudience] = useState('')
  const [title, setTitle] = useState('')
  const [lessonId, setLessonId] = useState('')
  const [error, setError] = useState('')
  const [isStarting, setIsStarting] = useState(false)

  useLayoutEffect(() => {
    dialog.current?.showModal()
  }, [])

  // Уроки для выбора — по выбранному предмету или по предметам ученика, новые сверху
  const personal = audience.startsWith(STUDENT_PREFIX)
    ? students.find((s) => `${STUDENT_PREFIX}${s.id}` === audience)
    : undefined
  // Предметы берём и у учеников: убранный из списка предмет у них мог остаться
  const informatics = uniqueSubjects([...subjects, ...students.flatMap((s) => s.subjects ?? [])]).filter((s) =>
    normalize(s).includes('информатик'),
  )
  const countFor = (list: string[]) => students.filter((s) => list.some((x) => hasSubject(s.subjects, x))).length
  const audienceSubjects = personal ? personal.subjects : audience === ALL_INFORMATICS ? informatics : [audience]
  const lessonOptions = [...lessons]
    .filter((l) => !audience || lessonForSubjects(audienceSubjects, l))
    .sort((a, b) => (b.id ?? 0) - (a.id ?? 0))

  async function handleStart(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isStarting) return
    setError('')
    setIsStarting(true)
    try {
      const student = audience.startsWith(STUDENT_PREFIX) ? Number(audience.slice(STUDENT_PREFIX.length)) : null
      const assignment = lessonOptions.some((l) => String(l.id) === lessonId) ? Number(lessonId) : null
      const isGroup = audience === ALL_INFORMATICS
      const call = await api.startCall({
        subject: student ? '' : isGroup ? 'Информатика' : audience,
        extra_subjects: isGroup ? informatics : [],
        student,
        title: title.trim(),
        assignment,
      })
      navigate(`/call/${call.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось начать урок')
      setIsStarting(false)
    }
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={headingId}
      onClose={onClose} onCancel={(event) => {
        if (isStarting) event.preventDefault()
      }}>
      <h2 id={headingId} className={styles.dialogTitle}>Начать урок</h2>
      <form className={styles.start} onSubmit={handleStart}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>Для кого</span>
          <select value={audience} onChange={(e) => {
            setAudience(e.target.value)
            setLessonId('')
          }}>
            <option value="">Все ученики</option>
            {(subjects.length > 0 || informatics.length > 0) && (
              <optgroup label="По предмету">
                {informatics.length > 0 && (
                  <option value={ALL_INFORMATICS}>Вся информатика · учеников: {countFor(informatics)}</option>
                )}
                {subjects.map((s) => (
                  <option key={s} value={s}>
                    {s} · учеников: {countFor([s])}
                  </option>
                ))}
              </optgroup>
            )}
            {students.length > 0 && (
              <optgroup label="Лично с учеником">
                {students.map((s) => (
                  <option key={s.id} value={`${STUDENT_PREFIX}${s.id}`}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>Тема урока (необязательно)</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={255}
          />
        </label>
        {lessonOptions.length > 0 && (
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Задания урока</span>
            <select value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
              <option value="">Без заданий</option>
              {lessonOptions.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title} · {l.subject}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.cancel} disabled={isStarting}
            onClick={() => dialog.current?.close()}>Отмена</button>
          <button type="submit" className={styles.join} disabled={isStarting}>
            {isStarting ? 'Начинаем…' : 'Начать урок'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
