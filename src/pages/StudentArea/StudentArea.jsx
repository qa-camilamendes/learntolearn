import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Book, Clock, HomeIcon, Lock, LogIn, LogOut, Menu, Notebook, UserIcon, Wallet } from '../../assets/icons/Icons'
import logo from '../../assets/images/logo-learn-to-learn.png'
import PublicLayout from '../../components/layout/PublicLayout'
import AdminHeader from '../../components/layout/AdminHeader'
import { useStudentFinance } from '../../components/shared/StudentFinance'
import Button from '../../components/ui/Button'
import StatePanel from '../../components/ui/StatePanel'
import { useAuth } from '../../context/AuthContext'
import { getMyBookings } from '../../services/bookingService'
import { getOwnPlan } from '../../services/planService'
import { studentPaths as paths } from '../../utils/studentPaths'
import Account from '../Account/Account'
import './StudentArea.css'

const sections = [
  ['overview', 'Visão geral', HomeIcon],
  ['lessons', 'Minhas aulas', Clock],
  ['history', 'Histórico de aulas', Notebook],
  ['finance', 'Financeiro', Wallet],
  ['plan', 'Meu plano', Book],
  ['profile', 'Meu perfil', UserIcon],
  ['security', 'Segurança', Lock],
]

function useStudentData(getData) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const latestRequest = useRef(0)
  const load = useCallback(async () => {
    const request = ++latestRequest.current
    setState((current) => ({ ...current, status: 'loading', error: null }))
    try {
      const data = await getData()
      if (request === latestRequest.current) setState({ status: 'ready', data, error: null })
    } catch (error) {
      if (request === latestRequest.current) setState({ status: 'error', data: null, error })
    }
  }, [getData])
  useEffect(() => {
    void load()
    return () => { latestRequest.current += 1 }
  }, [load])
  return { ...state, load }
}

function StudentShell({ firstName }) {
  const { signOut } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const main = useRef(null)
  const previousPath = useRef(pathname)
  const menuButton = useRef(null)
  const [openMenuPath, setOpenMenuPath] = useState(null)
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState(false)
  const lessons = useStudentData(getMyBookings)
  const plan = useStudentData(getOwnPlan)
  const finance = useStudentFinance()
  const scheduling = pathname.replace(/\/$/, '') === '/agendar'
  const activeSection = sections.find(([key]) => paths[key] === pathname.replace(/\/$/, '')) ?? sections[0]
  const menuOpen = openMenuPath === pathname

  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    setOpenMenuPath(null)
    window.scrollTo({ top: 0, behavior: 'instant' })
    main.current.querySelector('h1')?.focus({ preventScroll: true })
  }, [pathname])

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError(false)
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch {
      setSignOutError(true)
      setSigningOut(false)
    }
  }

  return (
    <div className="student-area">
      <a className="student-skip" href="#student-content" onClick={(event) => {
        event.preventDefault()
        main.current.focus()
      }}>Ir para o conteúdo</a>
      <header className="student-top">
        <div className="student-top__inner">
          <Link className="student-brand" to={paths.overview} aria-label="Learn to Learn — Visão geral do aluno">
            <img src={logo} alt="" width="108" height="44" />
            <span>Área do aluno</span>
          </Link>
          <Link className="student-top__site" to="/">Site principal</Link>
        </div>
      </header>
      <div className="student-frame">
        <aside className="student-sidebar" aria-label="Menu da conta" onKeyDown={(event) => {
          if (event.key === 'Escape' && menuOpen) {
            setOpenMenuPath(null)
            menuButton.current.focus()
          }
        }}>
          <button className="student-menu" type="button" ref={menuButton} aria-controls="student-navigation" aria-expanded={menuOpen}
            onClick={() => setOpenMenuPath(menuOpen ? null : pathname)}>
            <Menu size={19} /><span>{scheduling ? 'Agendar aula' : activeSection[1]}</span><span className="student-menu__label">Menu da conta</span>
          </button>
          <nav aria-label="Área do aluno" id="student-navigation" className="student-nav" data-open={menuOpen}>
            <ul>
              {sections.map(([key, label, Icon]) => (
                <li key={key}>
                  <NavLink end to={paths[key]} onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                    setOpenMenuPath(null)
                    if (menuOpen && key === activeSection[0]) main.current.querySelector('h1')?.focus()
                  }}><Icon size={18} />{label}</NavLink>
                </li>
              ))}
            </ul>
            <button type="button" className="student-signout" disabled={signingOut} onClick={() => void handleSignOut()}>
              <LogOut size={18} />{signingOut ? 'Saindo…' : 'Sair'}
            </button>
            {signOutError && <p className="form-error" role="alert">Não foi possível sair. Tente novamente.</p>}
          </nav>
        </aside>
        <main id="student-content" className="student-main" ref={main} tabIndex={-1}>
          <Outlet context={{ firstName, lessons, plan, finance }} />
        </main>
      </div>
    </div>
  )
}

export default function StudentArea() {
  const { status, user } = useAuth()
  const { pathname } = useLocation()
  if (pathname.replace(/\/$/, '') === '/agendar' && (status !== 'authenticated' || user.role !== 'STUDENT')) return <PublicLayout />
  if (status !== 'authenticated') {
    return <PublicLayout><main className="container student-entry">
      {status === 'loading'
        ? <StatePanel title="Carregando sua conta…" />
        : <StatePanel title="Entre para acessar sua área." icon={LogIn}>
          <Button to={`/login?redirect=${encodeURIComponent(pathname.replace(/\/$/, ''))}`}>Entrar na minha conta</Button>
        </StatePanel>}
    </main></PublicLayout>
  }
  if (user.role === 'ADMIN') {
    if (pathname.replace(/\/$/, '') === paths.overview) return <div className="admin-page"><AdminHeader /><Account /></div>
    return <Navigate replace to="/admin/agenda" />
  }
  return <StudentShell key={user.id} firstName={user.name.trim().split(/\s+/)[0]} />
}
