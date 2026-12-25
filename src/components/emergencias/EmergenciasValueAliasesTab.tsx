import React, { useMemo, useState } from 'react';
import {
  RotateCcw,
  Save,
  Search,
  CheckCircle2,
  Tag,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import {
  AliasFieldCategory,
  EmergenciasValueAliases,
  NormalizedEmergencia,
} from '../../lib/emergenciasStats';

interface EmergenciasValueAliasesTabProps {
  records: NormalizedEmergencia[];
  valueAliases: EmergenciasValueAliases;
  canSaveGlobal: boolean;
  onChangeAliases: (next: EmergenciasValueAliases) => void;
  onSaveAliases: (
    next: EmergenciasValueAliases
  ) => Promise<{ savedToDb: boolean; error?: string }>;
}

const CATEGORY_TABS: Array<{ key: AliasFieldCategory; label: string; hint: string }> = [
  {
    key: 'tipo',
    label: 'Tipo de emergencia',
    hint: 'Ej. renombrar "EMERGENCIA MEDICA" como "Emergencias General" en gráficas, filtros y PDF.',
  },
  {
    key: 'categoriaOperativa',
    label: 'Categoría operativa',
    hint: 'Agrupaciones ejecutivas mostradas en KPIs y reportes.',
  },
  {
    key: 'seccional',
    label: 'Seccional',
    hint: 'Nombre público de cada base o seccional de Cruz Verde.',
  },
  {
    key: 'departamento',
    label: 'Departamento',
    hint: 'Cómo mostrar cada departamento en cuadros y mapas.',
  },
  {
    key: 'distrito',
    label: 'Distrito',
    hint: 'Alias legible para distritos o municipios recibidos.',
  },
  {
    key: 'equipo',
    label: 'Equipo / Unidad',
    hint: 'Nombre comercial o código visible de cada ambulancia o equipo.',
  },
  {
    key: 'estado',
    label: 'Estado / Condición',
    hint: 'Etiqueta de resultado o condición operativa.',
  },
  {
    key: 'genero',
    label: 'Género',
    hint: 'Etiqueta visible para HOMBRE, MUJER, ND u otros valores recibidos.',
  },
];

type FilterMode = 'todos' | 'renombrados' | 'sin_alias';

function extractFieldValue(rec: NormalizedEmergencia, category: AliasFieldCategory): string {
  switch (category) {
    case 'tipo':
      return rec.tipo;
    case 'categoriaOperativa':
      return rec.categoriaOperativa;
    case 'seccional':
      return rec.seccional;
    case 'departamento':
      return rec.departamento;
    case 'distrito':
      return rec.distrito;
    case 'equipo':
      return rec.equipo;
    case 'estado':
      return rec.estado;
    case 'genero':
      return rec.genero;
  }
}

export default function EmergenciasValueAliasesTab({
  records,
  valueAliases,
  canSaveGlobal,
  onChangeAliases,
  onSaveAliases,
}: EmergenciasValueAliasesTabProps) {
  const [activeCategory, setActiveCategory] = useState<AliasFieldCategory>('tipo');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('todos');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const categoryCounts = useMemo(() => {
    const out: Record<AliasFieldCategory, Map<string, number>> = {
      tipo: new Map(),
      categoriaOperativa: new Map(),
      seccional: new Map(),
      departamento: new Map(),
      distrito: new Map(),
      equipo: new Map(),
      estado: new Map(),
      genero: new Map(),
    };
    for (const r of records) {
      for (const cat of CATEGORY_TABS) {
        const val = (extractFieldValue(r, cat.key) || '').trim();
        if (!val) continue;
        const map = out[cat.key];
        map.set(val, (map.get(val) || 0) + 1);
      }
    }
    return out;
  }, [records]);

  const aliasCountByCategory = useMemo(() => {
    const out = {} as Record<AliasFieldCategory, number>;
    for (const cat of CATEGORY_TABS) {
      const bucket = valueAliases[cat.key] || {};
      out[cat.key] = Object.values(bucket).filter((v) => typeof v === 'string' && v.trim() !== '').length;
    }
    return out;
  }, [valueAliases]);

  const totalAliases = useMemo(
    () => Object.values(aliasCountByCategory).reduce((a, b) => a + b, 0),
    [aliasCountByCategory]
  );

  const currentMeta = CATEGORY_TABS.find((c) => c.key === activeCategory) || CATEGORY_TABS[0];
  const currentBucket = valueAliases[activeCategory] || {};

  const rows = useMemo(() => {
    const map = categoryCounts[activeCategory];
    const items = Array.from(map.entries())
      .map(([original, count]) => ({
        original,
        count,
        alias: currentBucket[original] || '',
      }))
      .sort((a, b) => b.count - a.count || a.original.localeCompare(b.original, 'es'));

    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const hasAlias = item.alias.trim() !== '';
      if (filterMode === 'renombrados' && !hasAlias) return false;
      if (filterMode === 'sin_alias' && hasAlias) return false;
      if (!q) return true;
      return (
        item.original.toLowerCase().includes(q) ||
        item.alias.toLowerCase().includes(q)
      );
    });
  }, [categoryCounts, activeCategory, currentBucket, search, filterMode]);

  const handleSetAlias = (original: string, value: string) => {
    const nextBucket: Record<string, string> = { ...(valueAliases[activeCategory] || {}) };
    if (value === '') {
      delete nextBucket[original];
    } else {
      nextBucket[original] = value;
    }
    const nextAll: EmergenciasValueAliases = {
      ...valueAliases,
      [activeCategory]: nextBucket,
    };
    setFeedback(null);
    onChangeAliases(nextAll);
  };

  const handleResetCategory = () => {
    const nextAll: EmergenciasValueAliases = { ...valueAliases };
    delete nextAll[activeCategory];
    setFeedback(null);
    onChangeAliases(nextAll);
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const cleanAliases: EmergenciasValueAliases = {};
      for (const [cat, bucket] of Object.entries(valueAliases || {})) {
        if (!bucket || typeof bucket !== 'object') continue;
        const cleanBucket: Record<string, string> = {};
        for (const [k, v] of Object.entries(bucket)) {
          if (typeof v === 'string' && v.trim() !== '' && v.trim() !== k.trim()) {
            cleanBucket[k] = v.trim();
          }
        }
        if (Object.keys(cleanBucket).length > 0) {
          cleanAliases[cat as AliasFieldCategory] = cleanBucket;
        }
      }
      const res = await onSaveAliases(cleanAliases);
      setFeedback({
        ok: true,
        msg: res.savedToDb
          ? 'Alias guardados en Supabase y aplicados en tiempo real.'
          : 'Alias aplicados y guardados localmente en este navegador.',
      });
    } catch (err: any) {
      setFeedback({
        ok: false,
        msg: err?.message || 'No se pudieron guardar los alias.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      {/* Encabezado */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-emerald-700" />
            <h2 className="text-base font-bold text-slate-900">
              Alias de Valores de la API
            </h2>
            {totalAliases > 0 && (
              <span className="px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md tabular-nums">
                {totalAliases} renombrado{totalAliases === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Personaliza cómo se muestran los valores detectados desde la API sin alterar los datos originales.
            Por ejemplo, puedes mostrar <span className="font-mono text-slate-700">EMERGENCIA MEDICA</span> como{' '}
            <span className="font-semibold text-slate-800">Emergencias General</span> en KPIs, gráficas, filtros,
            tabla, mapa, reporte PDF y consolidado de redes.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {aliasCountByCategory[activeCategory] > 0 && (
            <button
              type="button"
              onClick={handleResetCategory}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restablecer categoría
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !canSaveGlobal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Guardando...' : 'Guardar alias'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-lg border text-xs ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Selector de categoría */}
      <div className="flex flex-wrap gap-1.5">
        {CATEGORY_TABS.map((cat) => {
          const isActive = activeCategory === cat.key;
          const uniqueTotal = categoryCounts[cat.key].size;
          const renamedCount = aliasCountByCategory[cat.key];
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => {
                setActiveCategory(cat.key);
                setSearch('');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span>{cat.label}</span>
              <span
                className={`text-[10px] font-mono tabular-nums ${
                  isActive ? 'text-slate-300' : 'text-slate-400'
                }`}
              >
                ({uniqueTotal})
              </span>
              {renamedCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                    isActive
                      ? 'bg-emerald-500 text-white'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {renamedCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Buscador y filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200/80 rounded-xl p-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Buscar en ${currentMeta.label.toLowerCase()}...`}
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
          />
        </div>

        <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
          {(
            [
              { id: 'todos', label: 'Todos' },
              { id: 'renombrados', label: 'Renombrados' },
              { id: 'sin_alias', label: 'Sin alias' },
            ] as Array<{ id: FilterMode; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filterMode === f.id
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <p className="text-[11px] text-slate-500">{currentMeta.hint}</p>

      {/* Tabla de mapeo de valores */}
      <div className="border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
              <tr>
                <th className="px-4 py-2.5 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  Valor recibido de la API
                </th>
                <th className="px-4 py-2.5 text-[11px] font-semibold text-slate-600 uppercase tracking-wider text-right w-24">
                  Registros
                </th>
                <th className="px-2 py-2.5 w-8" />
                <th className="px-4 py-2.5 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                  Nombre a mostrar en reportes y vistas
                </th>
                <th className="px-3 py-2.5 text-[11px] font-semibold text-slate-600 uppercase tracking-wider text-right w-20">
                  Acción
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                    {records.length === 0
                      ? 'Carga datos de la API para detectar automáticamente los valores disponibles.'
                      : 'Ningún valor coincide con la búsqueda o filtro seleccionado.'}
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const isRenamed = row.alias.trim() !== '' && row.alias.trim() !== row.original;
                  return (
                    <tr
                      key={row.original}
                      className={isRenamed ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'}
                    >
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-800 break-words">
                        {row.original}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                        {row.count.toLocaleString('es-SV')}
                      </td>
                      <td className="px-1 py-2.5 text-center text-slate-400">
                        <ArrowRight className="w-3.5 h-3.5 mx-auto" />
                      </td>
                      <td className="px-4 py-2">
                        <input
                          type="text"
                          value={row.alias}
                          disabled={!canSaveGlobal}
                          onChange={(e) => handleSetAlias(row.original, e.target.value)}
                          placeholder={row.original}
                          className={`w-full px-3 py-1.5 text-xs rounded-lg border outline-none transition-colors ${
                            isRenamed
                              ? 'bg-white border-emerald-400 text-emerald-950 font-medium focus:border-emerald-600'
                              : 'bg-white border-slate-300 text-slate-900 focus:border-emerald-600'
                          }`}
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        {row.alias !== '' && (
                          <button
                            type="button"
                            onClick={() => handleSetAlias(row.original, '')}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-md cursor-pointer transition-colors"
                            title="Volver al nombre original"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {!canSaveGlobal && (
        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Solo los usuarios con permiso de configuración de reporte pueden guardar alias globales.
        </p>
      )}
    </section>
  );
}
