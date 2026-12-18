import React, { useEffect, useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { 
  Users, UserCheck, UserX, Activity, MapPin, BookOpen, AlertTriangle, 
  Cake, Calendar, Download, FileText, Image as ImageIcon, Megaphone, X, 
  ExternalLink, ChevronLeft, ChevronRight, Volume2, Flame, Info, CheckCircle2, 
  Bell, Sparkles, TrendingUp, ShieldCheck, Zap, RefreshCw, Award, Medal, Clock, User
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { toJpeg } from 'html-to-image';
import * as XLSX from 'xlsx';
import { supabase } from '../lib/supabase';
import { getApiUrl } from '../lib/api';
import { usePresence } from '../hooks/usePresence';
import { useSettings } from '../contexts/SettingsContext';
import { useAuth } from '../contexts/AuthContext';
import PresenceModal from '../components/PresenceModal';
import NoticiasBannerSlider from '../components/dashboard/NoticiasBannerSlider';
import ContenidoInteraccionesBar from '../components/dashboard/ContenidoInteraccionesBar';
import ExpandableAnuncioContent from '../components/dashboard/ExpandableAnuncioContent';
import CountdownBannerSection from '../components/dashboard/CountdownBannerSection';
import JuntaDirectivaSection from '../components/dashboard/JuntaDirectivaSection';
import {
  DEFAULT_BANNER_CONFIG,
  fetchNoticiasBannerData,
  NoticiaBannerSlide,
  NoticiasBannerConfig,
} from '../lib/noticiasBanner';
import {
  DEFAULT_COUNTDOWN_CONFIG,
  fetchNoticiasCountdownData,
  NoticiaCountdown,
  NoticiasCountdownConfig,
} from '../lib/noticiasCountdown';
import { formatFechaHoraSV, formatFechaSV } from '../utils/dateUtils';
import { filterVisibleSeccionales } from '../utils/seccionales';
import {
  AudienceContext,
  DashboardBuilderConfig,
  DashboardSectionConfig,
  fetchDashboardBuilderConfig,
  getCachedDashboardBuilderConfig,
  matchesAudience,
} from '../lib/dashboardBuilder';
import {
  AnuncioAudienceContext,
  matchesAnuncioAudience,
  normalizeAnuncioAudience,
  sanitizeAnuncioUrl,
} from '../lib/anunciosAudience';
import DashboardCustomWidgets from '../components/dashboard/DashboardCustomWidgets';
import SmartStorageImage, { resolveStorageImageToDataUrl } from '../components/common/SmartStorageImage';

function DashboardPersonAvatar({
  fotoUrl,
  initials,
  variant = 'pink',
}: {
  fotoUrl?: string | null;
  initials: string;
  variant?: 'pink' | 'blue';
}) {
  const fallbackNode = (
    <div
      className={`h-10 w-10 rounded-full font-bold flex items-center justify-center text-xs shadow-2xs border ${
        variant === 'blue'
          ? 'bg-blue-100/80 text-blue-700 border-blue-200'
          : 'bg-pink-100/80 text-pink-700 border-pink-200'
      }`}
    >
      {initials}
    </div>
  );

  if (fotoUrl) {
    return (
      <SmartStorageImage
        src={fotoUrl}
        alt={initials}
        className="h-10 w-10 rounded-full object-cover object-top border border-gray-200 shadow-2xs bg-gray-50"
        fallback={fallbackNode}
      />
    );
  }

  return fallbackNode;
}

export default function Dashboard() {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const birthdaysRef = useRef<HTMLDivElement>(null);
  const anniversariesRef = useRef<HTMLDivElement>(null);

  // Sistema de presencia en vivo y concurrencia
  const { onlineCount, activeUsers, refreshPresence } = usePresence();
  const { colors } = useSettings();
  const { user, role, tipoCuenta, permissions } = useAuth();
  const canViewOnlineUsers = role === 'admin' || role === 'superadmin' || Boolean(permissions.ver_personas_conectadas);
  const [showPresenceModal, setShowPresenceModal] = useState(false);

  // Configuración dinámica del Dashboard Builder (orden, textos, visibilidad y público objetivo)
  const [builderConfig, setBuilderConfig] = useState<DashboardBuilderConfig>(() =>
    getCachedDashboardBuilderConfig()
  );

  // Estados para Anuncios Institucionales (Cuadro Notificación Slide y Slider Noticias)
  const [anuncios, setAnuncios] = useState<any[]>([]);
  const [dismissedBoxIds, setDismissedBoxIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('cv_dismissed_anuncios') || '[]');
    } catch {
      return [];
    }
  });
  const [boxIndex, setBoxIndex] = useState(0);
  const [isBoxPaused, setIsBoxPaused] = useState(false);
  const boxTouchStartX = useRef<number | null>(null);
  const [tickerIndex, setTickerIndex] = useState(0);
  const [isTickerPaused, setIsTickerPaused] = useState(false);
  const [selectedAnuncioModal, setSelectedAnuncioModal] = useState<any | null>(null);
  const [allSocorristas, setAllSocorristas] = useState<any[]>([]);
  const [recentMeritos, setRecentMeritos] = useState<any[]>([]);
  const [totalMeritosCount, setTotalMeritosCount] = useState<number>(0);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [bannerSlides, setBannerSlides] = useState<NoticiaBannerSlide[]>([]);
  const [bannerConfig, setBannerConfig] = useState<NoticiasBannerConfig>(DEFAULT_BANNER_CONFIG);
  const [countdowns, setCountdowns] = useState<NoticiaCountdown[]>([]);
  const [countdownConfig, setCountdownConfig] = useState<NoticiasCountdownConfig>(DEFAULT_COUNTDOWN_CONFIG);

  useEffect(() => {
    const fetchAllRegisteredSocorristas = async () => {
      const PAGE_SIZE = 1000;
      const allRows: any[] = [];
      let from = 0;
      let lastError: any = null;

      while (true) {
        const { data, error } = await supabase
          .from('socorristas')
          .select(
            'id, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, carnet, estado, sexo, fecha_nacimiento, fecha_ingreso, seccional_id, foto_url'
          )
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);

        if (error) {
          lastError = error;
          break;
        }
        const batch = data || [];
        allRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      return { data: allRows, error: lastError };
    };

    const fetchStats = async () => {
      try {
        const [socRes, allSecRes, curRes, certRes] = await Promise.all([
          fetchAllRegisteredSocorristas(),
          supabase.from('seccionales').select('*'),
          supabase.from('cursos').select('*'),
          supabase.from('socorrista_cursos').select('*')
        ]);

        if (socRes.error) console.error('Error fetching socorristas:', socRes.error);
        if (allSecRes.error) console.error('Error fetching seccionales:', allSecRes.error);
        if (curRes.error) console.error('Error fetching cursos:', curRes.error);
        if (certRes.error) console.error('Error fetching certs:', certRes.error);

        const allSeccionalesRows = allSecRes.data || [];
        const secNameById: Record<number, string> = {};
        allSeccionalesRows.forEach((sec: any) => {
          if (sec?.id != null) {
            secNameById[Number(sec.id)] = sec.nombre || 'Central';
          }
        });

        let socorristas = (socRes.data || []).map((s: any) => ({
          ...s,
          seccionales: {
            nombre: s.seccional_id != null ? secNameById[Number(s.seccional_id)] || 'Central' : 'Central',
          },
        }));

        const seccionales = filterVisibleSeccionales(
          allSeccionalesRows.filter((sec: any) => String(sec?.estado || '').trim().toLowerCase() === 'activa')
        );
        const cursos = curRes.data || [];
        const certs = certRes.data || [];

        // Enriquecer foto_url faltante desde SQLite local solo si existe respaldo local
        try {
          if ((socRes.error && socorristas.length === 0) || socorristas.some((s: any) => !s.foto_url)) {
            const localRes = await fetch(getApiUrl('/api/socorristas'));
            if (localRes.ok) {
              const localSocs = await localRes.json();
              if (Array.isArray(localSocs) && localSocs.length > 0) {
                if (socRes.error && socorristas.length === 0) {
                  socorristas = localSocs;
                } else {
                  socorristas = socorristas.map((s: any) => {
                    if (s.foto_url) return s;
                    const match = localSocs.find(
                      (ls: any) =>
                        Number(ls.id) === Number(s.id) ||
                        (ls.carnet && s.carnet && String(ls.carnet).trim() === String(s.carnet).trim())
                    );
                    return match?.foto_url ? { ...s, foto_url: match.foto_url } : s;
                  });
                }
              }
            }
          }
        } catch (localErr) {
          // Ignorar si /api/socorristas no está disponible
        }

        setAllSocorristas(socorristas);

        const now = new Date();
        const currentMonth = now.getMonth() + 1;
        const currentYear = now.getFullYear();
        const monthNames = [
          "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
          "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
        ];
        const currentMonthName = monthNames[now.getMonth()];

        const isSocorristaActivo = (s: any) =>
          String(s?.estado || '').trim().toLowerCase() === 'activo';

        // KPIs generales basados exclusivamente en los elementos registrados en public.socorristas
        const totalSocorristas = socorristas.length;
        const activos = socorristas.filter((s: any) => isSocorristaActivo(s)).length;
        const inactivos = socorristas.filter((s: any) => !isSocorristaActivo(s)).length;
        
        // Detección robusta de género (admite 'Masculino'/'Femenino', 'M'/'F', 'FEMENINA ', 'MASCULINO ', etc.)
        const isHombre = (val?: string) => {
          if (!val) return false;
          const s = val.trim().toLowerCase();
          return s === 'm' || s.startsWith('masc') || s.includes('hombre');
        };
        const isMujer = (val?: string) => {
          if (!val) return false;
          const s = val.trim().toLowerCase();
          return s === 'f' || s.startsWith('fem') || s.includes('mujer');
        };
        const hombres = socorristas.filter(s => isHombre(s.sexo)).length;
        const mujeres = socorristas.filter(s => isMujer(s.sexo)).length;
        const noDefinido = socorristas.filter(s => !isHombre(s.sexo) && !isMujer(s.sexo)).length;

        const seccionalesActivas = seccionales.length;
        const cursosActivos = cursos.length;

        // Certificaciones por vencer (próximos 30 días o vencidas)
        const certsPorVencer = certs.filter(c => {
          if (!c.fecha_vencimiento) return false;
          const venc = new Date(c.fecha_vencimiento);
          const diffDays = Math.ceil((venc.getTime() - now.getTime()) / (1000 * 3600 * 24));
          return diffDays <= 30;
        }).length;

        // Cumpleañeros del mes actual (ÚNICAMENTE elementos activos)
        const cumpleañeros = socorristas
          .filter(s => {
            if (!isSocorristaActivo(s)) return false;
            if (!s.fecha_nacimiento) return false;
            const nac = new Date(s.fecha_nacimiento + 'T00:00:00');
            return (nac.getMonth() + 1) === currentMonth;
          })
          .map(s => {
            const nac = new Date(s.fecha_nacimiento + 'T00:00:00');
            const edad = currentYear - nac.getFullYear();
            return {
              ...s,
              dia: nac.getDate(),
              edad,
              seccional_nombre: s.seccionales?.nombre || 'Central'
            };
          })
          .sort((a, b) => a.dia - b.dia);

        // Aniversarios institucionales del mes actual (ÚNICAMENTE elementos activos con 1 año o más de servicio)
        const aniversarios = socorristas
          .filter(s => {
            if (!isSocorristaActivo(s)) return false;
            if (!s.fecha_ingreso) return false;
            const ing = new Date(s.fecha_ingreso + 'T00:00:00');
            if (isNaN(ing.getTime())) return false;
            const years = currentYear - ing.getFullYear();
            return (ing.getMonth() + 1) === currentMonth && years >= 1;
          })
          .map(s => {
            const ing = new Date(s.fecha_ingreso + 'T00:00:00');
            const años = currentYear - ing.getFullYear();
            return {
              ...s,
              dia: ing.getDate(),
              años,
              seccional_nombre: s.seccionales?.nombre || 'Central'
            };
          })
          .sort((a, b) => a.dia - b.dia);

        // Distribución por Seccional
        const elementosPorSeccionalMap: { [key: string]: number } = {};
        socorristas.forEach(s => {
          const secName = s.seccionales?.nombre || 'Central';
          elementosPorSeccionalMap[secName] = (elementosPorSeccionalMap[secName] || 0) + 1;
        });

        const elementosPorSeccional = Object.entries(elementosPorSeccionalMap).map(([nombre, cantidad]) => ({
          nombre,
          cantidad
        }));

        setStats({
          kpis: {
            totalSocorristas,
            activos,
            inactivos,
            hombres,
            mujeres,
            noDefinido,
            seccionalesActivas,
            cursosActivos,
            certsPorVencer
          },
          charts: {
            elementosPorSeccional
          },
          cumpleañeros,
          aniversarios,
          currentMonthName
        });

        // Cargar méritos y condecoraciones institucionales (siempre priorizando el último mérito agregado)
        try {
          let listMeritos: any[] = [];
          const { data: merData, error: merErr } = await supabase
            .from('meritos')
            .select('*')
            .order('created_at', { ascending: false })
            .order('id', { ascending: false });

          if (!merErr && merData && merData.length > 0) {
            listMeritos = merData;
          }

          // Cargar respaldo en configuracion para fallback o enriquecer campos nuevos pre-migración
          let backupMeritos: any[] = [];
          try {
            const { data: confRow } = await supabase
              .from('configuracion')
              .select('valor')
              .eq('clave', 'sistema_meritos')
              .maybeSingle();
            if (confRow?.valor) {
              const parsed = JSON.parse(confRow.valor);
              if (Array.isArray(parsed)) backupMeritos = parsed;
            }
          } catch {}

          if (listMeritos.length === 0 && backupMeritos.length > 0) {
            listMeritos = backupMeritos.sort((a: any, b: any) => {
              const ta = new Date(a.created_at || a.fecha_merito || 0).getTime();
              const tb = new Date(b.created_at || b.fecha_merito || 0).getTime();
              return tb - ta;
            });
          } else if (listMeritos.length > 0 && backupMeritos.length > 0) {
            const backupById = new Map<string, any>();
            backupMeritos.forEach((bm: any) => {
              if (bm?.id != null) backupById.set(String(bm.id), bm);
            });
            listMeritos = listMeritos.map((m: any) => {
              const bm = m?.id != null ? backupById.get(String(m.id)) : null;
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
          }

          // Ordenar méritos por fecha más reciente del acontecimiento / misión (no por fecha de entrada)
          const parseMeritoDateMs = (raw: unknown): number => {
            if (!raw) return 0;
            const str = String(raw).trim();
            if (!str) return 0;
            const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
            if (isoMatch) {
              return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])).getTime();
            }
            const dmyMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str);
            if (dmyMatch) {
              return new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1])).getTime();
            }
            const parsed = new Date(str).getTime();
            return Number.isNaN(parsed) ? 0 : parsed;
          };

          listMeritos = [...listMeritos].sort((a: any, b: any) => {
            const eventA = parseMeritoDateMs(a.fecha_evento || a.fecha_merito || a.fecha_otorgamiento);
            const eventB = parseMeritoDateMs(b.fecha_evento || b.fecha_merito || b.fecha_otorgamiento);
            if (eventB !== eventA) return eventB - eventA;
            const createdA = parseMeritoDateMs(a.created_at);
            const createdB = parseMeritoDateMs(b.created_at);
            if (createdB !== createdA) return createdB - createdA;
            return Number(b.id || 0) - Number(a.id || 0);
          });

          // Enriquecer fotos de elementos asignados desde la lista en vivo de socorristas
          const socById = new Map<number, any>();
          const socByCarnet = new Map<string, any>();
          socorristas.forEach((s: any) => {
            if (s?.id != null) socById.set(Number(s.id), s);
            if (s?.carnet) socByCarnet.set(String(s.carnet).trim().toUpperCase(), s);
          });

          const enrichedMeritos = listMeritos.map((m: any) => ({
            ...m,
            socorristas_asignados: Array.isArray(m.socorristas_asignados)
              ? m.socorristas_asignados.map((sa: any) => {
                  const saCarnet = sa?.socorrista_carnet || sa?.carnet || '';
                  const live =
                    (sa?.socorrista_id != null ? socById.get(Number(sa.socorrista_id)) : undefined) ||
                    (saCarnet ? socByCarnet.get(String(saCarnet).trim().toUpperCase()) : undefined);
                  return {
                    ...sa,
                    socorrista_nombre:
                      sa?.socorrista_nombre ||
                      sa?.nombre ||
                      (live ? `${live.primer_nombre || ''} ${live.primer_apellido || ''}`.trim() : 'Elemento'),
                    socorrista_carnet: saCarnet || live?.carnet || '',
                    foto_url: live?.foto_url || sa?.foto_url || null,
                    seccional_nombre: sa?.seccional_nombre || sa?.seccional || live?.seccionales?.nombre || '',
                  };
                })
              : [],
            miembros_no_registrados: Array.isArray(m.miembros_no_registrados) ? m.miembros_no_registrados : [],
          }));

          setTotalMeritosCount(enrichedMeritos.length);
          setRecentMeritos(enrichedMeritos.slice(0, 6));
        } catch (mErr) {
          console.warn('Aviso cargando méritos en dashboard:', mErr);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    const fetchDashboardAnuncios = async () => {
      let localAudienceMap: Record<string, any> = {};
      try {
        const stored = localStorage.getItem('cv_anuncios_local');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            parsed.forEach((a: any) => {
              if (a?.id && a?.audiencia) {
                localAudienceMap[a.id] = normalizeAnuncioAudience(a.audiencia);
              }
            });
          }
        }
      } catch {
        // ignore localStorage read errors
      }

      const normalizeRow = (row: any) => ({
        ...row,
        mostrar_cuadro_dashboard: Boolean(row.mostrar_cuadro_dashboard),
        mostrar_ticker_dashboard: Boolean(row.mostrar_ticker_dashboard),
        activo: Boolean(row.activo),
        audiencia:
          row.audiencia !== undefined && row.audiencia !== null
            ? normalizeAnuncioAudience(row.audiencia)
            : localAudienceMap[row.id] || normalizeAnuncioAudience(null),
      });

      try {
        const { data, error } = await supabase
          .from('anuncios')
          .select('*')
          .eq('activo', true)
          .order('prioridad', { ascending: true })
          .order('created_at', { ascending: false });

        if (!error && data && data.length > 0) {
          setAnuncios(data.map(normalizeRow));
          return;
        }

        const res = await fetch('/api/anuncios');
        if (res.ok) {
          const localData = await res.json();
          if (localData && localData.length > 0) {
            setAnuncios(localData.filter((a: any) => a.activo).map(normalizeRow));
            return;
          }
        }

        const stored = localStorage.getItem('cv_anuncios_local');
        if (stored) {
          setAnuncios(JSON.parse(stored).filter((a: any) => a.activo).map(normalizeRow));
        }
      } catch (e) {
        console.warn('Error fetching dashboard anuncios:', e);
        const stored = localStorage.getItem('cv_anuncios_local');
        if (stored) {
          setAnuncios(JSON.parse(stored).filter((a: any) => a.activo).map(normalizeRow));
        }
      }
    };

    const fetchBanner = async () => {
      try {
        const res = await fetchNoticiasBannerData(false);
        setBannerSlides(res.slides);
        setBannerConfig(res.config);
      } catch (e) {
        console.warn('Error cargando banner de noticias:', e);
      }
    };

    const fetchCountdowns = async () => {
      try {
        const res = await fetchNoticiasCountdownData(false);
        setCountdowns(res.countdowns);
        setCountdownConfig(res.config);
      } catch (e) {
        console.warn('Error cargando banner countdown:', e);
      }
    };

    const loadBuilder = async () => {
      try {
        const cfg = await fetchDashboardBuilderConfig();
        setBuilderConfig(cfg);
      } catch {}
    };

    fetchStats();
    fetchDashboardAnuncios();
    fetchBanner();
    fetchCountdowns();
    loadBuilder();

    window.addEventListener('dashboard_builder_updated', loadBuilder);
    return () => {
      window.removeEventListener('dashboard_builder_updated', loadBuilder);
    };
  }, []);

  const anuncioAudienceCtx: AnuncioAudienceContext = {
    userId: user?.id || null,
    role: role || 'usuario',
    tipoCuenta: tipoCuenta === 'socorrista' ? 'socorrista' : 'sistema',
    isSuperAdmin:
      role === 'admin' || role === 'superadmin' || user?.email === 'christopher.snap@gmail.com',
  };

  const nowTs = Date.now();
  const validAnuncios = anuncios.filter(
    (a) =>
      a.activo &&
      (!a.fecha_expiracion || new Date(a.fecha_expiracion).getTime() > nowTs) &&
      matchesAnuncioAudience(a.audiencia, anuncioAudienceCtx)
  );
  const activeBoxAnuncios = validAnuncios.filter(
    (a) => a.mostrar_cuadro_dashboard && !dismissedBoxIds.includes(a.id)
  );
  const tickerAnuncios = validAnuncios.filter((a) => a.mostrar_ticker_dashboard);

  // Slide automático para el cuadro de anuncios cuando hay 2 o más anuncios visibles para el usuario
  useEffect(() => {
    if (isBoxPaused || Boolean(selectedAnuncioModal) || activeBoxAnuncios.length <= 1) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const timer = setInterval(() => {
      setBoxIndex((prev) => (prev + 1) % activeBoxAnuncios.length);
    }, 7000);

    return () => clearInterval(timer);
  }, [activeBoxAnuncios.length, isBoxPaused, selectedAnuncioModal]);

  // Cerrar modal de anuncio con tecla Escape
  useEffect(() => {
    if (!selectedAnuncioModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedAnuncioModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedAnuncioModal]);

  // Ticker interval para cambiar titulares automáticamente según anuncios de la audiencia
  useEffect(() => {
    if (isTickerPaused || tickerAnuncios.length <= 1) return;

    const timer = setInterval(() => {
      setTickerIndex((prev) => (prev + 1) % tickerAnuncios.length);
    }, 4500);

    return () => clearInterval(timer);
  }, [tickerAnuncios.length, isTickerPaused]);

  const handleDismissBox = (anuncioId: string) => {
    const updated = [...dismissedBoxIds, anuncioId];
    setDismissedBoxIds(updated);
    const remainingCount = Math.max(activeBoxAnuncios.length - 1, 1);
    setBoxIndex((prev) => prev % remainingCount);
    try {
      localStorage.setItem('cv_dismissed_anuncios', JSON.stringify(updated));
    } catch (e) {
      console.error(e);
    }
  };

  const exportToExcel = (data: any[], fileName: string) => {
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Datos");
    XLSX.writeFile(wb, `${fileName}.xlsx`);
  };

  const [exportingImageKey, setExportingImageKey] = useState<string | null>(null);

  const exportToImage = async (ref: React.RefObject<HTMLDivElement | null>, fileName: string, key?: string) => {
    const node = ref.current;
    if (!node) return;
    
    if (key) setExportingImageKey(key);
    setExportNotice(null);

    // 1. Detectar todos los contenedores con límite de altura y scroll dentro del cuadro
    const scrollContainers = node.querySelectorAll<HTMLElement>('.overflow-y-auto, [class*="max-h-"], .custom-scrollbar');
    
    // Guardar estilos previos para restaurarlos fielmente luego de la exportación
    const originalStyles = Array.from(scrollContainers).map(el => ({
      el,
      maxHeight: el.style.maxHeight,
      overflow: el.style.overflow,
      overflowY: el.style.overflowY,
      height: el.style.height,
      paddingRight: el.style.paddingRight
    }));

    const origNodeHeight = node.style.height;
    const origNodeMaxHeight = node.style.maxHeight;
    const origNodeOverflow = node.style.overflow;

    // Guardar y pre-convertir todas las imágenes a data: URLs para evitar pérdida por CORS en html-to-image
    const imgElements = Array.from(node.querySelectorAll<HTMLImageElement>('img'));
    const originalImgStates = imgElements.map((img) => ({
      img,
      src: img.getAttribute('src') || '',
      srcset: img.getAttribute('srcset'),
      crossOrigin: img.getAttribute('crossorigin'),
    }));

    try {
      // 2. Extender temporalmente al 100% de la altura para incluir a todas las personas del listado
      scrollContainers.forEach(el => {
        el.style.setProperty('max-height', 'none', 'important');
        el.style.setProperty('overflow', 'visible', 'important');
        el.style.setProperty('overflow-y', 'visible', 'important');
        el.style.setProperty('height', 'auto', 'important');
        el.style.setProperty('padding-right', '0px', 'important');
      });

      node.style.setProperty('height', 'auto', 'important');
      node.style.setProperty('max-height', 'none', 'important');
      node.style.setProperty('overflow', 'visible', 'important');

      // 3. Incrustar cada fotografía como data: URL inline (evita bloques en blanco en Supabase Storage / externos)
      await Promise.all(
        imgElements.map(async (img) => {
          const rawCandidate =
            img.getAttribute('data-storage-src') ||
            img.currentSrc ||
            img.getAttribute('src') ||
            '';
          if (!rawCandidate || rawCandidate.startsWith('data:image/')) return;
          const inlineDataUrl = await resolveStorageImageToDataUrl(rawCandidate);
          if (inlineDataUrl) {
            img.removeAttribute('srcset');
            img.removeAttribute('crossorigin');
            img.src = inlineDataUrl;
            try {
              if (typeof img.decode === 'function') {
                await Promise.race([
                  img.decode(),
                  new Promise((r) => setTimeout(r, 400)),
                ]);
              }
            } catch {}
          }
        })
      );

      // 4. Pequeña espera para reflow del DOM y pintado de las imágenes inline
      await new Promise(resolve => setTimeout(resolve, 160));

      // 5. Capturar en alta resolución (pixelRatio: 2) excluyendo botones de descarga
      const dataUrl = await toJpeg(node, { 
        quality: 0.95, 
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        cacheBust: false,
        filter: (domNode: HTMLElement) => {
          if (domNode.classList && domNode.classList.contains('no-export-btn')) {
            return false;
          }
          return true;
        }
      });

      // 6. Descargar la imagen completa
      const link = document.createElement('a');
      link.download = `${fileName}.jpg`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Error al generar la imagen completa:', err);
      // Intento de respaldo sin filtro
      try {
        const fallbackUrl = await toJpeg(node, { quality: 0.92, backgroundColor: '#ffffff', cacheBust: false });
        const link = document.createElement('a');
        link.download = `${fileName}.jpg`;
        link.href = fallbackUrl;
        link.click();
      } catch (fallbackErr) {
        console.error('Error en captura de respaldo:', fallbackErr);
        setExportNotice('No se pudo generar la imagen completa del listado. Por favor intenta nuevamente.');
      }
    } finally {
      // 7. Restaurar inmediatamente los src originales de imágenes y el scroll del cuadro
      originalImgStates.forEach(({ img, src, srcset, crossOrigin }) => {
        if (src) img.setAttribute('src', src);
        if (srcset !== null) img.setAttribute('srcset', srcset);
        if (crossOrigin !== null) img.setAttribute('crossorigin', crossOrigin);
      });

      originalStyles.forEach(({ el, maxHeight, overflow, overflowY, height, paddingRight }) => {
        el.style.maxHeight = maxHeight;
        el.style.overflow = overflow;
        el.style.overflowY = overflowY;
        el.style.height = height;
        el.style.paddingRight = paddingRight;
      });

      node.style.height = origNodeHeight;
      node.style.maxHeight = origNodeMaxHeight;
      node.style.overflow = origNodeOverflow;

      if (key) setExportingImageKey(null);
    }
  };

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <div className="w-12 h-12 rounded-full border-3 border-emerald-500/20 border-t-emerald-600 animate-spin"></div>
      <p className="mt-4 text-xs font-semibold text-gray-500 tracking-wide uppercase">Cargando estadísticas institucionales...</p>
    </div>
  );

  if (!stats) return (
    <div className="p-8 text-center bg-white rounded-3xl border border-red-200 text-red-600 max-w-md mx-auto my-12 shadow-sm">
      <AlertTriangle className="w-8 h-8 mx-auto mb-2 text-red-500" />
      <p className="font-bold">Error al sincronizar estadísticas</p>
      <p className="text-xs text-gray-500 mt-1">Por favor recargue la página o verifique la conexión.</p>
    </div>
  );

  // KPI Cards Estilo iOS Widget
  const kpiWidgets = [
    { 
      name: 'Total Elementos', 
      value: stats.kpis.totalSocorristas, 
      icon: Users, 
      iconBg: 'bg-blue-500/10 text-blue-600 border border-blue-500/15',
      trend: 'Personal registrado',
    },
    { 
      name: 'Elementos Activos', 
      value: stats.kpis.activos, 
      icon: UserCheck, 
      iconBg: 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/15',
      trend: 'En servicio activo',
    },
    { 
      name: 'Inactivos / Permiso', 
      value: stats.kpis.inactivos, 
      icon: UserX, 
      iconBg: 'bg-slate-500/10 text-slate-600 border border-slate-500/15',
      trend: 'Bajas temporales',
    },
    { 
      name: 'Seccionales Activas', 
      value: stats.kpis.seccionalesActivas, 
      icon: MapPin, 
      iconBg: 'bg-purple-500/10 text-purple-600 border border-purple-500/15',
      trend: 'Bases en El Salvador',
    },
    { 
      name: 'Cursos Impartidos', 
      value: stats.kpis.cursosActivos, 
      icon: BookOpen, 
      iconBg: 'bg-indigo-500/10 text-indigo-600 border border-indigo-500/15',
      trend: 'Capacitaciones vigentes',
    },
    { 
      name: 'Certs. por Vencer', 
      value: stats.kpis.certsPorVencer, 
      icon: AlertTriangle, 
      iconBg: 'bg-amber-500/10 text-amber-600 border border-amber-500/15',
      trend: 'Requieren renovación',
    },
  ];

  const totalGender = (stats?.kpis?.hombres || 0) + (stats?.kpis?.mujeres || 0) + (stats?.kpis?.noDefinido || 0);

  const rawGenderData = [
    { name: 'Hombres', value: stats?.kpis?.hombres || 0, color: '#10b981' },
    { name: 'Mujeres', value: stats?.kpis?.mujeres || 0, color: '#f59e0b' },
    ...(stats?.kpis?.noDefinido > 0 ? [{ name: 'Sin especificar', value: stats.kpis.noDefinido, color: '#6366f1' }] : [])
  ];

  const genderData = totalGender > 0 
    ? rawGenderData.filter(d => d.value > 0)
    : [{ name: 'Sin registros', value: 1, color: '#cbd5e1' }];
  const COLORS = ['#10b981', '#f59e0b', '#6366f1'];

  const safeBoxIndex =
    activeBoxAnuncios.length > 0 ? boxIndex % activeBoxAnuncios.length : 0;
  const currentBoxAnuncio =
    activeBoxAnuncios.length > 0 ? activeBoxAnuncios[safeBoxIndex] : null;

  const currentTickerAnuncio =
    tickerAnuncios.length > 0
      ? tickerAnuncios[tickerIndex % tickerAnuncios.length]
      : null;

  const audienceCtx: AudienceContext = {
    role: role || 'usuario',
    tipoCuenta: tipoCuenta === 'socorrista' ? 'socorrista' : 'sistema',
    isSuperAdmin:
      role === 'admin' || role === 'superadmin' || user?.email === 'christopher.snap@gmail.com',
  };

  const kpiByKey: Record<string, (typeof kpiWidgets)[number]> = {
    totalSocorristas: kpiWidgets[0],
    activos: kpiWidgets[1],
    inactivos: kpiWidgets[2],
    seccionalesActivas: kpiWidgets[3],
    cursosActivos: kpiWidgets[4],
    certsPorVencer: kpiWidgets[5],
  };

  const visibleSections = (builderConfig?.sections || []).filter(
    (sec) => sec.visible && matchesAudience(sec.audience, audienceCtx)
  );

  const renderConfiguredSection = (sec: DashboardSectionConfig) => {
    const visibleInnerItems = (sec.items || []).filter(
      (it) => it.visible && matchesAudience(it.audience, audienceCtx)
    );

    if (sec.type === 'hero_header') {
      const showOnlineCounter =
        !sec.items || visibleInnerItems.some((it) => it.key === 'online_counter');
      const showOfficialDate =
        !sec.items || visibleInnerItems.some((it) => it.key === 'official_date');

      return (
        <div key={sec.id} className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-1">
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-[10px] font-bold tracking-widest uppercase text-emerald-700 bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/20">
                {sec.eyebrow || 'Cruz Verde Salvadoreña'}
              </span>
              <span className="text-gray-300">•</span>
              <span className="text-xs text-gray-500 font-medium">
                {sec.subtitle || 'Centro de Operaciones y Estadísticas'}
              </span>
            </div>
            <h1 className="mt-1 text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight text-gray-900">
              {sec.title || 'Dashboard Institucional'}
            </h1>
          </div>

          {(showOnlineCounter || showOfficialDate) && (
            <div className="flex flex-wrap items-center gap-2.5">
              {showOnlineCounter &&
                (canViewOnlineUsers ? (
                  <button
                    onClick={() => setShowPresenceModal(true)}
                    className="group inline-flex items-center space-x-2 px-3.5 py-2 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-900 text-xs font-bold transition-all shadow-2xs hover:scale-102 cursor-pointer active:scale-98"
                    title="Haz clic para ver concurrencia y detalles de usuarios conectados"
                  >
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                    </span>
                    <span className="font-semibold text-emerald-950">
                      {onlineCount} {onlineCount === 1 ? 'persona conectada' : 'personas conectadas'}
                    </span>
                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-200/60 px-2 py-0.5 rounded-full">
                      En vivo
                    </span>
                  </button>
                ) : (
                  <div className="inline-flex items-center space-x-2 px-3.5 py-2 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-900 text-xs font-bold shadow-2xs select-none">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                    </span>
                    <span className="font-semibold text-emerald-950">
                      {onlineCount} {onlineCount === 1 ? 'persona conectada' : 'personas conectadas'}
                    </span>
                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-200/60 px-2 py-0.5 rounded-full">
                      En vivo
                    </span>
                  </div>
                ))}

              {showOfficialDate && (
                <div className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-full bg-white/90 border border-gray-200/80 text-gray-700 text-xs font-semibold shadow-2xs">
                  <Calendar className="w-3.5 h-3.5 text-gray-400" />
                  <span className="capitalize">
                    {formatFechaSV(new Date(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    if (sec.type === 'banner_noticias') {
      return (
        <div key={sec.id}>
          {sec.title && <h2 className="text-base font-bold text-slate-900 mb-3">{sec.title}</h2>}
          <NoticiasBannerSlider slides={bannerSlides} config={bannerConfig} />
        </div>
      );
    }

    if (sec.type === 'countdown_eventos') {
      return (
        <div key={sec.id}>
          {sec.title && <h2 className="text-base font-bold text-slate-900 mb-3">{sec.title}</h2>}
          <CountdownBannerSection countdowns={countdowns} config={countdownConfig} />
        </div>
      );
    }

    if (sec.type === 'anuncios_box') {
      if (!currentBoxAnuncio) return null;

      const safeImageUrl = sanitizeAnuncioUrl(currentBoxAnuncio.imagen_url, { allowBlob: true });
      const safeFileUrl = sanitizeAnuncioUrl(currentBoxAnuncio.archivo_url, { allowBlob: true });
      const safeLinkUrl = sanitizeAnuncioUrl(currentBoxAnuncio.enlace_url);
      const hasMultipleSlides = activeBoxAnuncios.length > 1;

      const goPrevSlide = () =>
        setBoxIndex((prev) => (prev - 1 + activeBoxAnuncios.length) % activeBoxAnuncios.length);
      const goNextSlide = () =>
        setBoxIndex((prev) => (prev + 1) % activeBoxAnuncios.length);

      return (
        <div
          key={sec.id}
          onMouseEnter={() => setIsBoxPaused(true)}
          onMouseLeave={() => setIsBoxPaused(false)}
          onFocus={() => setIsBoxPaused(true)}
          onBlur={() => setIsBoxPaused(false)}
          onTouchStart={(e) => {
            boxTouchStartX.current = e.touches[0].clientX;
            setIsBoxPaused(true);
          }}
          onTouchEnd={(e) => {
            if (boxTouchStartX.current !== null && hasMultipleSlides) {
              const delta = e.changedTouches[0].clientX - boxTouchStartX.current;
              if (Math.abs(delta) > 40) {
                if (delta < 0) goNextSlide();
                else goPrevSlide();
              }
            }
            boxTouchStartX.current = null;
            setIsBoxPaused(false);
          }}
          style={{
            backgroundColor: (currentBoxAnuncio.tipo === 'urgente' || currentBoxAnuncio.tipo === 'alerta') ? undefined : colors.anuncioBg || undefined,
            borderColor: (currentBoxAnuncio.tipo === 'urgente' || currentBoxAnuncio.tipo === 'alerta') ? undefined : colors.anuncioBorder || undefined,
            color: colors.anuncioText || undefined
          }}
          className={`relative rounded-3xl border p-5 sm:p-7 shadow-sm transition-all duration-300 backdrop-blur-md ${
          currentBoxAnuncio.tipo === 'urgente' 
            ? 'bg-gradient-to-br from-red-50/90 via-rose-50/80 to-white border-red-200/80 text-red-950'
            : currentBoxAnuncio.tipo === 'alerta'
              ? 'bg-gradient-to-br from-amber-50/90 via-yellow-50/80 to-white border-amber-200/80 text-amber-950'
              : currentBoxAnuncio.tipo === 'exito'
                ? 'bg-gradient-to-br from-emerald-50/90 via-teal-50/80 to-white border-emerald-200/80 text-emerald-950'
                : currentBoxAnuncio.tipo === 'evento'
                  ? 'bg-gradient-to-br from-purple-50/90 via-fuchsia-50/80 to-white border-purple-200/80 text-purple-950'
                  : 'bg-gradient-to-br from-emerald-50/60 via-white to-gray-50/60 border-emerald-200/70 text-gray-900'
        }`}>
          <button
            onClick={() => handleDismissBox(currentBoxAnuncio.id)}
            className="absolute top-4 right-4 sm:top-5 sm:right-5 p-2 rounded-full text-gray-400 hover:text-gray-700 hover:bg-black/5 transition-all focus:outline-none cursor-pointer"
            title="Cerrar notificación (no volver a mostrar en esta sesión)"
          >
            <X className="w-4 h-4" />
          </button>

          <div key={currentBoxAnuncio.id} className="flex items-start space-x-4 pr-8 sm:pr-10 animate-in fade-in duration-300">
            <div className={`p-3 sm:p-3.5 rounded-2xl flex-shrink-0 shadow-xs ${
              currentBoxAnuncio.tipo === 'urgente'
                ? 'bg-red-600 text-white'
                : currentBoxAnuncio.tipo === 'alerta'
                  ? 'bg-amber-600 text-white'
                  : currentBoxAnuncio.tipo === 'exito'
                    ? 'bg-emerald-600 text-white'
                    : currentBoxAnuncio.tipo === 'evento'
                      ? 'bg-purple-600 text-white'
                      : 'bg-emerald-700 text-white'
            }`}>
              {currentBoxAnuncio.tipo === 'urgente' ? (
                <Flame className="w-6 h-6 animate-pulse" />
              ) : currentBoxAnuncio.tipo === 'alerta' ? (
                <AlertTriangle className="w-6 h-6" />
              ) : currentBoxAnuncio.tipo === 'exito' ? (
                <CheckCircle2 className="w-6 h-6" />
              ) : currentBoxAnuncio.tipo === 'evento' ? (
                <Calendar className="w-6 h-6" />
              ) : (
                <Megaphone className="w-6 h-6" />
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                  currentBoxAnuncio.tipo === 'urgente'
                    ? 'bg-red-200/80 text-red-900 border border-red-300/60'
                    : currentBoxAnuncio.tipo === 'alerta'
                      ? 'bg-amber-200/80 text-amber-900 border border-amber-300/60'
                      : currentBoxAnuncio.tipo === 'exito'
                        ? 'bg-emerald-200/80 text-emerald-900 border border-emerald-300/60'
                        : currentBoxAnuncio.tipo === 'evento'
                          ? 'bg-purple-200/80 text-purple-900 border border-purple-300/60'
                          : 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                }`}>
                  {currentBoxAnuncio.tipo === 'urgente' ? 'Aviso Urgente' : currentBoxAnuncio.tipo === 'alerta' ? 'Alerta Operativa' : currentBoxAnuncio.tipo === 'exito' ? 'Logro Institucional' : currentBoxAnuncio.tipo === 'evento' ? 'Convocatoria' : (sec.eyebrow || 'Aviso Oficial')}
                </span>

                <span
                  className="text-2xs text-gray-600 font-medium flex items-center"
                  title={
                    currentBoxAnuncio.created_at
                      ? `Publicado el ${formatFechaHoraSV(currentBoxAnuncio.created_at)}`
                      : undefined
                  }
                >
                  <Calendar className="w-3 h-3 mr-1 text-gray-400 shrink-0" />
                  <span>
                    Publicado el{' '}
                    {formatFechaSV(currentBoxAnuncio.created_at || new Date(), {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                </span>

                {hasMultipleSlides && (
                  <div className="flex items-center space-x-1 ml-auto text-2xs font-bold text-gray-700 bg-white/90 px-2 py-1 rounded-full border border-gray-200/80 shadow-2xs">
                    <button 
                      type="button"
                      onClick={goPrevSlide}
                      className="p-0.5 hover:text-emerald-700 hover:bg-gray-100 rounded-full transition-colors cursor-pointer"
                      title="Anterior anuncio"
                      aria-label="Anterior anuncio"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 tabular-nums">{safeBoxIndex + 1} / {activeBoxAnuncios.length}</span>
                    <button 
                      type="button"
                      onClick={goNextSlide}
                      className="p-0.5 hover:text-emerald-700 hover:bg-gray-100 rounded-full transition-colors cursor-pointer"
                      title="Siguiente anuncio"
                      aria-label="Siguiente anuncio"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Contenido con altura general uniforme; expandir/ver más abre el modal detallado */}
              <ExpandableAnuncioContent
                contentKey={currentBoxAnuncio.id}
                collapsedHeightPx={124}
                uniformHeight
                onOpenModal={() => setSelectedAnuncioModal(currentBoxAnuncio)}
                alwaysShowModalButton
                modalButtonLabel="Expandir / Ver más"
                footerExtra={
                  (safeFileUrl || safeLinkUrl || safeImageUrl) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                      {safeImageUrl && (
                        <button
                          type="button"
                          onClick={() => setSelectedAnuncioModal(currentBoxAnuncio)}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/80 hover:bg-white text-slate-700 border border-slate-200/90 cursor-pointer transition-colors"
                        >
                          <ImageIcon className="w-3 h-3 text-slate-500" />
                          <span>Imagen</span>
                        </button>
                      )}
                      {safeFileUrl && (
                        <a
                          href={safeFileUrl}
                          download={currentBoxAnuncio.archivo_nombre || 'documento'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100/90 hover:bg-emerald-200/90 text-emerald-900 border border-emerald-300/80 transition-colors"
                          title={`Descargar ${currentBoxAnuncio.archivo_nombre || 'archivo adjunto'}`}
                        >
                          <Download className="w-3 h-3 text-emerald-700" />
                          <span>Adjunto</span>
                        </a>
                      )}
                      {safeLinkUrl && (
                        <a
                          href={safeLinkUrl}
                          target={safeLinkUrl.startsWith('http') ? '_blank' : '_self'}
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-100/90 hover:bg-blue-200/90 text-blue-900 border border-blue-300/80 transition-colors"
                        >
                          <span>{currentBoxAnuncio.enlace_texto || 'Enlace'}</span>
                          <ExternalLink className="w-3 h-3 text-blue-700" />
                        </a>
                      )}
                    </div>
                  )
                }
                fadeGradientClass={
                  currentBoxAnuncio.tipo === 'urgente'
                    ? 'from-rose-50 via-rose-50/75 to-transparent'
                    : currentBoxAnuncio.tipo === 'alerta'
                    ? 'from-amber-50 via-amber-50/75 to-transparent'
                    : currentBoxAnuncio.tipo === 'exito'
                    ? 'from-emerald-50 via-emerald-50/75 to-transparent'
                    : currentBoxAnuncio.tipo === 'evento'
                    ? 'from-purple-50 via-purple-50/75 to-transparent'
                    : 'from-white via-white/80 to-transparent'
                }
              >
                <div className={safeImageUrl ? 'flex items-start gap-3.5' : ''}>
                  <div className="flex-1 min-w-0">
                    <h3
                      onClick={() => setSelectedAnuncioModal(currentBoxAnuncio)}
                      className="text-base sm:text-lg font-black text-gray-900 leading-snug cursor-pointer hover:text-emerald-800 transition-colors"
                    >
                      {currentBoxAnuncio.titulo}
                    </h3>
                    <p className="mt-1.5 text-xs sm:text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                      {currentBoxAnuncio.contenido}
                    </p>
                  </div>

                  {safeImageUrl && (
                    <button
                      type="button"
                      onClick={() => setSelectedAnuncioModal(currentBoxAnuncio)}
                      className="hidden sm:block w-32 h-24 rounded-2xl overflow-hidden border border-gray-200/80 shadow-xs bg-white/80 shrink-0 cursor-pointer group"
                      title="Ver imagen y detalles completos"
                    >
                      <img
                        src={safeImageUrl}
                        alt={currentBoxAnuncio.titulo}
                        className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-200"
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                    </button>
                  )}
                </div>
              </ExpandableAnuncioContent>

              {/* Vistas y reacciones positivas del anuncio */}
              <div className="mt-3.5 pt-3 border-t border-gray-200/60">
                <ContenidoInteraccionesBar
                  itemType="anuncio"
                  itemId={String(currentBoxAnuncio.id)}
                  itemTitle={currentBoxAnuncio.titulo}
                  variant="light"
                />
              </div>

              {hasMultipleSlides && (
                <div className="mt-3.5 pt-3 border-t border-gray-200/60 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {activeBoxAnuncios.map((item, idx) => {
                      const isActive = idx === safeBoxIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setBoxIndex(idx)}
                          aria-label={`Ver anuncio ${idx + 1}: ${item.titulo}`}
                          title={item.titulo}
                          className={`h-2 rounded-full transition-all duration-200 cursor-pointer ${
                            isActive
                              ? 'w-7 bg-emerald-600'
                              : 'w-2 bg-gray-300 hover:bg-gray-400'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span className="text-[11px] font-medium text-gray-500 hidden sm:inline">
                    {isBoxPaused || Boolean(selectedAnuncioModal) ? 'Slide en pausa' : 'Slide automático'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (sec.type === 'ticker_noticias') {
      if (!(tickerAnuncios.length > 0 && currentTickerAnuncio)) return null;
      return (
        <div
          key={sec.id}
          onMouseEnter={() => setIsTickerPaused(true)}
          onMouseLeave={() => setIsTickerPaused(false)}
          style={{
            backgroundColor: colors.tickerBg || '#0a0f0d',
            borderColor: 'rgba(255, 255, 255, 0.1)'
          }}
          className="text-white rounded-2xl shadow-sm border p-2.5 sm:p-3 flex items-center justify-between gap-3 overflow-hidden transition-all backdrop-blur-md"
        >
          <div 
            style={{
              backgroundColor: colors.tickerBadgeBg || '#059669',
              color: colors.tickerBadgeText || '#ffffff'
            }}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold uppercase tracking-wider flex-shrink-0 shadow-xs"
          >
            <Volume2 className="w-3.5 h-3.5 animate-pulse text-amber-300" />
            <span>{sec.title || 'NOTICIAS CVS:'}</span>
          </div>

          <div 
            onClick={() => setSelectedAnuncioModal(currentTickerAnuncio)}
            className="flex-1 min-w-0 cursor-pointer group flex items-center space-x-2 overflow-hidden py-0.5"
            title="Clic para leer anuncio completo y descargar archivos"
          >
            <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase flex-shrink-0 ${
              currentTickerAnuncio.tipo === 'urgente'
                ? 'bg-red-600 text-white'
                : currentTickerAnuncio.tipo === 'alerta'
                  ? 'bg-amber-600 text-white'
                  : currentTickerAnuncio.tipo === 'exito'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-blue-600 text-white'
            }`}>
              {currentTickerAnuncio.tipo}
            </span>
            <span 
              style={{ color: colors.tickerText || '#f3f4f6' }}
              className="font-bold text-xs sm:text-sm group-hover:underline truncate transition-colors"
            >
              {currentTickerAnuncio.titulo}
            </span>
            <span className="text-gray-400 text-xs truncate hidden md:inline">
              — {currentTickerAnuncio.contenido.slice(0, 95)}...
            </span>
            {currentTickerAnuncio.archivo_url && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800/80 flex-shrink-0">
                <Download className="w-2.5 h-2.5 mr-1" />
                Adjunto
              </span>
            )}
          </div>

          <div className="flex items-center space-x-1.5 flex-shrink-0 pl-2 border-l border-gray-800 text-xs text-gray-400">
            <span className="text-[11px] font-mono font-medium hidden sm:inline">
              {(tickerIndex % tickerAnuncios.length) + 1}/{tickerAnuncios.length}
            </span>
            <button
              onClick={() => setTickerIndex(prev => (prev - 1 + tickerAnuncios.length) % tickerAnuncios.length)}
              className="p-1 hover:text-white hover:bg-gray-800 rounded-lg transition-colors cursor-pointer"
              title="Noticia anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => setTickerIndex(prev => (prev + 1) % tickerAnuncios.length)}
              className="p-1 hover:text-white hover:bg-gray-800 rounded-lg transition-colors cursor-pointer"
              title="Siguiente noticia"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      );
    }

    if (sec.type === 'kpi_widgets') {
      const configuredKpis =
        sec.items && sec.items.length > 0
          ? visibleInnerItems
              .map((it) => {
                const base = it.key ? kpiByKey[it.key] : null;
                if (!base) return null;
                return {
                  ...base,
                  id: it.id,
                  name: it.title || base.name,
                  trend: it.subtitle || base.trend,
                };
              })
              .filter(Boolean)
          : kpiWidgets.map((k, idx) => ({ ...k, id: `kpi_${idx}` }));

      if (configuredKpis.length === 0) return null;
      const gridCols =
        sec.columns === 1
          ? 'grid-cols-1'
          : sec.columns === 2
          ? 'grid-cols-1 sm:grid-cols-2'
          : sec.columns === 4
          ? 'grid-cols-2 lg:grid-cols-4'
          : 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-3';

      return (
        <div key={sec.id} className="space-y-3">
          {(sec.title || sec.subtitle) && (
            <div>
              {sec.title && <h2 className="text-base font-bold text-slate-900">{sec.title}</h2>}
              {sec.subtitle && <p className="text-xs text-slate-500">{sec.subtitle}</p>}
            </div>
          )}
          <div className={`grid ${gridCols} gap-3.5 sm:gap-5`}>
            {configuredKpis.map((item: any) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.id || item.name}
                  className="bg-white/95 backdrop-blur-md rounded-3xl p-5 sm:p-6 border border-gray-200/80 shadow-xs hover:shadow-md transition-all duration-200 flex flex-col justify-between group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                      {item.name}
                    </span>
                    <div className={`p-2.5 rounded-2xl flex-shrink-0 shadow-2xs group-hover:scale-105 transition-transform duration-200 ${item.iconBg}`}>
                      <Icon className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="mt-3.5 sm:mt-4">
                    <div className="text-3xl sm:text-4xl font-black tracking-tight text-gray-900 tabular-nums">
                      {item.value}
                    </div>
                    <div className="mt-1 flex items-center space-x-1.5 text-xs text-gray-500 font-medium">
                      <span>{item.trend}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    if (sec.type === 'junta_directiva') {
      return (
        <div key={sec.id}>
          {sec.title && <h2 className="text-base font-bold text-slate-900 mb-3">{sec.title}</h2>}
          <JuntaDirectivaSection preloadedSocorristas={allSocorristas} />
        </div>
      );
    }

    if (sec.type === 'graficas') {
      const seccionalCfg = visibleInnerItems.find((i) => i.key === 'elementos_seccional');
      const generoCfg = visibleInnerItems.find((i) => i.key === 'distribucion_genero');
      const showSeccional = !sec.items || Boolean(seccionalCfg);
      const showGenero = !sec.items || Boolean(generoCfg);
      if (!showSeccional && !showGenero) return null;

      return (
        <div
          key={sec.id}
          className={`grid grid-cols-1 ${showSeccional && showGenero ? 'lg:grid-cols-2' : ''} gap-5 sm:gap-6`}
        >
          {showSeccional && (
            <div className="bg-white/95 backdrop-blur-md shadow-xs border border-gray-200/80 rounded-3xl p-6 sm:p-7 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-gray-900 tracking-tight">
                    {seccionalCfg?.title || 'Elementos por Seccional'}
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">
                    {seccionalCfg?.subtitle || 'Distribución geográfica del personal'}
                  </p>
                </div>
                <span className="text-2xs font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                  {seccionalCfg?.badge || 'Personal Activo'}
                </span>
              </div>
              <div className="h-72 w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.charts.elementosPorSeccional} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="nombre" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#e2e8f0' }} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0a2014',
                        borderRadius: '16px',
                        border: '1px solid rgba(255,255,255,0.1)',
                        color: '#fff',
                        fontSize: '12px',
                        fontWeight: 600,
                        boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)'
                      }}
                      cursor={{ fill: 'rgba(16, 185, 129, 0.06)' }}
                    />
                    <Bar dataKey="cantidad" fill="#10b981" name="Elementos" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {showGenero && (
            <div
              style={{
                backgroundColor: colors.cardBg || undefined,
                borderColor: colors.cardBorder || undefined
              }}
              className="bg-white/95 backdrop-blur-md shadow-xs border border-gray-200/80 rounded-3xl p-6 sm:p-7 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-base font-bold text-gray-900 tracking-tight">
                    {generoCfg?.title || 'Distribución por Género'}
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">
                    {generoCfg?.subtitle || 'Equidad e integración en la institución'}
                  </p>
                </div>
                <div className="flex items-center space-x-2 text-2xs font-bold">
                  <span className="flex items-center text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/60">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 mr-1.5"></span> Hombres
                  </span>
                  <span className="flex items-center text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200/60">
                    <span className="w-2 h-2 rounded-full bg-amber-500 mr-1.5"></span> Mujeres
                  </span>
                </div>
              </div>

              <div className="relative w-full h-60 min-h-[240px] flex items-center justify-center my-1">
                <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={240}>
                  <PieChart margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
                    <Pie
                      data={genderData}
                      cx="50%"
                      cy="50%"
                      innerRadius={65}
                      outerRadius={95}
                      paddingAngle={4}
                      dataKey="value"
                      stroke="none"
                      animationDuration={800}
                    >
                      {genderData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color || COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: any, name: any) => [
                        `${val} socorristas (${((Number(val) / (totalGender || 1)) * 100).toFixed(1)}%)`,
                        name
                      ]}
                      contentStyle={{
                        backgroundColor: '#0a2014',
                        borderRadius: '16px',
                        border: '1px solid rgba(255,255,255,0.15)',
                        color: '#fff',
                        fontSize: '12px',
                        fontWeight: 600,
                        boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)'
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Total Personal</span>
                  <span className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight leading-none mt-0.5 tabular-nums">
                    {totalGender}
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/60 mt-1">
                    Socorristas
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-gray-100">
                <div className="bg-emerald-50/60 border border-emerald-100/80 rounded-2xl p-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-emerald-950 flex items-center">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 mr-1.5"></span>
                      Hombres
                    </span>
                    <span className="font-black text-emerald-900 tabular-nums">{stats.kpis.hombres || 0}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-emerald-800">
                    <span className="font-medium">Proporción</span>
                    <span className="font-bold tabular-nums">
                      {totalGender > 0 ? ((stats.kpis.hombres / totalGender) * 100).toFixed(1) : 0}%
                    </span>
                  </div>
                  <div className="w-full bg-emerald-200/50 h-1.5 rounded-full mt-1.5 overflow-hidden">
                    <div
                      className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${totalGender > 0 ? (stats.kpis.hombres / totalGender) * 100 : 0}%` }}
                    />
                  </div>
                </div>

                <div className="bg-amber-50/60 border border-amber-100/80 rounded-2xl p-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-amber-950 flex items-center">
                      <span className="w-2 h-2 rounded-full bg-amber-500 mr-1.5"></span>
                      Mujeres
                    </span>
                    <span className="font-black text-amber-900 tabular-nums">{stats.kpis.mujeres || 0}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-amber-800">
                    <span className="font-medium">Proporción</span>
                    <span className="font-bold tabular-nums">
                      {totalGender > 0 ? ((stats.kpis.mujeres / totalGender) * 100).toFixed(1) : 0}%
                    </span>
                  </div>
                  <div className="w-full bg-amber-200/50 h-1.5 rounded-full mt-1.5 overflow-hidden">
                    <div
                      className="bg-amber-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${totalGender > 0 ? (stats.kpis.mujeres / totalGender) * 100 : 0}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    if (sec.type === 'cumple_aniversarios') {
      const cumpleCfg = visibleInnerItems.find((i) => i.key === 'cumpleaneros');
      const anivCfg = visibleInnerItems.find((i) => i.key === 'aniversarios');
      const showCumple = !sec.items || Boolean(cumpleCfg);
      const showAniv = !sec.items || Boolean(anivCfg);
      if (!showCumple && !showAniv) return null;

      const cumpleTitle = (cumpleCfg?.title || 'Cumpleañeros de {mes}').replace(
        '{mes}',
        stats.currentMonthName
      );
      const anivTitle = (anivCfg?.title || 'Aniversarios de {mes}').replace(
        '{mes}',
        stats.currentMonthName
      );

      return (
        <div
          key={sec.id}
          className={`grid grid-cols-1 ${showCumple && showAniv ? 'lg:grid-cols-2' : ''} gap-5 sm:gap-6`}
        >
          {showCumple && (
            <div ref={birthdaysRef} className="bg-white/95 backdrop-blur-md shadow-xs border border-gray-200/80 rounded-3xl p-6 sm:p-7 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center space-x-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-pink-500/10 border border-pink-500/20 text-pink-600 flex items-center justify-center shadow-2xs">
                    <Cake className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900 tracking-tight">{cumpleTitle}</h3>
                    <p className="text-xs text-gray-500 font-medium">
                      {stats.cumpleañeros.length}{' '}
                      {stats.cumpleañeros.length === 1 ? 'elemento activo cumpleañero' : 'elementos activos cumpleañeros'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-1.5 no-export-btn">
                  <button
                    onClick={() => exportToExcel(stats.cumpleañeros.map((s: any) => ({
                      Nombre: `${s.primer_nombre} ${s.primer_apellido}`,
                      Seccional: s.seccional_nombre,
                      Día: s.dia,
                      'Edad que cumple': s.edad
                    })), `cumpleaneros_activos_${stats.currentMonthName}`)}
                    className="p-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 transition-colors cursor-pointer shadow-2xs"
                    title="Descargar lista en Excel"
                  >
                    <FileText className="w-4 h-4 text-emerald-700" />
                  </button>
                  <button
                    disabled={exportingImageKey === 'cumple'}
                    onClick={() => exportToImage(birthdaysRef, `cumpleaneros_activos_${stats.currentMonthName}`, 'cumple')}
                    className="p-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
                    title={exportingImageKey === 'cumple' ? 'Generando imagen del listado completo...' : 'Descargar listado completo en imagen'}
                  >
                    {exportingImageKey === 'cumple' ? (
                      <RefreshCw className="w-4 h-4 text-pink-600 animate-spin" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-blue-700" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto max-h-80 pr-1 divide-y divide-gray-100 custom-scrollbar">
                {stats.cumpleañeros.length > 0 ? (
                  stats.cumpleañeros.map((person: any) => (
                    <div key={person.id} className="py-3 flex items-center space-x-3.5 hover:bg-gray-50/80 px-2 rounded-2xl transition-colors">
                      <div className="flex-shrink-0">
                        <DashboardPersonAvatar
                          fotoUrl={person.foto_url}
                          initials={`${person.primer_nombre?.[0] || ''}${person.primer_apellido?.[0] || ''}`}
                          variant="pink"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                          {person.primer_nombre} {person.primer_apellido}
                        </p>
                        <p className="text-2xs sm:text-xs text-gray-500 truncate">{person.seccional_nombre}</p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold text-pink-700 bg-pink-50 border border-pink-200 tabular-nums">
                          Día {person.dia}
                        </span>
                        <p className="text-2xs text-gray-400 mt-0.5 tabular-nums">{person.edad} años</p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="py-10 text-center text-xs text-gray-400 font-medium">
                    No hay elementos activos cumpleañeros en este mes.
                  </div>
                )}
              </div>
            </div>
          )}

          {showAniv && (
            <div ref={anniversariesRef} className="bg-white/95 backdrop-blur-md shadow-xs border border-gray-200/80 rounded-3xl p-6 sm:p-7 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center space-x-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-600 flex items-center justify-center shadow-2xs">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900 tracking-tight">{anivTitle}</h3>
                    <p className="text-xs text-gray-500 font-medium">
                      {stats.aniversarios.length}{' '}
                      {stats.aniversarios.length === 1 ? 'elemento activo en aniversario' : 'elementos activos en aniversario'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-1.5 no-export-btn">
                  <button
                    onClick={() => exportToExcel(stats.aniversarios.map((s: any) => ({
                      Nombre: `${s.primer_nombre} ${s.primer_apellido}`,
                      Seccional: s.seccional_nombre,
                      Día: s.dia,
                      'Años en la institución': s.años
                    })), `aniversarios_activos_${stats.currentMonthName}`)}
                    className="p-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 transition-colors cursor-pointer shadow-2xs"
                    title="Descargar lista en Excel"
                  >
                    <FileText className="w-4 h-4 text-emerald-700" />
                  </button>
                  <button
                    disabled={exportingImageKey === 'aniversario'}
                    onClick={() => exportToImage(anniversariesRef, `aniversarios_activos_${stats.currentMonthName}`, 'aniversario')}
                    className="p-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
                    title={exportingImageKey === 'aniversario' ? 'Generando imagen del listado completo...' : 'Descargar listado completo en imagen'}
                  >
                    {exportingImageKey === 'aniversario' ? (
                      <RefreshCw className="w-4 h-4 text-blue-600 animate-spin" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-blue-700" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto max-h-80 pr-1 divide-y divide-gray-100 custom-scrollbar">
                {stats.aniversarios.length > 0 ? (
                  stats.aniversarios.map((person: any) => (
                    <div key={person.id} className="py-3 flex items-center space-x-3.5 hover:bg-gray-50/80 px-2 rounded-2xl transition-colors">
                      <div className="flex-shrink-0">
                        <DashboardPersonAvatar
                          fotoUrl={person.foto_url}
                          initials={`${person.primer_nombre?.[0] || ''}${person.primer_apellido?.[0] || ''}`}
                          variant="blue"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                          {person.primer_nombre} {person.primer_apellido}
                        </p>
                        <p className="text-2xs sm:text-xs text-gray-500 truncate">{person.seccional_nombre}</p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 tabular-nums">
                          Día {person.dia}
                        </span>
                        <p className="text-2xs text-gray-400 mt-0.5 tabular-nums">
                          {person.años} {person.años === 1 ? 'año' : 'años'} de servicio
                        </p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="py-10 text-center text-xs text-gray-400 font-medium">
                    No hay elementos activos con aniversario (1 año o más de servicio) en este mes.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      );
    }

    if (sec.type === 'meritos') {
      const latestMerito = recentMeritos[0] || null;
      const socorristasMerito = Array.isArray(latestMerito?.socorristas_asignados)
        ? latestMerito.socorristas_asignados
        : [];
      const noRegistradosMerito = Array.isArray(latestMerito?.miembros_no_registrados)
        ? latestMerito.miembros_no_registrados
        : [];
      const enlacesMerito = Array.isArray(latestMerito?.enlaces) ? latestMerito.enlaces : [];
      const totalParticipantes = socorristasMerito.length + noRegistradosMerito.length;
      const ubicacionParts = [latestMerito?.ciudad_pueblo, latestMerito?.pais].filter(Boolean);
      const fechaMostrar = latestMerito?.fecha_evento || latestMerito?.fecha_merito || null;

      return (
        <div key={sec.id} className="bg-white/95 backdrop-blur-md shadow-xs border border-gray-200/80 rounded-3xl p-6 sm:p-7">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-gray-100 gap-3">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-600 flex items-center justify-center shadow-2xs shrink-0">
                <Award className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-gray-900 tracking-tight">
                    {sec.title || 'Méritos y Condecoraciones Institucionales'}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-3xs font-extrabold uppercase bg-amber-50 text-amber-800 border border-amber-200">
                    Misión / acontecimiento más reciente
                  </span>
                </div>
                <p className="text-xs text-gray-500 font-medium">
                  {sec.subtitle || 'Reconocimientos al valor, misiones humanitarias y trayectoria del personal socorrista'}
                </p>
              </div>
            </div>

            <Link
              to={sec.ctaUrl || '/meritos'}
              className="inline-flex items-center px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition-colors self-start sm:self-auto cursor-pointer shrink-0"
            >
              <span>
                {sec.ctaLabel || 'Ver más'}
                {totalMeritosCount > 1 ? ` (${totalMeritosCount})` : ''}
              </span>
              <ChevronRight className="w-4 h-4 ml-1" />
            </Link>
          </div>

          {!latestMerito ? (
            <div className="py-10 text-center text-xs text-gray-400 font-medium space-y-2">
              <Award className="w-8 h-8 mx-auto text-gray-300 stroke-[1.5]" />
              <p>Aún no se han registrado reconocimientos o condecoraciones en el sistema.</p>
              <Link to="/meritos" className="inline-block text-xs font-bold text-emerald-700 hover:text-emerald-800">
                Ir a la página de Méritos →
              </Link>
            </div>
          ) : (
            <div className="pt-5">
              <div className="rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50/40 via-white to-emerald-50/30 p-5 sm:p-6 shadow-2xs space-y-5">
                {/* Meta superior */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-900 bg-amber-100/90 px-2.5 py-1 rounded-lg border border-amber-200">
                      {latestMerito.categoria || 'Mérito'}
                    </span>
                    {fechaMostrar && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700">
                        <Calendar className="w-3.5 h-3.5 text-amber-600" />
                        <span>
                          {latestMerito.fecha_evento ? 'Fecha del acontecimiento: ' : 'Fecha: '}
                          {fechaMostrar}
                        </span>
                      </span>
                    )}
                    {ubicacionParts.length > 0 && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{ubicacionParts.join(', ')}</span>
                      </span>
                    )}
                  </div>

                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
                    <Medal className="w-4 h-4 text-amber-500" />
                    {totalParticipantes}{' '}
                    {totalParticipantes === 1 ? 'miembro participante' : 'miembros participantes'}
                  </span>
                </div>

                {/* Título y Descripción */}
                <div className="space-y-2">
                  <h4 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug">
                    {latestMerito.titulo}
                  </h4>
                  <p className="text-xs text-slate-500 font-medium">
                    Otorgado por:{' '}
                    <strong className="text-slate-800">
                      {latestMerito.institucion_otorgante || 'Cruz Verde Salvadoreña'}
                    </strong>
                  </p>
                  {latestMerito.descripcion && (
                    <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {latestMerito.descripcion}
                    </p>
                  )}
                </div>

                {/* Fotos y listado de elementos participantes */}
                {(socorristasMerito.length > 0 || noRegistradosMerito.length > 0) && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200/70">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-emerald-600" />
                      Elementos de Cruz Verde participantes
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {socorristasMerito.slice(0, 12).map((s: any, sIdx: number) => {
                        const displayName = s.socorrista_nombre || s.nombre || 'Elemento';
                        const displayCarnet = s.socorrista_carnet || s.carnet || '';
                        const displaySeccional = s.seccional_nombre || s.seccional || 'Cruz Verde';
                        const initials = String(displayName)
                          .split(' ')
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((p: string) => p[0])
                          .join('')
                          .toUpperCase();
                        return (
                          <div
                            key={`${s.socorrista_id || sIdx}`}
                            className="flex items-center gap-3 p-2.5 rounded-xl bg-white border border-slate-200/80 shadow-2xs"
                          >
                            <div className="w-11 h-11 rounded-full overflow-hidden border-2 border-emerald-500/30 bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
                              {s.foto_url ? (
                                <SmartStorageImage
                                  src={s.foto_url}
                                  alt={displayName}
                                  className="w-full h-full object-cover object-top"
                                  fallback={<span className="text-xs font-extrabold">{initials || 'CV'}</span>}
                                />
                              ) : (
                                <span className="text-xs font-extrabold">{initials || 'CV'}</span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 truncate" title={displayName}>
                                {displayName}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {displayCarnet ? <span className="font-mono font-semibold text-slate-600 mr-1.5">{displayCarnet}</span> : null}
                                {displaySeccional}
                              </p>
                            </div>
                          </div>
                        );
                      })}

                      {noRegistradosMerito.slice(0, 8).map((nr: any, nrIdx: number) => {
                        const nombre = typeof nr === 'string' ? nr : nr?.nombre || '';
                        const nota = typeof nr === 'object' ? nr?.nota || nr?.seccional : '';
                        if (!nombre) return null;
                        const initials = nombre
                          .split(' ')
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((p: string) => p[0])
                          .join('')
                          .toUpperCase();
                        return (
                          <div
                            key={`nr-${nrIdx}`}
                            className="flex items-center gap-3 p-2.5 rounded-xl bg-emerald-50/40 border border-emerald-200/70"
                          >
                            <div className="w-11 h-11 rounded-full border-2 border-emerald-300 bg-white text-emerald-700 flex items-center justify-center shrink-0 text-xs font-extrabold">
                              {initials || 'CV'}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 truncate" title={nombre}>
                                {nombre}
                              </p>
                              <p className="text-[11px] text-emerald-700 font-semibold truncate">
                                {nota ? `${nota} · Miembro institucional` : 'Miembro de Cruz Verde Salvadoreña'}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {socorristasMerito.length > 12 && (
                      <p className="text-[11px] font-semibold text-slate-500">
                        + {socorristasMerito.length - 12} elemento(s) adicional(es) en este mérito.
                      </p>
                    )}
                  </div>
                )}

                {/* Enlaces + botón Ver más */}
                <div className="pt-3 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    {enlacesMerito.map((enl: any, eIdx: number) => (
                      <a
                        key={eIdx}
                        href={enl.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold transition-colors"
                      >
                        <ExternalLink className="w-3 h-3 mr-1 text-blue-600" />
                        <span className="truncate max-w-[180px]">{enl.titulo}</span>
                      </a>
                    ))}
                  </div>

                  <Link
                    to="/meritos"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition-colors"
                  >
                    <span>Ver más y explorar todos los méritos</span>
                    <ChevronRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    return (
      <DashboardCustomWidgets key={sec.id} section={sec} audienceCtx={audienceCtx} />
    );
  };

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-200">
      {exportNotice && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold shadow-2xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{exportNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="p-1 rounded-lg hover:bg-amber-100 text-amber-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {visibleSections.map((sec) => renderConfiguredSection(sec))}

      {/* ========================================================================= */}
      {/* MODAL DETALLADO DEL ANUNCIO                                               */}
      {/* ========================================================================= */}
      {selectedAnuncioModal && (() => {
        const modalImgUrl = sanitizeAnuncioUrl(selectedAnuncioModal.imagen_url, { allowBlob: true });
        const modalFileUrl = sanitizeAnuncioUrl(selectedAnuncioModal.archivo_url, { allowBlob: true });
        const modalLinkUrl = sanitizeAnuncioUrl(selectedAnuncioModal.enlace_url);
        const tipo = selectedAnuncioModal.tipo || 'info';
        const tipoLabel =
          tipo === 'urgente'
            ? 'Aviso Urgente'
            : tipo === 'alerta'
            ? 'Alerta Operativa'
            : tipo === 'exito'
            ? 'Logro Institucional'
            : tipo === 'evento'
            ? 'Convocatoria'
            : 'Comunicado Oficial';
        const headerAccentClass =
          tipo === 'urgente'
            ? 'from-red-50 via-rose-50/70 to-white'
            : tipo === 'alerta'
            ? 'from-amber-50 via-yellow-50/70 to-white'
            : tipo === 'exito'
            ? 'from-emerald-50 via-teal-50/70 to-white'
            : tipo === 'evento'
            ? 'from-purple-50 via-fuchsia-50/70 to-white'
            : 'from-emerald-50/80 via-gray-50 to-white';
        const iconBgClass =
          tipo === 'urgente'
            ? 'bg-red-600'
            : tipo === 'alerta'
            ? 'bg-amber-600'
            : tipo === 'exito'
            ? 'bg-emerald-600'
            : tipo === 'evento'
            ? 'bg-purple-600'
            : 'bg-emerald-700';
        const badgeClass =
          tipo === 'urgente'
            ? 'bg-red-100 text-red-900 border-red-200'
            : tipo === 'alerta'
            ? 'bg-amber-100 text-amber-900 border-amber-200'
            : tipo === 'exito'
            ? 'bg-emerald-100 text-emerald-900 border-emerald-200'
            : tipo === 'evento'
            ? 'bg-purple-100 text-purple-900 border-purple-200'
            : 'bg-emerald-100 text-emerald-900 border-emerald-200';

        return (
          <div
            onClick={() => setSelectedAnuncioModal(null)}
            className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/50 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-150"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl shadow-2xl border border-gray-200 w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
            >
              {/* Encabezado enriquecido */}
              <div className={`px-6 py-5 bg-gradient-to-r ${headerAccentClass} border-b border-gray-200 shrink-0`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className={`p-2.5 rounded-2xl text-white shadow-xs shrink-0 mt-0.5 ${iconBgClass}`}>
                      {tipo === 'urgente' ? (
                        <Flame className="w-5 h-5" />
                      ) : tipo === 'alerta' ? (
                        <AlertTriangle className="w-5 h-5" />
                      ) : tipo === 'exito' ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : tipo === 'evento' ? (
                        <Calendar className="w-5 h-5" />
                      ) : (
                        <Megaphone className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${badgeClass}`}>
                          {tipoLabel}
                        </span>
                        {Number(selectedAnuncioModal.prioridad || 0) > 0 && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-900 text-white">
                            Prioritario
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg sm:text-xl font-black text-gray-900 leading-snug break-words">
                        {selectedAnuncioModal.titulo}
                      </h3>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedAnuncioModal(null)}
                    aria-label="Cerrar anuncio"
                    className="text-gray-400 hover:text-gray-700 p-2 rounded-full hover:bg-black/5 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Franja informativa: fecha de publicación, autor y vigencia */}
                <div className="mt-3.5 pt-3 border-t border-black/5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-gray-600">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-gray-700">
                    <Calendar className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>
                      Publicado el{' '}
                      {selectedAnuncioModal.created_at
                        ? formatFechaHoraSV(selectedAnuncioModal.created_at)
                        : formatFechaSV(new Date())}
                    </span>
                  </span>
                  {selectedAnuncioModal.autor_nombre && (
                    <span className="inline-flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <span>Por: {selectedAnuncioModal.autor_nombre}</span>
                    </span>
                  )}
                  {selectedAnuncioModal.fecha_expiracion && (
                    <span className="inline-flex items-center gap-1.5 text-amber-800 font-medium">
                      <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Vigente hasta {formatFechaHoraSV(selectedAnuncioModal.fecha_expiracion)}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Cuerpo con scroll para lectura cómoda de mensajes largos e imágenes */}
              <div className="flex-1 overflow-y-auto p-6 space-y-5">
                {modalImgUrl && (
                  <div className="rounded-2xl overflow-hidden border border-gray-200 bg-slate-50 shadow-xs">
                    <img
                      src={modalImgUrl}
                      alt={selectedAnuncioModal.titulo}
                      className="w-full h-auto max-h-[420px] object-contain mx-auto bg-slate-50"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                  </div>
                )}

                <div className="bg-slate-50/70 rounded-2xl border border-slate-200/70 p-4 sm:p-5">
                  <p className="text-sm sm:text-[15px] text-gray-800 leading-relaxed whitespace-pre-line break-words">
                    {selectedAnuncioModal.contenido}
                  </p>
                </div>

                {/* Archivo adjunto */}
                {modalFileUrl && (
                  <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-gray-900 truncate">
                          {selectedAnuncioModal.archivo_nombre || 'Documento Adjunto'}
                        </p>
                        <p className="text-2xs text-gray-500">
                          Archivo oficial adjunto
                          {selectedAnuncioModal.archivo_tamano ? ` · ${selectedAnuncioModal.archivo_tamano}` : ''}
                        </p>
                      </div>
                    </div>
                    <a
                      href={modalFileUrl}
                      download={selectedAnuncioModal.archivo_nombre || 'documento'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 shadow-2xs transition-colors shrink-0"
                    >
                      <Download className="w-3.5 h-3.5 mr-1.5" />
                      Descargar
                    </a>
                  </div>
                )}

                {/* Enlace redirección */}
                {modalLinkUrl && (
                  <div>
                    <a
                      href={modalLinkUrl}
                      target={modalLinkUrl.startsWith('http') ? '_blank' : '_self'}
                      rel="noopener noreferrer"
                      className="inline-flex items-center px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 shadow-xs transition-colors"
                    >
                      <span>{selectedAnuncioModal.enlace_texto || 'Ir al enlace relacionado'}</span>
                      <ExternalLink className="w-3.5 h-3.5 ml-1.5" />
                    </a>
                  </div>
                )}

                {/* Vistas y reacciones positivas */}
                <div className="pt-3 border-t border-gray-100">
                  <ContenidoInteraccionesBar
                    itemType="anuncio"
                    itemId={String(selectedAnuncioModal.id)}
                    itemTitle={selectedAnuncioModal.titulo}
                    variant="light"
                  />
                </div>
              </div>

              {/* Pie de modal */}
              <div className="px-6 py-3.5 bg-gray-50 border-t border-gray-200 flex items-center justify-between gap-3 shrink-0">
                <span className="text-2xs font-semibold text-emerald-800">
                  Cruz Verde Salvadoreña · Comunicados Institucionales
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedAnuncioModal(null)}
                  className="px-4 py-2 text-xs font-bold text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-100 transition-colors cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal de Concurrencia y Presencia */}
      {canViewOnlineUsers && (
        <PresenceModal
          isOpen={showPresenceModal}
          onClose={() => setShowPresenceModal(false)}
          onlineCount={onlineCount}
          activeUsers={activeUsers}
          onRefresh={refreshPresence}
        />
      )}
    </div>
  );
}
