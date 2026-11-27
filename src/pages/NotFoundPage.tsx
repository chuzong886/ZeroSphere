import { Link } from 'react-router-dom'
import shared from '@/styles/shared.module.css'
import styles from './NotFoundPage.module.css'

export function NotFoundPage() {
  return (
    <section className={shared.page}>
      <div className={styles.wrap}>
        <span className={styles.code}>404</span>
        <h1>这里没有玻璃球</h1>
        <p>地址可能写错了，也可能这一页还没有被清零球生成。</p>
        <Link className={styles.link} to="/">
          回到今天的玻璃球
        </Link>
      </div>
    </section>
  )
}