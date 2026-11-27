import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes
} from 'react'
import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import styles from './ui.module.css'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'amber'

export function Button({
  variant = 'primary',
  className = '',
  loading = false,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  loading?: boolean
}) {
  return (
    <button
      className={`${styles.button} ${styles[variant]} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? <span className={styles.spinner} aria-hidden="true" /> : null}
      {children}
    </button>
  )
}

export function Field({
  label,
  hint,
  error,
  suffix,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string
  hint?: string
  error?: string
  suffix?: string
}) {
  const id = useId()
  return (
    <label className={`${styles.field} ${className}`} htmlFor={props.id ?? id}>
      <span className={styles.fieldLabel}>{label}</span>
      <span className={styles.inputWrap}>
        <input
          id={props.id ?? id}
          className={`${styles.input} ${error ? styles.inputError : ''}`}
          aria-invalid={Boolean(error)}
          aria-describedby={hint || error ? `${id}-help` : undefined}
          {...props}
        />
        {suffix ? <span className={styles.suffix}>{suffix}</span> : null}
      </span>
      {error ? (
        <span id={`${id}-help`} className={styles.error} role="alert">
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-help`} className={styles.hint}>
          {hint}
        </span>
      ) : null}
    </label>
  )
}

export function SelectField({
  label,
  hint,
  error,
  children,
  value,
  onChange,
  id
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
  value: string
  onChange: (value: string) => void
  id?: string
}) {
  const generated = useId()
  const fieldId = id ?? generated
  return (
    <label className={styles.field} htmlFor={fieldId}>
      <span className={styles.fieldLabel}>{label}</span>
      <span className={styles.inputWrap}>
        <select
          id={fieldId}
          className={`${styles.input} ${styles.select} ${error ? styles.inputError : ''}`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={hint || error ? `${fieldId}-help` : undefined}
        >
          {children}
        </select>
      </span>
      {error ? (
        <span id={`${fieldId}-help`} className={styles.error} role="alert">
          {error}
        </span>
      ) : hint ? (
        <span id={`${fieldId}-help`} className={styles.hint}>
          {hint}
        </span>
      ) : null}
    </label>
  )
}

export function TextareaField({
  label,
  hint,
  error,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string
  hint?: string
  error?: string
}) {
  const id = useId()
  return (
    <label className={styles.field} htmlFor={props.id ?? id}>
      <span className={styles.fieldLabel}>{label}</span>
      <textarea
        id={props.id ?? id}
        className={`${styles.input} ${styles.textarea} ${error ? styles.inputError : ''}`}
        aria-invalid={Boolean(error)}
        aria-describedby={hint || error ? `${id}-help` : undefined}
        {...props}
      />
      {error ? (
        <span id={`${id}-help`} className={styles.error} role="alert">
          {error}
        </span>
      ) : hint ? (
        <span id={`${id}-help`} className={styles.hint}>
          {hint}
        </span>
      ) : null}
    </label>
  )
}

export function StatusPill({
  tone = 'neutral',
  children
}: {
  tone?: 'neutral' | 'mint' | 'amber' | 'danger'
  children: ReactNode
}) {
  return <span className={`${styles.statusPill} ${styles[`status-${tone}`]}`}>{children}</span>
}

export function Sheet({
  open,
  title,
  description,
  onClose,
  children,
  footer
}: {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  const titleId = useId()
  const descriptionId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)

  if (open !== wasOpenRef.current) {
    if (open) previousFocusRef.current = document.activeElement as HTMLElement | null
    wasOpenRef.current = open
  }

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    const previous = previousFocusRef.current
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    return () => {
      document.body.style.overflow = originalOverflow
      previous?.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !panelRef.current) return
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (!open) return null
  return createPortal(
    <div className={styles.overlay} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={panelRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
      >
        <header className={styles.sheetHeader}>
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          <button ref={closeRef} className={styles.close} type="button" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>
        <div className={styles.sheetBody}>{children}</div>
        {footer ? <footer className={styles.sheetFooter}>{footer}</footer> : null}
      </div>
    </div>,
    document.body
  )
}

export function EmptyState({
  title,
  children,
  action
}: {
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className={styles.emptyState}>
      <span className={styles.emptyOrb} aria-hidden="true" />
      <div>
        <h3>{title}</h3>
        {children ? <p>{children}</p> : null}
      </div>
      {action}
    </div>
  )
}