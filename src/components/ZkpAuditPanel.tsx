import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { cn } from '../lib/utils';

export interface HardwareAssetSummary {
  id: string;
  name: string;
  category: string;
  firmwareOrVersion: string;
}

export interface ZkpCommitmentRecord {
  id: string;
  domain: 'zkp_hardware_commitment';
  algorithm: 'SHA-256-Salted-Commitment-v1';
  assetId: string;
  assetName: string;
  firmwareRef: string;
  salt: string;
  commitmentHash: string;
  createdAt: string;
  lastVerifiedAt?: string;
  lastResult?: 'match' | 'mismatch';
}

interface ZkpAuditPanelProps {
  assets: HardwareAssetSummary[];
}

const ZKP_STORAGE_KEY = 'lumina_zkp_commitments_v1';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateRandomSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function computeSaltedCommitment(
  salt: string,
  assetId: string,
  firmwareRef: string,
  rawKey: string
): Promise<string> {
  const payload = `${salt.trim()}:${assetId.trim()}:${firmwareRef.trim()}:${rawKey}`;
  const encoded = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

function timingSafeEqualHex(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA.length === 0 || normA.length !== normB.length) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

function isValidCommitmentRecord(value: unknown): value is ZkpCommitmentRecord {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    v.domain === 'zkp_hardware_commitment' &&
    v.algorithm === 'SHA-256-Salted-Commitment-v1' &&
    typeof v.assetId === 'string' &&
    typeof v.assetName === 'string' &&
    typeof v.salt === 'string' &&
    typeof v.commitmentHash === 'string' &&
    typeof v.createdAt === 'string'
  );
}

function loadCommitments(): ZkpCommitmentRecord[] {
  try {
    const raw = localStorage.getItem(ZKP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(isValidCommitmentRecord);
    }
  } catch {
    // Ignore malformed data
  }
  return [];
}

function shortenHash(hex: string): string {
  if (hex.length <= 20) return hex;
  return `${hex.slice(0, 10)}…${hex.slice(-8)}`;
}

export function ZkpAuditPanel({ assets }: ZkpAuditPanelProps) {
  const [mode, setMode] = useState<'generate' | 'verify'>('generate');
  const [records, setRecords] = useState<ZkpCommitmentRecord[]>(() => loadCommitments());

  // Generate state (rawKey is volatile React state only — never persisted)
  const [selectedAssetId, setSelectedAssetId] = useState<string>(assets[0]?.id || 'custom');
  const [firmwareRef, setFirmwareRef] = useState<string>(assets[0]?.firmwareOrVersion || '');
  const [salt, setSalt] = useState<string>(() => generateRandomSalt());
  const [rawKey, setRawKey] = useState<string>('');
  const [showRawKey, setShowRawKey] = useState(false);
  const [wipeAfterHash, setWipeAfterHash] = useState(true);
  const [latestGenerated, setLatestGenerated] = useState<ZkpCommitmentRecord | null>(null);

  // Verify state
  const [verifyRecordId, setVerifyRecordId] = useState<string>('');
  const [verifyAssetId, setVerifyAssetId] = useState<string>('');
  const [verifyFirmwareRef, setVerifyFirmwareRef] = useState<string>('');
  const [verifySalt, setVerifySalt] = useState<string>('');
  const [verifyExpectedHash, setVerifyExpectedHash] = useState<string>('');
  const [verifyCandidateKey, setVerifyCandidateKey] = useState<string>('');
  const [showCandidateKey, setShowCandidateKey] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{ status: 'match' | 'mismatch'; computed: string } | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isComputing, setIsComputing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(ZKP_STORAGE_KEY, JSON.stringify(records));
    } catch {
      // Ignore storage quota issues
    }
  }, [records]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 4000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const handleAssetChange = (assetId: string) => {
    setSelectedAssetId(assetId);
    const match = assets.find((a) => a.id === assetId);
    setFirmwareRef(match?.firmwareOrVersion || '');
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawKey) {
      setFeedback({ type: 'error', message: 'Enter a device key or attestation seed to hash locally.' });
      return;
    }
    if (!salt.trim()) {
      setFeedback({ type: 'error', message: 'Salt cannot be empty.' });
      return;
    }

    setIsComputing(true);
    try {
      const targetAsset = assets.find((a) => a.id === selectedAssetId);
      const effectiveAssetId = targetAsset ? targetAsset.id : selectedAssetId || 'custom';
      const effectiveAssetName = targetAsset ? targetAsset.name : 'Custom Hardware Target';

      const commitmentHash = await computeSaltedCommitment(
        salt,
        effectiveAssetId,
        firmwareRef,
        rawKey
      );

      const record: ZkpCommitmentRecord = {
        id: `zkp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        domain: 'zkp_hardware_commitment',
        algorithm: 'SHA-256-Salted-Commitment-v1',
        assetId: effectiveAssetId,
        assetName: effectiveAssetName,
        firmwareRef: firmwareRef.trim(),
        salt: salt.trim(),
        commitmentHash,
        createdAt: new Date().toISOString(),
      };

      setRecords((prev) => [record, ...prev]);
      setLatestGenerated(record);
      if (wipeAfterHash) {
        setRawKey('');
        setShowRawKey(false);
      }
      setFeedback({
        type: 'success',
        message: 'Public commitment saved. Raw device key was not stored or transmitted.',
      });
    } catch {
      setFeedback({ type: 'error', message: 'Web Crypto API failed to compute SHA-256 commitment.' });
    } finally {
      setIsComputing(false);
    }
  };

  const handleLoadRecordForVerify = (rec: ZkpCommitmentRecord) => {
    setMode('verify');
    setVerifyRecordId(rec.id);
    setVerifyAssetId(rec.assetId);
    setVerifyFirmwareRef(rec.firmwareRef);
    setVerifySalt(rec.salt);
    setVerifyExpectedHash(rec.commitmentHash);
    setVerifyCandidateKey('');
    setVerifyResult(null);
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyExpectedHash.trim() || !verifySalt.trim() || !verifyCandidateKey) {
      setFeedback({ type: 'error', message: 'Provide commitment hash, salt, and candidate key.' });
      return;
    }

    setIsComputing(true);
    try {
      const computed = await computeSaltedCommitment(
        verifySalt,
        verifyAssetId,
        verifyFirmwareRef,
        verifyCandidateKey
      );
      const isMatch = timingSafeEqualHex(computed, verifyExpectedHash);
      const status: 'match' | 'mismatch' = isMatch ? 'match' : 'mismatch';
      setVerifyResult({ status, computed });

      if (verifyRecordId) {
        const verifiedAt = new Date().toISOString();
        setRecords((prev) =>
          prev.map((rec) =>
            rec.id === verifyRecordId
              ? { ...rec, lastVerifiedAt: verifiedAt, lastResult: status }
              : rec
          )
        );
      }

      if (wipeAfterHash) {
        setVerifyCandidateKey('');
        setShowCandidateKey(false);
      }
    } catch {
      setFeedback({ type: 'error', message: 'Web Crypto API failed during verification.' });
    } finally {
      setIsComputing(false);
    }
  };

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(null);
    }
  };

  const handleExport = () => {
    const payload = {
      domain: 'zkp_hardware_commitment',
      schemaVersion: 1,
      algorithm: 'SHA-256-Salted-Commitment-v1',
      note: 'Public commitment proofs only. Zero raw device keys included.',
      exportedAt: new Date().toISOString(),
      records,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lumina-zkp-commitments-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.domain && parsed.domain !== 'zkp_hardware_commitment') {
        setFeedback({
          type: 'error',
          message: `Blocked cross-domain import: expected "zkp_hardware_commitment" but received "${String(parsed.domain)}".`,
        });
        return;
      }
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.records) ? parsed.records : [];
      const valid = list.filter(isValidCommitmentRecord);
      if (valid.length === 0) {
        setFeedback({ type: 'error', message: 'No valid commitment records found in file.' });
        return;
      }
      setRecords(valid);
      setFeedback({ type: 'success', message: `Imported ${valid.length} public commitment records.` });
    } catch {
      setFeedback({ type: 'error', message: 'Could not parse JSON file.' });
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Honest cryptographic notice */}
      <div className="border border-[#1F1F23] rounded-xl bg-[#0D0D0F] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#E1E1E3]">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
            Zero-Knowledge Commitment Audit (Client-Side Web Crypto)
          </div>
          <p className="text-xs text-[#8E9299] leading-relaxed">
            Computes salted <span className="font-mono text-[#E1E1E3]">SHA-256</span> integrity commitments entirely in browser memory so raw device keys never leave your device or touch the server. Full zk-SNARK / zk-STARK circuit proofs (Groth16, PLONK, Noir, Circom) require an external prover/verifier circuit and are not emulated here.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <label className="px-3.5 py-2 rounded-lg border border-[#1F1F23] bg-[#16161A] hover:bg-[#1F1F23] text-xs font-medium text-[#E1E1E3] cursor-pointer flex items-center gap-1.5 whitespace-nowrap transition-colors">
            <Upload className="w-3.5 h-3.5" />
            Import
            <input type="file" accept="application/json" onChange={handleImport} className="hidden" />
          </label>
          <button
            type="button"
            disabled={records.length === 0}
            onClick={handleExport}
            className={cn(
              'px-3.5 py-2 rounded-lg border border-[#1F1F23] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors',
              records.length === 0
                ? 'bg-[#0D0D0F] text-[#52525B] cursor-not-allowed'
                : 'bg-[#16161A] hover:bg-[#1F1F23] text-[#E1E1E3]'
            )}
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
        </div>
      </div>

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

      {/* Mode toggle */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#16161A] border border-[#1F1F23] rounded-lg">
          <button
            type="button"
            onClick={() => setMode('generate')}
            className={cn(
              'px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
              mode === 'generate' ? 'bg-[#0A0A0B] text-white' : 'text-[#8E9299] hover:text-[#E1E1E3]'
            )}
          >
            Generate Commitment
          </button>
          <button
            type="button"
            onClick={() => setMode('verify')}
            className={cn(
              'px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap',
              mode === 'verify' ? 'bg-[#0A0A0B] text-white' : 'text-[#8E9299] hover:text-[#E1E1E3]'
            )}
          >
            Verify Integrity Hash
          </button>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#8E9299] cursor-pointer">
          <input
            type="checkbox"
            checked={wipeAfterHash}
            onChange={(e) => setWipeAfterHash(e.target.checked)}
            className="accent-blue-600"
          />
          Clear raw key from memory immediately after hashing
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        {/* Form column */}
        <div className="lg:col-span-3 border border-[#1F1F23] rounded-xl bg-[#0D0D0F] p-6">
          {mode === 'generate' ? (
            <form onSubmit={handleGenerate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Hardware Asset</label>
                  <select
                    value={selectedAssetId}
                    onChange={(e) => handleAssetChange(e.target.value)}
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm text-[#E1E1E3] focus:border-blue-500 outline-none"
                  >
                    {assets.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.name}
                      </option>
                    ))}
                    <option value="custom">Custom Hardware Target</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">
                    Firmware / Spec Reference
                  </label>
                  <input
                    type="text"
                    value={firmwareRef}
                    onChange={(e) => setFirmwareRef(e.target.value)}
                    placeholder="e.g., 7.85.4555.0 or RTL commit"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-[#8E9299]">Cryptographic Salt (public)</label>
                  <button
                    type="button"
                    onClick={() => setSalt(generateRandomSalt())}
                    className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Regenerate
                  </button>
                </div>
                <input
                  type="text"
                  value={salt}
                  onChange={(e) => setSalt(e.target.value)}
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-xs font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#8E9299] block mb-1.5">
                  Raw Device Key / Attestation Seed (stays in volatile memory only)
                </label>
                <div className="relative">
                  <input
                    type={showRawKey ? 'text' : 'password'}
                    autoComplete="off"
                    value={rawKey}
                    onChange={(e) => setRawKey(e.target.value)}
                    placeholder="Enter secret seed locally..."
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg pl-3 pr-10 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRawKey((v) => !v)}
                    aria-label={showRawKey ? 'Hide raw key' : 'Show raw key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8E9299] hover:text-white"
                  >
                    {showRawKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isComputing || !rawKey}
                className={cn(
                  'w-full py-2.5 px-4 rounded-lg text-xs font-semibold transition-colors',
                  isComputing || !rawKey
                    ? 'bg-[#1F1F23] text-[#52525B] cursor-not-allowed'
                    : 'bg-blue-600 hover:bg-blue-500 text-white'
                )}
              >
                {isComputing ? 'Computing SHA-256 Commitment...' : 'Compute Public Commitment'}
              </button>

              {latestGenerated && (
                <div className="border-t border-[#1F1F23] pt-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-emerald-400">Public Commitment Generated</span>
                    <button
                      type="button"
                      onClick={() => handleCopy('latest', JSON.stringify(latestGenerated, null, 2))}
                      className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedId === 'latest' ? 'Copied' : 'Copy Proof JSON'}
                    </button>
                  </div>
                  <div className="text-xs font-mono text-[#E1E1E3] break-all bg-[#16161A] border border-[#1F1F23] rounded-lg p-3">
                    {latestGenerated.commitmentHash}
                  </div>
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleVerify} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Asset ID</label>
                  <input
                    type="text"
                    value={verifyAssetId}
                    onChange={(e) => {
                      setVerifyAssetId(e.target.value);
                      setVerifyRecordId('');
                    }}
                    placeholder="tpl-tpm-01"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-xs font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Firmware / Spec Ref</label>
                  <input
                    type="text"
                    value={verifyFirmwareRef}
                    onChange={(e) => setVerifyFirmwareRef(e.target.value)}
                    placeholder="Optional firmware ref"
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-xs font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-[#8E9299] block mb-1.5">Public Salt</label>
                <input
                  type="text"
                  required
                  value={verifySalt}
                  onChange={(e) => setVerifySalt(e.target.value)}
                  placeholder="32-char hex salt"
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-xs font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#8E9299] block mb-1.5">
                  Expected Commitment Hash (SHA-256)
                </label>
                <input
                  type="text"
                  required
                  value={verifyExpectedHash}
                  onChange={(e) => setVerifyExpectedHash(e.target.value)}
                  placeholder="64-char hex digest"
                  className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg px-3 py-2 text-xs font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#8E9299] block mb-1.5">
                  Candidate Raw Device Key (verified locally, never stored)
                </label>
                <div className="relative">
                  <input
                    type={showCandidateKey ? 'text' : 'password'}
                    autoComplete="off"
                    required
                    value={verifyCandidateKey}
                    onChange={(e) => setVerifyCandidateKey(e.target.value)}
                    placeholder="Enter key to test against commitment..."
                    className="w-full bg-[#16161A] border border-[#1F1F23] rounded-lg pl-3 pr-10 py-2 text-sm font-mono text-[#E1E1E3] focus:border-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCandidateKey((v) => !v)}
                    aria-label={showCandidateKey ? 'Hide candidate key' : 'Show candidate key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8E9299] hover:text-white"
                  >
                    {showCandidateKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isComputing || !verifyExpectedHash || !verifySalt || !verifyCandidateKey}
                className={cn(
                  'w-full py-2.5 px-4 rounded-lg text-xs font-semibold transition-colors',
                  isComputing || !verifyExpectedHash || !verifySalt || !verifyCandidateKey
                    ? 'bg-[#1F1F23] text-[#52525B] cursor-not-allowed'
                    : 'bg-blue-600 hover:bg-blue-500 text-white'
                )}
              >
                {isComputing ? 'Verifying Digest...' : 'Verify Commitment Match'}
              </button>

              {verifyResult && (
                <div
                  className={cn(
                    'border rounded-lg p-4 space-y-1.5 text-xs',
                    verifyResult.status === 'match'
                      ? 'border-emerald-500/25 bg-emerald-500/5 text-emerald-400'
                      : 'border-red-500/25 bg-red-500/5 text-red-400'
                  )}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {verifyResult.status === 'match' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    {verifyResult.status === 'match'
                      ? 'Integrity Verified — Commitment Hash Matches'
                      : 'Verification Failed — Commitment Hash Mismatch'}
                  </div>
                  <p className="font-mono break-all opacity-90">Computed: {verifyResult.computed}</p>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Saved public commitments list */}
        <div className="lg:col-span-2 border border-[#1F1F23] rounded-xl bg-[#0D0D0F] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#1F1F23] pb-3">
            <h4 className="text-sm font-semibold text-[#E1E1E3]">Public Commitments</h4>
            <span className="text-xs font-mono tabular-nums text-[#8E9299]">{records.length}</span>
          </div>

          {records.length === 0 ? (
            <p className="text-xs text-[#8E9299] py-8 text-center">
              No commitments saved yet. Only public hashes and salts are stored in{' '}
              <span className="font-mono text-[#E1E1E3]">lumina_zkp_commitments_v1</span>.
            </p>
          ) : (
            <div className="divide-y divide-[#1F1F23] max-h-[460px] overflow-y-auto pr-1">
              {records.map((rec) => (
                <div key={rec.id} className="py-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#E1E1E3] truncate">{rec.assetName}</p>
                      <p className="text-[11px] font-mono text-[#8E9299]">
                        {shortenHash(rec.commitmentHash)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRecords((prev) => prev.filter((item) => item.id !== rec.id))}
                      aria-label="Delete commitment record"
                      className="p-1 text-[#52525B] hover:text-red-400 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#8E9299]">
                    <span className="font-mono tabular-nums">
                      {new Date(rec.createdAt).toLocaleDateString()}
                      {rec.lastResult && (
                        <>
                          {' · '}
                          <span className={rec.lastResult === 'match' ? 'text-emerald-400' : 'text-red-400'}>
                            {rec.lastResult === 'match' ? 'Match' : 'Mismatch'}
                          </span>
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handleCopy(rec.id, rec.commitmentHash)}
                        className="text-[#8E9299] hover:text-white transition-colors"
                      >
                        {copiedId === rec.id ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLoadRecordForVerify(rec)}
                        className="text-blue-400 hover:text-blue-300 font-medium transition-colors"
                      >
                        Verify
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
