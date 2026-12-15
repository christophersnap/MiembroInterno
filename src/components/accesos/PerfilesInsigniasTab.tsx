import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
  Eye,
  Award,
  Users,
  Save,
  RotateCcw,
  Search,
  Check,
  AlertTriangle,
  Palette,
  Globe,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { logActivity } from '../../lib/logger';
import {
  BADGE_COLOR_SWATCHES,
  BADGE_FIELD_VISIBILITY_GROUPS,
  BADGE_ICON_OPTIONS,
  BADGE_STYLE_OPTIONS,
  BadgeFieldVisibilityConfig,
  BadgeIconKey,
  BadgeId,
  BadgeStyleVariant,
  DEFAULT_BADGE_CAMPOS_VISIBLES,
  DEFAULT_INSIGNIAS_CATALOG,
  DEFAULT_PEER_VISIBILITY,
  PEER_VISIBILITY_GROUPS,
  PeerProfileVisibilityConfig,
  VerificationBadgeDefinition,
  fetchAllSocorristasInsigniasMap,
  fetchSocorristaProfileSettings,
  saveSocorristaInsignias,
  saveSocorristaProfileSettings,
} from '../../lib/perfilSocialConfig';
import VerificationBadgesList, {
  BadgeGlyph,
  VerificationBadgeItem,
} from '../socorristas/VerificationBadgesList';

interface PerfilesInsigniasTabProps {
  seccionales: { id: number; nombre: string }[];
  onNotify: (text: string, type?: 'success' | 'error') => void;
}

type SubSection = 'visibilidad' | 'insignias' | 'asignar';

export default function PerfilesInsigniasTab({
  seccionales,
  onNotify,
}: PerfilesInsigniasTabProps) {
  const [subTab, setSubTab] = useState<SubSection>('visibilidad');
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);

  const [visibility, setVisibility] = useState<PeerProfileVisibilityConfig>({
    ...DEFAULT_PEER_VISIBILITY,
  });
  const [catalog, setCatalog] = useState<VerificationBadgeDefinition[]>(
    DEFAULT_INSIGNIAS_CATALOG.map((b) => ({ ...b }))
  );

  // Asignación de insignias a socorristas
  const [socorristas, setSocorristas] = useState<any[]>([]);
  const [insigniasMap, setInsigniasMap] = useState<Record<number, BadgeId[]>>({});
  const [savingSocId, setSavingSocId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSeccional, setFilterSeccional] = useState('todas');
  const [filterBadge, setFilterBadge] = useState<string>('todos');
  const [editingFieldsBadgeId, setEditingFieldsBadgeId] = useState<BadgeId | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsRes, badgesMapRes, socRes] = await Promise.all([
        fetchSocorristaProfileSettings(),
        fetchAllSocorristasInsigniasMap(),
        supabase
          .from('socorristas')
          .select(
            'id, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, carnet, foto_url, estado, seccional_id, cargo_institucional, seccionales(nombre)'
          )
          .order('primer_nombre', { ascending: true })
          .limit(1500),
      ]);

      setVisibility(settingsRes.settings.peer_visibility);
      setCatalog(settingsRes.settings.insignias_catalog);
      setInsigniasMap(badgesMapRes.map);
      setTableMissing(settingsRes.tableMissing || badgesMapRes.tableMissing);

      if (!socRes.error && Array.isArray(socRes.data)) {
        setSocorristas(
          socRes.data.map((s: any) => ({
            ...s,
            seccional_nombre: Array.isArray(s.seccionales)
              ? s.seccionales[0]?.nombre || 'Sin seccional'
              : s.seccionales?.nombre || 'Sin seccional',
          }))
        );
      }
    } catch (err) {
      console.error('Error cargando Perfiles e Insignias:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await saveSocorristaProfileSettings({
        peer_visibility: visibility,
        insignias_catalog: catalog,
      });
      if (!res.ok) {
        onNotify(res.error || 'No se pudo guardar la configuración.', 'error');
        return;
      }
      await logActivity(
        'Actualizó visibilidad de perfiles e insignias de socorristas',
        'Accesos',
        'perfiles_insignias'
      );
      onNotify(
        'Configuración de perfiles entre socorristas e insignias guardada correctamente.',
        'success'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const applyVisibilityPreset = (preset: 'estricto' | 'equilibrado' | 'completo') => {
    if (preset === 'estricto') {
      setVisibility({
        directorio_seccional_habilitado: true,
        foto_perfil: true,
        carnet_numero: true,
        seccional: true,
        cargo_institucional: true,
        cargo_administrativo: true,
        especialidades: true,
        estado: true,
        fecha_ingreso: false,
        dui: false,
        sexo: false,
        estado_civil: false,
        fecha_nacimiento: false,
        telefono: false,
        email: false,
        direccion: false,
        tipo_sangre: false,
        licencia_vehiculo: false,
        licencia_moto: false,
        motorista_autorizado: false,
        contactos_emergencia: false,
        profesion_trabajo: false,
        salud_medica: false,
        tallas_uniforme: false,
        cursos: false,
        meritos: true,
        carnet_digital: false,
        insignias: true,
      });
    } else if (preset === 'equilibrado') {
      setVisibility({ ...DEFAULT_PEER_VISIBILITY });
    } else {
      setVisibility({
        directorio_seccional_habilitado: true,
        foto_perfil: true,
        carnet_numero: true,
        seccional: true,
        cargo_institucional: true,
        cargo_administrativo: true,
        especialidades: true,
        estado: true,
        fecha_ingreso: true,
        dui: false,
        sexo: true,
        estado_civil: false,
        fecha_nacimiento: true,
        telefono: true,
        email: true,
        direccion: false,
        tipo_sangre: true,
        licencia_vehiculo: true,
        licencia_moto: true,
        motorista_autorizado: true,
        contactos_emergencia: false,
        profesion_trabajo: true,
        salud_medica: false,
        tallas_uniforme: false,
        cursos: true,
        meritos: true,
        carnet_digital: true,
        insignias: true,
      });
    }
  };

  const updateBadgeField = <K extends keyof VerificationBadgeDefinition>(
    id: BadgeId,
    key: K,
    value: VerificationBadgeDefinition[K]
  ) => {
    setCatalog((prev) =>
      prev.map((b) => (b.id === id ? { ...b, [key]: value } : b))
    );
  };

  const toggleBadgeVisibleField = (
    badgeId: BadgeId,
    fieldKey: keyof BadgeFieldVisibilityConfig
  ) => {
    setCatalog((prev) =>
      prev.map((b) =>
        b.id === badgeId
          ? {
              ...b,
              campos_visibles: {
                ...b.campos_visibles,
                [fieldKey]: !b.campos_visibles[fieldKey],
              },
            }
          : b
      )
    );
  };

  const applyBadgeFieldPreset = (
    badgeId: BadgeId,
    preset: 'institucional' | 'contacto' | 'minimo'
  ) => {
    const next: BadgeFieldVisibilityConfig =
      preset === 'minimo'
        ? {
            ...DEFAULT_BADGE_CAMPOS_VISIBLES,
            fecha_ingreso: false,
            cursos: false,
            meritos: false,
          }
        : preset === 'contacto'
        ? {
            ...DEFAULT_BADGE_CAMPOS_VISIBLES,
            telefono: true,
            email: true,
            tipo_sangre: true,
          }
        : { ...DEFAULT_BADGE_CAMPOS_VISIBLES };

    updateBadgeField(badgeId, 'campos_visibles', next);
  };

  const editingFieldsBadge = useMemo(
    () => catalog.find((b) => b.id === editingFieldsBadgeId) || null,
    [catalog, editingFieldsBadgeId]
  );

  const handleToggleBadgeForSocorrista = async (socorristaRow: any, badgeId: BadgeId) => {
    const sid = Number(socorristaRow.id);
    const current = insigniasMap[sid] || [];
    const next: BadgeId[] = current.includes(badgeId)
      ? current.filter((id) => id !== badgeId)
      : [...current, badgeId];

    // Actualización optimista
    setInsigniasMap((prev) => ({ ...prev, [sid]: next }));
    setSavingSocId(sid);

    try {
      const res = await saveSocorristaInsignias(sid, next);
      if (!res.ok) {
        // Revertir si falla
        setInsigniasMap((prev) => ({ ...prev, [sid]: current }));
        onNotify(res.error || 'No se pudo actualizar la insignia del socorrista.', 'error');
        return;
      }

      const fullName = [socorristaRow.primer_nombre, socorristaRow.primer_apellido]
        .filter(Boolean)
        .join(' ');
      await logActivity('Actualizó insignias de socorrista', 'Socorristas', String(sid), {
        nombre: fullName,
        carnet: socorristaRow.carnet,
        insignias: next,
      });
    } finally {
      setSavingSocId(null);
    }
  };

  const filteredSocorristas = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return socorristas.filter((s) => {
      if (filterSeccional !== 'todas' && String(s.seccional_id) !== filterSeccional) {
        return false;
      }
      const assigned = insigniasMap[Number(s.id)] || [];
      if (filterBadge === 'con_insignia' && assigned.length === 0) return false;
      if (filterBadge === 'sin_insignia' && assigned.length > 0) return false;
      if (filterBadge.startsWith('badge_') && !assigned.includes(filterBadge as BadgeId)) {
        return false;
      }
      if (!q) return true;
      const fullName = [
        s.primer_nombre,
        s.segundo_nombre,
        s.primer_apellido,
        s.segundo_apellido,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return (
        fullName.includes(q) ||
        String(s.carnet || '').toLowerCase().includes(q) ||
        String(s.seccional_nombre || '').toLowerCase().includes(q)
      );
    });
  }, [socorristas, searchTerm, filterSeccional, filterBadge, insigniasMap]);

  const totalAssignedUsers = useMemo(
    () => Object.values(insigniasMap).filter((arr) => arr.length > 0).length,
    [insigniasMap]
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-16 bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
        <div className="h-72 bg-white rounded-2xl border border-slate-200/80 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {tableMissing && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3 text-xs text-amber-950">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Migración SQL 66 pendiente en Supabase</p>
            <p className="mt-0.5 text-amber-900">
              Ejecuta <strong className="font-mono">66_visibilidad_perfiles_e_insignias.sql</strong> en el SQL Editor de Supabase para habilitar la tabla de insignias y el filtrado seguro de perfiles entre socorristas.
            </p>
          </div>
        </div>
      )}

      {/* Encabezado de sub-pestañas + Guardar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setSubTab('visibilidad')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'visibilidad'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Visibilidad entre Socorristas</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('insignias')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'insignias'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            <span>5 Tipos de Insignias</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('asignar')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              subTab === 'asignar'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Asignar Insignias ({totalAssignedUsers})</span>
          </button>
        </div>

        {(subTab === 'visibilidad' || subTab === 'insignias') && (
          <div className="flex items-center gap-2 self-end lg:self-auto">
            <button
              type="button"
              onClick={() => {
                if (subTab === 'visibilidad') {
                  setVisibility({ ...DEFAULT_PEER_VISIBILITY });
                } else {
                  setCatalog(DEFAULT_INSIGNIAS_CATALOG.map((b) => ({ ...b })));
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restablecer</span>
            </button>
            <button
              type="button"
              disabled={savingSettings}
              onClick={handleSaveSettings}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingSettings ? 'Guardando...' : 'Guardar configuración'}</span>
            </button>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* SUB-TAB 1: VISIBILIDAD DE PERFILES ENTRE SOCORRISTAS              */}
      {/* ================================================================= */}
      {subTab === 'visibilidad' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                ¿Qué pueden ver los socorristas en el perfil de sus compañeros de seccional?
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Activa o desactiva cada campo individual (incluyendo DUI, licencias, teléfono, salud y datos personales). Todo lo desactivado se filtra también desde la base de datos.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => applyVisibilityPreset('estricto')}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                Solo básico
              </button>
              <button
                type="button"
                onClick={() => applyVisibilityPreset('equilibrado')}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                Recomendado
              </button>
              <button
                type="button"
                onClick={() => applyVisibilityPreset('completo')}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                Amplio
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {PEER_VISIBILITY_GROUPS.map((group) => (
              <section
                key={group.title}
                className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden"
              >
                <div className="px-5 py-3.5 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900">{group.title}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{group.description}</p>
                </div>

                <div className="divide-y divide-slate-100">
                  {group.fields.map((field) => {
                    const checked = Boolean(visibility[field.key]);
                    return (
                      <label
                        key={field.key}
                        className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900">{field.label}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                            {field.hint}
                          </p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          onClick={() =>
                            setVisibility((prev) => ({
                              ...prev,
                              [field.key]: !prev[field.key],
                            }))
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                            checked ? 'bg-emerald-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform mt-0.5 ${
                              checked ? 'translate-x-5.5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </label>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 2: 5 TIPOS DE INSIGNIAS PERSONALIZABLES                   */}
      {/* ================================================================= */}
      {subTab === 'insignias' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
            <h2 className="text-sm font-bold text-slate-900">
              Catálogo de 5 Insignias de Verificación Institucional
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Personaliza el nombre, color, estilo visual, icono y el texto emergente que verán los usuarios al pasar el mouse sobre cada insignia. Luego asígnalas desde la pestaña «Asignar Insignias».
            </p>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {catalog.map((badge, index) => (
              <article
                key={badge.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4"
              >
                {/* Cabecera + Vista previa en vivo */}
                <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-100">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-slate-400">
                      Insignia {index + 1} de 5
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 truncate">
                        Juan Carlos Pérez
                      </span>
                      <VerificationBadgeItem badge={badge} size="md" />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Pasa el mouse sobre la insignia para probar el texto emergente
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
                    <span>{badge.enabled ? 'Activa' : 'Oculta'}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={badge.enabled}
                      onClick={() => updateBadgeField(badge.id, 'enabled', !badge.enabled)}
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                        badge.enabled ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform mt-0.5 ${
                          badge.enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </label>
                </div>

                {/* Nombre + Texto al pasar el mouse */}
                <div className="grid grid-cols-1 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Nombre de la insignia
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={badge.nombre}
                      onChange={(e) => updateBadgeField(badge.id, 'nombre', e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Texto al pasar el mouse (Tooltip)
                    </label>
                    <input
                      type="text"
                      maxLength={180}
                      value={badge.tooltip}
                      onChange={(e) => updateBadgeField(badge.id, 'tooltip', e.target.value)}
                      placeholder="Ej. Socorrista verificado por Junta Directiva Nacional"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    />
                  </div>
                </div>

                {/* Color */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-slate-400" />
                      Color principal
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={badge.color}
                        onChange={(e) => updateBadgeField(badge.id, 'color', e.target.value)}
                        className="w-7 h-7 rounded-lg border border-slate-200 cursor-pointer bg-transparent"
                        title="Elegir color personalizado"
                      />
                      <span className="font-mono text-[11px] text-slate-500 uppercase">
                        {badge.color}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {BADGE_COLOR_SWATCHES.map((sw) => {
                      const selected = badge.color.toLowerCase() === sw.hex.toLowerCase();
                      return (
                        <button
                          key={sw.hex}
                          type="button"
                          title={sw.label}
                          onClick={() => updateBadgeField(badge.id, 'color', sw.hex)}
                          style={{ backgroundColor: sw.hex }}
                          className={`w-6 h-6 rounded-full cursor-pointer transition-transform hover:scale-110 flex items-center justify-center ${
                            selected ? 'ring-2 ring-offset-2 ring-slate-900' : ''
                          }`}
                        >
                          {selected && <Check className="w-3 h-3 text-white" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Estilo e Icono */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Estilo visual
                    </label>
                    <select
                      value={badge.estilo}
                      onChange={(e) =>
                        updateBadgeField(badge.id, 'estilo', e.target.value as BadgeStyleVariant)
                      }
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
                    >
                      {BADGE_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Icono de la insignia
                    </label>
                    <div className="flex items-center gap-1.5">
                      {BADGE_ICON_OPTIONS.map((opt) => {
                        const active = badge.icono === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            title={opt.label}
                            onClick={() => updateBadgeField(badge.id, 'icono', opt.id as BadgeIconKey)}
                            className={`flex-1 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                              active
                                ? 'bg-slate-100 border-slate-900 ring-1 ring-slate-900'
                                : 'bg-white border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <BadgeGlyph
                              icono={opt.id}
                              color={active ? badge.color : '#64748b'}
                              estilo={active ? badge.estilo : 'outline'}
                              className="w-5 h-5"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Visibilidad institucional para otros usuarios */}
                <div className="pt-3.5 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>Visible para otros usuarios</span>
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                        Permite que quienes portan esta insignia sean identificables por otros usuarios (incluso de otras seccionales).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={badge.visible_otros_usuarios}
                      onClick={() =>
                        updateBadgeField(
                          badge.id,
                          'visible_otros_usuarios',
                          !badge.visible_otros_usuarios
                        )
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                        badge.visible_otros_usuarios ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform mt-0.5 ${
                          badge.visible_otros_usuarios ? 'translate-x-5.5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  {badge.visible_otros_usuarios && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-2.5">
                      <p className="text-[11px] font-semibold text-slate-600">
                        ¿Dónde pueden aparecer los elementos con esta insignia?
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white border border-slate-200 cursor-pointer text-xs font-semibold text-slate-800 hover:border-slate-300">
                          <input
                            type="checkbox"
                            checked={badge.mostrar_en_mi_seccional}
                            onChange={(e) =>
                              updateBadgeField(badge.id, 'mostrar_en_mi_seccional', e.target.checked)
                            }
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <span>En «Mi Seccional»</span>
                        </label>
                        <label className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white border border-slate-200 cursor-pointer text-xs font-semibold text-slate-800 hover:border-slate-300">
                          <input
                            type="checkbox"
                            checked={badge.mostrar_en_socorristas}
                            onChange={(e) =>
                              updateBadgeField(badge.id, 'mostrar_en_socorristas', e.target.checked)
                            }
                            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <span>En «Socorristas»</span>
                        </label>
                      </div>

                      <div className="pt-1 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {
                            Object.values(badge.campos_visibles || {}).filter(Boolean).length
                          }{' '}
                          de {Object.keys(DEFAULT_BADGE_CAMPOS_VISIBLES).length} campos visibles
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditingFieldsBadgeId(badge.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Configurar información visible</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 3: ASIGNAR INSIGNIAS A SOCORRISTAS                        */}
      {/* ================================================================= */}
      {subTab === 'asignar' && (
        <div className="space-y-4">
          {/* Barra de filtros */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar socorrista por nombre, carnet o seccional..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-slate-900 outline-none"
              />
            </div>

            <select
              value={filterSeccional}
              onChange={(e) => setFilterSeccional(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none"
            >
              <option value="todas">Todas las seccionales</option>
              {seccionales.map((sec) => (
                <option key={sec.id} value={String(sec.id)}>
                  {sec.nombre}
                </option>
              ))}
            </select>

            <select
              value={filterBadge}
              onChange={(e) => setFilterBadge(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none"
            >
              <option value="todos">Todos los elementos ({socorristas.length})</option>
              <option value="con_insignia">Con alguna insignia ({totalAssignedUsers})</option>
              <option value="sin_insignia">Sin insignias</option>
              {catalog.map((b) => (
                <option key={b.id} value={b.id}>
                  Solo: {b.nombre}
                </option>
              ))}
            </select>
          </div>

          {/* Tabla limpia de asignación */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-xs">
                <thead className="bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <tr>
                    <th className="py-3 px-4 text-left">Socorrista</th>
                    <th className="py-3 px-4 text-left">Seccional</th>
                    <th className="py-3 px-4 text-left">Insignias asignadas (clic para activar/quitar)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSocorristas.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-12 px-4 text-center text-slate-400">
                        No se encontraron socorristas con ese criterio.
                      </td>
                    </tr>
                  ) : (
                    filteredSocorristas.slice(0, 120).map((soc) => {
                      const sid = Number(soc.id);
                      const assigned = insigniasMap[sid] || [];
                      const fullName = [
                        soc.primer_nombre,
                        soc.segundo_nombre,
                        soc.primer_apellido,
                        soc.segundo_apellido,
                      ]
                        .filter(Boolean)
                        .join(' ');
                      const initials =
                        [soc.primer_nombre?.[0], soc.primer_apellido?.[0]]
                          .filter(Boolean)
                          .join('')
                          .toUpperCase() || 'CV';

                      return (
                        <tr key={sid} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3 min-w-[210px]">
                              {soc.foto_url ? (
                                <img
                                  src={soc.foto_url}
                                  alt={fullName}
                                  referrerPolicy="no-referrer"
                                  className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-800 font-bold text-xs flex items-center justify-center shrink-0">
                                  {initials}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-slate-900 truncate">
                                    {fullName}
                                  </span>
                                  <VerificationBadgesList
                                    assignedIds={assigned}
                                    catalog={catalog}
                                    size="sm"
                                  />
                                </div>
                                <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                                  {soc.carnet || 'Sin carnet'} · {soc.estado || 'Activo'}
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                            {soc.seccional_nombre}
                          </td>

                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {catalog.map((badge) => {
                                const isAssigned = assigned.includes(badge.id);
                                return (
                                  <button
                                    key={badge.id}
                                    type="button"
                                    disabled={savingSocId === sid}
                                    onClick={() => handleToggleBadgeForSocorrista(soc, badge.id)}
                                    title={`${isAssigned ? 'Quitar' : 'Asignar'}: ${badge.nombre}`}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                                      isAssigned
                                        ? 'bg-slate-900 border-slate-900 text-white shadow-2xs'
                                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-400 hover:text-slate-900'
                                    }`}
                                  >
                                    <BadgeGlyph
                                      icono={badge.icono}
                                      color={isAssigned ? badge.color : '#94a3b8'}
                                      estilo={isAssigned ? badge.estilo : 'outline'}
                                      className="w-4 h-4 shrink-0"
                                    />
                                    <span className="max-w-[130px] truncate">{badge.nombre}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {filteredSocorristas.length > 120 && (
              <div className="px-4 py-2.5 border-t border-slate-100 text-[11px] text-slate-400 text-center">
                Mostrando los primeros 120 resultados de {filteredSocorristas.length}. Usa el buscador o filtro de seccional para encontrar un elemento específico.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: CONFIGURAR QUÉ INFORMACIÓN SE VE DE UNA INSIGNIA           */}
      {/* ================================================================= */}
      {editingFieldsBadge && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingFieldsBadgeId(null)}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <BadgeGlyph
                  icono={editingFieldsBadge.icono}
                  color={editingFieldsBadge.color}
                  estilo={editingFieldsBadge.estilo}
                  className="w-6 h-6 shrink-0"
                />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    Información visible para: {editingFieldsBadge.nombre}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Activa o desactiva cada dato que podrán ver otros usuarios al abrir el perfil de un elemento con esta insignia.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingFieldsBadgeId(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                {
                  Object.values(editingFieldsBadge.campos_visibles || {}).filter(Boolean).length
                }{' '}
                de {Object.keys(DEFAULT_BADGE_CAMPOS_VISIBLES).length} campos activados
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyBadgeFieldPreset(editingFieldsBadge.id, 'minimo')}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  Solo básico
                </button>
                <button
                  type="button"
                  onClick={() => applyBadgeFieldPreset(editingFieldsBadge.id, 'institucional')}
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-800 cursor-pointer"
                >
                  Institucional
                </button>
                <button
                  type="button"
                  onClick={() => applyBadgeFieldPreset(editingFieldsBadge.id, 'contacto')}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  Con contacto
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {BADGE_FIELD_VISIBILITY_GROUPS.map((group) => (
                  <section
                    key={group.title}
                    className="rounded-2xl border border-slate-200/80 overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100">
                      <h4 className="text-xs font-bold text-slate-900">{group.title}</h4>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {group.fields.map((field) => {
                        const checked = Boolean(editingFieldsBadge.campos_visibles?.[field.key]);
                        return (
                          <label
                            key={field.key}
                            className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-800 leading-snug">
                                {field.label}
                              </p>
                              <p className="text-[11px] text-slate-400 leading-snug">
                                {field.hint}
                              </p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={checked}
                              onClick={() =>
                                toggleBadgeVisibleField(editingFieldsBadge.id, field.key)
                              }
                              className={`relative inline-flex h-5 w-9.5 shrink-0 rounded-full transition-colors cursor-pointer ${
                                checked ? 'bg-emerald-600' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform mt-0.5 ${
                                  checked ? 'translate-x-5' : 'translate-x-0.5'
                                }`}
                              />
                            </button>
                          </label>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500">
                Recuerda pulsar <strong>Guardar configuración</strong> al finalizar tus cambios.
              </p>
              <button
                type="button"
                onClick={() => setEditingFieldsBadgeId(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-semibold cursor-pointer"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
