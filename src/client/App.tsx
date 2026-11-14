import { lazy, Suspense } from "react";
import { Navigate, Routes, Route } from "react-router-dom";
import { Spinner } from "./components/ui.js";
import { AppLayout } from "./layouts/AppLayout.js";
import { useApplyTheme } from "./state/theme.js";

// Route-level code splitting: each page loads on demand.
const named = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));

const Landing = named(() => import("./pages/Landing.js"), "Landing");
const Login = named(() => import("./pages/auth/Login.js"), "Login");
const ForgotPassword = named(() => import("./pages/auth/Recovery.js"), "ForgotPassword");
const ResetPassword = named(() => import("./pages/auth/Recovery.js"), "ResetPassword");
const VerifyEmail = named(() => import("./pages/auth/Recovery.js"), "VerifyEmail");
const Register = named(() => import("./pages/auth/Register.js"), "Register");
const Onboarding = named(() => import("./pages/auth/Onboarding.js"), "Onboarding");
const Dashboard = named(() => import("./pages/Dashboard.js"), "Dashboard");
const ProjectList = named(() => import("./pages/ProjectList.js"), "ProjectList");
const NewProject = named(() => import("./pages/NewProject.js"), "NewProject");
const ProjectWorkspace = named(() => import("./features/workspace/ProjectWorkspace.js"), "ProjectWorkspace");
const Discover = named(() => import("./pages/Discover.js"), "Discover");
const Publication = named(() => import("./pages/Publication.js"), "Publication");
const ComponentsPage = named(() => import("./pages/Components.js"), "ComponentsPage");
const Community = named(() => import("./pages/Community.js"), "Community");
const Moderation = named(() => import("./pages/Moderation.js"), "Moderation");
const PublicLayout = named(() => import("./layouts/PublicLayout.js"), "PublicLayout");
const Classes = named(() => import("./pages/Classes.js"), "Classes");
const Settings = named(() => import("./pages/Settings.js"), "Settings");

export default function App() {
  useApplyTheme();
  return (
    <Suspense fallback={<div className="flex h-full items-center justify-center bg-bg-main"><Spinner /></div>}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/onboarding" element={<Onboarding />} />
        {/* The community catalogue is readable without an account. */}
        <Route element={<PublicLayout />}>
          <Route path="/discover" element={<Discover />} />
          <Route path="/discover/:slug" element={<Publication />} />
        </Route>

        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="projects" element={<ProjectList />} />
          <Route path="projects/new" element={<NewProject />} />
          <Route path="projects/:projectId" element={<ProjectWorkspace />} />
          <Route path="discover" element={<Discover />} />
          <Route path="discover/:slug" element={<Publication />} />
          {/* The library of published projects is Discover. */}
          <Route path="library" element={<Navigate to="/app/discover" replace />} />
          <Route path="components" element={<ComponentsPage />} />
          <Route path="community" element={<Community />} />
          <Route path="classes" element={<Classes />} />
          <Route path="classes/:classId" element={<Classes />} />
          <Route path="moderation" element={<Moderation />} />
          <Route path="settings" element={<Settings />} />
          <Route path="settings/:tab" element={<Settings />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
