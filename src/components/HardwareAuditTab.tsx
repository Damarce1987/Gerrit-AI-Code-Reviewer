import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { ZkpAuditPanel } from './ZkpAuditPanel';

export type HardwareCategory = 'tpm' | 'cpu' | 'gpu_npu' | 'riscv' | 'wafer';
export type AuditLayer = 'design' | 'implementation' | 'fabrication' | 'validation';
export type AuditStatus = 'verified' | 'partial' | 'design_spec' | 'unverified';

export interface HardwareSpecifics {
  // TPM
  tpmVersion?: string;
  secureBoot?: 'yes' | 'no' | 'unknown';
  attestation?: 'yes' | 'no' | 'unknown';
  // CPU
  architecture?: string;
  cores?: string;
  virtualization?: string;
  // GPU / NPU
  acceleratorType?: 'gpu' | 'npu' | 'integrated';
  memory?: string;
  computeStack?: string;
  // RISC-V
  executionMode?: 'physical' | 'fpga' | 'simulator' | 'rtl_only';
  isaProfile?: string;
  // Silicon Wafer
  waferLotId?: string;
  processNode?: string;
  packagingStatus?: 'raw_substrate' | 'packaged_die' | 'tested_prototype' | 'unverified';
}

export interface HardwareAsset {
  id: string;
  name: string;
  category: HardwareCategory;
  layer: AuditLayer;
  status: AuditStatus;
  vendor: string;
  identifier: string;
  environment: string;
  firmwareOrVersion: string;
  evidenceRef: string;
  notes: string;
  updatedAt: string;
  specifics: HardwareSpecifics;
}

const STORAGE_KEY = 'lumina_hardware_audit_v1';

const CATEGORY_META: Record<HardwareCategory, { label: string; shortLabel: string; hint: string }> = {
  tpm: {
    label: 'TPM',
    shortLabel: 'TPM',
    hint: 'Version, manufacturer, firmware, Secure Boot state, and attestation availability.',
  },
  cpu: {
    label: 'CPU',
    shortLabel: 'CPU',
    hint: 'Instruction architecture, core count, microcode, and host or WSL visibility.',
  },
  gpu_npu: {
    label: 'GPU / NPU',
    shortLabel: 'GPU / NPU',
    hint: 'Compute hardware, memory, driver stack, and runtime availability.',
  },
  riscv: {
    label: 'RISC-V',
    shortLabel: 'RISC-V',
    hint: 'Distinguish RTL specs or simulators from FPGA and physical silicon.',
  },
  wafer: {
    label: 'Silicon Wafer',
    shortLabel: 'Wafer',
    hint: 'A wafer substrate alone does not prove a packaged or validated functional chip.',
  },
};

const LAYER_META: Record<AuditLayer, { order: number; label: string; description: string }> = {
  design: {
    order: 1,
    label: 'Design',
    description: 'Chip architecture, RTL, RISC-V specs, and schematics.',
  },
  implementation: {
    order: 2,
    label: 'Implementation',
    description: 'Firmware, drivers, builds, and physical components.',
  },
  fabrication: {
    order: 3,
    label: 'Fabrication',
    description: 'Wafer substrate, foundry process, and packaging.',
  },
  validation: {
    order: 4,
    label: 'Validation',
    description: 'Lab tests, measurements, attestation, and reproducible results.',
  },
};

const STATUS_META: Record<AuditStatus, { label: string; textClass: string }> = {
  verified: { label: 'Verified', textClass: 'text-emerald-400' },
  partial: { label: 'Partial / Interface', textClass: 'text-blue-400' },
  design_spec: { label: 'Design / Spec', textClass: 'text-amber-400' },
  unverified: { label: 'Unverified', textClass: 'text-[#8E9299]' },
};

const BASELINE_INVENTORY: HardwareAsset[] = [
  {
    id: 'tpl-tpm-01',
    name: 'Host TPM 2.0 Module',
    category: 'tpm',
    layer: 'validation',
    status: 'unverified',
    vendor: '',
    identifier: '',
    environment: 'Windows / Linux Host',
    firmwareOrVersion: '',
    evidenceRef: '',
    notes: 'Record TPM version, manufacturer, firmware, Secure Boot state, and real attestation output.',
    updatedAt: '2026-12-26',
    specifics: {
      tpmVersion: '2.0 (unconfirmed)',
      secureBoot: 'unknown',
      attestation: 'unknown',
    },
  },
  {
    id: 'tpl-cpu-01',
    name: 'Primary Host CPU',
    category: 'cpu',
    layer: 'implementation',
    status: 'unverified',
    vendor: '',
    identifier: '',
    environment: 'Host / WSL2',
    firmwareOrVersion: '',
    evidenceRef: '',
    notes: 'Capture exact model string, core topology, microcode revision, and host vs WSL visibility.',
    updatedAt: '2026-12-26',
    specifics: {
      architecture: '',
      cores: '',
      virtualization: '',
    },
  },
  {
    id: 'tpl-gpu-01',
    name: 'Compute GPU / NPU',
    category: 'gpu_npu',
    layer: 'implementation',
    status: 'unverified',
    vendor: '',
    identifier: '',
    environment: 'Host / Cloud',
    firmwareOrVersion: '',
    evidenceRef: '',
    notes: 'Verify driver version, VRAM, and compute runtime inside Linux/WSL or cloud instances.',
    updatedAt: '2026-12-26',
    specifics: {
      acceleratorType: 'gpu',
      memory: '',
      computeStack: '',
    },
  },
  {
    id: 'tpl-riscv-01',
    name: 'RISC-V Target',
    category: 'riscv',
    layer: 'design',
    status: 'unverified',
    vendor: '',
    identifier: '',
    environment: 'Spec / Lab',
    firmwareOrVersion: '',
    evidenceRef: '',
    notes: 'Do not classify a simulator or RTL design as physical hardware without lab validation.',
    updatedAt: '2026-12-26',
    specifics: {
      executionMode: 'rtl_only',
      isaProfile: 'RV64GC',
    },
  },
  {
    id: 'tpl-wafer-01',
    name: 'Silicon Wafer Record',
    category: 'wafer',
    layer: 'fabrication',
    status: 'unverified',
    vendor: '',
    identifier: '',
    environment: 'Foundry / Lab',
    firmwareOrVersion: '',
    evidenceRef: '',
    notes: 'A substrate wafer record alone does not confirm packaged die or operational silicon.',
    updatedAt: '2026-12-26',
    specifics: {
      waferLotId: '',
      processNode: '',
      packagingStatus: 'unverified',
    },
  },
];

function createEmptyAsset(category: HardwareCategory = 'tpm'): HardwareAsset {
  const today = new Date().toISOString().slice(0, 10);
  const defaultLayer: AuditLayer =
    category === 'riscv' ? 'design' : category === 'wafer' ? 'fabrication' : category === 'tpm' ? 'validation' : 'implementation';

  return {
    id: `hw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    category,
    layer: defaultLayer,
    status: 'unverified',
    vendor: '',
    identifier: '',
    environment: '',
    firmwareOrVersion: '',
    evidenceRef: '',
    notes: '',
    updatedAt: today,
    specifics: {
      secureBoot: 'unknown',
      attestation: 'unknown',
      acceleratorType: 'gpu',
      executionMode: 'rtl_only',
      packagingStatus: 'unverified',
    },
  };
}

function normalizeAsset(item: HardwareAsset): HardwareAsset {
  return {
    ...item,
    vendor: typeof item.vendor === 'string' ? item.vendor : '',
    identifier: typeof item.identifier === 'string' ? item.identifier : '',
    environment: typeof item.environment === 'string' ? item.environment : '',
    firmwareOrVersion: typeof item.firmwareOrVersion === 'string' ? item.firmwareOrVersion : '',
    evidenceRef: typeof item.evidenceRef === 'string' ? item.evidenceRef : '',
    notes: typeof item.notes === 'string' ? item.notes : '',
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString().slice(0, 10),
    specifics: item.specifics && typeof item.specifics === 'object' ? item.specifics : {},
  };
}

function loadAssetsFromStorage(): HardwareAsset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return BASELINE_INVENTORY;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const valid = parsed.filter(isValidAsset).map(normalizeAsset);
      return valid.length > 0 ? valid : BASELINE_INVENTORY;
    }
  } catch {
    // Fallback to baseline if stored JSON is corrupted
  }
  return BASELINE_INVENTORY;
}

function isValidAsset(value: unknown): value is HardwareAsset {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const validCategories = Object.keys(CATEGORY_META);
  const validLayers = Object.keys(LAYER_META);
  const validStatuses = Object.keys(STATUS_META);
  return (
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.category === 'string' &&
    validCategories.includes(v.category) &&
    typeof v.layer === 'string' &&
    validLayers.includes(v.layer) &&
    typeof v.status === 'string' &&
    validStatuses.includes(v.status)
  );
}

function formatSpecificSummary(asset: HardwareAsset): string {
  const s = asset.specifics || {};
  if (asset.category === 'tpm') {
    const parts = [
      s.tpmVersion ? `v${s.tpmVersion.replace(/^v/i, '')}` : null,
      s.secureBoot && s.secureBoot !== 'unknown' ? `Secure Boot: ${s.secureBoot}` : null,
      s.attestation && s.attestation !== 'unknown' ? `Attestation: ${s.attestation}` : null,
    ].filter(Boolean);
    return parts.join(' · ') || 'Awaiting TPM details';
  }
  if (asset.category === 'cpu') {
    const parts = [s.architecture, s.cores ? `${s.cores} cores` : null, s.virtualization].filter(Boolean);
    return parts.join(' · ') || 'Awaiting CPU details';
  }
  if (asset.category === 'gpu_npu') {
    const parts = [s.acceleratorType?.toUpperCase(), s.memory, s.computeStack].filter(Boolean);
    return parts.join(' · ') || 'Awaiting GPU/NPU details';
  }
  if (asset.category === 'riscv') {
    const modeLabel: Record<NonNullable<HardwareSpecifics['executionMode']>, string> = {
      physical: 'Physical silicon',
      fpga: 'FPGA',
      simulator: 'Simulator',
      rtl_only: 'RTL design only',
    };
    const parts = [s.executionMode ? modeLabel[s.executionMode] : null, s.isaProfile].filter(Boolean);
    return parts.join(' · ') || 'Awaiting RISC-V details';
  }
  if (asset.category === 'wafer') {
    const pkgLabel: Record<NonNullable<HardwareSpecifics['packagingStatus']>, string> = {
      raw_substrate: 'Raw substrate',
      packaged_die: 'Packaged die',
      tested_prototype: 'Tested prototype',
      unverified: 'Packaging unverified',
    };
    const parts = [s.waferLotId ? `Lot ${s.waferLotId}` : null, s.processNode, s.packagingStatus ? pkgLabel[s.packagingStatus] : null].filter(Boolean);
    return parts.join(' · ') || 'Awaiting wafer details';
  }
  return '';
}

export function HardwareAuditTab() {
  const [subView, setSubView] = useState<'inventory' | 'zkp'>('inventory');
  const [assets, setAssets] = useState<HardwareAsset[]>(() => loadAssetsFromStorage());
  const [categoryFilter, setCategoryFilter] = useState<'all' | HardwareCategory>('all');
  const [layerFilter, setLayerFilter] = useState<'all' | AuditLayer>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AuditStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingAsset, setEditingAsset] = useState<HardwareAsset | null>(null);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(assets));
    } catch {
      // Ignore storage quota failures
    }
  }, [assets]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const counts = useMemo(() => {
    const verified = assets.filter((a) => a.status === 'verified').length;
    const unverified = assets.filter((a) => a.status === 'unverified').length;
    const withEvidence = assets.filter((a) => a.evidenceRef.trim().length > 0).length;
    const byLayer: Record<AuditLayer, number> = {
      design: 0,
      implementation: 0,
      fabrication: 0,
      validation: 0,
    };
    for (const a of assets) {
      byLayer[a.layer] += 1;
    }
    return { total: assets.length, verified, unverified, withEvidence, byLayer };
  }, [assets]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((a) => {
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (layerFilter !== 'all' && a.layer !== layerFilter) return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.vendor.toLowerCase().includes(q) ||
        a.identifier.toLowerCase().includes(q) ||
        a.environment.toLowerCase().includes(q) ||
        a.notes.toLowerCase().includes(q) ||
        a.evidenceRef.toLowerCase().includes(q)
      );
    });
  }, [assets, categoryFilter, layerFilter, statusFilter, searchQuery]);

  const openNewModal = () => {
    const initialCat: HardwareCategory = categoryFilter === 'all' ? 'tpm' : categoryFilter;
    setEditingAsset(createEmptyAsset(initialCat));
    setIsNewRecord(true);
  };

  const openEditModal = (asset: HardwareAsset) => {
    setEditingAsset({ ...asset, specifics: { ...asset.specifics } });
    setIsNewRecord(false);
  };

  const handleSaveAsset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAsset) return;
    if (!editingAsset.name.trim()) {
      setFeedback({ type: 'error', message: 'Enter an asset name before saving.' });
      return;
    }

    const updated: HardwareAsset = {
      ...editingAsset,
      name: editingAsset.name.trim(),
      vendor: editingAsset.vendor.trim(),
      identifier: editingAsset.identifier.trim(),
      environment: editingAsset.environment.trim(),
      firmwareOrVersion: editingAsset.firmwareOrVersion.trim(),
      evidenceRef: editingAsset.evidenceRef.trim(),
      notes: editingAsset.notes.trim(),
      updatedAt: new Date().toISOString().slice(0, 10),
    };

    setAssets((prev) => {
      if (isNewRecord) return [updated, ...prev];
      return prev.map((item) => (item.id === updated.id ? updated : item));
    });
    setEditingAsset(null);
    setFeedback({
      type: 'success',
      message: isNewRecord ? `Added "${updated.name}".` : `Updated "${updated.name}".`,
    });
  };

  const handleDeleteAsset = (id: string) => {
    const target = assets.find((a) => a.id === id);
    setAssets((prev) => prev.filter((item) => item.id !== id));
    setEditingAsset(null);
    if (target) {
      setFeedback({ type: 'success', message: `Removed "${target.name}".` });
    }
  };

  const handleExportJson = () => {
    const payload = {
      domain: 'hardware_audit',
      schemaVersion: 1,
      framework: 'LUMINA Hardware & Trust Inventory',
      exportedAt: new Date().toISOString(),
      records: assets,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lumina-hardware-audit-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setFeedback({ type: 'success', message: `Exported ${assets.length} inventory records.` });
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.domain && parsed.domain !== 'hardware_audit') {
        setFeedback({
          type: 'error',
          message: `Blocked cross-domain import: expected "hardware_audit" but received "${String(parsed.domain)}".`,
        });
        return;
      }
      const list: unknown[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.records) ? parsed.records : [];
      const valid = list.filter(isValidAsset).map(normalizeAsset);
      if (valid.length === 0) {
        setFeedback({ type: 'error', message: 'No valid hardware records found in that file.' });
        return;
      }
      setAssets(valid);
      setFeedback({ type: 'success', message: `Imported ${valid.length} inventory records.` });
    } catch {
      setFeedback({ type: 'error', message: 'Could not parse JSON file.' });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleResetFilters = () => {
    setCategoryFilter('all');
    setLayerFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
  };

  const handleRestoreTemplate = () => {
    setAssets(BASELINE_INVENTORY);
    handleResetFilters();
    setFeedback({ type: 'success', message: 'Loaded baseline LUMINA hardware checklist.' });
  };

  const updateSpecific = <K extends keyof HardwareSpecifics>(key: K, value: HardwareSpecifics[K]) => {
    setEditingAsset((prev) => (prev ? { ...prev, specifics: { ...prev.specifics, [key]: value } } : prev));
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight text-[#E1E1E3] text-balance">
            Hardware & Trust Inventory
          </h2>
          <p className="text-sm text-[#8E9299] leading-relaxed">
            Audit TPM, CPU, GPU/NPU, RISC-V, and silicon wafer records across the four LUMINA layers. Saved locally in your browser and exportable as JSON.
          </p>
        </div>
        {subView === 'inventory' && (
          <div className="flex items-center gap-2.5 flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportJson}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg border border-[#1F1F23] bg-[#16161A] hover:bg-[#1F1F23] text-xs font-medium text-[#E1E1E3] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="px-4 py-2 rounded-lg border border-[#1F1F23] bg-[#16161A] hover:bg-[#1F1F23] text-xs font-medium text-[#E1E1E3] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={openNewModal}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Asset
            </button>
          </div>
        )}
      </div>

      {/* Sub-view switcher: Inventory vs ZKP Integrity Panel */}
      <div className="flex items-center gap-1 p-1 bg-[#16161A] border border-[#1F1F23] rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setSubView('inventory')}
          className={cn(
            'px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
            subView === 'inventory' ? 'bg-[#0A0A0B] text-white' : 'text-[#8E9299] hover:text-[#E1E1E3]'
          )}
        >
          Hardware Inventory
        </button>
        <button
          type="button"
          onClick={() => setSubView('zkp')}
          className={cn(
            'px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
            subView === 'zkp' ? 'bg-[#0A0A0B] text-white' : 'text-[#8E9299] hover:text-[#E1E1E3]'
          )}
        >
          ZKP Integrity Panel
        </button>
      </div>

      {subView === 'zkp' ? (
        <ZkpAuditPanel assets={assets} />
      ) : (
      <>
      {/* Transient feedback banner */}
      {feedback && (
        <div
          className={cn(
            'px-4 py-3 rounded-lg border text-xs flex items-center gap-2.5',
            feedback.type === 'success'
              ? 'border-emerald-500/25 bg-emerald-500/5 text-emerald-400'
              : 'border-red-500/25 bg-red-500/5 text-red-400'
          )}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Summary metrics strip — flat hairline dividers, tabular numerals */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#1F1F23] rounded-xl bg-[#0D0D0F] divide-y lg:divide-y-0 lg:divide-x divide-[#1F1F23]">
        <div className="p-5 space-y-1">
          <p className="text-xs text-[#8E9299]">Total records</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#E1E1E3]">{counts.total}</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-[#8E9299]">Verified</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-400">{counts.verified}</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-[#8E9299]">Unverified</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#E1E1E3]">{counts.unverified}</p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-[#8E9299]">With evidence ref</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-blue-400">{counts.withEvidence}</p>
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#16161A] border border-[#1F1F23] rounded-lg overflow-x-auto">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={cn(
              'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
              categoryFilter === 'all' ? 'bg-[#0A0A0B] text-white' : 'text-[#8E9299] hover:text-[#E1E1E3]'
            )}
          >
            All Categories
          </button>
          {(Object.keys(CATEGORY_META) as HardwareCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0',
                categoryFilter === cat ? 'bg-[#0A0A0B] text-white' : 'text-[#8E9299] hover:text-[#E1E1E3]'
              )}
            >
              {CATEGORY_META[cat].shortLabel}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] sm:flex-none">
            <Search className="w-3.5 h-3.5 text-[#8E9299] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search assets or evidence..."
              className="w-full sm:w-56 bg-[#0D0D0F] border border-[#1F1F23] rounded-lg pl-8 pr-3 py-2 text-xs text-[#E1E1E3] placeholder-[#52525B] focus:border-blue-500 outline-none transition-colors"
            />
          </div>

          <select
            value={layerFilter}
            onChange={(e) => setLayerFilter(e.target.value as 'all' | AuditLayer)}
            aria-label="Filter by verification layer"
            className="bg-[#0D0D0F] border border-[#1F1F23] rounded-lg px-3 py-2 text-xs text-[#E1E1E3] focus:border-blue-500 outline-none transition-colors"
          >
            <option value="all">All Layers</option>
            {(Object.keys(LAYER_META) as AuditLayer[]).map((layer) => (
              <option key={layer} value={layer}>
                {LAYER_META[layer].order}. {LAYER_META[layer].label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AuditStatus)}
            aria-label="Filter by audit status"
            className="bg-[#0D0D0F] border border-[#1F1F23] rounded-lg px-3 py-2 text-xs text-[#E1E1E3] focus:border-blue-500 outline-none transition-colors"
          >
            <option value="all">All Statuses</option>
            {(Object.keys(STATUS_META) as AuditStatus[]).map((status) => (
              <option key={status} value={status}>
                {STATUS_META[status].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* High-density audit table */}
      <div className="border border-[#1F1F23] rounded-xl bg-[#0D0D0F] overflow-hidden">
        {filteredAssets.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-xl bg-[#16161A] border border-[#1F1F23] flex items-center justify-center">
              <Cpu className="w-5 h-5 text-[#52525B]" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#E1E1E3]">
                {assets.length === 0 ? 'No hardware records yet' : 'No matching records'}
              </h3>
              <p className="text-xs text-[#8E9299] max-w-md mx-auto">
                {assets.length === 0
                  ? 'Add a TPM, CPU, GPU/NPU, RISC-V, or silicon wafer entry, or load the baseline LUMINA checklist.'
                  : 'Adjust your category, layer, status, or search filter to view records.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3">
              {assets.length === 0 ? (
                <>
                  <button
                    type="button"
                    onClick={handleRestoreTemplate}
                    className="px-4 py-2 rounded-lg border border-[#1F1F23] bg-[#16161A] hover:bg-[#1F1F23] text-xs font-medium text-[#E1E1E3] transition-colors flex items-center gap-2 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Load Baseline Checklist
                  </button>
                  <button
                    type="button"
                    onClick={openNewModal}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                  >
                    Add First Asset
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="px-4 py-2 rounded-lg border border-[#1F1F23] bg-[#16161A] hover:bg-[#1F1F23] text-xs font-medium text-[#E1E1E3] transition-colors whitespace-nowrap"
                >
                  Reset Filters
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1F1F23] bg-[#16161A] text-xs font-medium text-[#8E9299]">
                  <th className="py-3 px-4 font-medium">Asset</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Category</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Layer</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 font-medium whitespace-nowrap">Updated</th>
                  <th className="py-3 px-4 font-medium text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F1F23] text-sm">
                {filteredAssets.map((asset) => {
                  const statusMeta = STATUS_META[asset.status];
                  const layerMeta = LAYER_META[asset.layer];
                  const specLine = formatSpecificSummary(asset);
                  return (
                    <tr
                      key={asset.id}
                      onClick={() => openEditModal(asset)}
                      className="hover:bg-[#16161A]/70 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-4 min-w-[260px]">
                        <div className="font-medium text-[#E1E1E3]">{asset.name}</div>
                        <div className="text-xs text-[#8E9299] mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{asset.vendor || 'Vendor unset'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{asset.environment || 'Environment unset'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#A1A1AA]">{specLine}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#E1E1E3] whitespace-nowrap">
                        {CATEGORY_META[asset.category].label}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#8E9299] whitespace-nowrap">
                        {layerMeta.order}. {layerMeta.label}
                      </td>
                      <td className={cn('py-3.5 px-4 text-xs font-medium whitespace-nowrap', statusMeta.textClass)}>
                        {statusMeta.label}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#8E9299] whitespace-nowrap">
                        {asset.updatedAt}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditModal(asset);
                          }}
                          className="text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors"
                        >
                          Audit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 4-Layer LUMINA verification reference strip */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#E1E1E3]">Four-Layer Hardware Separation</h3>
          <p className="text-xs text-[#8E9299]">
            Click a layer to filter. GitHub signatures, ZKP proofs, TPM attestations, and blockchain records are distinct evidence.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-[#1F1F23] rounded-xl bg-[#0D0D0F] divide-y sm:divide-y-0 sm:divide-x divide-[#1F1F23]">
          {(Object.keys(LAYER_META) as AuditLayer[]).map((layerKey) => {
            const meta = LAYER_META[layerKey];
            const isSelected = layerFilter === layerKey;
            return (
              <button
                key={layerKey}
                type="button"
                onClick={() => setLayerFilter(isSelected ? 'all' : layerKey)}
                className={cn(
                  'p-5 text-left transition-colors space-y-1.5',
                  isSelected ? 'bg-[#16161A]' : 'hover:bg-[#16161A]/60'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#E1E1E3]">
                    {meta.order}. {meta.label}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-[#8E9299]">
                    {counts.byLayer[layerKey]}
                  </span>
                </div>
                <p className="text-xs text-[#8E9299] leading-relaxed">{meta.description}</p>
              </button>
            );
          })}
        </div>
      </div>
      </>
      )}

      {/* Add / Edit modal */}
      {editingAsset && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setEditingAsset(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#0D0D0F] border border-[#1F1F23] rounded-xl p-6 space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#1F1F23] pb-4">
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-[#E1E1E3]">
                  {isNewRecord ? 'Add Hardware Audit Record' : `Audit: ${editingAsset.name}`}
                </h3>
                <p className="text-xs text-[#8E9299]">
                  {CATEGORY_META[editingAsset.category].hint}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAsset(null)}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-[#8E9299] hover:text-white hover:bg-[#1F1F23] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAsset} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Asset Name</label>
                  <input
                    type="text"
                    required
                    value={editingAsset.name}
                    onChange={(e) => setEditingAsset({ ...editingAsset, name: e.target.value })}
                    placeholder="e.g., Workstation dTPM 2.0"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Category</label>
                  <select
                    value={editingAsset.category}
                    onChange={(e) =>
                      setEditingAsset({ ...editingAsset, category: e.target.value as HardwareCategory })
                    }
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                  >
                    {(Object.keys(CATEGORY_META) as HardwareCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_META[cat].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Audit Status</label>
                  <select
                    value={editingAsset.status}
                    onChange={(e) =>
                      setEditingAsset({ ...editingAsset, status: e.target.value as AuditStatus })
                    }
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                  >
                    {(Object.keys(STATUS_META) as AuditStatus[]).map((status) => (
                      <option key={status} value={status}>
                        {STATUS_META[status].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Verification Layer</label>
                  <select
                    value={editingAsset.layer}
                    onChange={(e) =>
                      setEditingAsset({ ...editingAsset, layer: e.target.value as AuditLayer })
                    }
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                  >
                    {(Object.keys(LAYER_META) as AuditLayer[]).map((layer) => (
                      <option key={layer} value={layer}>
                        {LAYER_META[layer].order}. {LAYER_META[layer].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Environment / Host</label>
                  <input
                    type="text"
                    value={editingAsset.environment}
                    onChange={(e) => setEditingAsset({ ...editingAsset, environment: e.target.value })}
                    placeholder="Windows / Ubuntu WSL / Lab"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Vendor / Foundry</label>
                  <input
                    type="text"
                    value={editingAsset.vendor}
                    onChange={(e) => setEditingAsset({ ...editingAsset, vendor: e.target.value })}
                    placeholder="e.g., Infineon, AMD, SiFive"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Model / Identifier</label>
                  <input
                    type="text"
                    value={editingAsset.identifier}
                    onChange={(e) => setEditingAsset({ ...editingAsset, identifier: e.target.value })}
                    placeholder="Serial, SKU, or part number"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">
                    Firmware / Driver / Spec Version
                  </label>
                  <input
                    type="text"
                    value={editingAsset.firmwareOrVersion}
                    onChange={(e) =>
                      setEditingAsset({ ...editingAsset, firmwareOrVersion: e.target.value })
                    }
                    placeholder="e.g., 7.85.4555.0 or CUDA 12.6"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* Category-specific fields */}
              <div className="border-t border-[#1F1F23] pt-5 space-y-4">
                <h4 className="text-xs font-semibold text-[#E1E1E3]">
                  {CATEGORY_META[editingAsset.category].label} Checklist
                </h4>

                {editingAsset.category === 'tpm' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">TPM Version</label>
                      <input
                        type="text"
                        value={editingAsset.specifics.tpmVersion || ''}
                        onChange={(e) => updateSpecific('tpmVersion', e.target.value)}
                        placeholder="2.0"
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Secure Boot</label>
                      <select
                        value={editingAsset.specifics.secureBoot || 'unknown'}
                        onChange={(e) => updateSpecific('secureBoot', e.target.value as 'yes' | 'no' | 'unknown')}
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                      >
                        <option value="unknown">Unknown</option>
                        <option value="yes">Enabled</option>
                        <option value="no">Disabled</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Attestation Available</label>
                      <select
                        value={editingAsset.specifics.attestation || 'unknown'}
                        onChange={(e) => updateSpecific('attestation', e.target.value as 'yes' | 'no' | 'unknown')}
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                      >
                        <option value="unknown">Unknown</option>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                    </div>
                  </div>
                )}

                {editingAsset.category === 'cpu' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Architecture</label>
                      <input
                        type="text"
                        value={editingAsset.specifics.architecture || ''}
                        onChange={(e) => updateSpecific('architecture', e.target.value)}
                        placeholder="x86_64 / ARM64"
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Cores / Threads</label>
                      <input
                        type="text"
                        value={editingAsset.specifics.cores || ''}
                        onChange={(e) => updateSpecific('cores', e.target.value)}
                        placeholder="16 / 32"
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Virtualization / WSL</label>
                      <input
                        type="text"
                        value={editingAsset.specifics.virtualization || ''}
                        onChange={(e) => updateSpecific('virtualization', e.target.value)}
                        placeholder="VT-x / AMD-V"
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                      />
                    </div>
                  </div>
                )}

                {editingAsset.category === 'gpu_npu' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Device Type</label>
                      <select
                        value={editingAsset.specifics.acceleratorType || 'gpu'}
                        onChange={(e) =>
                          updateSpecific('acceleratorType', e.target.value as 'gpu' | 'npu' | 'integrated')
                        }
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                      >
                        <option value="gpu">Dedicated GPU</option>
                        <option value="npu">NPU</option>
                        <option value="integrated">Integrated Graphics</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Memory / VRAM</label>
                      <input
                        type="text"
                        value={editingAsset.specifics.memory || ''}
                        onChange={(e) => updateSpecific('memory', e.target.value)}
                        placeholder="24 GB"
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Compute Stack</label>
                      <input
                        type="text"
                        value={editingAsset.specifics.computeStack || ''}
                        onChange={(e) => updateSpecific('computeStack', e.target.value)}
                        placeholder="CUDA / ROCm / DirectML"
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                      />
                    </div>
                  </div>
                )}

                {editingAsset.category === 'riscv' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Execution Mode</label>
                      <select
                        value={editingAsset.specifics.executionMode || 'rtl_only'}
                        onChange={(e) =>
                          updateSpecific(
                            'executionMode',
                            e.target.value as 'physical' | 'fpga' | 'simulator' | 'rtl_only'
                          )
                        }
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                      >
                        <option value="rtl_only">RTL Design Only</option>
                        <option value="simulator">Simulator (e.g., QEMU / Spike)</option>
                        <option value="fpga">FPGA Prototype</option>
                        <option value="physical">Physical Silicon</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">ISA Profile</label>
                      <input
                        type="text"
                        value={editingAsset.specifics.isaProfile || ''}
                        onChange={(e) => updateSpecific('isaProfile', e.target.value)}
                        placeholder="RV64GC"
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                      />
                    </div>
                  </div>
                )}

                {editingAsset.category === 'wafer' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Wafer / Lot ID</label>
                      <input
                        type="text"
                        value={editingAsset.specifics.waferLotId || ''}
                        onChange={(e) => updateSpecific('waferLotId', e.target.value)}
                        placeholder="LOT-XXXX"
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Process Node</label>
                      <input
                        type="text"
                        value={editingAsset.specifics.processNode || ''}
                        onChange={(e) => updateSpecific('processNode', e.target.value)}
                        placeholder="e.g., 28nm / 65nm"
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-[#8E9299] block mb-1.5">Packaging State</label>
                      <select
                        value={editingAsset.specifics.packagingStatus || 'unverified'}
                        onChange={(e) =>
                          updateSpecific(
                            'packagingStatus',
                            e.target.value as 'raw_substrate' | 'packaged_die' | 'tested_prototype' | 'unverified'
                          )
                        }
                        className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                      >
                        <option value="unverified">Unverified</option>
                        <option value="raw_substrate">Raw Substrate</option>
                        <option value="packaged_die">Packaged Die</option>
                        <option value="tested_prototype">Tested Prototype</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-[#1F1F23] pt-5 space-y-4">
                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">
                    Evidence Reference (repo path, lab report, or attestation output ID)
                  </label>
                  <input
                    type="text"
                    value={editingAsset.evidenceRef}
                    onChange={(e) => setEditingAsset({ ...editingAsset, evidenceRef: e.target.value })}
                    placeholder="e.g., gitlab://lumina/hw-audit/tpm-quote-2026.txt"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Audit Notes</label>
                  <textarea
                    rows={3}
                    value={editingAsset.notes}
                    onChange={(e) => setEditingAsset({ ...editingAsset, notes: e.target.value })}
                    placeholder="Observations, command outputs verified, or open gaps..."
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none resize-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#1F1F23]">
                {!isNewRecord ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteAsset(editingAsset.id)}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                ) : (
                  <div />
                )}
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditingAsset(null)}
                    className="px-4 py-2 rounded-lg border border-[#1F1F23] text-xs font-medium text-[#8E9299] hover:text-white hover:bg-[#16161A] transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors"
                  >
                    Save Record
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
