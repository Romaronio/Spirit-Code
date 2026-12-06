import { useId, useLayoutEffect, useRef } from 'react'
import type { InstallPlatform } from '../../utils/install'
import styles from './SiteHeader.module.css'

export default function InstallHelpDialog({ platform, onClose }: { platform: InstallPlatform; onClose: () => void }) {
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
      <form method="dialog">
        <button type="submit" className={styles.install}>Готово</button>
      </form>
    </dialog>
  )
}
