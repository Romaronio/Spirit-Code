import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import styles from './StudentsList.module.css'
import { normalize } from '../../utils/subjects'
import { formatActivity, studentStats, type StudentStats } from '../../utils/studentStats'
import type { Account, Assignment } from '../../types'

interface Props {
  accounts: Account[]
  items: Assignment[]
  carousel?: boolean
  initialStudentId?: number | null
  onOpenStudent?: (id: number) => void
}

function StudentCard({ student, stats, onOpen }: { student: Account; stats: StudentStats; onOpen?: () => void }) {
  const percent = stats.total ? Math.round((stats.accepted / stats.total) * 100) : 0

  return (
    <Link to={`/student/${student.id}`} className={styles.card} onClick={onOpen}>
      <span className={styles.avatar} aria-hidden="true">
        {student.name.trim().charAt(0).toUpperCase()}
      </span>
      <span className={styles.main}>
        <span className={styles.name}>{student.name}</span>
        <span className={styles.subjects}>
          {(student.subjects ?? []).join(', ') || 'предметы не выбраны'}
        </span>
        <span className={styles.bar} aria-hidden="true">
          <span className={styles.barFill} style={{ width: `${percent}%` }} />
        </span>
        <span className={styles.meta}>
          Сдано {stats.accepted} из {stats.total} · {formatActivity(stats.lastActivity)}
        </span>
      </span>
      {stats.pending > 0 && (
        <span className={styles.pending} title="Ответы ждут проверки">
          {stats.pending} на проверке
        </span>
      )}
      <span className={styles.arrow} aria-hidden="true">→</span>
    </Link>
  )
}

function centerCard(list: HTMLUListElement | null, position: number, behavior: ScrollBehavior) {
  const card = list?.children.item(position) as HTMLElement | null | undefined
  if (!list || !card) return
  list.scrollTo({ left: card.offsetLeft - (list.clientWidth - card.offsetWidth) / 2, behavior })
}

function StudentCarousel({ students, items, initialStudentId, onOpenStudent }: {
  students: Account[]
  items: Assignment[]
  initialStudentId?: number | null
  onOpenStudent?: (id: number) => void
}) {
  const track = useRef<HTMLUListElement>(null)
  const [initialIndex] = useState(() => Math.max(0, students.findIndex((student) => student.id === initialStudentId)))
  const [current, setCurrent] = useState(initialIndex)
  const index = Math.min(current, students.length - 1)
  const student = students[index]
  const stats = useMemo(() => students.map((s) => studentStats(s, items)), [students, items])

  useLayoutEffect(() => {
    centerCard(track.current, initialIndex, 'instant')
  }, [initialIndex])

  function go(position: number) {
    centerCard(track.current, position, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth')
  }

  function rememberStudent(id?: number) {
    if (id != null) onOpenStudent?.(id)
  }

  return (
    <>
      <div className={styles.stage}>
        <button type="button" className={styles.control} aria-label="Предыдущий ученик"
          disabled={index === 0} onClick={() => go(index - 1)}>‹</button>
        <ul ref={track} className={styles.track} tabIndex={0} aria-label="Лента учеников"
          onScroll={({ currentTarget: list }) => {
            const middle = list.scrollLeft + list.clientWidth / 2
            let nearest = 0
            let distance = Infinity
            Array.from(list.children).forEach((child, position) => {
              const card = child as HTMLElement
              const gap = Math.abs(card.offsetLeft + card.offsetWidth / 2 - middle)
              if (gap < distance) {
                nearest = position
                distance = gap
              }
            })
            setCurrent(nearest)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault()
              go(index + (event.key === 'ArrowLeft' ? -1 : 1))
            }
          }}>
          {students.map((student, position) => (
            <li key={student.id}>
              <Link to={`/student/${student.id}`} className={styles.choice}
                aria-label={`${student.name}. Домашних работ на проверку: ${stats[position].pending}`}
                aria-current={position === index ? 'true' : undefined}
                onClick={() => rememberStudent(student.id)}>
                <span className={styles.badge} title="Домашних работ на проверку">{stats[position].pending}</span>
                <span className={styles.avatar} aria-hidden="true">
                  {student.name.trim().charAt(0).toUpperCase()}
                </span>
                <strong>{student.name}</strong>
              </Link>
            </li>
          ))}
        </ul>
        <button type="button" className={styles.control} aria-label="Следующий ученик"
          disabled={index === students.length - 1} onClick={() => go(index + 1)}>›</button>
      </div>
      <p className={styles.counter}>{index + 1} из {students.length}</p>
      <div aria-live="polite">
        <StudentCard student={student} stats={stats[index]} onOpen={() => rememberStudent(student.id)} />
      </div>
    </>
  )
}

function StudentsList({ accounts, items, carousel = false, initialStudentId, onOpenStudent }: Props) {
  const [query, setQuery] = useState('')
  const [restoreStudentId, setRestoreStudentId] = useState(initialStudentId)
  const students = accounts
    .filter((a) => a.role === 'student' && a.id != null)
    .filter((a) => !query.trim() || normalize(a.name).includes(normalize(query)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  const total = accounts.filter((a) => a.role === 'student' && a.id != null).length

  return (
    <section className={carousel ? styles.carousel : styles.column} aria-label="Ученики">
      <div className={styles.headingRow}>
        <h2 className={styles.heading}>
          Ученики <span className={styles.count}>{total}</span>
        </h2>
        {(carousel ? total > 0 : total > 5) && (
          <input
            className={styles.search}
            type="search"
            aria-label="Найти ученика"
            placeholder="Найти ученика"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setRestoreStudentId(null)
            }}
          />
        )}
      </div>

      {total === 0 ? (
        <p className={styles.empty}>Учеников пока нет — добавьте их в панели «Ученики»</p>
      ) : students.length === 0 ? (
        <p className={styles.empty}>Никого не нашли</p>
      ) : carousel ? (
        <StudentCarousel key={normalize(query)} students={students} items={items}
          initialStudentId={restoreStudentId} onOpenStudent={onOpenStudent} />
      ) : (
        <ul className={styles.list}>
          {students.map((student) => (
            <li key={student.id}><StudentCard student={student} stats={studentStats(student, items)} /></li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default StudentsList
