import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import './AdminHeader.css'

const links = [
  ['Agenda', '/admin/agenda'],
  ['Funil', '/admin/leads'],
  ['Planos', '/admin/planos'],
  ['Financeiro', '/admin/financeiro'],
  ['Minha conta', '/minha-conta'],
]

export default function AdminHeader() {
  const { user, signOut } = useAuth()
  return <header className="admin-header">
    <div className="admin-header__inner">
      <Link className="admin-brand" to="/">Learn to Learn</Link>
      <nav aria-label="Administração" className="admin-nav">
        {links.map(([label, path]) => <NavLink end to={path} key={path}>{label}</NavLink>)}
      </nav>
      <div className="admin-header__account">
        <span>{user.name}</span>
        <button onClick={() => void signOut()} type="button">Sair</button>
      </div>
    </div>
  </header>
}
