import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Lock, Plus, RotateCcw, ShieldCheck, Target, Trash2 } from 'lucide-react';
import { apiFetch } from '../api';
import { ThreeWorldEngine } from './ThreeWorldEngine';
import { BRANCHING_SCENARIOS, FIXES_OR_CORRECTIONS, FLAWS_OR_ERRORS } from '../../shared/curriculum';
import type { AccessibilityPrefs, AppSection, GrowthRecord, PersonalReflection, SmartGoal } from '../../shared/types';

export const FlawsOrErrorsView: React.FC<{
  prefs: AccessibilityPrefs;
  initialFlawId?: string | null;
  onJumpToFix: (fixId: string) => void;
  onNavigate: (sec: AppSection) => void;
}> = ({ prefs, initialFlawId, onJumpToFix, onNavigate }) => {
  const [selectedId, setSelectedId] = useState(initialFlawId || FLAWS_OR_ERRORS[0].id);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [reflectionText, setReflectionText] = useState('');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialFlawId && FLAWS_OR_ERRORS.some((m) => m.id === initialFlawId)) {
      setSelectedId(initialFlawId);
      setChosenId(null);
      setSavedMsg(null);
    }
  }, [initialFlawId]);

  const mod = FLAWS_OR_ERRORS.find((m) => m.id === selectedId) || FLAWS_OR_ERRORS[0];
  const chosen = mod.choices.find((c) => c.id === chosenId) || null;
  const linkedFixes = FIXES_OR_CORRECTIONS.filter((f) => mod.relatedFixIds.includes(f.id));

  const handleChoose = async (choiceId: string) => {
    const ch = mod.choices.find((c) => c.id === choiceId);
    if (!ch) return;
    setChosenId(choiceId);
    setSavedMsg(null);
    try {
      await apiFetch('/api/personal-dev/decision', {
        method: 'POST',
        body: JSON.stringify({
          scenarioId: `flaw-${mod.id}`,
          stepId: 'module',
          choiceId,
          flawIdentified: mod.id,
          fixExplored: mod.relatedFixIds[0],
          retried: Boolean(chosenId),
          titleForGrowth: ch.isConstructive ? `Practiced alternative to ${mod.title}` : undefined,
        }),
      });
    } catch {
      // non-blocking
    }
  };

  const saveReflection = async () => {
    if (!reflectionText.trim()) return;
    try {
      await apiFetch('/api/personal-dev/reflection', {
        method: 'POST',
        body: JSON.stringify({
          entryType: 'learn_one_do_one',
          flawId: mod.id,
          fixId: mod.relatedFixIds[0],
          before: { whatHappened: mod.situationTitle, thinking: mod.title, feeling: 'Reflecting', availableChoices: mod.choices.map((c) => c.label).join(' | ') },
          during: { decisionMade: chosen?.label || 'Reviewed module', influencedBy: 'Mira guidance', couldDoDifferently: '', fixApplied: linkedFixes[0]?.title || '' },
          after: { outcome: 'Module reflection saved', learned: reflectionText.trim(), tryNextTime: mod.learnOneDoOneChallenge, whereToApply: 'School and home' },
        }),
      });
      setReflectionText('');
      setSavedMsg('Private reflection & Learn One. Do One. entry recorded to your Growth Journey.');
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : 'Unable to save private reflection.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">
          Personal Development · 8 Common Thinking & Behavior Patterns (Never Permanent Labels)
        </p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">FUMBLES AND FLAWS</h1>
      </div>

      {/* 8 Module Selector Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {FLAWS_OR_ERRORS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => {
              setSelectedId(m.id);
              setChosenId(null);
              setSavedMsg(null);
            }}
            className={`text-left p-3 rounded-xl border transition-colors min-h-[56px] ${
              selectedId === m.id
                ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-slate-400'
            }`}
          >
            <div className={`text-xs font-mono ${selectedId === m.id ? 'text-blue-100' : 'text-slate-400'}`}>0{m.number}</div>
            <div className="text-xs sm:text-sm font-semibold mt-0.5 leading-snug">{m.title}</div>
          </button>
        ))}
      </div>

      {/* Active Module Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          <ThreeWorldEngine
            mode="scenario"
            heightClass="h-[340px]"
            graphicsQuality={prefs.graphicsQuality}
            prefer2D={prefs.prefer2DWorlds || prefs.reducedMotion}
            scenarioTheme={mod.sceneTheme}
            scenarioCharacters={mod.characters}
            scenarioPose={chosen?.pose || 'neutral'}
            titleBadge={`0${mod.number}. ${mod.title} · ${mod.situationTitle}`}
          />

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">{mod.situationTitle}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{mod.supportiveIntro}</p>
            <p className="text-sm font-medium text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl">
              {mod.situationContext}
            </p>
            {mod.safeguardingNote && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{mod.safeguardingNote}</span>
              </div>
            )}
            <div className="pt-2">
              <div className="text-xs font-semibold text-slate-500 mb-1.5">What this module helps practice</div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-700 dark:text-slate-300">
                {mod.teaches.map((t, i) => (
                  <span key={t}>
                    {i > 0 ? '· ' : ''}
                    {t}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          {/* Interactive Choices & Consequence Previews */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Choose Your Response</h3>
              {chosen && (
                <button
                  type="button"
                  onClick={() => setChosenId(null)}
                  className="text-xs text-[#1D4ED8] inline-flex items-center gap-1 hover:underline"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Try Another Choice
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {mod.choices.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleChoose(c.id)}
                  className={`w-full text-left p-3.5 rounded-xl border text-sm transition-colors min-h-[48px] ${
                    chosenId === c.id
                      ? c.isConstructive
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30'
                        : 'border-amber-600 bg-amber-50 dark:bg-amber-950/30'
                      : 'border-slate-200 dark:border-slate-700 hover:border-[#1D4ED8]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {chosen && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-sm">
                <div>
                  <div className="text-xs font-semibold text-slate-500">Character Response</div>
                  <p className="text-slate-900 dark:text-white mt-0.5">{chosen.characterResponse}</p>
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-500">Consequence Preview</div>
                  <p className="text-slate-700 dark:text-slate-300 mt-0.5">{chosen.consequencePreview}</p>
                </div>
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 text-blue-950 dark:text-blue-100">
                  <div className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">Mira Reflecta Asks:</div>
                  <p className="mt-0.5">{chosen.miraQuestion}</p>
                </div>
              </div>
            )}
          </div>

          {/* Connected Fixes or Corrections */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="text-xs font-semibold text-slate-500">Relevant WINS AND VICTORIES (Multiple Options Help)</div>
            <div className="space-y-2">
              {linkedFixes.map((fx) => (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() => onJumpToFix(fx.id)}
                  className="w-full text-left p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-600 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-semibold text-emerald-800 dark:text-emerald-400">{fx.title}</div>
                    <div className="text-xs text-slate-500">{fx.summary}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>

          {/* Reflection & Learn One. Do One. */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="text-xs font-semibold text-slate-500">Learn One. Do One. Real-Life Challenge</div>
            <p className="text-sm text-slate-800 dark:text-slate-200">{mod.learnOneDoOneChallenge}</p>
            <label className="block text-xs text-slate-500 pt-1">{mod.reflectionPrompt}</label>
            <textarea
              rows={2}
              value={reflectionText}
              onChange={(e) => setReflectionText(e.target.value)}
              placeholder="Write your private reflection..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
            {savedMsg && <div className="text-xs text-emerald-700 dark:text-emerald-400">{savedMsg}</div>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={saveReflection}
                className="px-4 py-2 rounded-lg bg-[#1D4ED8] text-white text-xs font-medium min-h-[40px]"
              >
                Save Private Reflection
              </button>
              <button
                type="button"
                onClick={() => onNavigate('growth-journey')}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium min-h-[40px]"
              >
                View Growth Journey
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const FixesOrCorrectionsView: React.FC<{
  initialFixId?: string | null;
  onJumpToFlaw: (flawId: string) => void;
}> = ({ initialFixId, onJumpToFlaw }) => {
  const [selectedId, setSelectedId] = useState(initialFixId || FIXES_OR_CORRECTIONS[0].id);
  const [practiceChoice, setPracticeChoice] = useState<string | null>(null);
  const [recordedMsg, setRecordedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialFixId) setSelectedId(initialFixId);
  }, [initialFixId]);

  const mod = FIXES_OR_CORRECTIONS.find((m) => m.id === selectedId) || FIXES_OR_CORRECTIONS[0];
  const connectedFlaws = FLAWS_OR_ERRORS.filter((f) => mod.connectedFlawIds.includes(f.id));
  const selectedPractice = mod.practiceOptions.find((o) => o.id === practiceChoice);

  const recordLearning = async () => {
    try {
      await apiFetch('/api/personal-dev/decision', {
        method: 'POST',
        body: JSON.stringify({
          scenarioId: `fix-${mod.id}`,
          stepId: 'practice',
          choiceId: practiceChoice || 'studied',
          fixExplored: mod.id,
          titleForGrowth: `Demonstrated ${mod.title} in interactive practice`,
        }),
      });
      setRecordedMsg(`Recorded demonstrated learning for ${mod.title} in your Growth Journey.`);
    } catch (err) {
      setRecordedMsg(err instanceof Error ? err.message : 'Unable to record demonstrated learning.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">Personal Development · 9 Practical Skills for Everyday Confidence & Friendship</p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">WINS AND VICTORIES</h1>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {FIXES_OR_CORRECTIONS.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => {
              setSelectedId(m.id);
              setPracticeChoice(null);
              setRecordedMsg(null);
            }}
            className={`text-left p-3 rounded-xl border transition-colors min-h-[56px] ${
              selectedId === m.id
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-slate-400'
            }`}
          >
            <div className={`text-xs font-mono ${selectedId === m.id ? 'text-emerald-100' : 'text-slate-400'}`}>0{m.number}</div>
            <div className="text-xs sm:text-sm font-semibold mt-0.5 leading-snug">{m.title}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div>
            <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400">WIN &amp; VICTORY 0{mod.number}</div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">{mod.title}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">{mod.detailedExplanation}</p>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Realistic Everyday Examples</h3>
            {mod.visualExamples.map((ex, i) => (
              <div key={i} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-sm">
                <div className="text-xs font-semibold text-slate-500">{ex.setting}</div>
                <div className="text-slate-900 dark:text-white mt-0.5">{ex.action}</div>
                <div className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">Result: {ex.impact}</div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Guided Questions</h3>
            <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
              {mod.guidedQuestions.map((q) => (
                <li key={q}>— {q}</li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700">
            <div className="text-xs font-semibold text-slate-500">Learn One. Do One. Application Exercise</div>
            <p className="text-sm text-slate-900 dark:text-white mt-1">{mod.applicationExercise}</p>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Interactive Practice Check</h3>
            <p className="text-sm text-slate-700 dark:text-slate-300">{mod.practicePrompt}</p>
            <div className="space-y-2.5">
              {mod.practiceOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPracticeChoice(opt.id)}
                  className={`w-full text-left p-3.5 rounded-xl border text-sm min-h-[48px] ${
                    practiceChoice === opt.id
                      ? opt.demonstratesSkill
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30'
                        : 'border-amber-600 bg-amber-50 dark:bg-amber-950/30'
                      : 'border-slate-200 dark:border-slate-700 hover:border-[#1D4ED8]'
                  }`}
                >
                  {opt.text}
                </button>
              ))}
            </div>
            {selectedPractice && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 text-sm text-slate-800 dark:text-slate-100">
                {selectedPractice.feedback}
              </div>
            )}
            {recordedMsg && <div className="text-xs text-emerald-700 dark:text-emerald-400">{recordedMsg}</div>}
            <button
              type="button"
              onClick={recordLearning}
              className="w-full py-2.5 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800 min-h-[44px]"
            >
              Record Demonstrated Learning
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-3">
            <div className="text-xs font-semibold text-slate-500">Helps Counter These FUMBLES AND FLAWS</div>
            {connectedFlaws.map((fl) => (
              <button
                key={fl.id}
                type="button"
                onClick={() => onJumpToFlaw(fl.id)}
                className="w-full text-left p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#1D4ED8] flex items-center justify-between gap-2"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{fl.title}</div>
                  <div className="text-xs text-slate-500">{fl.summary}</div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const ScenarioSimulatorView: React.FC<{
  prefs: AccessibilityPrefs;
  onAskMira: (prompt: string, subject: string) => void;
}> = ({ prefs, onAskMira }) => {
  const [scenarioId, setScenarioId] = useState(BRANCHING_SCENARIOS[0].id);
  const [stepId, setStepId] = useState(BRANCHING_SCENARIOS[0].startStepId);
  const [historyNotes, setHistoryNotes] = useState<string[]>([]);

  const scenario = BRANCHING_SCENARIOS.find((s) => s.id === scenarioId) || BRANCHING_SCENARIOS[0];
  const step = scenario.steps[stepId] || scenario.steps[scenario.startStepId];

  const switchScenario = (id: string) => {
    const next = BRANCHING_SCENARIOS.find((s) => s.id === id) || BRANCHING_SCENARIOS[0];
    setScenarioId(next.id);
    setStepId(next.startStepId);
    setHistoryNotes([]);
  };

  const pickBranch = async (choice: NonNullable<typeof step.choices>[number]) => {
    setHistoryNotes((prev) => [...prev, `${choice.label} → ${choice.consequenceNote}`]);
    setStepId(choice.nextStepId);
    try {
      await apiFetch('/api/personal-dev/decision', {
        method: 'POST',
        body: JSON.stringify({
          scenarioId: scenario.id,
          stepId: step.id,
          choiceId: choice.id,
          flawIdentified: choice.relevantFlawId,
          fixExplored: choice.relevantFixId,
          titleForGrowth: scenario.steps[choice.nextStepId]?.isEnding ? `Completed Scenario: ${scenario.title}` : undefined,
        }),
      });
    } catch {
      // non-blocking
    }
  };

  const pose = step.characterDialogue.mood === 'tense' ? 'defensive' : step.characterDialogue.mood === 'warm' ? 'collaborative' : 'open';

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">Branching Decision Engine · Dynamic Character Responses & Outcomes</p>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Interactive Scenario Simulator</h1>
      </div>

      <div className="flex flex-wrap gap-2">
        {BRANCHING_SCENARIOS.map((sc) => (
          <button
            key={sc.id}
            type="button"
            onClick={() => switchScenario(sc.id)}
            className={`px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-medium min-h-[42px] ${
              scenarioId === sc.id
                ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100'
            }`}
          >
            {sc.category}: {sc.title}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 space-y-4">
          <ThreeWorldEngine
            mode="scenario"
            heightClass="h-[340px]"
            graphicsQuality={prefs.graphicsQuality}
            prefer2D={prefs.prefer2DWorlds || prefs.reducedMotion}
            scenarioTheme={scenario.sceneTheme}
            scenarioCharacters={scenario.characters}
            scenarioPose={pose}
            titleBadge={`${scenario.category} Scenario · ${scenario.title}`}
          />
          {historyNotes.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-500">Your Decision Path</div>
              {historyNotes.map((h, i) => (
                <div key={i} className="text-xs text-slate-700 dark:text-slate-300">
                  {i + 1}. {h}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">{scenario.category} Scenario</span>
            <button
              type="button"
              onClick={() => switchScenario(scenario.id)}
              className="text-xs font-medium text-[#1D4ED8] inline-flex items-center gap-1 hover:underline"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Replay Another Branch
            </button>
          </div>

          <p className="text-sm sm:text-base text-slate-900 dark:text-white leading-relaxed">{step.narrative}</p>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <div className="text-xs font-semibold text-slate-500">
              {step.characterDialogue.speaker} ({step.characterDialogue.mood})
            </div>
            <p className="text-sm text-slate-900 dark:text-white mt-1">“{step.characterDialogue.line}”</p>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 text-sm text-blue-950 dark:text-blue-100">
            <div className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">Mira Reflecta Guidance</div>
            <p className="mt-0.5">{step.miraPrompt}</p>
          </div>

          {step.choices && step.choices.length > 0 && (
            <div className="space-y-2.5 pt-1">
              {step.choices.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => pickBranch(ch)}
                  className="w-full text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#1D4ED8] hover:bg-blue-50/40 dark:hover:bg-blue-950/20 text-sm transition-colors min-h-[48px]"
                >
                  {ch.label}
                </button>
              ))}
            </div>
          )}

          {step.isEnding && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
              <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Scenario Takeaway
              </div>
              <p className="text-sm text-emerald-950 dark:text-emerald-100">{step.endingTakeaway}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => switchScenario(scenario.id)}
                  className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium min-h-[38px]"
                >
                  Try a Different Response
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAskMira(`Let's discuss the scenario "${scenario.title}". What helped in this ending, and how can I apply it in real life?`, 'Personal Development')
                  }
                  className="px-3.5 py-2 rounded-lg border border-emerald-600 text-emerald-800 dark:text-emerald-300 text-xs font-medium min-h-[38px]"
                >
                  Discuss with Mira Reflecta
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const GrowthJourneyView: React.FC<{
  onNavigate?: (sec: AppSection) => void;
  onRefreshDashboard?: () => void;
}> = ({ onNavigate, onRefreshDashboard }) => {
  const [reflections, setReflections] = useState<PersonalReflection[]>([]);
  const [growthRecords, setGrowthRecords] = useState<GrowthRecord[]>([]);
  const [timeframe, setTimeframe] = useState<'30-day' | '60-day' | '90-day'>('30-day');
  const [entryType, setEntryType] = useState<'before_during_after' | 'daily' | 'weekly' | 'learn_one_do_one'>('before_during_after');
  const [before, setBefore] = useState({ whatHappened: '', thinking: '', feeling: '', availableChoices: '' });
  const [during, setDuring] = useState({ decisionMade: '', influencedBy: '', couldDoDifferently: '', fixApplied: FIXES_OR_CORRECTIONS[0].title });
  const [after, setAfter] = useState({ outcome: '', learned: '', tryNextTime: '', whereToApply: '' });
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Vision & No More Living in Loops state
  const [realSchoolName, setRealSchoolName] = useState('');
  const [visionStatement, setVisionStatement] = useState('');
  const [goalsText, setGoalsText] = useState('');
  const [loops, setLoops] = useState<
    Array<{
      id: string;
      loopPattern: string;
      triggerNote: string;
      steeredAwayFrom: string;
      visionAction: string;
      status: 'ACTIVE_LOOP' | 'LOOP_BROKEN';
      createdAt: string;
      brokenAt?: string | null;
    }>
  >([]);
  const [newLoopPattern, setNewLoopPattern] = useState('');
  const [newLoopTrigger, setNewLoopTrigger] = useState('');
  const [newLoopSteered, setNewLoopSteered] = useState('');
  const [newLoopAction, setNewLoopAction] = useState('');
  const [visionSaved, setVisionSaved] = useState<string | null>(null);

  // SMART Goals state
  const [smartGoals, setSmartGoals] = useState<SmartGoal[]>([]);
  const [goalFilter, setGoalFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [sgTitle, setSgTitle] = useState('');
  const [sgCategory, setSgCategory] = useState<SmartGoal['category']>('academic');
  const [sgSpecific, setSgSpecific] = useState('');
  const [sgMeasurable, setSgMeasurable] = useState('');
  const [sgTargetValue, setSgTargetValue] = useState(5);
  const [sgUnitLabel, setSgUnitLabel] = useState('sessions');
  const [sgAchievable, setSgAchievable] = useState('');
  const [sgRelevant, setSgRelevant] = useState('');
  const [sgTargetDate, setSgTargetDate] = useState(() => new Date(Date.now() + 86400000 * 14).toISOString().slice(0, 10));
  const [sgLinkedLoop, setSgLinkedLoop] = useState('');
  const [sgStepsText, setSgStepsText] = useState('');
  const [sgNotice, setSgNotice] = useState<string | null>(null);

  const load = async () => {
    const [res, vRes, sgRes] = await Promise.all([
      apiFetch<{ reflections: PersonalReflection[]; growthRecords: GrowthRecord[] }>('/api/personal-dev/state'),
      apiFetch<{
        visionProfile: { realSchoolName: string; visionStatement: string; targetGoals: string[] };
        loopBreakers: typeof loops;
      }>('/api/student/vision').catch(() => null),
      apiFetch<{ smartGoals: SmartGoal[] }>('/api/student/smart-goals').catch(() => null),
    ]);
    setReflections(res.reflections || []);
    setGrowthRecords(res.growthRecords || []);
    if (vRes?.visionProfile) {
      setRealSchoolName(vRes.visionProfile.realSchoolName || '');
      setVisionStatement(vRes.visionProfile.visionStatement || '');
      setGoalsText((vRes.visionProfile.targetGoals || []).join('\n'));
      setLoops(vRes.loopBreakers || []);
    }
    if (sgRes?.smartGoals) {
      setSmartGoals(sgRes.smartGoals);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createSmartGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sgTitle.trim() || !sgSpecific.trim() || !sgMeasurable.trim()) return;
    setSgNotice(null);
    const steps = sgStepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await apiFetch('/api/student/smart-goals', {
        method: 'POST',
        body: JSON.stringify({
          title: sgTitle.trim(),
          category: sgCategory,
          specificDetail: sgSpecific.trim(),
          measurableMetric: sgMeasurable.trim(),
          targetValue: Number(sgTargetValue) || 5,
          unitLabel: sgUnitLabel.trim() || 'steps',
          achievablePlan: sgAchievable.trim(),
          relevantVision: sgRelevant.trim() || visionStatement,
          targetDate: sgTargetDate,
          linkedLoopId: sgLinkedLoop || null,
          steps,
        }),
      });
      setSgTitle('');
      setSgSpecific('');
      setSgMeasurable('');
      setSgAchievable('');
      setSgRelevant('');
      setSgStepsText('');
      setSgLinkedLoop('');
      setShowGoalForm(false);
      setSgNotice('SMART Goal created! Check off sub-steps or record progress to earn +50 XP & +15 Credits.');
      await load();
      onRefreshDashboard?.();
    } catch (err) {
      setSgNotice(err instanceof Error ? err.message : 'Unable to create SMART Goal.');
    }
  };

  const updateSmartGoal = async (id: string, body: Record<string, unknown>) => {
    try {
      const res = await apiFetch<{ justCompleted?: boolean }>(`/api/student/smart-goals/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      if (res.justCompleted) {
        setSgNotice('SMART Goal Completed! Earned +50 XP, +15 Creative Credits & a new Growth Milestone!');
      }
      await load();
      onRefreshDashboard?.();
    } catch (err) {
      setSgNotice(err instanceof Error ? err.message : 'Unable to update SMART Goal.');
    }
  };

  const deleteSmartGoal = async (id: string) => {
    try {
      await apiFetch(`/api/student/smart-goals/${id}`, { method: 'DELETE' });
      setSgNotice('SMART Goal removed.');
      await load();
      onRefreshDashboard?.();
    } catch (err) {
      setSgNotice(err instanceof Error ? err.message : 'Unable to remove SMART Goal.');
    }
  };

  const saveVision = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetGoals = goalsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await apiFetch('/api/student/vision', {
        method: 'PUT',
        body: JSON.stringify({ realSchoolName, visionStatement, targetGoals }),
      });
      setVisionSaved('Your real school, Personal Vision, and target goals are saved and synced to your 3D classrooms and Mira.');
      load();
      onRefreshDashboard?.();
    } catch (err) {
      setVisionSaved(err instanceof Error ? err.message : 'Unable to save personal vision.');
    }
  };

  const addLoop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLoopPattern.trim() || !newLoopAction.trim()) return;
    try {
      await apiFetch('/api/student/loops', {
        method: 'POST',
        body: JSON.stringify({
          loopPattern: newLoopPattern.trim(),
          triggerNote: newLoopTrigger.trim(),
          steeredAwayFrom: newLoopSteered.trim(),
          visionAction: newLoopAction.trim(),
        }),
      });
      setNewLoopPattern('');
      setNewLoopTrigger('');
      setNewLoopSteered('');
      setNewLoopAction('');
      setVisionSaved('Loop logged! Now you can spot it early and steer straight toward your vision.');
      load();
      onRefreshDashboard?.();
    } catch (err) {
      setVisionSaved(err instanceof Error ? err.message : 'Unable to log habit loop.');
    }
  };

  const breakLoop = async (id: string) => {
    try {
      await apiFetch(`/api/student/loops/${id}/break`, { method: 'PATCH' });
      setVisionSaved('Loop broken! +10 Creative Credits and a new Growth Milestone recorded.');
      load();
      onRefreshDashboard?.();
    } catch (err) {
      setVisionSaved(err instanceof Error ? err.message : 'Unable to mark loop broken.');
    }
  };

  const submitReflection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!before.whatHappened.trim() && !after.learned.trim()) return;
    try {
      await apiFetch('/api/personal-dev/reflection', {
        method: 'POST',
        body: JSON.stringify({ entryType, before, during, after }),
      });
      setBefore({ whatHappened: '', thinking: '', feeling: '', availableChoices: '' });
      setDuring({ decisionMade: '', influencedBy: '', couldDoDifferently: '', fixApplied: FIXES_OR_CORRECTIONS[0].title });
      setAfter({ outcome: '', learned: '', tryNextTime: '', whereToApply: '' });
      setSavedNotice('Private Before / During / After reflection saved. A tough day never erases your progress!');
      load();
      onRefreshDashboard?.();
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : 'Unable to save private reflection.');
    }
  };

  const brokenCount = loops.filter((l) => l.status === 'LOOP_BROKEN').length;
  const activeGoalCount = goalsText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean).length;
  const levelNum = Math.max(1, Math.floor((growthRecords.length + brokenCount * 2) / 3) + 1);
  const progressPct = Math.min(100, Math.max(25, ((growthRecords.length + brokenCount * 2) % 4) * 25 + 25));

  return (
    <div className="space-y-8">
      {/* Top Progress Ring + Learn & Grow Pillars (Matching Reference Screens) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 flex flex-col items-center justify-between text-center space-y-4">
          <div className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">My Progress · Real Evidence Only</div>
          <div className="relative w-32 h-32 flex items-center justify-center">
            <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
              <circle cx="60" cy="60" r="50" stroke="currentColor" strokeWidth="10" fill="none" className="text-slate-200 dark:text-[#122C63]" />
              <circle
                cx="60"
                cy="60"
                r="50"
                stroke="#38BDF8"
                strokeWidth="10"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={314}
                strokeDashoffset={314 - (314 * progressPct) / 100}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                Lv {levelNum}
              </span>
              <span className="text-[11px] font-semibold text-[#1D4ED8] dark:text-sky-300">{progressPct}%</span>
            </div>
          </div>

          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">You’re Doing Great!</h1>
            <p className="text-xs text-slate-500 dark:text-blue-200/80 mt-0.5">
              Level {levelNum} · Vision Builder · No More Living in Loops
            </p>
          </div>

          <div className="w-full grid grid-cols-2 gap-2.5 text-left">
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20">
              <div className="font-mono text-lg font-bold text-amber-600 dark:text-amber-300 tabular-nums">{growthRecords.length}</div>
              <div className="text-xs text-slate-600 dark:text-blue-200">Growth Logs</div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20">
              <div className="font-mono text-lg font-bold text-emerald-600 dark:text-emerald-300 tabular-nums">{brokenCount}</div>
              <div className="text-xs text-slate-600 dark:text-blue-200">Loops Broken</div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20">
              <div className="font-mono text-lg font-bold text-sky-600 dark:text-sky-300 tabular-nums">{activeGoalCount}</div>
              <div className="text-xs text-slate-600 dark:text-blue-200">Vision Goals</div>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20">
              <div className="font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">100%</div>
              <div className="text-xs text-slate-600 dark:text-blue-200">Private & Safe</div>
            </div>
          </div>
        </div>

        {/* Learn & Grow — Be Your Best Self Color-Coded Pillars */}
        <div className="lg:col-span-7 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 flex flex-col justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">Learn & Grow · Be Your Best Self!</p>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
              Choose a Growth Skill to Practice Right Now
            </h2>
            <p className="text-xs text-slate-500 dark:text-blue-200/80 mt-1">
              Every pillar connects directly to your real school day, friendships, and breaking unhelpful repeating loops.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                {
                  sec: 'flaws-or-errors' as AppSection,
                  title: 'Self Awareness · FUMBLES AND FLAWS',
                  sub: 'Spot habits & choices that hold you back',
                  bg: 'from-lime-500 to-emerald-600',
                },
                {
                  sec: 'bestie-accountability' as AppSection,
                  title: 'Friendship Skills · Bestie Goals',
                  sub: 'Lift each other up without tearing down',
                  bg: 'from-sky-500 to-blue-600',
                },
                {
                  sec: 'fixes-or-corrections' as AppSection,
                  title: 'Emotional Control · WINS AND VICTORIES',
                  sub: '9 real tools to repair & stay calm',
                  bg: 'from-violet-500 to-purple-700',
                },
                {
                  sec: 'scenarios' as AppSection,
                  title: 'Problem Solving · Scenario Simulator',
                  sub: 'Practice real school & friendship moments in 3D',
                  bg: 'from-amber-500 to-orange-600',
                },
              ] as const
            ).map((card) => (
              <button
                key={card.sec}
                type="button"
                onClick={() => onNavigate?.(card.sec)}
                className={`text-left p-4 rounded-2xl bg-gradient-to-r ${card.bg} text-white shadow-lg hover:brightness-110 transition-all min-h-[82px] flex flex-col justify-between`}
              >
                <div className="font-display font-bold text-sm">{card.title}</div>
                <div className="text-xs text-white/90 mt-1">{card.sub} →</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* NO MORE LIVING IN LOOPS — VISION & LOOP-BREAKER STUDIO */}
      <section className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-300">
              No More Living in Loops · Stop Repeating What Steers You Off Course
            </p>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              My Vision & Loop-Breaker Studio
            </h2>
          </div>
          {visionSaved && <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{visionSaved}</span>}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Edit Personal Vision & Goals */}
          <form onSubmit={saveVision} className="lg:col-span-5 space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              1. My Real School & Vision Direction
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-sky-200 mb-1">My Real School Name</label>
              <input
                type="text"
                value={realSchoolName}
                onChange={(e) => setRealSchoolName(e.target.value)}
                placeholder="e.g., Lincoln Middle School"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-sky-200 mb-1">
                My Personal Vision (Where am I heading?)
              </label>
              <textarea
                rows={2}
                value={visionStatement}
                onChange={(e) => setVisionStatement(e.target.value)}
                placeholder="What kind of student, friend, and creator am I becoming?"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-sky-200 mb-1">
                My Target Goals (one per line)
              </label>
              <textarea
                rows={3}
                value={goalsText}
                onChange={(e) => setGoalsText(e.target.value)}
                placeholder="Finish math homework before dinner&#10;Stay calm when teased&#10;Build my science project early"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl byb-glossy-btn text-white text-sm font-semibold min-h-[44px]"
            >
              Save My Vision & Goals
            </button>
          </form>

          {/* Log & Break Loops */}
          <div className="lg:col-span-7 space-y-4">
            <form onSubmit={addLoop} className="p-4 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20 space-y-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                2. Spot a Loop Pulling Me Away From My Vision
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={newLoopPattern}
                  onChange={(e) => setNewLoopPattern(e.target.value)}
                  placeholder="Repeating loop (e.g., Scrolling instead of starting homework)"
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs"
                />
                <input
                  type="text"
                  value={newLoopTrigger}
                  onChange={(e) => setNewLoopTrigger(e.target.value)}
                  placeholder="What triggers it? (e.g., Feeling stuck or tired)"
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs"
                />
                <input
                  type="text"
                  value={newLoopSteered}
                  onChange={(e) => setNewLoopSteered(e.target.value)}
                  placeholder="What goal does it steer me away from?"
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs"
                />
                <input
                  type="text"
                  required
                  value={newLoopAction}
                  onChange={(e) => setNewLoopAction(e.target.value)}
                  placeholder="My new vision-aligned move instead!"
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold min-h-[40px]"
              >
                Add Loop-Breaker Plan
              </button>
            </form>

            <div className="space-y-2.5">
              {loops.map((lp) => (
                <div
                  key={lp.id}
                  className="p-4 rounded-2xl border border-slate-200 dark:border-sky-400/20 bg-white dark:bg-[#091A3E] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      Old Loop: {lp.loopPattern}
                    </div>
                    {lp.steeredAwayFrom && (
                      <div className="text-amber-700 dark:text-amber-300">Steered away from: {lp.steeredAwayFrom}</div>
                    )}
                    <div className="text-emerald-700 dark:text-emerald-300 font-medium">
                      Vision Move: {lp.visionAction}
                    </div>
                  </div>
                  {lp.status === 'ACTIVE_LOOP' ? (
                    <button
                      type="button"
                      onClick={() => breakLoop(lp.id)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px]"
                    >
                      Break This Loop (+10)
                    </button>
                  ) : (
                    <span className="text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                      LOOP BROKEN
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* SMART GOAL TRACKER STUDIO (S-M-A-R-T BUILDER + CHECKLISTS + REWARDS) */}
      <section className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/40 flex items-center justify-center shrink-0">
              <Target className="w-5 h-5 text-[#1D4ED8] dark:text-sky-300" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">
                Specific · Measurable · Achievable · Relevant · Time-Bound
              </p>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                SMART Goal Tracker ({smartGoals.length})
              </h2>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#081738]">
              {(['all', 'active', 'completed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setGoalFilter(f)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize ${
                    goalFilter === f ? 'byb-glossy-btn text-white' : 'text-slate-600 dark:text-blue-200'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowGoalForm((s) => !s)}
              className="px-4 py-2 rounded-xl byb-glossy-btn text-white text-xs font-bold inline-flex items-center gap-1.5 min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              {showGoalForm ? 'Cancel' : 'New SMART Goal'}
            </button>
          </div>
        </div>

        {sgNotice && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
            {sgNotice}
          </div>
        )}

        {showGoalForm && (
          <form
            onSubmit={createSmartGoal}
            className="p-5 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-sky-400/35 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Design Your S-M-A-R-T Goal
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">Goal Title</label>
                <input
                  type="text"
                  required
                  value={sgTitle}
                  onChange={(e) => setSgTitle(e.target.value)}
                  placeholder="e.g., Read 4 Science Chapters Before Quiz Day"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">Category</label>
                <select
                  value={sgCategory}
                  onChange={(e) => setSgCategory(e.target.value as SmartGoal['category'])}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                >
                  <option value="academic">Academic</option>
                  <option value="habit">Focus & Habit</option>
                  <option value="friendship">Friendship</option>
                  <option value="creative">Creative Project</option>
                  <option value="personal">Personal Growth</option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">
                  S — Specific (What exactly will you do?)
                </label>
                <input
                  type="text"
                  required
                  value={sgSpecific}
                  onChange={(e) => setSgSpecific(e.target.value)}
                  placeholder="Read 1 chapter every Tuesday/Thursday and write 3 summary bullets"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">
                  M — Measurable Description
                </label>
                <input
                  type="text"
                  required
                  value={sgMeasurable}
                  onChange={(e) => setSgMeasurable(e.target.value)}
                  placeholder="e.g., 5 completed practice sets"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">Target #</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={sgTargetValue}
                    onChange={(e) => setSgTargetValue(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">Unit</label>
                  <input
                    type="text"
                    value={sgUnitLabel}
                    onChange={(e) => setSgUnitLabel(e.target.value)}
                    placeholder="sessions"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">
                  T — Target Date
                </label>
                <input
                  type="date"
                  value={sgTargetDate}
                  onChange={(e) => setSgTargetDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">
                  A — Achievable Action Plan
                </label>
                <input
                  type="text"
                  value={sgAchievable}
                  onChange={(e) => setSgAchievable(e.target.value)}
                  placeholder="Start right after snack for 15 minutes"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">
                  R — Relevant to My Vision
                </label>
                <input
                  type="text"
                  value={sgRelevant}
                  onChange={(e) => setSgRelevant(e.target.value)}
                  placeholder="Helps me feel confident & prepared in class"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">
                  Link Loop to Break (Optional)
                </label>
                <select
                  value={sgLinkedLoop}
                  onChange={(e) => setSgLinkedLoop(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs min-h-[40px]"
                >
                  <option value="">None linked</option>
                  {loops.map((lp) => (
                    <option key={lp.id} value={lp.id}>
                      {lp.loopPattern.slice(0, 42)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-500 dark:text-sky-200 mb-1">
                Starter Checklist Sub-Steps (Optional, one per line)
              </label>
              <textarea
                rows={2}
                value={sgStepsText}
                onChange={(e) => setSgStepsText(e.target.value)}
                placeholder="Pick folder & materials&#10;Complete first 15-minute block&#10;Review notes with Mira"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl byb-glossy-btn text-white text-xs font-bold min-h-[42px]"
              >
                Create SMART Goal (+50 XP Reward)
              </button>
            </div>
          </form>
        )}

        {smartGoals.filter((g) => goalFilter === 'all' || g.status === goalFilter).length === 0 ? (
          <div className="p-6 rounded-2xl border border-dashed border-slate-300 dark:border-sky-400/30 bg-slate-50/70 dark:bg-[#081738] text-center space-y-2.5">
            <p className="text-sm font-semibold text-slate-800 dark:text-white">
              {goalFilter === 'completed'
                ? 'No completed SMART goals yet — keep building momentum on your active goals!'
                : goalFilter === 'active'
                ? 'All of your SMART goals are complete! Ready to set a fresh target?'
                : 'No SMART goals yet. Create your first Specific, Measurable goal!'}
            </p>
            <div className="flex items-center justify-center gap-2">
              {goalFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setGoalFilter('all')}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 text-xs font-semibold"
                >
                  Show All Goals ({smartGoals.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowGoalForm(true)}
                className="px-3.5 py-2 rounded-xl byb-glossy-btn text-white text-xs font-bold"
              >
                + Create SMART Goal
              </button>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {smartGoals
            .filter((g) => goalFilter === 'all' || g.status === goalFilter)
            .map((g) => {
              const pct = Math.min(100, Math.round((g.currentValue / Math.max(1, g.targetValue)) * 100));
              const isCompleted = g.status === 'completed';
              return (
                <div
                  key={g.id}
                  className={`p-5 rounded-2xl border space-y-3 ${
                    isCompleted
                      ? 'border-emerald-500/50 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-slate-200 dark:border-sky-400/20 bg-slate-50/60 dark:bg-[#081738]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-[#122C63] text-[#1D4ED8] dark:text-sky-300 font-bold uppercase">
                          {g.category}
                        </span>
                        <span className="text-slate-500 dark:text-blue-200/80">Due {g.targetDate}</span>
                        <span className="text-amber-600 dark:text-amber-300 font-semibold">+{g.xpReward} XP</span>
                      </div>
                      <h3 className="font-display text-base font-bold text-slate-900 dark:text-white mt-1">
                        {g.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteSmartGoal(g.id)}
                      aria-label={`Delete SMART goal ${g.title}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-blue-100/90 space-y-1">
                    <div>
                      <strong className="text-slate-800 dark:text-sky-200">Specific:</strong> {g.specificDetail}
                    </div>
                    <div>
                      <strong className="text-slate-800 dark:text-sky-200">Plan:</strong> {g.achievablePlan}
                    </div>
                    <div>
                      <strong className="text-slate-800 dark:text-sky-200">Vision:</strong> {g.relevantVision}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-slate-600 dark:text-blue-200">{g.measurableMetric}</span>
                      <span className="font-bold text-[#1D4ED8] dark:text-sky-300 tabular-nums">
                        {g.currentValue}/{g.targetValue} {g.unitLabel} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-200 dark:bg-[#122C63] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isCompleted ? 'bg-emerald-500' : 'bg-[#1D4ED8] dark:bg-sky-400'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {g.steps.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {g.steps.map((st) => (
                        <label
                          key={st.id}
                          className="flex items-center gap-2 text-xs text-slate-700 dark:text-blue-100 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={st.done}
                            onChange={() => {
                              const nextSteps = g.steps.map((item) =>
                                item.id === st.id ? { ...item, done: !item.done } : item
                              );
                              updateSmartGoal(g.id, { steps: nextSteps });
                            }}
                          />
                          <span className={st.done ? 'line-through text-slate-400' : ''}>{st.label}</span>
                        </label>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-blue-900/60">
                    {isCompleted ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-4 h-4" /> Completed & Rewarded!
                      </span>
                    ) : (
                      <>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => updateSmartGoal(g.id, { delta: -1 })}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-sky-400/30 text-xs font-bold min-h-[34px]"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSmartGoal(g.id, { delta: 1 })}
                            className="px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-bold min-h-[34px]"
                          >
                            +1 {g.unitLabel}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => updateSmartGoal(g.id, { status: 'completed' })}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold min-h-[34px]"
                        >
                          Mark Complete (+15 Credits)
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
        )}
      </section>

      {/* Before, During, After Private Reflection Form */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500 dark:text-blue-200/80 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Private Student Journal · Never Exposed to Friends or Unauthorized Staff
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Before, During & After Reflection Log
          </h2>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#081738] rounded-xl">
          {(['30-day', '60-day', '90-day'] as const).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                timeframe === tf ? 'byb-glossy-btn text-white' : 'text-slate-600 dark:text-blue-200'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={submitReflection} className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">New Private Reflection</h3>
          <select
            value={entryType}
            onChange={(e) => setEntryType(e.target.value as any)}
            className="px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-xs font-medium"
          >
            <option value="before_during_after">Before, During & After</option>
            <option value="daily">Daily Reflection</option>
            <option value="weekly">Weekly Reflection</option>
            <option value="learn_one_do_one">Learn One. Do One. Log</option>
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[#1D4ED8] dark:text-sky-300">1. BEFORE</div>
            <input type="text" placeholder="What happened?" value={before.whatHappened} onChange={(e) => setBefore({ ...before, whatHappened: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
            <input type="text" placeholder="What were you thinking?" value={before.thinking} onChange={(e) => setBefore({ ...before, thinking: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
            <input type="text" placeholder="What were you feeling?" value={before.feeling} onChange={(e) => setBefore({ ...before, feeling: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
            <input type="text" placeholder="What choices were available?" value={before.availableChoices} onChange={(e) => setBefore({ ...before, availableChoices: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">2. DURING</div>
            <input type="text" placeholder="What decision did you make?" value={during.decisionMade} onChange={(e) => setDuring({ ...during, decisionMade: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
            <input type="text" placeholder="What influenced that decision?" value={during.influencedBy} onChange={(e) => setDuring({ ...during, influencedBy: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
            <input type="text" placeholder="What could you do differently?" value={during.couldDoDifferently} onChange={(e) => setDuring({ ...during, couldDoDifferently: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
            <select value={during.fixApplied} onChange={(e) => setDuring({ ...during, fixApplied: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm">
              {FIXES_OR_CORRECTIONS.map((fx) => (
                <option key={fx.id} value={fx.title}>
                  Win &amp; Victory: {fx.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">3. AFTER</div>
            <input type="text" placeholder="What happened next?" value={after.outcome} onChange={(e) => setAfter({ ...after, outcome: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
            <input type="text" placeholder="What did you learn?" value={after.learned} onChange={(e) => setAfter({ ...after, learned: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
            <input type="text" placeholder="What will you try next time?" value={after.tryNextTime} onChange={(e) => setAfter({ ...after, tryNextTime: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
            <input type="text" placeholder="Where can you apply this?" value={after.whereToApply} onChange={(e) => setAfter({ ...after, whereToApply: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-sky-400/30 bg-white dark:bg-[#0E2456] text-sm" />
          </div>
        </div>

        {savedNotice && <div className="text-xs text-emerald-700 dark:text-emerald-300">{savedNotice}</div>}
        <button type="submit" className="px-5 py-2.5 rounded-xl byb-glossy-btn text-white text-sm font-semibold min-h-[44px]">
          Save Private Entry
        </button>
      </form>

      {/* Documented Growth Timeline & Saved Private Reflections (Filtered by 30 / 60 / 90-day Window) */}
      {(() => {
        const windowDays = timeframe === '30-day' ? 30 : timeframe === '60-day' ? 60 : 90;
        const cutoffMs = Date.now() - windowDays * 24 * 60 * 60 * 1000;
        const filteredGrowth = growthRecords.filter((g) => {
          const ts = new Date(g.documentedAt).getTime();
          if (Number.isNaN(ts)) return true;
          return ts >= cutoffMs;
        });
        const filteredReflections = reflections.filter((r) => {
          const ts = new Date(r.createdAt).getTime();
          if (Number.isNaN(ts)) return true;
          return ts >= cutoffMs;
        });
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-5 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Documented Growth ({timeframe})
                </h3>
                <span className="font-mono text-xs font-bold text-[#1D4ED8] dark:text-sky-300">
                  {filteredGrowth.length} {filteredGrowth.length === 1 ? 'record' : 'records'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-blue-200/80">
                Showing real completed activities, broken loops, and reflections from the last {windowDays} days.
              </p>
              {filteredGrowth.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#081738] text-xs text-slate-500 dark:text-blue-200/80">
                  No documented growth entries in the last {windowDays} days yet. Complete a scenario, SMART goal, or reflection above to log one!
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-blue-900/60">
                  {filteredGrowth.map((g) => (
                    <div key={g.id} className="py-3">
                      <div className="text-sm font-medium text-slate-900 dark:text-white">{g.title}</div>
                      <div className="text-xs text-slate-500 dark:text-blue-200/75 mt-0.5">
                        {g.category} · {new Date(g.documentedAt).toLocaleDateString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="lg:col-span-7 bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Your Private Reflections ({timeframe})
                </h3>
                <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  {filteredReflections.length} saved
                </span>
              </div>
              {filteredReflections.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#081738] text-xs text-slate-500 dark:text-blue-200/80">
                  No private reflections recorded in the last {windowDays} days. Use the Before, During &amp; After form above to write your first entry!
                </div>
              ) : (
                filteredReflections.map((r) => (
                  <div key={r.id} className="p-4 rounded-2xl border border-slate-200 dark:border-sky-400/20 bg-slate-50/50 dark:bg-[#081738] space-y-2 text-sm">
                    <div className="text-xs text-slate-500 dark:text-sky-300/80">
                      {r.entryType.replace(/_/g, ' ')} · Private · {new Date(r.createdAt).toLocaleDateString()}
                    </div>
                    {r.before.whatHappened && (
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-sky-200">Before:</span> {r.before.whatHappened}
                      </div>
                    )}
                    {r.during.decisionMade && (
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-sky-200">During:</span> {r.during.decisionMade} ({r.during.fixApplied})
                      </div>
                    )}
                    {r.after.learned && (
                      <div>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-300">After:</span> {r.after.learned}
                      </div>
                    )}
                  </div>
                ))
              )}
            </section>
          </div>
        );
      })()}
    </div>
  );
};
