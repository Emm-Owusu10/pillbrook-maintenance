import { useState } from "react";
import { Link, Route, Routes, useNavigate } from "react-router";

import { useAuth } from "./auth.jsx";
import BrandMark from "./BrandMark.jsx";
import { NAV_ITEMS, visibleNavItems } from "./navigation.js";
import NotificationBell from "./NotificationBell.jsx";
import AccessCode from "./pages/AccessCode.jsx";
import Account from "./pages/Account.jsx";
import ChangePassword from "./pages/ChangePassword.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import Home from "./pages/Home.jsx";
import Login from "./pages/Login.jsx";
import MyRequests from "./pages/MyRequests.jsx";
import NotFound from "./pages/NotFound.jsx";
import Notifications from "./pages/Notifications.jsx";
import Register from "./pages/Register.jsx";
import ReportFault from "./pages/ReportFault.jsx";
import RequestDetail from "./pages/RequestDetail.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import Status from "./pages/Status.jsx";
import Users from "./pages/Users.jsx";
import VerifyEmail from "./pages/VerifyEmail.jsx";
import PageLayout from "./PageLayout.jsx";
import RequireAuth from "./RequireAuth.jsx";
import RequirePermission from "./RequirePermission.jsx";
import { roleLabel } from "./roles.js";

// `restricted` is for someone who must choose a new password first: only their name and Sign out are shown.
function Header({ restricted = false }) {
  const auth = useAuth();
  const { status, user, signOut } = auth;
  const navigate = useNavigate();
  const [signOutError, setSignOutError] = useState("");

  async function handleSignOut() {
    setSignOutError("");
    try {
      await signOut();
    } catch {
      setSignOutError("Could not sign out. Check your connection and try again.");
      return;
    }
    navigate("/", { replace: true });
  }

  return (
    <header className="site-header">
      <p className="site-title">
        <BrandMark />
        Pill Brook Facility Maintenance
      </p>
      {!restricted && (
        <nav aria-label="Main">
          <Link to="/">Home</Link>
          <Link to="/status">System status</Link>
          {visibleNavItems(NAV_ITEMS, auth).map((item) => (
            <Link key={item.to} to={item.to}>
              {item.label}
            </Link>
          ))}
          {status === "signedOut" && <Link to="/login">Sign in</Link>}
        </nav>
      )}
      {status === "signedIn" && (
        <div className="user-bar">
          <span>
            {user.name} ({roleLabel(user.role)})
          </span>
          <button type="button" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      )}
      {!restricted && auth.can("view_own_notifications") && <NotificationBell />}
      {signOutError && (
        <p className="error" role="alert">
          {signOutError}
        </p>
      )}
    </header>
  );
}

export default function App() {
  const { status, mustChangePassword } = useAuth();

  // A person on a temporary password sees nothing but the page where they choose their own.
  if (status === "signedIn" && mustChangePassword) {
    return (
      <>
        <Header restricted />
        <main className="page">
          <ChangePassword forced />
        </main>
      </>
    );
  }

  return (
    <>
      <Header />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route element={<PageLayout />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/status" element={<Status />} />
          <Route element={<RequireAuth />}>
            <Route path="/account" element={<Account />} />
            <Route path="/change-password" element={<ChangePassword />} />
                        <Route
              path="/my-requests"
              element={
                <RequirePermission permission="view_own_requests">
                  <MyRequests />
                </RequirePermission>
              }
            />
                        <Route
              path="/notifications"
              element={
                <RequirePermission permission="view_own_notifications">
                  <Notifications />
                </RequirePermission>
              }
            />
                        <Route
              path="/requests/new"
              element={
                <RequirePermission permission="submit_request">
                  <ReportFault />
                </RequirePermission>
              }
            />
            <Route
              path="/requests/:requestId"
              element={
                <RequirePermission permission="view_own_requests">
                  <RequestDetail />
                </RequirePermission>
              }
            />
            <Route
              path="/farm/access-code"
              element={
                <RequirePermission permission="view_access_code">
                  <AccessCode />
                </RequirePermission>
              }
            />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route element={<PageLayout wide />}>
          <Route element={<RequireAuth />}>
                      <Route
              path="/dashboard"
              element={
                <RequirePermission permission="view_all_requests">
                  <Dashboard />
                </RequirePermission>
              }
            />          
            <Route
              path="/admin/users"
              element={
                <RequirePermission permission="manage_users">
                  <Users />
                </RequirePermission>
              }
              
            />
          </Route>
        </Route>
      </Routes>
    </>
  );
}