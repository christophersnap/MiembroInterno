import React, { useEffect, useState, useCallback } from 'react';
import {
  ArrowLeft,
  User,
  BookOpen,
  Award,
  IdCard,
  ShieldCheck,
  Phone,
  Mail,
  MapPin,
  Droplets,
  Calendar,
  Car,
  PhoneCall,
  Briefcase,
  HeartPulse,
  Sparkles,
  Lock,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { formatFechaSV } from '../../utils/dateUtils';
import {
  BadgeId,
  DEFAULT_INSIGNIAS_CATALOG,
  DEFAULT_PEER_VISIBILITY,
  PeerProfileVisibilityConfig,
  VerificationBadgeDefinition,
  computeBadgeOnlyVisibility,
  fetchSocorristaInsignias,
  fetchSocorristaProfileSettings,
  normalizePeerVisibility,
  resolveGeneratedCarnetUrl,
} from '../../lib/perfilSocialConfig';
import VerificationBadgesList from './VerificationBadgesList';
import GeneratedCarnetModal from './GeneratedCarnetModal';
import { parseEspecialidades } from '../../utils/cargosCatalog';

interface SocialPeerProfileViewProps {
  targetSocorristaId: number;
  onBack?: () => void;
}

type PeerTab = 'perfil' | 'cursos' | 'meritos';

function computeYearsOfService(fechaIngreso?: string | null): string {
  if (!fechaIngreso) return '0';
  const parts = String(fechaIngreso).split('T')[0].split('-');
  if (parts.length !== 3) return '0';
  const start = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(start.getTime())) return '0';
  const now = new Date();
  let years = now.getFullYear() - start.getFullYear();
  const monthDiff = now.getMonth() - start.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < start.getDate())) {
    years -= 1;
  }
  if (years < 1) {
    const months = Math.max(
      0,
      (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth())
    );
    return months <= 0 ? '<1m' : `${months}m`;
  }
  return String(years);
}

export default function SocialPeerProfileView({
  targetSocorristaId,
  onBack,
}: SocialPeerProfileViewProps) {
  const { userSeccionalId, directorSeccionalId, socorristaId, role } = useAuth();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [peer, setPeer] = useState<any>(null);
  const [cursos, setCursos] = useState<any[]>([]);
  const [meritos, setMeritos] = useState<any[]>([]);
  const [assignedBadges, setAssignedBadges] = useState<BadgeId[]>([]);
  const [visibility, setVisibility] = useState<PeerProfileVisibilityConfig>({
    ...DEFAULT_PEER_VISIBILITY,
  });
  const [catalog, setCatalog] = useState<VerificationBadgeDefinition[]>(
    DEFAULT_INSIGNIAS_CATALOG
  );

  const [carnetUrl, setCarnetUrl] = useState<string | null>(null);
  const [carnetFecha, setCarnetFecha] = useState<string | null>(null);
  const [showCarnetModal, setShowCarnetModal] = useState(false);
  const [activeTab, setActiveTab] = useState<PeerTab>('perfil');

  const loadPeerProfile = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const settingsRes = await fetchSocorristaProfileSettings();
      const vis = settingsRes.settings.peer_visibility;
      setVisibility(vis);
      setCatalog(settingsRes.settings.insignias_catalog);

      // 1. Intentar RPC segura con filtrado del lado del servidor (Migración 66)
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_perfil_compa_socorrista', {
        p_target_socorrista_id: targetSocorristaId,
      });

      if (!rpcErr && rpcData && typeof rpcData === 'object') {
        if (rpcData.ok === false) {
          setErrorMsg(rpcData.error || 'No tienes acceso para ver este perfil.');
          setPeer(null);
          return;
        }
        const effectiveVis = normalizePeerVisibility(rpcData.visibility || vis);
        setVisibility(effectiveVis);
        setPeer(rpcData.socorrista);
        setCursos(Array.isArray(rpcData.cursos) ? rpcData.cursos : []);
        setMeritos(Array.isArray(rpcData.meritos) ? rpcData.meritos : []);
        setAssignedBadges(Array.isArray(rpcData.insignia_ids) ? rpcData.insignia_ids : []);

        if (effectiveVis.carnet_digital && rpcData.socorrista) {
          const resolved = await resolveGeneratedCarnetUrl(rpcData.socorrista);
          setCarnetUrl(resolved.url);
          setCarnetFecha(resolved.fechaGeneracion);
        } else {
          setCarnetUrl(null);
          setCarnetFecha(null);
        }
        return;
      }

      // 2. Respaldo si aún no se ejecutó Migración 66 (aplica validación de seccional y visibilidad)
      let mySeccionalId = directorSeccionalId || userSeccionalId || null;
      if (!mySeccionalId && socorristaId) {
        const { data: mySoc } = await supabase
          .from('socorristas')
          .select('seccional_id')
          .eq('id', socorristaId)
          .maybeSingle();
        if (mySoc?.seccional_id) mySeccionalId = Number(mySoc.seccional_id);
      }

      const { data: targetRow, error: targetErr } = await supabase
        .from('socorristas')
        .select('*, seccionales!socorristas_seccional_id_fkey(id, nombre)')
        .eq('id', targetSocorristaId)
        .single();

      if (targetErr || !targetRow) {
        setErrorMsg('No se encontró el perfil solicitado.');
        setPeer(null);
        return;
      }

      const isAdmin = role === 'admin' || role === 'superadmin';
      const isSameSeccional =
        !mySeccionalId ||
        Number(targetRow.seccional_id) === Number(mySeccionalId) ||
        (socorristaId && Number(targetRow.id) === Number(socorristaId));

      const targetBadgeIds = await fetchSocorristaInsignias(targetSocorristaId);
      const badgeOnlyVis = computeBadgeOnlyVisibility(
        targetBadgeIds,
        settingsRes.settings.insignias_catalog
      );

      if (!isAdmin && !isSameSeccional && !badgeOnlyVis) {
        setErrorMsg(
          'Solo puedes ver perfiles de compañeros pertenecientes a tu misma seccional o referentes institucionales habilitados.'
        );
        setPeer(null);
        return;
      }

      // Determinar visibilidad efectiva: si viene por insignia de otra seccional, usar estrictamente los campos de esa insignia
      const effectiveVis: PeerProfileVisibilityConfig =
        !isSameSeccional && badgeOnlyVis
          ? badgeOnlyVis
          : badgeOnlyVis
          ? (Object.keys(vis) as (keyof PeerProfileVisibilityConfig)[]).reduce((acc, k) => {
              acc[k] = Boolean(vis[k] || badgeOnlyVis[k]);
              return acc;
            }, {} as PeerProfileVisibilityConfig)
          : vis;

      setVisibility(effectiveVis);

      const secName = Array.isArray(targetRow.seccionales)
        ? targetRow.seccionales[0]?.nombre
        : targetRow.seccionales?.nombre;

      const sanitizedPeer = {
        id: targetRow.id,
        primer_nombre: targetRow.primer_nombre,
        segundo_nombre: targetRow.segundo_nombre,
        primer_apellido: targetRow.primer_apellido,
        segundo_apellido: targetRow.segundo_apellido,
        foto_url: effectiveVis.foto_perfil ? targetRow.foto_url : null,
        carnet: effectiveVis.carnet_numero ? targetRow.carnet : null,
        seccional_id: targetRow.seccional_id,
        seccional_nombre: effectiveVis.seccional ? secName || 'Sin seccional' : null,
        cargo_institucional: effectiveVis.cargo_institucional ? targetRow.cargo_institucional : null,
        cargo_administrativo: effectiveVis.cargo_administrativo ? targetRow.cargo_administrativo : null,
        segundo_cargo_administrativo: effectiveVis.cargo_administrativo
          ? targetRow.segundo_cargo_administrativo
          : null,
        cargo_jdn: effectiveVis.cargo_administrativo ? targetRow.cargo_jdn : null,
        especialidades: effectiveVis.especialidades
          ? parseEspecialidades(targetRow.especialidades, targetRow.cargos_secundarios)
          : [],
        estado: effectiveVis.estado ? targetRow.estado : null,
        fecha_ingreso: effectiveVis.fecha_ingreso ? targetRow.fecha_ingreso : null,
        dui: effectiveVis.dui ? targetRow.dui : null,
        sexo: effectiveVis.sexo ? targetRow.sexo : null,
        estado_civil: effectiveVis.estado_civil ? targetRow.estado_civil : null,
        fecha_nacimiento: effectiveVis.fecha_nacimiento ? targetRow.fecha_nacimiento : null,
        telefono: effectiveVis.telefono ? targetRow.telefono : null,
        email: effectiveVis.email ? targetRow.email : null,
        tipo_sangre: effectiveVis.tipo_sangre ? targetRow.tipo_sangre : null,
        direccion: effectiveVis.direccion ? targetRow.direccion : null,
        motorista_autorizado: effectiveVis.motorista_autorizado ? targetRow.motorista_autorizado : null,
        licencia_vehiculo_numero: effectiveVis.licencia_vehiculo ? targetRow.licencia_vehiculo_numero : null,
        licencia_vehiculo_clase: effectiveVis.licencia_vehiculo ? targetRow.licencia_vehiculo_clase : null,
        licencia_vehiculo_vencimiento: effectiveVis.licencia_vehiculo
          ? targetRow.licencia_vehiculo_vencimiento
          : null,
        licencia_moto_numero: effectiveVis.licencia_moto ? targetRow.licencia_moto_numero : null,
        licencia_moto_vencimiento: effectiveVis.licencia_moto ? targetRow.licencia_moto_vencimiento : null,
        contacto_emergencia_nombre: effectiveVis.contactos_emergencia
          ? targetRow.contacto_emergencia_nombre
          : null,
        contacto_emergencia_telefono: effectiveVis.contactos_emergencia
          ? targetRow.contacto_emergencia_telefono
          : null,
        contacto_emergencia_nombre_2: effectiveVis.contactos_emergencia
          ? targetRow.contacto_emergencia_nombre_2
          : null,
        contacto_emergencia_telefono_2: effectiveVis.contactos_emergencia
          ? targetRow.contacto_emergencia_telefono_2
          : null,
        profesion_oficio: effectiveVis.profesion_trabajo ? targetRow.profesion_oficio : null,
        lugar_trabajo: effectiveVis.profesion_trabajo ? targetRow.lugar_trabajo : null,
        nivel_academico: effectiveVis.profesion_trabajo ? targetRow.nivel_academico : null,
        alergias: effectiveVis.salud_medica ? targetRow.alergias : null,
        enfermedades_cronicas: effectiveVis.salud_medica ? targetRow.enfermedades_cronicas : null,
        medicamentos_permanentes: effectiveVis.salud_medica ? targetRow.medicamentos_permanentes : null,
        talla_camisa: effectiveVis.tallas_uniforme ? targetRow.talla_camisa : null,
        talla_pantalon: effectiveVis.tallas_uniforme ? targetRow.talla_pantalon : null,
        talla_calzado: effectiveVis.tallas_uniforme ? targetRow.talla_calzado : null,
        carnet_generado_url: effectiveVis.carnet_digital ? targetRow.carnet_generado_url : null,
        fecha_generacion_carnet: effectiveVis.carnet_digital ? targetRow.fecha_generacion_carnet : null,
      };
      setPeer(sanitizedPeer);

      if (effectiveVis.cursos) {
        const { data: cursosData } = await supabase
          .from('socorrista_cursos')
          .select('*, cursos(nombre, duracion_horas)')
          .eq('socorrista_id', targetSocorristaId)
          .order('fecha_finalizacion', { ascending: false });
        setCursos(
          (cursosData || []).map((c: any) => ({
            ...c,
            curso_nombre: c.cursos?.nombre || 'Curso institucional',
            curso_horas: c.cursos?.duracion_horas || null,
          }))
        );
      } else {
        setCursos([]);
      }

      if (effectiveVis.meritos) {
        const { data: merData } = await supabase
          .from('meritos')
          .select('*')
          .eq('activo', true)
          .order('fecha_otorgamiento', { ascending: false });
        setMeritos(
          (merData || []).filter(
            (m: any) =>
              Array.isArray(m.socorristas_asignados) &&
              m.socorristas_asignados.some((a: any) => Number(a.socorrista_id) === Number(targetSocorristaId))
          )
        );
      } else {
        setMeritos([]);
      }

      if (effectiveVis.insignias) {
        setAssignedBadges(targetBadgeIds);
      } else {
        setAssignedBadges([]);
      }

      if (effectiveVis.carnet_digital) {
        const resolved = await resolveGeneratedCarnetUrl(targetRow);
        setCarnetUrl(resolved.url);
        setCarnetFecha(resolved.fechaGeneracion);
      } else {
        setCarnetUrl(null);
        setCarnetFecha(null);
      }
    } catch (err) {
      console.error('Error cargando perfil de compañero:', err);
      setErrorMsg('No fue posible cargar el perfil de este compañero.');
    } finally {
      setLoading(false);
    }
  }, [targetSocorristaId, directorSeccionalId, userSeccionalId, socorristaId, role]);

  useEffect(() => {
    loadPeerProfile();
  }, [loadPeerProfile]);

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto pb-12 sm:py-6 sm:px-4 space-y-4">
        <div className="bg-white sm:rounded-3xl border-b sm:border border-slate-200/80 overflow-hidden">
          <div className="h-44 bg-slate-200 animate-pulse" />
          <div className="px-6 pb-8 -mt-14 flex flex-col items-center">
            <div className="w-28 h-28 rounded-full bg-slate-300 ring-4 ring-white animate-pulse" />
            <div className="mt-4 h-6 w-52 bg-slate-200 rounded-lg animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (errorMsg || !peer) {
    return (
      <div className="max-w-2xl mx-auto p-6">
        <div className="bg-white rounded-3xl border border-slate-200/80 p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900">Acceso restringido</h2>
          <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
            {errorMsg || 'Este perfil no está disponible.'}
          </p>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Volver</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const fullName = [
    peer.primer_nombre,
    peer.segundo_nombre,
    peer.primer_apellido,
    peer.segundo_apellido,
  ]
    .filter(Boolean)
    .join(' ');

  const initials =
    [peer.primer_nombre?.[0], peer.primer_apellido?.[0]]
      .filter(Boolean)
      .join('')
      .toUpperCase() || 'CV';

  const isActivo = String(peer.estado || 'Activo').trim().toLowerCase() === 'activo';
  const yearsService = computeYearsOfService(peer.fecha_ingreso);
  const cargoAdminText = [
    peer.cargo_jdn,
    peer.segundo_cargo_administrativo,
    peer.cargo_administrativo,
  ]
    .filter(Boolean)
    .join(' · ');
  const peerEspecialidades = visibility.especialidades
    ? parseEspecialidades(peer.especialidades, peer.cargos_secundarios)
    : [];

  const bioParts = [
    visibility.cargo_institucional ? peer.cargo_institucional || 'Socorrista Voluntario' : null,
    visibility.seccional ? peer.seccional_nombre : null,
    visibility.estado && peer.estado ? peer.estado : null,
  ].filter(Boolean);

  const metricItems: { label: string; value: string | number; onClick?: () => void }[] = [];
  if (visibility.fecha_ingreso) {
    metricItems.push({ label: 'Años servicio', value: yearsService });
  }
  if (visibility.cursos) {
    metricItems.push({
      label: 'Cursos',
      value: cursos.length,
      onClick: () => setActiveTab('cursos'),
    });
  }
  if (visibility.meritos) {
    metricItems.push({
      label: 'Méritos',
      value: meritos.length,
      onClick: () => setActiveTab('meritos'),
    });
  }

  const tabs: { id: PeerTab; label: string; count?: number; icon: any }[] = [
    { id: 'perfil', label: 'Perfil', icon: User },
  ];
  if (visibility.cursos) tabs.push({ id: 'cursos', label: 'Cursos', count: cursos.length, icon: BookOpen });
  if (visibility.meritos) tabs.push({ id: 'meritos', label: 'Méritos', count: meritos.length, icon: Award });

  const hasContactoSection =
    visibility.dui ||
    visibility.telefono ||
    visibility.email ||
    visibility.direccion ||
    visibility.tipo_sangre ||
    visibility.sexo ||
    visibility.estado_civil ||
    visibility.fecha_nacimiento;
  const hasCargosSection =
    visibility.cargo_institucional ||
    (visibility.cargo_administrativo &&
      Boolean(peer.cargo_administrativo || peer.segundo_cargo_administrativo || peer.cargo_jdn)) ||
    (visibility.especialidades && peerEspecialidades.length > 0);
  const hasInstitucionalSection =
    visibility.carnet_numero ||
    visibility.seccional ||
    visibility.fecha_ingreso ||
    visibility.motorista_autorizado;
  const hasLicenciasSection = visibility.licencia_vehiculo || visibility.licencia_moto;
  const hasExtraPersonalSection =
    visibility.profesion_trabajo || visibility.salud_medica || visibility.tallas_uniforme;

  return (
    <div className="max-w-3xl mx-auto pb-16 sm:py-6 sm:px-4">
      <div className="bg-white sm:rounded-3xl border-b sm:border border-slate-200/80 shadow-xs overflow-hidden">
        {/* Portada institucional estilo red social */}
        <div className="relative h-40 sm:h-52 bg-gradient-to-br from-[#062816] via-[#0c4a2a] to-[#136c3e] overflow-hidden">
          <div
            className="absolute inset-0 opacity-20 pointer-events-none"
            style={{
              backgroundImage:
                'radial-gradient(circle at 20% 20%, rgba(110, 231, 183, 0.45), transparent 52%), radial-gradient(circle at 82% 75%, rgba(16, 185, 129, 0.35), transparent 48%)',
            }}
          />

          <div className="absolute top-3.5 left-3.5 sm:left-5 flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/25 hover:bg-black/40 backdrop-blur-md text-white text-xs font-semibold border border-white/15 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver</span>
              </button>
            )}
            <div className="hidden sm:flex items-center gap-1.5 text-white/80 pl-1">
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
              <span className="text-xs font-semibold tracking-tight">Cruz Verde Salvadoreña</span>
            </div>
          </div>

          {visibility.carnet_digital && (
            <button
              type="button"
              onClick={() => setShowCarnetModal(true)}
              className="absolute top-3.5 right-3.5 sm:right-5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/25 hover:bg-black/40 backdrop-blur-md text-white text-xs font-semibold border border-white/15 transition-colors cursor-pointer"
            >
              <IdCard className="w-3.5 h-3.5" />
              <span>Carnet digital</span>
            </button>
          )}
        </div>

        {/* Avatar + Identidad centrada */}
        <div className="px-5 sm:px-8 pb-6">
          <div className="relative z-10 -mt-16 sm:-mt-20 flex flex-col items-center text-center">
            {visibility.foto_perfil && peer.foto_url ? (
              <img
                src={peer.foto_url}
                alt={fullName}
                referrerPolicy="no-referrer"
                className="w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover ring-4 ring-white shadow-lg bg-slate-100"
              />
            ) : (
              <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-gradient-to-br from-emerald-100 to-teal-50 ring-4 ring-white shadow-lg flex items-center justify-center text-3xl font-bold text-emerald-800">
                {initials}
              </div>
            )}

            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 max-w-full">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 leading-tight">
                {fullName}
              </h1>
              {visibility.insignias && assignedBadges.length > 0 && (
                <VerificationBadgesList
                  assignedIds={assignedBadges}
                  catalog={catalog}
                  size="md"
                />
              )}
            </div>

            {visibility.carnet_numero && peer.carnet && (
              <p className="mt-0.5 text-sm font-mono font-semibold text-slate-500 tabular-nums">
                @{peer.carnet}
              </p>
            )}

            {bioParts.length > 0 && (
              <p className="mt-2 text-sm text-slate-600 max-w-md leading-relaxed">
                {bioParts.map((part, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && ' · '}
                    <span
                      className={
                        i === 0
                          ? 'font-semibold text-slate-800'
                          : visibility.estado && part === peer.estado
                          ? isActivo
                            ? 'text-emerald-700 font-semibold'
                            : 'text-amber-700 font-semibold'
                          : ''
                      }
                    >
                      {part}
                    </span>
                  </React.Fragment>
                ))}
                {visibility.cargo_administrativo && cargoAdminText ? (
                  <span className="block text-xs text-slate-500 mt-0.5">{cargoAdminText}</span>
                ) : null}
              </p>
            )}

            {visibility.especialidades && peerEspecialidades.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 max-w-md">
                {peerEspecialidades.map((esp) => (
                  <span
                    key={esp}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-700 text-white shadow-2xs"
                  >
                    {esp}
                  </span>
                ))}
              </div>
            )}

            {/* Franja de métricas estilo TikTok */}
            {metricItems.length > 0 && (
              <div
                className={`mt-5 w-full max-w-sm grid divide-x divide-slate-200/90 ${
                  metricItems.length === 1
                    ? 'grid-cols-1'
                    : metricItems.length === 2
                    ? 'grid-cols-2'
                    : 'grid-cols-3'
                }`}
              >
                {metricItems.map((m) =>
                  m.onClick ? (
                    <button
                      key={m.label}
                      type="button"
                      onClick={m.onClick}
                      className="px-2 hover:bg-slate-50 rounded-xl py-0.5 transition-colors cursor-pointer"
                    >
                      <p className="text-lg sm:text-xl font-bold text-slate-900 tabular-nums leading-tight">
                        {m.value}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">{m.label}</p>
                    </button>
                  ) : (
                    <div key={m.label} className="px-2">
                      <p className="text-lg sm:text-xl font-bold text-slate-900 tabular-nums leading-tight">
                        {m.value}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">{m.label}</p>
                    </div>
                  )
                )}
              </div>
            )}

            {visibility.carnet_digital && (
              <div className="mt-5 w-full max-w-xs">
                <button
                  type="button"
                  onClick={() => setShowCarnetModal(true)}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200/80 text-slate-900 text-sm font-semibold transition-all cursor-pointer"
                >
                  <IdCard className="w-4 h-4 text-emerald-700" />
                  <span>Ver Carnet digital</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Pestañas sociales */}
        {tabs.length > 1 && (
          <div
            className={`border-t border-slate-100 grid bg-white ${
              tabs.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
            }`}
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative min-h-[48px] flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    active ? 'text-slate-900' : 'text-slate-400 hover:text-slate-700'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && tab.count > 0 && (
                    <span className="text-[11px] font-bold tabular-nums text-slate-500">
                      {tab.count}
                    </span>
                  )}
                  {active && (
                    <span className="absolute bottom-0 inset-x-4 h-[2.5px] rounded-full bg-slate-900" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Contenido de pestañas */}
      <div className="px-4 sm:px-0 mt-5 space-y-5">
        {activeTab === 'perfil' && (
          <>
            {hasCargosSection && (
              <section className="space-y-2">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Cargos y Especialidades
                </h2>
                <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                  {visibility.cargo_institucional && (
                    <PeerRow
                      icon={<ShieldCheck className="w-4 h-4 text-emerald-600" />}
                      label="Cargo institucional / profesional"
                      value={peer.cargo_institucional || 'Socorrista Voluntario'}
                    />
                  )}
                  {visibility.cargo_administrativo && peer.cargo_administrativo && (
                    <PeerRow
                      icon={<Briefcase className="w-4 h-4 text-emerald-700" />}
                      label="Cargo administrativo"
                      value={peer.cargo_administrativo}
                    />
                  )}
                  {visibility.cargo_administrativo && peer.segundo_cargo_administrativo && (
                    <PeerRow
                      icon={<Briefcase className="w-4 h-4 text-teal-600" />}
                      label="Segundo cargo administrativo"
                      value={peer.segundo_cargo_administrativo}
                    />
                  )}
                  {visibility.cargo_administrativo && peer.cargo_jdn && (
                    <PeerRow
                      icon={<Award className="w-4 h-4 text-amber-600" />}
                      label="Cargo Junta Directiva Nacional (JDN)"
                      value={peer.cargo_jdn}
                    />
                  )}
                  {visibility.especialidades && (
                    <div className="px-4 py-3.5 flex items-start gap-3.5">
                      <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4 text-emerald-600" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium text-slate-400">
                          Especialidades operativas y técnicas
                        </p>
                        {peerEspecialidades.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {peerEspecialidades.map((esp) => (
                              <span
                                key={esp}
                                className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200"
                              >
                                {esp}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm font-semibold text-slate-400 mt-0.5">
                            Sin especialidades registradas
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {hasContactoSection && (
              <section className="space-y-2">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Información personal y contacto
                </h2>
                <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                  {visibility.dui && (
                    <PeerRow
                      icon={<IdCard className="w-4 h-4 text-slate-600" />}
                      label="Número de DUI"
                      value={peer.dui || 'No registrado'}
                      mono
                    />
                  )}
                  {visibility.telefono && (
                    <PeerRow
                      icon={<Phone className="w-4 h-4 text-emerald-600" />}
                      label="Teléfono"
                      value={peer.telefono || 'No registrado'}
                      mono
                    />
                  )}
                  {visibility.email && (
                    <PeerRow
                      icon={<Mail className="w-4 h-4 text-sky-600" />}
                      label="Correo electrónico"
                      value={peer.email || 'No registrado'}
                    />
                  )}
                  {visibility.direccion && (
                    <PeerRow
                      icon={<MapPin className="w-4 h-4 text-rose-500" />}
                      label="Dirección"
                      value={peer.direccion || 'No registrada'}
                    />
                  )}
                  {visibility.fecha_nacimiento && (
                    <PeerRow
                      icon={<Calendar className="w-4 h-4 text-slate-500" />}
                      label="Fecha de nacimiento"
                      value={
                        peer.fecha_nacimiento
                          ? formatFechaSV(peer.fecha_nacimiento)
                          : 'No registrada'
                      }
                      mono
                    />
                  )}
                  {visibility.sexo && (
                    <PeerRow
                      icon={<User className="w-4 h-4 text-slate-500" />}
                      label="Sexo"
                      value={peer.sexo || 'No registrado'}
                    />
                  )}
                  {visibility.estado_civil && (
                    <PeerRow
                      icon={<User className="w-4 h-4 text-slate-500" />}
                      label="Estado civil"
                      value={peer.estado_civil || 'No registrado'}
                    />
                  )}
                  {visibility.tipo_sangre && (
                    <PeerRow
                      icon={<Droplets className="w-4 h-4 text-rose-600" />}
                      label="Tipo de sangre"
                      value={peer.tipo_sangre || 'No registrado'}
                    />
                  )}
                </div>
              </section>
            )}

            {hasInstitucionalSection && (
              <section className="space-y-2">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Datos institucionales
                </h2>
                <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                  {visibility.carnet_numero && (
                    <PeerRow
                      icon={<IdCard className="w-4 h-4 text-slate-500" />}
                      label="Número de Carnet"
                      value={peer.carnet || 'No asignado'}
                      mono
                    />
                  )}
                  {visibility.seccional && (
                    <PeerRow
                      icon={<ShieldCheck className="w-4 h-4 text-emerald-600" />}
                      label="Seccional"
                      value={peer.seccional_nombre || 'Sin seccional'}
                    />
                  )}
                  {visibility.fecha_ingreso && (
                    <PeerRow
                      icon={<Calendar className="w-4 h-4 text-emerald-600" />}
                      label="Fecha de ingreso"
                      value={
                        peer.fecha_ingreso ? formatFechaSV(peer.fecha_ingreso) : 'No registrada'
                      }
                      mono
                    />
                  )}
                  {visibility.motorista_autorizado && (
                    <PeerRow
                      icon={<Car className="w-4 h-4 text-emerald-600" />}
                      label="Motorista autorizado"
                      value={peer.motorista_autorizado ? 'Sí, autorizado' : 'No autorizado'}
                    />
                  )}
                </div>
              </section>
            )}

            {hasLicenciasSection && (
              <section className="space-y-2">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Licencias de conducir
                </h2>
                <div
                  className={`grid grid-cols-1 ${
                    visibility.licencia_vehiculo && visibility.licencia_moto ? 'sm:grid-cols-2' : ''
                  } gap-3`}
                >
                  {visibility.licencia_vehiculo && (
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                        <Car className="w-4 h-4 text-emerald-600" />
                        <span>Vehículo</span>
                      </div>
                      {peer.licencia_vehiculo_numero ? (
                        <div className="mt-2 space-y-0.5">
                          <p className="text-sm font-mono font-bold text-slate-900 tabular-nums">
                            {peer.licencia_vehiculo_numero}
                          </p>
                          <p className="text-xs text-slate-500">
                            Clase {peer.licencia_vehiculo_clase || 'N/A'} · Vence{' '}
                            {peer.licencia_vehiculo_vencimiento
                              ? formatFechaSV(peer.licencia_vehiculo_vencimiento)
                              : 'N/A'}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-slate-400">No registrada</p>
                      )}
                    </div>
                  )}
                  {visibility.licencia_moto && (
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                        <Car className="w-4 h-4 text-sky-600" />
                        <span>Motocicleta</span>
                      </div>
                      {peer.licencia_moto_numero ? (
                        <div className="mt-2 space-y-0.5">
                          <p className="text-sm font-mono font-bold text-slate-900 tabular-nums">
                            {peer.licencia_moto_numero}
                          </p>
                          <p className="text-xs text-slate-500">
                            Vence{' '}
                            {peer.licencia_moto_vencimiento
                              ? formatFechaSV(peer.licencia_moto_vencimiento)
                              : 'N/A'}
                          </p>
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-slate-400">No registrada</p>
                      )}
                    </div>
                  )}
                </div>
              </section>
            )}

            {visibility.contactos_emergencia && (
              <section className="space-y-2">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Contactos de emergencia
                </h2>
                <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                  <PeerRow
                    icon={<PhoneCall className="w-4 h-4 text-rose-500" />}
                    label="Contacto 1"
                    value={
                      peer.contacto_emergencia_nombre
                        ? `${peer.contacto_emergencia_nombre}${
                            peer.contacto_emergencia_telefono
                              ? ` · ${peer.contacto_emergencia_telefono}`
                              : ''
                          }`
                        : 'No registrado'
                    }
                  />
                  <PeerRow
                    icon={<PhoneCall className="w-4 h-4 text-slate-400" />}
                    label="Contacto 2"
                    value={
                      peer.contacto_emergencia_nombre_2
                        ? `${peer.contacto_emergencia_nombre_2}${
                            peer.contacto_emergencia_telefono_2
                              ? ` · ${peer.contacto_emergencia_telefono_2}`
                              : ''
                          }`
                        : 'No registrado'
                    }
                  />
                </div>
              </section>
            )}

            {hasExtraPersonalSection && (
              <section className="space-y-2">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Profesión, salud y uniforme
                </h2>
                <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                  {visibility.profesion_trabajo && (
                    <>
                      <PeerRow
                        icon={<Briefcase className="w-4 h-4 text-slate-500" />}
                        label="Profesión / Trabajo"
                        value={
                          [peer.profesion_oficio, peer.lugar_trabajo].filter(Boolean).join(' · ') ||
                          'No registrado'
                        }
                      />
                      {peer.nivel_academico && (
                        <PeerRow
                          icon={<BookOpen className="w-4 h-4 text-slate-500" />}
                          label="Nivel académico"
                          value={peer.nivel_academico}
                        />
                      )}
                    </>
                  )}
                  {visibility.salud_medica && (
                    <>
                      <PeerRow
                        icon={<HeartPulse className="w-4 h-4 text-rose-500" />}
                        label="Alergias"
                        value={peer.alergias || 'Ninguna registrada'}
                      />
                      <PeerRow
                        icon={<HeartPulse className="w-4 h-4 text-amber-600" />}
                        label="Enfermedades crónicas"
                        value={peer.enfermedades_cronicas || 'Ninguna registrada'}
                      />
                      <PeerRow
                        icon={<HeartPulse className="w-4 h-4 text-sky-600" />}
                        label="Medicamentos permanentes"
                        value={peer.medicamentos_permanentes || 'Ninguno registrado'}
                      />
                    </>
                  )}
                  {visibility.tallas_uniforme && (
                    <PeerRow
                      icon={<Sparkles className="w-4 h-4 text-emerald-600" />}
                      label="Tallas de uniforme"
                      value={
                        [
                          peer.talla_camisa ? `Camisa ${peer.talla_camisa}` : null,
                          peer.talla_pantalon ? `Pantalón ${peer.talla_pantalon}` : null,
                          peer.talla_calzado ? `Calzado ${peer.talla_calzado}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'No registradas'
                      }
                    />
                  )}
                </div>
              </section>
            )}

            {!hasCargosSection &&
              !hasContactoSection &&
              !hasInstitucionalSection &&
              !hasLicenciasSection &&
              !visibility.contactos_emergencia &&
              !hasExtraPersonalSection && (
                <div className="bg-white rounded-3xl border border-slate-200/80 py-10 px-6 text-center text-xs text-slate-400">
                  La administración ha configurado privacidad básica para los perfiles entre compañeros.
                </div>
              )}
          </>
        )}

        {activeTab === 'cursos' && visibility.cursos && (
          <section className="space-y-3">
            {cursos.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200/80 py-12 px-6 text-center text-sm text-slate-500">
                Sin cursos registrados aún.
              </div>
            ) : (
              <div className="bg-white rounded-3xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                {cursos.map((curso, idx) => (
                  <div key={curso.id || idx} className="p-4 sm:p-5 flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900">{curso.curso_nombre}</h3>
                      <p className="mt-1 text-xs text-slate-500">
                        {curso.estado || 'Completado'}
                        {curso.curso_horas ? ` · ${curso.curso_horas} horas` : ''}
                        {curso.fecha_finalizacion
                          ? ` · ${formatFechaSV(curso.fecha_finalizacion)}`
                          : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'meritos' && visibility.meritos && (
          <section className="space-y-3">
            {meritos.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200/80 py-12 px-6 text-center text-sm text-slate-500">
                Sin méritos registrados aún.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {meritos.map((m, idx) => (
                  <article
                    key={m.id || idx}
                    className="bg-white rounded-3xl border border-slate-200/80 p-5 flex items-start gap-3.5"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                      <Award className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900">
                        {m.titulo || m.nombre || 'Reconocimiento institucional'}
                      </h3>
                      {m.descripcion && (
                        <p className="mt-1 text-xs text-slate-500 line-clamp-3">{m.descripcion}</p>
                      )}
                      {m.fecha_otorgamiento && (
                        <p className="mt-2 text-[11px] font-mono text-slate-400 tabular-nums">
                          {formatFechaSV(m.fecha_otorgamiento)}
                        </p>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Modal del carnet oficial generado (solo si está permitido) */}
      {visibility.carnet_digital && (
        <GeneratedCarnetModal
          open={showCarnetModal}
          onClose={() => setShowCarnetModal(false)}
          carnetUrl={carnetUrl}
          carnetNumber={peer.carnet}
          fullName={fullName}
          fechaGeneracion={carnetFecha}
          allowDownload={false}
        />
      )}
    </div>
  );
}

function PeerRow({
  icon,
  label,
  value,
  mono = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="px-4 py-3.5 flex items-center gap-3.5">
      <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium text-slate-400">{label}</p>
        <p
          className={`text-sm font-semibold text-slate-900 break-words ${
            mono ? 'font-mono tabular-nums' : ''
          }`}
        >
          {value}
        </p>
      </div>
    </div>
  );
}
