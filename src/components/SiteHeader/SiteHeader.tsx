import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import styles from './SiteHeader.module.css'
import type { User } from '../../types'
import { promptInstall, useCanInstall } from '../../utils/install'
import { canReview } from '../../utils/roles'
import StartLessonDialog, { type LessonStartOptions } from '../CallsBar/StartLessonDialog'

// Раздел, который сейчас открыт, — его кнопка белая, остальные оранжевые
export type SiteSection = 'home' | 'mistakes' | 'typing'

interface Props {
  user: User
  current: SiteSection
  onLogout: () => void
  onHome?: () => void // главная: закрыть РНО и прокрутить к заданиям ученика
  lessonStartOptions?: LessonStartOptions
  subjectSwitcher?: ReactNode // главная: выбор курса
  mistakes?: { count: number; onToggle: () => void } // главная, ученик: кнопка «РНО»
}

// Шапка сайта во всю ширину: логотип, разделы, «Установить приложение», «Выйти»
function SiteHeader({ user, current, onLogout, onHome, subjectSwitcher, mistakes, lessonStartOptions }: Props) {
  // Кнопка «Установить приложение» — пока сайт не установлен и браузер это умеет
  const canInstall = useCanInstall()
  const isReviewer = canReview(user.role)
  const [showLessonDialog, setShowLessonDialog] = useState(false)
  const navClass = (section: SiteSection) =>
    `${styles.navLink} ${current === section ? styles.navActive : styles.navAccent}`

  return (
    <header className={styles.topbar}>
      <div className={styles.topbarInner}>
        <Link to="/home" className={styles.logo} onClick={onHome}>
          <span className={styles.logoMark} aria-hidden="true">&gt;_</span>
          Spirit Code
        </Link>
        <nav className={styles.nav} aria-label="Основная навигация">
          <Link
            to={isReviewer ? '/home?assignments=all' : '/home'}
            className={navClass('home')}
            aria-current={current === 'home' ? 'page' : undefined}
            aria-haspopup={isReviewer ? 'dialog' : undefined}
            onClick={isReviewer ? undefined : onHome}
          >
            Задания
          </Link>
          {user.role === 'teacher' && (
            <Link to="/lessons" className={`${styles.navLink} ${styles.navAccent}`} aria-label="База уроков">
              <span className={styles.fullLabel}>База уроков</span>
              <span className={styles.shortLabel}>База</span>
            </Link>
          )}
          <Link
            to="/typing"
            className={navClass('typing')}
            aria-current={current === 'typing' ? 'page' : undefined}
            aria-label="Тренажёр печати"
          >
            <span className={styles.fullLabel}>Тренажёр печати</span>
            <span className={styles.shortLabel}>Печать</span>
          </Link>
          {user.role === 'teacher' && lessonStartOptions && (
            <button type="button" className={`${styles.navLink} ${styles.navAccent} ${styles.startLesson}`}
              aria-label="Начать урок" aria-haspopup="dialog" onClick={() => setShowLessonDialog(true)}>
              <span className={styles.fullLabel}>Начать урок</span>
              <span className={styles.shortLabel}>Начать</span>
            </button>
          )}
          {subjectSwitcher}
          {mistakes && (
            <button
              type="button"
              className={`${styles.navLink} ${styles.mistakesButton} ${current === 'mistakes' ? styles.navActive : ''}`}
              onClick={mistakes.onToggle}
              aria-pressed={current === 'mistakes'}
              title="Работа над ошибками: номера, решённые неверно"
            >
              РНО
              <span className={mistakes.count > 0 ? styles.mistakesCount : styles.mistakesZero}>{mistakes.count}</span>
            </button>
          )}
        </nav>
        {canInstall && (
          <button
            type="button"
            className={styles.install}
            onClick={() => void promptInstall()}
            title="Ярлык на рабочем столе и отдельное окно, как у обычной программы"
          >
            ⤓ Установить приложение
          </button>
        )}
        <button type="button" className={styles.logout} onClick={onLogout}>
          Выйти
        </button>
      </div>
      {user.role === 'teacher' && lessonStartOptions && showLessonDialog && (
        <StartLessonDialog {...lessonStartOptions} onClose={() => setShowLessonDialog(false)} />
      )}
    </header>
  )
}

export default SiteHeader
