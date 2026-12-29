import React from 'react';
import { soundEngine } from '../../core/audio';
import { ALL_KANA_CELLS } from '../../data/kanaData';
import type { AppOptions, Profile } from '../../types/app';
import { formatScriptLabel } from './kanaUtils';
import { KanaSessionView } from './KanaSessionView';
import { KanaSettingsDialog } from './KanaSettingsDialog';
import { KanaSetupView } from './KanaSetupView';
import { KanaSummaryView } from './KanaSummaryView';
import { useKanaSession } from './useKanaSession';

export interface KanaModalProps {
  activeProfile: Profile | null;
  options: AppOptions;
  onClose: () => void;
}

export const KanaModal: React.FC<KanaModalProps> = ({ activeProfile, options, onClose }) => {
  const k = useKanaSession({ activeProfile, options, onClose });
  const bgSrc =
    options.visualTheme === 'pixel'
      ? './assets/pixel/bg_kana_pixel.png'
      : './assets/sumie/bg_kana_sumie.png';

  return (
    <div className="kana-screen" role="dialog" aria-modal="true" aria-label="Modo Kana">
      <img src={bgSrc} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img
        src={bgSrc}
        alt="Tapete tradicional japonés para práctica de Kana"
        className="kotobako-bg"
        draggable={false}
      />

      <div className="kana-scroll-safe">
        {k.view === 'session' && k.kanaSettings.showProgressBar ? (
          <div
            className="kana-progress-track"
            role="progressbar"
            aria-label="Progreso de la sesión en porcentaje"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={k.progressPct}
          >
            <div className="kana-progress-fill" style={{ width: `${k.progressPct}%` }} />
          </div>
        ) : null}

        <header className="kotobako-ink-header kana-ink-header">
          <button type="button" className="kotobako-ink-btn is-back" onClick={k.headerBackAction}>
            {k.view === 'session' || k.view === 'summary' ? '← Selección' : '← Atrás'}
          </button>

          <div className="kotobako-ink-title-wrap">
            <h2 className="kotobako-ink-title">KANA</h2>
            <div className="kotobako-ink-meta">
              {k.view === 'setup' ? (
                <span>
                  {formatScriptLabel(k.script)} · {k.selectedIds.length} / {ALL_KANA_CELLS.length}{' '}
                  sílabas
                  {k.script === 'both' ? ` (${k.totalCardCount} en Ambos)` : ''}
                </span>
              ) : k.view === 'session' && k.session ? (
                <span>
                  {formatScriptLabel(k.session.script)} ·{' '}
                  {k.kanaSettings.requeueWrong
                    ? k.session.masteredKeys.length
                    : k.session.answeredKeys.length}{' '}
                  / {k.session.initialItems.length} ({k.progressPct}%)
                </span>
              ) : k.view === 'summary' && k.session ? (
                <span>
                  {k.summaryMode === 'completed' ? 'Sesión completada' : 'Sesión en curso'} ·{' '}
                  {formatScriptLabel(k.session.script)}
                </span>
              ) : null}
            </div>
          </div>

          <div className="kotobako-ink-tags">
            <button
              type="button"
              className={`kotobako-ink-btn is-mini ${k.isTabletMode ? 'is-primary-ink' : ''}`}
              title={
                k.isTabletMode
                  ? 'Cambiar a teclado (Romaji)'
                  : 'Cambiar a tableta gráfica (dibujar Kana)'
              }
              onClick={k.handleToggleInputMode}
            >
              {k.isTabletMode ? '✎ Tableta' : '⌨ Teclado'}
            </button>
            <span
              className={`kotobako-ink-tag ${
                (k.session?.script ?? k.script) === 'katakana' ? 'is-katakana-tag' : 'is-category'
              }`}
            >
              {formatScriptLabel(k.session?.script ?? k.script)}
            </span>
            {activeProfile ? (
              <span className="kotobako-ink-tag is-user">{activeProfile.name}</span>
            ) : null}
          </div>
        </header>

        <div className="kana-scroll-body">
          {!k.loaded ? null : k.view === 'setup' ? (
            <KanaSetupView
              script={k.script}
              selectedIds={k.selectedIds}
              selectedSet={k.selectedSet}
              hideRomaji={options.hideRomaji}
              onUpdateSelection={k.updateSelection}
              onToggleSingleId={k.toggleSingleId}
              onToggleGroupIds={k.toggleGroupIds}
              onStartQuiz={k.handleStartQuiz}
            />
          ) : k.view === 'session' && k.session && k.currentItem ? (
            <KanaSessionView
              session={k.session}
              currentItem={k.currentItem}
              options={options}
              kanaSettings={k.kanaSettings}
              isTabletMode={k.isTabletMode}
              showSettings={k.showSettings}
              rawInput={k.rawInput}
              isInputFocused={k.isInputFocused}
              clickPulse={k.clickPulse}
              wrongShake={k.wrongShake}
              petalBurstKey={k.petalBurstKey}
              activeIsSerif={k.activeIsSerif}
              showMismatchIndicator={k.showMismatchIndicator}
              lastDetectedKana={k.lastDetectedKana}
              inputRef={k.inputRef}
              onSetLastDetectedKana={k.setLastDetectedKana}
              onSetInputFocused={k.setIsInputFocused}
              onTriggerClickPulse={k.triggerClickPulse}
              onInputChange={k.handleInputChange}
              onCommitAnswer={k.commitAnswer}
              onDisableAutoSubmit={() => {
                soundEngine.playHover();
                k.updateKanaSettings({ autoSubmit: 'never' });
              }}
              onBackToSetup={() => {
                soundEngine.playCancel();
                k.setView('setup');
              }}
              onOpenSettings={() => {
                soundEngine.playHover();
                k.setShowSettings(true);
              }}
              onRestart={k.handleRestartQuiz}
              onFinishEarly={k.handleFinishEarly}
            />
          ) : k.view === 'summary' && k.session ? (
            <KanaSummaryView
              session={k.session}
              summaryMode={k.summaryMode}
              summaryStats={k.summaryStats}
              showAllTimes={k.showAllTimes}
              onToggleShowAllTimes={() => {
                soundEngine.playHover();
                k.setShowAllTimes((v) => !v);
              }}
              onRestart={k.handleStartQuiz}
              onRetryWrong={(items, sessionScript) => {
                soundEngine.playConfirm();
                k.startSessionWithItems(items, sessionScript, true);
              }}
              onKeepGoing={k.handleKeepGoing}
              onBackToSetup={() => {
                soundEngine.playHover();
                k.setView('setup');
              }}
            />
          ) : null}
        </div>
      </div>

      {k.showSettings ? (
        <KanaSettingsDialog
          kanaSettings={k.kanaSettings}
          onUpdateSettings={k.updateKanaSettings}
          onClearLastDetected={() => k.setLastDetectedKana('')}
          onClose={() => k.setShowSettings(false)}
        />
      ) : null}
    </div>
  );
};
