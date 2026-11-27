import type { CSSProperties } from 'react'
import type { VisualGroup } from '@/domain/types'
import styles from './FoodVisuals.module.css'

const GROUP_CLASS: Record<VisualGroup['kind'], string> = {
  sugar: styles.sugar,
  fat: styles.fat,
  protein: styles.protein,
  additive: styles.additiveCapsule
}

export function AnatomyCup({
  groups,
  onSelectGroup
}: {
  groups: VisualGroup[]
  onSelectGroup: (group: VisualGroup) => void
}) {
  const total = groups.reduce((sum, group) => sum + group.count, 0)
  return (
    <div className={styles.cupScene}>
      <div className={styles.cup}>
        <div className={styles.cupLiquid}>
          <div className={styles.cupParticles}>
            {groups.length === 0 ? (
              <span className={styles.noObjects}>没有可验证成分</span>
            ) : (
              groups.flatMap((group) => {
                const visible = Math.min(group.count, 18)
                return Array.from({ length: visible }, (_, index) => (
                  <button
                    key={`${group.kind}-${group.label}-${index}`}
                    type="button"
                    className={`${styles.particle} ${GROUP_CLASS[group.kind]}`}
                    style={{ '--i': index } as CSSProperties}
                    onClick={() => onSelectGroup(group)}
                    aria-label={`${group.label}${group.count > 1 ? `，共 ${group.count} 个` : ''}，查看换算说明`}
                  />
                ))
              })
            )}
          </div>
        </div>
        <span className={styles.cupRim} aria-hidden="true" />
        <span className={styles.cupHighlight} aria-hidden="true" />
      </div>
      <p className={styles.cupCaption}>
        {total > 0 ? `${total} 个成分物体 · 点击任意物体查看换算` : '没有足够字段生成成分物体'}
      </p>
    </div>
  )
}

export function ReceiptPreview({
  kicker,
  title,
  subtitle,
  rows,
  notes,
  footer,
  timestamp
}: {
  kicker: string
  title: string
  subtitle: string
  rows: Array<[string, string]>
  notes: string[]
  footer: string
  timestamp: string
}) {
  return (
    <article className={styles.receipt} aria-label="进食小票">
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