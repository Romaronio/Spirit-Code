import { useSyncExternalStore } from 'react'

// Установка сайта как приложения (PWA). Событие beforeinstallprompt браузер присылает один раз
// и рано — ловим его сразу при загрузке. На телефонах без этого события показываем инструкцию.

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export type InstallPlatform = 'ios' | 'android'

const standalone = window.matchMedia('(display-mode: standalone)')
let deferred: InstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

function installationMode(): 'prompt' | InstallPlatform | null {
  const iosNavigator = navigator as Navigator & { standalone?: boolean }
  if (installed || standalone.matches || iosNavigator.standalone) return null
  if (deferred) return 'prompt'

  const { userAgent, maxTouchPoints } = navigator
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(userAgent)) return 'android'
  return null
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setupInstall() {
  standalone.addEventListener('change', notify)
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // своё окно браузер покажет по нажатию нашей кнопки
    deferred = e as InstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferred = null
    notify()
  })
  // Service worker нужен браузеру для установки; в разработке не мешаем Vite
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => console.error('Service worker:', err))
    })
  }
}

export function useInstallMode() {
  return useSyncExternalStore(subscribe, installationMode)
}

export async function promptInstall() {
  const event = deferred
  if (!event) return
  deferred = null // Один объект события позволяет открыть диалог только один раз.
  try {
    await event.prompt()
    const { outcome } = await event.userChoice
    if (outcome === 'accepted') installed = true
  } catch (error) {
    console.error('Установка приложения:', error)
  } finally {
    notify()
  }
}
