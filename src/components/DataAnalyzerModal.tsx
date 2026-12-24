import React, { useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface DataAnalyzerModalProps {
  open: boolean;
  isDark: boolean;
  onClose: () => void;
  onAskAi?: (prompt: string) => void;
}

type ChartKind = 'bar' | 'line' | 'area' | 'pie' | 'scatter';
type AggKind = 'sum' | 'avg' | 'count' | 'max';

const MONO_LIGHT = ['#18181b', '#52525b', '#71717a', '#a1a1aa', '#d4d4d8', '#3f3f46'];
const MONO_DARK = ['#fafafa', '#d4d4d8', '#a1a1aa', '#71717a', '#52525b', '#e4e4e7'];

const SAMPLE_ROWS = [
  { Month: 'Jan', Category: 'Hardware', Revenue: 4200, Units: 38 },
  { Month: 'Feb', Category: 'Hardware', Revenue: 5100, Units: 46 },
  { Month: 'Mar', Category: 'Software', Revenue: 6800, Units: 142 },
  { Month: 'Apr', Category: 'Software', Revenue: 7400, Units: 158 },
  { Month: 'May', Category: 'Services', Revenue: 3900, Units: 24 },
  { Month: 'Jun', Category: 'Hardware', Revenue: 6150, Units: 55 },
  { Month: 'Jul', Category: 'Software', Revenue: 8300, Units: 179 },
  { Month: 'Aug', Category: 'Services', Revenue: 4550, Units: 31 },
];

function toNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[$,\s%]/g, '').trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export const DataAnalyzerModal: React.FC<DataAnalyzerModalProps> = ({
  open,
  isDark,
  onClose,
  onAskAi,
}) => {
  const [fileName, setFileName] = useState<string>('');
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [xCol, setXCol] = useState<string>('');
  const [yCol, setYCol] = useState<string>('');
  const [chartKind, setChartKind] = useState<ChartKind>('bar');
  const [agg, setAgg] = useState<AggKind>('sum');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chartPopup, setChartPopup] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (chartPopup) setChartPopup(false);
        else if (menuOpen) setMenuOpen(false);
        else onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, chartPopup, menuOpen, onClose]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const loadDataset = (name: string, rawRows: Record<string, any>[]) => {
    const cleanRows = rawRows.filter((r) => r && Object.keys(r).length > 0);
    const cols = cleanRows.length > 0 ? Object.keys(cleanRows[0]) : [];
    setFileName(name);
    setRows(cleanRows);
    setColumns(cols);
    const numCols = cols.filter((c) => cleanRows.some((r) => toNum(r[c]) !== null));
    const strCols = cols.filter((c) => !numCols.includes(c));
    setXCol(strCols[0] || cols[0] || '');
    setYCol(numCols[0] || cols[1] || cols[0] || '');
    flash(`Loaded ${cleanRows.length} rows`);
  };

  const handleFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      const json = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[firstSheet], { defval: '' });
      loadDataset(file.name, json);
      return;
    }
    Papa.parse<Record<string, any>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => loadDataset(file.name, res.data || []),
      error: () => flash('Could not read file'),
    });
  };

  const columnStats = useMemo(() => {
    return columns.map((col) => {
      const vals = rows.map((r) => r[col]);
      const nonEmpty = vals.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
      const missing = vals.length - nonEmpty.length;
      const unique = new Set(nonEmpty.map((v) => String(v))).size;
      const nums = nonEmpty.map(toNum).filter((n): n is number => n !== null);
      const isNumeric = nonEmpty.length > 0 && nums.length / nonEmpty.length >= 0.7;
      let min: number | null = null;
      let max: number | null = null;
      let mean: number | null = null;
      if (isNumeric && nums.length > 0) {
        min = Math.min(...nums);
        max = Math.max(...nums);
        mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      }
      return { col, type: isNumeric ? 'number' : 'text', count: nonEmpty.length, missing, unique, min, max, mean };
    });
  }, [columns, rows]);

  const scatterData = useMemo(() => {
    if (!xCol || !yCol || rows.length === 0) return [];
    return rows
      .slice(0, 200)
      .map((r) => ({ x: toNum(r[xCol]) ?? 0, y: toNum(r[yCol]) ?? 0, name: String(r[xCol] ?? '') }));
  }, [rows, xCol, yCol]);

  const groupedData = useMemo(() => {
    if (!xCol || !yCol || rows.length === 0) return [];
    const groups = new Map<string, number[]>();
    for (const r of rows) {
      const key = String(r[xCol] ?? '(empty)').slice(0, 24);
      const n = toNum(r[yCol]);
      const arr = groups.get(key) || [];
      arr.push(n !== null ? n : 1);
      groups.set(key, arr);
    }
    return Array.from(groups.entries())
      .slice(0, 24)
      .map(([name, nums]) => {
        let value = 0;
        if (agg === 'count') value = nums.length;
        else if (agg === 'max') value = Math.max(...nums);
        else if (agg === 'avg') value = nums.reduce((a, b) => a + b, 0) / nums.length;
        else value = nums.reduce((a, b) => a + b, 0);
        return { name, value: Number(value.toFixed(2)) };
      });
  }, [rows, xCol, yCol, agg]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows.slice(0, 80);
    return rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q))).slice(0, 80);
  }, [rows, search]);

  if (!open) return null;

  const removeDuplicates = () => {
    const seen = new Set<string>();
    const next = rows.filter((r) => {
      const k = JSON.stringify(r);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const removed = rows.length - next.length;
    setRows(next);
    flash(`Removed ${removed} duplicates`);
  };

  const trimWhitespace = () => {
    setRows(
      rows.map((r) => {
        const out: Record<string, any> = {};
        for (const k of columns) {
          const v = r[k];
          out[k] = typeof v === 'string' ? v.trim() : v;
        }
        return out;
      })
    );
    flash('Trimmed spaces');
  };

  const fillMissingMeans = () => {
    const means: Record<string, number> = {};
    for (const s of columnStats) {
      if (s.type === 'number' && s.mean !== null) means[s.col] = Number(s.mean.toFixed(2));
    }
    setRows(
      rows.map((r) => {
        const out = { ...r };
        for (const col of Object.keys(means)) {
          if (out[col] === null || out[col] === undefined || String(out[col]).trim() === '') {
            out[col] = means[col];
          }
        }
        return out;
      })
    );
    flash('Filled empty numbers');
  };

  const exportCsv = () => {
    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(fileName || 'dataset').replace(/\.[^.]+$/, '')}-cleaned.csv`;
    a.click();
    flash('Exported CSV');
  };

  const exportXlsx = () => {
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data');
    XLSX.writeFile(wb, `${(fileName || 'dataset').replace(/\.[^.]+$/, '')}-cleaned.xlsx`);
    flash('Exported XLSX');
  };

  const sendSummaryToAi = () => {
    if (!onAskAi) return;
    const summary = columnStats
      .map(
        (s) =>
          `- ${s.col} (${s.type}): ${s.count} present, ${s.missing} missing, ${s.unique} unique${
            s.mean !== null ? `, min ${s.min}, max ${s.max}, mean ${s.mean.toFixed(2)}` : ''
          }`
      )
      .join('\n');
    const preview = rows.slice(0, 5).map((r) => JSON.stringify(r)).join('\n');
    onAskAi(
      `Analyze this dataset ("${fileName || 'Uploaded CSV'}", ${rows.length} rows):\n\nColumn Stats:\n${summary}\n\nSample Rows:\n${preview}\n\nIdentify key trends, anomalies, correlations, and 3 actionable takeaways.`
    );
    onClose();
  };

  const pageBg = isDark ? 'bg-[#09090b] text-neutral-100' : 'bg-white text-neutral-950';
  const softSurface = isDark ? 'bg-[#141417]' : 'bg-[#f4f4f5]';
  const border = isDark ? 'border-white/[0.1]' : 'border-black/[0.08]';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const popoverBg = isDark
    ? 'bg-[#16161a] border border-white/[0.12] text-neutral-100'
    : 'bg-white border border-black/[0.08] text-neutral-900';
  const primaryPill = isDark
    ? 'bg-neutral-100 text-neutral-950 hover:bg-white'
    : 'bg-neutral-950 text-white hover:bg-neutral-800';
  const pillBtn = `h-8 px-3.5 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
    isDark
      ? 'bg-white/[0.07] hover:bg-white/[0.12] text-neutral-200'
      : 'bg-[#f4f4f5] hover:bg-[#e4e4e7] text-neutral-800'
  }`;
  const menuItem = `w-full h-9 px-3 rounded-xl text-left text-[13px] font-medium transition-colors cursor-pointer ${
    isDark ? 'hover:bg-white/[0.08] text-neutral-200' : 'hover:bg-neutral-100 text-neutral-800'
  }`;
  const roundedSelect = `w-full h-11 px-4 rounded-2xl text-[13.5px] outline-none ${softSurface}`;
  const chartStroke = isDark ? '#fafafa' : '#18181b';
  const chartPalette = isDark ? MONO_DARK : MONO_LIGHT;
  const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const tickColor = isDark ? '#a1a1aa' : '#52525b';

  return (
    <div className={`fixed inset-0 z-[120] flex flex-col w-full h-[100dvh] ${pageBg}`}>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.tsv,.xlsx,.xls"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
          e.target.value = '';
        }}
      />

      {/* Minimal rounded header */}
      <header className="shrink-0 pt-[env(safe-area-inset-top)]">
        <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3">
          <button type="button" onClick={onClose} className={pillBtn}>
            Back
          </button>

          <span className="text-[14px] font-semibold truncate">{fileName || 'Data'}</span>

          <div ref={menuRef} className="relative w-[62px] flex justify-end">
            {rows.length > 0 && (
              <button type="button" onClick={() => setMenuOpen((v) => !v)} className={pillBtn}>
                More
              </button>
            )}

            {menuOpen && (
              <div className={`absolute right-0 mt-10 w-52 p-2 rounded-3xl shadow-2xl z-50 flex flex-col gap-0.5 ${popoverBg}`}>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    fileRef.current?.click();
                  }}
                  className={menuItem}
                >
                  Open another file
                </button>
                <div className={`my-1 mx-2 border-t ${border}`} />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    removeDuplicates();
                  }}
                  className={menuItem}
                >
                  Remove duplicates
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    trimWhitespace();
                  }}
                  className={menuItem}
                >
                  Trim spaces
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    fillMissingMeans();
                  }}
                  className={menuItem}
                >
                  Fill empty numbers
                </button>
                <div className={`my-1 mx-2 border-t ${border}`} />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    exportCsv();
                  }}
                  className={menuItem}
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    exportXlsx();
                  }}
                  className={menuItem}
                >
                  Export XLSX
                </button>
                {onAskAi && (
                  <>
                    <div className={`my-1 mx-2 border-t ${border}`} />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        sendSummaryToAi();
                      }}
                      className={menuItem}
                    >
                      Analyze in chat
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Body */}
      {rows.length === 0 ? (
        <main
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) handleFile(f);
          }}
          className="flex-1 flex flex-col items-center justify-center px-6"
        >
          <div className={`w-full max-w-sm rounded-3xl p-8 text-center flex flex-col items-center gap-3 ${softSurface}`}>
            <h1 className="text-[19px] font-semibold tracking-[-0.02em]">
              Open a spreadsheet
            </h1>
            <p className={`text-[13.5px] leading-relaxed ${muted}`}>
              Drop a CSV or Excel file to clean rows, chart trends, and export locally.
            </p>
            <div className="flex items-center gap-2 mt-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={`h-10 px-5 rounded-full text-[13px] font-medium cursor-pointer ${primaryPill}`}
              >
                Choose file
              </button>
              <button
                type="button"
                onClick={() => loadDataset('sample-sales.csv', SAMPLE_ROWS)}
                className={`h-10 px-4 rounded-full text-[13px] font-medium cursor-pointer ${
                  isDark ? 'bg-white/10 text-neutral-100' : 'bg-white text-neutral-900 shadow-sm'
                }`}
              >
                Try sample
              </button>
            </div>
          </div>
        </main>
      ) : (
        <main className="flex-1 min-h-0 overflow-y-auto">
          <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 pt-3 pb-[max(2.5rem,env(safe-area-inset-bottom))] flex flex-col gap-5">
            {toast && (
              <div className="flex justify-center">
                <span className={`px-3.5 py-1 rounded-full text-[12px] font-medium ${softSurface} ${muted}`}>
                  {toast}
                </span>
              </div>
            )}

            {/* Rounded chart card */}
            <section className={`rounded-3xl p-5 flex flex-col gap-4 ${softSurface}`}>
              <div className="flex items-center justify-between gap-2">
                <div className={`text-[13px] font-medium ${muted}`}>
                  {chartKind.charAt(0).toUpperCase() + chartKind.slice(1)} · {yCol} by {xCol}
                </div>
                <button
                  type="button"
                  onClick={() => setChartPopup(true)}
                  className={`h-7 px-3 rounded-full text-[12px] font-medium cursor-pointer ${
                    isDark ? 'bg-white/10 text-neutral-100' : 'bg-white text-neutral-900 shadow-sm'
                  }`}
                >
                  Options
                </button>
              </div>

              <div className="h-[240px] sm:h-[290px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {chartKind === 'bar' ? (
                    <BarChart data={groupedData}>
                      <CartesianGrid strokeDasharray="2 3" stroke={gridColor} vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="value" fill={chartStroke} radius={[8, 8, 2, 2]} />
                    </BarChart>
                  ) : chartKind === 'line' ? (
                    <LineChart data={groupedData}>
                      <CartesianGrid strokeDasharray="2 3" stroke={gridColor} vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Line type="monotone" dataKey="value" stroke={chartStroke} strokeWidth={2} dot={{ r: 3, fill: chartStroke }} />
                    </LineChart>
                  ) : chartKind === 'area' ? (
                    <AreaChart data={groupedData}>
                      <CartesianGrid strokeDasharray="2 3" stroke={gridColor} vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: tickColor }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Area type="monotone" dataKey="value" stroke={chartStroke} fill={chartStroke} fillOpacity={0.12} />
                    </AreaChart>
                  ) : chartKind === 'pie' ? (
                    <PieChart>
                      <Tooltip />
                      <Pie data={groupedData} dataKey="value" nameKey="name" outerRadius={92} stroke={isDark ? '#141417' : '#f4f4f5'}>
                        {groupedData.map((_, idx) => (
                          <Cell key={idx} fill={chartPalette[idx % chartPalette.length]} />
                        ))}
                      </Pie>
                    </PieChart>
                  ) : (
                    <ScatterChart>
                      <CartesianGrid strokeDasharray="2 3" stroke={gridColor} />
                      <XAxis type="number" dataKey="x" name={xCol} tick={{ fontSize: 11, fill: tickColor }} />
                      <YAxis type="number" dataKey="y" name={yCol} tick={{ fontSize: 11, fill: tickColor }} />
                      <Tooltip />
                      <Scatter data={scatterData} fill={chartStroke} />
                    </ScatterChart>
                  )}
                </ResponsiveContainer>
              </div>
            </section>

            {/* Summary rounded card */}
            <section className={`rounded-3xl p-5 flex flex-col gap-3 ${softSurface}`}>
              <h2 className="text-[14px] font-semibold">Summary</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px] border-collapse">
                  <thead>
                    <tr className={muted}>
                      <th className="text-left pb-2 pr-4 font-medium">Column</th>
                      <th className="text-right pb-2 px-3 font-medium">Count</th>
                      <th className="text-right pb-2 px-3 font-medium">Missing</th>
                      <th className="text-right pb-2 pl-3 font-medium">Mean</th>
                    </tr>
                  </thead>
                  <tbody>
                    {columnStats.map((s) => (
                      <tr key={s.col} className={`border-t tabular-nums ${border}`}>
                        <td className="py-2.5 pr-4 font-medium whitespace-nowrap">{s.col}</td>
                        <td className="py-2.5 px-3 text-right">{s.count}</td>
                        <td className="py-2.5 px-3 text-right">{s.missing}</td>
                        <td className="py-2.5 pl-3 text-right">{s.mean !== null ? s.mean.toFixed(1) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Rows rounded card with cute rounded filter pill */}
            <section className={`rounded-3xl p-5 flex flex-col gap-3 ${softSurface}`}>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[14px] font-semibold tabular-nums">Rows ({rows.length})</h2>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search..."
                  className={`h-8 w-40 px-3.5 rounded-full text-[12.5px] outline-none ${
                    isDark ? 'bg-white/10 text-white placeholder:text-neutral-400' : 'bg-white text-neutral-950 placeholder:text-neutral-400'
                  }`}
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px] border-collapse">
                  <thead>
                    <tr className={muted}>
                      {columns.slice(0, 8).map((c) => (
                        <th key={c} className="text-left pb-2 pr-5 font-medium whitespace-nowrap">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((r, idx) => (
                      <tr key={idx} className={`border-t tabular-nums ${border}`}>
                        {columns.slice(0, 8).map((c) => (
                          <td key={c} className="py-2 pr-5 whitespace-nowrap max-w-[180px] truncate">
                            {String(r[c] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </main>
      )}

      {/* Soft rounded Chart Options popup */}
      {chartPopup && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-4 bg-black/35 backdrop-blur-[2px]"
          onClick={() => setChartPopup(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl p-5 shadow-2xl flex flex-col gap-3.5 ${popoverBg}`}
          >
            <h2 className="text-[16px] font-semibold">Chart options</h2>

            <div className={`flex items-center p-1 rounded-full ${softSurface}`}>
              {(['bar', 'line', 'area', 'pie', 'scatter'] as ChartKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setChartKind(k)}
                  className={`flex-1 h-7 rounded-full text-[11px] font-medium capitalize cursor-pointer ${
                    chartKind === k
                      ? isDark
                        ? 'bg-neutral-100 text-neutral-950'
                        : 'bg-white text-neutral-950 shadow-sm'
                      : muted
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>

            <select value={xCol} onChange={(e) => setXCol(e.target.value)} className={roundedSelect}>
              {columns.map((c) => (
                <option key={c} value={c}>X axis: {c}</option>
              ))}
            </select>
            <select value={yCol} onChange={(e) => setYCol(e.target.value)} className={roundedSelect}>
              {columns.map((c) => (
                <option key={c} value={c}>Y axis: {c}</option>
              ))}
            </select>
            {chartKind !== 'scatter' && (
              <select value={agg} onChange={(e) => setAgg(e.target.value as AggKind)} className={roundedSelect}>
                <option value="sum">Sum</option>
                <option value="avg">Average</option>
                <option value="count">Count</option>
                <option value="max">Max</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => setChartPopup(false)}
              className={`h-10 rounded-full text-[13px] font-medium cursor-pointer ${primaryPill}`}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
