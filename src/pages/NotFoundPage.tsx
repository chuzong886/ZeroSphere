import { Link } from 'react-router-dom'
import styles from './NotFoundPage.module.css'

export function NotFoundPage() {
  return (
    <section className={styles.wrap}>
      <span className={styles.code}>404</span>
      <h1>这里没有玻璃球</h1>
      <p>地址可能写错了，这一页还没有被生成。</p>
      <Link className={styles.link} to="/">
        回到今天
      </Link>
    </section>
  )
}