import React, { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { SignedIn, SignedOut, RedirectToSignIn, useUser, useAuth } from '@clerk/clerk-react';
const LandingPage = lazy(() => import('./pages/LandingPage.jsx'));
const PublicCalculator = lazy(() => import('./pages/PublicCalculator.jsx'));
import Layout from './components/Layout.jsx';
import LibraryGate from './components/LibraryGate.jsx';

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Members = lazy(() => import('./pages/Members.jsx'));
const MemberDetail = lazy(() => import('./pages/MemberDetail.jsx'));
const Pipeline = lazy(() => import('./pages/Pipeline.jsx'));
const Analytics = lazy(() => import('./pages/Analytics.jsx'));
const Agents = lazy(() => import('./pages/Agents.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const AdminStudents = lazy(() => import('./pages/AdminStudents.jsx'));
const PricingCalculator = lazy(() => import('./pages/PricingCalculator.jsx'));
const Roadmap = lazy(() => import('./pages/Roadmap.jsx'));
const ContentLibrary = lazy(() => import('./pages/ContentLibrary.jsx'));
const Clients = lazy(() => import('./pages/Clients.jsx'));
const Transcriptions = lazy(() => import('./pages/Transcriptions.jsx'));
const ZoomRecordings = lazy(() => import('./pages/ZoomRecordings.jsx'));
const TaskManager = lazy(() => import('./pages/TaskManager.jsx'));
const QuarterlyScorecard = lazy(() => import('./pages/QuarterlyScorecard.jsx'));
const ExpertiseEngineAudit = lazy(() => import('./pages/ExpertiseEngineAudit.jsx'));
const AdminMembersGrid = lazy(() => import('./pages/AdminMembersGrid.jsx'));
const AdminMemberDetail = lazy(() => import('./pages/AdminMemberDetail.jsx'));
const AdminEvents = lazy(() => import('./pages/AdminEvents.jsx'));
const AdminCheckins = lazy(() => import('./pages/AdminCheckins.jsx'));
const AdminSalesPipeline = lazy(() => import('./pages/AdminSalesPipeline.jsx'));
const AdminTrafficLights = lazy(() => import('./pages/AdminTrafficLights.jsx'));
const AdminNews = lazy(() => import('./pages/AdminNews.jsx'));
const AdminNaveAI = lazy(() => import('./pages/AdminNaveAI.jsx'));
const NaveAI = lazy(() => import('./pages/NaveAI.jsx'));
const AgentSkills = lazy(() => import('./pages/AgentSkills.jsx'));
const AgentSkillDetail = lazy(() => import('./pages/AgentSkillDetail.jsx'));
const TrainingModule = lazy(() => import('./pages/TrainingModule.jsx'));
const TrainingLesson = lazy(() => import('./pages/TrainingLesson.jsx'));
const POSIQuestionnaire = lazy(() => import('./pages/POSIQuestionnaire.jsx'));
const POSIAdminEditor = lazy(() => import('./pages/POSIAdminEditor.jsx'));

class RouteErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (this.state.error) {
      return (
        <div className="flex flex-col items-center justify-center h-full gap-3 text-white/60">
          <p className="text-sm">משהו השתבש. נסה לרענן את הדף.</p>
          <button onClick={() => this.setState({ error: null })} className="text-xs underline">נסה שוב</button>
        </div>
      );
    }
    return this.props.children;
  }
}

const ADMIN_ID = import.meta.env.VITE_ADMIN_USER_ID;

// Route-level guard — redirects non-admins away from /admin/* paths.
// AdminStudents also has its own inner check; this is defence-in-depth.
function AdminRoute({ children }) {
  const { user, isLoaded } = useUser();
  if (!isLoaded) return null;                          // still loading
  if (user?.id !== ADMIN_ID) return <Navigate to="/" replace />;
  return children;
}

function PosiInitializer() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();
  useEffect(() => {
    if (!isLoaded || !user?.id || user.id === ADMIN_ID) return;
    getToken().then(token => {
      fetch('/api/posi/init', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }).catch(() => {});
  }, [isLoaded, user?.id]);
  return null;
}

const PUBLIC_PATHS = ['/landing', '/profit-calculator'];

export default function App() {
  const { pathname } = useLocation();
  const isPublic = PUBLIC_PATHS.includes(pathname.replace(/\/$/, ''));
  return (
    <>
      <Suspense fallback={null}>
        <Routes>
          <Route path="landing" element={<LandingPage />} />
          <Route path="profit-calculator" element={<PublicCalculator />} />
          <Route path="*" element={null} />
        </Routes>
      </Suspense>
      <SignedIn>
        <PosiInitializer />
        <RouteErrorBoundary>
          <Suspense fallback={<div className="flex items-center justify-center h-full text-white/50 text-sm">טוען...</div>}>
        <Routes>
          <Route element={<Layout />}>
            {/* ── Student routes ─────────────────────────────── */}
            <Route index element={<Dashboard />} />
            <Route path="analytics"       element={<Analytics />} />
            <Route path="pipeline"        element={<Pipeline />} />
            <Route path="clients"         element={<Clients />} />
            <Route path="recordings"      element={<ZoomRecordings />} />
            <Route path="roadmap"         element={<Roadmap />} />
            <Route path="content-library" element={<LibraryGate><ContentLibrary /></LibraryGate>} />
            <Route path="training/:moduleKey" element={<LibraryGate><TrainingModule /></LibraryGate>} />
            <Route path="training/:moduleKey/posi" element={<LibraryGate><POSIQuestionnaire /></LibraryGate>} />
            <Route path="training/:moduleKey/posi-editor" element={<LibraryGate><POSIAdminEditor /></LibraryGate>} />
            <Route path="training/:moduleKey/:lessonId" element={<LibraryGate><TrainingLesson /></LibraryGate>} />
            <Route path="agents"          element={<Agents />} />
            <Route path="nave-ai"         element={<NaveAI />} />
            <Route path="calculator"      element={<PricingCalculator />} />
            <Route path="transcriptions"  element={<Transcriptions />} />
            <Route path="tasks"           element={<TaskManager />} />
            <Route path="self-audit/quarterly"        element={<QuarterlyScorecard />} />
            <Route path="self-audit/expertise-engine" element={<ExpertiseEngineAudit />} />
            <Route path="members"         element={<Members />} />
            <Route path="members/:id"     element={<MemberDetail />} />
            <Route path="settings"        element={<Settings />} />
            <Route path="skills"          element={<AgentSkills />} />
            <Route path="skills/:id"      element={<AgentSkillDetail />} />

            {/* ── Admin-only routes ──────────────────────────── */}
            <Route
              path="admin/members"
              element={
                <AdminRoute>
                  <AdminMembersGrid />
                </AdminRoute>
              }
            />
            <Route
              path="admin/members/:userId"
              element={
                <AdminRoute>
                  <AdminMemberDetail />
                </AdminRoute>
              }
            />
            <Route
              path="admin/students/*"
              element={
                <AdminRoute>
                  <AdminStudents />
                </AdminRoute>
              }
            />
            <Route
              path="admin/events"
              element={
                <AdminRoute>
                  <AdminEvents />
                </AdminRoute>
              }
            />
            <Route
              path="admin/checkins"
              element={
                <AdminRoute>
                  <AdminCheckins />
                </AdminRoute>
              }
            />
            <Route
              path="admin/sales-pipeline"
              element={
                <AdminRoute>
                  <AdminSalesPipeline />
                </AdminRoute>
              }
            />
            <Route
              path="admin/traffic-lights"
              element={
                <AdminRoute>
                  <AdminTrafficLights />
                </AdminRoute>
              }
            />
            <Route
              path="admin/news"
              element={
                <AdminRoute>
                  <AdminNews />
                </AdminRoute>
              }
            />
            <Route
              path="admin/nave-ai"
              element={
                <AdminRoute>
                  <AdminNaveAI />
                </AdminRoute>
              }
            />
          </Route>
        </Routes>
          </Suspense>
        </RouteErrorBoundary>
      </SignedIn>
      {!isPublic && (
        <SignedOut>
          <RedirectToSignIn />
        </SignedOut>
      )}
    </>
  );
}
