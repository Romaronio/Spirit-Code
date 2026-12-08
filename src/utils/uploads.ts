import type { PhotoLatexResult } from '../types'

// Лимиты на файлы — копия backend/api/uploads.py. Проверяет всё равно сервер,
// здесь это нужно только чтобы сразу показать ошибку при выборе файла.
export const MAX_FILE_SIZE_MB = 10
const maxBytes = MAX_FILE_SIZE_MB * 1024 * 1024
const isPhoto = (file: File) => /\.(jpe?g|heic|heif|bmp)$/i.test(file.name)

async function preparePhoto(file: File): Promise<File> {
  if (!isPhoto(file) || file.size < 256 * 1024) return file
  const url = URL.createObjectURL(file)
  let result = file
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
      if (blob?.type === 'image/jpeg' && blob.size > 0 && blob.size < file.size) {
        const name = /\.jpe?g$/i.test(file.name) ? file.name : file.name.replace(/\.[^.]+$/, '.jpg')
        result = new File([blob], name, { type: blob.type, lastModified: file.lastModified })
      }
    }
  } catch {
    // Некоторые браузеры не поддерживают HEIC. Небольшой оригинал можно отправить как есть.
  } finally {
    URL.revokeObjectURL(url)
  }
  if (result.size > maxBytes) {
    throw new Error(`Не удалось уменьшить фото «${file.name}» до ${MAX_FILE_SIZE_MB} МБ. Сохраните его в JPEG и попробуйте ещё раз.`)
  }
  return result
}

export async function prepareAttachments(data: FormData): Promise<FormData> {
  const prepared = new FormData()
  for (const [key, value] of data) {
    prepared.append(key, value instanceof File ? await preparePhoto(value) : value)
  }
  return prepared
}

const ALLOWED_EXTENSIONS = [
  // документы
  'pdf', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md',
  'ppt', 'pptx', 'odp', 'xls', 'xlsx', 'ods', 'csv',
  // изображения
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'heic', 'heif', 'bmp',
  // архивы
  'zip', 'rar', '7z',
  // код
  'py', 'ipynb', 'js', 'ts', 'html', 'css', 'json', 'sql',
  'c', 'cpp', 'h', 'cs', 'java', 'kt', 'go', 'php', 'rb', 'pas', 'sh',
]

// Для атрибута accept у <input type="file">
export const ACCEPT = ALLOWED_EXTENSIONS.map((ext) => `.${ext}`).join(',')

export interface FileEntry {
  id: string
  name: string
  file: File
}

export function recognizedFigureFile(figure: NonNullable<PhotoLatexResult['figures']>[number]): FileEntry {
  const bytes = Uint8Array.from(atob(figure.content), (char) => char.charCodeAt(0))
  const file = new File([bytes], figure.name, { type: 'image/jpeg' })
  return { id: figure.name, name: figure.name, file }
}

// Несохранённые правки файлов к номерам заданий: новые файлы по номерам и id убранных
export interface TaskFilesDraft {
  added: Record<number, FileEntry[]>
  removed: Array<number | string>
}

export const EMPTY_TASK_FILES: TaskFilesDraft = { added: {}, removed: [] }

// Черновик → поля запроса (файлы убранных номеров не отправляем — сервер удалит их сам)
export function taskFileChanges(draft: TaskFilesDraft, numbers: number[]) {
  const task_files: Record<number, File[]> = {}
  for (const n of numbers) {
    if (draft.added[n]?.length) task_files[n] = draft.added[n].map((f) => f.file)
  }
  return { task_files, delete_file_ids: draft.removed }
}

function problemWith(file: File): string | null {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return `Файл «${file.name}»: такой тип файлов загружать нельзя`
  }
  if (file.size > maxBytes && !isPhoto(file)) {
    return `Файл «${file.name}» больше ${MAX_FILE_SIZE_MB} МБ`
  }
  return null
}

// Отбирает подходящие файлы из выбранных; про остальные возвращает ошибку
export function pickFiles(list: FileList | null): { entries: FileEntry[]; error: string } {
  const entries: FileEntry[] = []
  const errors: string[] = []
  for (const file of Array.from(list ?? [])) {
    const problem = problemWith(file)
    if (problem) {
      errors.push(problem)
    } else {
      entries.push({
        id: String(Date.now()) + Math.random().toString(36).slice(2),
        name: file.name,
        file,
      })
    }
  }
  return { entries, error: errors.join('. ') }
}
