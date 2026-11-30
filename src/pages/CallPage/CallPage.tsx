import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import {
  CarouselLayout,
  ConnectionStateToast,
  DisconnectButton,
  FocusLayout,
  FocusLayoutContainer,
  GridLayout,
  isTrackReference,
  LayoutContextProvider,
  LiveKitRoom,
  ParticipantTile,
  RoomAudioRenderer,
  StartAudio,
  TrackToggle,
  useTracks,
  type TrackReference,
} from '@livekit/components-react'
import { DisconnectReason, Track } from 'livekit-client'
import '@livekit/components-styles'
import styles from './CallPage.module.css'
import * as api from '../../services/api'
import { callName } from '../../utils/calls'
import RecordButton, { type RecordingControls } from './RecordButton'
import CallTasks from './CallTasks'
import type { Call, CallJoin, User } from '../../types'

interface Props {
  user: User | null
}

// Адрес livekit-server: из настроек сервера или этот же сайт по пути /livekit
function serverUrl(join: CallJoin) {
  if (join.url) return join.url
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${protocol}://${window.location.host}/livekit`
}

// Страница онлайн-урока: видео участников, микрофон, камера, показ экрана
function CallPage({ user }: Props) {
  const { id } = useParams()
  const navigate = useNavigate()
  const [join, setJoin] = useState<CallJoin | null>(null)
  const [error, setError] = useState('')
  const [deviceError, setDeviceError] = useState('')
  const [call, setCall] = useState<Call | null>(null) // урок и показанное задание меняются по ходу созвона
  const [tasksOpen, setTasksOpen] = useState(false)
  const [controlsShown, setControlsShown] = useState(true)
  const [leaving, setLeaving] = useState(false)
  const recording = useRef<RecordingControls>(null)
  const openTasks = useCallback(() => setTasksOpen(true), [])

  useEffect(() => {
    let cancelled = false
    api
      .joinCall(Number(id))
      .then((data) => {
        if (cancelled) return
        setJoin(data)
        setCall(data.call)
        // Учителю — если к уроку привязаны задания, ученику — если задание уже показано
        setTasksOpen(user?.role === 'teacher' ? data.call.assignment != null : Boolean(data.call.shown_task))
      })
      .catch((err) => {
        if (cancelled) return
        const message = err instanceof Error ? err.message : ''
        // 404 — созвона нет в списке идущих: закончился или не для этого ученика
        setError(/not found|404/i.test(message) ? 'Урок уже закончился' : message || 'Не удалось подключиться')
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- роль на этой странице не меняется
  }, [id])

  if (!user) {
    return <Navigate to="/" replace />
  }

  if (!join || !call) {
    return (
      <div className={styles.message}>
        <p>{error || 'Подключаемся к уроку…'}</p>
        {error && (
          <Link to="/home" className={styles.homeLink}>
            На главную
          </Link>
        )}
      </div>
    )
  }

  const isTeacher = user.role === 'teacher'
  const callId = join.call.id

  async function handleEndForAll() {
    if (!window.confirm('Завершить урок для всех участников?')) return
    await leaveCall(true)
  }

  async function leaveCall(endForAll = false) {
    setLeaving(true)
    try {
      if ((await recording.current?.stop()) === false) return
      if (endForAll) await api.endCall(callId)
      navigate('/home')
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : 'Не удалось завершить урок')
    } finally {
      setLeaving(false)
    }
  }

  return (
    <div className={styles.page}>
      <LiveKitRoom
        serverUrl={serverUrl(join)}
        token={join.token}
        connect
        audio
        video
        data-lk-theme="default"
        className={styles.room}
        onDisconnected={(reason) => {
          if (reason === DisconnectReason.ROOM_DELETED && !isTeacher) {
            window.alert('Учитель завершил урок')
          }
          const saving = recording.current?.stop()
          if (saving) void saving.then(() => navigate('/home'))
          else navigate('/home')
        }}
        onError={(err) => setDeviceError(err.message)}
        onMediaDeviceFailure={() =>
          setDeviceError('Нет доступа к камере или микрофону — разрешите их в настройках браузера')
        }
      >
        <header className={styles.header}>
          <span className={styles.live} aria-hidden="true" />
          <h1 className={styles.title}>{callName(call)}</h1>
          {isTeacher && (
            <button type="button" className={styles.endAll} onClick={handleEndForAll} disabled={leaving}>
              Завершить для всех
            </button>
          )}
        </header>

        <div className={styles.main}>
          <LayoutContextProvider>
            <Stage controlsShown={controlsShown} onToggleControls={() => setControlsShown((v) => !v)} />
          </LayoutContextProvider>
          <CallTasks
            call={call}
            isTeacher={isTeacher}
            open={tasksOpen}
            onOpen={openTasks}
            onClose={() => setTasksOpen(false)}
            onCallChange={setCall}
          />
        </div>

        {deviceError && <p className={styles.deviceError}>{deviceError}</p>}

        {/* Панель только прячем, а не убираем: внутри неё идёт запись урока */}
        <div className={`${styles.controls} ${controlsShown ? '' : styles.controlsHidden}`}>
          <TrackToggle source={Track.Source.Microphone} className={styles.control}>
            Микрофон
          </TrackToggle>
          <TrackToggle source={Track.Source.Camera} className={styles.control}>
            Камера
          </TrackToggle>
          <TrackToggle
            source={Track.Source.ScreenShare}
            captureOptions={{ audio: true }}
            className={styles.control}
          >
            Показать экран
          </TrackToggle>
          <button
            type="button"
            className={`lk-button ${styles.control}`}
            aria-pressed={tasksOpen}
            data-lk-enabled={tasksOpen}
            onClick={() => setTasksOpen((v) => !v)}
          >
            Задания
          </button>
          {isTeacher ? (
            <>
              <RecordButton ref={recording} fileName={`Урок · ${callName(call)}`} onError={setDeviceError} />
              <button type="button" className={`lk-button ${styles.leave}`} disabled={leaving} onClick={() => void leaveCall()}>
                Выйти
              </button>
            </>
          ) : (
            <DisconnectButton className={styles.leave}>Выйти</DisconnectButton>
          )}
        </div>

        <RoomAudioRenderer />
        <StartAudio label="Включить звук" className={styles.startAudio} />
        <ConnectionStateToast />
      </LiveKitRoom>
    </div>
  )
}

// Видео: если кто-то показывает экран — экран крупно, камеры лентой сбоку; иначе сетка камер
function Stage({ controlsShown, onToggleControls }: { controlsShown: boolean; onToggleControls: () => void }) {
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  )
  const screen = tracks
    .filter(isTrackReference)
    .find((t) => t.publication.source === Track.Source.ScreenShare)
  const cameras = tracks.filter((t) => t.source === Track.Source.Camera)
  const [showCameras, setShowCameras] = useState(true) // лента камер рядом с экраном; звук остаётся

  return (
    <div className={styles.stage}>
      {screen ? (
        <FocusLayoutContainer className={`${styles.fill} ${showCameras ? '' : styles.noCameras}`}>
          {showCameras && (
            <CarouselLayout tracks={cameras}>
              <ParticipantTile />
            </CarouselLayout>
          )}
          <ScreenView trackRef={screen} camerasShown={showCameras} onToggleCameras={() => setShowCameras((v) => !v)} />
        </FocusLayoutContainer>
      ) : (
        <GridLayout tracks={cameras} className={styles.fill}>
          <ParticipantTile />
        </GridLayout>
      )}
      <button
        type="button"
        className={styles.controlsHandle}
        aria-expanded={controlsShown}
        aria-label={controlsShown ? 'Убрать кнопки' : 'Показать кнопки'}
        title={controlsShown ? 'Убрать кнопки' : 'Показать кнопки'}
        onClick={onToggleControls}
      >
        <span aria-hidden="true">{controlsShown ? '‹' : '›'}</span>
      </button>
    </div>
  )
}

// Демонстрация экрана с кнопкой «Во весь экран»: разворачивается только сам экран,
// без шапки, кнопок и камер. Выйти — Esc, кнопка «Свернуть» или двойной клик.
// Стрелка у края экрана, по центру, убирает и возвращает ленту камер.
function ScreenView({
  trackRef,
  camerasShown,
  onToggleCameras,
}: {
  trackRef: TrackReference
  camerasShown: boolean
  onToggleCameras: () => void
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)

  useEffect(() => {
    const update = () => setFull(!!boxRef.current && document.fullscreenElement === boxRef.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])

  function toggle() {
    const box = boxRef.current
    if (!box) return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else if (box.requestFullscreen) {
      void box.requestFullscreen().catch(() => {})
    } else {
      // iPhone не умеет разворачивать блоки, только само видео
      const video = box.querySelector('video') as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
      video?.webkitEnterFullscreen?.()
    }
  }

  return (
    <div ref={boxRef} className={`${styles.screenView} ${full ? styles.screenFull : ''}`} onDoubleClick={toggle}>
      <FocusLayout trackRef={trackRef} />
      {!full && (
        <button
          type="button"
          className={styles.camerasHandle}
          aria-expanded={camerasShown}
          aria-label={camerasShown ? 'Убрать участников' : 'Показать участников'}
          title={camerasShown ? 'Убрать участников' : 'Показать участников'}
          onClick={onToggleCameras}
          onDoubleClick={(e) => e.stopPropagation()} // быстрые нажатия — не «во весь экран»
        >
          <span aria-hidden="true">{camerasShown ? '‹' : '›'}</span>
        </button>
      )}
      <button type="button" className={`lk-button ${styles.fullButton}`} onClick={toggle}>
        {full ? 'Свернуть' : 'Во весь экран'}
      </button>
    </div>
  )
}

export default CallPage
