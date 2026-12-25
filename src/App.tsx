/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SettingsProvider } from './contexts/SettingsContext';
import AppErrorBoundary from './components/common/AppErrorBoundary';
import Login from './pages/Login';

import SolicitudCarnet from './pages/SolicitudCarnet';
import VerificarCodigo from './pages/VerificarCodigo';
const SolicitudCarnetLote = React.lazy(() => import('./pages/SolicitudCarnetLote'));

const Dashboard = React.lazy(() => import('./pages/Dashboard'));
const Socorristas = React.lazy(() => import('./pages/Socorristas'));
const SocorristaProfile = React.lazy(() => import('./pages/SocorristaProfile'));
const MiPerfilSocorrista = React.lazy(() => import('./pages/MiPerfilSocorrista'));
const NewSocorrista = React.lazy(() => import('./pages/NewSocorrista'));
const GenerarCarnet = React.lazy(() => import('./pages/GenerarCarnet'));
const Cursos = React.lazy(() => import('./pages/Cursos'));
const CursoDetails = React.lazy(() => import('./pages/CursoDetails'));
const Seccionales = React.lazy(() => import('./pages/Seccionales'));
const Directorio = React.lazy(() => import('./pages/Directorio'));
const VerificacionCarnet = React.lazy(() => import('./pages/VerificacionCarnet'));
const Configuracion = React.lazy(() => import('./pages/Configuracion'));
const ActivityLogs = React.lazy(() => import('./pages/ActivityLogs'));
const Accesos = React.lazy(() => import('./pages/Accesos'));
const Vehiculos = React.lazy(() => import('./pages/Vehiculos'));
const Solicitudes = React.lazy(() => import('./pages/Solicitudes'));
const SolicitudesCompra = React.lazy(() => import('./pages/SolicitudesCompra'));
const SolicitudesCombustible = React.lazy(() => import('./pages/SolicitudesCombustible'));
const ForcePasswordReset = React.lazy(() => import('./pages/ForcePasswordReset'));
const Registro = React.lazy(() => import('./pages/Registro'));
const Archivos = React.lazy(() => import('./pages/Archivos'));
const Anuncios = React.lazy(() => import('./pages/Anuncios'));
const Noticias = React.lazy(() => import('./pages/Noticias'));
const NoticiaLanding = React.lazy(() => import('./pages/NoticiaLanding'));
const Formularios = React.lazy(() => import('./pages/Formularios'));
const Meritos = React.lazy(() => import('./pages/Meritos'));
const PublicFormulario = React.lazy(() => import('./pages/PublicFormulario'));
const PublicSolicitudPdf = React.lazy(() => import('./pages/PublicSolicitudPdf'));
const Soporte = React.lazy(() => import('./pages/Soporte'));
const ManualUsuario = React.lazy(() => import('./pages/ManualUsuario'));
const EstadisticasEmergencias = React.lazy(() => import('./pages/EstadisticasEmergencias'));

const ProtectedRoute = ({ children, requiredPermission, anyPermission }: { children: React.ReactNode, requiredPermission?: string, anyPermission?: string[] }) => {
  const { user, permissions, requiresPasswordReset, isSocorristaInactivo, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <div className="flex items-center justify-center h-screen"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div></div>;
  }

  if (!user) {
    return <Navigate to="/login" />;
  }

  if (requiresPasswordReset) {
    return <ForcePasswordReset />;
  }

  // Elemento con cuenta pero en estado Inactivo: bloquear navegación y dirigir directo a su perfil
  if (isSocorristaInactivo && location.pathname !== '/mi-perfil') {
    return <Navigate to="/mi-perfil" replace />;
  }

  if (requiredPermission && !permissions[requiredPermission]) {
    return <Navigate to="/" />; // Redirect to dashboard if not authorized
  }

  if (anyPermission && !anyPermission.some(p => permissions[p])) {
    return <Navigate to="/" />;
  }

  return <>{children}</>;
};

const HomeIndexRoute = () => {
  const { permissions, socorristaId, tipoCuenta, role, isSocorristaInactivo, loading } = useAuth();
  if (loading) {
    return <div className="flex items-center justify-center h-screen"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div></div>;
  }
  if (isSocorristaInactivo) {
    return <Navigate to="/mi-perfil" replace />;
  }
  const isSocorristaOnly = (tipoCuenta === 'socorrista' || role === 'socorrista') && Boolean(socorristaId) && !permissions.view_dashboard;
  if (isSocorristaOnly) {
    return <Navigate to="/mi-perfil" replace />;
  }
  return <Dashboard />;
};

const getRouterBasename = () => {
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname;
    if (pathname.startsWith('/miembros')) {
      return '/miembros';
    }
  }
  return '';
};

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = React.useState(false);

  React.useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  return (
    <AppErrorBoundary>
      <SettingsProvider>
        <AuthProvider>
          {mapsQuotaExceeded && (
            <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
              <span>
                Google Maps Platform quota reached. If you are the app owner, visit{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold text-amber-950 hover:text-amber-800"
                >
                  maps developer site
                </a>{' '}
                for instructions to update your account.
              </span>
            </div>
          )}
          <Router basename={getRouterBasename()}>
            <Suspense fallback={<div className="flex items-center justify-center h-screen"><div className="text-xl text-gray-500">Cargando aplicación...</div></div>}>
            <Routes>
              {/* Public Routes */}
              <Route path="/login" element={<Login />} />
              <Route path="/registro" element={<Registro />} />
              <Route path="/register" element={<Registro />} />
              <Route path="/verificar" element={<VerificarCodigo />} />
              <Route path="/verificar/:carnetId" element={<VerificacionCarnet />} />
              <Route path="/v/:carnetId" element={<VerificacionCarnet />} />
              <Route path="/solicitud-carnet" element={<SolicitudCarnet />} />
              <Route path="/solicitud-carnet/lote" element={<ProtectedRoute><SolicitudCarnetLote /></ProtectedRoute>} />
              <Route path="/solicitar-carnet" element={<Navigate to="/solicitud-carnet" replace />} />
              <Route path="/f/:slug" element={<PublicFormulario />} />
              <Route path="/formularios/:slug/responder" element={<PublicFormulario />} />
              <Route path="/v/solicitud/:tipo/:folio" element={<PublicSolicitudPdf />} />
              <Route path="/documento/:tipo/:folio" element={<PublicSolicitudPdf />} />

              {/* Authenticated/App Routes */}
              <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
                <Route index element={<HomeIndexRoute />} />
                <Route path="mi-perfil" element={<MiPerfilSocorrista />} />
                <Route path="socorristas" element={<ProtectedRoute requiredPermission="view_socorristas"><Socorristas /></ProtectedRoute>} />
                <Route path="socorristas/nuevo" element={<ProtectedRoute anyPermission={['add_socorristas', 'edit_socorristas']}><NewSocorrista /></ProtectedRoute>} />
                <Route path="socorristas/:id" element={<SocorristaProfile />} />
                <Route path="vehiculos" element={<ProtectedRoute requiredPermission="view_vehiculos"><Vehiculos /></ProtectedRoute>} />
                <Route path="solicitudes" element={<ProtectedRoute anyPermission={['view_solicitudes_compra', 'view_solicitudes_combustible', 'view_solicitudes_carnet', 'aprobar_cambios_perfil_socorrista', 'view_accesos']}><Solicitudes /></ProtectedRoute>} />
                <Route path="solicitudes-compra" element={<ProtectedRoute requiredPermission="view_solicitudes_compra"><SolicitudesCompra /></ProtectedRoute>} />
                <Route path="solicitudes-combustible" element={<ProtectedRoute requiredPermission="view_solicitudes_combustible"><SolicitudesCombustible /></ProtectedRoute>} />
                <Route path="carnet" element={<ProtectedRoute requiredPermission="view_carnet"><GenerarCarnet /></ProtectedRoute>} />
                <Route path="cursos" element={<ProtectedRoute requiredPermission="view_cursos"><Cursos /></ProtectedRoute>} />
                <Route path="cursos/:id" element={<ProtectedRoute requiredPermission="view_cursos"><CursoDetails /></ProtectedRoute>} />
                <Route path="formularios" element={<ProtectedRoute requiredPermission="view_formularios"><Formularios /></ProtectedRoute>} />
                <Route path="meritos" element={<ProtectedRoute requiredPermission="view_meritos"><Meritos /></ProtectedRoute>} />
                <Route path="seccionales" element={<ProtectedRoute requiredPermission="view_seccionales"><Seccionales /></ProtectedRoute>} />
                <Route path="directorio" element={<ProtectedRoute requiredPermission="view_directorio"><Directorio /></ProtectedRoute>} />
                <Route path="configuracion" element={<ProtectedRoute anyPermission={['view_config', 'personalizar_colores', 'edit_dashboard_builder']}><Configuracion /></ProtectedRoute>} />
                <Route path="actividad" element={<ProtectedRoute requiredPermission="view_activity"><ActivityLogs /></ProtectedRoute>} />
                <Route path="archivos" element={<ProtectedRoute requiredPermission="view_archivos"><Archivos /></ProtectedRoute>} />
                <Route path="anuncios" element={<ProtectedRoute requiredPermission="view_anuncios"><Anuncios /></ProtectedRoute>} />
                <Route path="noticias" element={<ProtectedRoute anyPermission={['view_noticias_ajustes', 'edit_noticias_banner']}><Noticias /></ProtectedRoute>} />
                <Route path="noticias/ver/:id" element={<NoticiaLanding />} />
                <Route path="soporte" element={<ProtectedRoute requiredPermission="view_soporte"><Soporte /></ProtectedRoute>} />
                <Route path="manual" element={<ProtectedRoute><ManualUsuario /></ProtectedRoute>} />
                <Route path="estadisticas-emergencias" element={<ProtectedRoute requiredPermission="view_estadisticas_emergencias"><EstadisticasEmergencias /></ProtectedRoute>} />
                <Route path="accesos" element={<ProtectedRoute requiredPermission="view_accesos"><Accesos /></ProtectedRoute>} />
              </Route>
            </Routes>
          </Suspense>
          </Router>
        </AuthProvider>
      </SettingsProvider>
    </AppErrorBoundary>
  );
}
