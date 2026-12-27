import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowUpRight, CheckCircle2, RotateCcw } from 'lucide-react';
import { cn } from '../lib/utils';

export interface TraceabilityStatsInput {
  supplyChainQueriesCount: number;
  documentedStagesCount: number;
  stagesWithVerificationCount: number;
  equationsCount: number;
}

interface TraceabilityCheckpoint {
  id: string;
  label: string;
  evidenceType: string;
  completed: boolean;
  reference: string;
}

interface MaterialsCalculatorsPanelProps {
  stats: TraceabilityStatsInput;
  onSendToNotes: (contextText: string) => void;
}

const TRACEABILITY_STORAGE_KEY = 'lumina_traceability_checks_v1';

const DEFAULT_CHECKPOINTS: TraceabilityCheckpoint[] = [
  { id: 'origin', label: 'Lot Origin & Extraction ID Documented', evidenceType: 'Manifest / Lot ID', completed: false, reference: '' },
  { id: 'custody', label: 'Independent Sampling & Chain-of-Custody', evidenceType: 'Signed Custody Log', completed: false, reference: '' },
  { id: 'assay', label: 'Lab Assay Certificate (XRF / ICP-MS / XRD)', evidenceType: 'Certified Lab Report', completed: false, reference: '' },
  { id: 'moisture', label: 'Moisture & Dry-Mass Reconciliation', evidenceType: 'Weighbridge + Drying Test', completed: false, reference: '' },
  { id: 'transport', label: 'Export / Corridor Transport Manifest', evidenceType: 'Bill of Lading', completed: false, reference: '' },
  { id: 'balance', label: 'Refining Mass-Balance Closure', evidenceType: 'Plant Balance Sheet', completed: false, reference: '' },
];

function loadCheckpoints(): TraceabilityCheckpoint[] {
  try {
    const raw = localStorage.getItem(TRACEABILITY_STORAGE_KEY);
    if (!raw) return DEFAULT_CHECKPOINTS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const valid = parsed.filter(
        (item) =>
          item &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.label === 'string' &&
          typeof item.completed === 'boolean'
      );
      if (valid.length > 0) {
        return valid.map((item) => ({
          id: item.id,
          label: item.label,
          evidenceType: typeof item.evidenceType === 'string' ? item.evidenceType : '',
          completed: item.completed,
          reference: typeof item.reference === 'string' ? item.reference : '',
        }));
      }
    }
  } catch {
    // Ignore corrupted storage
  }
  return DEFAULT_CHECKPOINTS;
}

function fmt(value: number, digits = 2): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

export function MaterialsCalculatorsPanel({ stats, onSendToNotes }: MaterialsCalculatorsPanelProps) {
  // Two-product metallurgical mass balance inputs (illustrative editable values)
  const [feedRate, setFeedRate] = useState('100');
  const [feedGrade, setFeedGrade] = useState('1.8');
  const [concGrade, setConcGrade] = useState('28.0');
  const [tailGrade, setTailGrade] = useState('0.25');

  // Moisture & purity dry-mass inputs
  const [wetMass, setWetMass] = useState('500');
  const [moisturePct, setMoisturePct] = useState('8.5');
  const [assayPurity, setAssayPurity] = useState('99.2');
  const [targetPurity, setTargetPurity] = useState('99.0');

  // Traceability checkpoints (persisted separately)
  const [checkpoints, setCheckpoints] = useState<TraceabilityCheckpoint[]>(() => loadCheckpoints());

  useEffect(() => {
    try {
      localStorage.setItem(TRACEABILITY_STORAGE_KEY, JSON.stringify(checkpoints));
    } catch {
      // Ignore storage quota errors
    }
  }, [checkpoints]);

  const balance = useMemo(() => {
    const F = Number(feedRate);
    const f = Number(feedGrade);
    const c = Number(concGrade);
    const t = Number(tailGrade);

    if (![F, f, c, t].every((n) => Number.isFinite(n))) {
      return { valid: false as const, error: 'Enter valid numeric values for all balance inputs.' };
    }
    if (F <= 0) {
      return { valid: false as const, error: 'Feed rate (F) must be greater than 0.' };
    }
    if (f <= 0 || f > 100 || c <= 0 || c > 100 || t < 0 || t > 100) {
      return { valid: false as const, error: 'Grades must lie within physical bounds (0–100%).' };
    }
    if (!(c > f && f > t)) {
      return {
        valid: false as const,
        error: 'Physical split requires concentrate grade (c) > feed grade (f) > tailings grade (t).',
      };
    }

    const yieldFrac = (f - t) / (c - t);
    const C = F * yieldFrac;
    const T = F - C;
    const recoveryPct = ((C * c) / (F * f)) * 100;
    const enrichment = c / f;
    const metalInConc = C * (c / 100);
    const metalInFeed = F * (f / 100);
    const metalInTail = T * (t / 100);
    const closureDiff = Math.abs(metalInFeed - (metalInConc + metalInTail));

    return {
      valid: true as const,
      yieldPct: yieldFrac * 100,
      C,
      T,
      recoveryPct,
      enrichment,
      metalInConc,
      closureDiff,
    };
  }, [feedRate, feedGrade, concGrade, tailGrade]);

  const dryCalc = useMemo(() => {
    const W = Number(wetMass);
    const m = Number(moisturePct);
    const p = Number(assayPurity);
    const pTarget = Number(targetPurity);

    if (![W, m, p, pTarget].every((n) => Number.isFinite(n))) {
      return { valid: false as const, error: 'Enter valid numeric values for wet mass, moisture, and grades.' };
    }
    if (W < 0 || m < 0 || m >= 100 || p < 0 || p > 100 || pTarget < 0 || pTarget > 100) {
      return { valid: false as const, error: 'Moisture must be 0–99.9% and grades 0–100%.' };
    }

    const dryMassVal = W * (1 - m / 100);
    const containedVal = dryMassVal * (p / 100);
    const deltaPct = p - pTarget;
    const meetsSpec = deltaPct >= 0;

    return {
      valid: true as const,
      dryMass: dryMassVal,
      waterMass: W - dryMassVal,
      contained: containedVal,
      deltaPct,
      meetsSpec,
    };
  }, [wetMass, moisturePct, assayPurity, targetPurity]);

  const traceability = useMemo(() => {
    const completed = checkpoints.filter((c) => c.completed).length;
    const withRef = checkpoints.filter((c) => c.reference.trim().length > 0).length;
    const pct = checkpoints.length > 0 ? Math.round((completed / checkpoints.length) * 100) : 0;
    const stageVerificationPct =
      stats.documentedStagesCount > 0
        ? Math.round((stats.stagesWithVerificationCount / stats.documentedStagesCount) * 100)
        : 0;
    return { completed, total: checkpoints.length, withRef, pct, stageVerificationPct };
  }, [checkpoints, stats.documentedStagesCount, stats.stagesWithVerificationCount]);

  const toggleCheckpoint = (id: string) => {
    setCheckpoints((prev) => prev.map((c) => (c.id === id ? { ...c, completed: !c.completed } : c)));
  };

  const updateCheckpointRef = (id: string, value: string) => {
    setCheckpoints((prev) => prev.map((c) => (c.id === id ? { ...c, reference: value } : c)));
  };

  const handleSendSnapshot = () => {
    const lines = [
      'Deterministic calculator inputs (user-entered, unverified against lab certificates):',
      balance.valid
        ? `- Mass balance: F=${feedRate} t/h, f=${feedGrade}%, c=${concGrade}%, t=${tailGrade}% => C=${fmt(balance.C)} t/h, T=${fmt(balance.T)} t/h, Yield=${fmt(balance.yieldPct)}%, Recovery=${fmt(balance.recoveryPct)}%, Enrichment=${fmt(balance.enrichment)}x`
        : '- Mass balance: invalid inputs',
      dryCalc.valid
        ? `- Moisture & purity: W=${wetMass} t, m=${moisturePct}%, p=${assayPurity}%, target=${targetPurity}% => Dry=${fmt(dryCalc.dryMass)} t, Contained=${fmt(dryCalc.contained)} t, Spec delta=${dryCalc.deltaPct >= 0 ? '+' : ''}${fmt(dryCalc.deltaPct)} pp`
        : '- Moisture & purity: invalid inputs',
      `- Traceability checklist: ${traceability.completed}/${traceability.total} checkpoints (${traceability.pct}%), ${traceability.withRef} with evidence ref.`,
    ];
    onSendToNotes(lines.join('\n'));
  };

  return (
    <div className="space-y-8">
      {/* Real-time Traceability Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#1F1F23] rounded-xl bg-[#0D0D0F] divide-y lg:divide-y-0 lg:divide-x divide-[#1F1F23]">
        <div className="p-5 space-y-1">
          <p className="text-xs text-[#8E9299]">Checkpoints complete</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#E1E1E3]">
            {traceability.completed}/{traceability.total}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-emerald-400">{traceability.pct}%</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-[#8E9299]">Checkpoints with ref</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-blue-400">{traceability.withRef}</p>
          <p className="text-[11px] text-[#8E9299]">Evidence IDs linked</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-[#8E9299]">Supply chain stages</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#E1E1E3]">
            {stats.documentedStagesCount}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#8E9299]">
            {traceability.stageVerificationPct}% specify check
          </p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-[#8E9299]">Saved equations</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#E1E1E3]">
            {stats.equationsCount}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#8E9299]">
            {stats.supplyChainQueriesCount} queries
          </p>
        </div>
      </div>

      {/* Deterministic Equations Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Two-Product Mass Balance */}
        <section className="border border-[#1F1F23] rounded-xl bg-[#0D0D0F] p-6 space-y-5">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-[#E1E1E3]">Two-Product Mass Balance</h3>
            <p className="text-xs text-[#8E9299] font-mono">
              C = F · (f − t) / (c − t) · R = (C · c) / (F · f)
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] text-[#8E9299] block mb-1">Feed F (t/h)</label>
              <input
                type="number"
                step="any"
                value={feedRate}
                onChange={(e) => setFeedRate(e.target.value)}
                className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E1E1E3] focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8E9299] block mb-1">Feed f (%)</label>
              <input
                type="number"
                step="any"
                value={feedGrade}
                onChange={(e) => setFeedGrade(e.target.value)}
                className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E1E1E3] focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8E9299] block mb-1">Conc. c (%)</label>
              <input
                type="number"
                step="any"
                value={concGrade}
                onChange={(e) => setConcGrade(e.target.value)}
                className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E1E1E3] focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] text-[#8E9299] block mb-1">Tailings t (%)</label>
              <input
                type="number"
                step="any"
                value={tailGrade}
                onChange={(e) => setTailGrade(e.target.value)}
                className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E1E1E3] focus:border-blue-500 outline-none"
              />
            </div>
          </div>

          {!balance.valid ? (
            <div className="p-3.5 rounded-lg border border-amber-500/25 bg-amber-500/5 text-amber-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{balance.error}</span>
            </div>
          ) : (
            <div className="divide-y divide-[#1F1F23] border-t border-[#1F1F23] text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#8E9299]">Concentrate mass flow (C)</span>
                <span className="font-mono tabular-nums text-[#E1E1E3] font-medium">{fmt(balance.C)} t/h</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#8E9299]">Tailings mass flow (T = F − C)</span>
                <span className="font-mono tabular-nums text-[#E1E1E3]">{fmt(balance.T)} t/h</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#8E9299]">Mass yield (C / F)</span>
                <span className="font-mono tabular-nums text-[#E1E1E3]">{fmt(balance.yieldPct)}%</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#8E9299]">Metal recovery (R)</span>
                <span className="font-mono tabular-nums text-emerald-400 font-semibold">{fmt(balance.recoveryPct)}%</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#8E9299]">Enrichment ratio (c / f)</span>
                <span className="font-mono tabular-nums text-[#E1E1E3]">{fmt(balance.enrichment)}x</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#8E9299]">Contained metal in concentrate</span>
                <span className="font-mono tabular-nums text-blue-400 font-medium">{fmt(balance.metalInConc, 3)} t/h</span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#8E9299]">Closure residual |F·f − (C·c + T·t)|</span>
                <span className="font-mono tabular-nums text-[#8E9299]">{balance.closureDiff.toExponential(2)} t/h</span>
              </div>
            </div>
          )}
        </section>

        {/* Moisture-Adjusted Dry Mass & Purity */}
        <section className="border border-[#1F1F23] rounded-xl bg-[#0D0D0F] p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-5">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-[#E1E1E3]">Dry Mass & Assay Purity Check</h3>
              <p className="text-xs text-[#8E9299] font-mono">
                D = W · (1 − m / 100) · P = D · (p / 100)
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] text-[#8E9299] block mb-1">Wet mass W (t)</label>
                <input
                  type="number"
                  step="any"
                  value={wetMass}
                  onChange={(e) => setWetMass(e.target.value)}
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E1E1E3] focus:border-blue-500 outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#8E9299] block mb-1">Moisture m (%)</label>
                <input
                  type="number"
                  step="any"
                  value={moisturePct}
                  onChange={(e) => setMoisturePct(e.target.value)}
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E1E1E3] focus:border-blue-500 outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#8E9299] block mb-1">Assay p (%)</label>
                <input
                  type="number"
                  step="any"
                  value={assayPurity}
                  onChange={(e) => setAssayPurity(e.target.value)}
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E1E1E3] focus:border-blue-500 outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#8E9299] block mb-1">Target (%)</label>
                <input
                  type="number"
                  step="any"
                  value={targetPurity}
                  onChange={(e) => setTargetPurity(e.target.value)}
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#E1E1E3] focus:border-blue-500 outline-none"
                />
              </div>
            </div>

            {!dryCalc.valid ? (
              <div className="p-3.5 rounded-lg border border-amber-500/25 bg-amber-500/5 text-amber-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{dryCalc.error}</span>
              </div>
            ) : (
              <div className="divide-y divide-[#1F1F23] border-t border-[#1F1F23] text-xs">
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-[#8E9299]">Moisture mass removed</span>
                  <span className="font-mono tabular-nums text-[#E1E1E3]">{fmt(dryCalc.waterMass)} t</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-[#8E9299]">Dry mass basis (D)</span>
                  <span className="font-mono tabular-nums text-[#E1E1E3] font-medium">{fmt(dryCalc.dryMass)} t</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-[#8E9299]">Contained pure material (P)</span>
                  <span className="font-mono tabular-nums text-blue-400 font-semibold">{fmt(dryCalc.contained)} t</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-[#8E9299]">Variance vs. target spec</span>
                  <span
                    className={cn(
                      'font-mono tabular-nums font-medium',
                      dryCalc.meetsSpec ? 'text-emerald-400' : 'text-red-400'
                    )}
                  >
                    {dryCalc.deltaPct >= 0 ? '+' : ''}
                    {fmt(dryCalc.deltaPct)} pp · {dryCalc.meetsSpec ? 'Meets spec' : 'Below spec'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#1F1F23] flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[11px] text-[#8E9299]">
              Sample defaults are illustrative until replaced with real lab values.
            </span>
            <button
              type="button"
              onClick={handleSendSnapshot}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              Send to AI Notes
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      </div>

      {/* Supply Chain Traceability Checkpoints */}
      <section className="border border-[#1F1F23] rounded-xl bg-[#0D0D0F] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1F1F23] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base font-semibold text-[#E1E1E3]">Supply Chain Traceability Gates</h3>
            <p className="text-xs text-[#8E9299]">
              Stored separately in <span className="font-mono text-[#E1E1E3]">lumina_traceability_checks_v1</span>. Percentage updates directly from completed gates.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCheckpoints(DEFAULT_CHECKPOINTS)}
            className="px-3.5 py-1.5 rounded-lg border border-[#1F1F23] bg-[#16161A] hover:bg-[#1F1F23] text-xs font-medium text-[#E1E1E3] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Gates
          </button>
        </div>

        <div className="divide-y divide-[#1F1F23]">
          {checkpoints.map((cp) => (
            <div
              key={cp.id}
              className="px-6 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
            >
              <button
                type="button"
                onClick={() => toggleCheckpoint(cp.id)}
                className="flex items-start gap-3 text-left flex-1 min-w-0"
              >
                {cp.completed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                ) : (
                  <div className="w-4 h-4 rounded-full border border-[#52525B] mt-0.5 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className={cn('text-sm font-medium', cp.completed ? 'text-[#E1E1E3]' : 'text-[#C4C4CC]')}>
                    {cp.label}
                  </div>
                  <div className="text-xs text-[#8E9299]">
                    {cp.evidenceType}
                    <span aria-hidden="true"> · </span>
                    <span className={cp.completed ? 'text-emerald-400' : 'text-[#8E9299]'}>
                      {cp.completed ? 'Verified' : 'Pending'}
                    </span>
                  </div>
                </div>
              </button>

              <input
                type="text"
                value={cp.reference}
                onChange={(e) => updateCheckpointRef(cp.id, e.target.value)}
                placeholder="Evidence ID or report path..."
                className="w-full md:w-72 bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-1.5 text-xs font-mono text-[#E1E1E3] placeholder-[#52525B] focus:border-blue-500 outline-none shrink-0"
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
