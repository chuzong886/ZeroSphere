import type { SlipData } from '@/lib/slipImage'
import styles from './Receipt.module.css'

export function ReceiptPreview({ kicker, title, subtitle, rows, notes, footer, timestamp }: SlipData) {
  return (
    <article className={styles.receipt} aria-label="小票">
      <div className={styles.receiptHeader}>
        <span>{kicker}</span>
        <strong>{title}</strong>
        <small>{subtitle}</small>
      </div>
      <div className={styles.dashed} />
      <dl className={styles.receiptRows}>
        {rows.map(([label, value]) => (
          <div key={`${label}-${value}`}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.dashed} />
      <div className={styles.receiptNotes}>
        {notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
      <footer>
        <span>{footer}</span>
        <time>{timestamp.slice(0, 19).replace('T', ' ')}</time>
      </footer>
      <span className={styles.receiptTear} aria-hidden="true" />
    </article>
  )
}