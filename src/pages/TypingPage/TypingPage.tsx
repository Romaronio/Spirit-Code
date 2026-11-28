import { useCallback, useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import styles from './TypingPage.module.css'
import type { TypingResult, TypingStats, User } from '../../types'
import * as api from '../../services/api'
import TypingTrainer from '../../components/TypingTrainer/TypingTrainer'
import TypingHistory from '../../components/TypingHistory/TypingHistory'
import TypingResultsPanel from '../../components/TypingResultsPanel/TypingResultsPanel'
import Celebration from '../../components/Celebration/Celebration'
import { canReview } from '../../utils/roles'
import SiteHeader from '../../components/SiteHeader/SiteHeader'
import type { LessonStartOptions } from '../../components/CallsBar/StartLessonDialog'

interface Props {
  user: User | null
  onLogout: () => void
  lessonStartOptions?: LessonStartOptions
}

type SaveState =
  | { kind: 'saving' }
  | { kind: 'saved'; result: TypingResult; previousBest: number | null }
  | { kind: 'error'; message: string }

function TypingPage({ user, onLogout, lessonStartOptions }: Props) {
  const isTeacher = canReview(user?.role) // учитель и куратор видят результаты учеников
  const [history, setHistory] = useState<TypingResult[] | null>(null)
  const [saveState, setSaveState] = useState<SaveState | null>(null)
  const [celebration, setCelebration] = useState(0) // номер праздника по рекорду; 0 — праздника нет

  // Ученик видит свои прошлые попытки
  useEffect(() => {
    if (!user || isTeacher) return
    let cancelled = false
    api
      .getTypingResults()
      .then((list) => {
        if (!cancelled) setHistory(list)
      })
      .catch(() => {
        if (!cancelled) setHistory([])
      })
    return () => {
      cancelled = true
    }
  }, [user, isTeacher])

  // Результаты сохраняются только у учеников — учитель тренируется «вхолостую»
  const handleFinish = useCallback(
    async (stats: TypingStats) => {
      if (isTeacher) return
      // Рекорд сравниваем только с попытками в том же режиме: ЕГЭ и русские слова несравнимы
      const sameMode = (history ?? []).filter((r) => r.language === stats.language)
      const previousBest = sameMode.length > 0 ? Math.max(...sameMode.map((r) => r.wpm)) : null
      setSaveState({ kind: 'saving' })
      try {
        const result = await api.saveTypingResult(stats)
        setHistory((prev) => [result, ...(prev ?? [])])
        setSaveState({ kind: 'saved', result, previousBest })
        // Новый рекорд в этом режиме — шарики и салют (первая попытка рекордом не считается)
        if (previousBest !== null && result.wpm > previousBest) setCelebration((n) => n + 1)
      } catch (err) {
        setSaveState({ kind: 'error', message: err instanceof Error ? err.message : 'Не удалось сохранить результат' })
      }
    },
    [isTeacher, history]
  )

  if (!user) {
    return <Navigate to="/" replace />
  }

  let resultNote: React.ReactNode = null
  if (isTeacher) {
    resultNote = 'Результаты учителя и куратора не сохраняются'
  } else if (saveState?.kind === 'saving') {
    resultNote = 'Сохраняем результат...'
  } else if (saveState?.kind === 'error') {
    resultNote = <span className={styles.error}>{saveState.message}</span>
  } else if (saveState?.kind === 'saved') {
    const { result, previousBest } = saveState
    resultNote =
      previousBest === null
        ? '✓ Результат сохранён — учитель его увидит'
        : result.wpm > previousBest
          ? `🏆 Новый рекорд! Было ${previousBest} слов/мин`
          : `✓ Результат сохранён. Ваш рекорд в этом режиме — ${previousBest} слов/мин`
  }

  const best = history && history.length > 0 ? Math.max(...history.map((r) => r.wpm)) : null

  return (
    <>
    <SiteHeader user={user} current="typing" onLogout={onLogout} lessonStartOptions={lessonStartOptions} />
    <div className={styles.page}>
      {celebration > 0 && <Celebration key={celebration} onDone={() => setCelebration(0)} />}
      <h1 className={styles.title}>Тренажёр печати</h1>
      <p className={styles.subtitle}>
        Печатайте слова и нажимайте пробел после каждого. Опечатку можно исправить до пробела — ошибкой считается только слово, отправленное с ошибкой. В «ЕГЭ сложный» набираются целые строки кода: строку отправляет Enter, а слово для скорости — 5 знаков.
      </p>

      <div className={styles.content}>
        {isTeacher && <TypingResultsPanel />}

        <TypingTrainer onFinish={handleFinish} resultNote={resultNote} />

        {!isTeacher && (
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2>Мои результаты</h2>
              {best !== null && <span className={styles.best}>Рекорд: {best} слов/мин</span>}
            </div>
            {history === null ? <p className={styles.muted}>Загрузка...</p> : <TypingHistory results={history} />}
          </section>
        )}
      </div>
    </div>
    </>
  )
}

export default TypingPage
