import React, { useEffect, useMemo, useState } from 'react';
import { soundEngine } from '../../core/audio';
import { callAiTutorModelStream, isAiConfigReady } from '../../core/aiProviders';
import {
  buildSubtitleDeckPrompt,
  collectKnownVocabularyKeys,
  parseGeneratedDeckFromAiText,
  type ParsedSubtitleDeckResult,
} from '../../core/subtitleDeckGenerator';
import { AudioSpeakButton } from '../AudioIcon';
import { GeneratedDeckCard } from '../GeneratedDeckCard';
import type {
  AiConfig,
  CustomDeck,
  PracticeCard,
  SrsProgressMap,
  SubtitleHistorySession,
} from '../../types/app';

interface SubtitleHistoryModalProps {
  sessions: SubtitleHistorySession[];
  aiConfig: AiConfig;
  allCards: PracticeCard[];
  srsMap: SrsProgressMap | undefined;
  renderJaLine: (text: string) => React.ReactNode;
  onRenameSession: (sessionId: string, newTitle: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onDeleteLine: (sessionId: string, lineId: string) => void;
  onSaveDeck?: (deck: CustomDeck) => Promise<void>;
  onPracticeDeck?: (deckId: string) => Promise<void>;
  historyRecordEnabled?: boolean;
  onToggleHistoryRecord?: () => void;
  onOpenConnectAi: () => void;
  onClose: () => void;
}

function formatSessionTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const SubtitleHistoryModal: React.FC<SubtitleHistoryModalProps> = ({
  sessions,
  aiConfig,
  allCards,
  srsMap,
  renderJaLine,
  onRenameSession,
  onDeleteSession,
  onDeleteLine,
  onSaveDeck,
  onPracticeDeck,
  historyRecordEnabled = true,
  onToggleHistoryRecord,
  onOpenConnectAi,
  onClose,
}) => {
  const [activeId, setActiveId] = useState<string>(sessions[0]?.id ?? '');
  const [searchTerm, setSearchTerm] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [excludeMastered, setExcludeMastered] = useState(true);
  const [includeGrammar, setIncludeGrammar] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [copiedAll, setCopiedAll] = useState(false);
  const [parsedDeck, setParsedDeck] = useState<ParsedSubtitleDeckResult | null>(null);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeId) ?? sessions[0] ?? null,
    [activeId, sessions],
  );

  useEffect(() => {
    if (!activeSession && sessions.length > 0) {
      setActiveId(sessions[0].id);
    }
  }, [activeSession, sessions]);

  useEffect(() => {
    setParsedDeck(null);
    setGenError('');
    setEditingTitle(false);
    setTitleDraft(activeSession?.title ?? '');
  }, [activeSession?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        soundEngine.playCancel();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const filteredLines = useMemo(() => {
    if (!activeSession) return [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return activeSession.lines;
    return activeSession.lines.filter((l) => l.textJa.toLowerCase().includes(q));
  }, [activeSession, searchTerm]);

  const handleCopyAll = async () => {
    if (!activeSession || activeSession.lines.length === 0) return;
    const joined = activeSession.lines.map((l) => l.textJa).join('\n');
    try {
      await navigator.clipboard.writeText(joined);
      setCopiedAll(true);
      soundEngine.playConfirm();
      window.setTimeout(() => setCopiedAll(false), 1500);
    } catch {
      setGenError('No se pudo copiar al portapapeles.');
    }
  };

  const handleGenerateDeck = async () => {
    if (!activeSession || activeSession.lines.length === 0 || generating) return;
    if (!isAiConfigReady(aiConfig)) {
      setGenError('Primero conecta una IA (local o en la nube) para generar el mazo.');
      return;
    }
    setGenerating(true);
    setGenError('');
    setParsedDeck(null);
    try {
      const { masteredKeys, masteredLabels } = collectKnownVocabularyKeys(allCards, srsMap);
      const prompt = buildSubtitleDeckPrompt(activeSession.lines, {
        deckNameHint: activeSession.title,
        excludeMastered,
        masteredLabels,
        includeGrammar,
        maxWords: 20,
      });
      let accText = '';
      const fullText = await callAiTutorModelStream(
        aiConfig,
        {
          systemPrompt:
            'Eres un generador preciso de mazos de japonés para SUMIKOTO. Devuelve únicamente el bloque JSON solicitado sin explicaciones adicionales.',
          messages: [{ role: 'user', text: prompt }],
          interactionKind: 'chat',
          thinkingLevelOverride: aiConfig.thinkingLevel === 'ultra' ? 'high' : aiConfig.thinkingLevel,
          maxTokensOverride: 4096,
          timeoutMsOverride: 0,
        },
        {
          onToken: (_delta, full) => {
            accText = full;
          },
        },
      );
      const combinedText = (fullText || accText).trim();
      const parsed = parseGeneratedDeckFromAiText(combinedText, {
        fallbackTitle: activeSession.title,
        masteredKeys,
        excludeMastered,
        includeGrammar,
      });
      if (!parsed) {
        setGenError(
          'La IA no devolvió un formato de mazo válido. Intenta de nuevo o prueba con otro modelo.',
        );
        return;
      }
      setParsedDeck(parsed);
      soundEngine.playConfirm();
    } catch (err) {
      setGenError(
        err instanceof Error ? err.message : 'Ocurrió un error al generar el mazo con IA.',
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      className="subhist-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Historial de subtítulos japoneses"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          soundEngine.playCancel();
          onClose();
        }
      }}
    >
      <div className="subhist-modal">
        <header className="subhist-head">
          <div>
            <h3>Historial de subtítulos JP</h3>
            <small>
              {sessions.length}{' '}
              {sessions.length === 1 ? 'sesión guardada' : 'sesiones guardadas'} · Crea un mazo
              con las palabras escuchadas
            </small>
          </div>
          <div className="subhist-head-actions">
            {onToggleHistoryRecord ? (
              <button
                type="button"
                className={`subhist-btn ${historyRecordEnabled ? 'is-record-on' : ''}`}
                aria-pressed={historyRecordEnabled}
                title={
                  historyRecordEnabled
                    ? 'Los subtítulos nuevos se guardan automáticamente (clic para pausar)'
                    : 'No se están guardando subtítulos nuevos (clic para activar)'
                }
                onClick={() => {
                  soundEngine.playHover();
                  onToggleHistoryRecord();
                }}
              >
                {historyRecordEnabled ? 'Guardado: ON' : 'Guardado: OFF'}
              </button>
            ) : null}
            <button
              type="button"
              className="subhist-btn is-close"
              onClick={() => {
                soundEngine.playCancel();
                onClose();
              }}
            >
              Cerrar ×
            </button>
          </div>
        </header>

        <div className="subhist-body">
          <aside className="subhist-sessions-col">
            {sessions.length === 0 ? (
              <div className="subhist-empty-side">
                Activa <strong>Subtítulos JP</strong> mientras compartes pantalla con audio en el
                modo llamada y cada frase japonesa se guardará aquí automáticamente.
              </div>
            ) : (
              sessions.map((s) => {
                const isAct = activeSession?.id === s.id;
                return (
                  <div
                    key={s.id}
                    className={`subhist-session-item ${isAct ? 'is-active' : ''}`}
                  >
                    <button
                      type="button"
                      className="subhist-session-btn"
                      onClick={() => {
                        soundEngine.playHover();
                        setActiveId(s.id);
                      }}
                    >
                      <strong>{s.title}</strong>
                      <small>
                        {formatSessionTime(s.updatedAt)} · {s.lines.length} líneas
                      </small>
                    </button>
                    <button
                      type="button"
                      className="subhist-del-btn"
                      title="Eliminar sesión"
                      aria-label="Eliminar sesión"
                      onClick={() => {
                        soundEngine.playCancel();
                        onDeleteSession(s.id);
                      }}
                    >
                      ×
                    </button>
                  </div>
                );
              })
            )}
          </aside>

          <section className="subhist-detail-col">
            {!activeSession ? (
              <div className="subhist-empty-main">
                No hay sesiones seleccionadas todavía.
              </div>
            ) : (
              <>
                <div className="subhist-detail-top">
                  {editingTitle ? (
                    <form
                      className="subhist-rename-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = titleDraft.trim();
                        if (clean) onRenameSession(activeSession.id, clean);
                        setEditingTitle(false);
                      }}
                    >
                      <input
                        type="text"
                        className="subhist-search-input"
                        value={titleDraft}
                        onChange={(e) => setTitleDraft(e.target.value)}
                        autoFocus
                      />
                      <button type="submit" className="subhist-btn is-primary">
                        OK
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="subhist-title-btn"
                      title="Haz clic para renombrar"
                      onClick={() => {
                        setTitleDraft(activeSession.title);
                        setEditingTitle(true);
                      }}
                    >
                      <strong>{activeSession.title}</strong>
                      <span className="subhist-edit-hint">✎</span>
                    </button>
                  )}

                  <div className="subhist-top-tools">
                    <input
                      type="search"
                      className="subhist-search-input"
                      placeholder="Buscar palabra…"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                    <button
                      type="button"
                      className="subhist-btn"
                      onClick={() => void handleCopyAll()}
                    >
                      {copiedAll ? 'Copiado ✓' : 'Copiar todo'}
                    </button>
                  </div>
                </div>

                <div className="subhist-gen-bar">
                  <div className="subhist-checks">
                    <label className="subhist-check">
                      <input
                        type="checkbox"
                        checked={excludeMastered}
                        onChange={(e) => setExcludeMastered(e.target.checked)}
                      />
                      <span>Excluir palabras ya dominadas</span>
                    </label>
                    <label className="subhist-check">
                      <input
                        type="checkbox"
                        checked={includeGrammar}
                        onChange={(e) => setIncludeGrammar(e.target.checked)}
                      />
                      <span>Incluir gramática</span>
                    </label>
                  </div>

                  {isAiConfigReady(aiConfig) ? (
                    <button
                      type="button"
                      className="subhist-btn is-primary"
                      disabled={generating || activeSession.lines.length === 0}
                      onClick={() => void handleGenerateDeck()}
                    >
                      {generating ? 'Generando mazo…' : 'Crear mazo con IA'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="subhist-btn"
                      onClick={onOpenConnectAi}
                    >
                      Conectar IA primero
                    </button>
                  )}
                </div>

                {genError ? <div className="subhist-error">{genError}</div> : null}

                {parsedDeck ? (
                  <div className="subhist-preview-wrap">
                    <GeneratedDeckCard
                      parsed={parsedDeck}
                      onSaveDeck={onSaveDeck}
                      onPracticeDeck={async (deckId) => {
                        if (onPracticeDeck) {
                          onClose();
                          await onPracticeDeck(deckId);
                        }
                      }}
                    />
                  </div>
                ) : null}

                <div className="subhist-lines-list">
                  {filteredLines.length === 0 ? (
                    <div className="subhist-empty-main">
                      {searchTerm
                        ? 'No hay líneas que coincidan con tu búsqueda.'
                        : 'Esta sesión no tiene líneas guardadas.'}
                    </div>
                  ) : (
                    filteredLines.map((line) => (
                      <div key={line.id} className="subhist-line-row">
                        <div className="subhist-line-text" lang="ja">
                          {renderJaLine(line.textJa)}
                          {line.refined ? (
                            <span className="subhist-refined-badge" title="Refinado por IA">
                              IA
                            </span>
                          ) : null}
                        </div>
                        <div className="subhist-line-actions">
                          <AudioSpeakButton
                            className="srs-audio-btn"
                            title="Escuchar frase"
                            onClick={() => soundEngine.speakKana(line.textJa)}
                          />
                          <button
                            type="button"
                            className="subhist-del-btn"
                            title="Borrar línea"
                            aria-label="Borrar línea"
                            onClick={() => {
                              soundEngine.playCancel();
                              onDeleteLine(activeSession.id, line.id);
                            }}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
