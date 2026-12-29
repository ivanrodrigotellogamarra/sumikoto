import React, { useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../../core/audio';
import { computeMasteryStats, computeTimeSrsSummary } from '../../core/srs';
import {
  DEFAULT_SEAL,
  HANKO_COLORS,
  HANKO_GLYPHS,
  exportProfileBackup,
  loadCustomDecks,
  loadKanaHistory,
} from '../../core/storage';
import type {
  AppOptions,
  HankoSealConfig,
  KanaHistoryState,
  Profile,
} from '../../types/app';
import { HankoSeal } from '../HankoSeal';

interface ProfilesModalProps {
  profiles: Profile[];
  activeProfileId: string | null;
  totalBuiltinCount: number;
  options: AppOptions;
  mandatory?: boolean;
  onClose: () => void;
  onCreateProfile: (params: { name: string; seal: HankoSealConfig }) => Promise<void>;
  onSelectProfile: (profileId: string) => Promise<void>;
  onUpdateProfile: (
    profileId: string,
    patch: { name: string; seal: HankoSealConfig },
  ) => Promise<void>;
  onResetProgress: (profileId: string) => Promise<void>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onImportProfileBackup: (rawText: string) => Promise<Profile>;
  onStartSrsReview: (profileId: string, dueWordIds: string[]) => Promise<void>;
}

interface ProfileExtraStats {
  kanaSessions: number;
  kanaAvgAccuracy: number | null;
  customDecksCount: number;
}

export const ProfilesModal: React.FC<ProfilesModalProps> = ({
  profiles,
  activeProfileId,
  totalBuiltinCount,
  options,
  mandatory = false,
  onClose,
  onCreateProfile,
  onSelectProfile,
  onUpdateProfile,
  onResetProgress,
  onDeleteProfile,
  onImportProfileBackup,
  onStartSrsReview,
}) => {
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const isPixel = options.visualTheme === 'pixel';
  const scrollBg = isPixel
    ? './assets/pixel/bg_profiles_pixel.png'
    : './assets/sumie/bg_profiles_sumie.png';

  const [creating, setCreating] = useState(mandatory || profiles.length === 0);
  const [selectedId, setSelectedId] = useState<string | null>(
    activeProfileId ?? profiles[0]?.id ?? null,
  );
  const [draftName, setDraftName] = useState('');
  const [draftSeal, setDraftSeal] = useState<HankoSealConfig>({ ...DEFAULT_SEAL });
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [statsById, setStatsById] = useState<Record<string, ProfileExtraStats>>({});

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedId) ?? null,
    [profiles, selectedId],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const nextMap: Record<string, ProfileExtraStats> = {};
      await Promise.all(
        profiles.map(async (p) => {
          const [history, decks] = await Promise.all([
            loadKanaHistory(p.id),
            loadCustomDecks(p.id),
          ]);
          const h = history as KanaHistoryState;
          const avg =
            h.sessions.length > 0
              ? Math.round(
                  h.sessions.reduce((acc, s) => acc + s.accuracy, 0) / h.sessions.length,
                )
              : null;
          nextMap[p.id] = {
            kanaSessions: h.sessions.length,
            kanaAvgAccuracy: avg,
            customDecksCount: decks.length,
          };
        }),
      );
      if (!cancelled) setStatsById(nextMap);
    })();
    return () => {
      cancelled = true;
    };
  }, [profiles]);

  useEffect(() => {
    if (mandatory || profiles.length === 0) {
      setCreating(true);
      return;
    }
    if (!creating && selectedProfile) {
      setDraftName(selectedProfile.name);
      setDraftSeal({ ...selectedProfile.seal });
    }
  }, [creating, mandatory, profiles.length, selectedProfile]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || mandatory) return;
      e.stopPropagation();
      soundEngine.playCancel();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mandatory, onClose]);

  const handleOpenNew = () => {
    soundEngine.playHover();
    setCreating(true);
    setConfirmReset(false);
    setConfirmDelete(false);
    setErrorMsg('');
    setStatusMsg('');
    setDraftName('');
    setDraftSeal({
      glyph: HANKO_GLYPHS[profiles.length % HANKO_GLYPHS.length],
      color: HANKO_COLORS[profiles.length % HANKO_COLORS.length].hex,
    });
  };

  const handlePickProfile = (p: Profile) => {
    soundEngine.playHover();
    setCreating(false);
    setConfirmReset(false);
    setConfirmDelete(false);
    setErrorMsg('');
    setStatusMsg('');
    setSelectedId(p.id);
    setDraftName(p.name);
    setDraftSeal({ ...p.seal });
  };

  const handleSave = async () => {
    const clean = draftName.trim();
    if (!clean) {
      setErrorMsg('Escribe un nombre para el perfil.');
      soundEngine.playWrong(false);
      return;
    }
    setErrorMsg('');
    if (creating) {
      await onCreateProfile({ name: clean, seal: draftSeal });
      soundEngine.playKanjiTransform();
      setCreating(false);
      setStatusMsg('Perfil creado y activado.');
      if (mandatory) {
        onClose();
      }
      return;
    }
    if (selectedProfile) {
      await onUpdateProfile(selectedProfile.id, { name: clean, seal: draftSeal });
      soundEngine.playConfirm();
      setStatusMsg('Cambios guardados.');
    }
  };

  const handleExportBackup = async (profile: Profile) => {
    setErrorMsg('');
    try {
      const bundle = await exportProfileBackup(profile.id);
      if (!bundle) {
        setErrorMsg('No se encontró el perfil para exportar.');
        return;
      }
      const safe = profile.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'perfil';
      const defaultName = `respaldo_${safe}_sumikoto.json`;
      const content = JSON.stringify(bundle, null, 2);
      if (window.sumikotoAPI?.saveExportFile) {
        const saved = await window.sumikotoAPI.saveExportFile({ defaultName, content });
        if (saved) {
          soundEngine.playConfirm();
          setStatusMsg(`Respaldo ${defaultName} guardado (sin claves de IA).`);
        }
      } else {
        const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        a.click();
        URL.revokeObjectURL(url);
        soundEngine.playConfirm();
        setStatusMsg(`Respaldo ${defaultName} descargado (sin claves de IA).`);
      }
    } catch {
      setErrorMsg('No se pudo exportar el respaldo del perfil.');
    }
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const rawText = await file.text();
      const imported = await onImportProfileBackup(rawText);
      soundEngine.playKanjiTransform();
      setCreating(false);
      setSelectedId(imported.id);
      setStatusMsg(`Perfil «${imported.name}» restaurado y activado.`);
    } catch (err) {
      soundEngine.playWrong(false);
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo importar el respaldo JSON.',
      );
    }
  };

  const srsStats = useMemo(() => {
    if (!selectedProfile) return null;
    return computeMasteryStats(
      selectedProfile.srsMap,
      totalBuiltinCount,
      options.dailyReviewWords,
      Date.now(),
      selectedProfile.studyStep,
    );
  }, [options.dailyReviewWords, selectedProfile, totalBuiltinCount]);

  const selectedTimeSrs = useMemo(() => {
    if (!selectedProfile) return null;
    return computeTimeSrsSummary(selectedProfile.srsMap);
  }, [selectedProfile]);

  const selectedExtra = selectedProfile ? statsById[selectedProfile.id] : undefined;

  return (
    <div className="kotobako-screen" role="dialog" aria-modal="true" aria-label="Perfiles de estudio">
      <img src={scrollBg} alt="" className="scroll-desk-backdrop" draggable={false} />
      <img src={scrollBg} alt="" className="kotobako-bg" draggable={false} />

      <div className="kotobako-scroll-safe">
        <header className="kotobako-ink-header">
          {mandatory ? (
            <div />
          ) : (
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
          )}

          <div className="kotobako-ink-title-wrap">
            <h2 className="kotobako-ink-title">PERFILES</h2>
            <div className="kotobako-ink-meta">
              <span>
                {mandatory
                  ? 'Crea tu primer perfil para guardar tu progreso'
                  : `${profiles.length} ${profiles.length === 1 ? 'perfil guardado' : 'perfiles guardados'} · Progreso independiente`}
              </span>
            </div>
          </div>

          <div className="kotobako-ink-tags">
            <input
              ref={backupInputRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={(e) => void handleImportBackupFile(e)}
            />
            <button
              type="button"
              className="kotobako-ink-btn is-header-action"
              onClick={() => {
                soundEngine.playHover();
                backupInputRef.current?.click();
              }}
            >
              Importar respaldo
            </button>
            {!mandatory ? (
              <button
                type="button"
                className="kotobako-ink-btn is-accent is-header-action"
                onClick={handleOpenNew}
              >
                + Nuevo perfil
              </button>
            ) : null}
          </div>
        </header>

        <div className="kotobako-scroll-body is-profiles">
          {mandatory && profiles.length === 0 ? (
            <div className="profiles-welcome-card">
              <HankoSeal seal={draftSeal} size={68} />
              <h3>Bienvenido a SUMIKOTO</h3>
              <p>
                Cada persona tiene su propio perfil con progreso SRS, historial de Kana y mazos importados independientes.
              </p>

              <label className="profiles-field">
                <span>Tu nombre</span>
                <input
                  type="text"
                  maxLength={24}
                  value={draftName}
                  autoFocus
                  placeholder="Ej. Iván, Sofía..."
                  className="kotobako-selector-input"
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSave();
                    }
                  }}
                />
              </label>

              <div className="profiles-seal-pickers">
                <div className="profiles-glyph-grid">
                  {HANKO_GLYPHS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      className={`seal-glyph-btn ${draftSeal.glyph === g ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playHover();
                        setDraftSeal((s) => ({ ...s, glyph: g }));
                      }}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <div className="profiles-color-row">
                  {HANKO_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      className={`seal-color-btn ${draftSeal.color === c.hex ? 'is-active' : ''}`}
                      style={{ backgroundColor: c.hex }}
                      onClick={() => {
                        soundEngine.playHover();
                        setDraftSeal((s) => ({ ...s, color: c.hex }));
                      }}
                    />
                  ))}
                </div>
              </div>

              {errorMsg ? <p className="profiles-error">{errorMsg}</p> : null}

              <button
                type="button"
                className="kotobako-ink-btn is-primary-ink"
                onClick={() => void handleSave()}
              >
                Crear perfil y comenzar →
              </button>
            </div>
          ) : (
            <div className="profiles-split">
              {/* Lista izquierda */}
              <aside className="profiles-list-pane" aria-label="Lista de perfiles">
                {profiles.map((p) => {
                  const isActive = p.id === activeProfileId;
                  const isSel = !creating && p.id === selectedId;
                  const st = computeMasteryStats(
                    p.srsMap,
                    totalBuiltinCount,
                    options.dailyReviewWords,
                    Date.now(),
                    p.studyStep,
                  );
                  const pTimeSrs = computeTimeSrsSummary(p.srsMap);
                  const ext = statsById[p.id];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`profile-list-item ${isSel ? 'is-selected' : ''} ${isActive ? 'is-active-user' : ''}`}
                      onClick={() => handlePickProfile(p)}
                    >
                      <HankoSeal seal={p.seal} size={42} />
                      <div className="profile-list-info">
                        <div className="profile-list-top">
                          <strong>{p.name}</strong>
                          {isActive ? <span className="profile-active-tag">Activo</span> : null}
                        </div>
                        <span className="profile-list-meta">
                          {st.mastered} dominadas · {st.learnedTotal} vistas
                          {pTimeSrs.dueCount > 0 ? ` · ${pTimeSrs.dueCount} SRS` : ''}
                        </span>
                        <span className="profile-list-sub">
                          Kana: {ext?.kanaSessions ?? 0} sesiones
                          {ext?.kanaAvgAccuracy !== null && ext?.kanaAvgAccuracy !== undefined
                            ? ` (${ext.kanaAvgAccuracy}%)`
                            : ''}
                          {' · '}
                          Mazos: {ext?.customDecksCount ?? 0}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </aside>

              {/* Editor + Progreso derecho */}
              <section className="profiles-detail-pane">
                <div className="profiles-editor-card">
                  <div className="profiles-editor-head">
                    <HankoSeal seal={draftSeal} size={54} />
                    <div className="profiles-editor-name-wrap">
                      <h3>{creating ? 'Nuevo perfil' : `Perfil: ${selectedProfile?.name ?? ''}`}</h3>
                      <input
                        type="text"
                        maxLength={24}
                        value={draftName}
                        placeholder="Nombre de la persona..."
                        className="kotobako-selector-input"
                        onChange={(e) => setDraftName(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="profiles-seal-pickers is-compact">
                    <div className="profiles-glyph-grid">
                      {HANKO_GLYPHS.map((g) => (
                        <button
                          key={g}
                          type="button"
                          className={`seal-glyph-btn ${draftSeal.glyph === g ? 'is-active' : ''}`}
                          onClick={() => {
                            soundEngine.playHover();
                            setDraftSeal((s) => ({ ...s, glyph: g }));
                          }}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                    <div className="profiles-color-row">
                      {HANKO_COLORS.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          title={c.label}
                          className={`seal-color-btn ${draftSeal.color === c.hex ? 'is-active' : ''}`}
                          style={{ backgroundColor: c.hex }}
                          onClick={() => {
                            soundEngine.playHover();
                            setDraftSeal((s) => ({ ...s, color: c.hex }));
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  {errorMsg ? <p className="profiles-error">{errorMsg}</p> : null}
                  {statusMsg ? <p className="profiles-ok">{statusMsg}</p> : null}

                  <div className="profiles-actions-row">
                    {!creating && selectedProfile && selectedProfile.id !== activeProfileId ? (
                      <button
                        type="button"
                        className="kotobako-ink-btn is-primary-ink"
                        onClick={async () => {
                          await onSelectProfile(selectedProfile.id);
                          soundEngine.playConfirm();
                          setStatusMsg(`Ahora estás estudiando como ${selectedProfile.name}.`);
                        }}
                      >
                        Usar este perfil
                      </button>
                    ) : null}

                    <button
                      type="button"
                      className="kotobako-ink-btn is-accent"
                      onClick={() => void handleSave()}
                    >
                      {creating ? 'Crear perfil' : 'Guardar cambios'}
                    </button>

                    {creating && profiles.length > 0 ? (
                      <button
                        type="button"
                        className="kotobako-ink-btn"
                        onClick={() => {
                          setCreating(false);
                          setErrorMsg('');
                          setStatusMsg('');
                        }}
                      >
                        Cancelar
                      </button>
                    ) : null}
                  </div>
                </div>

                {!creating && selectedProfile && srsStats ? (
                  <div className="profiles-srs-card">
                    <div className="profiles-srs-head">
                      <h4>Progreso y repaso SRS</h4>
                      <span>
                        Kana: {selectedExtra?.kanaSessions ?? 0} sesiones · Mazos propios: {selectedExtra?.customDecksCount ?? 0}
                      </span>
                    </div>

                    <div className="srs-bar-track" aria-hidden="true">
                      <span
                        className="srs-bar-seg is-mastered"
                        style={{
                          width: `${(srsStats.mastered / Math.max(1, srsStats.totalPoolSize)) * 100}%`,
                        }}
                      />
                      <span
                        className="srs-bar-seg is-learning"
                        style={{
                          width: `${(srsStats.learning / Math.max(1, srsStats.totalPoolSize)) * 100}%`,
                        }}
                      />
                      <span
                        className="srs-bar-seg is-trouble"
                        style={{
                          width: `${(srsStats.trouble / Math.max(1, srsStats.totalPoolSize)) * 100}%`,
                        }}
                      />
                    </div>

                    <div className="srs-mini-stats">
                      <span><i className="srs-dot is-mastered" /> Dominadas: <strong>{srsStats.mastered}</strong></span>
                      <span><i className="srs-dot is-learning" /> Aprendiendo: <strong>{srsStats.learning}</strong></span>
                      <span><i className="srs-dot is-trouble" /> Dificultad: <strong>{srsStats.trouble}</strong></span>
                      <span><i className="srs-dot is-unknown" /> Sin ver: <strong>{srsStats.unknown}</strong></span>
                    </div>

                    <div className="profiles-danger-row">
                      {selectedTimeSrs && selectedTimeSrs.dueCount > 0 ? (
                        <button
                          type="button"
                          className="kotobako-ink-btn is-accent"
                          onClick={async () => {
                            soundEngine.playConfirm();
                            await onStartSrsReview(selectedProfile.id, selectedTimeSrs.dueIds);
                          }}
                        >
                          Repasar SRS ({selectedTimeSrs.dueCount})
                        </button>
                      ) : (
                        <span className="profiles-srs-clear">
                          ✓ {selectedTimeSrs && selectedTimeSrs.totalInTimeSrs > 0 ? `SRS al día (${selectedTimeSrs.countdownLabel})` : '0 en Repaso SRS'}
                        </span>
                      )}

                      <div className="profiles-manage-btns">
                        <button
                          type="button"
                          className="kotobako-ink-btn is-mini"
                          onClick={() => void handleExportBackup(selectedProfile)}
                        >
                          Exportar respaldo
                        </button>
                        {confirmReset ? (
                          <>
                            <button
                              type="button"
                              className="kotobako-ink-btn is-mini is-danger"
                              onClick={async () => {
                                await onResetProgress(selectedProfile.id);
                                setConfirmReset(false);
                                setStatusMsg('Progreso reiniciado.');
                                soundEngine.playCancel();
                              }}
                            >
                              Confirmar reinicio
                            </button>
                            <button
                              type="button"
                              className="kotobako-ink-btn is-mini"
                              onClick={() => setConfirmReset(false)}
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="kotobako-ink-btn is-mini"
                            onClick={() => {
                              setConfirmDelete(false);
                              setConfirmReset(true);
                            }}
                          >
                            Reiniciar progreso
                          </button>
                        )}

                        {confirmDelete ? (
                          <>
                            <button
                              type="button"
                              className="kotobako-ink-btn is-mini is-danger"
                              onClick={async () => {
                                await onDeleteProfile(selectedProfile.id);
                                setConfirmDelete(false);
                                soundEngine.playCancel();
                              }}
                            >
                              Eliminar definitivo
                            </button>
                            <button
                              type="button"
                              className="kotobako-ink-btn is-mini"
                              onClick={() => setConfirmDelete(false)}
                            >
                              No
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="kotobako-ink-btn is-mini is-danger-outline"
                            onClick={() => {
                              setConfirmReset(false);
                              setConfirmDelete(true);
                            }}
                          >
                            Eliminar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ) : null}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
