import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { User } from '@supabase/supabase-js';
import { logActivity } from '../lib/logger';
import { getClientDeviceSummary } from '../utils/activityFormatter';

export type ModuleScope = 'usuario' | 'seccional' | 'global';
export type ScopedModuleKey =
  | 'formularios'
  | 'solicitudes_combustible'
  | 'solicitudes_compra'
  | 'solicitudes_carnet'
  | 'soporte';

export type CreateSolicitudModuleKey = 'solicitudes_combustible' | 'solicitudes_compra';
export type CreateSolicitudScope = 'global' | 'seccional';

export interface SeccionalSocorristasPerm {
  view: boolean;
  add: boolean;
  edit: boolean;
}

export interface SeccionalesSocorristasConfig {
  mode: 'default' | 'all' | 'custom';
  seccionales: Record<number, SeccionalSocorristasPerm>;
}

const DEFAULT_MODULE_SCOPES: Record<ScopedModuleKey, ModuleScope> = {
  formularios: 'usuario',
  solicitudes_combustible: 'usuario',
  solicitudes_compra: 'usuario',
  solicitudes_carnet: 'seccional',
  soporte: 'usuario',
};

const DEFAULT_MODULE_SECCIONALES: Record<ScopedModuleKey, number[]> = {
  formularios: [],
  solicitudes_combustible: [],
  solicitudes_compra: [],
  solicitudes_carnet: [],
  soporte: [],
};

const DEFAULT_CREATE_SCOPES: Record<CreateSolicitudModuleKey, CreateSolicitudScope> = {
  solicitudes_combustible: 'seccional',
  solicitudes_compra: 'seccional',
};

const DEFAULT_CREATE_SECCIONALES: Record<CreateSolicitudModuleKey, number | null> = {
  solicitudes_combustible: null,
  solicitudes_compra: null,
};

const DEFAULT_EXTRA_SOLICITUDES_EN_PROCESO: Record<CreateSolicitudModuleKey, number> = {
  solicitudes_combustible: 0,
  solicitudes_compra: 0,
};

const DEFAULT_SECCIONALES_ACCESS: SeccionalesSocorristasConfig = {
  mode: 'default',
  seccionales: {},
};

interface AuthContextType {
  user: User | null;
  userName: string | null;
  role: string | null;
  tipoCuenta: 'sistema' | 'socorrista';
  socorristaId: number | null;
  socorristaCarnet: string | null;
  socorristaEstado: string | null;
  isSocorristaInactivo: boolean;
  permissions: Record<string, boolean>;
  customPermissions: Record<string, any>;
  moduleScopes: Record<ScopedModuleKey, ModuleScope>;
  moduleSeccionales: Record<ScopedModuleKey, number[]>;
  createSolicitudScopes: Record<CreateSolicitudModuleKey, CreateSolicitudScope>;
  createSolicitudSeccionales: Record<CreateSolicitudModuleKey, number | null>;
  extraSolicitudesEnProceso: Record<CreateSolicitudModuleKey, number>;
  seccionalesSocorristasAccess: SeccionalesSocorristasConfig;
  canAddAnySocorrista: boolean;
  getModuleScope: (mod: ScopedModuleKey) => ModuleScope;
  getModuleSeccionalIds: (mod: ScopedModuleKey) => number[];
  getCreateSolicitudScope: (mod: CreateSolicitudModuleKey) => CreateSolicitudScope;
  getCreateSolicitudSeccionalId: (mod: CreateSolicitudModuleKey) => number | null;
  getExtraSolicitudesEnProceso: (mod: CreateSolicitudModuleKey) => number;
  canAccessSeccionalSocorristas: (seccionalId: number | null | undefined, action: 'view' | 'add' | 'edit') => boolean;
  getAllowedSocorristaSeccionalIds: () => number[] | 'all';
  getAddAllowedSocorristaSeccionalIds: () => number[] | 'all';
  watermarkEnabled: boolean;
  requiresPasswordReset: boolean;
  directorSeccionalId: number | null;
  userSeccionalId: number | null;
  userSeccionalNombre: string | null;
  allowSeccionalEditVehiculos: boolean;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshUserPermissions: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  userName: null,
  role: null,
  tipoCuenta: 'sistema',
  socorristaId: null,
  socorristaCarnet: null,
  socorristaEstado: null,
  isSocorristaInactivo: false,
  permissions: {},
  customPermissions: {},
  moduleScopes: DEFAULT_MODULE_SCOPES,
  moduleSeccionales: DEFAULT_MODULE_SECCIONALES,
  createSolicitudScopes: DEFAULT_CREATE_SCOPES,
  createSolicitudSeccionales: DEFAULT_CREATE_SECCIONALES,
  extraSolicitudesEnProceso: DEFAULT_EXTRA_SOLICITUDES_EN_PROCESO,
  seccionalesSocorristasAccess: DEFAULT_SECCIONALES_ACCESS,
  canAddAnySocorrista: false,
  getModuleScope: () => 'usuario',
  getModuleSeccionalIds: () => [],
  getCreateSolicitudScope: () => 'seccional',
  getCreateSolicitudSeccionalId: () => null,
  getExtraSolicitudesEnProceso: () => 0,
  canAccessSeccionalSocorristas: () => false,
  getAllowedSocorristaSeccionalIds: () => [],
  getAddAllowedSocorristaSeccionalIds: () => [],
  watermarkEnabled: true,
  requiresPasswordReset: false,
  directorSeccionalId: null,
  userSeccionalId: null,
  userSeccionalNombre: null,
  allowSeccionalEditVehiculos: false,
  loading: true,
  signOut: async () => {},
  refreshUserPermissions: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [tipoCuenta, setTipoCuenta] = useState<'sistema' | 'socorrista'>('sistema');
  const [socorristaId, setSocorristaId] = useState<number | null>(null);
  const [socorristaCarnet, setSocorristaCarnet] = useState<string | null>(null);
  const [socorristaEstado, setSocorristaEstado] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [customPermissions, setCustomPermissions] = useState<Record<string, any>>({});
  const [moduleScopes, setModuleScopes] = useState<Record<ScopedModuleKey, ModuleScope>>(DEFAULT_MODULE_SCOPES);
  const [moduleSeccionales, setModuleSeccionales] = useState<Record<ScopedModuleKey, number[]>>(DEFAULT_MODULE_SECCIONALES);
  const [createSolicitudScopes, setCreateSolicitudScopes] = useState<Record<CreateSolicitudModuleKey, CreateSolicitudScope>>(DEFAULT_CREATE_SCOPES);
  const [createSolicitudSeccionales, setCreateSolicitudSeccionales] = useState<Record<CreateSolicitudModuleKey, number | null>>(DEFAULT_CREATE_SECCIONALES);
  const [extraSolicitudesEnProceso, setExtraSolicitudesEnProceso] = useState<Record<CreateSolicitudModuleKey, number>>(DEFAULT_EXTRA_SOLICITUDES_EN_PROCESO);
  const [seccionalesSocorristasAccess, setSeccionalesSocorristasAccess] = useState<SeccionalesSocorristasConfig>(DEFAULT_SECCIONALES_ACCESS);
  const [watermarkEnabled, setWatermarkEnabled] = useState<boolean>(true);
  const [requiresPasswordReset, setRequiresPasswordReset] = useState<boolean>(false);
  const [directorSeccionalId, setDirectorSeccionalId] = useState<number | null>(null);
  const [userSeccionalId, setUserSeccionalId] = useState<number | null>(null);
  const [userSeccionalNombre, setUserSeccionalNombre] = useState<string | null>(null);
  const [allowSeccionalEditVehiculos, setAllowSeccionalEditVehiculos] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);

  const lastPermFetchRef = React.useRef<{ userId: string; at: number } | null>(null);

  useEffect(() => {
    const safetyTimer = setTimeout(() => {
      setLoading(false);
    }, 4500);

    const triggerRoleFetch = (uid: string, force = false) => {
      const now = Date.now();
      if (
        !force &&
        lastPermFetchRef.current &&
        lastPermFetchRef.current.userId === uid &&
        now - lastPermFetchRef.current.at < 5000
      ) {
        return;
      }
      lastPermFetchRef.current = { userId: uid, at: now };
      fetchUserRoleAndPermissions(uid);
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        triggerRoleFetch(session.user.id);
      } else {
        clearTimeout(safetyTimer);
        setLoading(false);
      }
    }).catch(err => {
      console.error('Error getting session:', err);
      clearTimeout(safetyTimer);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        if (event !== 'TOKEN_REFRESHED') {
          triggerRoleFetch(session.user.id);
        }
        if (event === 'SIGNED_IN') {
          try {
            const alreadyLoggedUid = sessionStorage.getItem('cvs_last_login_logged_uid');
            if (alreadyLoggedUid !== session.user.id) {
              sessionStorage.setItem('cvs_last_login_logged_uid', session.user.id);
              const { navegador, dispositivo } = getClientDeviceSummary();
              void logActivity('Inició sesión', 'Sesión', session.user.id, {
                metodo: 'Sesión autenticada',
                navegador,
                dispositivo,
              });
            }
          } catch {}
        }
      } else {
        lastPermFetchRef.current = null;
        try {
          sessionStorage.removeItem('cvs_last_login_logged_uid');
        } catch {}
        setUserName(null);
        setRole(null);
        setTipoCuenta('sistema');
        setSocorristaId(null);
        setSocorristaCarnet(null);
        setSocorristaEstado(null);
        setPermissions({});
        setCustomPermissions({});
        setModuleScopes(DEFAULT_MODULE_SCOPES);
        setModuleSeccionales(DEFAULT_MODULE_SECCIONALES);
        setCreateSolicitudScopes(DEFAULT_CREATE_SCOPES);
        setCreateSolicitudSeccionales(DEFAULT_CREATE_SECCIONALES);
        setExtraSolicitudesEnProceso(DEFAULT_EXTRA_SOLICITUDES_EN_PROCESO);
        setSeccionalesSocorristasAccess(DEFAULT_SECCIONALES_ACCESS);
        setLoading(false);
      }
    });

    return () => {
      clearTimeout(safetyTimer);
      subscription.unsubscribe();
    };
  }, []);

  const fetchUserRoleAndPermissions = async (userId: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const isSuperAdmin = user?.email === 'christopher.snap@gmail.com';

      let roleData: any = null;
      let roleError: any = null;

      const resWithCustom = await supabase
        .from('user_roles')
        .select(`
          role, 
          tipo_cuenta,
          socorrista_id,
          nombre_completo,
          nombre_usuario,
          can_upload_files,
          custom_permissions,
          requires_password_reset,
          socorristas (primer_nombre, primer_apellido, carnet, seccional_id, estado)
        `)
        .eq('id', userId)
        .single();

      if (resWithCustom.error) {
        const resFallback = await supabase
          .from('user_roles')
          .select(`
            role, 
            socorrista_id,
            nombre_completo,
            nombre_usuario,
            can_upload_files,
            custom_permissions,
            requires_password_reset,
            socorristas (primer_nombre, primer_apellido, carnet, seccional_id, estado)
          `)
          .eq('id', userId)
          .single();

        if (resFallback.error) {
          const resLegacy = await supabase
            .from('user_roles')
            .select(`
              role, 
              socorrista_id,
              can_upload_files,
              requires_password_reset,
              socorristas (primer_nombre, primer_apellido, carnet, seccional_id, estado)
            `)
            .eq('id', userId)
            .single();
          roleData = resLegacy.data;
          roleError = resLegacy.error;
        } else {
          roleData = resFallback.data;
          roleError = resFallback.error;
        }
      } else {
        roleData = resWithCustom.data;
        roleError = resWithCustom.error;
      }

      let currentRole = 'socorrista';

      if (isSuperAdmin) {
        currentRole = 'admin';
        if (roleError || roleData?.role !== 'admin') {
          await supabase.from('user_roles').upsert({ id: userId, role: 'admin' });
        }
      } else if (!roleError && roleData) {
        currentRole = roleData.role;

        const isPending = (roleData as any).role === 'pendiente' || (roleData as any).estado === 'pendiente';
        const isInactive = (roleData as any).role === 'inactivo' || (roleData as any).activo === false || (roleData as any).estado === 'inactivo';

        if (isPending || isInactive) {
          await supabase.auth.signOut();
          setUser(null);
          setRole(null);
          setSocorristaId(null);
          setPermissions({});
          setLoading(false);
          if (isPending) {
            sessionStorage.setItem('auth_error_message', 'Su usuario está pendiente de que sea aceptado en el sistema, mientras tanto no podrá ingresar.');
          } else {
            sessionStorage.setItem('auth_error_message', 'Su cuenta está inactiva o deshabilitada. Comuníquese con el administrador del sistema.');
          }
          return;
        }
      }

      setRole(currentRole);

      let detectedSeccionalId: number | null = null;
      let detectedSeccionalNombre: string | null = null;

      const metaDisplayName =
        String(
          user?.user_metadata?.nombre_usuario ||
          user?.user_metadata?.nombre_completo ||
          user?.user_metadata?.full_name ||
          ''
        ).trim();

      if (!roleError && roleData) {
        const resolvedTipoCuenta: 'sistema' | 'socorrista' =
          isSuperAdmin
            ? 'sistema'
            : roleData.tipo_cuenta === 'socorrista'
            ? 'socorrista'
            : roleData.tipo_cuenta === 'sistema'
            ? 'sistema'
            : currentRole === 'socorrista' && Boolean(roleData.socorrista_id)
            ? 'socorrista'
            : 'sistema';

        setTipoCuenta(resolvedTipoCuenta);
        setSocorristaId(roleData.socorrista_id ?? null);
        setRequiresPasswordReset(!!roleData.requires_password_reset);

        const roleDisplayName = String(roleData.nombre_usuario || roleData.nombre_completo || '').trim();
        let resolvedSocEstado: string | null = null;
        if (roleData.socorristas) {
          const socorrista = roleData.socorristas as any;
          setSocorristaCarnet(socorrista.carnet || null);
          resolvedSocEstado = socorrista.estado ? String(socorrista.estado) : null;
          setUserName(roleDisplayName || `${socorrista.primer_nombre} ${socorrista.primer_apellido}`);
          if (socorrista.seccional_id) {
            detectedSeccionalId = socorrista.seccional_id;
          }
        } else {
          setSocorristaCarnet(null);
          setUserName(roleDisplayName || metaDisplayName || user?.email || 'Usuario');
        }

        // Respaldo: si tiene socorrista_id pero no vino estado en el join, consultarlo directamente
        if (!resolvedSocEstado && roleData.socorrista_id) {
          try {
            const { data: socStateRow } = await supabase
              .from('socorristas')
              .select('estado')
              .eq('id', roleData.socorrista_id)
              .maybeSingle();
            if (socStateRow?.estado) {
              resolvedSocEstado = String(socStateRow.estado);
            }
          } catch {}
        }
        setSocorristaEstado(resolvedSocEstado);
      } else {
        setTipoCuenta('sistema');
        setSocorristaId(null);
        setSocorristaCarnet(null);
        setSocorristaEstado(null);
        setUserName(metaDisplayName || user?.email || 'Usuario');
      }

      const { data: permData, error: permError } = await supabase
        .from('role_permissions')
        .select('permissions')
        .eq('role', currentRole)
        .single();

      if (currentRole === 'director') {
        const { data: secData } = await supabase
          .from('seccionales')
          .select('id, nombre')
          .eq('director_id', userId)
          .single();
        if (secData) {
          setDirectorSeccionalId(secData.id);
          detectedSeccionalId = secData.id;
          detectedSeccionalNombre = secData.nombre;
        } else {
          setDirectorSeccionalId(null);
        }
      } else {
        setDirectorSeccionalId(null);
      }

      if (!detectedSeccionalId && user?.email) {
        const emailLower = user.email.toLowerCase();
        const { data: allSecs } = await supabase.from('seccionales').select('id, nombre');
        if (allSecs) {
          for (const s of allSecs) {
            const cleanSec = s.nombre.toLowerCase().replace(/\s+/g, '');
            if (emailLower.includes(cleanSec)) {
              detectedSeccionalId = s.id;
              detectedSeccionalNombre = s.nombre;
              break;
            }
          }
        }
      }

      if (detectedSeccionalId && !detectedSeccionalNombre) {
        const { data: secNameData } = await supabase
          .from('seccionales')
          .select('nombre')
          .eq('id', detectedSeccionalId)
          .single();
        if (secNameData) {
          detectedSeccionalNombre = secNameData.nombre;
        }
      }

      setUserSeccionalId(detectedSeccionalId);
      setUserSeccionalNombre(detectedSeccionalNombre);

      let allowSecEditVeh = false;
      const { data: configData, error: configError } = await supabase
        .from('configuracion')
        .select('*');

      if (!configError && configData) {
        configData.forEach(row => {
          if (row.clave === 'watermark_enabled') {
            setWatermarkEnabled(row.valor === 'true');
          }
          if (row.clave === 'allow_seccional_edit_vehiculos') {
            allowSecEditVeh = (row.valor === 'true');
          }
        });
      }
      setAllowSeccionalEditVehiculos(allowSecEditVeh);

      const canEditVehiculosDefault = currentRole === 'admin' || allowSecEditVeh;
      const canUploadFiles = currentRole === 'admin' || !!(roleData as any)?.can_upload_files || !!permData?.permissions?.subir_archivos || !!permData?.permissions?.edit_archivos;
      const canViewAnuncios = currentRole === 'admin' || (permData?.permissions?.view_anuncios ?? true);
      const canCreateAnuncios = currentRole === 'admin' || !!permData?.permissions?.crear_anuncios || !!permData?.permissions?.edit_anuncios;
      const canViewFormularios = currentRole === 'admin' || (permData?.permissions?.view_formularios ?? true);
      const canCreateFormularios = currentRole === 'admin' || !!permData?.permissions?.crear_formularios || !!permData?.permissions?.edit_formularios;
      const canViewAllFormularios = currentRole === 'admin' || !!(roleData as any)?.can_view_all_formularios || !!permData?.permissions?.ver_todos_formularios;
      const canPersonalizarColores = currentRole === 'admin' || !!permData?.permissions?.personalizar_colores;
      const canEditDashboardBuilder = currentRole === 'admin' || !!permData?.permissions?.edit_dashboard_builder;

      let resolvedPerms: Record<string, boolean> = {};

      if (!permError && permData && permData.permissions) {
        const isSocorristaBase = currentRole === 'socorrista';
        const defaultOperational = !isSocorristaBase;
        resolvedPerms = {
          ...permData.permissions,
          ver_todas_seccionales: permData.permissions.ver_todas_seccionales ?? (currentRole === 'admin'),
          view_mi_perfil: permData.permissions.view_mi_perfil ?? true,
          ver_mi_carnet_digital: permData.permissions.ver_mi_carnet_digital ?? true,
          descargar_mi_carnet_digital: permData.permissions.descargar_mi_carnet_digital ?? (currentRole === 'admin'),
          aprobar_cambios_perfil_socorrista: permData.permissions.aprobar_cambios_perfil_socorrista ?? (currentRole === 'admin'),
          view_dashboard: permData.permissions.view_dashboard ?? defaultOperational,
          view_directorio: permData.permissions.view_directorio ?? defaultOperational,
          edit_directorio: permData.permissions.edit_directorio ?? (currentRole === 'admin'),
          import_directorio_excel: permData.permissions.import_directorio_excel ?? permData.permissions.edit_directorio ?? (currentRole === 'admin'),
          edit_seccionales: permData.permissions.edit_seccionales ?? (currentRole === 'admin'),
          import_seccionales_excel: permData.permissions.import_seccionales_excel ?? permData.permissions.edit_seccionales ?? (currentRole === 'admin'),
          add_socorristas: permData.permissions.add_socorristas ?? permData.permissions.edit_socorristas ?? (currentRole === 'admin'),
          ver_imagenes_socorristas: permData.permissions.ver_imagenes_socorristas ?? (currentRole === 'admin'),
          descargar_carnet: permData.permissions.descargar_carnet ?? (currentRole === 'admin'),
          cambiar_estado_socorrista: permData.permissions.cambiar_estado_socorrista ?? (currentRole === 'admin'),
          assign_jdn_cargos: permData.permissions.assign_jdn_cargos ?? (currentRole === 'admin'),
          descargar_excel_socorristas: permData.permissions.descargar_excel_socorristas ?? (currentRole === 'admin'),
          descargar_ficha_conoce_socorrista: permData.permissions.descargar_ficha_conoce_socorrista ?? (currentRole === 'admin'),
          view_solicitar_carnet: permData.permissions.view_solicitar_carnet ?? defaultOperational,
          solicitar_carnet: permData.permissions.solicitar_carnet ?? permData.permissions.view_solicitar_carnet ?? defaultOperational,
          solicitar_carnet_lote: permData.permissions.solicitar_carnet_lote ?? (currentRole === 'admin' || currentRole === 'director' || currentRole === 'jefe_seccional'),
          view_verificar_carnet: permData.permissions.view_verificar_carnet ?? defaultOperational,
          view_vehiculos: permData.permissions.view_vehiculos ?? defaultOperational,
          edit_vehiculos: permData.permissions.edit_vehiculos ?? (defaultOperational ? canEditVehiculosDefault : false),
          view_solicitudes_compra: permData.permissions.view_solicitudes_compra ?? defaultOperational,
          crear_solicitudes_compra: permData.permissions.crear_solicitudes_compra ?? defaultOperational,
          aprobar_solicitudes_compra: permData.permissions.aprobar_solicitudes_compra ?? (currentRole === 'admin'),
          edit_solicitudes_compra: permData.permissions.edit_solicitudes_compra ?? permData.permissions.aprobar_solicitudes_compra ?? (currentRole === 'admin'),
          view_compra_historial: permData.permissions.view_compra_historial ?? defaultOperational,
          view_compra_plantillas: permData.permissions.view_compra_plantillas ?? (currentRole === 'admin' || Boolean(permData.permissions.ver_todas_seccionales)),
          view_solicitudes_combustible: permData.permissions.view_solicitudes_combustible ?? defaultOperational,
          crear_solicitudes_combustible: permData.permissions.crear_solicitudes_combustible ?? defaultOperational,
          aprobar_solicitudes_combustible: permData.permissions.aprobar_solicitudes_combustible ?? (currentRole === 'admin'),
          edit_solicitudes_combustible: permData.permissions.edit_solicitudes_combustible ?? permData.permissions.aprobar_solicitudes_combustible ?? (currentRole === 'admin'),
          view_combustible_historial: permData.permissions.view_combustible_historial ?? defaultOperational,
          view_combustible_plantillas: permData.permissions.view_combustible_plantillas ?? (currentRole === 'admin' || Boolean(permData.permissions.ver_todas_seccionales)),
          ver_previsualizacion_pdf: permData.permissions.ver_previsualizacion_pdf ?? defaultOperational,
          ver_historial_procesos_solicitudes: permData.permissions.ver_historial_procesos_solicitudes ?? Boolean(
            currentRole === 'admin' ||
            permData.permissions.edit_solicitudes_combustible ||
            permData.permissions.aprobar_solicitudes_combustible ||
            permData.permissions.edit_solicitudes_compra ||
            permData.permissions.aprobar_solicitudes_compra
          ),
          subir_expediente_socorrista: permData.permissions.subir_expediente_socorrista ?? (currentRole === 'admin' || currentRole === 'director' || currentRole === 'jefe_seccional'),
          ver_expediente_socorrista: permData.permissions.ver_expediente_socorrista ?? (currentRole === 'admin' || currentRole === 'director' || currentRole === 'jefe_seccional'),
          descargar_expediente_socorrista: permData.permissions.descargar_expediente_socorrista ?? (currentRole === 'admin' || currentRole === 'director' || currentRole === 'jefe_seccional'),
          ver_personas_conectadas: permData.permissions.ver_personas_conectadas ?? (currentRole === 'admin'),
          view_solicitudes_carnet: permData.permissions.view_solicitudes_carnet ?? (currentRole === 'admin'),
          corregir_solicitudes_carnet: permData.permissions.corregir_solicitudes_carnet ?? Boolean(permData.permissions.edit_solicitudes_carnet ?? (currentRole === 'admin')),
          edit_solicitudes_carnet: permData.permissions.edit_solicitudes_carnet ?? (currentRole === 'admin'),
          reactivar_solicitudes: permData.permissions.reactivar_solicitudes ?? (currentRole === 'admin'),
          view_archivos: permData.permissions.view_archivos ?? defaultOperational,
          subir_archivos: canUploadFiles,
          edit_archivos: permData.permissions.edit_archivos ?? canUploadFiles,
          view_anuncios: isSocorristaBase ? Boolean(permData.permissions.view_anuncios ?? false) : canViewAnuncios,
          crear_anuncios: canCreateAnuncios,
          edit_anuncios: permData.permissions.edit_anuncios ?? canCreateAnuncios,
          ver_conteo_interacciones_anuncios: permData.permissions.ver_conteo_interacciones_anuncios ?? true,
          ver_detalle_interacciones_anuncios: permData.permissions.ver_detalle_interacciones_anuncios ?? (currentRole === 'admin'),
          view_noticias_ajustes: permData.permissions.view_noticias_ajustes ?? (currentRole === 'admin'),
          edit_noticias_banner: permData.permissions.edit_noticias_banner ?? permData.permissions.view_noticias_ajustes ?? (currentRole === 'admin'),
          view_formularios: isSocorristaBase ? Boolean(permData.permissions.view_formularios ?? false) : canViewFormularios,
          crear_formularios: canCreateFormularios,
          edit_formularios: permData.permissions.edit_formularios ?? canCreateFormularios,
          ver_todos_formularios: canViewAllFormularios,
          view_meritos: permData.permissions.view_meritos ?? defaultOperational,
          create_meritos: permData.permissions.create_meritos ?? permData.permissions.edit_meritos ?? (currentRole === 'admin' || currentRole === 'director'),
          edit_meritos: permData.permissions.edit_meritos ?? (currentRole === 'admin' || currentRole === 'director'),
          delete_meritos: permData.permissions.delete_meritos ?? permData.permissions.edit_meritos ?? (currentRole === 'admin'),
          view_soporte: permData.permissions.view_soporte ?? true,
          crear_soporte: permData.permissions.crear_soporte ?? true,
          view_soporte_seccional: permData.permissions.view_soporte_seccional ?? (currentRole === 'admin'),
          view_soporte_historial: permData.permissions.view_soporte_historial ?? (currentRole === 'admin'),
          edit_soporte_estado: permData.permissions.edit_soporte_estado ?? (currentRole === 'admin'),
          view_estadisticas_emergencias: permData.permissions.view_estadisticas_emergencias ?? (currentRole === 'admin' || currentRole === 'director' || currentRole === 'operador'),
          config_estadisticas_emergencias: permData.permissions.config_estadisticas_emergencias ?? (currentRole === 'admin'),
          emergencias_usar_filtros: permData.permissions.emergencias_usar_filtros ?? permData.permissions.view_estadisticas_emergencias ?? (currentRole === 'admin' || currentRole === 'director' || currentRole === 'operador'),
          emergencias_export_pdf: permData.permissions.emergencias_export_pdf ?? (currentRole === 'admin' || currentRole === 'director' || currentRole === 'operador'),
          emergencias_export_redes: permData.permissions.emergencias_export_redes ?? (currentRole === 'admin' || currentRole === 'director' || currentRole === 'operador'),
          emergencias_config_reporte: permData.permissions.emergencias_config_reporte ?? permData.permissions.config_estadisticas_emergencias ?? (currentRole === 'admin'),
          emergencias_config_api: permData.permissions.emergencias_config_api ?? permData.permissions.config_estadisticas_emergencias ?? (currentRole === 'admin'),
          personalizar_colores: canPersonalizarColores,
          edit_dashboard_builder: canEditDashboardBuilder
        };
      } else {
        if (currentRole === 'admin') {
          resolvedPerms = {
            ver_todas_seccionales: true,
            view_mi_perfil: true,
            ver_mi_carnet_digital: true,
            descargar_mi_carnet_digital: true,
            aprobar_cambios_perfil_socorrista: true,
            view_dashboard: true, view_socorristas: true, add_socorristas: true, edit_socorristas: true,
            subir_expediente_socorrista: true, ver_expediente_socorrista: true, descargar_expediente_socorrista: true,
            view_carnet: true, view_cursos: true, view_seccionales: true, edit_seccionales: true, import_seccionales_excel: true,
            view_config: true, view_activity: true, view_accesos: true, ver_personas_conectadas: true,
            view_directorio: true, edit_directorio: true, import_directorio_excel: true, ver_imagenes_socorristas: true, descargar_carnet: true, cambiar_estado_socorrista: true, assign_jdn_cargos: true, descargar_excel_socorristas: true, descargar_ficha_conoce_socorrista: true,
            view_solicitar_carnet: true, solicitar_carnet: true, solicitar_carnet_lote: true, view_verificar_carnet: true,
            view_vehiculos: true, edit_vehiculos: true,
            view_solicitudes_compra: true, crear_solicitudes_compra: true, aprobar_solicitudes_compra: true, edit_solicitudes_compra: true,
            view_compra_historial: true, view_compra_plantillas: true,
            view_solicitudes_combustible: true, crear_solicitudes_combustible: true, aprobar_solicitudes_combustible: true, edit_solicitudes_combustible: true,
            view_combustible_historial: true, view_combustible_plantillas: true,
            ver_previsualizacion_pdf: true, ver_historial_procesos_solicitudes: true,
            view_solicitudes_carnet: true, corregir_solicitudes_carnet: true, edit_solicitudes_carnet: true, reactivar_solicitudes: true,
            view_archivos: true, subir_archivos: true, edit_archivos: true,
            view_anuncios: true, crear_anuncios: true, edit_anuncios: true,
            ver_conteo_interacciones_anuncios: true, ver_detalle_interacciones_anuncios: true,
            view_noticias_ajustes: true, edit_noticias_banner: true,
            view_formularios: true, crear_formularios: true, edit_formularios: true, ver_todos_formularios: true,
            view_meritos: true, create_meritos: true, edit_meritos: true, delete_meritos: true,
            view_soporte: true, crear_soporte: true, view_soporte_seccional: true, view_soporte_historial: true, edit_soporte_estado: true,
            view_estadisticas_emergencias: true, config_estadisticas_emergencias: true,
            emergencias_usar_filtros: true, emergencias_export_pdf: true, emergencias_export_redes: true, emergencias_config_reporte: true, emergencias_config_api: true,
            personalizar_colores: true,
            edit_dashboard_builder: true
          };
        } else if (currentRole === 'instructor') {
          resolvedPerms = {
            ver_todas_seccionales: false,
            view_mi_perfil: true,
            ver_mi_carnet_digital: true,
            descargar_mi_carnet_digital: false,
            aprobar_cambios_perfil_socorrista: false,
            view_dashboard: true, view_socorristas: false, add_socorristas: false, edit_socorristas: false,
            subir_expediente_socorrista: false, ver_expediente_socorrista: false, descargar_expediente_socorrista: false,
            view_carnet: false, view_cursos: true, view_seccionales: false, edit_seccionales: false, import_seccionales_excel: false,
            view_config: false, view_activity: false, view_accesos: false, ver_personas_conectadas: false,
            view_directorio: true, edit_directorio: false, import_directorio_excel: false, ver_imagenes_socorristas: false, descargar_carnet: false, cambiar_estado_socorrista: false, assign_jdn_cargos: false, descargar_excel_socorristas: false, descargar_ficha_conoce_socorrista: false,
            view_solicitar_carnet: true, solicitar_carnet: true, solicitar_carnet_lote: false, view_verificar_carnet: true,
            view_vehiculos: true, edit_vehiculos: canEditVehiculosDefault,
            view_solicitudes_compra: true, crear_solicitudes_compra: true, aprobar_solicitudes_compra: false, edit_solicitudes_compra: false,
            view_compra_historial: true, view_compra_plantillas: false,
            view_solicitudes_combustible: true, crear_solicitudes_combustible: true, aprobar_solicitudes_combustible: false, edit_solicitudes_combustible: false,
            view_combustible_historial: true, view_combustible_plantillas: false,
            ver_previsualizacion_pdf: true, ver_historial_procesos_solicitudes: false,
            view_solicitudes_carnet: false, corregir_solicitudes_carnet: false, edit_solicitudes_carnet: false, reactivar_solicitudes: false,
            view_archivos: true, subir_archivos: canUploadFiles, edit_archivos: canUploadFiles,
            view_anuncios: true, crear_anuncios: false, edit_anuncios: false,
            ver_conteo_interacciones_anuncios: true, ver_detalle_interacciones_anuncios: false,
            view_noticias_ajustes: false, edit_noticias_banner: false,
            view_formularios: true, crear_formularios: false, edit_formularios: false,
            view_meritos: true, create_meritos: false, edit_meritos: false, delete_meritos: false,
            view_soporte: true, crear_soporte: true, view_soporte_seccional: false, view_soporte_historial: false, edit_soporte_estado: false,
            view_estadisticas_emergencias: false, config_estadisticas_emergencias: false,
            emergencias_usar_filtros: false, emergencias_export_pdf: false, emergencias_export_redes: false, emergencias_config_reporte: false, emergencias_config_api: false,
            personalizar_colores: false,
            edit_dashboard_builder: false
          };
        } else if (currentRole === 'director') {
          resolvedPerms = {
            ver_todas_seccionales: false,
            view_mi_perfil: true,
            ver_mi_carnet_digital: true,
            descargar_mi_carnet_digital: false,
            aprobar_cambios_perfil_socorrista: false,
            view_dashboard: true, view_socorristas: true, add_socorristas: false, edit_socorristas: true,
            subir_expediente_socorrista: true, ver_expediente_socorrista: true, descargar_expediente_socorrista: true,
            view_carnet: false, view_cursos: false, view_seccionales: false, edit_seccionales: false, import_seccionales_excel: false,
            view_config: false, view_activity: false, view_accesos: false, ver_personas_conectadas: false,
            view_directorio: true, edit_directorio: false, import_directorio_excel: false, ver_imagenes_socorristas: true, descargar_carnet: false, cambiar_estado_socorrista: false, assign_jdn_cargos: false, descargar_excel_socorristas: false, descargar_ficha_conoce_socorrista: false,
            view_solicitar_carnet: true, solicitar_carnet: true, solicitar_carnet_lote: true, view_verificar_carnet: true,
            view_vehiculos: true, edit_vehiculos: canEditVehiculosDefault,
            view_solicitudes_compra: true, crear_solicitudes_compra: true, aprobar_solicitudes_compra: false, edit_solicitudes_compra: false,
            view_compra_historial: true, view_compra_plantillas: false,
            view_solicitudes_combustible: true, crear_solicitudes_combustible: true, aprobar_solicitudes_combustible: false, edit_solicitudes_combustible: false,
            view_combustible_historial: true, view_combustible_plantillas: false,
            ver_previsualizacion_pdf: true, ver_historial_procesos_solicitudes: false,
            view_solicitudes_carnet: false, corregir_solicitudes_carnet: false, edit_solicitudes_carnet: false, reactivar_solicitudes: false,
            view_archivos: true, subir_archivos: canUploadFiles, edit_archivos: canUploadFiles,
            view_anuncios: true, crear_anuncios: false, edit_anuncios: false,
            ver_conteo_interacciones_anuncios: true, ver_detalle_interacciones_anuncios: false,
            view_noticias_ajustes: false, edit_noticias_banner: false,
            view_formularios: true, crear_formularios: false, edit_formularios: false,
            view_meritos: true, create_meritos: true, edit_meritos: true, delete_meritos: false,
            view_soporte: true, crear_soporte: true, view_soporte_seccional: false, view_soporte_historial: false, edit_soporte_estado: false,
            view_estadisticas_emergencias: true, config_estadisticas_emergencias: false,
            emergencias_usar_filtros: true, emergencias_export_pdf: true, emergencias_export_redes: true, emergencias_config_reporte: false, emergencias_config_api: false,
            personalizar_colores: false,
            edit_dashboard_builder: false
          };
        } else {
          resolvedPerms = {
            ver_todas_seccionales: false,
            view_mi_perfil: true,
            ver_mi_carnet_digital: true,
            descargar_mi_carnet_digital: false,
            aprobar_cambios_perfil_socorrista: false,
            view_dashboard: false, view_socorristas: false, add_socorristas: false, edit_socorristas: false,
            subir_expediente_socorrista: false, ver_expediente_socorrista: false, descargar_expediente_socorrista: false,
            view_carnet: false, view_cursos: false, view_seccionales: false, edit_seccionales: false, import_seccionales_excel: false,
            view_config: false, view_activity: false, view_accesos: false, ver_personas_conectadas: false,
            view_directorio: false, edit_directorio: false, import_directorio_excel: false, ver_imagenes_socorristas: false, descargar_carnet: false, cambiar_estado_socorrista: false, assign_jdn_cargos: false, descargar_excel_socorristas: false, descargar_ficha_conoce_socorrista: false,
            view_solicitar_carnet: false, solicitar_carnet: false, solicitar_carnet_lote: false, view_verificar_carnet: false,
            view_vehiculos: false, edit_vehiculos: false,
            view_solicitudes_compra: false, crear_solicitudes_compra: false, aprobar_solicitudes_compra: false, edit_solicitudes_compra: false,
            view_compra_historial: false, view_compra_plantillas: false,
            view_solicitudes_combustible: false, crear_solicitudes_combustible: false, aprobar_solicitudes_combustible: false, edit_solicitudes_combustible: false,
            view_combustible_historial: false, view_combustible_plantillas: false,
            ver_previsualizacion_pdf: false, ver_historial_procesos_solicitudes: false,
            view_solicitudes_carnet: false, corregir_solicitudes_carnet: false, edit_solicitudes_carnet: false, reactivar_solicitudes: false,
            view_archivos: false, subir_archivos: false, edit_archivos: false,
            view_anuncios: false, crear_anuncios: false, edit_anuncios: false,
            ver_conteo_interacciones_anuncios: true, ver_detalle_interacciones_anuncios: false,
            view_noticias_ajustes: false, edit_noticias_banner: false,
            view_formularios: false, crear_formularios: false, edit_formularios: false,
            view_meritos: false, create_meritos: false, edit_meritos: false, delete_meritos: false,
            view_soporte: true, crear_soporte: true, view_soporte_seccional: false, view_soporte_historial: false, edit_soporte_estado: false,
            view_estadisticas_emergencias: false, config_estadisticas_emergencias: false,
            emergencias_usar_filtros: false, emergencias_export_pdf: false, emergencias_export_redes: false, emergencias_config_reporte: false, emergencias_config_api: false,
            personalizar_colores: false,
            edit_dashboard_builder: false
          };
        }
      }

      // Merge individual custom overrides (only boolean keys into permissions map)
      const userCustomPerms: Record<string, any> = (roleData as any)?.custom_permissions || {};
      const finalMergedPerms: Record<string, boolean> = { ...resolvedPerms };

      Object.keys(userCustomPerms).forEach(key => {
        if (typeof userCustomPerms[key] === 'boolean') {
          finalMergedPerms[key] = userCustomPerms[key];
        }
      });

      // Keep paired edit/action keys synchronized when either is explicitly overridden
      if (typeof userCustomPerms.edit_anuncios === 'boolean' && typeof userCustomPerms.crear_anuncios !== 'boolean') {
        finalMergedPerms.crear_anuncios = userCustomPerms.edit_anuncios;
      } else if (typeof userCustomPerms.crear_anuncios === 'boolean' && typeof userCustomPerms.edit_anuncios !== 'boolean') {
        finalMergedPerms.edit_anuncios = userCustomPerms.crear_anuncios;
      }

      if (typeof userCustomPerms.edit_archivos === 'boolean' && typeof userCustomPerms.subir_archivos !== 'boolean') {
        finalMergedPerms.subir_archivos = userCustomPerms.edit_archivos;
      } else if (typeof userCustomPerms.subir_archivos === 'boolean' && typeof userCustomPerms.edit_archivos !== 'boolean') {
        finalMergedPerms.edit_archivos = userCustomPerms.subir_archivos;
      }

      if (typeof userCustomPerms.edit_formularios === 'boolean' && typeof userCustomPerms.crear_formularios !== 'boolean') {
        finalMergedPerms.crear_formularios = userCustomPerms.edit_formularios;
      } else if (typeof userCustomPerms.crear_formularios === 'boolean' && typeof userCustomPerms.edit_formularios !== 'boolean') {
        finalMergedPerms.edit_formularios = userCustomPerms.crear_formularios;
      }

      if (typeof userCustomPerms.edit_solicitudes_compra === 'boolean' && typeof userCustomPerms.aprobar_solicitudes_compra !== 'boolean') {
        finalMergedPerms.aprobar_solicitudes_compra = userCustomPerms.edit_solicitudes_compra;
      }
      if (typeof userCustomPerms.edit_solicitudes_combustible === 'boolean' && typeof userCustomPerms.aprobar_solicitudes_combustible !== 'boolean') {
        finalMergedPerms.aprobar_solicitudes_combustible = userCustomPerms.edit_solicitudes_combustible;
      }
      if (typeof userCustomPerms.edit_noticias_banner === 'boolean' && userCustomPerms.edit_noticias_banner && typeof userCustomPerms.view_noticias_ajustes !== 'boolean') {
        finalMergedPerms.view_noticias_ajustes = true;
      } else if (typeof userCustomPerms.view_noticias_ajustes === 'boolean' && !userCustomPerms.view_noticias_ajustes && typeof userCustomPerms.edit_noticias_banner !== 'boolean') {
        finalMergedPerms.edit_noticias_banner = false;
      }

      if (typeof userCustomPerms.edit_soporte_estado === 'boolean' && userCustomPerms.edit_soporte_estado && typeof userCustomPerms.view_soporte_historial !== 'boolean' && userCustomPerms._module_scopes?.soporte !== 'seccional') {
        finalMergedPerms.view_soporte_historial = true;
      } else if (typeof userCustomPerms.view_soporte_historial === 'boolean' && !userCustomPerms.view_soporte_historial && typeof userCustomPerms.edit_soporte_estado !== 'boolean' && userCustomPerms._module_scopes?.soporte !== 'seccional') {
        finalMergedPerms.edit_soporte_estado = false;
      }

      // Special check for can_upload_files column only when no explicit override denies it
      if ((roleData as any)?.can_upload_files && userCustomPerms.subir_archivos === undefined && userCustomPerms.edit_archivos === undefined) {
        finalMergedPerms.subir_archivos = true;
        finalMergedPerms.edit_archivos = true;
      }

      // Resolve per-seccional socorristas access
      const rawSecAccess = userCustomPerms._seccionales_socorristas;
      const parsedSecAccess: SeccionalesSocorristasConfig = {
        mode: rawSecAccess?.mode === 'all' || rawSecAccess?.mode === 'custom' ? rawSecAccess.mode : 'default',
        seccionales: rawSecAccess?.seccionales && typeof rawSecAccess.seccionales === 'object' ? rawSecAccess.seccionales : {},
      };

      if (parsedSecAccess.mode === 'all') {
        finalMergedPerms.view_socorristas = true;
        finalMergedPerms.ver_todas_seccionales = true;
      } else if (parsedSecAccess.mode === 'custom') {
        const entries = Object.values(parsedSecAccess.seccionales);
        const hasAnyAccess = entries.some(e => Boolean(e?.view || e?.add || e?.edit));
        const hasAnyAdd = entries.some(e => Boolean(e?.add));
        const hasAnyEdit = entries.some(e => Boolean(e?.edit));
        finalMergedPerms.view_socorristas = hasAnyAccess;
        finalMergedPerms.add_socorristas = hasAnyAdd;
        finalMergedPerms.edit_socorristas = hasAnyEdit;
      }

      // Resolve module scopes
      const rawScopes = userCustomPerms._module_scopes || {};
      const isAdmin = currentRole === 'admin';
      const defaultSoporteScope: ModuleScope = finalMergedPerms.view_soporte_historial
        ? 'global'
        : finalMergedPerms.view_soporte_seccional
        ? 'seccional'
        : finalMergedPerms.edit_soporte_estado
        ? 'global'
        : 'usuario';

      const roleCarnetScopeRaw = (permData?.permissions as any)?.alcance_solicitudes_carnet;
      const defaultCarnetScope: ModuleScope =
        roleCarnetScopeRaw === 'global' ||
        roleCarnetScopeRaw === 'seccional' ||
        roleCarnetScopeRaw === 'usuario'
          ? roleCarnetScopeRaw
          : finalMergedPerms.ver_todas_seccionales
          ? 'global'
          : currentRole === 'socorrista'
          ? 'usuario'
          : 'seccional';

      const resolvedScopes: Record<ScopedModuleKey, ModuleScope> = {
        formularios: isAdmin
          ? 'global'
          : (rawScopes.formularios || (finalMergedPerms.ver_todos_formularios ? 'global' : 'usuario')),
        solicitudes_combustible: isAdmin
          ? 'global'
          : (rawScopes.solicitudes_combustible || (finalMergedPerms.ver_todas_seccionales ? 'global' : 'usuario')),
        solicitudes_compra: isAdmin
          ? 'global'
          : (rawScopes.solicitudes_compra || (finalMergedPerms.ver_todas_seccionales ? 'global' : 'usuario')),
        solicitudes_carnet: isAdmin
          ? 'global'
          : (rawScopes.solicitudes_carnet === 'global' ||
             rawScopes.solicitudes_carnet === 'seccional' ||
             rawScopes.solicitudes_carnet === 'usuario'
              ? rawScopes.solicitudes_carnet
              : defaultCarnetScope),
        soporte: isAdmin
          ? 'global'
          : (rawScopes.soporte === 'global' || rawScopes.soporte === 'seccional' || rawScopes.soporte === 'usuario'
              ? rawScopes.soporte
              : defaultSoporteScope),
      };

      if (resolvedScopes.formularios === 'global') {
        finalMergedPerms.ver_todos_formularios = true;
      }
      if (resolvedScopes.soporte === 'global') {
        finalMergedPerms.view_soporte_historial = true;
      } else if (resolvedScopes.soporte === 'seccional') {
        finalMergedPerms.view_soporte_seccional = true;
      }

      // Resolve per-module selected seccionales
      const rawModSeccs = userCustomPerms._module_seccionales || {};
      const defaultSecArr = detectedSeccionalId ? [Number(detectedSeccionalId)] : [];
      const parseModSecArr = (val: any): number[] => {
        if (Array.isArray(val) && val.length > 0) {
          return Array.from(new Set(val.map(Number).filter((n) => !isNaN(n) && n > 0)));
        }
        return defaultSecArr;
      };
      const resolvedModSeccs: Record<ScopedModuleKey, number[]> = {
        formularios: parseModSecArr(rawModSeccs.formularios),
        solicitudes_combustible: parseModSecArr(rawModSeccs.solicitudes_combustible),
        solicitudes_compra: parseModSecArr(rawModSeccs.solicitudes_compra),
        solicitudes_carnet: parseModSecArr(rawModSeccs.solicitudes_carnet),
        soporte: parseModSecArr(rawModSeccs.soporte),
      };

      // Resolve per-module creation scopes (global vs single locked seccional) for combustible & compra
      const rawCreateScopes = userCustomPerms._create_scopes || {};
      const resolvedCreateScopes: Record<CreateSolicitudModuleKey, CreateSolicitudScope> = {
        solicitudes_combustible: isAdmin
          ? 'global'
          : (rawCreateScopes.solicitudes_combustible === 'global' || rawCreateScopes.solicitudes_combustible === 'seccional'
              ? rawCreateScopes.solicitudes_combustible
              : (resolvedScopes.solicitudes_combustible === 'global' || finalMergedPerms.ver_todas_seccionales ? 'global' : 'seccional')),
        solicitudes_compra: isAdmin
          ? 'global'
          : (rawCreateScopes.solicitudes_compra === 'global' || rawCreateScopes.solicitudes_compra === 'seccional'
              ? rawCreateScopes.solicitudes_compra
              : (resolvedScopes.solicitudes_compra === 'global' || finalMergedPerms.ver_todas_seccionales ? 'global' : 'seccional')),
      };

      const rawCreateSeccs = userCustomPerms._create_seccionales || {};
      const parseCreateSec = (val: any, modSecList: number[]): number | null => {
        const parsed = Number(val);
        if (!isNaN(parsed) && parsed > 0) return parsed;
        if (detectedSeccionalId) return Number(detectedSeccionalId);
        if (modSecList.length === 1) return modSecList[0];
        return null;
      };
      const resolvedCreateSeccs: Record<CreateSolicitudModuleKey, number | null> = {
        solicitudes_combustible: parseCreateSec(rawCreateSeccs.solicitudes_combustible, resolvedModSeccs.solicitudes_combustible),
        solicitudes_compra: parseCreateSec(rawCreateSeccs.solicitudes_compra, resolvedModSeccs.solicitudes_compra),
      };

      const rawExtraSolicitudes = userCustomPerms._extra_solicitudes_en_proceso || {};
      const parseExtraQuota = (val: any): number => {
        if (val === undefined || val === null || val === '') return 0;
        const parsed = Number(val);
        if (!Number.isFinite(parsed)) return 0;
        if (parsed < 0) return -1;
        return Math.min(99, Math.floor(parsed));
      };
      const resolvedExtraSolicitudes: Record<CreateSolicitudModuleKey, number> = {
        solicitudes_combustible: parseExtraQuota(rawExtraSolicitudes.solicitudes_combustible),
        solicitudes_compra: parseExtraQuota(rawExtraSolicitudes.solicitudes_compra),
      };

      setPermissions(finalMergedPerms);
      setCustomPermissions(userCustomPerms);
      setSeccionalesSocorristasAccess(parsedSecAccess);
      setModuleScopes(resolvedScopes);
      setModuleSeccionales(resolvedModSeccs);
      setCreateSolicitudScopes(resolvedCreateScopes);
      setCreateSolicitudSeccionales(resolvedCreateSeccs);
      setExtraSolicitudesEnProceso(resolvedExtraSolicitudes);

    } catch (error) {
      console.error('Error in fetchUserRoleAndPermissions:', error);
    } finally {
      setLoading(false);
    }
  };

  const getModuleScope = (mod: ScopedModuleKey): ModuleScope => {
    if (role === 'admin') return 'global';
    return moduleScopes[mod] || 'usuario';
  };

  const getModuleSeccionalIds = (mod: ScopedModuleKey): number[] => {
    return moduleSeccionales[mod] || [];
  };

  const getCreateSolicitudScope = (mod: CreateSolicitudModuleKey): CreateSolicitudScope => {
    if (role === 'admin') return 'global';
    return createSolicitudScopes[mod] || 'seccional';
  };

  const getCreateSolicitudSeccionalId = (mod: CreateSolicitudModuleKey): number | null => {
    if (role === 'admin') return null;
    return createSolicitudSeccionales[mod] ?? userSeccionalId ?? null;
  };

  const getExtraSolicitudesEnProceso = (mod: CreateSolicitudModuleKey): number => {
    const val = extraSolicitudesEnProceso[mod];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    return 0;
  };

  const canAccessSeccionalSocorristas = (
    seccionalId: number | null | undefined,
    action: 'view' | 'add' | 'edit'
  ): boolean => {
    if (role === 'admin') return true;

    const { mode, seccionales } = seccionalesSocorristasAccess;
    if (mode === 'all') {
      if (action === 'view') return true;
      if (action === 'add') return Boolean(permissions.add_socorristas || permissions.edit_socorristas);
      return Boolean(permissions.edit_socorristas);
    }

    if (mode === 'custom') {
      if (!seccionalId) {
        // Check if user has this action on any seccional
        return Object.values(seccionales).some(p => Boolean(p?.[action] || (action === 'view' && (p?.add || p?.edit))));
      }
      const p = seccionales[Number(seccionalId)];
      if (!p) return false;
      if (action === 'view') return Boolean(p.view || p.add || p.edit);
      if (action === 'add') return Boolean(p.add);
      return Boolean(p.edit);
    }

    // mode === 'default'
    const hasActionPerm =
      action === 'view'
        ? Boolean(permissions.view_socorristas)
        : action === 'add'
        ? Boolean(permissions.add_socorristas || permissions.edit_socorristas)
        : Boolean(permissions.edit_socorristas);

    if (!hasActionPerm) return false;
    if (permissions.ver_todas_seccionales) return true;
    const ownSec = directorSeccionalId || userSeccionalId;
    if (!seccionalId || !ownSec) return true;
    return Number(seccionalId) === Number(ownSec);
  };

  const getAllowedSocorristaSeccionalIds = (): number[] | 'all' => {
    if (role === 'admin') return 'all';
    if (seccionalesSocorristasAccess.mode === 'all') return 'all';
    if (seccionalesSocorristasAccess.mode === 'custom') {
      return Object.entries(seccionalesSocorristasAccess.seccionales)
        .filter(([, p]) => Boolean(p?.view || p?.add || p?.edit))
        .map(([id]) => Number(id));
    }
    if (permissions.ver_todas_seccionales) return 'all';
    const ownSec = directorSeccionalId || userSeccionalId;
    return ownSec ? [Number(ownSec)] : [];
  };

  const getAddAllowedSocorristaSeccionalIds = (): number[] | 'all' => {
    if (role === 'admin') return 'all';
    if (seccionalesSocorristasAccess.mode === 'all') {
      return permissions.add_socorristas || permissions.edit_socorristas ? 'all' : [];
    }
    if (seccionalesSocorristasAccess.mode === 'custom') {
      return Object.entries(seccionalesSocorristasAccess.seccionales)
        .filter(([, p]) => Boolean(p?.add))
        .map(([id]) => Number(id));
    }
    if (!permissions.add_socorristas && !permissions.edit_socorristas) return [];
    if (permissions.ver_todas_seccionales) return 'all';
    const ownSec = directorSeccionalId || userSeccionalId;
    return ownSec ? [Number(ownSec)] : [];
  };

  const canAddAnySocorrista = (() => {
    if (role === 'admin') return true;
    const allowed = getAddAllowedSocorristaSeccionalIds();
    return allowed === 'all' || allowed.length > 0;
  })();

  const refreshUserPermissions = async () => {
    if (user?.id) {
      await fetchUserRoleAndPermissions(user.id);
    }
  };

  const signOut = async () => {
    try {
      if (user?.id) {
        await logActivity('Cerró sesión', 'Sesión', user.id, {
          rol: role || 'usuario',
        });
      }
      try {
        sessionStorage.removeItem('cvs_last_login_logged_uid');
      } catch {}
      await supabase.auth.signOut();
    } catch (error) {
      console.error('Error signing out:', error);
    }
  };

  const isSocorristaInactivo = Boolean(
    user &&
    user.email !== 'christopher.snap@gmail.com' &&
    role !== 'admin' &&
    socorristaId &&
    socorristaEstado &&
    socorristaEstado.trim().toLowerCase() !== 'activo'
  );

  return (
    <AuthContext.Provider value={{ 
      user, 
      userName, 
      role, 
      tipoCuenta,
      socorristaId, 
      socorristaCarnet,
      socorristaEstado,
      isSocorristaInactivo,
      permissions, 
      customPermissions,
      moduleScopes,
      moduleSeccionales,
      createSolicitudScopes,
      createSolicitudSeccionales,
      extraSolicitudesEnProceso,
      seccionalesSocorristasAccess,
      canAddAnySocorrista,
      getModuleScope,
      getModuleSeccionalIds,
      getCreateSolicitudScope,
      getCreateSolicitudSeccionalId,
      getExtraSolicitudesEnProceso,
      canAccessSeccionalSocorristas,
      getAllowedSocorristaSeccionalIds,
      getAddAllowedSocorristaSeccionalIds,
      watermarkEnabled, 
      requiresPasswordReset, 
      directorSeccionalId, 
      userSeccionalId, 
      userSeccionalNombre, 
      allowSeccionalEditVehiculos, 
      loading, 
      signOut,
      refreshUserPermissions
    }}>
      {children}
    </AuthContext.Provider>
  );
};
