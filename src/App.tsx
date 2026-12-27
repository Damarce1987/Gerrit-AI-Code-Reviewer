import React, { useState, useEffect } from 'react';
import { 
  Search, 
  Code2, 
  MessageSquare, 
  Settings, 
  History, 
  Send, 
  AlertCircle, 
  CheckCircle2, 
  ChevronRight,
  Terminal,
  ExternalLink,
  Cpu,
  FileCode,
  Sparkles,
  BookOpen,
  HardDrive,
  FlaskConical
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { cn } from './lib/utils';
import { HardwareAuditTab } from './components/HardwareAuditTab';
import { MaterialsLabTab } from './components/MaterialsLabTab';

// Types
interface ReviewComment {
  file: string;
  line: number;
  comment: string;
  severity: 'info' | 'warning' | 'error';
}

interface ReviewResult {
  summary: string;
  comments: ReviewComment[];
  score: number; // -2 to +2
}

type Provider = 'gemini' | 'openai';
type ReasoningEffort = 'low' | 'medium' | 'high';

interface ModelOption {
  id: string;
  label: string;
  provider: Provider;
  providerLabel: string;
  badge: string;
  badgeClass: string;
  description: string;
}

const MODELS: ModelOption[] = [
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    provider: 'gemini',
    providerLabel: 'Gemini',
    badge: 'Fast / Default',
    badgeClass: 'bg-green-500/10 text-green-400 border-green-500/20',
    description: 'Optimized, fast model suitable for standard review feedback and summaries.',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    provider: 'gemini',
    providerLabel: 'Gemini',
    badge: 'Pro Reasoning',
    badgeClass: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
    description: 'Advanced coding model with strong comprehension and logic validation.',
  },
  {
    id: 'gpt-6-luna',
    label: 'GPT-6 Luna',
    provider: 'openai',
    providerLabel: 'OpenAI',
    badge: 'Ultra Fast',
    badgeClass: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
    description: 'High-speed, cost-efficient GPT-6 tier for quick diffs and routine checks.',
  },
  {
    id: 'gpt-6.2-sol',
    label: 'GPT-6.2 Sol',
    provider: 'openai',
    providerLabel: 'OpenAI',
    badge: 'Coding Balance',
    badgeClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    description: 'Balanced GPT-6 workhorse tailored for agentic coding and deep code review.',
  },
  {
    id: 'gpt-6.3-astra',
    label: 'GPT-6.3 Astra',
    provider: 'openai',
    providerLabel: 'OpenAI',
    badge: 'Flagship',
    badgeClass: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
    description: 'OpenAI flagship model for deep reasoning, oracle logic audits, and complex reviews.',
  },
];

interface HistoryItem {
  id: string;
  timestamp: number;
  diffText: string;
  result: ReviewResult;
  changeId?: string;
  provider?: Provider;
  modelId?: string;
  modelLabel?: string;
}

interface ProviderStatus {
  geminiConfigured: boolean;
  openaiConfigured: boolean;
  openaiBaseUrlCustom?: boolean;
}

interface IntegrationMatrix {
  providers: Array<{ id: string; label: string; domain: string; configured: boolean }>;
  externalNotConnected: Array<{ id: string; label: string; domain: string }>;
}

const REVIEW_HISTORY_STORAGE_KEY = 'lumina_code_review_history_v1';

function isValidHistoryItem(value: unknown): value is HistoryItem {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === 'string' &&
    typeof v.timestamp === 'number' &&
    typeof v.diffText === 'string' &&
    Boolean(v.result && typeof v.result === 'object')
  );
}

function loadReviewHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(REVIEW_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(isValidHistoryItem);
    }
  } catch {
    // Ignore corrupted storage
  }
  return [];
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'review' | 'hardware' | 'materials' | 'history' | 'settings' | 'guide'>('review');
  const [gerritUrl, setGerritUrl] = useState('');
  const [changeId, setChangeId] = useState('');
  const [diffText, setDiffText] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [reviewResult, setReviewResult] = useState<ReviewResult | null>(null);
  const [reviewModelLabel, setReviewModelLabel] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>(() => loadReviewHistory());
  const [error, setError] = useState<string | null>(null);
  const [guideError, setGuideError] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>('gemini-2.5-flash');
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('medium');
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationMatrix | null>(null);

  // Interactive Guide States
  const [selectedConcept, setSelectedConcept] = useState<string | null>(null);
  const [explanationMap, setExplanationMap] = useState<Record<string, string>>({});
  const [isExplaining, setIsExplaining] = useState(false);

  const activeModel = MODELS.find((m) => m.id === selectedModel) || MODELS[0];
  const explanationKey = (topic: string) => `${selectedModel}:${topic}`;

  useEffect(() => {
    try {
      localStorage.setItem(REVIEW_HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // Ignore storage quota issues
    }
  }, [history]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/providers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setProviderStatus({
            geminiConfigured: Boolean(data.geminiConfigured),
            openaiConfigured: Boolean(data.openaiConfigured),
            openaiBaseUrlCustom: Boolean(data.openaiBaseUrlCustom),
          });
        }
      })
      .catch(() => {
        // Keep null if unavailable
      });

    fetch('/api/integrations')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.providers) && Array.isArray(data.externalNotConnected)) {
          setIntegrations(data);
        }
      })
      .catch(() => {
        // Keep null if unavailable
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleExplainConcept = async (topic: string) => {
    const key = explanationKey(topic);
    if (explanationMap[key]) {
      setSelectedConcept(topic);
      setGuideError(null);
      return;
    }
    setIsExplaining(true);
    setSelectedConcept(topic);
    setGuideError(null);
    try {
      const response = await fetch('/api/explain', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          topic,
          model: selectedModel,
          reasoningEffort,
        }),
      });

      let data: any = {};
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        const textResponse = await response.text();
        if (!response.ok) {
          throw new Error(`Server returned HTTP ${response.status}: ${textResponse.substring(0, 150)}`);
        }
      }

      if (!response.ok) {
        throw new Error(data.error || 'Failed to get explanation.');
      }

      setExplanationMap(prev => ({
        ...prev,
        [key]: data.text || 'No explanation generated.'
      }));
    } catch (err: any) {
      console.error(err);
      setGuideError(err.message || 'An error occurred while fetching explanation.');
    } finally {
      setIsExplaining(false);
    }
  };

  const handleFetchFromGerrit = () => {
    if (!gerritUrl.trim() || !changeId.trim()) {
      setError('Enter both a Gerrit host and Change ID to fetch a patch set.');
      return;
    }
    setError(
      'Direct Gerrit REST fetching is not connected in this server yet. Paste the git diff into the editor above, or configure an authenticated Gerrit proxy route in server.ts.'
    );
  };

  const handleAnalyze = async () => {
    if (!diffText.trim()) {
      setError('Please provide a diff to analyze.');
      return;
    }

    setIsAnalyzing(true);
    setError(null);
    setReviewResult(null);
    setReviewModelLabel(null);

    try {
      const response = await fetch('/api/review', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          diffText,
          model: selectedModel,
          reasoningEffort,
        }),
      });

      let data: any = {};
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        const textResponse = await response.text();
        if (!response.ok) {
          throw new Error(`Server returned HTTP ${response.status}: ${textResponse.substring(0, 150) || 'Unknown non-JSON response'}`);
        }
      }

      if (!response.ok) {
        const errMessage = data.error || 'An error occurred during code analysis.';
        if (data.code === 'MISSING_OPENAI_KEY') {
          throw new Error('OPENAI_API_KEY is not configured in Secrets. Add it to use OpenAI GPT-6 models, or switch back to Gemini in Settings.');
        }
        if (response.status === 403 || data.status === 403 || data.code === 403 || errMessage.toLowerCase().includes('permission')) {
          throw new Error(`PERMISSION_DENIED: The ${activeModel.providerLabel} API key does not have permission for ${activeModel.label} or is invalid. Try switching models in Settings or checking your Secrets.`);
        }
        if (response.status === 503 || data.status === 503 || data.code === 503 || errMessage.toLowerCase().includes('demand') || errMessage.toLowerCase().includes('unavailable')) {
          throw new Error('SERVICE_UNAVAILABLE: The selected model is currently experiencing high demand or is temporarily unavailable. Please try again in a few moments, or select a different model in Settings.');
        }
        throw new Error(errMessage);
      }

      if (data.domain && data.domain !== 'code_review') {
        throw new Error('Blocked unexpected cross-domain response from server.');
      }

      if (!data.review && !data.text) {
        throw new Error('Server returned an empty review payload. Please retry.');
      }
      const result = (data.review || JSON.parse(data.text)) as ReviewResult;
      const returnedProvider: Provider = data.provider === 'openai' ? 'openai' : 'gemini';
      const returnedModelId = typeof data.model === 'string' && data.model ? data.model : activeModel.id;
      const returnedModelLabel = MODELS.find((m) => m.id === returnedModelId)?.label || returnedModelId;

      setReviewResult(result);
      setReviewModelLabel(`${returnedModelLabel} (${returnedProvider})`);

      // Save to history
      const newHistoryItem: HistoryItem = {
        id: Math.random().toString(36).substring(2, 11),
        timestamp: Date.now(),
        diffText: diffText,
        result: result,
        changeId: changeId || undefined,
        provider: returnedProvider,
        modelId: returnedModelId,
        modelLabel: returnedModelLabel,
      };
      setHistory(prev => [newHistoryItem, ...prev]);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to analyze code. Please check your API key or diff format.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0A0B] text-[#E1E1E3] font-sans selection:bg-[#3B82F6]/30">
      {/* Sidebar */}
      <aside className="fixed left-0 top-0 h-full w-64 border-r border-[#1F1F23] bg-[#0D0D0F] z-50 hidden md:flex flex-col">
        <div className="p-6 flex items-center gap-3 border-b border-[#1F1F23]">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
            <Cpu className="w-5 h-5 text-white" />
          </div>
          <h1 className="font-bold tracking-tight text-lg">GerritAI</h1>
        </div>

        <nav className="flex-1 p-4 space-y-2">
          <NavItem 
            icon={<Search className="w-4 h-4" />} 
            label="New Review" 
            active={activeTab === 'review'} 
            onClick={() => setActiveTab('review')} 
          />
          <NavItem 
            icon={<BookOpen className="w-4 h-4" />} 
            label="Gerrit Guide" 
            active={activeTab === 'guide'} 
            onClick={() => setActiveTab('guide')} 
          />
          <NavItem 
            icon={<HardDrive className="w-4 h-4" />} 
            label="Hardware Audit" 
            active={activeTab === 'hardware'} 
            onClick={() => setActiveTab('hardware')} 
          />
          <NavItem 
            icon={<FlaskConical className="w-4 h-4" />} 
            label="Materials Lab" 
            active={activeTab === 'materials'} 
            onClick={() => setActiveTab('materials')} 
          />
          <NavItem 
            icon={<History className="w-4 h-4" />} 
            label="History" 
            active={activeTab === 'history'} 
            onClick={() => setActiveTab('history')} 
          />
          <NavItem 
            icon={<Settings className="w-4 h-4" />} 
            label="Settings" 
            active={activeTab === 'settings'} 
            onClick={() => setActiveTab('settings')} 
          />
        </nav>

        <div className="p-4 border-t border-[#1F1F23]">
          <div className="bg-[#16161A] rounded-xl p-4 border border-[#1F1F23] space-y-2">
            <p className="text-xs text-[#8E9299] uppercase tracking-wider font-semibold">Model Active</p>
            <div className="flex items-center gap-2 text-green-400 font-mono text-xs">
              <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse shrink-0" />
              <span className="truncate">{activeModel.label}</span>
            </div>
            <p className="text-[11px] text-[#8E9299]">
              Provider: <span className="text-[#E1E1E3] font-medium">{activeModel.providerLabel}</span>
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="md:ml-64 min-h-screen flex flex-col">
        {/* Header */}
        <header className="h-16 border-b border-[#1F1F23] bg-[#0D0D0F]/80 backdrop-blur-md sticky top-0 z-40 px-8 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#8E9299] text-sm">
            <span>Dashboard</span>
            <ChevronRight className="w-4 h-4" />
            <span className="text-[#E1E1E3] font-medium">
              {activeTab === 'hardware'
                ? 'Hardware Audit'
                : activeTab === 'materials'
                ? 'Materials Lab'
                : activeTab === 'guide'
                ? 'Gerrit Guide'
                : activeTab === 'review'
                ? 'New Review'
                : activeTab === 'history'
                ? 'History'
                : 'Settings'}
            </span>
          </div>
          <div className="flex items-center gap-4">
            <button className="p-2 hover:bg-[#1F1F23] rounded-lg transition-colors">
              <MessageSquare className="w-5 h-5" />
            </button>
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-blue-600 to-purple-600" />
          </div>
        </header>

        {/* Mobile tab navigation */}
        <nav className="md:hidden flex items-center gap-1 px-4 py-2 border-b border-[#1F1F23] bg-[#0D0D0F] overflow-x-auto">
          {([
            ['review', 'Review'],
            ['guide', 'Guide'],
            ['hardware', 'Hardware'],
            ['materials', 'Materials'],
            ['history', 'History'],
            ['settings', 'Settings'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors',
                activeTab === id ? 'bg-blue-600/15 text-blue-400' : 'text-[#8E9299] hover:text-white'
              )}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex-1 p-8 max-w-6xl mx-auto w-full">
          <AnimatePresence mode="wait">
            {activeTab === 'review' && (
              <motion.div 
                key="review"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-8"
              >
                <section className="space-y-4">
                  <div className="flex items-end justify-between">
                    <div>
                      <h2 className="text-2xl font-bold">Code Review Analysis</h2>
                      <p className="text-[#8E9299]">Paste your Gerrit diff or Change ID to begin the AI review process.</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 space-y-4">
                      <div className="bg-[#0D0D0F] border border-[#1F1F23] rounded-2xl overflow-hidden">
                        <div className="px-4 py-2 border-b border-[#1F1F23] bg-[#16161A] flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Terminal className="w-4 h-4 text-blue-400" />
                            <span className="text-xs font-mono text-[#8E9299]">diff_input.patch</span>
                          </div>
                          <button 
                            onClick={() => setDiffText('')}
                            className="text-xs text-[#8E9299] hover:text-white transition-colors"
                          >
                            Clear
                          </button>
                        </div>
                        <textarea 
                          value={diffText}
                          onChange={(e) => setDiffText(e.target.value)}
                          placeholder="Paste your git diff here..."
                          className="w-full h-96 p-6 bg-transparent font-mono text-sm focus:outline-none resize-none placeholder-[#3F3F46]"
                        />
                      </div>
                      
                      <div className="flex gap-4">
                        <button 
                          onClick={handleAnalyze}
                          disabled={isAnalyzing || !diffText}
                          className={cn(
                            "flex-1 py-3 px-6 rounded-xl font-semibold flex items-center justify-center gap-2 transition-all",
                            isAnalyzing || !diffText 
                              ? "bg-[#1F1F23] text-[#3F3F46] cursor-not-allowed" 
                              : "bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/20"
                          )}
                        >
                          {isAnalyzing ? (
                            <>
                              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                              Analyzing with {activeModel.label}...
                            </>
                          ) : (
                            <>
                              <Send className="w-4 h-4" />
                              Run AI Review
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-6">
                      <div className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-6">
                        <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                          <Settings className="w-4 h-4 text-[#8E9299]" />
                          Gerrit Integration
                        </h3>
                        <div className="space-y-4">
                          <div>
                            <label className="text-xs text-[#8E9299] block mb-1.5 uppercase tracking-wider font-bold">Gerrit Host</label>
                            <input 
                              type="text" 
                              value={gerritUrl}
                              onChange={(e) => setGerritUrl(e.target.value)}
                              placeholder="gerrit.example.com"
                              className="w-full bg-[#0D0D0F] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm focus:border-blue-500 outline-none transition-colors"
                            />
                          </div>
                          <div>
                            <label className="text-xs text-[#8E9299] block mb-1.5 uppercase tracking-wider font-bold">Change ID</label>
                            <input 
                              type="text" 
                              value={changeId}
                              onChange={(e) => setChangeId(e.target.value)}
                              placeholder="Iabc123..."
                              className="w-full bg-[#0D0D0F] border border-[#1F1F23] rounded-lg px-3 py-2 text-sm focus:border-blue-500 outline-none transition-colors"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={handleFetchFromGerrit}
                            className="w-full py-2 px-4 bg-[#1F1F23] hover:bg-[#2A2A30] text-[#E1E1E3] rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2"
                          >
                            <ExternalLink className="w-4 h-4" />
                            Fetch from Gerrit
                          </button>
                        </div>
                      </div>

                      <div className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-6">
                        <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-[#8E9299]" />
                          Review Guidelines
                        </h3>
                        <ul className="text-xs text-[#8E9299] space-y-3">
                          <li className="flex gap-2">
                            <div className="w-1 h-1 rounded-full bg-blue-500 mt-1.5 shrink-0" />
                            AI checks for security vulnerabilities and logic errors.
                          </li>
                          <li className="flex gap-2">
                            <div className="w-1 h-1 rounded-full bg-blue-500 mt-1.5 shrink-0" />
                            Style suggestions follow standard PEP8/Google/Airbnb guides.
                          </li>
                          <li className="flex gap-2">
                            <div className="w-1 h-1 rounded-full bg-blue-500 mt-1.5 shrink-0" />
                            Reviews are advisory and should be verified by humans.
                          </li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Results Section */}
                <AnimatePresence>
                  {error && (
                    <motion.div 
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-3 text-red-400"
                    >
                      <AlertCircle className="w-5 h-5" />
                      <p className="text-sm">{error}</p>
                    </motion.div>
                  )}

                  {reviewResult && (
                    <motion.div 
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="space-y-6"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-3">
                        <div className="flex items-center gap-3">
                          <h3 className="text-xl font-bold">Review Summary</h3>
                          {reviewModelLabel && (
                            <span className="text-xs font-mono text-[#8E9299] bg-[#16161A] border border-[#1F1F23] px-2.5 py-1 rounded-md">
                              {reviewModelLabel}
                            </span>
                          )}
                        </div>
                        <div className={cn(
                          "px-4 py-1.5 rounded-full text-sm font-bold flex items-center gap-2",
                          reviewResult.score >= 1 ? "bg-green-500/10 text-green-400 border border-green-500/20" :
                          reviewResult.score <= -1 ? "bg-red-500/10 text-red-400 border border-red-500/20" :
                          "bg-yellow-500/10 text-yellow-400 border border-yellow-500/20"
                        )}>
                          {reviewResult.score >= 1 ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                          Score: {reviewResult.score > 0 ? `+${reviewResult.score}` : reviewResult.score}
                        </div>
                      </div>

                      <div className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-8">
                        <div className="prose prose-invert max-w-none text-[#8E9299]">
                          <Markdown>{reviewResult.summary || ''}</Markdown>
                        </div>
                      </div>

                      <div className="space-y-4">
                        <h4 className="text-sm font-bold uppercase tracking-widest text-[#8E9299]">Detailed Comments</h4>
                        <div className="grid grid-cols-1 gap-4">
                          {(reviewResult.comments || []).map((comment, idx) => (
                            <div key={idx} className="bg-[#0D0D0F] border border-[#1F1F23] rounded-xl p-4 flex gap-4">
                              <div className={cn(
                                "w-10 h-10 rounded-lg flex items-center justify-center shrink-0",
                                comment.severity === 'error' ? "bg-red-500/10 text-red-400" :
                                comment.severity === 'warning' ? "bg-yellow-500/10 text-yellow-400" :
                                "bg-blue-500/10 text-blue-400"
                              )}>
                                <FileCode className="w-5 h-5" />
                              </div>
                              <div className="flex-1 space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="text-sm font-mono text-[#E1E1E3]">{comment.file}:{comment.line}</span>
                                  <span className={cn(
                                    "text-[10px] uppercase font-bold tracking-tighter px-2 py-0.5 rounded",
                                    comment.severity === 'error' ? "bg-red-500/20 text-red-400" :
                                    comment.severity === 'warning' ? "bg-yellow-500/20 text-yellow-400" :
                                    "bg-blue-500/20 text-blue-400"
                                  )}>
                                    {comment.severity}
                                  </span>
                                </div>
                                <p className="text-sm text-[#8E9299] leading-relaxed">{comment.comment}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}

            {activeTab === 'history' && (
              <motion.div 
                key="history"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold">Review History</h2>
                  <button 
                    onClick={() => setHistory([])}
                    className="text-xs text-[#8E9299] hover:text-red-400 transition-colors"
                  >
                    Clear All
                  </button>
                </div>

                {history.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
                    <div className="w-16 h-16 bg-[#16161A] rounded-2xl flex items-center justify-center border border-[#1F1F23]">
                      <History className="w-8 h-8 text-[#3F3F46]" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold">No Review History</h3>
                      <p className="text-[#8E9299]">Your analyzed diffs will appear here for future reference.</p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4">
                    {history.map((item) => (
                      <div 
                        key={item.id}
                        className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-6 hover:border-blue-500/50 transition-all group cursor-pointer"
                        onClick={() => {
                          setDiffText(item.diffText);
                          setReviewResult(item.result);
                          setReviewModelLabel(
                            item.modelLabel
                              ? item.provider
                                ? `${item.modelLabel} (${item.provider})`
                                : item.modelLabel
                              : null
                          );
                          setChangeId(item.changeId || '');
                          setActiveTab('review');
                        }}
                      >
                        <div className="flex items-start justify-between mb-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-[#E1E1E3]">
                                {item.changeId ? `Change ${item.changeId}` : 'Manual Diff Analysis'}
                              </span>
                              {item.modelLabel && (
                                <span className="text-[10px] font-mono text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                                  {item.provider ? `${item.modelLabel} (${item.provider})` : item.modelLabel}
                                </span>
                              )}
                              <span className="text-[10px] text-[#8E9299] bg-[#0D0D0F] px-2 py-0.5 rounded border border-[#1F1F23]">
                                {new Date(item.timestamp).toLocaleString()}
                              </span>
                            </div>
                             <p className="text-xs text-[#8E9299] line-clamp-1 max-w-md">
                              {(item.result.summary || '').replace(/[#*`]/g, '')}
                            </p>
                          </div>
                          <div className={cn(
                            "px-3 py-1 rounded-lg text-xs font-bold",
                            item.result.score >= 1 ? "bg-green-500/10 text-green-400" :
                            item.result.score <= -1 ? "bg-red-500/10 text-red-400" :
                            "bg-yellow-500/10 text-yellow-400"
                          )}>
                            Score: {item.result.score > 0 ? `+${item.result.score}` : item.result.score}
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-4 border-t border-[#1F1F23]">
                          <div className="flex gap-4">
                            <div className="flex items-center gap-1.5 text-xs text-[#8E9299]">
                              <FileCode className="w-3.5 h-3.5" />
                              {(item.result.comments || []).length} Comments
                            </div>
                          </div>
                          <div className="text-xs text-blue-400 font-semibold flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            View Details
                            <ChevronRight className="w-3.5 h-3.5" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === 'guide' && (
              <motion.div 
                key="guide"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-8"
              >
                <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-bold">Gerrit Concepts & Workflows</h2>
                    <p className="text-[#8E9299]">Interactive companion learning guide for Edwin Kempin's official Gerrit presentation.</p>
                  </div>
                  <a 
                    href="https://docs.google.com/presentation/d/1C73UgQdzZDw0gzpaEqIC6SPujZJhqamyqO1XOHjH-uk/edit?usp=drivesdk" 
                    target="_blank" 
                    rel="noreferrer"
                    className="flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 transition-colors font-medium self-start md:self-auto"
                  >
                    Open Original Slides <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                  {/* Presentation Frame and Explanation */}
                  <div className="lg:col-span-2 space-y-6">
                    <div className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-4 space-y-4 shadow-xl">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <BookOpen className="w-4 h-4 text-blue-500" />
                          <span className="text-xs font-bold uppercase tracking-wider text-[#8E9299]">Official Slides Player</span>
                        </div>
                        <span className="text-xs bg-blue-500/10 text-blue-400 px-2.5 py-0.5 rounded font-mono font-bold">PUBLIC WORKSHOP</span>
                      </div>
                      
                      <div className="aspect-video w-full rounded-xl overflow-hidden border border-[#2A2A30] bg-black">
                        <iframe 
                          src="https://docs.google.com/presentation/d/1C73UgQdzZDw0gzpaEqIC6SPujZJhqamyqO1XOHjH-uk/embed?start=false&loop=false&delayms=3000"
                          className="w-full h-full border-0"
                          allowFullScreen={true}
                          referrerPolicy="no-referrer"
                        />
                      </div>
                    </div>

                    {/* Interactive Topics */}
                    <div className="space-y-4">
                      <h3 className="text-lg font-bold flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-purple-400" />
                        Interactive Knowledge Chapters
                      </h3>
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {[
                          {
                            id: "gatekeeper",
                            title: "Gerrit as a Gatekeeper",
                            desc: "Learn why pushing code directly is forbidden and how Gerrit hosts code reviews as temporary stages.",
                            cmd: "git push origin HEAD:refs/for/master"
                          },
                          {
                            id: "refs-for",
                            title: "The magic 'refs/for/' namespace",
                            desc: "Understand how Gerrit intercepts git push actions through virtual namespaces instead of real branch heads.",
                            cmd: "git push origin HEAD:refs/for/master"
                          },
                          {
                            id: "change-id",
                            title: "The Change-Id Commit Hook",
                            desc: "How the commit-msg hook adds a permanent 'Change-Id' hash to identify all patch sets within a single Review.",
                            cmd: "curl -Lo .git/hooks/commit-msg https://gerrit-review.googlesource.com/tools/hooks/commit-msg"
                          },
                          {
                            id: "patch-sets",
                            title: "Patch Sets & Commit Amending",
                            desc: "How to edit changes by amending commits with 'git commit --amend' and re-pushing without creating duplicate changes.",
                            cmd: "git commit --amend --no-edit"
                          },
                          {
                            id: "labels",
                            title: "Gerrit Labels & Scoring Matrix",
                            desc: "Deep-dive into Code-Review scoring (-2 to +2), Verified status (+1/-1), and workflow approvals.",
                            cmd: "# Review workflow status matrix"
                          },
                          {
                            id: "submit-strategies",
                            title: "Submit & Merge Strategies",
                            desc: "Explore fast-forwarding, cherry-picking, rebasing on merge, and conflict resolution rules.",
                            cmd: "git rebase origin/master"
                          }
                        ].map((concept) => (
                          <div 
                            key={concept.id}
                            className={cn(
                              "bg-[#16161A] border rounded-xl p-5 transition-all flex flex-col justify-between h-56",
                              selectedConcept === concept.title ? "border-blue-500/80 shadow-lg shadow-blue-500/5 bg-[#1C1C22]" : "border-[#1F1F23] hover:border-[#2D2D35]"
                            )}
                          >
                            <div>
                              <h4 className="font-bold text-[#E1E1E3] mb-1 flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                                {concept.title}
                              </h4>
                              <p className="text-xs text-[#8E9299] leading-relaxed mb-3">
                                {concept.desc}
                              </p>
                              {concept.cmd && (
                                <div className="bg-[#0A0A0B] border border-[#222226] rounded px-2.5 py-1.5 font-mono text-[10px] text-blue-400 select-all overflow-x-auto whitespace-nowrap mb-3 scrollbar-none">
                                  {concept.cmd}
                                </div>
                              )}
                            </div>

                            <button
                              onClick={() => handleExplainConcept(concept.title)}
                              className="w-full py-2 px-3 rounded-lg bg-blue-600/10 hover:bg-blue-600 text-blue-400 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              Ask {activeModel.providerLabel} Deep-Dive
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: AI Explanations */}
                  <div className="space-y-6">
                    <div className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-6 h-[calc(100vh-14rem)] sticky top-24 flex flex-col">
                      <div className="flex items-center justify-between pb-4 border-b border-[#1F1F23] mb-4">
                        <div className="flex items-center gap-2">
                          <div className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
                          <h3 className="font-bold text-sm uppercase tracking-wider text-[#8E9299]">AI Concept Assistant</h3>
                        </div>
                      </div>

                      <div className="flex-1 overflow-y-auto pr-1 space-y-4 scrollbar-thin">
                        {isExplaining ? (
                          <div className="flex flex-col items-center justify-center h-full text-center space-y-4">
                            <div className="w-10 h-10 border-2 border-purple-500/30 border-t-purple-500 rounded-full animate-spin" />
                            <div className="space-y-1">
                              <p className="text-sm font-medium text-[#E1E1E3]">{activeModel.label} is writing explanation...</p>
                              <p className="text-xs text-[#8E9299]">Gathering concepts from Edwin's slides & Git best practices.</p>
                            </div>
                          </div>
                        ) : guideError ? (
                          <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-start gap-2.5 text-red-400 text-xs">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{guideError}</span>
                          </div>
                        ) : selectedConcept && explanationMap[explanationKey(selectedConcept)] ? (
                          <div className="prose prose-invert max-w-none text-sm text-[#8E9299] space-y-3 leading-relaxed markdown-body">
                            <div className="flex items-center justify-between gap-2 border-b border-[#222226] pb-2 mb-2">
                              <h4 className="text-[#E1E1E3] font-bold text-base">{selectedConcept}</h4>
                              <span className="text-[10px] font-mono text-blue-400 shrink-0">{activeModel.label}</span>
                            </div>
                            <Markdown>{explanationMap[explanationKey(selectedConcept)]}</Markdown>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center h-full text-center p-6 space-y-3">
                            <div className="w-12 h-12 bg-[#0D0D0F] rounded-xl flex items-center justify-center border border-[#1F1F23]">
                              <Sparkles className="w-6 h-6 text-purple-400" />
                            </div>
                            <div>
                              <h4 className="text-sm font-semibold text-[#E1E1E3]">Ready to Explain</h4>
                              <p className="text-xs text-[#8E9299] mt-1">
                                Click any <strong>Ask {activeModel.providerLabel} Deep-Dive</strong> button on a concept card to get detailed Git commands, troubleshooting tips, and best practices.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === 'hardware' && (
              <motion.div
                key="hardware"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <HardwareAuditTab />
              </motion.div>
            )}

            {activeTab === 'materials' && (
              <motion.div
                key="materials"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <MaterialsLabTab
                  selectedModel={activeModel.id}
                  selectedModelLabel={activeModel.label}
                  selectedProvider={activeModel.provider}
                  reasoningEffort={reasoningEffort}
                />
              </motion.div>
            )}

            {activeTab === 'settings' && (
              <motion.div 
                key="settings"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="max-w-2xl space-y-8"
              >
                <section className="space-y-6">
                  <h3 className="text-xl font-bold">Preferences</h3>
                  
                  <div className="space-y-4">
                    <div className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-6 flex items-center justify-between">
                      <div>
                        <h4 className="font-semibold">Auto-fetch Diffs</h4>
                        <p className="text-sm text-[#8E9299]">Automatically fetch diffs when a Change ID is entered.</p>
                      </div>
                      <div className="w-12 h-6 bg-blue-600 rounded-full relative cursor-pointer">
                        <div className="absolute right-1 top-1 w-4 h-4 bg-white rounded-full" />
                      </div>
                    </div>

                    <div className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-6 flex items-center justify-between">
                      <div>
                        <h4 className="font-semibold">Detailed Explanations</h4>
                        <p className="text-sm text-[#8E9299]">AI will provide more context and examples in comments.</p>
                      </div>
                      <div className="w-12 h-6 bg-[#1F1F23] rounded-full relative cursor-pointer">
                        <div className="absolute left-1 top-1 w-4 h-4 bg-[#3F3F46] rounded-full" />
                      </div>
                    </div>
                  </div>
                </section>

                <section className="space-y-4">
                  <h3 className="text-xl font-bold">Model Selection (Multi-Provider)</h3>
                  <div className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-6 space-y-6">
                    <p className="text-sm text-[#8E9299]">
                      Model-agnostic engine: switch between Google Gemini and OpenAI GPT-6 models for code reviews and second-opinion audits.
                    </p>

                    <div className="space-y-3">
                      <h4 className="text-xs uppercase tracking-wider font-bold text-[#8E9299]">Google Gemini</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {MODELS.filter((m) => m.provider === 'gemini').map((model) => (
                          <div
                            key={model.id}
                            onClick={() => setSelectedModel(model.id)}
                            className={cn(
                              "border p-4 rounded-xl cursor-pointer transition-all",
                              selectedModel === model.id
                                ? "border-blue-500 bg-blue-500/5 text-white"
                                : "border-[#1F1F23] bg-[#0D0D0F] hover:bg-[#16161A] text-[#8E9299]"
                            )}
                          >
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <span className="font-bold text-sm">{model.label}</span>
                              <span className={cn("text-[10px] border px-2 py-0.5 rounded uppercase font-bold whitespace-nowrap", model.badgeClass)}>
                                {model.badge}
                              </span>
                            </div>
                            <p className="text-xs">{model.description}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs uppercase tracking-wider font-bold text-[#8E9299]">OpenAI GPT-6 (Responses API)</h4>
                        {providerStatus && !providerStatus.openaiConfigured && (
                          <span className="text-[10px] text-amber-400 font-mono">Requires OPENAI_API_KEY</span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {MODELS.filter((m) => m.provider === 'openai').map((model) => (
                          <div
                            key={model.id}
                            onClick={() => setSelectedModel(model.id)}
                            className={cn(
                              "border p-4 rounded-xl cursor-pointer transition-all",
                              selectedModel === model.id
                                ? "border-blue-500 bg-blue-500/5 text-white"
                                : "border-[#1F1F23] bg-[#0D0D0F] hover:bg-[#16161A] text-[#8E9299]"
                            )}
                          >
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <span className="font-bold text-sm">{model.label}</span>
                            </div>
                            <span className={cn("inline-block text-[10px] border px-2 py-0.5 rounded uppercase font-bold mb-2", model.badgeClass)}>
                              {model.badge}
                            </span>
                            <p className="text-xs">{model.description}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {activeModel.provider === 'openai' && (
                      <div className="pt-4 border-t border-[#1F1F23] space-y-2">
                        <label className="text-xs uppercase tracking-wider font-bold text-[#8E9299] block">
                          GPT-6 Reasoning Effort
                        </label>
                        <div className="flex gap-2">
                          {(['low', 'medium', 'high'] as ReasoningEffort[]).map((level) => (
                            <button
                              key={level}
                              onClick={() => setReasoningEffort(level)}
                              className={cn(
                                "px-4 py-1.5 rounded-lg text-xs font-semibold capitalize border transition-all",
                                reasoningEffort === level
                                  ? "border-blue-500 bg-blue-500/10 text-blue-400"
                                  : "border-[#1F1F23] bg-[#0D0D0F] text-[#8E9299] hover:text-white"
                              )}
                            >
                              {level}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                <section className="space-y-4">
                  <h3 className="text-xl font-bold">API Configuration</h3>
                  <div className="bg-[#16161A] border border-[#1F1F23] rounded-2xl p-6 space-y-4">
                    <p className="text-sm text-[#8E9299]">
                      API keys are managed exclusively on the server via the AI Studio Secrets panel.
                    </p>
                    <div className="space-y-2">
                      <div className={cn(
                        "flex items-center justify-between gap-2 text-xs font-mono border p-3 rounded-lg",
                        providerStatus?.geminiConfigured
                          ? "text-green-400 bg-green-400/5 border-green-400/20"
                          : "text-amber-400 bg-amber-400/5 border-amber-400/20"
                      )}>
                        <span className="flex items-center gap-2">
                          {providerStatus?.geminiConfigured ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                          GEMINI_API_KEY
                        </span>
                        <span>{providerStatus === null ? 'Checking...' : providerStatus.geminiConfigured ? 'Configured' : 'Not Set'}</span>
                      </div>

                      <div className={cn(
                        "flex items-center justify-between gap-2 text-xs font-mono border p-3 rounded-lg",
                        providerStatus?.openaiConfigured
                          ? "text-green-400 bg-green-400/5 border-green-400/20"
                          : "text-[#8E9299] bg-[#0D0D0F] border-[#1F1F23]"
                      )}>
                        <span className="flex items-center gap-2">
                          {providerStatus?.openaiConfigured ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                          OPENAI_API_KEY (Optional — GPT-6)
                        </span>
                        <span>{providerStatus === null ? 'Checking...' : providerStatus.openaiConfigured ? 'Configured' : 'Not Set'}</span>
                      </div>
                      {providerStatus?.openaiBaseUrlCustom && (
                        <p className="text-xs text-[#8E9299] pt-1">
                          Custom OpenAI-compatible gateway URL detected via <code className="font-mono text-[#E1E1E3]">OPENAI_BASE_URL</code>.
                        </p>
                      )}
                    </div>
                  </div>
                </section>

                {integrations && (
                  <section className="space-y-4">
                    <h3 className="text-xl font-bold">Ecosystem Integrations (Isolated Domains)</h3>
                    <div className="bg-[#0D0D0F] border border-[#1F1F23] rounded-xl overflow-hidden divide-y divide-[#1F1F23]">
                      {integrations.providers.map((item) => (
                        <div key={item.id} className="px-5 py-3.5 flex items-center justify-between gap-4 text-xs">
                          <div>
                            <div className="text-[#E1E1E3] font-medium">{item.label}</div>
                            <div className="text-[#8E9299] font-mono">{item.domain}</div>
                          </div>
                          <span className={item.configured ? 'text-emerald-400 font-medium whitespace-nowrap' : 'text-[#8E9299] whitespace-nowrap'}>
                            {item.configured ? 'Secret Configured' : 'Not Configured'}
                          </span>
                        </div>
                      ))}
                      {integrations.externalNotConnected.map((item) => (
                        <div key={item.id} className="px-5 py-3.5 flex items-center justify-between gap-4 text-xs">
                          <div>
                            <div className="text-[#E1E1E3] font-medium">{item.label}</div>
                            <div className="text-[#8E9299] font-mono">{item.domain}</div>
                          </div>
                          <span className="text-amber-400/90 whitespace-nowrap">Not Connected</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}

function NavItem({ icon, label, active, onClick }: { icon: React.ReactNode, label: string, active?: boolean, onClick: () => void }) {
  return (
    <button 
      onClick={onClick}
      className={cn(
        "w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all",
        active 
          ? "bg-blue-600/10 text-blue-400 border border-blue-600/20" 
          : "text-[#8E9299] hover:text-[#E1E1E3] hover:bg-[#16161A]"
      )}
    >
      {icon}
      {label}
    </button>
  );
}
