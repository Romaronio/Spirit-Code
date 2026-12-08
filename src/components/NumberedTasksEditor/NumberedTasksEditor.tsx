import { useEffect, useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react'
import styles from './NumberedTasksEditor.module.css'
import LatexEditor from '../LatexEditor/LatexEditor'
import type { DocFile } from '../LatexDocument/LatexDocument'
import type { ImportedAnswerSource, NumberedTask, PhotoLatexResult } from '../../types'
import { parseLatex } from '../../utils/latex'
import { taskNumberTitle } from '../../utils/taskNumbers'
import { ACCEPT, EMPTY_TASK_FILES, pickFiles, recognizedFigureFile, type FileEntry, type TaskFilesDraft } from '../../utils/uploads'
import { docxGroupToLatex, getDocxPhotos, readDocxArchive, type ArchiveCounts } from '../../services/api'

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const DOCX_IMPORT_FILE = /\.(docx|zip|rar)$/i
const DOCX_IMPORT_MIME = new Set([DOCX_MIME, 'application/zip', 'application/vnd.rar', 'application/x-rar-compressed'])

// Сохранённый файл урока или ДЗ; с task_number — файл к этому номеру
type AttachedFile = DocFile & { id?: number | string; task_number?: number | null }

interface Props {
  value: NumberedTask[]
  onChange: (tasks: NumberedTask[]) => void
  files?: AttachedFile[]
  pendingFiles?: DocFile[]
  inputClassName?: string
  taskFiles?: TaskFilesDraft // без него в окне нет раздела с файлами к номеру
  onTaskFilesChange?: Dispatch<SetStateAction<TaskFilesDraft>>
  // Номера ДЗ: только у них развёрнутый ответ бывает обязательным — классную работу можно не решать
  homework?: boolean
}

// В форме урока — только кнопка «Добавить номер» и плашки уже добавленных номеров.
// Сами задания редактируются в отдельном окне: слева вкладки номеров, справа LaTeX.
// Правки сразу уходят в форму, поэтому закрытие окна ничего не теряет
function NumberedTasksEditor({ value, onChange, files, pendingFiles, taskFiles, onTaskFilesChange, homework = false }: Props) {
  // null — окно закрыто, иначе номер открытой вкладки (0 — пока нет номеров)
  const [openNumber, setOpenNumber] = useState<number | null>(null)

  function openNew() {
    const number = suggestNumber(value)
    if (!value.some((t) => t.number === number)) {
      onChange(sortTasks([...value, newTask(number, homework)]))
    }
    setOpenNumber(number)
  }

  return (
    <div className={styles.wrap}>
      {value.length > 0 && (
        <div className={styles.chips}>
          {value.map((t) => (
            <button
              key={t.number}
              type="button"
              className={`${styles.chip} ${isEmpty(t, countFiles(t.number, files, taskFiles)) ? styles.chipEmpty : ''}`}
              title={describe(t, countFiles(t.number, files, taskFiles))}
              onClick={() => setOpenNumber(t.number)}
            >
              {taskNumberTitle(t.number)}
            </button>
          ))}
        </div>
      )}
      <button type="button" className={styles.add} onClick={openNew}>
        + Добавить номер
      </button>

      {openNumber !== null && (
        <NumberedTasksWindow
          value={value}
          onChange={onChange}
          current={openNumber}
          onSelect={setOpenNumber}
          onClose={() => setOpenNumber(null)}
          files={files}
          pendingFiles={pendingFiles}
          taskFiles={taskFiles}
          onTaskFilesChange={onTaskFilesChange}
          homework={homework}
        />
      )}
    </div>
  )
}

interface WindowProps {
  value: NumberedTask[]
  onChange: (tasks: NumberedTask[]) => void
  current: number
  onSelect: (number: number) => void
  onClose: () => void
  files?: AttachedFile[]
  pendingFiles?: DocFile[]
  taskFiles?: TaskFilesDraft
  onTaskFilesChange?: Dispatch<SetStateAction<TaskFilesDraft>>
  homework: boolean
}

function NumberedTasksWindow({
  value, onChange, current, onSelect, onClose, files, pendingFiles, taskFiles, onTaskFilesChange, homework,
}: WindowProps) {
  const [newNumber, setNewNumber] = useState('')
  const [error, setError] = useState('')
  const [docxProgress, setDocxProgress] = useState('')
  const [docxWarnings, setDocxWarnings] = useState<string[]>([])
  const [docxSummary, setDocxSummary] = useState('')
  const [importedAnswers, setImportedAnswers] = useState<Record<number, { value: string; source: ImportedAnswerSource }>>({})
  const docxInput = useRef<HTMLInputElement>(null)
  const docxImport = useRef<AbortController | null>(null)
  const docxArchives = useRef<ArchiveCounts[]>([])
  const task = value.find((t) => t.number === current)
  const importedAnswer = task ? importedAnswers[task.number] : undefined
  const latestValue = useRef(value)
  const latestTaskFiles = useRef(taskFiles)

  useEffect(() => {
    latestValue.current = value
  }, [value])

  useEffect(() => {
    latestTaskFiles.current = taskFiles
  }, [taskFiles])

  function attachFiles(filesByNumber: Record<number, FileEntry[]>) {
    onTaskFilesChange?.((draft) => {
      const added = { ...draft.added }
      for (const [number, entries] of Object.entries(filesByNumber)) {
        added[Number(number)] = [...(added[Number(number)] ?? []), ...entries]
      }
      return { ...draft, added }
    })
  }

  useEffect(() => () => docxImport.current?.abort(), [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    // Страница под окном не прокручивается
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose])

  function handleAdd() {
    const number = newNumber.trim() === '' ? suggestNumber(value) : Number(newNumber)
    if (!Number.isInteger(number) || number < 1 || number > 999) {
      setError('Номер — целое число от 1 до 999')
      return
    }
    if (value.some((t) => t.number === number)) {
      setError(`${taskNumberTitle(number)} уже есть — открыл его`)
      onSelect(number)
      return
    }
    const next = sortTasks([...latestValue.current, newTask(number, homework)])
    latestValue.current = next
    onChange(next)
    onSelect(number)
    setNewNumber('')
    setError('')
  }

  function handleRemove(t: NumberedTask) {
    const hasContent = !isEmpty(t, countFiles(t.number, files, taskFiles)) || t.answer?.trim()
    if (hasContent && !window.confirm(`Удалить ${taskNumberTitle(t.number)} вместе с его LaTeX, ответом и файлами?`)) return
    const rest = latestValue.current.filter((x) => x.number !== t.number)
    latestValue.current = rest
    onChange(rest)
    onSelect(rest[0]?.number ?? 0)
    // Новые файлы номера больше не нужны; сохранённые сервер удалит вместе с номером
    if (taskFiles?.added[t.number]) {
      const added = { ...taskFiles.added }
      delete added[t.number]
      onTaskFilesChange?.({ ...taskFiles, added })
    }
  }

  function appendDocxTasks(
    bodies: string[], result: PhotoLatexResult, emptyNumber?: number,
  ) {
    const tasks = latestValue.current
    const empty = tasks.find((item) => item.number === emptyNumber && !item.answer?.trim()
      && isEmpty(item, countFiles(item.number, files, latestTaskFiles.current)))
    let number = Math.max(0, ...tasks.map((item) => item.number))
    if (number + bodies.length - (empty ? 1 : 0) > 999) {
      throw new Error('В окне закончились свободные номера после последнего задания')
    }
    const imported = bodies.map((body, index) => {
      const item = index === 0 && empty ? empty : newTask(++number, homework)
      const answer = result.answers?.[index]
      return { ...item, latex: `\\zadacha{${item.number}}\n\n${body}`, ...(answer ? { answer } : {}) }
    })
    const figures = result.figures ?? []
    if (figures.length && !onTaskFilesChange) throw new Error('В этом редакторе нельзя прикрепить рисунки')
    const filesByNumber: Record<number, FileEntry[]> = {}
    for (const figure of figures) {
      const item = imported[figure.task_index]
      if (!item) throw new Error('Сервер не указал задание для рисунка')
      const entries = filesByNumber[item.number] ??= []
      entries.push(recognizedFigureFile(figure))
    }
    if (figures.length) attachFiles(filesByNumber)
    const next = sortTasks([...tasks.filter((item) => item !== empty), ...imported])
    latestValue.current = next
    onChange(next)
    const proposals = imported.flatMap((item, index) => item.answer
      ? [[item.number, { value: item.answer, source: result.answer_sources?.[index] ?? 'solver' }] as const] : [])
    if (proposals.length > 0) setImportedAnswers((previous) => ({ ...previous, ...Object.fromEntries(proposals) }))
    return { first: imported[0].number, filled: proposals.length, solved: proposals.filter(([, answer]) => answer.source === 'solver').length }
  }

  async function importDocx(files: File[]) {
    if (docxImport.current || files.length === 0) return
    const documents = files.filter((file) => /\.docx$/i.test(file.name))
    const archives = files.filter((file) => /\.(zip|rar)$/i.test(file.name))
    const controller = new AbortController()
    docxImport.current = controller
    const { signal } = controller
    const warnings: string[] = []
    let added = 0
    let filled = 0
    let solved = 0
    let location = ''
    setDocxWarnings([])
    setDocxSummary('')

    try {
      for (const archive of archives) {
        setDocxProgress(`${archive.name}: читаю список файлов…`)
        try {
          const counts = await readDocxArchive(archive, signal)
          if (signal.aborted) return
          docxArchives.current.push(counts)
        } catch (failure) {
          if (signal.aborted) return
          warnings.push(`${archive.name}: ${failure instanceof Error ? failure.message : 'не удалось прочитать архив'}`)
        }
      }
      for (const document of documents) {
        location = document.name
        setDocxProgress(`${location}: извлекаю фотографии…`)
        const { photos, groups, warnings: extractionWarnings } = await getDocxPhotos(document, signal)
        const byIndex = new Map(photos.map((photo) => [photo.index, photo]))
        const taskGroups = groups ?? photos.map((photo) => ({ number: null, photo_indices: [photo.index] }))
        warnings.push(...extractionWarnings.map((warning) => `${location}: ${warning}`))
        for (const [position, group] of taskGroups.entries()) {
          if (signal.aborted) return
          const label = group.number === null ? `фото ${group.photo_indices.join(', ')}` : `задание ${group.number}`
          location = `${document.name}, ${label}`
          setDocxProgress(`${location}: обработка ${position + 1} из ${taskGroups.length}…`)
          try {
            const images = group.photo_indices.map((index) => {
              const photo = byIndex.get(index)
              if (!photo) throw new Error('Фотография задания не найдена в документе')
              const bytes = Uint8Array.from(atob(photo.content), (char) => char.charCodeAt(0))
              const mime = photo.mime === 'image/png' ? 'image/png' : 'image/jpeg'
              return new File([bytes], `photo-${photo.index}.${mime === 'image/png' ? 'png' : 'jpg'}`, { type: mime })
            })
            const result = await docxGroupToLatex(images, docxArchives.current, signal, group.number ?? 1)
            if (signal.aborted) return
            if (!result.tasks) throw new Error('Сервер не вернул отдельные задания для DOCX')
            warnings.push(...result.warnings.map((warning) => `${location}: ${warning}`))
            if (result.tasks.length > 0) {
              const bodies = result.tasks.map((body, index) =>
                index === 0 && group.number !== null && !/^(?:#{1,6}\s+)?(?:задача|задание)\s+(?:№\s*)?\d+/i.test(body)
                  ? `## Задание ${group.number}\n\n${body}`
                  : body,
              )
              const batch = appendDocxTasks(bodies, result, added === 0 ? current : undefined)
              if (added === 0) onSelect(batch.first)
              added += result.tasks.length
              filled += batch.filled
              solved += batch.solved
            }
          } catch (failure) {
            if (signal.aborted) return
            warnings.push(`${location}: ${failure instanceof Error ? failure.message : 'не удалось импортировать'}`)
          }
        }
      }
    } catch (failure) {
      warnings.push(`${location}: ${failure instanceof Error ? failure.message : 'не удалось импортировать'}`)
    } finally {
      docxImport.current = null
      if (!signal.aborted) {
        setDocxWarnings(warnings)
        setDocxSummary(documents.length === 0
          ? `Прочитано архивов: ${docxArchives.current.length}. Можно загрузить DOCX.`
          : `Добавлено заданий: ${added}${added ? `. Заполнено ответов: ${filled}` : ''}${solved ? `, решателем: ${solved}` : ''}`)
        setDocxProgress('')
      }
    }
  }

  function handleDocxDrop(event: DragEvent<HTMLDivElement>) {
    const documents = Array.from(event.dataTransfer.files).filter((file) => DOCX_IMPORT_FILE.test(file.name))
    if (documents.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    void importDocx(documents)
  }

  function handleLatex(number: number, latex: string) {
    const next = latestValue.current.map((t) => (t.number === number ? { ...t, latex } : t))
    latestValue.current = next
    onChange(next)
  }

  function handleAnswer(number: number, answer: string) {
    const next = latestValue.current.map((t) => (t.number === number ? { ...t, answer } : t))
    latestValue.current = next
    onChange(next)
  }

  // Что присылает ученик: только краткий ответ, развёрнутый по желанию или обязательный развёрнутый
  function handleAnswerKind(number: number, kind: AnswerKind) {
    rememberAnswerKind(homework, kind)
    const next = latestValue.current.map((t) => {
      if (t.number !== number) return t
      const rest = { ...t }
      delete rest.short_only
      delete rest.detailed_required
      if (kind === 'short') return { ...rest, short_only: true }
      if (kind === 'required') return { ...rest, detailed_required: true }
      return rest
    })
    latestValue.current = next
    onChange(next)
  }

  return (
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={styles.window} role="dialog" aria-modal="true" aria-label="Задания по номерам"
        onDragOverCapture={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          if (Array.from(event.dataTransfer.items).some((item) => DOCX_IMPORT_MIME.has(item.type))) {
            event.dataTransfer.dropEffect = docxImport.current ? 'none' : 'copy'
            event.stopPropagation()
          }
        }}
        onDropCapture={handleDocxDrop}>
        <div className={styles.windowHeader}>
          <h2>Задания по номерам</h2>
          <button type="button" className={styles.done} onClick={onClose}>
            Готово
          </button>
        </div>

        <div className={styles.docxImport}>
          <div className={styles.docxControls}>
            <button type="button" className={styles.docxButton} disabled={!!docxProgress} onClick={() => docxInput.current?.click()}>
              Загрузить DOCX и архивы
            </button>
            <input ref={docxInput} type="file" accept={`.docx,.zip,.rar,${DOCX_MIME}`} multiple className={styles.hiddenInput}
              onChange={(event) => {
                const documents = Array.from(event.target.files ?? [])
                event.target.value = ''
                void importDocx(documents)
              }} />
            <span className={styles.hint} role="status">{docxProgress || docxSummary || 'Или перетащите сюда DOCX и ZIP/RAR к заданиям'}</span>
          </div>
          {docxWarnings.length > 0 && (
            <ul className={styles.docxWarnings} aria-label="Замечания к импорту DOCX">
              {docxWarnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}
            </ul>
          )}
        </div>

        <div className={styles.body}>
          <nav className={styles.tabs}>
            {value.map((t) => (
              <button
                key={t.number}
                type="button"
                className={`${styles.tab} ${t.number === current ? styles.tabActive : ''}`}
                onClick={() => onSelect(t.number)}
              >
                <span className={styles.tabTitle}>{taskNumberTitle(t.number)}</span>
                <span className={styles.tabStatus}>{describe(t, countFiles(t.number, files, taskFiles))}</span>
              </button>
            ))}
            <div className={styles.addRow}>
              <input
                type="number"
                min={1}
                max={999}
                placeholder={String(suggestNumber(value))}
                value={newNumber}
                onChange={(e) => setNewNumber(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAdd()
                  }
                }}
              />
              <button type="button" className={styles.add} onClick={handleAdd}>
                + Номер
              </button>
            </div>
            {error && <p className={styles.error}>{error}</p>}
          </nav>

          <div className={styles.content}>
            {task ? (
              <>
                <div className={styles.contentHeader}>
                  <h3>{taskNumberTitle(task.number)}</h3>
                  <button type="button" className={styles.remove} onClick={() => handleRemove(task)}>
                    Удалить номер
                  </button>
                </div>
                <LatexEditor
                  key={task.number}
                  label="Условие задания (Markdown и LaTeX)"
                  value={task.latex}
                  onChange={(latex) => handleLatex(task.number, latex)}
                  onRecognizedFiles={onTaskFilesChange && ((entries) => attachFiles({ [task.number]: entries }))}
                  taskNumber={task.number}
                  files={files?.filter(f => f.id === undefined || !taskFiles?.removed.includes(f.id))}
                  pendingFiles={[
                    ...(pendingFiles ?? []),
                    ...Object.entries(taskFiles?.added ?? {}).flatMap(([number, entries]) =>
                      entries.map(({ name, file }) => ({ name, localFile: file, task_number: Number(number) }))),
                  ]}
                />
                <label className={styles.field}>
                  Ответ — видит только учитель
                  <input
                    type="text"
                    maxLength={500}
                    placeholder="Например, 42"
                    value={task.answer ?? ''}
                    onChange={(e) => handleAnswer(task.number, e.target.value)}
                  />
                  {task.answer && importedAnswer && task.answer === importedAnswer.value && (
                    <span className={styles.hint}>Ответ рассчитан решателем. Сверьте условие с исходником.</span>
                  )}
                </label>
                <fieldset className={styles.answerKind}>
                  <legend>Что присылает ученик</legend>
                  {ANSWER_KINDS.filter(({ kind }) => homework || kind !== 'required').map(({ kind, label }) => (
                    <label key={kind}>
                      <input
                        type="radio"
                        name={`answer-kind-${task.number}`}
                        checked={answerKind(task, homework) === kind}
                        onChange={() => handleAnswerKind(task.number, kind)}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
                {taskFiles && onTaskFilesChange && (
                  <TaskFilesSection
                    number={task.number}
                    saved={(files ?? []).filter((f) => f.task_number === task.number)}
                    draft={taskFiles}
                    onChange={onTaskFilesChange}
                  />
                )}
              </>
            ) : (
              <p className={styles.hint}>Добавьте номер слева.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

type AnswerKind = 'detailed' | 'required' | 'short'

const ANSWER_KINDS: { kind: AnswerKind; label: string }[] = [
  { kind: 'detailed', label: 'Развёрнутый ответ по желанию: ответ, программа и файлы' },
  { kind: 'required', label: 'Развёрнутый ответ обязателен — без программы или файла ДЗ не отправить' },
  { kind: 'short', label: 'Только краткий ответ (число или слово)' },
]

// У номера классной работы «обязателен» не бывает — старый флаг там ничего не значит
function answerKind(task: NumberedTask, homework: boolean): AnswerKind {
  return task.short_only ? 'short' : task.detailed_required && homework ? 'required' : 'detailed'
}

// Новый номер получает тот тип ответа, который учитель выбрал последним (отдельно для ДЗ и класса;
// запоминается в браузере и действует и в следующих уроках). Пока ничего не выбирали: номер ДЗ
// требует развёрнутый ответ, номер классной работы — нет: её можно не решать, чтобы отправить урок
function kindStorageKey(homework: boolean): string {
  return homework ? 'spirit:lastAnswerKind:hw' : 'spirit:lastAnswerKind:class'
}

function lastAnswerKind(homework: boolean): AnswerKind {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(kindStorageKey(homework))
  } catch {
    // хранилище недоступно — берём умолчание
  }
  if (saved === 'short' || saved === 'detailed') return saved
  if (saved === 'required' && homework) return 'required'
  return homework ? 'required' : 'detailed'
}

function rememberAnswerKind(homework: boolean, kind: AnswerKind) {
  try {
    localStorage.setItem(kindStorageKey(homework), kind)
  } catch {
    // не запомнили — не страшно
  }
}

function newTask(number: number, homework: boolean): NumberedTask {
  const kind = lastAnswerKind(homework)
  if (kind === 'short') return { number, latex: '', short_only: true }
  if (kind === 'required') return { number, latex: '', detailed_required: true }
  return { number, latex: '' }
}

function sortTasks(tasks: NumberedTask[]): NumberedTask[] {
  return [...tasks].sort((a, b) => a.number - b.number)
}

// Следующий номер после самого большого из добавленных
function suggestNumber(tasks: NumberedTask[]): number {
  const max = Math.max(0, ...tasks.map((t) => t.number))
  return Math.min(max + 1, 999)
}

function describe(task: NumberedTask, fileCount: number): string {
  const parts = []
  if (task.latex.trim()) {
    const count = parseLatex(task.latex).tasks
    parts.push(count ? `задач: ${count}` : 'есть текст')
  }
  if (fileCount) parts.push(`файлов: ${fileCount}`)
  if (task.answer?.trim()) parts.push('есть ответ')
  if (task.short_only) parts.push('только краткий ответ')
  else if (task.detailed_required) parts.push('развёрнутый обязателен')
  if (!task.latex.trim() && !fileCount) parts.push('ученик не увидит')
  return parts.join(', ')
}

// Сколько файлов будет у номера после сохранения
function countFiles(number: number, files: AttachedFile[] | undefined, draft: TaskFilesDraft = EMPTY_TASK_FILES) {
  const saved = (files ?? []).filter(
    (f) => f.task_number === number && (f.id === undefined || !draft.removed.includes(f.id))
  ).length
  return saved + (draft.added[number]?.length ?? 0)
}

// Ученик видит номер, если у него есть LaTeX или файлы
function isEmpty(task: NumberedTask, fileCount: number) {
  return !task.latex.trim() && fileCount === 0
}

// Файлы для выполнения номера: сохранённые (их можно убрать) и только что выбранные
function TaskFilesSection({ number, saved, draft, onChange }: {
  number: number
  saved: AttachedFile[]
  draft: TaskFilesDraft
  onChange: (draft: TaskFilesDraft) => void
}) {
  const [error, setError] = useState('')
  const kept = saved.filter((f) => f.id === undefined || !draft.removed.includes(f.id))
  const added = draft.added[number] ?? []

  function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
    const { entries, error } = pickFiles(e.target.files)
    onChange({ ...draft, added: { ...draft.added, [number]: [...added, ...entries] } })
    setError(error)
    e.target.value = ''
  }

  return (
    <div className={styles.field}>
      Файлы для выполнения — ученик скачает их в окне номера
      {(kept.length > 0 || added.length > 0) && (
        <ul className={styles.fileList}>
          {kept.map((f) => (
            <li key={f.id}>
              <a href={f.url} download={f.name}>📎 {f.name}</a>
              <button
                type="button"
                className={styles.remove}
                onClick={() => f.id !== undefined && onChange({ ...draft, removed: [...draft.removed, f.id] })}
              >
                Убрать
              </button>
            </li>
          ))}
          {added.map((f) => (
            <li key={f.id}>
              <span>📎 {f.name} <span className={styles.hint}>· новый</span></span>
              <button
                type="button"
                className={styles.remove}
                onClick={() => onChange({ ...draft, added: { ...draft.added, [number]: added.filter((x) => x.id !== f.id) } })}
              >
                Убрать
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className={styles.fileButton}>
        📎 Прикрепить файлы
        <input type="file" multiple accept={ACCEPT} className={styles.hiddenInput} onChange={handlePick} />
      </label>
      {error && <p className={styles.error}>{error}</p>}
    </div>
  )
}

export default NumberedTasksEditor
