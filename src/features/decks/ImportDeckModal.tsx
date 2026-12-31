import React, { useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../../core/audio';
import {
  EMPTY_COLUMN_MAPPING,
  autoDetectMapping,
  buildCardsFromRows,
  createDeckCsvTemplate,
  createDeckJsonTemplate,
  exportDeckToJson,
  parseDelimitedText,
  parseJsonDeck,
  type ColumnMapping,
} from '../../core/deckImporter';
import { hasSentenceContext } from '../../core/japaneseInput';
import type {
  ApkgModelData,
  AppOptions,
  CustomDeck,
  GrammarPoint,
  PracticeCard,
  Profile,
} from '../../types/app';
import { DeckManualBuilder } from './DeckManualBuilder';
import { ImportMappingPanel } from './ImportMappingPanel';
import { triggerBrowserDownload } from './manualBuilderUtils';
import { MyDecksListPanel } from './MyDecksListPanel';

export interface ImportDeckModalProps {
  activeProfile: Profile | null;
  builtinCount: number;
  customDecks: CustomDeck[];
  options: AppOptions;
  onClose: () => void;
  onSaveDeck: (deck: CustomDeck) => Promise<void>;
  onDeleteDeck: (deckId: string) => Promise<void>;
  onPracticeDeck: (deckId: string) => void;
}

type ImportTab = 'import' | 'create' | 'decks';

export const ImportDeckModal: React.FC<ImportDeckModalProps> = ({
  activeProfile,
  builtinCount,
  customDecks,
  options,
  onClose,
  onSaveDeck,
  onDeleteDeck,
  onPracticeDeck,
}) => {
  const isPixel = options.visualTheme === 'pixel';
  const scrollBg = isPixel
    ? './assets/pixel/bg_import_pixel.png'
    : './assets/sumie/bg_import_sumie.png';

  const [tab, setTab] = useState<ImportTab>('import');
  const [deckName, setDeckName] = useState('');
  const [sourceFormat, setSourceFormat] = useState<CustomDeck['sourceFormat']>('csv');
  const [fileName, setFileName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const [apkgModels, setApkgModels] = useState<ApkgModelData[]>([]);
  const [selectedModelIdx, setSelectedModelIdx] = useState(0);
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [firstRowHeader, setFirstRowHeader] = useState(true);
  const [mapping, setMapping] = useState<ColumnMapping>({ ...EMPTY_COLUMN_MAPPING });

  const [jsonCards, setJsonCards] = useState<PracticeCard[] | null>(null);
  const [jsonGrammarPoints, setJsonGrammarPoints] = useState<GrammarPoint[] | undefined>(undefined);
  const [editingDeck, setEditingDeck] = useState<CustomDeck | null>(null);
  const [isDrawingOpen, setIsDrawingOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isDrawingOpen) return;
      e.stopPropagation();
      soundEngine.playCancel();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDrawingOpen, onClose]);

  const activeModel = apkgModels[selectedModelIdx] ?? null;

  const headers = useMemo(() => {
    if (activeModel) return activeModel.fields;
    if (rawRows.length === 0) return [];
    if (firstRowHeader) return rawRows[0];
    return rawRows[0].map((_, idx) => `Columna ${idx + 1}`);
  }, [activeModel, firstRowHeader, rawRows]);

  const dataRows = useMemo(() => {
    if (activeModel) return activeModel.rows;
    if (rawRows.length === 0) return [];
    return firstRowHeader ? rawRows.slice(1) : rawRows;
  }, [activeModel, firstRowHeader, rawRows]);

  const previewCards = useMemo(() => {
    if (jsonCards) return jsonCards;
    if (dataRows.length === 0) return [];
    return buildCardsFromRows(dataRows, mapping, `tmp_${Date.now().toString(36)}`);
  }, [dataRows, jsonCards, mapping]);

  const previewWithSentences = useMemo(
    () => previewCards.filter((c) => hasSentenceContext(c)).length,
    [previewCards],
  );

  const resetStaging = () => {
    setErrorMsg('');
    setOkMsg('');
    setFileName('');
    setDeckName('');
    setApkgModels([]);
    setSelectedModelIdx(0);
    setRawRows([]);
    setJsonCards(null);
    setJsonGrammarPoints(undefined);
    setMapping({ ...EMPTY_COLUMN_MAPPING });
  };

  const ingestTextFile = (name: string, ext: string, text: string) => {
    const cleanName = name.replace(/\.[^.]+$/, '');
    setFileName(name);
    setDeckName(cleanName);
    setErrorMsg('');
    setOkMsg('');
    setApkgModels([]);
    setSelectedModelIdx(0);

    if (ext === 'json') {
      try {
        const parsed = parseJsonDeck(text, cleanName);
        if (parsed.cards.length === 0) {
          setErrorMsg('El archivo JSON no contiene tarjetas válidas.');
          return;
        }
        setSourceFormat('json');
        setDeckName(parsed.name);
        setJsonCards(parsed.cards);
        setJsonGrammarPoints(parsed.grammarPoints);
        setRawRows([]);
      } catch {
        setErrorMsg('No se pudo leer el archivo JSON. Revisa la sintaxis.');
      }
      return;
    }

    const forced = ext === 'tsv' ? '\t' : undefined;
    const { delimiter, rows } = parseDelimitedText(text, forced);
    if (rows.length === 0) {
      setErrorMsg('El archivo está vacío o no contiene filas válidas.');
      return;
    }

    const fmt: CustomDeck['sourceFormat'] =
      ext === 'tsv' || delimiter === '\t' ? 'tsv' : ext === 'txt' ? 'txt' : 'csv';
    setSourceFormat(fmt);
    setJsonCards(null);
    setRawRows(rows);

    const detected = autoDetectMapping(rows[0]);
    const looksLikeHeader =
      detected.kanji >= 0 &&
      /[a-zA-Z]/.test(rows[0].join(' ')) &&
      !/[\u3040-\u30ff\u4e00-\u9faf]/.test(rows[0].join(' '));
    setFirstRowHeader(looksLikeHeader);
    setMapping(
      looksLikeHeader ? detected : autoDetectMapping(rows[0].map((_, idx) => `Columna ${idx + 1}`)),
    );
  };

  const ingestApkgPayload = async (payload: {
    filePath?: string;
    base64?: string;
    fileName: string;
  }) => {
    setLoading(true);
    setErrorMsg('');
    setOkMsg('');
    try {
      if (!window.sumikotoAPI?.parseApkg) {
        setErrorMsg(
          'La lectura directa de .apkg requiere ejecutar SUMIKOTO en su app de escritorio (Electron). En navegador usa .csv, .tsv, .txt o .json.',
        );
        return;
      }
      const res = await window.sumikotoAPI.parseApkg(payload);
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      setFileName(payload.fileName);
      setDeckName(res.data.deckName);
      setSourceFormat('apkg');
      setJsonCards(null);
      setRawRows([]);
      setApkgModels(res.data.models);
      setSelectedModelIdx(0);
      if (res.data.models[0]) {
        setMapping(autoDetectMapping(res.data.models[0].fields));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOpenFile = async () => {
    soundEngine.playHover();
    if (window.sumikotoAPI?.openDeckFileDialog) {
      const opened = await window.sumikotoAPI.openDeckFileDialog();
      if (!opened) return;
      if (opened.ext === 'apkg') {
        await ingestApkgPayload({
          filePath: opened.filePath,
          base64: opened.base64,
          fileName: opened.fileName,
        });
      } else if (typeof opened.text === 'string') {
        ingestTextFile(opened.fileName, opened.ext, opened.text);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleBrowserFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? 'csv';
    if (ext === 'apkg') {
      const buf = await file.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.byteLength; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      await ingestApkgPayload({
        base64: btoa(binary),
        fileName: file.name,
      });
      return;
    }
    const text = await file.text();
    ingestTextFile(file.name, ext, text);
  };

  const handleSaveTemplate = async (kind: 'csv' | 'json') => {
    soundEngine.playConfirm();
    const content = kind === 'csv' ? createDeckCsvTemplate() : createDeckJsonTemplate();
    const defaultName = kind === 'csv' ? 'plantilla_sumikoto.csv' : 'plantilla_sumikoto.json';
    if (window.sumikotoAPI?.saveExportFile) {
      const saved = await window.sumikotoAPI.saveExportFile({ defaultName, content });
      if (saved) setOkMsg(`Plantilla ${defaultName} guardada.`);
    } else {
      triggerBrowserDownload(
        defaultName,
        content,
        kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
      );
      setOkMsg(`Plantilla ${defaultName} descargada.`);
    }
  };

  const handleExportDeck = async (deck: CustomDeck) => {
    soundEngine.playConfirm();
    const safeName = deck.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'mazo';
    const content = exportDeckToJson(deck);
    if (window.sumikotoAPI?.saveExportFile) {
      await window.sumikotoAPI.saveExportFile({ defaultName: `${safeName}.json`, content });
    } else {
      triggerBrowserDownload(`${safeName}.json`, content, 'application/json;charset=utf-8');
    }
  };

  const handleCommitDeck = async () => {
    if (!activeProfile) {
      setErrorMsg('Selecciona o crea un perfil antes de guardar un mazo.');
      return;
    }
    const cleanName = deckName.trim() || 'Mazo importado';
    if (previewCards.length === 0) {
      setErrorMsg('No hay tarjetas válidas para guardar con la asignación actual.');
      soundEngine.playWrong(false);
      return;
    }
    const deckId = `deck_${Date.now().toString(36)}`;
    const finalizedCards = previewCards.map((c, idx) => ({
      ...c,
      id: `${deckId}_${idx + 1}`,
      rank: idx + 1,
    }));
    const deck: CustomDeck = {
      id: deckId,
      name: cleanName,
      sourceFormat,
      createdAt: new Date().toISOString(),
      cards: finalizedCards,
      grammarPoints: jsonGrammarPoints,
    };
    await onSaveDeck(deck);
    soundEngine.playKanjiTransform();
    resetStaging();
    setTab('decks');
    setOkMsg(`Mazo «${cleanName}» guardado (${finalizedCards.length} tarjetas).`);
  };

  const hasLoadedSource = jsonCards !== null || rawRows.length > 0 || apkgModels.length > 0;

  return (
    <div className="kotobako-screen is-framed-sheet" role="dialog" aria-modal="true" aria-label="Importar mazo">
      <img src={scrollBg} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img src={scrollBg} alt="" className="kotobako-bg" draggable={false} />

      <div className="kotobako-scroll-safe">
        <header className="kotobako-ink-header is-import-header">
          <button
            type="button"
            className="kotobako-ink-btn is-back"
            onClick={() => {
              soundEngine.playCancel();
              onClose();
            }}
          >
            ← Atrás
          </button>

          <div className="kotobako-ink-title-wrap">
            <h2 className="kotobako-ink-title">IMPORTAR MAZO</h2>
            <div className="kotobako-ink-meta">
              <span>.apkg · .csv · .tsv · .json · Manual</span>
            </div>
          </div>

          <div className="kotobako-ink-tags" role="tablist" aria-label="Secciones de mazos">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'import'}
              className={`kotobako-ink-btn is-header-action ${tab === 'import' ? 'is-mode-active' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                setEditingDeck(null);
                setTab('import');
              }}
            >
              Importar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'create'}
              className={`kotobako-ink-btn is-header-action ${tab === 'create' ? 'is-mode-active' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                if (tab !== 'create') setEditingDeck(null);
                setErrorMsg('');
                setOkMsg('');
                setTab('create');
              }}
            >
              Crear mazo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'decks'}
              className={`kotobako-ink-btn is-header-action ${tab === 'decks' ? 'is-mode-active' : ''}`}
              onClick={() => {
                soundEngine.playHover();
                setEditingDeck(null);
                setTab('decks');
              }}
            >
              Mis mazos ({customDecks.length + 1})
            </button>
          </div>
        </header>

        <div
          className={`kotobako-scroll-body is-import ${tab === 'create' ? 'is-builder-active' : ''}`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".apkg,.csv,.tsv,.txt,.json"
            style={{ display: 'none' }}
            onChange={(e) => void handleBrowserFileChange(e)}
          />

          {errorMsg ? <div className="import-banner is-error">{errorMsg}</div> : null}
          {okMsg ? <div className="import-banner is-ok">{okMsg}</div> : null}

          {tab === 'import' ? (
            !hasLoadedSource ? (
              <div className="import-dropzone-panel">
                <div className="import-dropzone">
                  <span className="import-drop-glyph" lang="ja">
                    冊
                  </span>
                  <h3>Importa tu mazo de Anki o tabla</h3>
                  <p>
                    Los mazos se guardan dentro del perfil activo{' '}
                    <strong>{activeProfile?.name ?? '—'}</strong> sin mezclarlos con otros usuarios.
                    Soporta furigana de Anki (<code>毎日[まいにち]</code>) y formato{' '}
                    <code>{'{毎日|まいにち}'}</code>.
                  </p>
                  <div className="import-dropzone-actions">
                    <button
                      type="button"
                      className="kotobako-ink-btn is-primary-ink"
                      disabled={loading}
                      onClick={() => void handleOpenFile()}
                    >
                      {loading
                        ? 'Leyendo archivo...'
                        : 'Elegir archivo (.apkg, .csv, .tsv, .txt, .json)'}
                    </button>
                    <button
                      type="button"
                      className="kotobako-ink-btn is-create-manual-btn"
                      onClick={() => {
                        soundEngine.playConfirm();
                        setEditingDeck(null);
                        setErrorMsg('');
                        setOkMsg('');
                        setTab('create');
                      }}
                    >
                      ✎ Crear mazo manualmente →
                    </button>
                  </div>
                </div>

                <div className="import-templates-row">
                  <span>¿Necesitas un ejemplo?</span>
                  <button
                    type="button"
                    className="kotobako-ink-btn is-mini"
                    onClick={() => void handleSaveTemplate('csv')}
                  >
                    Plantilla CSV
                  </button>
                  <button
                    type="button"
                    className="kotobako-ink-btn is-mini"
                    onClick={() => void handleSaveTemplate('json')}
                  >
                    Plantilla JSON
                  </button>
                </div>
              </div>
            ) : (
              <ImportMappingPanel
                deckName={deckName}
                fileName={fileName}
                activeProfileName={activeProfile?.name ?? 'perfil'}
                apkgModels={apkgModels}
                selectedModelIdx={selectedModelIdx}
                activeModel={activeModel}
                jsonCards={jsonCards}
                firstRowHeader={firstRowHeader}
                headers={headers}
                mapping={mapping}
                previewCards={previewCards}
                previewWithSentences={previewWithSentences}
                onDeckNameChange={setDeckName}
                onResetStaging={() => {
                  soundEngine.playCancel();
                  resetStaging();
                }}
                onSelectModelIdx={(idx) => {
                  setSelectedModelIdx(idx);
                  if (apkgModels[idx]) {
                    setMapping(autoDetectMapping(apkgModels[idx].fields));
                  }
                }}
                onToggleFirstRowHeader={setFirstRowHeader}
                onChangeMapping={setMapping}
                onCommitDeck={() => void handleCommitDeck()}
              />
            )
          ) : tab === 'create' ? (
            <DeckManualBuilder
              key={editingDeck?.id ?? 'new'}
              activeProfileName={activeProfile?.name ?? 'perfil'}
              initialDeck={editingDeck}
              onDrawingOpenChange={setIsDrawingOpen}
              onCancel={() => {
                setEditingDeck(null);
                setTab(editingDeck ? 'decks' : 'import');
              }}
              onSaveDeck={async (deck) => {
                if (!activeProfile) {
                  setErrorMsg('Selecciona o crea un perfil antes de guardar un mazo.');
                  return;
                }
                const wasEditing = Boolean(editingDeck);
                await onSaveDeck(deck);
                soundEngine.playKanjiTransform();
                setEditingDeck(null);
                setTab('decks');
                setOkMsg(
                  wasEditing
                    ? `Mazo «${deck.name}» actualizado (${deck.cards.length} tarjetas).`
                    : `Mazo «${deck.name}» creado (${deck.cards.length} tarjetas).`,
                );
              }}
            />
          ) : (
            <MyDecksListPanel
              builtinCount={builtinCount}
              customDecks={customDecks}
              onPracticeDeck={onPracticeDeck}
              onEditDeck={(d) => {
                soundEngine.playHover();
                setErrorMsg('');
                setOkMsg('');
                setEditingDeck(d);
                setTab('create');
              }}
              onExportDeck={(d) => void handleExportDeck(d)}
              onDeleteDeck={onDeleteDeck}
            />
          )}
        </div>
      </div>
    </div>
  );
};
