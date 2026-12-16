import { BrowserRouter, Routes, Route } from 'react-router-dom';
import ScrollToTop from './components/ScrollToTop';
import Home from './pages/Home';
import PDEUSports from './pages/PDEUSports';
import RegistrationPage from './pages/RegistrationPage';
import TeamPortal from './pages/TeamPortal';
import VerifyEmail from './pages/VerifyEmail';
import AdminDashboard from './pages/AdminDashboard';
import CheckIn from './pages/CheckIn';

function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/pdeu-sports" element={<PDEUSports />} />
        <Route path="/register" element={<RegistrationPage />} />
        <Route path="/team" element={<TeamPortal />} />
        <Route path="/verify/:token" element={<VerifyEmail />} />
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="/checkin" element={<CheckIn />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
