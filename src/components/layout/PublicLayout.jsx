import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Footer from './Footer'
import Header from './Header'

export default function PublicLayout({ children }) {
  const { pathname } = useLocation()
  const shell = useRef(null)

  useEffect(() => {
    window.scrollTo({ left: 0, top: 0, behavior: 'instant' })
  }, [pathname])

  return (
    <div className="site-shell" ref={shell}>
      <a className="student-skip" href="#conteudo" onClick={(event) => {
        const main = shell.current.querySelector('main')
        if (!main) return
        event.preventDefault()
        main.tabIndex = -1
        main.focus()
      }}>Ir para o conteúdo</a>
      <Header />
      {children ?? <Outlet />}
      <Footer />
    </div>
  )
}
