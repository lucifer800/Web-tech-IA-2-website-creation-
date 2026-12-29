import { Routes, Route } from 'react-router-dom';
import ScrollToTop from './components/ScrollToTop';
import ResultPopup from './components/ResultPopup';
import Home from './pages/Home';
import SportPage from './pages/SportPage';
import LiveResults from './pages/LiveResults';
import PDEUSports from './pages/PDEUSports';
import RegistrationPage from './pages/RegistrationPage';
import TeamPortal from './pages/TeamPortal';
import VerifyEmail from './pages/VerifyEmail';
import AdminDashboard from './pages/AdminDashboard';
import CheckIn from './pages/CheckIn';
import SecretaryDashboard from './pages/SecretaryDashboard';

/**
 * The route table, with no router around it.
 *
 * Split out of App so the same tree can be mounted under two different
 * routers: BrowserRouter in the browser (App.jsx) and StaticRouter at build
 * time (entry-server.jsx). Without this split the route list would have to be
 * written twice, and the pre-rendered output could silently drift from what
 * the app actually serves.
 */
function AppRoutes() {
  return (
    <>
      <ScrollToTop />
      {/* Site-wide: a result announced while someone is reading any page is
          the point of the feature, so this sits outside the route table. */}
      <ResultPopup />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/live" element={<LiveResults />} />
        <Route path="/sports/:slug" element={<SportPage />} />
        <Route path="/pdeu-sports" element={<PDEUSports />} />
        <Route path="/register" element={<RegistrationPage />} />
        <Route path="/team" element={<TeamPortal />} />
        <Route path="/verify/:token" element={<VerifyEmail />} />
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="/checkin" element={<CheckIn />} />
        <Route path="/secretary" element={<SecretaryDashboard />} />
      </Routes>
    </>
  );
}

export default AppRoutes;
