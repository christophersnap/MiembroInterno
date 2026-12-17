import React, { useState, useEffect, useMemo } from 'react';
import {
  Award,
  Plus,
  Search,
  Calendar,
  Users,
  Building2,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertCircle,
  X,
  Medal,
  Link as LinkIcon,
  ExternalLink,
  Globe,
  MapPin,
  UserCheck,
  UserPlus,
  Eye,
  ShieldCheck,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  Merito,
  SocorristaAsignadoMerito,
  MiembroNoRegistradoMerito,
  MeritoEnlace,
  CATEGORIAS_MERITO,
} from '../types/merito';
import { useAuth } from '../contexts/AuthContext';
import { logActivity } from '../lib/logger';
import { getElSalvadorDateString, getElSalvadorIsoTimestamp } from '../utils/dateUtils';
import SmartStorageImage from '../components/common/SmartStorageImage';

interface SocorristaOption {
  id: number;
  carnet: string;
  nombreCompleto: string;
  seccional_nombre: string;
  foto_url: string | null;
  estado: string;
}

function getInitials(name?: string): string {
  return String(name || 'CV')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

export default function Meritos() {
  const { role, permissions } = useAuth();
  const isAdmin = role === 'admin' || role === 'superadmin';
  const canCreateMeritos = isAdmin || Boolean(permissions?.create_meritos ?? permissions?.edit_meritos);
  const canEditMeritos = isAdmin || Boolean(permissions?.edit_meritos);
  const canDeleteMeritos = isAdmin || Boolean(permissions?.delete_meritos ?? permissions?.edit_meritos);

  const [meritos, setMeritos] = useState<Merito[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedCategoria, setSelectedCategoria] = useState<string>('Todas');

  // Modal Explorar Detalle de Mérito
  const [selectedMeritoDetail, setSelectedMeritoDetail] = useState<Merito | null>(null);

  // Modal Confirmación Eliminar
  const [deleteTarget, setDeleteTarget] = useState<{ id: number | string; titulo: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Modal Crear / Editar
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMerito, setEditingMerito] = useState<Merito | null>(null);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pageErrorMsg, setPageErrorMsg] = useState<string | null>(null);

  // Form State
  const [titulo, setTitulo] = useState('');
  const [categoria, setCategoria] = useState<Merito['categoria']>('Misión Humanitaria');
  const [institucion, setInstitucion] = useState('Cruz Verde Salvadoreña');
  const [fechaEvento, setFechaEvento] = useState(getElSalvadorDateString());
  const [fechaMerito, setFechaMerito] = useState(getElSalvadorDateString());
  const [pais, setPais] = useState('El Salvador');
  const [ciudadPueblo, setCiudadPueblo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [socorristasAsignados, setSocorristasAsignados] = useState<SocorristaAsignadoMerito[]>([]);

  // Miembros no registrados en el sistema (pero miembros de la institución)
  const [miembrosNoRegistrados, setMiembrosNoRegistrados] = useState<MiembroNoRegistradoMerito[]>([]);
  const [noRegNombre, setNoRegNombre] = useState('');
  const [noRegSeccional, setNoRegSeccional] = useState('');
  const [noRegNota, setNoRegNota] = useState('');

  // Enlaces anexos (notas de medios, reportajes, fotos)
  const [enlaces, setEnlaces] = useState<MeritoEnlace[]>([]);
  const [enlaceTitulo, setEnlaceTitulo] = useState('');
  const [enlaceUrl, setEnlaceUrl] = useState('');

  // Búsqueda interactiva de Socorristas para condecorar
  const [allSocorristas, setAllSocorristas] = useState<SocorristaOption[]>([]);
  const [socorristaSearch, setSocorristaSearch] = useState('');
  const [selectedSocorrista, setSelectedSocorrista] = useState<SocorristaOption | null>(null);
  const [notaIndividual, setNotaIndividual] = useState('');
  const [showSocorristaDropdown, setShowSocorristaDropdown] = useState(false);

  useEffect(() => {
    loadMeritos();
    loadSocorristas();
  }, []);

  const loadMeritos = async () => {
    setLoading(true);
    try {
      let dbList: Merito[] = [];
      let backupList: Merito[] = [];

      // 1. Intentar desde tabla meritos en Supabase (más reciente agregado primero)
      try {
        const { data, error } = await supabase
          .from('meritos')
          .select('*')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false });

        if (!error && Array.isArray(data)) {
          dbList = data.map((m: any) => ({
            ...m,
            fecha_evento: m.fecha_evento || null,
            pais: m.pais || null,
            ciudad_pueblo: m.ciudad_pueblo || null,
            socorristas_asignados: Array.isArray(m.socorristas_asignados) ? m.socorristas_asignados : [],
            miembros_no_registrados: Array.isArray(m.miembros_no_registrados) ? m.miembros_no_registrados : [],
            enlaces: Array.isArray(m.enlaces) ? m.enlaces : [],
          }));
        }
      } catch (err) {
        console.warn('Tabla meritos aún no inicializada en Supabase:', err);
      }

      // 2. Leer respaldo en configuracion (clave sistema_meritos) para fallback o enriquecer columnas nuevas pre-migración
      try {
        const { data: configRow } = await supabase
          .from('configuracion')
          .select('valor')
          .eq('clave', 'sistema_meritos')
          .maybeSingle();

        if (configRow?.valor) {
          const parsed = JSON.parse(configRow.valor);
          if (Array.isArray(parsed)) {
            backupList = parsed;
          }
        }
      } catch {}

      let finalList: Merito[] = [];
      if (dbList.length > 0) {
        const backupById = new Map<string, any>();
        backupList.forEach((bm: any) => {
          if (bm?.id != null) backupById.set(String(bm.id), bm);
        });
        finalList = dbList.map((m) => {
          const bm = m.id != null ? backupById.get(String(m.id)) : null;
          if (!bm) return m;
          return {
            ...m,
            fecha_evento: m.fecha_evento || bm.fecha_evento || null,
            pais: m.pais || bm.pais || null,
            ciudad_pueblo: m.ciudad_pueblo || bm.ciudad_pueblo || null,
            miembros_no_registrados:
              Array.isArray(m.miembros_no_registrados) && m.miembros_no_registrados.length > 0
                ? m.miembros_no_registrados
                : Array.isArray(bm.miembros_no_registrados)
                ? bm.miembros_no_registrados
                : [],
          };
        });
      } else {
        finalList = backupList
          .map((m: any) => ({
            ...m,
            fecha_evento: m.fecha_evento || null,
            pais: m.pais || null,
            ciudad_pueblo: m.ciudad_pueblo || null,
            socorristas_asignados: Array.isArray(m.socorristas_asignados) ? m.socorristas_asignados : [],
            miembros_no_registrados: Array.isArray(m.miembros_no_registrados) ? m.miembros_no_registrados : [],
            enlaces: Array.isArray(m.enlaces) ? m.enlaces : [],
          }))
          .sort((a: any, b: any) => {
            const ta = new Date(a.created_at || a.fecha_merito || 0).getTime();
            const tb = new Date(b.created_at || b.fecha_merito || 0).getTime();
            return tb - ta;
          });
      }

      setMeritos(finalList);
    } catch (err) {
      console.error('Error cargando méritos:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadSocorristas = async () => {
    try {
      const PAGE_SIZE = 1000;
      const allRows: any[] = [];
      let from = 0;

      while (true) {
        const { data, error } = await supabase
          .from('socorristas')
          .select(`
            id, carnet, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
            foto_url, estado,
            seccionales (nombre)
          `)
          .order('primer_apellido', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);

        if (error) break;
        const batch = data || [];
        allRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      if (allRows.length > 0) {
        const formatted: SocorristaOption[] = allRows.map((s: any) => ({
          id: Number(s.id),
          carnet: s.carnet || 'S/C',
          nombreCompleto: [s.primer_nombre, s.segundo_nombre, s.primer_apellido, s.segundo_apellido]
            .filter(Boolean)
            .join(' ')
            .trim() || `${s.primer_nombre || ''} ${s.primer_apellido || ''}`.trim(),
          seccional_nombre: Array.isArray(s.seccionales)
            ? s.seccionales[0]?.nombre || 'N/A'
            : (s.seccionales as any)?.nombre || 'N/A',
          foto_url: s.foto_url || null,
          estado: s.estado || 'Activo',
        }));
        setAllSocorristas(formatted);
      }
    } catch (e) {
      console.error('Error cargando socorristas:', e);
    }
  };

  const socorristaById = useMemo(() => {
    const map = new Map<number, SocorristaOption>();
    allSocorristas.forEach((s) => map.set(s.id, s));
    return map;
  }, [allSocorristas]);

  const socorristaByCarnet = useMemo(() => {
    const map = new Map<string, SocorristaOption>();
    allSocorristas.forEach((s) => {
      if (s.carnet && s.carnet !== 'S/C') {
        map.set(s.carnet.trim().toUpperCase(), s);
      }
    });
    return map;
  }, [allSocorristas]);

  const enrichAssignedList = (list: SocorristaAsignadoMerito[] = []): SocorristaAsignadoMerito[] =>
    list.map((item) => {
      const live =
        (item.socorrista_id != null ? socorristaById.get(Number(item.socorrista_id)) : undefined) ||
        (item.socorrista_carnet ? socorristaByCarnet.get(item.socorrista_carnet.trim().toUpperCase()) : undefined);
      return {
        ...item,
        foto_url: live?.foto_url || item.foto_url || null,
        seccional_nombre: item.seccional_nombre || live?.seccional_nombre || undefined,
      };
    });

  const enrichedMeritos = useMemo(
    () =>
      meritos.map((m) => ({
        ...m,
        socorristas_asignados: enrichAssignedList(m.socorristas_asignados || []),
        miembros_no_registrados: Array.isArray(m.miembros_no_registrados) ? m.miembros_no_registrados : [],
      })),
    [meritos, socorristaById, socorristaByCarnet]
  );

  const openCreateModal = () => {
    if (!canCreateMeritos) return;
    setEditingMerito(null);
    setTitulo('');
    setCategoria('Misión Humanitaria');
    setInstitucion('Cruz Verde Salvadoreña');
    const today = getElSalvadorDateString();
    setFechaEvento(today);
    setFechaMerito(today);
    setPais('El Salvador');
    setCiudadPueblo('');
    setDescripcion('');
    setSocorristasAsignados([]);
    setMiembrosNoRegistrados([]);
    setNoRegNombre('');
    setNoRegSeccional('');
    setNoRegNota('');
    setEnlaces([]);
    setEnlaceTitulo('');
    setEnlaceUrl('');
    setSelectedSocorrista(null);
    setSocorristaSearch('');
    setNotaIndividual('');
    setShowSocorristaDropdown(false);
    setModalOpen(true);
    setErrorMsg(null);
  };

  const openEditModal = (merito: Merito) => {
    if (!canEditMeritos) return;
    setEditingMerito(merito);
    setTitulo(merito.titulo);
    setCategoria(merito.categoria);
    setInstitucion(merito.institucion_otorgante || 'Cruz Verde Salvadoreña');
    setFechaEvento(merito.fecha_evento || merito.fecha_merito || getElSalvadorDateString());
    setFechaMerito(merito.fecha_merito || getElSalvadorDateString());
    setPais(merito.pais || '');
    setCiudadPueblo(merito.ciudad_pueblo || '');
    setDescripcion(merito.descripcion || '');
    setSocorristasAsignados(enrichAssignedList(merito.socorristas_asignados || []));
    setMiembrosNoRegistrados(
      Array.isArray(merito.miembros_no_registrados) ? merito.miembros_no_registrados : []
    );
    setNoRegNombre('');
    setNoRegSeccional('');
    setNoRegNota('');
    setEnlaces(merito.enlaces || []);
    setEnlaceTitulo('');
    setEnlaceUrl('');
    setSelectedSocorrista(null);
    setSocorristaSearch('');
    setNotaIndividual('');
    setShowSocorristaDropdown(false);
    setModalOpen(true);
    setErrorMsg(null);
  };

  const handleAddEnlace = () => {
    if (!enlaceUrl.trim()) return;
    let url = enlaceUrl.trim();
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }
    const nuevo: MeritoEnlace = {
      id: `enl-${Date.now()}`,
      titulo: enlaceTitulo.trim() || 'Nota de Prensa / Cobertura',
      url,
    };
    setEnlaces([...enlaces, nuevo]);
    setEnlaceTitulo('');
    setEnlaceUrl('');
  };

  const handleRemoveEnlace = (index: number) => {
    setEnlaces(enlaces.filter((_, i) => i !== index));
  };

  const handleAddSocorristaToMerito = () => {
    if (!selectedSocorrista) return;

    if (socorristasAsignados.some((s) => s.socorrista_id === selectedSocorrista.id)) {
      setErrorMsg('Este elemento ya está agregado al reconocimiento.');
      return;
    }

    setErrorMsg(null);
    const newItem: SocorristaAsignadoMerito = {
      socorrista_id: selectedSocorrista.id,
      socorrista_nombre: selectedSocorrista.nombreCompleto,
      socorrista_carnet: selectedSocorrista.carnet,
      seccional_nombre: selectedSocorrista.seccional_nombre,
      foto_url: selectedSocorrista.foto_url || null,
      fecha_asignacion: fechaEvento || fechaMerito,
      nota_distincion: notaIndividual.trim() || undefined,
    };

    setSocorristasAsignados([...socorristasAsignados, newItem]);
    setSelectedSocorrista(null);
    setSocorristaSearch('');
    setNotaIndividual('');
    setShowSocorristaDropdown(false);
  };

  const handleRemoveSocorrista = (socorristaId: number) => {
    setSocorristasAsignados(socorristasAsignados.filter((s) => s.socorrista_id !== socorristaId));
  };

  const handleAddMiembroNoRegistrado = () => {
    const cleanName = noRegNombre.trim();
    if (!cleanName) return;

    if (
      miembrosNoRegistrados.some(
        (m) => m.nombre.trim().toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      setErrorMsg(`"${cleanName}" ya está en la lista de miembros agregados por nombre.`);
      return;
    }

    setErrorMsg(null);
    setMiembrosNoRegistrados([
      ...miembrosNoRegistrados,
      {
        id: `nr-${Date.now()}`,
        nombre: cleanName,
        seccional: noRegSeccional.trim() || undefined,
        nota: noRegNota.trim() || undefined,
      },
    ]);
    setNoRegNombre('');
    setNoRegSeccional('');
    setNoRegNota('');
  };

  const handleRemoveMiembroNoRegistrado = (idx: number) => {
    setMiembrosNoRegistrados(miembrosNoRegistrados.filter((_, i) => i !== idx));
  };

  // Filtrado de socorristas en tiempo real por texto o código de carnet (activos primero)
  const filteredSocorristasParaAgregar = useMemo(() => {
    const term = socorristaSearch.toLowerCase().trim();
    const list = allSocorristas.filter((s) => {
      if (!term) return true;
      return (
        s.nombreCompleto?.toLowerCase().includes(term) ||
        s.carnet?.toLowerCase().includes(term) ||
        s.seccional_nombre?.toLowerCase().includes(term)
      );
    });
    return list
      .sort((a, b) => {
        const aActive = String(a.estado).toLowerCase() === 'activo' ? 0 : 1;
        const bActive = String(b.estado).toLowerCase() === 'activo' ? 0 : 1;
        return aActive - bActive;
      })
      .slice(0, 20);
  }, [allSocorristas, socorristaSearch]);

  const handleSaveMerito = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingMerito && !canEditMeritos) return;
    if (!editingMerito && !canCreateMeritos) return;

    if (!titulo.trim()) {
      setErrorMsg('Ingrese el título o nombre del mérito.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    const nowIso = getElSalvadorIsoTimestamp();
    const fullPayload: Merito = {
      titulo: titulo.trim(),
      categoria,
      institucion_otorgante: institucion.trim() || 'Cruz Verde Salvadoreña',
      fecha_merito: fechaMerito || fechaEvento || getElSalvadorDateString(),
      fecha_evento: fechaEvento || null,
      pais: pais.trim() || null,
      ciudad_pueblo: ciudadPueblo.trim() || null,
      descripcion: descripcion.trim(),
      socorristas_asignados: socorristasAsignados,
      miembros_no_registrados: miembrosNoRegistrados,
      enlaces,
      updated_at: nowIso,
    };

    const legacyPayload = {
      titulo: fullPayload.titulo,
      categoria: fullPayload.categoria,
      institucion_otorgante: fullPayload.institucion_otorgante,
      fecha_merito: fullPayload.fecha_merito,
      descripcion: fullPayload.descripcion,
      socorristas_asignados: fullPayload.socorristas_asignados,
      enlaces: fullPayload.enlaces,
      updated_at: nowIso,
    };

    try {
      let savedId = editingMerito?.id;
      const isUpdate = !!editingMerito;

      // 1. Guardar en Supabase tabla meritos (con fallback si las nuevas columnas de Migración 77 aún no existen)
      try {
        if (isUpdate && savedId) {
          const { error: updErr } = await supabase
            .from('meritos')
            .update(fullPayload)
            .eq('id', savedId);

          if (updErr) {
            await supabase.from('meritos').update(legacyPayload).eq('id', savedId);
          }
        } else {
          const { data: insData, error: insErr } = await supabase
            .from('meritos')
            .insert([{ ...fullPayload, created_at: nowIso }])
            .select('id')
            .single();

          if (!insErr && insData?.id) {
            savedId = insData.id;
          } else if (insErr) {
            const { data: legacyIns } = await supabase
              .from('meritos')
              .insert([{ ...legacyPayload, created_at: nowIso }])
              .select('id')
              .single();
            if (legacyIns?.id) savedId = legacyIns.id;
          }
        }
      } catch (err) {
        console.warn('Sync en tabla meritos falló, guardando en configuracion:', err);
      }

      // 2. Actualizar lista local y tabla configuracion como respaldo garantizado
      let updatedList: Merito[] = [];
      if (isUpdate) {
        updatedList = meritos.map((m) =>
          m.id === editingMerito?.id ? { ...m, ...fullPayload } : m
        );
      } else {
        const newMerito: Merito = {
          ...fullPayload,
          id: savedId || `merito_${Date.now()}`,
          created_at: nowIso,
        };
        updatedList = [newMerito, ...meritos];
      }

      try {
        const { data: existing } = await supabase
          .from('configuracion')
          .select('id')
          .eq('clave', 'sistema_meritos')
          .maybeSingle();

        if (existing) {
          await supabase
            .from('configuracion')
            .update({ valor: JSON.stringify(updatedList) })
            .eq('id', existing.id);
        } else {
          await supabase
            .from('configuracion')
            .insert({ clave: 'sistema_meritos', valor: JSON.stringify(updatedList) });
        }
      } catch {}

      setMeritos(updatedList);
      window.dispatchEvent(new CustomEvent('meritos_updated'));
      const totalMiembros = socorristasAsignados.length + miembrosNoRegistrados.length;
      await logActivity(
        `${isUpdate ? 'Actualizó' : 'Registró'} reconocimiento/mérito: "${titulo}" con ${totalMiembros} miembros participantes`,
        'Operaciones',
        'meritos'
      );

      setModalOpen(false);
      setSuccessMsg(`Mérito "${titulo}" guardado exitosamente.`);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      console.error(err);
      setErrorMsg('Error al guardar el mérito: ' + (err.message || 'Error desconocido'));
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteMerito = async () => {
    if (!deleteTarget || !canDeleteMeritos) return;
    setDeleting(true);
    setPageErrorMsg(null);
    const { id, titulo: tit } = deleteTarget;

    try {
      try {
        await supabase.from('meritos').delete().eq('id', id);
      } catch {}

      const filtered = meritos.filter((m) => m.id !== id);
      setMeritos(filtered);

      try {
        await supabase
          .from('configuracion')
          .update({ valor: JSON.stringify(filtered) })
          .eq('clave', 'sistema_meritos');
      } catch {}

      window.dispatchEvent(new CustomEvent('meritos_updated'));
      await logActivity(`Eliminó reconocimiento/mérito: "${tit}"`, 'Operaciones', 'meritos');
      setDeleteTarget(null);
      if (selectedMeritoDetail?.id === id) setSelectedMeritoDetail(null);
      setSuccessMsg(`Mérito "${tit}" eliminado.`);
      setTimeout(() => setSuccessMsg(null), 3500);
    } catch (err: any) {
      setPageErrorMsg('Error eliminando mérito: ' + (err?.message || 'Error desconocido'));
    } finally {
      setDeleting(false);
    }
  };

  // Filtrado
  const filteredMeritos = enrichedMeritos.filter((m) => {
    const matchCat = selectedCategoria === 'Todas' || m.categoria === selectedCategoria;
    const term = search.toLowerCase().trim();
    const matchSearch =
      !term ||
      m.titulo.toLowerCase().includes(term) ||
      m.descripcion?.toLowerCase().includes(term) ||
      m.institucion_otorgante?.toLowerCase().includes(term) ||
      m.pais?.toLowerCase().includes(term) ||
      m.ciudad_pueblo?.toLowerCase().includes(term) ||
      m.socorristas_asignados?.some(
        (s) =>
          s.socorrista_nombre.toLowerCase().includes(term) ||
          s.socorrista_carnet.toLowerCase().includes(term)
      ) ||
      m.miembros_no_registrados?.some((nr) => nr.nombre.toLowerCase().includes(term));
    return matchCat && matchSearch;
  });

  const totalSocorristasGalardonados = new Set(
    enrichedMeritos.flatMap((m) => (m.socorristas_asignados || []).map((s) => s.socorrista_id))
  ).size;

  const totalMiembrosNoRegistrados = enrichedMeritos.reduce(
    (acc, m) => acc + (m.miembros_no_registrados?.length || 0),
    0
  );

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Encabezado Principal */}
      <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 text-emerald-700 text-xs font-bold uppercase tracking-wider mb-1">
            <Award className="w-4 h-4" />
            <span>Operaciones Institucionales</span>
          </div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">
            Méritos, Misiones y Reconocimientos
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Registro oficial de misiones humanitarias, condecoraciones al valor, distinciones y reconocimientos otorgados al personal de Cruz Verde Salvadoreña.
          </p>
        </div>

        {canCreateMeritos && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-all cursor-pointer self-start md:self-auto shrink-0"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Nuevo Reconocimiento / Mérito
          </button>
        )}
      </div>

      {successMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center space-x-2 text-emerald-800 text-xs animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {pageErrorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-2 text-red-800 text-xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{pageErrorMsg}</span>
          </div>
          <button type="button" onClick={() => setPageErrorMsg(null)} className="text-red-500 hover:text-red-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Tarjetas de Estadísticas Rápidas */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs flex items-center space-x-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <span className="text-2xl font-black text-gray-900">{enrichedMeritos.length}</span>
            <span className="block text-3xs font-semibold text-gray-400 uppercase">Méritos Registrados</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs flex items-center space-x-3.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <span className="text-2xl font-black text-gray-900">
              {totalSocorristasGalardonados + totalMiembrosNoRegistrados}
            </span>
            <span className="block text-3xs font-semibold text-gray-400 uppercase">Miembros Distinguidos</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs flex items-center space-x-3.5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
            <Medal className="w-5 h-5" />
          </div>
          <div>
            <span className="text-2xl font-black text-gray-900">
              {enrichedMeritos.filter((m) => m.categoria === 'Misión Humanitaria').length}
            </span>
            <span className="block text-3xs font-semibold text-gray-400 uppercase">Misiones Humanitarias</span>
          </div>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-2xs flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-96">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por mérito, país, ciudad, elemento o carnet..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500 bg-gray-50/50"
          />
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
        </div>

        <div className="flex items-center space-x-2 w-full sm:w-auto overflow-x-auto pb-1 sm:pb-0">
          <span className="text-3xs font-bold text-gray-400 uppercase tracking-wider shrink-0">Categoría:</span>
          <select
            value={selectedCategoria}
            onChange={(e) => setSelectedCategoria(e.target.value)}
            className="text-xs px-3 py-2 border border-gray-300 rounded-xl outline-none bg-white font-medium"
          >
            <option value="Todas">Todas las categorías</option>
            {CATEGORIAS_MERITO.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Listado de Méritos */}
      {loading ? (
        <div className="py-12 text-center text-xs text-gray-400">
          Cargando méritos institucionales...
        </div>
      ) : filteredMeritos.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
            <Award className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-gray-800">No se encontraron méritos o reconocimientos</h3>
          <p className="text-xs text-gray-400 max-w-sm mx-auto">
            {search
              ? 'No hay registros que coincidan con la búsqueda.'
              : 'Aún no se han registrado reconocimientos u honores institucionales.'}
          </p>
          {canCreateMeritos && !search && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 transition cursor-pointer"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              Crear Primer Mérito
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredMeritos.map((merito, index) => {
            const ubicacionParts = [merito.ciudad_pueblo, merito.pais].filter(Boolean);
            const totalParticipantes =
              (merito.socorristas_asignados?.length || 0) + (merito.miembros_no_registrados?.length || 0);
            const isLatest = index === 0 && !search && selectedCategoria === 'Todas';

            return (
              <div
                key={merito.id}
                className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs hover:border-emerald-300 transition-all space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start space-x-3.5">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0 mt-0.5">
                      <Award className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-gray-900 tracking-tight">
                          {merito.titulo}
                        </h3>
                        <span className="text-3xs font-extrabold uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                          {merito.categoria}
                        </span>
                        {isLatest && (
                          <span className="text-3xs font-extrabold uppercase tracking-wider text-amber-900 bg-amber-100 px-2 py-0.5 rounded border border-amber-200">
                            Más reciente
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-3xs text-gray-500 mt-1.5">
                        <span className="flex items-center">
                          <Building2 className="w-3 h-3 mr-1 text-gray-400" />
                          Otorgado por: <strong className="ml-1 text-gray-700">{merito.institucion_otorgante}</strong>
                        </span>
                        {merito.fecha_evento && (
                          <span className="flex items-center text-slate-700 bg-slate-100 px-2 py-0.5 rounded font-semibold">
                            <Calendar className="w-3 h-3 mr-1 text-emerald-600" />
                            Misión / Evento: <strong className="ml-1">{merito.fecha_evento}</strong>
                          </span>
                        )}
                        {merito.fecha_merito && (
                          <span className="flex items-center">
                            <Calendar className="w-3 h-3 mr-1 text-gray-400" />
                            Registro: <strong className="ml-1 text-gray-700">{merito.fecha_merito}</strong>
                          </span>
                        )}
                        {ubicacionParts.length > 0 && (
                          <span className="flex items-center text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/80 font-semibold">
                            <MapPin className="w-3 h-3 mr-1 text-emerald-600" />
                            {ubicacionParts.join(', ')}
                          </span>
                        )}
                        <span className="flex items-center text-amber-800 font-bold bg-amber-50 px-2 py-0.5 rounded border border-amber-200/60">
                          <Users className="w-3 h-3 mr-1" />
                          {totalParticipantes} {totalParticipantes === 1 ? 'Miembro' : 'Miembros'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center space-x-1.5 self-end sm:self-start shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedMeritoDetail(merito)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer"
                      title="Explorar detalle completo del mérito"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Explorar</span>
                    </button>
                    {canEditMeritos && (
                      <button
                        type="button"
                        onClick={() => openEditModal(merito)}
                        className="p-1.5 text-gray-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                        title="Editar mérito o participantes"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    {canDeleteMeritos && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ id: merito.id!, titulo: merito.titulo })}
                        className="p-1.5 text-gray-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition cursor-pointer"
                        title="Eliminar mérito"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Párrafo de Detalles / Descripción */}
                {merito.descripcion && (
                  <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200/60 text-xs text-gray-700 leading-relaxed">
                    <p className="whitespace-pre-line">{merito.descripcion}</p>
                  </div>
                )}

                {/* Enlaces y Cobertura de Medios */}
                {merito.enlaces && merito.enlaces.length > 0 && (
                  <div>
                    <h5 className="text-3xs font-extrabold uppercase tracking-wider text-gray-500 mb-1.5 flex items-center">
                      <LinkIcon className="w-3.5 h-3.5 mr-1 text-blue-500" />
                      Notas de Medios y Enlaces Anexos ({merito.enlaces.length}):
                    </h5>
                    <div className="flex flex-wrap gap-2">
                      {merito.enlaces.map((enl, idx) => (
                        <a
                          key={idx}
                          href={enl.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center px-2.5 py-1 bg-blue-50/80 hover:bg-blue-100 text-blue-800 rounded-lg border border-blue-200 text-3xs font-semibold shadow-2xs transition-all group"
                        >
                          <ExternalLink className="w-3 h-3 mr-1 text-blue-600 group-hover:scale-110 transition-transform" />
                          <span className="truncate max-w-[280px]">{enl.titulo || enl.url}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Socorristas Galardonados con este Mérito (CON FOTOGRAFÍA) */}
                <div>
                  <h5 className="text-3xs font-extrabold uppercase tracking-wider text-gray-500 mb-2 flex items-center">
                    <Medal className="w-3.5 h-3.5 mr-1 text-amber-500" />
                    Elementos de Cruz Verde participantes ({totalParticipantes}):
                  </h5>

                  {totalParticipantes === 0 ? (
                    <span className="text-3xs text-gray-400 italic block">
                      No se han vinculado elementos a este mérito aún.
                    </span>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {(merito.socorristas_asignados || []).map((s, idx) => (
                        <div
                          key={`reg-${s.socorrista_id || idx}`}
                          className="flex items-center gap-2.5 p-2 bg-white rounded-xl border border-gray-200 shadow-2xs hover:border-emerald-300 transition"
                        >
                          <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-emerald-500/30 bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
                            {s.foto_url ? (
                              <SmartStorageImage
                                src={s.foto_url}
                                alt={s.socorrista_nombre}
                                className="w-full h-full object-cover object-top"
                                fallback={
                                  <span className="text-xs font-extrabold">
                                    {getInitials(s.socorrista_nombre)}
                                  </span>
                                }
                              />
                            ) : (
                              <span className="text-xs font-extrabold">
                                {getInitials(s.socorrista_nombre)}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-gray-900 truncate" title={s.socorrista_nombre}>
                              {s.socorrista_nombre}
                            </p>
                            <div className="flex items-center gap-1.5 text-[11px] text-gray-500 truncate">
                              <span className="font-mono text-emerald-700 font-semibold">{s.socorrista_carnet}</span>
                              {s.seccional_nombre && (
                                <span className="truncate">• {s.seccional_nombre}</span>
                              )}
                            </div>
                            {s.nota_distincion && (
                              <p className="text-[10px] text-amber-700 font-semibold truncate">{s.nota_distincion}</p>
                            )}
                          </div>
                        </div>
                      ))}

                      {(merito.miembros_no_registrados || []).map((nr, idx) => (
                        <div
                          key={`nr-${nr.id || idx}`}
                          className="flex items-center gap-2.5 p-2 bg-emerald-50/40 rounded-xl border border-emerald-200/80"
                        >
                          <div className="w-10 h-10 rounded-full border-2 border-emerald-300 bg-white text-emerald-700 flex items-center justify-center shrink-0 text-xs font-extrabold">
                            {getInitials(nr.nombre)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-gray-900 truncate" title={nr.nombre}>
                              {nr.nombre}
                            </p>
                            <p className="text-[10px] text-emerald-700 font-semibold truncate flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                {nr.seccional
                                  ? `${nr.seccional} · Miembro Cruz Verde`
                                  : 'Miembro de Cruz Verde Salvadoreña'}
                              </span>
                            </p>
                            {nr.nota && (
                              <p className="text-[10px] text-amber-700 font-medium truncate">{nr.nota}</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL EXPLORAR MÉRITO EN DETALLE */}
      {selectedMeritoDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-2xs animate-in fade-in"
          onClick={() => setSelectedMeritoDetail(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-gray-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-gradient-to-r from-[#062417] via-[#0b3823] to-[#0f4c30] text-white flex items-start justify-between gap-3">
              <div>
                <span className="inline-block px-2.5 py-0.5 rounded-md bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[10px] font-extrabold uppercase tracking-wider mb-1.5">
                  {selectedMeritoDetail.categoria}
                </span>
                <h3 className="text-lg font-extrabold leading-snug">{selectedMeritoDetail.titulo}</h3>
                <p className="text-xs text-emerald-100/85 mt-0.5">
                  Otorgado por: <strong>{selectedMeritoDetail.institucion_otorgante || 'Cruz Verde Salvadoreña'}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMeritoDetail(null)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Fecha de misión / acontecimiento</span>
                  <span className="text-xs font-extrabold text-slate-900 mt-0.5 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                    {selectedMeritoDetail.fecha_evento || selectedMeritoDetail.fecha_merito || 'No especificada'}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">País</span>
                  <span className="text-xs font-extrabold text-slate-900 mt-0.5 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-emerald-600" />
                    {selectedMeritoDetail.pais || 'No especificado'}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Ciudad o pueblo</span>
                  <span className="text-xs font-extrabold text-slate-900 mt-0.5 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                    {selectedMeritoDetail.ciudad_pueblo || 'No especificado'}
                  </span>
                </div>
              </div>

              {selectedMeritoDetail.descripcion && (
                <div className="space-y-1.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Descripción</h4>
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                    {selectedMeritoDetail.descripcion}
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Elementos participantes (
                  {(selectedMeritoDetail.socorristas_asignados?.length || 0) +
                    (selectedMeritoDetail.miembros_no_registrados?.length || 0)}
                  )
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(selectedMeritoDetail.socorristas_asignados || []).map((s, idx) => (
                    <div
                      key={`det-reg-${s.socorrista_id || idx}`}
                      className="flex items-center gap-3 p-3 rounded-xl bg-white border border-slate-200 shadow-2xs"
                    >
                      <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-emerald-500/35 bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
                        {s.foto_url ? (
                          <SmartStorageImage
                            src={s.foto_url}
                            alt={s.socorrista_nombre}
                            className="w-full h-full object-cover object-top"
                            fallback={
                              <span className="text-xs font-extrabold">{getInitials(s.socorrista_nombre)}</span>
                            }
                          />
                        ) : (
                          <span className="text-xs font-extrabold">{getInitials(s.socorrista_nombre)}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 truncate">{s.socorrista_nombre}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          <span className="font-mono font-semibold text-emerald-700">{s.socorrista_carnet}</span>
                          {s.seccional_nombre ? ` • ${s.seccional_nombre}` : ''}
                        </p>
                        {s.nota_distincion && (
                          <p className="text-[11px] text-amber-700 font-semibold mt-0.5">{s.nota_distincion}</p>
                        )}
                      </div>
                    </div>
                  ))}

                  {(selectedMeritoDetail.miembros_no_registrados || []).map((nr, idx) => (
                    <div
                      key={`det-nr-${nr.id || idx}`}
                      className="flex items-center gap-3 p-3 rounded-xl bg-emerald-50/45 border border-emerald-200"
                    >
                      <div className="w-12 h-12 rounded-full border-2 border-emerald-300 bg-white text-emerald-700 flex items-center justify-center shrink-0 text-xs font-extrabold">
                        {getInitials(nr.nombre)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 truncate">{nr.nombre}</p>
                        <p className="text-[11px] text-emerald-700 font-semibold truncate">
                          {nr.seccional ? `${nr.seccional} · Miembro Cruz Verde` : 'Miembro de Cruz Verde Salvadoreña'}
                        </p>
                        {nr.nota && <p className="text-[11px] text-amber-700 font-medium mt-0.5">{nr.nota}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {selectedMeritoDetail.enlaces && selectedMeritoDetail.enlaces.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Enlaces y cobertura</h4>
                  <div className="flex flex-wrap gap-2">
                    {selectedMeritoDetail.enlaces.map((enl, idx) => (
                      <a
                        key={idx}
                        href={enl.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-xs font-bold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{enl.titulo || enl.url}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMAR ELIMINACIÓN */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-2xs animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-gray-900">Eliminar Mérito</h3>
                <p className="text-xs text-gray-600 mt-1">
                  ¿Está seguro de eliminar el mérito <strong>"{deleteTarget.titulo}"</strong>? Esta acción no se puede deshacer.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDeleteMerito}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CREAR / EDITAR MÉRITO */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-2xs animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-gray-200">
            <div className="p-4 bg-emerald-800 text-white flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Award className="w-5 h-5 text-amber-400" />
                <h3 className="text-sm font-bold">
                  {editingMerito ? 'Editar Reconocimiento / Mérito' : 'Nuevo Reconocimiento / Mérito Institucional'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg hover:bg-emerald-700 text-emerald-100 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMerito} className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-gray-700 mb-1">
                    Título o Nombre del Mérito / Misión: *
                  </label>
                  <input
                    type="text"
                    required
                    value={titulo}
                    onChange={(e) => setTitulo(e.target.value)}
                    placeholder="Ej. Misión Humanitaria Valencia 2024, Medalla al Valor, etc."
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500 font-semibold text-gray-900"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">Categoría del Mérito:</label>
                  <select
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value as any)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none bg-white font-medium"
                  >
                    {CATEGORIAS_MERITO.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Fecha de la misión / acontecimiento:
                  </label>
                  <input
                    type="date"
                    value={fechaEvento}
                    onChange={(e) => setFechaEvento(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none bg-white font-medium"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">País:</label>
                  <input
                    type="text"
                    value={pais}
                    onChange={(e) => setPais(e.target.value)}
                    placeholder="Ej. El Salvador, España, Guatemala..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">Ciudad o pueblo:</label>
                  <input
                    type="text"
                    value={ciudadPueblo}
                    onChange={(e) => setCiudadPueblo(e.target.value)}
                    placeholder="Ej. San Salvador, Valencia, Santa Ana..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">Institución u Órgano que Otorga:</label>
                  <input
                    type="text"
                    value={institucion}
                    onChange={(e) => setInstitucion(e.target.value)}
                    placeholder="Cruz Verde Salvadoreña / Protección Civil / Presidencia..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-gray-700 mb-1">Fecha de registro / condecoración:</label>
                  <input
                    type="date"
                    value={fechaMerito}
                    onChange={(e) => setFechaMerito(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none bg-white font-medium"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-gray-700 mb-1">
                    Descripción de la misión o acontecimiento:
                  </label>
                  <textarea
                    rows={3}
                    value={descripcion}
                    onChange={(e) => setDescripcion(e.target.value)}
                    placeholder="Describa los actos meritorios, contexto de la misión humanitaria o motivo de la distinción..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none"
                  />
                </div>
              </div>

              {/* SECCIÓN: SOCORRISTAS REGISTRADOS (CON FOTO) */}
              <div className="pt-4 border-t border-gray-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wider flex items-center">
                    <Users className="w-4 h-4 mr-1.5 text-emerald-600" />
                    Elementos registrados en el sistema ({socorristasAsignados.length})
                  </h4>
                  <span className="text-3xs text-gray-400">
                    Se mostrará su fotografía oficial automáticamente
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={socorristaSearch}
                      onChange={(e) => {
                        setSocorristaSearch(e.target.value);
                        setShowSocorristaDropdown(true);
                      }}
                      onFocus={() => setShowSocorristaDropdown(true)}
                      placeholder="Buscar por nombre, carnet o seccional (ej. CVS-1024, Juan, Santa Ana)..."
                      className="w-full pl-9 pr-8 py-2 border border-gray-300 rounded-xl outline-none text-xs bg-white focus:ring-2 focus:ring-emerald-500 font-medium"
                    />
                    {socorristaSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setSocorristaSearch('');
                          setShowSocorristaDropdown(false);
                        }}
                        className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {showSocorristaDropdown && socorristaSearch.trim().length > 0 && (
                    <div className="max-h-52 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg p-1 space-y-1">
                      {filteredSocorristasParaAgregar.length === 0 ? (
                        <div className="p-3 text-center text-3xs text-gray-500">
                          No se encontraron elementos registrados con "{socorristaSearch}". Si no está registrado, puedes agregarlo abajo por nombre.
                        </div>
                      ) : (
                        filteredSocorristasParaAgregar.map((s) => {
                          const isAlreadyAdded = socorristasAsignados.some((a) => a.socorrista_id === s.id);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              disabled={isAlreadyAdded}
                              onClick={() => {
                                setSelectedSocorrista(s);
                                setShowSocorristaDropdown(false);
                              }}
                              className={`w-full text-left p-2 rounded-lg flex items-center justify-between text-xs transition cursor-pointer ${
                                isAlreadyAdded
                                  ? 'opacity-40 bg-gray-50 cursor-not-allowed'
                                  : selectedSocorrista?.id === s.id
                                  ? 'bg-emerald-50 border border-emerald-300 text-emerald-950 font-bold'
                                  : 'hover:bg-slate-100 text-gray-800'
                              }`}
                            >
                              <div className="flex items-center space-x-2.5 truncate">
                                <div className="w-8 h-8 rounded-full overflow-hidden border border-emerald-200 bg-emerald-50 text-emerald-800 font-bold flex items-center justify-center text-3xs shrink-0">
                                  {s.foto_url ? (
                                    <SmartStorageImage
                                      src={s.foto_url}
                                      alt={s.nombreCompleto}
                                      className="w-full h-full object-cover object-top"
                                      fallback={<span>{getInitials(s.nombreCompleto)}</span>}
                                    />
                                  ) : (
                                    <span>{getInitials(s.nombreCompleto)}</span>
                                  )}
                                </div>
                                <div className="truncate">
                                  <span className="font-semibold block truncate">{s.nombreCompleto}</span>
                                  <span className="text-3xs text-gray-500">{s.seccional_nombre}</span>
                                </div>
                              </div>
                              <div className="flex items-center space-x-1 shrink-0 ml-2">
                                <span className="font-mono text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded text-3xs font-bold border border-emerald-200">
                                  {s.carnet}
                                </span>
                                {isAlreadyAdded && (
                                  <span className="text-4xs uppercase bg-gray-200 text-gray-600 px-1 py-0.5 rounded font-bold">
                                    Agregado
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}

                  {selectedSocorrista ? (
                    <div className="p-2.5 bg-emerald-50/80 rounded-xl border border-emerald-200/90 flex flex-col sm:flex-row items-center justify-between gap-2 animate-in fade-in">
                      <div className="flex items-center space-x-2.5 truncate w-full sm:w-auto">
                        <div className="w-9 h-9 rounded-full overflow-hidden border border-emerald-300 bg-white text-emerald-800 font-bold flex items-center justify-center shrink-0">
                          {selectedSocorrista.foto_url ? (
                            <SmartStorageImage
                              src={selectedSocorrista.foto_url}
                              alt={selectedSocorrista.nombreCompleto}
                              className="w-full h-full object-cover object-top"
                              fallback={<UserCheck className="w-4 h-4 text-emerald-600" />}
                            />
                          ) : (
                            <UserCheck className="w-4 h-4 text-emerald-600" />
                          )}
                        </div>
                        <div className="truncate">
                          <span className="font-bold text-emerald-950 block truncate">
                            {selectedSocorrista.nombreCompleto}
                          </span>
                          <span className="text-3xs text-emerald-700 font-mono">
                            Carnet: {selectedSocorrista.carnet} • {selectedSocorrista.seccional_nombre}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                        <input
                          type="text"
                          value={notaIndividual}
                          onChange={(e) => setNotaIndividual(e.target.value)}
                          placeholder="Nota / Rol (opcional)"
                          className="px-2.5 py-1.5 border border-emerald-300 rounded-lg text-xs bg-white flex-1 sm:w-48 outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={handleAddSocorristaToMerito}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs transition cursor-pointer shadow-xs shrink-0"
                        >
                          + Vincular
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedSocorrista(null)}
                          className="p-1.5 text-gray-400 hover:text-gray-600 transition"
                          title="Cancelar selección"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-3xs text-gray-500 italic flex items-center">
                      <AlertCircle className="w-3.5 h-3.5 mr-1 text-gray-400" />
                      Escribe el nombre o número de carnet del elemento para seleccionarlo rápidamente.
                    </div>
                  )}
                </div>

                {/* Lista de socorristas registrados asignados */}
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {socorristasAsignados.length === 0 ? (
                    <div className="p-3 text-center text-3xs text-gray-400 bg-white rounded-xl border border-dashed border-gray-200">
                      No hay elementos registrados vinculados aún.
                    </div>
                  ) : (
                    socorristasAsignados.map((soc) => (
                      <div
                        key={soc.socorrista_id}
                        className="flex items-center justify-between p-2 rounded-xl bg-white border border-gray-200 text-xs"
                      >
                        <div className="flex items-center space-x-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full overflow-hidden border border-emerald-200 bg-emerald-50 text-emerald-800 text-3xs font-bold flex items-center justify-center shrink-0">
                            {soc.foto_url ? (
                              <SmartStorageImage
                                src={soc.foto_url}
                                alt={soc.socorrista_nombre}
                                className="w-full h-full object-cover object-top"
                                fallback={<span>{getInitials(soc.socorrista_nombre)}</span>}
                              />
                            ) : (
                              <span>{getInitials(soc.socorrista_nombre)}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <span className="font-bold text-gray-900">{soc.socorrista_nombre}</span>
                            <span className="font-mono text-emerald-700 ml-1.5">({soc.socorrista_carnet})</span>
                            {soc.seccional_nombre && (
                              <span className="text-gray-400 text-3xs ml-1">• {soc.seccional_nombre}</span>
                            )}
                            {soc.nota_distincion && (
                              <span className="text-amber-700 text-3xs block font-medium">
                                Nota: {soc.nota_distincion}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveSocorrista(soc.socorrista_id)}
                          className="p-1 text-gray-400 hover:text-red-600 transition cursor-pointer"
                          title="Remover de este mérito"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* SECCIÓN: MIEMBROS NO REGISTRADOS EN EL SISTEMA */}
              <div className="pt-4 border-t border-gray-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wider flex items-center">
                    <UserPlus className="w-4 h-4 mr-1.5 text-emerald-600" />
                    Miembros de la institución no registrados en el sistema ({miembrosNoRegistrados.length})
                  </h4>
                  <span className="text-3xs text-gray-400">
                    Aparecerán por su nombre como parte de la misión
                  </span>
                </div>

                <div className="p-3 bg-emerald-50/40 rounded-xl border border-emerald-200/80 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-5">
                      <input
                        type="text"
                        value={noRegNombre}
                        onChange={(e) => setNoRegNombre(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddMiembroNoRegistrado();
                          }
                        }}
                        placeholder="Nombre completo del miembro *"
                        className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none text-xs bg-white focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        value={noRegSeccional}
                        onChange={(e) => setNoRegSeccional(e.target.value)}
                        placeholder="Seccional (opcional)"
                        className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none text-xs bg-white"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="text"
                        value={noRegNota}
                        onChange={(e) => setNoRegNota(e.target.value)}
                        placeholder="Rol / nota"
                        className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none text-xs bg-white"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleAddMiembroNoRegistrado}
                        disabled={!noRegNombre.trim()}
                        className="w-full py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-xs transition disabled:opacity-40 cursor-pointer shadow-2xs"
                      >
                        + Agregar
                      </button>
                    </div>
                  </div>

                  {miembrosNoRegistrados.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {miembrosNoRegistrados.map((nr, idx) => (
                        <div
                          key={nr.id || idx}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-3xs font-semibold text-emerald-950 shadow-2xs"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{nr.nombre}</span>
                          {nr.seccional && <span className="text-emerald-700">({nr.seccional})</span>}
                          {nr.nota && <span className="text-amber-700">• {nr.nota}</span>}
                          <button
                            type="button"
                            onClick={() => handleRemoveMiembroNoRegistrado(idx)}
                            className="ml-1 text-gray-400 hover:text-red-600 transition cursor-pointer"
                            title="Quitar miembro"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* SECCIÓN: ENLACES ANEXOS Y NOTAS DE MEDIOS */}
              <div className="pt-4 border-t border-gray-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wider flex items-center">
                    <LinkIcon className="w-4 h-4 mr-1.5 text-blue-600" />
                    Notas de Medios, Enlaces y Evidencia Digital ({enlaces.length})
                  </h4>
                  <span className="text-3xs text-gray-400">
                    Opcional: noticias, videos o artículos
                  </span>
                </div>

                <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-200/80 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-5">
                      <input
                        type="text"
                        value={enlaceTitulo}
                        onChange={(e) => setEnlaceTitulo(e.target.value)}
                        placeholder="Título del medio (ej. Reportaje Diario El Mundo)"
                        className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none text-xs bg-white"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <input
                        type="url"
                        value={enlaceUrl}
                        onChange={(e) => setEnlaceUrl(e.target.value)}
                        placeholder="URL completa (ej. https://...)"
                        className="w-full px-3 py-2 border border-gray-300 rounded-xl outline-none text-xs bg-white font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleAddEnlace}
                        disabled={!enlaceUrl.trim()}
                        className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition disabled:opacity-40 cursor-pointer shadow-2xs"
                      >
                        + Anexar
                      </button>
                    </div>
                  </div>

                  {enlaces.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1.5">
                      {enlaces.map((enl, idx) => (
                        <div
                          key={idx}
                          className="inline-flex items-center px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-3xs font-semibold text-blue-900 shadow-2xs"
                        >
                          <ExternalLink className="w-3 h-3 mr-1 text-blue-600" />
                          <span className="truncate max-w-[200px]">{enl.titulo}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveEnlace(idx)}
                            className="ml-1.5 text-gray-400 hover:text-red-600 transition cursor-pointer"
                            title="Eliminar enlace"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-4 border-t border-gray-200 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50 transition font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold shadow-xs transition disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Guardando...' : editingMerito ? 'Guardar Cambios' : 'Registrar Reconocimiento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
