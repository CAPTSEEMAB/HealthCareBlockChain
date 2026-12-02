import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Layout from './components/Layout.jsx';

import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import PatientDashboard from './pages/PatientDashboard.jsx';
import MyRecords from './pages/MyRecords.jsx';
import PatientUploadRecord from './pages/PatientUploadRecord.jsx';
import AuditHistory from './pages/AuditHistory.jsx';
import DoctorDashboard from './pages/DoctorDashboard.jsx';
import AccessRequest from './pages/AccessRequest.jsx';
import ApprovedRecords from './pages/ApprovedRecords.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import AdminUploadRecord from './pages/AdminUploadRecord.jsx';
import AdminCreateUser from './pages/AdminCreateUser.jsx';
import AdminAccessRequests from './pages/AdminAccessRequests.jsx';
import PolicyManagement from './pages/PolicyManagement.jsx';
import IntegrityVerification from './pages/IntegrityVerification.jsx';
import AuditLogsAdmin from './pages/AuditLogsAdmin.jsx';

function HomeRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'doctor') return <Navigate to="/doctor" replace />;
  if (user.role === 'admin' || user.role === 'auditor') return <Navigate to="/admin" replace />;
  return <Navigate to="/patient" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      <Route path="/patient" element={<ProtectedRoute roles={['patient']}><Layout><PatientDashboard /></Layout></ProtectedRoute>} />
      <Route path="/patient/records" element={<ProtectedRoute roles={['patient']}><Layout><MyRecords /></Layout></ProtectedRoute>} />
      <Route path="/patient/upload" element={<ProtectedRoute roles={['patient']}><Layout><PatientUploadRecord /></Layout></ProtectedRoute>} />
      <Route path="/patient/audit" element={<ProtectedRoute roles={['patient']}><Layout><AuditHistory /></Layout></ProtectedRoute>} />

      <Route path="/doctor" element={<ProtectedRoute roles={['doctor']}><Layout><DoctorDashboard /></Layout></ProtectedRoute>} />
      <Route path="/doctor/request" element={<ProtectedRoute roles={['doctor']}><Layout><AccessRequest /></Layout></ProtectedRoute>} />
      <Route path="/doctor/records" element={<ProtectedRoute roles={['doctor']}><Layout><ApprovedRecords /></Layout></ProtectedRoute>} />

      <Route path="/admin" element={<ProtectedRoute roles={['admin', 'auditor']}><Layout><AdminDashboard /></Layout></ProtectedRoute>} />
      <Route path="/admin/users/new" element={<ProtectedRoute roles={['admin']}><Layout><AdminCreateUser /></Layout></ProtectedRoute>} />
      <Route path="/admin/upload" element={<ProtectedRoute roles={['admin']}><Layout><AdminUploadRecord /></Layout></ProtectedRoute>} />
      <Route path="/admin/requests" element={<ProtectedRoute roles={['admin']}><Layout><AdminAccessRequests /></Layout></ProtectedRoute>} />
      <Route path="/admin/policies" element={<ProtectedRoute roles={['admin']}><Layout><PolicyManagement /></Layout></ProtectedRoute>} />
      <Route path="/admin/integrity" element={<ProtectedRoute roles={['admin', 'auditor']}><Layout><IntegrityVerification /></Layout></ProtectedRoute>} />
      <Route path="/admin/audit" element={<ProtectedRoute roles={['admin', 'auditor']}><Layout><AuditLogsAdmin /></Layout></ProtectedRoute>} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
