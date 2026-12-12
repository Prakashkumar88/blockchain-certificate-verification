import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { WalletProvider } from './contexts/WalletContext';
import { AuthProvider } from './contexts/AuthContext';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';

// Pages
import Home from './pages/Home';
import Verify from './pages/Verify';
import Dashboard from './pages/Dashboard';
import Issue from './pages/Issue';
import BatchIssue from './pages/BatchIssue';
import AiGenerate from './pages/AiGenerate';
import StudentPortal from './pages/StudentPortal';
import DepartmentDesk from './pages/DepartmentDesk';
import Insights from './pages/Insights';

function App() {
  return (
    <WalletProvider>
      <AuthProvider>
        <BrowserRouter>
          <div className="min-h-screen flex flex-col text-slate-900 selection:bg-brand-100 selection:text-brand-900">
            <Navbar />
            <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/verify" element={<Verify />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/issue" element={<Issue />} />
                <Route path="/issue/batch" element={<BatchIssue />} />
                <Route path="/issue/ai" element={<AiGenerate />} />
                <Route path="/student" element={<StudentPortal />} />
                <Route path="/department" element={<DepartmentDesk />} />
                <Route path="/insights" element={<Insights />} />
              </Routes>
            </main>
            <Footer />
          </div>
        </BrowserRouter>
      </AuthProvider>
    </WalletProvider>
  );
}

export default App;
