import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  FlaskConical,
  Send,
  Trash2,
} from 'lucide-react';
import Markdown from 'react-markdown';
import { cn } from '../lib/utils';
import { MaterialsCalculatorsPanel } from './MaterialsCalculatorsPanel';

type Provider = 'gemini' | 'openai';
type ReasoningEffort = 'low' | 'medium' | 'high';
type LabMode = 'equations' | 'supply_chain' | 'calculators';

interface MaterialResearchRecord {
  id: string;
  domain: 'raw_materials';
  timestamp: string;
  query: string;
  materialContext: string;
  responseText: string;
  provider: Provider;
  modelId: string;
  modelLabel: string;
  verificationStatus: 'unverified_ai_draft';
}

interface SupplyChainData {
  material: string;
  region: string;
  summary: string;
  equations: Array<{ name: string; formula: string; units: string; notes: string }>;
  supplyChainStages: Array<{ stage: string; inputs: string; outputs: string; verificationMethod: string }>;
  requiredOracleInputs: string[];
  risksAndGaps: string[];
}

interface SupplyChainRecord {
  id: string;
  domain: 'industrial_supply_chain';
  timestamp: string;
  provider: Provider;
  modelId: string;
  modelLabel: string;
  verificationStatus: 'unverified_ai_draft';
  data: SupplyChainData;
}

interface MaterialsLabTabProps {
  selectedModel: string;
  selectedModelLabel: string;
  selectedProvider: Provider;
  reasoningEffort: ReasoningEffort;
}

const MATERIALS_STORAGE_KEY = 'lumina_raw_materials_v1';
const SUPPLY_CHAIN_STORAGE_KEY = 'lumina_supply_chain_v1';

const SAMPLE_PROMPTS = [
  {
    label: 'Mass Balance',
    text: 'Write the steady-state mass balance equation for a crushing and flotation stage, defining recovery (R), feed grade (f), concentrate grade (c), and tailings grade (t) with SI units.',
  },
  {
    label: 'Purity & Yield',
    text: 'Define the governing equations for silicon refining yield from metallurgical-grade (MG-Si) to electronic-grade polysilicon, including required lab verification methods (ICP-MS, GDMS).',
  },
  {
    label: 'Stoichiometry',
    text: 'Provide the stoichiometric balance and limiting-reagent verification steps for acid leaching of a generic metal oxide ore (MO + H2SO4), noting assumptions to validate experimentally.',
  },
];

function isValidMaterialRecord(value: unknown): value is MaterialResearchRecord {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    v.domain === 'raw_materials' &&
    typeof v.timestamp === 'string' &&
    typeof v.query === 'string' &&
    typeof v.responseText === 'string' &&
    (v.provider === 'gemini' || v.provider === 'openai') &&
    typeof v.modelId === 'string' &&
    typeof v.modelLabel === 'string'
  );
}

function isValidSupplyChainRecord(value: unknown): value is SupplyChainRecord {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    v.domain === 'industrial_supply_chain' &&
    typeof v.timestamp === 'string' &&
    (v.provider === 'gemini' || v.provider === 'openai') &&
    typeof v.modelId === 'string' &&
    typeof v.modelLabel === 'string' &&
    Boolean(v.data && typeof v.data === 'object')
  );
}

function loadMaterialRecords(): MaterialResearchRecord[] {
  try {
    const raw = localStorage.getItem(MATERIALS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(isValidMaterialRecord);
    }
  } catch {
    // Ignore malformed local data
  }
  return [];
}

function loadSupplyChainRecords(): SupplyChainRecord[] {
  try {
    const raw = localStorage.getItem(SUPPLY_CHAIN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(isValidSupplyChainRecord);
    }
  } catch {
    // Ignore malformed local data
  }
  return [];
}

export function MaterialsLabTab({
  selectedModel,
  selectedModelLabel,
  selectedProvider,
  reasoningEffort,
}: MaterialsLabTabProps) {
  const [mode, setMode] = useState<LabMode>('equations');

  // Equations & notes state
  const [query, setQuery] = useState('');
  const [materialContext, setMaterialContext] = useState('');
  const [records, setRecords] = useState<MaterialResearchRecord[]>(() => loadMaterialRecords());
  const [activeRecord, setActiveRecord] = useState<MaterialResearchRecord | null>(null);

  // Supply chain structured API state
  const [scMaterial, setScMaterial] = useState('');
  const [scRegion, setScRegion] = useState('');
  const [scQuery, setScQuery] = useState('');
  const [scRecords, setScRecords] = useState<SupplyChainRecord[]>(() => loadSupplyChainRecords());
  const [activeScRecord, setActiveScRecord] = useState<SupplyChainRecord | null>(null);

  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(MATERIALS_STORAGE_KEY, JSON.stringify(records));
    } catch {
      // Ignore storage quota errors
    }
  }, [records]);

  useEffect(() => {
    try {
      localStorage.setItem(SUPPLY_CHAIN_STORAGE_KEY, JSON.stringify(scRecords));
    } catch {
      // Ignore storage quota errors
    }
  }, [scRecords]);

  const handleAnalyzeMaterials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setError('Enter a raw materials or equation question to analyze.');
      return;
    }

    setIsRunning(true);
    setError(null);
    try {
      const response = await fetch('/api/materials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query.trim(),
          materialContext: materialContext.trim(),
          model: selectedModel,
          reasoningEffort,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Failed to run raw materials analysis.');
      }
      if (data.domain && data.domain !== 'raw_materials') {
        throw new Error('Blocked unexpected cross-domain response from server.');
      }

      const returnedProvider: Provider = data.provider === 'openai' ? 'openai' : 'gemini';
      const record: MaterialResearchRecord = {
        id: `mat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        domain: 'raw_materials',
        timestamp: new Date().toISOString(),
        query: query.trim(),
        materialContext: materialContext.trim(),
        responseText: String(data.text || ''),
        provider: returnedProvider,
        modelId: String(data.model || selectedModel),
        modelLabel: data.model === selectedModel ? selectedModelLabel : String(data.model || selectedModelLabel),
        verificationStatus: 'unverified_ai_draft',
      };

      setActiveRecord(record);
      setRecords((prev) => [record, ...prev]);
    } catch (err: any) {
      setError(err?.message || 'Could not complete analysis.');
    } finally {
      setIsRunning(false);
    }
  };

  const handleQuerySupplyChain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scMaterial.trim()) {
      setError('Enter a material name (e.g., Metallurgical Silicon, Lithium Carbonate, Copper Cathode).');
      return;
    }

    setIsRunning(true);
    setError(null);
    try {
      const response = await fetch('/api/supply-chain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          material: scMaterial.trim(),
          region: scRegion.trim(),
          query: scQuery.trim(),
          model: selectedModel,
          reasoningEffort,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || 'Failed to query industrial supply chain API.');
      }
      if (payload.domain && payload.domain !== 'industrial_supply_chain') {
        throw new Error('Blocked unexpected cross-domain response from server.');
      }

      const returnedProvider: Provider = payload.provider === 'openai' ? 'openai' : 'gemini';
      const record: SupplyChainRecord = {
        id: `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        domain: 'industrial_supply_chain',
        timestamp: new Date().toISOString(),
        provider: returnedProvider,
        modelId: String(payload.model || selectedModel),
        modelLabel: payload.model === selectedModel ? selectedModelLabel : String(payload.model || selectedModelLabel),
        verificationStatus: 'unverified_ai_draft',
        data: payload.data,
      };

      setActiveScRecord(record);
      setScRecords((prev) => [record, ...prev]);
    } catch (err: any) {
      setError(err?.message || 'Could not complete supply chain query.');
    } finally {
      setIsRunning(false);
    }
  };

  const handleCopy = async () => {
    const text =
      mode === 'equations'
        ? activeRecord?.responseText
        : activeScRecord
        ? JSON.stringify(activeScRecord.data, null, 2)
        : '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleExportJson = () => {
    const isEq = mode === 'equations';
    const payload = isEq
      ? { domain: 'raw_materials', schemaVersion: 1, exportedAt: new Date().toISOString(), records }
      : { domain: 'industrial_supply_chain', schemaVersion: 1, exportedAt: new Date().toISOString(), records: scRecords };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lumina-${isEq ? 'raw-materials' : 'supply-chain'}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const traceabilityStats = useMemo(() => {
    let documentedStagesCount = 0;
    let stagesWithVerificationCount = 0;
    let equationsCount = 0;

    for (const rec of scRecords) {
      const stages = Array.isArray(rec.data?.supplyChainStages) ? rec.data.supplyChainStages : [];
      documentedStagesCount += stages.length;
      for (const stage of stages) {
        if (typeof stage?.verificationMethod === 'string' && stage.verificationMethod.trim().length > 0) {
          stagesWithVerificationCount += 1;
        }
      }
      equationsCount += Array.isArray(rec.data?.equations) ? rec.data.equations.length : 0;
    }

    return {
      supplyChainQueriesCount: scRecords.length,
      documentedStagesCount,
      stagesWithVerificationCount,
      equationsCount,
    };
  }, [scRecords]);

  const activeCount = mode === 'equations' ? records.length : scRecords.length;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight text-[#E1E1E3] text-balance">
            Raw Materials & Supply Chain Lab
          </h2>
          <p className="text-sm text-[#8E9299] leading-relaxed">
            Isolated endpoints for material equations and structured industrial supply-chain data. Kept separate from code reviews, hardware logs, geospatial tokens, and market prices.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xs text-[#8E9299]">
            Active engine: <span className="text-[#E1E1E3] font-medium">{selectedModelLabel}</span>
            <span aria-hidden="true"> · </span>
            <span className="capitalize">{selectedProvider}</span>
          </span>
          {mode !== 'calculators' && (
            <button
              type="button"
              disabled={activeCount === 0}
              onClick={handleExportJson}
              className={cn(
                'px-4 py-2 rounded-lg border border-[#1F1F23] text-xs font-medium transition-colors flex items-center gap-2 whitespace-nowrap shrink-0',
                activeCount === 0
                  ? 'bg-[#0D0D0F] text-[#52525B] cursor-not-allowed'
                  : 'bg-[#16161A] hover:bg-[#1F1F23] text-[#E1E1E3]'
              )}
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#16161A] border border-[#1F1F23] rounded-lg w-fit">
        <button
          type="button"
          onClick={() => {
            setMode('equations');
            setError(null);
          }}
          className={cn(
            'px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
            mode === 'equations' ? 'bg-[#0A0A0B] text-white' : 'text-[#8E9299] hover:text-[#E1E1E3]'
          )}
        >
          Equations & Notes
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('supply_chain');
            setError(null);
          }}
          className={cn(
            'px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
            mode === 'supply_chain' ? 'bg-[#0A0A0B] text-white' : 'text-[#8E9299] hover:text-[#E1E1E3]'
          )}
        >
          Supply Chain API
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('calculators');
            setError(null);
          }}
          className={cn(
            'px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
            mode === 'calculators' ? 'bg-[#0A0A0B] text-white' : 'text-[#8E9299] hover:text-[#E1E1E3]'
          )}
        >
          Live Equations & Metrics
        </button>
      </div>

      {mode === 'calculators' ? (
        <MaterialsCalculatorsPanel
          stats={traceabilityStats}
          onSendToNotes={(contextText) => {
            setMaterialContext((prev) => (prev.trim() ? `${prev.trim()}\n\n${contextText}` : contextText));
            setMode('equations');
            setError(null);
          }}
        />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-4">
          {mode === 'equations' ? (
            <form onSubmit={handleAnalyzeMaterials} className="bg-[#0D0D0F] border border-[#1F1F23] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#8E9299]">Templates:</span>
                {SAMPLE_PROMPTS.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => setQuery(sample.text)}
                    className="px-2.5 py-1 rounded-md border border-[#1F1F23] bg-[#16161A] hover:border-blue-500/60 text-xs text-[#E1E1E3] transition-colors whitespace-nowrap"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="text-xs font-medium text-[#8E9299] block mb-1.5">
                  Research Question or Equation Request
                </label>
                <textarea
                  rows={5}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ask about material composition, refining equations, yield/recovery balance, or lab verification methods..."
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-4 py-3 text-sm text-[#E1E1E3] placeholder-[#52525B] focus:border-blue-500 outline-none resize-y"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#8E9299] block mb-1.5">
                  Optional Material / Assay Context
                </label>
                <textarea
                  rows={3}
                  value={materialContext}
                  onChange={(e) => setMaterialContext(e.target.value)}
                  placeholder="Paste measured inputs, moisture %, target grade, units, or ASTM/ISO standard..."
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-4 py-2.5 text-xs font-mono text-[#E1E1E3] placeholder-[#52525B] focus:border-blue-500 outline-none resize-y"
                />
              </div>

              <div className="flex items-center justify-between gap-4 pt-1">
                <p className="text-xs text-[#8E9299]">
                  Endpoint: <code className="font-mono text-[#E1E1E3]">POST /api/materials</code>
                </p>
                <button
                  type="submit"
                  disabled={isRunning || !query.trim()}
                  className={cn(
                    'px-5 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0',
                    isRunning || !query.trim()
                      ? 'bg-[#1F1F23] text-[#52525B] cursor-not-allowed'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  )}
                >
                  <Send className="w-3.5 h-3.5" />
                  {isRunning ? 'Analyzing...' : 'Run Analysis'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleQuerySupplyChain} className="bg-[#0D0D0F] border border-[#1F1F23] rounded-xl p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Material</label>
                  <input
                    type="text"
                    required
                    value={scMaterial}
                    onChange={(e) => setScMaterial(e.target.value)}
                    placeholder="e.g., Electronic-Grade Polysilicon"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3.5 py-2.5 text-sm text-[#E1E1E3] placeholder-[#52525B] focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Region / Corridor</label>
                  <input
                    type="text"
                    value={scRegion}
                    onChange={(e) => setScRegion(e.target.value)}
                    placeholder="e.g., Andean Corridor / Global"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3.5 py-2.5 text-sm text-[#E1E1E3] placeholder-[#52525B] focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-[#8E9299] block mb-1.5">
                  Optional Technical Focus
                </label>
                <textarea
                  rows={3}
                  value={scQuery}
                  onChange={(e) => setScQuery(e.target.value)}
                  placeholder="Specify process stages, recovery equations, or external oracle/lab inputs to audit..."
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-4 py-2.5 text-sm text-[#E1E1E3] placeholder-[#52525B] focus:border-blue-500 outline-none resize-y"
                />
              </div>

              <div className="flex items-center justify-between gap-4 pt-1">
                <p className="text-xs text-[#8E9299]">
                  Endpoint: <code className="font-mono text-[#E1E1E3]">POST /api/supply-chain</code>
                </p>
                <button
                  type="submit"
                  disabled={isRunning || !scMaterial.trim()}
                  className={cn(
                    'px-5 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0',
                    isRunning || !scMaterial.trim()
                      ? 'bg-[#1F1F23] text-[#52525B] cursor-not-allowed'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  )}
                >
                  <Send className="w-3.5 h-3.5" />
                  {isRunning ? 'Querying...' : 'Query Supply Chain'}
                </button>
              </div>
            </form>
          )}

          {error && (
            <div className="p-4 bg-red-500/5 border border-red-500/25 rounded-xl flex items-center gap-3 text-red-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Output panel: Equations mode */}
          {mode === 'equations' && activeRecord && (
            <div className="bg-[#0D0D0F] border border-[#1F1F23] rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1F1F23] pb-4">
                <div className="space-y-1">
                  <div className="text-xs text-[#8E9299] flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[#E1E1E3]">{activeRecord.modelLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{activeRecord.provider}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-400">Unverified AI Draft</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {new Date(activeRecord.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#E1E1E3]">{activeRecord.query}</p>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-lg border border-[#1F1F23] bg-[#16161A] hover:bg-[#1F1F23] text-xs text-[#E1E1E3] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="prose prose-invert max-w-none text-sm text-[#C4C4CC] leading-relaxed">
                <Markdown>{activeRecord.responseText}</Markdown>
              </div>
            </div>
          )}

          {/* Output panel: Supply Chain API mode */}
          {mode === 'supply_chain' && activeScRecord && (
            <div className="bg-[#0D0D0F] border border-[#1F1F23] rounded-xl p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1F1F23] pb-4">
                <div className="space-y-1">
                  <div className="text-xs text-[#8E9299] flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[#E1E1E3]">{activeScRecord.modelLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{activeScRecord.provider}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-400">Unverified AI Draft</span>
                  </div>
                  <h3 className="text-lg font-bold text-[#E1E1E3]">
                    {activeScRecord.data.material} — {activeScRecord.data.region}
                  </h3>
                  <p className="text-xs text-[#8E9299] leading-relaxed">{activeScRecord.data.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-lg border border-[#1F1F23] bg-[#16161A] hover:bg-[#1F1F23] text-xs text-[#E1E1E3] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied JSON' : 'Copy JSON'}
                </button>
              </div>

              {activeScRecord.data.equations.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-[#E1E1E3]">Governing Equations</h4>
                  <div className="overflow-x-auto border border-[#1F1F23] rounded-lg">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#16161A] border-b border-[#1F1F23] text-[#8E9299]">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Name</th>
                          <th className="py-2.5 px-3 font-medium">Formula</th>
                          <th className="py-2.5 px-3 font-medium">Units</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1F1F23]">
                        {activeScRecord.data.equations.map((eq, i) => (
                          <tr key={i}>
                            <td className="py-2.5 px-3 text-[#E1E1E3] font-medium align-top">{eq.name}</td>
                            <td className="py-2.5 px-3 font-mono text-blue-400 align-top">
                              <div>{eq.formula}</div>
                              {eq.notes && <div className="font-sans text-[#8E9299] mt-0.5">{eq.notes}</div>}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[#8E9299] whitespace-nowrap align-top">{eq.units}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeScRecord.data.supplyChainStages.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-[#E1E1E3]">Industrial Supply Chain Stages</h4>
                  <div className="overflow-x-auto border border-[#1F1F23] rounded-lg">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#16161A] border-b border-[#1F1F23] text-[#8E9299]">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Stage</th>
                          <th className="py-2.5 px-3 font-medium">Inputs / Outputs</th>
                          <th className="py-2.5 px-3 font-medium">Verification</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1F1F23]">
                        {activeScRecord.data.supplyChainStages.map((st, i) => (
                          <tr key={i}>
                            <td className="py-2.5 px-3 text-[#E1E1E3] font-medium align-top">{st.stage}</td>
                            <td className="py-2.5 px-3 text-[#8E9299] align-top">
                              <div>In: {st.inputs}</div>
                              <div>Out: {st.outputs}</div>
                            </td>
                            <td className="py-2.5 px-3 text-[#C4C4CC] align-top">{st.verificationMethod}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#1F1F23]">
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-[#E1E1E3]">Required Oracle / Lab Inputs</h4>
                  <ul className="text-xs text-[#8E9299] space-y-1 list-disc pl-4">
                    {activeScRecord.data.requiredOracleInputs.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-[#E1E1E3]">Risks & Data Gaps</h4>
                  <ul className="text-xs text-[#8E9299] space-y-1 list-disc pl-4">
                    {activeScRecord.data.risksAndGaps.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Isolated log list */}
        <aside className="bg-[#0D0D0F] border border-[#1F1F23] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#1F1F23] pb-3">
            <h3 className="text-sm font-semibold text-[#E1E1E3]">
              {mode === 'equations' ? 'Materials Log' : 'Supply Chain Log'}
            </h3>
            <span className="text-xs font-mono tabular-nums text-[#8E9299]">{activeCount}</span>
          </div>

          {activeCount === 0 ? (
            <div className="py-10 text-center space-y-2">
              <FlaskConical className="w-6 h-6 mx-auto text-[#52525B]" />
              <p className="text-xs text-[#8E9299]">
                Records stay isolated per domain and stamped with their exact provider and model.
              </p>
            </div>
          ) : mode === 'equations' ? (
            <div className="divide-y divide-[#1F1F23] max-h-[520px] overflow-y-auto pr-1">
              {records.map((rec) => (
                <div
                  key={rec.id}
                  className={cn(
                    'py-3 space-y-1.5 cursor-pointer transition-colors',
                    activeRecord?.id === rec.id ? 'opacity-100' : 'opacity-80 hover:opacity-100'
                  )}
                  onClick={() => setActiveRecord(rec)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-medium text-[#E1E1E3] line-clamp-2">{rec.query}</p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRecords((prev) => prev.filter((item) => item.id !== rec.id));
                        if (activeRecord?.id === rec.id) setActiveRecord(null);
                      }}
                      aria-label="Delete saved analysis"
                      className="p-1 text-[#52525B] hover:text-red-400 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-[11px] text-[#8E9299] flex items-center gap-1.5 flex-wrap font-mono">
                    <span className={rec.provider === 'openai' ? 'text-amber-400' : 'text-blue-400'}>
                      {rec.modelLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{new Date(rec.timestamp).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-[#1F1F23] max-h-[520px] overflow-y-auto pr-1">
              {scRecords.map((rec) => (
                <div
                  key={rec.id}
                  className={cn(
                    'py-3 space-y-1.5 cursor-pointer transition-colors',
                    activeScRecord?.id === rec.id ? 'opacity-100' : 'opacity-80 hover:opacity-100'
                  )}
                  onClick={() => setActiveScRecord(rec)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#E1E1E3] truncate">{rec.data.material}</p>
                      <p className="text-[11px] text-[#8E9299] truncate">{rec.data.region}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setScRecords((prev) => prev.filter((item) => item.id !== rec.id));
                        if (activeScRecord?.id === rec.id) setActiveScRecord(null);
                      }}
                      aria-label="Delete saved supply chain record"
                      className="p-1 text-[#52525B] hover:text-red-400 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-[11px] text-[#8E9299] flex items-center gap-1.5 flex-wrap font-mono">
                    <span className={rec.provider === 'openai' ? 'text-amber-400' : 'text-blue-400'}>
                      {rec.modelLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{new Date(rec.timestamp).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
      )}
    </div>
  );
}
