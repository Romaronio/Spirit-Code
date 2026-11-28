import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import styles from './CallsBar.module.css'
import * as api from '../../services/api'
import type { Call } from '../../types'
import { callName } from '../../utils/calls'

// Как часто проверяем, не начался ли урок. Запрос лёгкий, а постоянное соединение
// заняло бы один из двух обработчиков gunicorn — поэтому частый опрос
const POLL_INTERVAL_MS = 3_000

interface Props {
  isTeacher: boolean
}

function CallsBar({ isTeacher }: Props) {
  const navigate = useNavigate()
  const [calls, setCalls] = useState<Call[]>([])
  const [error, setError] = useState('')

  async function load() {
    try {
      setCalls(await api.getCalls())
    } catch (err) {
      console.error('Ошибка загрузки созвонов:', err)
    }
  }

  // Список идущих уроков обновляем каждые 3 секунды, пока вкладка на экране,
  // и сразу, когда пользователь вернулся на вкладку
  useEffect(() => {
    let alive = true
    let loading = false // медленный ответ — не шлём следующий запрос поверх
    const refresh = () => {
      if (loading || document.visibilityState !== 'visible') return
      loading = true
      api
        .getCalls()
        .then((list) => {
          if (alive) setCalls(list)
        })
        .catch((err) => console.error('Ошибка загрузки созвонов:', err))
        .finally(() => {
          loading = false
        })
    }
    refresh()
    const timer = window.setInterval(refresh, POLL_INTERVAL_MS)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      alive = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  async function handleEnd(call: Call) {
    if (!window.confirm(`Завершить урок «${callName(call)}» для всех?`)) return
    try {
      await api.endCall(call.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось завершить урок')
    }
    load()
  }

  if (calls.length === 0 && !error) return null

  return (
    <section className={styles.bar} aria-label="Онлайн-уроки">
      {calls.map((call) => (
        <div key={call.id} className={styles.live}>
          <span className={styles.dot} aria-hidden="true" />
          <div className={styles.liveText}>
            <span className={styles.liveTitle}>Идёт урок · {callName(call)}</span>
            <span className={styles.liveMeta}>
              начал {call.started_by_name} в {formatTime(call.started_at)}
            </span>
          </div>
          <button type="button" className={styles.join} onClick={() => navigate(`/call/${call.id}`)}>
            {isTeacher ? 'Войти' : 'Подключиться'}
          </button>
          {isTeacher && (
            <button type="button" className={styles.end} onClick={() => handleEnd(call)}>
              Завершить
            </button>
          )}
        </div>
      ))}

      {error && <p className={styles.error}>{error}</p>}
    </section>
  )
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
}

export default CallsBar
