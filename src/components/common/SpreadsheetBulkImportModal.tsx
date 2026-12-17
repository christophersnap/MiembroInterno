import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Upload,
  Download,
  FileSpreadsheet,
  X,
  CheckCircle2,
  AlertTriangle,
  CheckSquare,
  Square,
  RefreshCw,
  ArrowRight,
  Info,
} from 'lucide-react';

export interface ImportFieldSpec {
  key: string;
  label: string;
  aliases?: string[];
  example?: string;
  description?: string;
  requiredForCreate?: boolean;
  transform?: (rawValue: string) => any;
}

export interface ParsedImportRow {
  rowNumber: number;
  rawId: string | null;
  matchKeyValue: string;
  values: Record<string, string>;
  matchedRecord: any | null;
  action: 'update' | 'create' | 'invalid';
  invalidReason?: string;
}

export interface ImportExecutionPlan {
  toUpdate: { id: string | number; existing: any; patch: Record<string, any>; label: string }[];
  toCreate: { payload: Record<string, any>; label: string }[];
  selectedFieldKeys: string[];
  fileName: string;
}

export interface ImportExecutionResult {
  updated: number;
  created: number;
  errors: string[];
}

interface SpreadsheetBulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  entityLabelPlural: string;
  templateFileBaseName: string;
  fields: ImportFieldSpec[];
  matchKeyField: string; // e.g., 'nombre'
  existingRecords: any[];
  sampleRows: Record<string, string>[];
  onApplyImport: (plan: ImportExecutionPlan) => Promise<ImportExecutionResult>;
}

export function normalizeHeaderToken(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function normalizeMatchValue(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function downloadSpreadsheetTemplate(params: {
  fileBaseName: string;
  fields: ImportFieldSpec[];
  sampleRows: Record<string, string>[];
  format?: 'xlsx' | 'csv';
  includeIdColumn?: boolean;
  existingRecords?: any[];
}) {
  const {
    fileBaseName,
    fields,
    sampleRows,
    format = 'xlsx',
    includeIdColumn = true,
    existingRecords,
  } = params;

  const headers = includeIdColumn
    ? ['id', ...fields.map((f) => f.key)]
    : fields.map((f) => f.key);

  const sourceRows =
    existingRecords && existingRecords.length > 0
      ? existingRecords.map((rec) => {
          const rowObj: Record<string, string> = {};
          if (includeIdColumn) rowObj.id = rec.id != null ? String(rec.id) : '';
          fields.forEach((f) => {
            const val = rec[f.key];
            rowObj[f.key] = val === null || val === undefined ? '' : String(val);
          });
          return rowObj;
        })
      : sampleRows.map((sample) => {
          const rowObj: Record<string, string> = {};
          if (includeIdColumn) rowObj.id = sample.id || '';
          fields.forEach((f) => {
            rowObj[f.key] = sample[f.key] ?? f.example ?? '';
          });
          return rowObj;
        });

  if (format === 'csv') {
    const escapeCsv = (v: string) => {
      const s = String(v ?? '');
      if (/[",\n\r;]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const lines = [
      headers.map(escapeCsv).join(','),
      ...sourceRows.map((row) => headers.map((h) => escapeCsv(row[h] ?? '')).join(',')),
    ];
    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileBaseName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  const wb = XLSX.utils.book_new();
  const wsData = XLSX.utils.json_to_sheet(sourceRows, { header: headers });
  wsData['!cols'] = headers.map((h) => ({ wch: Math.max(h.length + 4, 18) }));
  XLSX.utils.book_append_sheet(wb, wsData, 'Datos');

  const instructionsRows = [
    {
      Columna: 'id',
      Obligatorio: 'Opcional',
      Descripción:
        'ID interno del registro si deseas actualizar uno existente por ID. Si se deja vacío, el sistema buscará coincidencia exacta por nombre y si no existe creará un registro nuevo.',
      Ejemplo: '1',
    },
    ...fields.map((f) => ({
      Columna: f.key,
      Obligatorio: f.requiredForCreate ? 'Sí (al crear)' : 'Opcional',
      Descripción: f.description || f.label,
      Ejemplo: f.example || '',
    })),
  ];
  const wsHelp = XLSX.utils.json_to_sheet(instructionsRows);
  wsHelp['!cols'] = [{ wch: 24 }, { wch: 16 }, { wch: 58 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsHelp, 'Instrucciones');

  XLSX.writeFile(wb, `${fileBaseName}.xlsx`);
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCsvTextToObjects(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, '');
  const rawLines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (rawLines.length < 2) return [];

  const firstLine = rawLines[0];
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const headers = parseCsvLine(firstLine, delimiter);
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < rawLines.length; i++) {
    const cols = parseCsvLine(rawLines[i], delimiter);
    const obj: Record<string, string> = {};
    let hasAnyValue = false;
    headers.forEach((h, idx) => {
      const val = (cols[idx] ?? '').trim();
      if (val !== '') hasAnyValue = true;
      obj[h] = val;
    });
    if (hasAnyValue) rows.push(obj);
  }
  return rows;
}

export default function SpreadsheetBulkImportModal({
  isOpen,
  onClose,
  title,
  subtitle,
  entityLabelPlural,
  templateFileBaseName,
  fields,
  matchKeyField,
  existingRecords,
  sampleRows,
  onApplyImport,
}: SpreadsheetBulkImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState<string>('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedImportRow[]>([]);
  const [detectedFieldKeys, setDetectedFieldKeys] = useState<string[]>([]);
  const [selectedFieldKeys, setSelectedFieldKeys] = useState<string[]>([]);
  const [allowUpdateExisting, setAllowUpdateExisting] = useState<boolean>(true);
  const [allowCreateNew, setAllowCreateNew] = useState<boolean>(true);
  const [ignoreBlankOnUpdate, setIgnoreBlankOnUpdate] = useState<boolean>(true);

  const [applying, setApplying] = useState(false);
  const [resultSummary, setResultSummary] = useState<ImportExecutionResult | null>(null);

  const fieldByKey = useMemo(() => {
    const map = new Map<string, ImportFieldSpec>();
    fields.forEach((f) => map.set(f.key, f));
    return map;
  }, [fields]);

  const headerAliasLookup = useMemo(() => {
    const lookup = new Map<string, string>();
    lookup.set('id', 'id');
    fields.forEach((f) => {
      lookup.set(normalizeHeaderToken(f.key), f.key);
      lookup.set(normalizeHeaderToken(f.label), f.key);
      (f.aliases || []).forEach((al) => {
        lookup.set(normalizeHeaderToken(al), f.key);
      });
    });
    return lookup;
  }, [fields]);

  const existingById = useMemo(() => {
    const map = new Map<string, any>();
    existingRecords.forEach((r) => {
      if (r?.id != null) map.set(String(r.id).trim(), r);
    });
    return map;
  }, [existingRecords]);

  const existingByMatchKey = useMemo(() => {
    const map = new Map<string, any>();
    existingRecords.forEach((r) => {
      const k = normalizeMatchValue(r?.[matchKeyField]);
      if (k) map.set(k, r);
    });
    return map;
  }, [existingRecords, matchKeyField]);

  const resetFileState = () => {
    setFileName('');
    setParseError(null);
    setParsedRows([]);
    setDetectedFieldKeys([]);
    setSelectedFieldKeys([]);
    setResultSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    if (applying) return;
    resetFileState();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParseError(null);
    setResultSummary(null);
    setFileName(file.name);

    try {
      let rawObjects: Record<string, any>[] = [];
      const lowerName = file.name.toLowerCase();

      if (lowerName.endsWith('.csv')) {
        const text = await file.text();
        rawObjects = parseCsvTextToObjects(text);
      } else {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(buffer, { type: 'array' });
        const firstSheetName = wb.SheetNames[0];
        if (!firstSheetName) {
          throw new Error('El archivo no contiene hojas de cálculo.');
        }
        const ws = wb.Sheets[firstSheetName];
        rawObjects = XLSX.utils.sheet_to_json<Record<string, any>>(ws, {
          defval: '',
          raw: false,
        });
      }

      if (!rawObjects || rawObjects.length === 0) {
        setParseError('El archivo no tiene filas con datos para importar.');
        setParsedRows([]);
        setDetectedFieldKeys([]);
        setSelectedFieldKeys([]);
        return;
      }

      const detectedSet = new Set<string>();
      const allHeaders = new Set<string>();
      rawObjects.forEach((row) => Object.keys(row).forEach((k) => allHeaders.add(k)));

      const headerToFieldKey = new Map<string, string>();
      allHeaders.forEach((rawHeader) => {
        const normalized = normalizeHeaderToken(rawHeader);
        const mapped = headerAliasLookup.get(normalized);
        if (mapped) {
          headerToFieldKey.set(rawHeader, mapped);
          if (mapped !== 'id') detectedSet.add(mapped);
        }
      });

      const orderedDetected = fields.map((f) => f.key).filter((k) => detectedSet.has(k));

      if (orderedDetected.length === 0) {
        setParseError(
          'No se reconocieron columnas válidas en el archivo. Descarga la plantilla ejemplo para usar los encabezados correctos.'
        );
        setParsedRows([]);
        setDetectedFieldKeys([]);
        setSelectedFieldKeys([]);
        return;
      }

      const mappedRows: ParsedImportRow[] = rawObjects
        .map((rawRow, idx): ParsedImportRow | null => {
          let rawId: string | null = null;
          const values: Record<string, string> = {};
          let hasAnyFieldValue = false;

          Object.entries(rawRow).forEach(([rawHeader, rawVal]) => {
            const fieldKey = headerToFieldKey.get(rawHeader);
            if (!fieldKey) return;
            const strVal = String(rawVal ?? '').trim();
            if (fieldKey === 'id') {
              if (strVal) rawId = strVal;
            } else {
              values[fieldKey] = strVal;
              if (strVal !== '') hasAnyFieldValue = true;
            }
          });

          if (!hasAnyFieldValue && !rawId) return null;

          const matchKeyValue = values[matchKeyField] || '';
          const matchedById = rawId ? existingById.get(rawId) || null : null;
          const matchedByName = matchKeyValue
            ? existingByMatchKey.get(normalizeMatchValue(matchKeyValue)) || null
            : null;
          const matchedRecord = matchedById || matchedByName;

          let action: ParsedImportRow['action'] = matchedRecord ? 'update' : 'create';
          let invalidReason: string | undefined;

          if (!matchedRecord) {
            const missingRequired = fields
              .filter((f) => f.requiredForCreate && !(values[f.key] || '').trim())
              .map((f) => f.label);
            if (missingRequired.length > 0) {
              action = 'invalid';
              invalidReason = `Falta ${missingRequired.join(', ')}`;
            }
          }

          return {
            rowNumber: idx + 2,
            rawId,
            matchKeyValue: matchKeyValue || String(matchedRecord?.[matchKeyField] || ''),
            values,
            matchedRecord,
            action,
            invalidReason,
          };
        })
        .filter((r): r is ParsedImportRow => r !== null);

      setParsedRows(mappedRows);
      setDetectedFieldKeys(orderedDetected);
      setSelectedFieldKeys(orderedDetected);
    } catch (err: any) {
      console.error('Error leyendo archivo:', err);
      setParseError(err?.message || 'No se pudo leer el archivo. Verifica que sea .xlsx, .xls o .csv válido.');
      setParsedRows([]);
      setDetectedFieldKeys([]);
      setSelectedFieldKeys([]);
    }
  };

  const toggleField = (key: string) => {
    setSelectedFieldKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const fieldValueCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    detectedFieldKeys.forEach((k) => {
      counts[k] = parsedRows.filter((r) => (r.values[k] || '').trim() !== '').length;
    });
    return counts;
  }, [detectedFieldKeys, parsedRows]);

  const executionPlan = useMemo<ImportExecutionPlan>(() => {
    const toUpdate: ImportExecutionPlan['toUpdate'] = [];
    const toCreate: ImportExecutionPlan['toCreate'] = [];

    parsedRows.forEach((row) => {
      if (row.action === 'update' && allowUpdateExisting && row.matchedRecord) {
        const patch: Record<string, any> = {};
        selectedFieldKeys.forEach((key) => {
          const spec = fieldByKey.get(key);
          if (!spec) return;
          const rawVal = row.values[key] ?? '';
          if (ignoreBlankOnUpdate && rawVal === '') return;

          const transformed = spec.transform ? spec.transform(rawVal) : rawVal;
          const prevVal = row.matchedRecord[key] ?? '';
          if (String(transformed ?? '') !== String(prevVal ?? '')) {
            patch[key] = transformed;
          }
        });

        if (Object.keys(patch).length > 0) {
          toUpdate.push({
            id: row.matchedRecord.id,
            existing: row.matchedRecord,
            patch,
            label: row.matchKeyValue || String(row.matchedRecord[matchKeyField] || `ID ${row.matchedRecord.id}`),
          });
        }
      } else if (row.action === 'create' && allowCreateNew) {
        const payload: Record<string, any> = {};
        // Always include requiredForCreate fields even if unchecked so insert succeeds cleanly
        const keysToInclude = new Set<string>(selectedFieldKeys);
        fields.forEach((f) => {
          if (f.requiredForCreate) keysToInclude.add(f.key);
        });

        keysToInclude.forEach((key) => {
          const spec = fieldByKey.get(key);
          if (!spec) return;
          const rawVal = row.values[key] ?? '';
          if (rawVal === '' && !spec.requiredForCreate) return;
          payload[key] = spec.transform ? spec.transform(rawVal) : rawVal;
        });

        if (Object.keys(payload).length > 0) {
          toCreate.push({
            payload,
            label: row.matchKeyValue || `Fila ${row.rowNumber}`,
          });
        }
      }
    });

    return {
      toUpdate,
      toCreate,
      selectedFieldKeys,
      fileName,
    };
  }, [
    parsedRows,
    allowUpdateExisting,
    allowCreateNew,
    ignoreBlankOnUpdate,
    selectedFieldKeys,
    fieldByKey,
    fields,
    matchKeyField,
    fileName,
  ]);

  const invalidCount = parsedRows.filter((r) => r.action === 'invalid').length;
  const totalActionsCount = executionPlan.toUpdate.length + executionPlan.toCreate.length;

  const handleConfirmApply = async () => {
    if (totalActionsCount === 0 || applying) return;
    setApplying(true);
    setParseError(null);
    try {
      const res = await onApplyImport(executionPlan);
      setResultSummary(res);
    } catch (err: any) {
      setParseError(err?.message || 'Ocurrió un error al aplicar la importación.');
    } finally {
      setApplying(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-2xs p-4 overflow-y-auto"
      onClick={handleClose}
    >
      <div
        className="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#062417] via-[#0b3823] to-[#0f4c30] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-emerald-200" />
            </div>
            <div>
              <h2 className="text-base font-extrabold tracking-tight">{title}</h2>
              <p className="text-xs text-emerald-100/85">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={applying}
            onClick={handleClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Paso 1: Plantillas y carga de archivo */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200/90 space-y-3">
              <div className="flex items-center gap-2 text-emerald-950 font-bold text-xs uppercase tracking-wider">
                <Download className="w-4 h-4 text-emerald-700" />
                <span>1. Descargar plantilla de ejemplo</span>
              </div>
              <p className="text-xs text-emerald-900/80 leading-relaxed">
                Descarga la plantilla con los encabezados oficiales o exporta los datos actuales para editarlos y volverlos a subir.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadSpreadsheetTemplate({
                      fileBaseName: `${templateFileBaseName}_plantilla`,
                      fields,
                      sampleRows,
                      format: 'xlsx',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-2xs transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Plantilla Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadSpreadsheetTemplate({
                      fileBaseName: `${templateFileBaseName}_plantilla`,
                      fields,
                      sampleRows,
                      format: 'csv',
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-bold transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Plantilla CSV (.csv)
                </button>
                {existingRecords.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadSpreadsheetTemplate({
                        fileBaseName: `${templateFileBaseName}_actuales`,
                        fields,
                        sampleRows,
                        existingRecords,
                        format: 'xlsx',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold transition cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    Exportar {entityLabelPlural} actuales ({existingRecords.length})
                  </button>
                )}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border-2 border-dashed border-slate-300 hover:border-emerald-400 transition space-y-3 flex flex-col justify-between">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-xs uppercase tracking-wider">
                <Upload className="w-4 h-4 text-emerald-600" />
                <span>2. Subir archivo Excel o CSV</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Acepta archivos <strong>.xlsx</strong>, <strong>.xls</strong> y <strong>.csv</strong> (separados por coma o punto y coma). Antes de guardar podrás elegir qué campos actualizar.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold shadow-2xs transition cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {fileName ? 'Cambiar archivo' : 'Seleccionar archivo Excel / CSV'}
                </button>
                {fileName && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 max-w-full truncate">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate max-w-[200px]">{fileName}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {parseError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {resultSummary && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-2">
              <div className="flex items-center gap-2 font-extrabold text-sm text-emerald-800">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>Importación completada</span>
              </div>
              <p className="text-xs text-emerald-900">
                Se actualizaron <strong>{resultSummary.updated}</strong> registro(s) y se crearon{' '}
                <strong>{resultSummary.created}</strong> registro(s) nuevo(s).
              </p>
              {resultSummary.errors.length > 0 && (
                <div className="mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                  <p className="font-bold">Observaciones ({resultSummary.errors.length}):</p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {resultSummary.errors.slice(0, 8).map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Paso 3: Selección de campos a actualizar + opciones */}
          {parsedRows.length > 0 && !resultSummary && (
            <>
              <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                      3. Selecciona qué campos deseas actualizar / importar
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Solo se modificarán las columnas que mantengas marcadas en esta lista.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedFieldKeys(detectedFieldKeys)}
                      className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Marcar todos
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedFieldKeys([])}
                      className="text-[11px] font-bold text-slate-500 hover:underline cursor-pointer"
                    >
                      Desmarcar todos
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {detectedFieldKeys.map((key) => {
                    const spec = fieldByKey.get(key);
                    const checked = selectedFieldKeys.includes(key);
                    const count = fieldValueCounts[key] || 0;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleField(key)}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition cursor-pointer ${
                          checked
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold'
                            : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span className="truncate">{spec?.label || key}</span>
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/80 border border-slate-200 text-slate-600 shrink-0">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={allowUpdateExisting}
                      onChange={(e) => setAllowUpdateExisting(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Actualizar existentes ({executionPlan.toUpdate.length} con cambios)</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={allowCreateNew}
                      onChange={(e) => setAllowCreateNew(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Crear registros nuevos ({executionPlan.toCreate.length})</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={ignoreBlankOnUpdate}
                      onChange={(e) => setIgnoreBlankOnUpdate(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>No sobrescribir con celdas vacías</span>
                  </label>
                </div>
              </div>

              {/* Paso 4: Vista Previa */}
              <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white shadow-2xs">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    4. Vista previa de cambios ({parsedRows.length} filas leídas)
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">
                      Actualizar: {executionPlan.toUpdate.length}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900">
                      Crear: {executionPlan.toCreate.length}
                    </span>
                    {invalidCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800">
                        Omitidas: {invalidCount}
                      </span>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto max-h-72">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2 text-left font-bold text-slate-600 whitespace-nowrap">Fila</th>
                        <th className="px-3 py-2 text-left font-bold text-slate-600 whitespace-nowrap">Acción</th>
                        <th className="px-3 py-2 text-left font-bold text-slate-600 whitespace-nowrap">Registro</th>
                        <th className="px-3 py-2 text-left font-bold text-slate-600">Campos seleccionados a aplicar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedRows.slice(0, 80).map((row) => {
                        const isUpdate = row.action === 'update';
                        const isCreate = row.action === 'create';

                        const previewDiffs: { label: string; before?: string; after: string }[] = [];
                        if (isUpdate && allowUpdateExisting && row.matchedRecord) {
                          selectedFieldKeys.forEach((k) => {
                            const spec = fieldByKey.get(k);
                            const rawVal = row.values[k] ?? '';
                            if (ignoreBlankOnUpdate && rawVal === '') return;
                            const nextVal = String(spec?.transform ? spec.transform(rawVal) : rawVal);
                            const prevVal = String(row.matchedRecord[k] ?? '');
                            if (nextVal !== prevVal) {
                              previewDiffs.push({
                                label: spec?.label || k,
                                before: prevVal || '(vacío)',
                                after: nextVal || '(vacío)',
                              });
                            }
                          });
                        } else if (isCreate && allowCreateNew) {
                          selectedFieldKeys.forEach((k) => {
                            const spec = fieldByKey.get(k);
                            const rawVal = row.values[k] ?? '';
                            if (!rawVal) return;
                            previewDiffs.push({
                              label: spec?.label || k,
                              after: String(spec?.transform ? spec.transform(rawVal) : rawVal),
                            });
                          });
                        }

                        return (
                          <tr key={row.rowNumber} className="hover:bg-slate-50/80">
                            <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">#{row.rowNumber}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {row.action === 'invalid' ? (
                                <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold text-[10px]">
                                  Omitida ({row.invalidReason})
                                </span>
                              ) : isUpdate ? (
                                !allowUpdateExisting ? (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 font-bold text-[10px]">
                                    Ignorada
                                  </span>
                                ) : previewDiffs.length > 0 ? (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold text-[10px]">
                                    Actualizar
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 font-bold text-[10px]">
                                    Sin cambios
                                  </span>
                                )
                              ) : allowCreateNew ? (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-bold text-[10px]">
                                  Crear nuevo
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 font-bold text-[10px]">
                                  Ignorada
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 font-bold text-slate-900 whitespace-nowrap max-w-[200px] truncate">
                              {row.matchKeyValue || `ID ${row.rawId || '?'}`}
                            </td>
                            <td className="px-3 py-2">
                              {previewDiffs.length === 0 ? (
                                <span className="text-slate-400 italic text-[11px]">Sin cambios pendientes</span>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {previewDiffs.map((d, i) => (
                                    <span
                                      key={i}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px]"
                                    >
                                      <strong className="text-slate-700">{d.label}:</strong>
                                      {d.before !== undefined && (
                                        <>
                                          <span className="text-slate-400 line-through max-w-[110px] truncate">
                                            {d.before}
                                          </span>
                                          <ArrowRight className="w-3 h-3 text-emerald-600 shrink-0" />
                                        </>
                                      )}
                                      <span className="text-emerald-800 font-semibold max-w-[150px] truncate">
                                        {d.after}
                                      </span>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {parsedRows.length > 80 && (
                  <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5" />
                    <span>Mostrando las primeras 80 filas. Al confirmar se procesarán todas las filas válidas.</span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {resultSummary
              ? 'Puedes cerrar esta ventana o subir otro archivo.'
              : parsedRows.length > 0
              ? `Listo para aplicar ${totalActionsCount} operación(es) sobre ${selectedFieldKeys.length} campo(s) seleccionado(s).`
              : 'Descarga la plantilla o sube un archivo .xlsx / .csv para previsualizar.'}
          </div>

          <div className="flex items-center gap-2">
            {resultSummary ? (
              <button
                type="button"
                onClick={handleClose}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition cursor-pointer"
              >
                Finalizar y cerrar
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={applying}
                  onClick={handleClose}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={applying || totalActionsCount === 0 || selectedFieldKeys.length === 0}
                  onClick={handleConfirmApply}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-45"
                >
                  {applying ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Aplicando cambios...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Aplicar cambios ({totalActionsCount})</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
