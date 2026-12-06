import { Route, Routes } from 'react-router-dom'
import PublicLayout from '../components/layout/PublicLayout'
import About from '../pages/About/About'
import AdminSchedule from '../pages/AdminSchedule/AdminSchedule'
import AdminLeads from '../pages/AdminLeads/AdminLeads'
import Contents from '../pages/Contents/Contents'
import Home from '../pages/Home/Home'
import HowItWorks from '../pages/HowItWorks/HowItWorks'
import Method from '../pages/Method/Method'
import MyLessons from '../pages/MyLessons/MyLessons'
import NotFound from '../pages/NotFound/NotFound'
import Schedule from '../pages/Schedule/Schedule'
import Login from '../pages/Auth/Login'
import Register from '../pages/Auth/Register'
import ForgotPassword from '../pages/Auth/ForgotPassword'
import ResetPassword from '../pages/Auth/ResetPassword'
import StudentArea from '../pages/StudentArea/StudentArea'
import { StudentAccountPage, StudentFinancePage, StudentOverview, StudentPlan } from '../pages/StudentArea/StudentSections'
import { studentPaths } from '../utils/studentPaths'
import Plans from '../pages/Plans/Plans'
import AdminPlans from '../pages/Plans/AdminPlans'
import AdminBilling from '../pages/Billing/AdminBilling'
import RequireAdmin from './RequireAdmin'
import Unsubscribe from '../pages/Auth/Unsubscribe'

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route element={<Home />} index />
        <Route element={<Method />} path="metodo" />
        <Route element={<HowItWorks />} path="como-funciona" />
        <Route element={<Contents />} path="conteudos" />
        <Route element={<About />} path="sobre" />
        <Route element={<Plans />} path="planos" />
        <Route element={<Login />} path="login" />
        <Route element={<Register />} path="cadastro" />
        <Route element={<ForgotPassword />} path="forgot-password" />
        <Route element={<ResetPassword />} path="reset-password" />
        <Route element={<Unsubscribe />} path="descadastro" />
      </Route>
      <Route element={<StudentArea />}>
        <Route element={<Schedule />} path="/agendar" />
        <Route element={<StudentOverview />} path={studentPaths.overview} />
        <Route element={<MyLessons key="upcoming" />} path={studentPaths.lessons} />
        <Route element={<MyLessons history key="history" />} path={studentPaths.history} />
        <Route element={<StudentFinancePage />} path={studentPaths.finance} />
        <Route element={<StudentPlan />} path={studentPaths.plan} />
        <Route element={<StudentAccountPage section="profile" />} path={studentPaths.profile} />
        <Route element={<StudentAccountPage section="security" />} path={studentPaths.security} />
      </Route>
      <Route element={<Login administrative />} path="admin/login" />
      <Route element={<RequireAdmin />}>
        <Route element={<AdminSchedule />} path="admin/agenda" />
        <Route element={<AdminLeads />} path="admin/leads" />
        <Route element={<AdminPlans />} path="admin/planos" />
        <Route element={<AdminBilling />} path="admin/financeiro" />
      </Route>
      <Route element={<NotFound />} path="404" />
      <Route element={<NotFound />} path="*" />
    </Routes>
  )
}
