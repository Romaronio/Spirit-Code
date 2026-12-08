import { useId, useLayoutEffect, useRef, useState } from 'react'
import { confirmInstalled, promptInstall, useInstallMode, type InstallPlatform } from '../../utils/install'
import styles from './InstallButton.module.css'

export default function InstallButton() {
  const mode = useInstallMode()
  const [help, setHelp] = useState<InstallPlatform | null>(null)

  if (!mode) return null

  return (
    <>
      <button
        type="button"
        className={styles.install}
        aria-haspopup="dialog"
        onClick={() => {
          if (mode === 'prompt') void promptInstall()
          else setHelp(mode)
        }}
      >
        ⤓ Установить приложение
      </button>
      {help && <InstallHelpDialog platform={help} onClose={() => setHelp(null)} />}
    </>
  )
}

function InstallHelpDialog({ platform, onClose }: { platform: InstallPlatform; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()

  useLayoutEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog ref={dialog} className={styles.installDialog} aria-labelledby={headingId} onClose={onClose}>
      <h2 id={headingId}>Установить Spirit Code</h2>
      {platform === 'ios' ? (
        <ol>
          <li>Откройте Spirit Code в Safari.</li>
          <li>Нажмите «Поделиться» и выберите «На экран „Домой“».</li>
          <li>Если есть переключатель «Открывать как веб-приложение», включите его. Нажмите «Добавить».</li>
        </ol>
      ) : (
        <ol>
          <li>Откройте Spirit Code в Chrome.</li>
          <li>Откройте меню браузера ⋮ и выберите «Добавить на главный экран» или «Установить приложение».</li>
          <li>Если браузер предлагает выбор, нажмите «Установить» и подтвердите.</li>
        </ol>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.install} onClick={() => dialog.current?.close()}>Закрыть</button>
        <button type="button" className={styles.install} onClick={() => {
          dialog.current?.close()
          onClose()
          confirmInstalled()
        }}>Уже установлено</button>
      </div>
    </dialog>
  )
}
